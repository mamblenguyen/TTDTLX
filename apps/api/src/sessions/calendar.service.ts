/** Lịch tuần/tháng/ngày (port của views/lich-ca-nhan.php + calendar.php): cấu hình, ghi lịch (save/move/delete/adjust), giáo viên rảnh. */
import { Body, Controller, ForbiddenException, Get, HttpException, Injectable, Post, Query } from '@nestjs/common';
import { createHash, randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { ScopeService } from '../common/scope.service';
import { AuditService } from '../common/audit.service';
import { NotifyService } from '../common/notify.service';
import { CurrentUser } from '../auth/decorators';
import { AuthUser, canAccess, isAdmin, isOffice, isStudent } from '../auth/access';
import { INACTIVE_STATUSES, SESSION_TYPES } from '../common/constants';
import { addDays, dateToDb, dbToDate, isDate, isHM, nowVN, toMinutes } from '../common/time';
import { sanitizeText, sanitizeTextarea } from '../common/fee-schedule';
import { availabilityErrors, sessionConflicts } from '../common/rules';
import { SessionInput, SessionsService } from './sessions.service';

const err = (status: number, message: string, code: string): never => { throw new HttpException({ message, code }, status); };
const firstOfMonth = (d: string, delta: number) => { const [y, m] = d.split('-').map(Number); const x = new Date(Date.UTC(y, m - 1 + delta, 1)); return x.toISOString().slice(0, 10); };
const lastOfMonth = (d: string, delta: number) => { const [y, m] = d.split('-').map(Number); const x = new Date(Date.UTC(y, m + delta, 0)); return x.toISOString().slice(0, 10); };
const PRACTICE_CATEGORIES = { sa_hinh: 'Thực hành sa hình', duong_truong: 'Thực hành đường trường (DAT)', thi_thu: 'Thực hành thi thử' };

export const sessionRevision = (r: any, parts: { p: number[]; x: number[]; g: number[] }) =>
  createHash('sha256').update(JSON.stringify([r.id, r.classId, r.teacherId, r.vehicleId, dbToDate(r.date), r.startTime, r.endTime, r.type, r.category, r.content, r.location, r.room, Number(r.km), r.studentId, parts.p, parts.x, parts.g])).digest('hex');

@Injectable()
export class CalendarService {
  constructor(private prisma: PrismaService, private scope: ScopeService, private audit: AuditService, private notify: NotifyService, private sessions: SessionsService) {}

  private async token(u: AuthUser) { const token = randomBytes(16).toString('hex'); await this.prisma.businessToken.create({ data: { token, actionName: 'calendar', accountId: u.accountId } }); return token; }

  private partsOf(r: any) {
    const ps = r.participants ?? [];
    const by = (k: string) => ps.filter((p: any) => p.kind === k).map((p: any) => p.studentId).sort((a: number, b: number) => a - b);
    return { p: by('participant'), x: by('excluded'), g: by('guest') };
  }

  /** calendar_event(): dạng sự kiện mà JS lịch cần. */
  private async toEvent(u: AuthUser, r: any, visible: number[] | null) {
    const classOk = !isStudent(u) && (visible === null || (!!r.classId && visible.includes(r.classId)));
    const editable = classOk && (isOffice(u) || r.teacherId === u.entityId);
    const locked = (r.attendance?.length ?? (await this.prisma.attendance.count({ where: { sessionId: r.id } }))) > 0;
    const parts = this.partsOf(r);
    const e: Record<string, any> = {
      id: r.id, class_id: r.classId ?? 0, class_name: r.class?.name ?? '', date: dbToDate(r.date), start: r.startTime, end: r.endTime, type: r.type, content: r.content ?? '',
      teacher_id: r.teacherId ?? 0, teacher_name: r.teacher?.fullName ?? '', vehicle_id: r.vehicleId ?? 0, vehicle_name: r.vehicle ? r.vehicle.plateNumber : '',
      participants: parts.p, student_id: r.studentId ?? 0, student_name: r.student?.fullName ?? '', category: r.category ?? '', room: r.room ?? '', location: r.location ?? '', distance: Number(r.km),
      editable: editable && !locked, attendance_locked: locked,
    };
    if (editable && canAccess(u, 'lich-nghiep-vu')) e.attendance_url = `/admin/lich-nghiep-vu?session_id=${r.id}`;
    if (editable && !locked) e.revision = sessionRevision(r, parts);
    if (locked && isAdmin(u)) e.adjust_revision = sessionRevision(r, parts);
    return e;
  }
  private static INCLUDE = { class: { select: { name: true } }, teacher: { select: { fullName: true } }, vehicle: { select: { plateNumber: true } }, student: { select: { fullName: true } }, participants: true, attendance: { select: { id: true } } } as const;

  private async eventById(u: AuthUser, id: number) {
    const r = await this.prisma.session.findUnique({ where: { id }, include: CalendarService.INCLUDE });
    return r ? this.toEvent(u, r, await this.scope.visibleClassIds(u)) : null;
  }

  /** Một buổi + token mới (form Thêm/Sửa buổi học của màn Điểm danh). */
  async one(u: AuthUser, id: number) {
    const e = id ? await this.eventById(u, id) : null;
    const s = id ? await this.prisma.session.findUnique({ where: { id }, select: { category: true } }) : null;
    return { token: await this.token(u), event: e, category: s?.category ?? '' };
  }

  async config(u: AuthUser, q: Record<string, string>) {
    const student = isStudent(u), admin = isOffice(u), visible = await this.scope.visibleClassIds(u);
    const today = nowVN().date;
    let date = String(q.ngay ?? '');
    if (!isDate(date)) { const m = String(q.thang ?? ''); date = isDate(m + '-01') ? m + '-01' : today; }
    const initial = Math.max(0, parseInt(q.event ?? '0', 10) || 0);
    if (initial) { const s = await this.prisma.session.findUnique({ where: { id: initial }, include: CalendarService.INCLUDE }); if (s) { const ev = await this.toEvent(u, s, visible); if (student ? true : ev.editable || ev.attendance_locked) date = dbToDate(s.date); } }
    const from = firstOfMonth(date, -1), to = lastOfMonth(date, 1);
    const events = (await this.sessions.list(u, { from, to })).map((x) => x.id);
    const rows = events.length ? await this.prisma.session.findMany({ where: { id: { in: events } }, include: CalendarService.INCLUDE, orderBy: [{ date: 'asc' }, { startTime: 'asc' }] }) : [];
    const evs = [];
    for (const r of rows) evs.push(await this.toEvent(u, r, visible));

    const classes = student ? [] : await this.prisma.class.findMany({ where: visible === null ? {} : { id: { in: visible.length ? visible : [0] } }, orderBy: { name: 'asc' }, include: { teachers: true } });
    const teachers = student ? [] : await this.prisma.staff.findMany({ where: { role: 'giao_vien', ...(admin ? {} : { id: u.entityId }) }, orderBy: { fullName: 'asc' }, select: { id: true, fullName: true } });
    const vehicles = student ? [] : await this.prisma.vehicle.findMany({ orderBy: { name: 'asc' } });
    const tlist = (c: any, k: 'lt' | 'th') => { const ids = c.teachers.filter((t: any) => t.kind === k).map((t: any) => t.staffId); const one = k === 'lt' ? c.theoryTeacherId : c.practiceTeacherId; if (one && !ids.includes(one)) ids.unshift(one); return ids; };
    return {
      token: await this.token(u), student, admin, today, date, from, to,
      initial_event: initial, initial_view: ['month', 'week', 'day'].includes(q.che_do) ? q.che_do : 'month', class_filter: admin ? Number(q.lop) || 0 : 0, teacher_filter: admin ? Number(q.giao_vien) || 0 : 0, vehicle_filter: Number(q.xe) || 0, type_filter: String(q.loai ?? ''),
      events: evs,
      classes: classes.map((c) => ({ id: c.id, name: c.name, theory_teacher: c.theoryTeacherId ?? 0, teachers_lt: tlist(c, 'lt'), teachers_th: tlist(c, 'th'), practice_teacher: c.practiceTeacherId ?? 0, location: c.location ?? '', license: c.licenseClass ?? '' })),
      teachers: teachers.map((t) => ({ id: t.id, name: t.fullName })),
      vehicles: vehicles.map((v) => ({ id: v.id, name: v.plateNumber + (v.vehicleType?.trim() ? ' · ' + v.vehicleType.trim() : '') + (v.licenseClass?.trim() ? ' · Hạng ' + v.licenseClass.trim() : '') })),
      students: student ? [] : await this.studentOptions(u),
      practice_categories: PRACTICE_CATEGORIES, types: SESSION_TYPES,
    };
  }

  /** flow_student_options(): học viên đang học (chọn trong hộp thoại) kèm số buổi đã học theo loại. */
  private async studentOptions(u: AuthUser) {
    const vis = await this.scope.visibleClassIds(u);
    const rows = await this.prisma.student.findMany({ where: { status: { notIn: INACTIVE_STATUSES }, classId: vis === null ? { gt: 0 } : { in: vis.length ? vis : [0] } }, orderBy: { fullName: 'asc' }, take: 1000, select: { id: true, fullName: true, classId: true, status: true } });
    const att = await this.prisma.attendance.findMany({ where: { attendanceStatus: 'co_mat', studentId: { in: rows.map((r) => r.id) } }, select: { studentId: true, session: { select: { type: true } } } });
    const done = new Map<number, Record<string, number>>();
    for (const a of att) { const m = done.get(a.studentId) ?? {}; m[a.session.type] = (m[a.session.type] ?? 0) + 1; done.set(a.studentId, m); }
    return rows.map((r) => ({ prog: {}, id: r.id, name: r.fullName, class_id: r.classId ?? 0, active: ['Đã duyệt hồ sơ', 'Đang học', 'Chờ thi'].includes(r.status), done: done.get(r.id) ?? {} }));
  }

  private toInput(b: Record<string, any>): SessionInput {
    // Số km: bỏ trống = 0; có nhập thì phải là số hợp lệ và không âm (như calendar.php)
    const rawKm = b.so_km;
    if (rawKm !== undefined && rawKm !== null && String(rawKm).trim() !== '' && !Number.isFinite(Number(rawKm))) err(409, 'Số km cần là một số hợp lệ.', 'distance');
    if (Number(rawKm || 0) < 0) err(409, 'Số km phải là số không âm.', 'distance');
    const ids = typeof b.participants_csv === 'string' ? [...new Set(b.participants_csv.split(/[,\s]+/).map(Number).filter((n: number) => n > 0))] as number[] : null;
    const type = sanitizeText(b.loai);
    const single = type === 'Thực hành' && !ids?.length && b.hoc_vien_id ? [Number(b.hoc_vien_id)] : [];
    return { classId: Number(b.lop_id) || 0, teacherId: Number(b.giao_vien_id) || 0, vehicleId: Number(b.xe_id) || 0, date: sanitizeText(b.ngay), startTime: sanitizeText(b.gio_bat_dau), endTime: sanitizeText(b.gio_ket_thuc), type,
      category: sanitizeText(b.hang_muc), content: sanitizeText(b.noi_dung), location: sanitizeText(b.san_tap), room: sanitizeText(b.phong), km: Number(b.so_km) || 0, participantIds: ids ?? single, allocationMode: 'individual' };
  }

  /** calendar_notice(): báo học viên của lớp và giáo viên liên quan. */
  private async notice(id: number, before: any, after: any, action: 'create' | 'save' | 'move' | 'delete') {
    try {
      const label = { create: 'Lịch học mới', save: 'Lịch học đã thay đổi', move: 'Lịch học đã thay đổi', delete: 'Lịch học đã hủy' }[action];
      const m = after ?? before, cls = await this.prisma.class.findUnique({ where: { id: m.classId ?? 0 }, select: { name: true } });
      let msg = `${cls?.name ?? ''}: ${m.date} ${m.startTime}–${m.endTime}, ${m.type}. ${m.location ?? ''}`;
      if (before && after) msg += ` Lịch trước: ${before.date} ${before.startTime}–${before.endTime}.`;
      const src = `calendar-${id}-${randomBytes(6).toString('hex')}`;
      for (const classId of [...new Set([before?.classId, after?.classId].filter(Boolean))] as number[]) {
        const ids = new Set((await this.prisma.student.findMany({ where: { classId, status: { notIn: INACTIVE_STATUSES } }, select: { id: true } })).map((s) => s.id));
        for (const st of [before, after]) if (st?.classId === classId) for (const g of st.guests ?? []) ids.add(g);
        for (const sid of ids) {
          const hit = [before, after].some((st) => st && st.classId === classId && ((!st.participants?.length || st.participants.includes(sid)) && !(st.excluded ?? []).includes(sid)));
          if (hit) await this.notify.send('hoc_vien', sid, 'schedule', label, msg, `${src}-hv-${sid}`);
        }
      }
      for (const t of [...new Set([before?.teacherId, after?.teacherId].filter(Boolean))] as number[]) await this.notify.send('giao_vien', t, 'schedule', label, msg, `${src}-gv-${t}`);
    } catch (e) { console.error('Thông báo lịch lỗi:', (e as Error).message); }
  }
  private snap(r: any) { const p = this.partsOf(r); return { classId: r.classId, teacherId: r.teacherId, date: dbToDate(r.date), startTime: r.startTime, endTime: r.endTime, type: r.type, location: r.location, participants: p.p, excluded: p.x, guests: p.g }; }

  async write(u: AuthUser, b: Record<string, any>) {
    for (const v of Object.values(b)) if (typeof v === 'object' && v !== null) err(400, 'Dữ liệu lịch không hợp lệ.', 'input');
    const action = String(b.calendar_action ?? '').replace(/[^a-z0-9_-]/gi, '').toLowerCase(), id = Math.max(0, parseInt(String(b.id ?? '0'), 10) || 0), revision = String(b.revision ?? '');
    if (action === 'free_teachers') {
      if (!isOffice(u)) err(403, 'Không có quyền.', 'forbidden');
      return { teachers: await this.freeTeachers(String(b.ngay ?? ''), String(b.gio_bat_dau ?? ''), String(b.gio_ket_thuc ?? ''), id, Number(b.lop_id) || 0, String(b.loai ?? '')) };
    }
    if (action === 'save' && !id) {
      const tok = String(b.operation_token ?? '');
      if (!/^[a-f0-9]{32}$/.test(tok) || !(await this.prisma.businessToken.findUnique({ where: { token: tok } }))) err(409, 'Biểu mẫu đã xử lý hoặc hết hạn. Hãy tải lại lịch.', 'token');
    }
    if (isStudent(u)) err(403, 'Bạn không có quyền thay đổi lịch.', 'forbidden');
    let savedId = id;
    if (action === 'adjust') await this.adjust(u, id, b, revision);
    else if (['save', 'move', 'delete'].includes(action)) savedId = await this.writeSession(u, action as any, id, b, revision);
    else err(409, 'Thao tác không hợp lệ.', 'action');
    if (action === 'save' && !id) await this.prisma.businessToken.deleteMany({ where: { token: String(b.operation_token ?? '') } });
    return { event: action === 'delete' ? null : await this.eventById(u, savedId), id: savedId, operation_token: await this.token(u) };
  }

  private async writeSession(u: AuthUser, action: 'save' | 'move' | 'delete', id: number, b: Record<string, any>, revision: string): Promise<number> {
    if ((action === 'delete' || action === 'move') && !id) err(409, 'Không tìm thấy buổi học.', 'id');
    let before: any = null, beforeSnap: any = null;
    if (id) {
      const r = await this.prisma.session.findUnique({ where: { id }, include: CalendarService.INCLUDE });
      const vis = await this.scope.visibleClassIds(u);
      const editable = !!r && (vis === null || (!!r.classId && vis.includes(r.classId))) && (isOffice(u) || r.teacherId === u.entityId);
      if (!r || !editable) err(403, 'Buổi học không hợp lệ hoặc ngoài phạm vi phụ trách.', 'forbidden');
      if (!revision || revision !== sessionRevision(r, this.partsOf(r))) err(409, 'Lịch đã được cập nhật. Hãy tải lại lịch trước khi thao tác.', 'stale');
      if (r!.attendance.length) err(409, 'Buổi đã điểm danh: không đổi hoặc hủy trực tiếp để giữ chính xác tiến độ học.', 'attendance');
      before = r; beforeSnap = this.snap(r);
    }
    try {
      if (action === 'delete') { await this.sessions.remove(u, id); await this.notice(id, beforeSnap, null, 'delete'); return id; }
      let input = this.toInput(b);
      if (!input.teacherId) { const k = input.classId ? await this.prisma.class.findUnique({ where: { id: input.classId }, select: { theoryTeacherId: true, practiceTeacherId: true } }) : null; input.teacherId = isOffice(u) ? (input.type === 'Thực hành' ? k?.practiceTeacherId : k?.theoryTeacherId) ?? 0 : u.entityId; }
      if (action === 'move') {
        const p = this.partsOf(before);
        input = { classId: before.classId, teacherId: before.teacherId, vehicleId: before.vehicleId, type: before.type, category: before.category, content: before.content, location: before.location, room: before.room, km: Number(before.km), participantIds: p.p, excludedIds: p.x, guestIds: p.g,
          date: String(b.ngay ?? dbToDate(before.date)), startTime: String(b.gio_bat_dau ?? before.startTime), endTime: String(b.gio_ket_thuc ?? before.endTime), allocationMode: before.allocationMode };
      } else if (id) {
        const p = this.partsOf(before);
        if (typeof b.participants_csv !== 'string') input.participantIds = p.p;
        input.excludedIds = p.x; input.guestIds = p.g;
        if (before.type === 'Thực hành' && input.type !== 'Thực hành' && (p.p.length || before.studentId)) err(409, 'Buổi thực hành đã chọn học viên không đổi sang loại buổi khác.', 'type');
        if (Number(input.classId) !== before.classId) err(409, 'Không đổi lớp của buổi học đã tạo. Hãy tạo buổi cho lớp mới và xử lý buổi cũ riêng để tránh chuyển nhầm danh sách điểm danh.', 'class_change');
      }
      const ev = id ? await this.sessions.update(u, id, input) : await this.sessions.create(u, input);
      const after = await this.prisma.session.findUnique({ where: { id: ev.id }, include: CalendarService.INCLUDE });
      await this.notice(ev.id, beforeSnap, after ? this.snap(after) : null, !id ? 'create' : action);
      return ev.id;
    } catch (e: any) {
      if (e instanceof HttpException && !(e.getResponse() as any)?.code) { const st = e.getStatus() === 403 ? 403 : 409; err(st, String((e.getResponse() as any)?.message ?? e.message), st === 403 ? 'forbidden' : 'conflict'); }
      throw e;
    }
  }

  /** calendar_adjust(): quản trị chỉnh ngày/giờ buổi ĐÃ điểm danh, bắt buộc có lý do. */
  private async adjust(u: AuthUser, id: number, b: Record<string, any>, revision: string) {
    if (!isAdmin(u)) err(403, 'Chỉ quản lý được điều chỉnh buổi đã điểm danh.', 'forbidden');
    const reason = sanitizeTextarea(b.adjust_reason).trim();
    if (!reason) err(409, 'Cần ghi lý do điều chỉnh.', 'reason');
    const ngay = sanitizeText(b.ngay), s = sanitizeText(b.gio_bat_dau), e = sanitizeText(b.gio_ket_thuc);
    if (!isDate(ngay)) err(409, 'Ngày học không hợp lệ.', 'date');
    if (!isHM(s) || !isHM(e)) err(409, 'Giờ không hợp lệ.', 'time');
    if (s >= e) err(409, 'Giờ kết thúc phải sau giờ bắt đầu.', 'time');
    await this.sessions.withLock(async (tx) => {
      const r = await tx.session.findUnique({ where: { id }, include: CalendarService.INCLUDE });
      if (!r) err(409, 'Không tìm thấy buổi học.', 'id');
      if (!revision || revision !== sessionRevision(r, this.partsOf(r))) err(409, 'Lịch đã được cập nhật. Hãy tải lại lịch trước khi thao tác.', 'stale');
      if (!r.attendance.length) err(409, 'Buổi chưa điểm danh: hãy sửa lịch trực tiếp.', 'attendance');
      const duration = (toMinutes(e) - toMinutes(s)) / 60;
      const max = Number((await tx.attendance.aggregate({ where: { sessionId: id }, _max: { hours: true } }))._max.hours ?? 0);
      if (max > duration + 0.001) err(409, `Thời lượng mới ngắn hơn số giờ đã điểm danh (${max} giờ).`, 'duration');
      const p = this.partsOf(r);
      const students = await this.sessions.studentsCtx(tx, [...p.p, ...p.x, ...p.g]);
      const conflicts = sessionConflicts({ classId: r.classId, teacherId: r.teacherId, vehicleId: r.vehicleId, date: ngay, start: s, end: e, room: r.room, studentIds: p.p }, await this.sessions.dayRows(tx, ngay, id), students);
      if (conflicts.length) err(409, conflicts.join(' | '), 'conflict');
      await tx.session.update({ where: { id }, data: { date: dateToDb(ngay), startTime: s, endTime: e } });
      await this.audit.log(u, 'update', 'lich-hoc', id, 'Điều chỉnh buổi đã điểm danh', { before: { date: dbToDate(r.date), start: r.startTime, end: r.endTime }, after: { date: ngay, start: s, end: e }, reason });
    });
  }

  /** load_free_teachers(). */
  async freeTeachers(date: string, start: string, end: string, exclude: number, classId: number, loai: string) {
    const a = toMinutes(start), z = toMinutes(end);
    if (!isDate(date) || a < 0 || z <= a) return [];
    const rows = await this.prisma.session.findMany({ where: { date: dateToDb(date), ...(exclude ? { id: { not: exclude } } : {}), teacherId: { not: null } }, select: { teacherId: true, startTime: true, endTime: true } });
    const busy = new Map<number, string>();
    for (const r of rows) { const s = toMinutes(r.startTime), e = toMinutes(r.endTime); if (s >= 0 && e > s && (a >= e || z <= s)) continue; busy.set(r.teacherId!, `Đã có buổi ${r.startTime}–${r.endTime}`); }
    const teachers = await this.prisma.staff.findMany({ where: { role: 'giao_vien' }, orderBy: { fullName: 'asc' }, select: { id: true, fullName: true } });
    const slots = await this.prisma.teacherSlot.findMany({ where: { status: 'approved', dateFrom: { lte: dateToDb(date) }, dateTo: { gte: dateToDb(date) }, teacherId: { in: teachers.map((t) => t.id) } } });
    let pref: number[] = [];
    if (classId) { const c = await this.prisma.class.findUnique({ where: { id: classId }, include: { teachers: true } }); if (c) { const k = loai === 'Thực hành' ? 'th' : 'lt'; pref = c.teachers.filter((t) => t.kind === k).map((t) => t.staffId); const one = k === 'th' ? c.practiceTeacherId : c.theoryTeacherId; if (one && !pref.includes(one)) pref.unshift(one); } }
    let out = teachers.map((t) => {
      let reason = busy.get(t.id) ?? '';
      if (!reason) { const mine = slots.filter((x) => x.teacherId === t.id).map((x) => ({ slotType: x.slotType, timeFrom: x.timeFrom, timeTo: x.timeTo, dateFrom: dbToDate(x.dateFrom), dateTo: dbToDate(x.dateTo), weekdays: x.weekdays, status: x.status })); if (availabilityErrors(mine, date, start, end).length) reason = 'Nghỉ / ngoài giờ nhận dạy'; }
      return { id: t.id, name: t.fullName, free: reason === '', reason, class: pref.includes(t.id) };
    });
    if (pref.length) out = out.filter((o) => o.class);
    return out.sort((x, y) => Number(y.free) - Number(x.free) || Number(y.class) - Number(x.class) || x.name.localeCompare(y.name));
  }
}

@Controller('calendar')
export class CalendarController {
  constructor(private s: CalendarService) {}
  @Get('config') config(@CurrentUser() u: AuthUser, @Query() q: any) { return this.s.config(u, q); }
  @Get('event') one(@CurrentUser() u: AuthUser, @Query('id') id?: string) { return this.s.one(u, Number(id) || 0); }
  @Post('write') write(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.write(u, b); }
}
