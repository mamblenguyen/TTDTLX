/** Lịch tuần/tháng/ngày (port của views/lich-ca-nhan.php + calendar.php): cấu hình, ghi lịch (save/move/delete/adjust), giáo viên rảnh. */
import { DAT_CAT, NOI_O_SELECT, coDiemDen, datChoThay, nguoiHoc, ownerOfSrc, ruocCfg } from '../common/diem-den';
import { lessonEnd } from '../common/pickup';
import { Body, Controller, ForbiddenException, Get, HttpException, Injectable, Post, Query } from '@nestjs/common';
import { xeLabel } from '../common/xe-label';
import { createHash, randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { ScopeService } from '../common/scope.service';
import { AuditService } from '../common/audit.service';
import { NotifyService } from '../common/notify.service';
import { CurrentUser } from '../auth/decorators';
import { AuthUser, canAccess, isAdmin, isOffice, isScheduler, isStudent } from '../auth/access';
import { INACTIVE_STATUSES, SESSION_CATEGORIES, SESSION_TYPES } from '../common/constants';
import { addDays, dateToDb, dbToDate, isDate, isHM, nowVN, toMinutes } from '../common/time';
import { sanitizeText, sanitizeTextarea } from '../common/fee-schedule';
import { hoSoThuIds } from '../common/ho-so-thu';
import { changeParts, dayFull, recentChange, vnStamp } from '../common/schedule-change';
import { availabilityErrors, sessionConflicts, teacherIssues } from '../common/rules';
import { SessionInput, SessionsService } from './sessions.service';
import { PickupService } from './pickup.service';
import { TheoryService } from './theory.service';
import { SettingsService } from '../common/settings.service';
import { GHEP_RUOC_KEY, normalizeGhepRuoc, rideCode } from '../common/ghep-ruoc';
import { confirmState } from '../common/theory';

import { TEACHER_STAFF } from '../common/teacher-staff';
const err = (status: number, message: string, code: string): never => { throw new HttpException({ message, code }, status); };
const firstOfMonth = (d: string, delta: number) => { const [y, m] = d.split('-').map(Number); const x = new Date(Date.UTC(y, m - 1 + delta, 1)); return x.toISOString().slice(0, 10); };
const lastOfMonth = (d: string, delta: number) => { const [y, m] = d.split('-').map(Number); const x = new Date(Date.UTC(y, m + delta, 0)); return x.toISOString().slice(0, 10); };
const PRACTICE_CATEGORIES = { san_tho: 'Thực hành sân thô (tối đa 3 học viên)', sa_hinh: 'Thực hành sa hình', duong_truong: 'Thực hành đường trường (DAT)', thi_thu: 'Thực hành thi thử' };

export const sessionRevision = (r: any, parts: { p: number[]; x: number[]; g: number[] }) =>
  createHash('sha256').update(JSON.stringify([r.id, r.classId, r.teacherId, r.vehicleId, dbToDate(r.date), r.startTime, r.endTime, r.type, r.category, r.content, r.location, r.room, Number(r.km), r.studentId, parts.p, parts.x, parts.g, r.destination ?? ''])).digest('hex');

@Injectable()
export class CalendarService {
  constructor(private prisma: PrismaService, private scope: ScopeService, private audit: AuditService, private notify: NotifyService, private sessions: SessionsService, private theory: TheoryService, private pickup: PickupService, private settings: SettingsService) {}

  private namesCache: { at: number; t: Map<number, string>; v: Map<number, string>; ten: Map<number, string> } | null = null;
  /** Tên giáo viên/xe để mô tả đổi lịch (nhớ 10 giây để không truy vấn lặp cho từng buổi). */
  private async nameMaps() {
    if (this.namesCache && Date.now() - this.namesCache.at < 10_000) return this.namesCache;
    const t = new Map((await this.prisma.staff.findMany({ select: { id: true, fullName: true } })).map((x) => [x.id, x.fullName])), xe = await this.prisma.vehicle.findMany({ select: { id: true, plateNumber: true, name: true } });
    const v = new Map(xe.map((x) => [x.id, x.plateNumber])), ten = new Map(xe.map((x) => [x.id, xeLabel(x)]));
    return (this.namesCache = { at: Date.now(), t, v, ten });
  }
  /** Hồ sơ thử (nhớ 10 giây) để gắn nhãn "THỬ" cho buổi có học viên thử. */
  private thuCache: { at: number; ids: Set<number> } | null = null;
  private async thuSet() {
    if (this.thuCache && Date.now() - this.thuCache.at < 10_000) return this.thuCache.ids;
    const ids = new Set(await hoSoThuIds(this.prisma)); this.thuCache = { at: Date.now(), ids }; return ids;
  }
  private async token(u: AuthUser) { const token = randomBytes(16).toString('hex'); await this.prisma.businessToken.create({ data: { token, actionName: 'calendar', accountId: u.accountId } }); return token; }

  private partsOf(r: any) {
    const ps = r.participants ?? [];
    const by = (k: string) => ps.filter((p: any) => p.kind === k).map((p: any) => p.studentId).sort((a: number, b: number) => a - b);
    return { p: by('participant'), x: by('excluded'), g: by('guest') };
  }

  /** calendar_event(): dạng sự kiện mà JS lịch cần. */
  private async toEvent(u: AuthUser, r: any, visible: number[] | null, pk?: { pickups: any[]; source: any[] }) {
    const classOk = !isStudent(u) && (visible === null || (!r.classId ? r.teacherId === u.entityId : visible.includes(r.classId)));
    // Buổi lý thuyết chung (không thuộc lớp nào): không sửa bằng form buổi học thường; đổi giờ/link/giáo viên ở Cài đặt → Lịch lý thuyết.
    const theory = !r.classId && (r.data as any)?.theory === true;
    const editable = theory ? isOffice(u) : classOk && (isOffice(u) || r.teacherId === u.entityId);
    const locked = (r.attendance?.length ?? (await this.prisma.attendance.count({ where: { sessionId: r.id } }))) > 0;
    const parts = this.partsOf(r);
    // buổi DAT có rước: học viên thấy giờ học thật; nhân viên, thầy thấy giờ bận (có kèm lesson_end)
    const ruocMin = r.category === 'duong_truong' ? ((await this.prisma.pickupRequest.aggregate({ where: { datSessionId: r.id }, _sum: { extraMinutes: true } }))._sum.extraMinutes ?? 0) : 0;
    const lessonEndAt = ruocMin ? lessonEnd(r.startTime, r.endTime, ruocMin) : '';
    const e: Record<string, any> = {
      id: r.id, class_id: r.classId ?? 0, class_name: r.class?.name ?? (theory ? (r.content || 'Lý thuyết') : ''), date: dbToDate(r.date), start: r.startTime, end: isStudent(u) && lessonEndAt ? lessonEndAt : r.endTime, lesson_end: lessonEndAt, type: r.type, content: r.content ?? '',
      teacher_id: r.teacherId ?? 0, teacher_name: r.teacher?.fullName ?? '', vehicle_id: r.vehicleId ?? 0, vehicle_name: r.vehicle ? (isStudent(u) ? r.vehicle.plateNumber : xeLabel(r.vehicle)) : '',
      participants: parts.p, student_id: r.studentId ?? 0, student_name: r.student?.fullName ?? '', category: r.category ?? '', room: r.room ?? '', location: r.location ?? '', destination: r.destination ?? '', distance: Number(r.km),
      editable: editable && !locked, attendance_locked: locked,
    };
    if (!isStudent(u)) { const thu = await this.thuSet(); if (thu.size && [...parts.p, ...(r.studentId ? [r.studentId] : [])].some((id: number) => thu.has(id))) e.thu = true; }   // buổi có hồ sơ thử
    if (pk?.pickups.length) e.pickups = pk.pickups;          // buổi DAT: học viên thầy phải đi rước
    if (pk?.source.length) e.pickup_source = pk.source;      // buổi sân thô / cảm ứng: học viên cần rước và đã ghép vào buổi DAT nào
    const ch = recentChange(r.history); if (ch) { const m = await this.nameMaps(); e.changed = { at: vnStamp(ch.at), by: ch.by ?? '', parts: changeParts(ch, m.t, isStudent(u) ? m.v : m.ten) }; }
    if (theory) {
      e.theory = true; e.can_manage = isOffice(u);
      if (isStudent(u)) { // học viên: trạng thái nút "Xác nhận tham gia" trong popup
        const done = (r.participants ?? []).some((p: any) => p.kind === 'confirmed' && p.studentId === u.entityId) || (r.attendance ?? []).some((a: any) => a.studentId === u.entityId && a.attendanceStatus === 'co_mat');
        e.confirm = { state: confirmState(dbToDate(r.date), r.startTime, nowVN()), done };
      }
    }
    if ((editable || (theory && !isStudent(u) && (isOffice(u) || r.teacherId === u.entityId))) && (canAccess(u, 'lich-nghiep-vu') || isScheduler(u))) e.attendance_url = `/admin/lich-nghiep-vu?session_id=${r.id}`;
    if (editable && !locked) e.revision = sessionRevision(r, parts);
    if (locked && isOffice(u)) e.adjust_revision = sessionRevision(r, parts);
    return e;
  }
  private static INCLUDE = { class: { select: { name: true } }, teacher: { select: { fullName: true } }, vehicle: { select: { plateNumber: true, name: true } }, student: { select: { fullName: true } }, participants: true, attendance: { select: { id: true } } } as const;

  private async eventById(u: AuthUser, id: number) {
    const r = await this.prisma.session.findUnique({ where: { id }, include: CalendarService.INCLUDE });
    if (!r) return null;
    const e = await this.toEvent(u, r, await this.scope.visibleClassIds(u), (await this.pickup.infoFor(u, [r])).get(r.id));
    const dr = (await this.datRides(u, [r])).get(r.id); if (dr) e.dat_rides = dr;
    Object.assign(e, (await this.diemDen(u, [r])).get(r.id));
    return e;
  }

  /**
   * Ghép rước DAT của từng buổi DAT: học viên được đón, giờ đón, điểm đón. Nhân viên / thầy thấy đủ (kể cả SĐT học viên được đón);
   * học viên chỉ thấy lượt rước của chính mình (không lộ người cùng xe).
   */
  private async datRides(u: AuthUser, rows: any[]): Promise<Map<number, any[]>> {
    const out = new Map<number, any[]>(), ids = rows.filter((r) => r.category === 'duong_truong').map((r) => r.id);
    if (!ids.length) return out;
    const list = await this.prisma.datRide.findMany({ where: { sessionId: { in: ids }, status: { in: ['da_xep', 'cho'] }, ...(isStudent(u) ? { studentId: u.entityId } : {}) }, include: { point: true, student: { select: { fullName: true, phone: true } } }, orderBy: { id: 'asc' } });
    for (const x of list) {
      const p = x.point, item = { ma_ghep: rideCode(x.id), trang_thai: x.status, gio_don: x.gioDon, tra_loi: x.traLoi, diem_don: p ? { ten: p.name, dia_chi: p.address, tinh: p.province, lat: p.lat, lng: p.lng, ghi_chu: p.note } : null,
        ...(isStudent(u) ? {} : { hoc_vien: x.student.fullName, sdt: x.student.phone ?? '' }) };
      (out.get(x.sessionId!) ?? out.set(x.sessionId!, []).get(x.sessionId!)!).push(item);
    }
    return out;
  }

  /** Buổi DAT (nhân viên, thầy): điểm đến tự gán hay chọn tay, cờ cần nhân viên chọn điểm đến, cờ buổi ghép lệch điểm đến. */
  private async diemDen(u: AuthUser, rows: any[]): Promise<Map<number, Record<string, unknown>>> {
    const out = new Map<number, Record<string, unknown>>(), dat = isStudent(u) ? [] : rows.filter((r) => r.category === DAT_CAT); if (!dat.length) return out;
    const cfg = await ruocCfg(this.prisma), st = new Map((await this.prisma.student.findMany({ where: { id: { in: [...new Set(dat.flatMap(nguoiHoc))] } }, select: NOI_O_SELECT })).map((x) => [x.id, x]));
    for (const r of dat) { const c = coDiemDen(r, st, cfg); out.set(r.id, { destination_auto: ownerOfSrc(r.destinationSrc) > 0, ...(c.can_chon ? { can_chon_diem_den: true } : {}), ...(c.lech ? { lech_diem_den: true } : {}) }); }
    return out;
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
    const pk = await this.pickup.infoFor(u, rows);
    const dr = await this.datRides(u, rows), dd = await this.diemDen(u, rows);
    for (const r of rows) { const e = await this.toEvent(u, r, visible, pk.get(r.id)); const x = dr.get(r.id); if (x) e.dat_rides = x; Object.assign(e, dd.get(r.id)); evs.push(e); }
    // hạng của từng buổi (lớp + học viên tham gia) để lọc lịch theo nhiều hạng
    const stuIds = [...new Set(evs.flatMap((e: any) => [...(e.participants ?? []), e.student_id]).filter((n: number) => n > 0))] as number[], clsIds = [...new Set(evs.map((e: any) => e.class_id).filter((n: number) => n > 0))] as number[];
    const stuLic = new Map((stuIds.length ? await this.prisma.student.findMany({ where: { id: { in: stuIds } }, select: { id: true, licenseClass: true } }) : []).map((s) => [s.id, s.licenseClass]));
    const clsLic = new Map((clsIds.length ? await this.prisma.class.findMany({ where: { id: { in: clsIds } }, select: { id: true, licenseClass: true } }) : []).map((c) => [c.id, c.licenseClass]));
    for (const e of evs as any[]) e.hang = [...new Set([clsLic.get(e.class_id), ...(e.participants ?? []).map((id: number) => stuLic.get(id)), stuLic.get(e.student_id)].filter(Boolean))];
    const classes = student ? [] : await this.prisma.class.findMany({ where: visible === null ? {} : { id: { in: visible.length ? visible : [0] } }, orderBy: { name: 'asc' }, include: { teachers: true } });
    const teachers = student ? [] : await this.prisma.staff.findMany({ where: { AND: [TEACHER_STAFF], ...(admin ? {} : { id: u.entityId }) }, orderBy: { fullName: 'asc' }, select: { id: true, fullName: true, teacherType: true } });
    const vehicles = student ? [] : await this.prisma.vehicle.findMany({ orderBy: { name: 'asc' } });
    const tlist = (c: any, k: 'lt' | 'th') => { const ids = c.teachers.filter((t: any) => t.kind === k).map((t: any) => t.staffId); const one = k === 'lt' ? c.theoryTeacherId : c.practiceTeacherId; if (one && !ids.includes(one)) ids.unshift(one); return ids; };
    return {
      token: await this.token(u), student, admin, today, date, from, to,
      initial_event: initial, initial_view: ['month', 'week', 'day'].includes(q.che_do) ? q.che_do : 'month', class_filter: admin ? Number(q.lop) || 0 : 0, teacher_filter: admin ? Number(q.giao_vien) || 0 : 0, vehicle_filter: Number(q.xe) || 0, type_filter: String(q.loai ?? ''),
      events: evs,
      classes: classes.map((c) => ({ id: c.id, name: c.name, theory_teacher: c.theoryTeacherId ?? 0, teachers_lt: tlist(c, 'lt'), teachers_th: tlist(c, 'th'), practice_teacher: c.practiceTeacherId ?? 0, location: c.location ?? '', license: c.licenseClass ?? '' })),
      teachers: teachers.map((t) => ({ id: t.id, name: t.fullName, type: t.teacherType ?? '' })),
      vehicles: vehicles.map((v) => ({ id: v.id, off: (v.data as any)?.training_off === true, name: xeLabel(v) + (v.vehicleType?.trim() ? ' · ' + v.vehicleType.trim() : '') + (v.licenseClass?.trim() ? ' · Hạng ' + v.licenseClass.trim() : '') })),
      students: student ? [] : await this.studentOptions(u),
      practice_categories: PRACTICE_CATEGORIES, types: SESSION_TYPES,
      ...(await this.settings.get(GHEP_RUOC_KEY, null).then((raw) => { const g = normalizeGhepRuoc(raw); return { destinations: g.tinhDiemDen, destination_default: g.diemDenMacDinh }; })),
    };
  }

  /** flow_student_options(): học viên đang học (chọn trong hộp thoại) kèm số buổi đã học theo loại. */
  private async studentOptions(u: AuthUser) {
    const vis = await this.scope.visibleClassIds(u);
    const rows = await this.prisma.student.findMany({ where: { status: { notIn: INACTIVE_STATUSES }, ...(vis === null ? {} : { OR: [{ classId: { in: vis.length ? vis : [0] } }, { id: { in: await this.scope.taughtStudentIds(u) } }] }) }, orderBy: { fullName: 'asc' }, take: 1000, select: { id: true, fullName: true, classId: true, status: true, phone: true, cccd: true, profileCode: true, licenseClass: true } });
    const att = await this.prisma.attendance.findMany({ where: { attendanceStatus: 'co_mat', studentId: { in: rows.map((r) => r.id) } }, select: { studentId: true, session: { select: { type: true } } } });
    const done = new Map<number, Record<string, number>>();
    for (const a of att) { const m = done.get(a.studentId) ?? {}; m[a.session.type] = (m[a.session.type] ?? 0) + 1; done.set(a.studentId, m); }
    return rows.map((r) => ({ prog: {}, id: r.id, name: r.fullName, phone: r.phone ?? '', code: r.profileCode ?? '', hang: r.licenseClass ?? '', ...(isOffice(u) ? { cccd: r.cccd ?? '' } : {}), class_id: r.classId ?? 0, active: ['Đã duyệt hồ sơ', 'Đang học', 'Chờ thi'].includes(r.status), done: done.get(r.id) ?? {} }));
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
      category: sanitizeText(b.hang_muc), content: sanitizeText(b.noi_dung), location: sanitizeText(b.san_tap), room: sanitizeText(b.phong), km: Number(b.so_km) || 0, participantIds: ids ?? single, allocationMode: 'individual',
      ...(b.diem_den !== undefined ? { destination: sanitizeText(b.diem_den) || null } : {}) };   // điểm đến (tỉnh) của buổi DAT: chỉ đổi khi form gửi ô này
  }

  /** calendar_notice(): báo học viên của lớp và giáo viên liên quan. */
  /** khongBao: chỉ báo giáo viên, không báo học viên (nhân viên chọn "Hủy, không báo học viên"). */
  private async notice(id: number, before: any, after: any, action: 'create' | 'save' | 'move' | 'delete', extra = '', khongBao = false) {
    try {
      const label = { create: 'Lịch học mới', save: 'Lịch học đã thay đổi', move: 'Lịch học đã thay đổi', delete: 'Lịch học đã hủy' }[action];
      const m = after ?? before, cls = await this.prisma.class.findUnique({ where: { id: m.classId ?? 0 }, select: { name: true } });
      const tn = m.teacherId ? (await this.prisma.staff.findUnique({ where: { id: m.teacherId }, select: { fullName: true } }))?.fullName : '';
      const when = (x: any) => `${dayFull(x.date)}, ${x.startTime}–${x.endTime}`;
      const what = SESSION_CATEGORIES[m.category ?? '']?.[0] ?? m.type, ofClass = cls?.name ? ` của lớp ${cls.name}` : '';
      let msg = action === 'delete' ? `Buổi ${what}${ofClass} vào ${when(m)} đã được hủy.` : `${cls?.name ? 'Lớp ' + cls.name + ' · ' : ''}${what}: ${when(m)}${tn ? '. Giáo viên: ' + tn : ''}${m.location ? '. Địa điểm: ' + m.location : ''}.`;
      if (extra) msg += ' ' + extra;
      if (before && after && action !== 'delete') msg += ` Lịch cũ: ${when(before)}. Vui lòng sắp xếp thời gian đến học đúng lịch mới.`;
      const src = `calendar-${id}-${randomBytes(6).toString('hex')}`;
      if (!khongBao) for (const classId of [...new Set([before?.classId, after?.classId].filter(Boolean))] as number[]) {
        const ids = new Set((await this.prisma.student.findMany({ where: { classId, status: { notIn: INACTIVE_STATUSES } }, select: { id: true } })).map((s) => s.id));
        for (const st of [before, after]) if (st?.classId === classId) for (const g of st.guests ?? []) ids.add(g);
        for (const sid of ids) {
          const hit = [before, after].some((st) => st && st.classId === classId && ((!st.participants?.length || st.participants.includes(sid)) && !(st.excluded ?? []).includes(sid)));
          if (hit) await this.notify.send('hoc_vien', sid, 'schedule', label, msg, `${src}-hv-${sid}`);
        }
      }
      // học viên học trực tiếp trong buổi (thực hành không thuộc lớp nào): người tham gia + học viên của buổi, trừ người đã báo theo lớp ở trên
      const direct = new Set<number>();
      for (const st of [before, after]) if (st && !st.classId) { for (const id of st.participants ?? []) direct.add(id); for (const id of st.guests ?? []) direct.add(id); if (st.studentId) direct.add(st.studentId); }
      if (direct.size && !khongBao) {
        const ok = new Set((await this.prisma.student.findMany({ where: { id: { in: [...direct] }, status: { notIn: INACTIVE_STATUSES } }, select: { id: true } })).map((x) => x.id));
        for (const sid of ok) await this.notify.send('hoc_vien', sid, 'schedule', label, msg, `${src}-hv-${sid}`);
      }
      // buổi DAT bị hủy: học viên đang được rước theo buổi đó cần biết để sắp xếp lại
      if (action === 'delete' && !khongBao) for (const sid of before?.pickupStudents ?? []) await this.notify.send('hoc_vien', sid, 'schedule', 'Lịch rước cần sắp xếp lại', `Buổi DAT ${when(before)} đã hủy nên lượt rước của bạn trong ngày đó chưa còn. Trung tâm sẽ sắp xếp lại và báo bạn.`, `${src}-pk-${sid}`);
      const dcho = action === 'delete' ? '' : await datChoThay(this.prisma, id).catch(() => '');   // chỉ thầy nhận điểm đến, tỉnh nơi ở và chỗ đón của từng học viên
      for (const t of [...new Set([before?.teacherId, after?.teacherId].filter(Boolean))] as number[]) await this.notify.send('giao_vien', t, 'schedule', label, dcho ? `${msg} ${dcho}` : msg, `${src}-gv-${t}`);
    } catch (e) { console.error('Thông báo lịch lỗi:', (e as Error).message); }
  }
  private snap(r: any) { const p = this.partsOf(r); return { classId: r.classId, teacherId: r.teacherId, date: dbToDate(r.date), startTime: r.startTime, endTime: r.endTime, type: r.type, location: r.location, participants: p.p, excluded: p.x, guests: p.g, studentId: r.studentId ?? null, category: r.category ?? '' }; }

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
    let savedId = id; const repeat: { created: number; skipped: string[] } = { created: 0, skipped: [] };
    if (action === 'move_student') { if (!isOffice(u)) err(403, 'Chỉ quản lý hoặc người sắp lịch được đổi lịch riêng một học viên.', 'forbidden'); const nid = await this.moveStudent(u, id, b, revision); return { event: await this.eventById(u, nid), id: nid, operation_token: await this.token(u) }; }
    if (action === 'adjust') await this.adjust(u, id, b, revision);
    else if (['save', 'move', 'delete'].includes(action)) savedId = await this.writeSession(u, action as any, id, b, revision, repeat);
    else err(409, 'Thao tác không hợp lệ.', 'action');
    if (action === 'save' && !id) await this.prisma.businessToken.deleteMany({ where: { token: String(b.operation_token ?? '') } });
    return { event: action === 'delete' ? null : await this.eventById(u, savedId), id: savedId, operation_token: await this.token(u), ...(repeat.created || repeat.skipped.length ? { repeat } : {}) };
  }

  private async writeSession(u: AuthUser, action: 'save' | 'move' | 'delete', id: number, b: Record<string, any>, revision: string, repeat?: { created: number; skipped: string[] }): Promise<number> {
    if ((action === 'delete' || action === 'move') && !id) err(409, 'Không tìm thấy buổi học.', 'id');
    let before: any = null, beforeSnap: any = null;
    if (id) {
      const r = await this.prisma.session.findUnique({ where: { id }, include: CalendarService.INCLUDE });
      const vis = await this.scope.visibleClassIds(u);
      const theoryRow = !!r && !r.classId && (r.data as any)?.theory === true;
      const editable = !!r && (theoryRow ? isOffice(u) : (vis === null || (!r.classId ? r.teacherId === u.entityId : vis.includes(r.classId))) && (isOffice(u) || r.teacherId === u.entityId));
      if (!r || !editable) err(403, 'Buổi học không hợp lệ hoặc ngoài phạm vi phụ trách.', 'forbidden');
      if (!revision || revision !== sessionRevision(r, this.partsOf(r))) err(409, 'Lịch đã được cập nhật. Hãy tải lại lịch trước khi thao tác.', 'stale');
      if (r!.attendance.length) err(409, 'Buổi đã điểm danh: không đổi hoặc hủy trực tiếp để giữ chính xác tiến độ học.', 'attendance');
      before = r; beforeSnap = this.snap(r);
      if (action === 'delete') (beforeSnap as any).pickupStudents = (await this.prisma.pickupRequest.findMany({ where: { datSessionId: r!.id }, select: { studentId: true } })).map((x) => x.studentId);
      if (theoryRow) return this.theory.writeFromCalendar(u, action, r, b); // buổi lý thuyết chung không thuộc lớp: không qua kiểm tra lớp của form thường
    }
    let input: SessionInput | null = null;
    try {
      if (action === 'delete') { const kb = String(b.khong_bao ?? '') === '1'; await this.sessions.remove(u, id, { quiet: true, khongBao: kb }); await this.notice(id, beforeSnap, null, 'delete', '', kb); return id; }
      input = this.toInput(b);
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
        if ((Number(input.classId) || 0) !== (before.classId ?? 0)) err(409, 'Không đổi lớp của buổi học đã tạo. Hãy tạo buổi cho lớp mới và xử lý buổi cũ riêng để tránh chuyển nhầm danh sách điểm danh.', 'class_change');
      }
      const ev = id ? await this.sessions.update(u, id, input) : await this.sessions.create(u, input);
      const after = await this.prisma.session.findUnique({ where: { id: ev.id }, include: CalendarService.INCLUDE });
      // Lặp hằng tuần (chỉ khi tạo mới, văn phòng): mỗi tuần một buổi cùng giờ; buổi trùng bị bỏ qua và báo lại. Học viên chỉ nhận MỘT thông báo.
      let extra = '';
      const weeks = Math.min(12, Math.max(1, parseInt(String(b.lap_tuan ?? '1'), 10) || 1));
      if (!id && action === 'save' && weeks > 1 && isOffice(u) && repeat) {
        let last = input.date;
        for (let i = 1; i < weeks; i++) {
          const date = addDays(input.date, 7 * i);
          try { await this.sessions.create(u, { ...input, date }); repeat.created++; last = date; }
          catch (e: any) { repeat.skipped.push(`${dayFull(date)}: ${String((e.getResponse?.() as any)?.message ?? e.message).slice(0, 120)}`); }
        }
        if (repeat.created) extra = `Lịch này lặp lại hằng tuần đến ${dayFull(last)} (thêm ${repeat.created} buổi).`;
      }
      await this.notice(ev.id, beforeSnap, after ? this.snap(after) : null, !id ? 'create' : action, extra);
      return ev.id;
    } catch (e: any) {
      if (e instanceof HttpException && !(e.getResponse() as any)?.code) {
        const st = e.getStatus() === 403 ? 403 : 409, msg = String((e.getResponse() as any)?.message ?? e.message);
        const suggest = st === 409 && isOffice(u) && input && /trùng/i.test(msg) ? await this.suggest(input, id).catch(() => undefined) : undefined;
        throw new HttpException({ message: msg, code: st === 403 ? 'forbidden' : 'conflict', ...(suggest ? { suggest } : {}) }, st);
      }
      throw e;
    }
  }

  /**
   * Đổi lịch RIÊNG một học viên trong buổi có nhiều học viên: học viên rời buổi cũ (các bạn còn lại giữ nguyên) sang một buổi mới
   * cùng loại, cùng lớp/thầy/xe (có thể đổi thầy, xe). Lỗi ở buổi mới thì trả học viên về buổi cũ.
   */
  private async moveStudent(u: AuthUser, id: number, b: Record<string, any>, revision: string): Promise<number> {
    const studentId = Math.max(0, parseInt(String(b.student_id ?? '0'), 10) || 0);
    const r = id ? await this.prisma.session.findUnique({ where: { id }, include: CalendarService.INCLUDE }) : null;
    if (!r || !studentId) err(409, 'Không tìm thấy buổi học hoặc học viên.', 'id');
    if (!revision || revision !== sessionRevision(r, this.partsOf(r))) err(409, 'Lịch đã được cập nhật. Hãy tải lại lịch trước khi thao tác.', 'stale');
    if (r!.attendance.length) err(409, 'Buổi đã điểm danh: không đổi trực tiếp để giữ chính xác tiến độ học.', 'attendance');
    if (r!.type !== 'Thực hành') err(409, 'Chỉ đổi riêng một học viên ở buổi thực hành.', 'type');
    const p = this.partsOf(r), members = [...new Set<number>([...(r!.studentId ? [r!.studentId] : []), ...p.p])];
    if (!members.includes(studentId)) err(409, 'Học viên không thuộc buổi này.', 'student');
    if (members.length < 2) err(409, 'Buổi chỉ có một học viên: hãy đổi cả buổi.', 'single');
    const date = String(b.ngay ?? dbToDate(r!.date)), start = String(b.gio_bat_dau ?? r!.startTime), end = String(b.gio_ket_thuc ?? r!.endTime);
    { const n = nowVN(); if (date < n.date || (date === n.date && toMinutes(start) <= n.minutes)) err(409, 'Không thể đổi lịch sang thời điểm đã qua.', 'past'); }
    const teacherId = Number(b.giao_vien_id) > 0 ? Number(b.giao_vien_id) : r!.teacherId, vehicleId = Number(b.xe_id) > 0 ? Number(b.xe_id) : r!.vehicleId;
    const isGuest = p.g.includes(studentId);
    const base: SessionInput = { classId: r!.classId, teacherId: r!.teacherId, vehicleId: r!.vehicleId, type: r!.type, category: r!.category, content: r!.content, location: r!.location, room: r!.room, km: Number(r!.km), date: dbToDate(r!.date), startTime: r!.startTime, endTime: r!.endTime, allocationMode: r!.allocationMode, excludedIds: p.x };
    const stayP = p.p.filter((x: number) => x !== studentId), stayG = p.g.filter((x: number) => x !== studentId);
    const beforeSnap = this.snap(r);
    let created = 0;
    try {
      await this.sessions.update(u, id, { ...base, participantIds: stayP, guestIds: stayG });
      const ev = await this.sessions.create(u, { ...base, teacherId, vehicleId, date, startTime: start, endTime: end, participantIds: [studentId], guestIds: isGuest ? [studentId] : [], requestId: r!.requestId }, { quiet: true });
      created = ev.id;
      await this.prisma.request.updateMany({ where: { requestType: 'booking', status: 'approved', studentId, makeupSessionId: id }, data: { makeupSessionId: created } });   // đơn đăng ký đi theo học viên
    } catch (e: any) {
      await this.sessions.update(u, id, { ...base, participantIds: p.p, guestIds: p.g }).catch(() => undefined);   // trả học viên về buổi cũ
      if (e instanceof HttpException) { const msg = String((e.getResponse() as any)?.message ?? e.message); throw new HttpException({ message: msg, code: 'conflict' }, 409); }
      throw e;
    }
    const afterOld = await this.prisma.session.findUnique({ where: { id }, include: CalendarService.INCLUDE }), afterNew = await this.prisma.session.findUnique({ where: { id: created }, include: CalendarService.INCLUDE });
    await this.notice(id, beforeSnap, afterOld ? this.snap(afterOld) : null, 'save', 'Một học viên được chuyển sang buổi khác.').catch(() => undefined);
    await this.notice(created, null, afterNew ? this.snap(afterNew) : null, 'create').catch(() => undefined);
    return created;
  }

  /** calendar_adjust(): quản trị chỉnh ngày/giờ buổi ĐÃ điểm danh, bắt buộc có lý do. */
  private async adjust(u: AuthUser, id: number, b: Record<string, any>, revision: string) {
    if (!isOffice(u)) err(403, 'Chỉ quản lý hoặc người sắp lịch được điều chỉnh buổi đã điểm danh.', 'forbidden');
    const reason = sanitizeTextarea(b.adjust_reason).trim();
    if (!reason) err(409, 'Cần ghi lý do điều chỉnh.', 'reason');
    const ngay = sanitizeText(b.ngay), s = sanitizeText(b.gio_bat_dau), e = sanitizeText(b.gio_ket_thuc);
    if (!isDate(ngay)) err(409, 'Ngày học không hợp lệ.', 'date');
    if (!isHM(s) || !isHM(e)) err(409, 'Giờ không hợp lệ.', 'time');
    if (s >= e) err(409, 'Giờ kết thúc phải sau giờ bắt đầu.', 'time');
    const sync = ['1', 'true', 'on', 'yes'].includes(String(b.sync_hours ?? '').toLowerCase());
    await this.sessions.withLock(async (tx) => {
      const r = await tx.session.findUnique({ where: { id }, include: CalendarService.INCLUDE });
      if (!r) err(409, 'Không tìm thấy buổi học.', 'id');
      if (!revision || revision !== sessionRevision(r, this.partsOf(r))) err(409, 'Lịch đã được cập nhật. Hãy tải lại lịch trước khi thao tác.', 'stale');
      if (!r.attendance.length) err(409, 'Buổi chưa điểm danh: hãy sửa lịch trực tiếp.', 'attendance');
      const duration = (toMinutes(e) - toMinutes(s)) / 60;
      const max = Number((await tx.attendance.aggregate({ where: { sessionId: id }, _max: { hours: true } }))._max.hours ?? 0);
      const oldDuration = (toMinutes(r.endTime) - toMinutes(r.startTime)) / 60, delta = Math.round((duration - oldDuration) * 100) / 100;
      if (!sync && max > duration + 0.001) err(409, `Thời lượng mới ngắn hơn số giờ đã điểm danh (${max} giờ).`, 'duration');
      const p = this.partsOf(r);
      const students = await this.sessions.studentsCtx(tx, [...p.p, ...p.x, ...p.g]);
      const conflicts = sessionConflicts({ classId: r.classId, teacherId: r.teacherId, vehicleId: r.vehicleId, date: ngay, start: s, end: e, room: r.room, studentIds: p.p }, await this.sessions.dayRows(tx, ngay, id), students);
      if (conflicts.length) err(409, conflicts.join(' | '), 'conflict');
      await tx.session.update({ where: { id }, data: { date: dateToDb(ngay), startTime: s, endTime: e } });
      // Tùy chọn: cộng/trừ chênh lệch thời lượng vào số giờ đã điểm danh của học viên có mặt (tiến độ tính theo số giờ này).
      const hoursChanged: { studentId: number; from: number; to: number }[] = [];
      if (sync && delta !== 0) for (const a of await tx.attendance.findMany({ where: { sessionId: id, attendanceStatus: 'co_mat' } })) {
        const from = Number(a.hours), to = Math.min(duration, Math.max(0, Math.round((from + delta) * 100) / 100));
        if (to !== from) { await tx.attendance.update({ where: { id: a.id }, data: { hours: to } }); hoursChanged.push({ studentId: a.studentId, from, to }); }
      }
      await this.audit.log(u, 'update', 'lich-hoc', id, 'Điều chỉnh buổi đã điểm danh', { before: { date: dbToDate(r.date), start: r.startTime, end: r.endTime }, after: { date: ngay, start: s, end: e }, reason, ...(sync ? { hours: hoursChanged } : {}) });
    });
  }

  /** Gợi ý khi trùng lịch: tối đa 3 khung giờ gần nhất trong ngày (cùng thời lượng) không trùng, và các giáo viên rảnh đúng giờ đã chọn. */
  private async suggest(input: SessionInput, excludeId: number) {
    const { date, startTime, endTime } = input as any; if (!isDate(date) || !isHM(startTime) || !isHM(endTime)) return undefined;
    const dur = toMinutes(endTime) - toMinutes(startTime); if (dur <= 0) return undefined;
    const want = toMinutes(startTime), pad = (m: number) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
    const rows = await this.sessions.dayRows(this.prisma, date, excludeId), ids = (input.participantIds ?? []) as number[];
    const students = await this.sessions.studentsCtx(this.prisma, ids), slots = input.teacherId ? await this.sessions.slotsOf(this.prisma, input.teacherId, date) : [];
    const cands: number[] = []; for (let m = 360; m + dur <= 1290; m += 30) if (m !== want) cands.push(m);
    cands.sort((a, b) => Math.abs(a - want) - Math.abs(b - want));
    const slotsOut: { start: string; end: string }[] = [];
    for (const m of cands) {
      const a = pad(m), z = pad(m + dur);
      if (input.teacherId && availabilityErrors(slots, date, a, z).length) continue;
      if (sessionConflicts({ classId: input.classId ?? null, teacherId: input.teacherId ?? null, vehicleId: input.vehicleId ?? null, date, start: a, end: z, room: input.room ?? '', studentIds: ids }, rows, students).length) continue;
      slotsOut.push({ start: a, end: z }); if (slotsOut.length >= 3) break;
    }
    const cls = input.classId ? await this.prisma.class.findUnique({ where: { id: input.classId }, select: { licenseClass: true } }) : null, kind = input.type === 'Thực hành' ? 'Thực hành' : 'Lý thuyết';
    const free = (await this.freeTeachers(date, startTime, endTime, excludeId, 0, String(input.type ?? ''))).filter((t) => t.free && t.id !== input.teacherId);
    const staff = new Map((await this.prisma.staff.findMany({ where: { id: { in: free.map((t) => t.id) } } })).map((t) => [t.id, t]));
    const teachers = free.filter((t) => { const r = staff.get(t.id); return !!r && !teacherIssues({ id: r.id, role: r.role, workStatus: r.workStatus, teacherType: r.teacherType, specialty: r.specialty, permitExpiry: dbToDate(r.permitExpiry) || null, employmentStart: dbToDate(r.employmentStart) || null, employmentEnd: dbToDate(r.employmentEnd) || null }, kind, cls?.licenseClass ?? null, date).length; }).slice(0, 5).map((t) => ({ id: t.id, name: t.name }));
    return slotsOut.length || teachers.length ? { date, slots: slotsOut, teachers } : undefined;
  }

  /** load_free_teachers(). */
  async freeTeachers(date: string, start: string, end: string, exclude: number, classId: number, loai: string) {
    const a = toMinutes(start), z = toMinutes(end);
    if (!isDate(date) || a < 0 || z <= a) return [];
    const rows = await this.prisma.session.findMany({ where: { date: dateToDb(date), ...(exclude ? { id: { not: exclude } } : {}), teacherId: { not: null } }, select: { teacherId: true, startTime: true, endTime: true } });
    const busy = new Map<number, string>();
    for (const r of rows) { const s = toMinutes(r.startTime), e = toMinutes(r.endTime); if (s >= 0 && e > s && (a >= e || z <= s)) continue; busy.set(r.teacherId!, `Đã có buổi ${r.startTime}–${r.endTime}`); }
    const teachers = await this.prisma.staff.findMany({ where: { AND: [TEACHER_STAFF] }, orderBy: { fullName: 'asc' }, select: { id: true, fullName: true } });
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
