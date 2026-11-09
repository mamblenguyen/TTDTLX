import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SessionsService } from '../sessions/sessions.service';
import { ProgressService } from '../common/progress.service';
import { NotifyService } from '../common/notify.service';
import { AuditService } from '../common/audit.service';
import { AuthUser, isAdmin, isScheduler, isStudent } from '../auth/access';
import { ACTIVE_FOR_TRAINING, INACTIVE_STATUSES, SESSION_CATEGORIES } from '../common/constants';
import { RowSession, availabilityErrors, sessionConflicts, teacherIssues, vehicleErrors } from '../common/rules';
import { addDays, dateToDb, dbToDate, isDate, nightFraction, nowVN, toClock, toMinutes } from '../common/time';

export const SETTINGS = { leadMinutes: 120, horizonDays: 30, maxPending: 3, dayStart: '06:00', dayEnd: '20:00', step: 30, durations: Array.from({ length: 23 }, (_, i) => 60 + i * 30), defaultDuration: 60 };
const PRACTICE = ['sa_hinh', 'duong_truong', 'thi_thu'];
const ts = (date: string, time: string) => new Date(`${date}T${time}:00+07:00`).getTime();

export interface Slot { teacher: number; vehicle: number; date: string; start: string; end: string }
export const STAGE_LABELS_EXPORT = (k: string) => stageLabels[k];
export const parseSlot = (s: unknown): Slot => {
  const p = String(s ?? '').split('|');
  if (p.length !== 5 || !/^\d+$/.test(p[0]) || !/^\d+$/.test(p[1])) throw new BadRequestException('Khung giờ đã chọn không hợp lệ.');
  return { teacher: +p[0], vehicle: +p[1], date: p[2], start: p[3], end: p[4] };
};
const stageLabels: Record<string, string> = { scheduler: 'Chờ người sắp lịch duyệt', teacher: 'Chờ giáo viên duyệt', manager: 'Chờ quản lý duyệt cuối', teacher_source: 'Chờ giáo viên phụ trách duyệt', teacher_target: 'Chờ giáo viên nhận lịch mới duyệt' };

@Injectable()
export class BookingService {
  constructor(private prisma: PrismaService, private sessions: SessionsService, private progress: ProgressService, private notify: NotifyService, private audit: AuditService) {}

  /* ---------- tiến độ: hạng mục nào còn đặt được ---------- */
  async planned(studentId: number) {
    const out: Record<string, { sessions: number; hours: number }> = {};
    const add = (cat: string, minutes: number) => { const o = (out[cat] ??= { sessions: 0, hours: 0 }); o.sessions++; o.hours += minutes / 60; };
    const today = dateToDb(nowVN().date);
    for (const s of await this.prisma.session.findMany({ where: { studentId, date: { gte: today }, type: 'Thực hành', attendance: { none: {} } } })) add(s.category ?? 'thuc_hanh', toMinutes(s.endTime) - toMinutes(s.startTime));
    for (const r of await this.prisma.request.findMany({ where: { studentId, requestType: 'booking', status: 'pending' } })) { const p = r.proposedData as any; if (p?.exchange_version === 4) add(p.hang_muc, toMinutes(p.to.gio_ket_thuc) - toMinutes(p.to.gio_bat_dau)); }
    return out;
  }

  async items(studentId: number) {
    const st = await this.prisma.student.findUnique({ where: { id: studentId } });
    if (!st) throw new NotFoundException('Không tìm thấy học viên.');
    if (!ACTIVE_FOR_TRAINING.includes(st.status)) return { error: 'Hồ sơ của bạn chưa ở trạng thái đang học nên chưa tự đặt giờ được. Hãy liên hệ trung tâm.', items: {} as Record<string, any> };
    if (!st.classId) return { error: 'Bạn chưa được xếp vào lớp nên chưa tự đặt giờ được.', items: {} };
    const pr = await this.progress.forStudent(studentId);
    if (!pr?.rows.length) return { error: 'Khóa học của bạn chưa cấu hình nội dung học. Hãy liên hệ trung tâm.', items: {} };
    const planned = await this.planned(studentId);
    const items: Record<string, any> = {};
    for (const cat of PRACTICE) {
      let has = false, open: any = null, full = false; const notes: string[] = [];
      for (const p of pr.items.filter((x) => x.row.loai === cat)) {
        has = true; const plan = planned[cat] ?? { sessions: 0, hours: 0 }; const r = p.row;
        const text = `${p.value}/${r.so_luong} ${{ buoi: 'buổi', gio: 'giờ', km: 'km', ngay: 'ngày' }[r.don_vi]}${r.gio_kem ? ` · ${p.hours}/${r.gio_kem} giờ` : ''}`;
        if (p.ok) { notes.push(`${r.ten}: ${text} (đã đủ)`); continue; }
        const isFull = r.don_vi === 'gio' ? p.value + plan.hours + 1e-4 >= r.so_luong : r.don_vi === 'km' ? !!r.gio_kem && p.hours + plan.hours + 1e-4 >= r.gio_kem : p.value + plan.sessions + 1e-4 >= r.so_luong;
        if (isFull) { notes.push(`${r.ten}: ${text} (đã xếp đủ)`); full = true; continue; }
        open = { name: r.ten, note: text + (plan.sessions ? ` · đã xếp thêm ${plan.sessions} buổi chờ học/chờ duyệt` : '') }; break;
      }
      if (!has) continue;
      const label = SESSION_CATEGORIES[cat][0];
      items[cat] = open ? { label, name: open.name, status: 'open', note: open.note } : { label, name: label, status: full ? 'full' : 'done', note: notes.join(' ') };
    }
    if (items.thi_thu?.status === 'open') for (const before of ['sa_hinh', 'duong_truong']) if (items[before] && items[before].status !== 'done') { items.thi_thu.status = 'locked'; items.thi_thu.note = `Cần học xong ${items[before].label.toLowerCase()} trước khi đặt giờ thi thử.`; break; }
    return { error: '', items };
  }

  /* ---------- giữ chỗ các đề nghị đang chờ ---------- */
  async holdRows(db: any, date: string, excludeRequest = 0): Promise<RowSession[]> {
    const reqs = await db.request.findMany({ where: { requestType: { in: ['booking', 'reschedule'] }, status: 'pending', dateFrom: dateToDb(date), ...(excludeRequest ? { id: { not: excludeRequest } } : {}) } });
    const out: RowSession[] = [];
    for (const r of reqs) {
      const p = r.proposedData as any; if (!p?.to || ![3, 4].includes(p.exchange_version)) continue;
      const st = await db.student.findUnique({ where: { id: r.studentId }, select: { classId: true } });
      out.push({ id: -r.id, label: '', date, classId: p.lop_id ?? st?.classId ?? null, teacherId: p.to.giao_vien_id, vehicleId: p.to.xe_id, start: p.to.gio_bat_dau, end: p.to.gio_ket_thuc, room: null, studentId: r.studentId, participants: [r.studentId], excluded: [], guests: [], attended: [] });
    }
    return out;
  }

  /** Kiểm tra 1 khung (giáo viên, xe, ngày, giờ) cho học viên: lỗi nếu không dùng được. */
  async checkSlot(db: any, studentId: number, s: Slot, lead: number, excludeRequest = 0, excludeSession = 0): Promise<string[]> {
    if (!isDate(s.date)) return ['Ngày không hợp lệ.'];
    if (toMinutes(s.end) <= toMinutes(s.start)) return ['Giờ không hợp lệ.'];
    if (ts(s.date, s.start) <= Date.now() + lead * 60_000) return [lead ? `Cần đặt trước giờ học ít nhất ${Math.floor(lead / 60)} giờ.` : 'Khung giờ đã qua.'];
    const st = await db.student.findUnique({ where: { id: studentId } });
    if (!st || !ACTIVE_FOR_TRAINING.includes(st.status)) return ['Hồ sơ chưa ở trạng thái đang học.'];
    const cls = st.classId ? await db.class.findUnique({ where: { id: st.classId } }) : null;
    if (!cls) return ['Học viên chưa thuộc lớp nào.'];
    const t = await db.staff.findUnique({ where: { id: s.teacher } });
    const issues = teacherIssues(t && { id: t.id, role: t.role, workStatus: t.workStatus, teacherType: t.teacherType, specialty: t.specialty, permitExpiry: dbToDate(t.permitExpiry) || null, employmentStart: dbToDate(t.employmentStart) || null, employmentEnd: dbToDate(t.employmentEnd) || null }, 'Thực hành', cls.licenseClass, s.date);
    const v = await db.vehicle.findUnique({ where: { id: s.vehicle } });
    const ve = vehicleErrors(v && { plateNumber: v.plateNumber, licenseClass: v.licenseClass, inspectionExpiry: dbToDate(v.inspectionExpiry) || null, insuranceExpiry: dbToDate(v.insuranceExpiry) || null, permitExpiry: dbToDate(v.permitExpiry) || null }, cls.licenseClass, s.date);
    const av = availabilityErrors(await this.sessions.slotsOf(db, s.teacher, s.date), s.date, s.start, s.end);
    if (issues.length || ve.length || av.length) return [...new Set([...issues, ...ve, ...av])];
    const rows = [...(await this.sessions.dayRows(db, s.date, excludeSession)), ...(await this.holdRows(db, s.date, excludeRequest))];
    return sessionConflicts({ classId: cls.id, teacherId: s.teacher, vehicleId: s.vehicle, date: s.date, start: s.start, end: s.end, studentIds: [studentId] }, rows, await this.sessions.studentsCtx(db, [studentId]));
  }

  /** Bảng giờ theo giáo viên cho 1 ngày: mỗi ô còn trống hoặc lý do không chọn được. source > 0: đổi giờ buổi đó. */
  async slots(u: AuthUser, q: { date: string; duration?: string; source?: string }) {
    const studentId = u.entityId; const source = Number(q.source ?? 0);
    const today = nowVN().date, until = addDays(today, SETTINGS.horizonDays);
    if (!isDate(q.date) || q.date < today || q.date > until) return { teachers: [], rows: [], slots: [], message: `Chỉ chọn được trong ${SETTINGS.horizonDays} ngày tới.` };
    let duration = Number(q.duration ?? 0); let cur: any = null;
    if (source) {
      cur = await this.prisma.session.findUnique({ where: { id: source } });
      if (!cur || cur.studentId !== studentId || cur.type !== 'Thực hành' || dbToDate(cur.date) + cur.startTime <= today + toClock(nowVN().minutes)) return { teachers: [], rows: [], slots: [], message: 'Buổi này không còn đổi được (đã diễn ra, đã điểm danh hoặc không phải buổi của bạn).' };
      duration = toMinutes(cur.endTime) - toMinutes(cur.startTime);
    } else if (!SETTINGS.durations.includes(duration)) return { teachers: [], rows: [], slots: [], message: 'Thời lượng không hợp lệ.' };
    const st = await this.prisma.student.findUnique({ where: { id: studentId } });
    const cls = st?.classId ? await this.prisma.class.findUnique({ where: { id: st.classId }, include: { teachers: true } }) : null;
    if (!cls) return { teachers: [], rows: [], slots: [], message: 'Bạn chưa thuộc lớp nào.' };
    const pool = new Set([cls.practiceTeacherId, ...cls.teachers.filter((t) => t.kind === 'th').map((t) => t.staffId)].filter(Boolean) as number[]);
    let teachers = await this.prisma.staff.findMany({ where: { role: 'giao_vien', workStatus: 'Đang làm việc' }, orderBy: { fullName: 'asc' }, take: 40 });
    if (pool.size) teachers = teachers.filter((t) => pool.has(t.id));
    const vehicles = (await this.prisma.vehicle.findMany({ take: 40 })).filter((v) => !vehicleErrors({ plateNumber: v.plateNumber, licenseClass: v.licenseClass, inspectionExpiry: dbToDate(v.inspectionExpiry) || null, insuranceExpiry: dbToDate(v.insuranceExpiry) || null, permitExpiry: dbToDate(v.permitExpiry) || null }, cls.licenseClass, q.date).length);
    if (!teachers.length || !vehicles.length) return { teachers: [], rows: [], slots: [], message: 'Hiện chưa có giáo viên hoặc xe phù hợp để đặt giờ.' };
    const rows = [...(await this.sessions.dayRows(this.prisma, q.date, source)), ...(await this.holdRows(this.prisma, q.date))];
    const ctx = await this.sessions.studentsCtx(this.prisma, [studentId]);
    const slotsBy = new Map<number, any[]>(); for (const t of teachers) slotsBy.set(t.id, await this.sessions.slotsOf(this.prisma, t.id, q.date));
    const out = { teachers: teachers.map((t) => ({ id: t.id, name: t.fullName })), rows: [] as any[], slots: [] as any[], message: '' };
    const now = Date.now() + SETTINGS.leadMinutes * 60_000;
    for (let m = toMinutes(SETTINGS.dayStart); m + duration <= toMinutes(SETTINGS.dayEnd); m += SETTINGS.step) {
      const start = toClock(m), end = toClock(m + duration);
      if (ts(q.date, start) <= now) continue;
      const row: any = { start, end, cells: {} };
      for (const t of teachers) {
        const cell: any = { ok: false, reason: '' };
        const base = { classId: cls.id, teacherId: t.id, date: q.date, start, end, studentIds: [studentId] };
        if (cur && dbToDate(cur.date) === q.date && cur.startTime === start && cur.teacherId === t.id) cell.reason = 'Giờ hiện tại';
        else if (sessionConflicts({ ...base, vehicleId: null }, rows, ctx).length) cell.reason = 'Có lịch';
        else if (teacherIssues({ id: t.id, role: t.role, workStatus: t.workStatus, teacherType: t.teacherType, specialty: t.specialty, permitExpiry: dbToDate(t.permitExpiry) || null, employmentStart: dbToDate(t.employmentStart) || null, employmentEnd: dbToDate(t.employmentEnd) || null }, 'Thực hành', cls.licenseClass, q.date).length || availabilityErrors(slotsBy.get(t.id)!, q.date, start, end).length) cell.reason = 'Nghỉ';
        else {
          cell.reason = 'Hết xe';
          for (const v of vehicles) if (!sessionConflicts({ ...base, vehicleId: v.id }, rows, ctx).length) {
            const night = nightFraction(start, end) > 0;
            cell.ok = true; cell.reason = ''; cell.vehicle = v.id; cell.vehicle_name = v.plateNumber; cell.night = night;
            out.slots.push({ teacher: t.id, teacher_name: t.fullName, vehicle: v.id, vehicle_name: v.plateNumber, date: q.date, start, end, night }); break;
          }
        }
        row.cells[t.id] = cell;
      }
      out.rows.push(row);
    }
    if (!out.slots.length) out.message = 'Ngày này không còn khung giờ trống phù hợp. Hãy chọn ngày khác hoặc thời lượng ngắn hơn.';
    return out;
  }

  private async ownerOf(studentId: number): Promise<number> {
    const s = await this.prisma.student.findUnique({ where: { id: studentId }, select: { ownerId: true } });
    if (!s?.ownerId) return 0;
    const o = await this.prisma.staff.findUnique({ where: { id: s.ownerId } });
    return o && o.role === 'sap_lich' && o.workStatus === 'Đang làm việc' ? o.id : 0;
  }
  private slotLabel = async (to: any) => `${to.ngay.split('-').reverse().join('/')} · ${to.gio_bat_dau}–${to.gio_ket_thuc} · GV ${(await this.prisma.staff.findUnique({ where: { id: to.giao_vien_id } }))?.fullName ?? ''} · Xe ${(await this.prisma.vehicle.findUnique({ where: { id: to.xe_id } }))?.plateNumber ?? ''}`;

  /* ---------- gửi đề nghị ---------- */
  async createBooking(u: AuthUser, body: { hangMuc: string; slot: string; reason?: string }) {
    if (!isStudent(u)) throw new ForbiddenException('Chỉ học viên gửi yêu cầu.');
    const sid = u.entityId; const slot = parseSlot(body.slot);
    const id = await this.sessions.withLock(async (tx) => {
      const state = await this.items(sid);
      if (state.error) throw new BadRequestException(state.error);
      const item = state.items[body.hangMuc];
      if (!item) throw new BadRequestException('Hạng mục không thuộc chương trình học của bạn.');
      if (item.status !== 'open') throw new BadRequestException(item.status === 'full' ? 'Bạn đã xếp đủ buổi cho hạng mục này.' : item.status === 'done' ? 'Bạn đã học đủ hạng mục này.' : item.note);
      const pending = await tx.request.count({ where: { studentId: sid, requestType: 'booking', status: 'pending' } });
      if (pending >= SETTINGS.maxPending) throw new BadRequestException(`Bạn đang có ${pending} đề nghị chờ duyệt. Hãy chờ duyệt xong hoặc rút bớt rồi đặt thêm.`);
      if (!SETTINGS.durations.includes(toMinutes(slot.end) - toMinutes(slot.start))) throw new BadRequestException('Thời lượng buổi học không hợp lệ.');
      const errors = await this.checkSlot(tx, sid, slot, SETTINGS.leadMinutes);
      if (errors.length) throw new BadRequestException('Khung giờ không còn phù hợp: ' + errors.join(' '));
      const st = await tx.student.findUnique({ where: { id: sid } });
      const owner = await this.ownerOf(sid);
      const p: any = { exchange_version: 4, hang_muc: body.hangMuc, noi_dung: item.name, lop_id: st!.classId, teacher: slot.teacher,
        to: { ngay: slot.date, gio_bat_dau: slot.start, gio_ket_thuc: slot.end, giao_vien_id: slot.teacher, xe_id: slot.vehicle }, approval_stage: owner ? 'scheduler' : 'teacher', approvals: [], history: [{ at: new Date().toISOString(), event: 'Học viên gửi đề nghị' }] };
      if (owner) p.owner = owner;
      const r = await tx.request.create({ data: { studentId: sid, requestType: 'booking', dateFrom: dateToDb(slot.date), dateTo: dateToDb(slot.date), reason: String(body.reason ?? '').trim() || `Học viên tự chọn giờ: ${item.name}`, status: 'pending', proposedData: p } });
      return { id: r.id, p, owner, item };
    });
    const label = await this.slotLabel(id.p.to);
    if (id.owner) { await this.notify.send('sap_lich', id.owner, 'request', 'Học viên đặt giờ thực hành chờ bạn duyệt', `${u.name} · ${id.item.name}: ${label}`, `sb4-${id.id}-scheduler`); await this.notify.send('hoc_vien', sid, 'request', 'Đã gửi đề nghị đặt giờ học', 'Chờ người phụ trách lịch học duyệt: ' + label, `sb4-${id.id}-sent`); }
    else { await this.notify.send('giao_vien', slot.teacher, 'request', 'Học viên đặt giờ thực hành chờ bạn duyệt', `${u.name} · ${id.item.name}: ${label}`, `sb4-${id.id}-teacher`); await this.notify.send('hoc_vien', sid, 'request', 'Đã gửi đề nghị đặt giờ học', 'Chờ giáo viên duyệt rồi quản lý duyệt: ' + label, `sb4-${id.id}-sent`); }
    return { id: id.id };
  }

  async createMove(u: AuthUser, body: { sourceSessionId: number; slot: string; reason?: string }) {
    if (!isStudent(u)) throw new ForbiddenException('Chỉ học viên gửi yêu cầu.');
    const sid = u.entityId; const slot = parseSlot(body.slot); const src = Number(body.sourceSessionId);
    const r = await this.sessions.withLock(async (tx) => {
      const cur = await tx.session.findUnique({ where: { id: src } });
      if (!cur || cur.studentId !== sid || cur.type !== 'Thực hành' || (await tx.attendance.count({ where: { sessionId: src } })) || ts(dbToDate(cur.date), cur.startTime) <= Date.now()) throw new BadRequestException('Chỉ đổi được buổi thực hành của chính bạn chưa diễn ra và chưa điểm danh.');
      if (toMinutes(slot.end) - toMinutes(slot.start) !== toMinutes(cur.endTime) - toMinutes(cur.startTime)) throw new BadRequestException('Thời lượng buổi mới phải bằng buổi hiện tại.');
      for (const q of await tx.request.findMany({ where: { studentId: sid, requestType: 'reschedule', status: 'pending' } })) if ((q.proposedData as any)?.source_session_id === src) throw new BadRequestException('Buổi học này đã có yêu cầu đổi đang chờ duyệt.');
      const errors = await this.checkSlot(tx, sid, slot, SETTINGS.leadMinutes, 0, src);
      if (errors.length) throw new BadRequestException('Khung giờ không còn phù hợp: ' + errors.join(' '));
      const owner = await this.ownerOf(sid);
      const p: any = { exchange_version: 3, source_session_id: src, source_teacher: cur.teacherId, target_teacher: slot.teacher, approvals: [], history: [{ at: new Date().toISOString(), event: 'Học viên gửi đề nghị' }],
        from: { ngay: dbToDate(cur.date), gio_bat_dau: cur.startTime, gio_ket_thuc: cur.endTime, giao_vien_id: cur.teacherId, xe_id: cur.vehicleId }, to: { ngay: slot.date, gio_bat_dau: slot.start, gio_ket_thuc: slot.end, giao_vien_id: slot.teacher, xe_id: slot.vehicle } };
      if (owner) p.owner = owner;
      p.approval_stage = owner ? 'scheduler' : 'teacher_source';
      const row = await tx.request.create({ data: { studentId: sid, requestType: 'reschedule', dateFrom: dateToDb(slot.date), dateTo: dateToDb(slot.date), reason: String(body.reason ?? '').trim() || 'Học viên đổi giờ học trên lịch.', status: 'pending', proposedData: p } });
      return { id: row.id, owner, p };
    });
    if (r.owner) await this.notify.send('sap_lich', r.owner, 'request', 'Học viên đề nghị đổi giờ thực hành', `${u.name}: ${r.p.from.ngay} ${r.p.from.gio_bat_dau} → ${await this.slotLabel(r.p.to)}`, `rs3-${r.id}-scheduler`);
    else await this.notify.send('giao_vien', r.p.source_teacher, 'request', 'Đề nghị đổi lịch thực hành chờ duyệt', `${u.name}: ${r.p.from.ngay} ${r.p.from.gio_bat_dau} → ${await this.slotLabel(r.p.to)}`, `rs3-${r.id}-teacher_source`);
    return { id: r.id };
  }

  /* ---------- xem / duyệt ---------- */
  stages(p: any): string[] {
    if (p.exchange_version === 4) return p.owner ? ['scheduler'] : ['teacher', 'manager'];
    if (p.owner) return ['scheduler'];
    const s = ['teacher_source']; if (p.target_teacher && p.target_teacher !== p.source_teacher) s.push('teacher_target'); s.push('manager'); return s;
  }
  canReview(u: AuthUser, r: { status: string }, p: any): boolean {
    if (r.status !== 'pending' || isStudent(u)) return false;
    const st = p.approval_stage;
    if (st === 'scheduler') return isAdmin(u) || (isScheduler(u) && p.owner === u.entityId);
    if (st === 'manager') return isAdmin(u);
    if (st === 'teacher') return isAdmin(u) || (u.role === 'giao_vien' && p.teacher === u.entityId);
    if (st === 'teacher_source') return u.role === 'giao_vien' && p.source_teacher === u.entityId;
    if (st === 'teacher_target') return u.role === 'giao_vien' && p.target_teacher === u.entityId;
    return false;
  }
  statusLabel(r: { status: string }, p: any) { return r.status === 'pending' ? stageLabels[p?.approval_stage] ?? 'Chờ duyệt' : ({ approved: 'Đã duyệt', rejected: 'Từ chối', withdrawn: 'Đã rút', infeasible: 'Không thể thực hiện' } as any)[r.status] ?? r.status; }

  private shape(r: any, u: AuthUser) {
    const p = r.proposedData as any;
    return { id: r.id, kind: r.requestType === 'booking' ? 'book' : 'move', studentId: r.studentId, studentName: r.student?.fullName ?? '', status: r.status, statusLabel: this.statusLabel(r, p), stage: p.approval_stage, to: p.to, from: p.from ?? null, content: p.noi_dung ?? null, category: p.hang_muc ?? null,
      teacherIds: [...new Set([p.teacher, p.source_teacher, p.target_teacher].filter(Boolean))], owner: p.owner ?? null, reason: r.reason, adminNote: r.adminNote, history: p.history ?? [], infeasible: p.infeasible ?? null, canReview: this.canReview(u, r, p), sessionId: r.makeupSessionId };
  }
  private visible(u: AuthUser, p: any) { return isAdmin(u) || (p.owner && p.owner === u.entityId) || [p.teacher, p.source_teacher, p.target_teacher].includes(u.entityId); }

  /** Gắn tên giáo viên/xe của khung giờ đề nghị (hiển thị trên lịch duyệt). */
  private async decorate(list: any[]) {
    const staff = new Map((await this.prisma.staff.findMany({ select: { id: true, fullName: true } })).map((x) => [x.id, x.fullName])), veh = new Map((await this.prisma.vehicle.findMany({ select: { id: true, plateNumber: true } })).map((x) => [x.id, x.plateNumber]));
    return list.map((e) => ({ ...e, toTeacher: staff.get(e.to?.giao_vien_id) ?? '', toVehicle: veh.get(e.to?.xe_id) ?? '' }));
  }

  /** Dữ liệu cho panel tự đặt/đổi giờ trên Lịch tuần của học viên (port của sb_panel_config). */
  async panel(u: AuthUser) {
    if (!isStudent(u)) throw new ForbiddenException('Dành cho học viên.');
    const sid = u.entityId, today = nowVN().date, until = addDays(today, SETTINGS.horizonDays);
    const state = await this.items(sid), mine = await this.decorate(await this.mine(u));
    const busy: Record<string, string[]> = {};
    for (const x of await this.sessions.list(u, { from: today, to: until })) (busy[x.date] ??= []).push(`${x.start} ${x.content || x.type}`);
    for (const m of mine) if (m.status === 'pending') (busy[m.to.ngay] ??= []).push(`${m.to.gio_bat_dau} (chờ duyệt${m.kind === 'move' ? ', đổi lịch' : ''}) ${m.kind === 'book' ? m.content : ''}`);
    const pendingMove = new Set<number>();
    for (const r of await this.prisma.request.findMany({ where: { studentId: sid, requestType: 'reschedule', status: 'pending' } })) pendingMove.add((r.proposedData as any)?.source_session_id);
    const names = new Map((await this.prisma.staff.findMany({ select: { id: true, fullName: true } })).map((x) => [x.id, x.fullName]));
    const moves: Record<number, { label: string; date: string; minutes: number }> = {};
    for (const x of await this.prisma.session.findMany({ where: { studentId: sid, type: 'Thực hành', date: { gte: dateToDb(today) }, attendance: { none: {} } }, orderBy: [{ date: 'asc' }, { startTime: 'asc' }] })) {
      const date = dbToDate(x.date);
      if (pendingMove.has(x.id) || ts(date, x.startTime) <= Date.now()) continue;
      moves[x.id] = { label: `${date.split('-').reverse().join('/')} · ${x.startTime}–${x.endTime} · ${x.content || 'Thực hành'} · GV ${names.get(x.teacherId ?? 0) ?? ''}`, date, minutes: toMinutes(x.endTime) - toMinutes(x.startTime) };
    }
    return { items: state.items, error: state.error, busy, today, until, durations: SETTINGS.durations, default_duration: SETTINGS.defaultDuration, moves, lead_hours: Math.round(SETTINGS.leadMinutes / 6) / 10, mine };
  }
  async mine(u: AuthUser) { const rows = await this.prisma.request.findMany({ where: { studentId: u.entityId, requestType: { in: ['booking', 'reschedule'] } }, orderBy: { id: 'desc' }, take: 30, include: { student: { select: { fullName: true } } } }); return rows.filter((r) => [3, 4].includes((r.proposedData as any)?.exchange_version)).map((r) => this.shape(r, u)); }
  async between(u: AuthUser, q: { from: string; to: string; teacherId?: string }) {
    if (!isDate(q.from) || !isDate(q.to)) throw new BadRequestException('Khoảng ngày không hợp lệ.');
    const rows = await this.prisma.request.findMany({ where: { requestType: { in: ['booking', 'reschedule'] }, status: { not: 'withdrawn' }, dateFrom: { gte: dateToDb(q.from), lte: dateToDb(q.to) } }, orderBy: [{ dateFrom: 'asc' }, { id: 'asc' }], include: { student: { select: { fullName: true } } } });
    return this.decorate(rows.filter((r) => { const p = r.proposedData as any; return [3, 4].includes(p?.exchange_version) && this.visible(u, p) && (!q.teacherId || this.shape(r, u).teacherIds.includes(Number(q.teacherId))); }).map((r) => this.shape(r, u)));
  }
  async waiting(u: AuthUser) {
    const rows = await this.prisma.request.findMany({ where: { requestType: { in: ['booking', 'reschedule'] }, status: 'pending' }, orderBy: [{ dateFrom: 'asc' }, { id: 'asc' }], take: 300, include: { student: { select: { fullName: true } } } });
    return this.decorate(rows.filter((r) => [3, 4].includes((r.proposedData as any)?.exchange_version) && this.canReview(u, r, r.proposedData)).map((r) => this.shape(r, u)));
  }

  async review(u: AuthUser, id: number, body: { approve: boolean; stage: string; note?: string }) {
    const note = String(body.note ?? '').trim();
    if (!body.approve && !note) throw new BadRequestException('Cần ghi ý kiến khi từ chối.');
    const result = await this.sessions.withLock(async (tx) => {
      const r = await tx.request.findUnique({ where: { id } });
      if (!r) throw new NotFoundException('Không tìm thấy yêu cầu.');
      const p: any = r.proposedData;
      if (![3, 4].includes(p?.exchange_version) || !this.canReview(u, r, p)) throw new ForbiddenException('Bạn không phải người đang đến lượt duyệt hoặc đơn đã xử lý.');
      if (body.stage !== p.approval_stage) throw new BadRequestException('Lượt duyệt đã thay đổi. Hãy tải lại trang.');
      const stage = p.approval_stage; const now = new Date().toISOString();
      const actor = { stage, staff_id: u.entityId, at: now, note };
      const save = (status: string, extra: any = {}) => tx.request.update({ where: { id }, data: { status, proposedData: p, adminNote: note || null, handledBy: u.entityId, ...extra } });
      const who = { scheduler: 'người sắp lịch', teacher: 'giáo viên', teacher_source: 'giáo viên phụ trách', teacher_target: 'giáo viên nhận lịch mới', manager: 'quản lý' }[stage as string] ?? stage;
      if (!body.approve) { p.approval_stage = 'rejected'; p.history.push({ at: now, event: 'Từ chối ở bước ' + who, note }); await save('rejected'); return { kind: 'rejected', r, p }; }
      p.approvals.push(actor); p.history.push({ at: now, event: 'Đã duyệt ở bước ' + who, note });
      const stages = this.stages(p); const next = stages[stages.indexOf(stage) + 1];
      if (next && stage !== 'manager' && stage !== 'scheduler') { p.approval_stage = next; await save('pending'); return { kind: 'next', r, p, next }; }
      // bước cuối: kiểm tra lại rồi ghi lịch chính thức
      const slot: Slot = { teacher: p.to.giao_vien_id, vehicle: p.to.xe_id, date: p.to.ngay, start: p.to.gio_bat_dau, end: p.to.gio_ket_thuc };
      const srcId = p.exchange_version === 3 ? p.source_session_id : 0;
      const errors = await this.checkSlot(tx, r.studentId, slot, 0, id, srcId);
      if (errors.length) { p.approval_stage = 'infeasible'; p.infeasible = errors; p.history.push({ at: now, event: 'Không thể thực hiện', note: errors.join(' ') }); await save('infeasible'); return { kind: 'infeasible', r, p, errors }; }
      const st = await tx.student.findUnique({ where: { id: r.studentId } });
      let sessionId = 0;
      if (p.exchange_version === 4) {
        const v = await this.sessions.validate(tx, u, { classId: p.lop_id ?? st!.classId, teacherId: slot.teacher, vehicleId: slot.vehicle, date: slot.date, startTime: slot.start, endTime: slot.end, type: 'Thực hành', category: p.hang_muc, content: p.noi_dung, studentId: r.studentId, requestId: id });
        sessionId = (await tx.session.create({ data: { ...v.data, participants: { create: v.participants } } })).id;
      } else {
        const cur = await tx.session.findUnique({ where: { id: srcId } });
        if (!cur || (await tx.attendance.count({ where: { sessionId: srcId } }))) { p.approval_stage = 'infeasible'; p.infeasible = ['Lịch gốc đã thay đổi hoặc đã diễn ra sau khi gửi đề nghị.']; await save('infeasible'); return { kind: 'infeasible', r, p, errors: p.infeasible }; }
        const hist = Array.isArray(cur.history) ? (cur.history as any[]) : []; hist.push({ request_id: id, at: now, from: p.from, to: p.to, reason: r.reason });
        await tx.session.update({ where: { id: srcId }, data: { date: dateToDb(slot.date), startTime: slot.start, endTime: slot.end, teacherId: slot.teacher, vehicleId: slot.vehicle, history: hist } });
        sessionId = srcId;
      }
      p.approval_stage = 'complete'; p.session_id = sessionId; p.history.push({ at: now, event: 'Đã cập nhật lịch chính thức' });
      await save('approved', { makeupSessionId: sessionId });
      return { kind: 'done', r, p, sessionId };
    });
    const { r, p } = result as any; const label = p.to ? await this.slotLabel(p.to) : '';
    if (result.kind === 'rejected') await this.notify.send('hoc_vien', r.studentId, 'request', 'Đề nghị đặt/đổi giờ học bị từ chối', `${label}. ${note}`, `bk-${id}-no`);
    else if (result.kind === 'next') await this.notify.send(result.next === 'manager' ? 'admin' : 'giao_vien', result.next === 'manager' ? 0 : (result.next === 'teacher_target' ? p.target_teacher : p.teacher), 'request', 'Đề nghị đặt/đổi giờ học chờ duyệt', label, `bk-${id}-${result.next}`);
    else if (result.kind === 'infeasible') await this.notify.send('hoc_vien', r.studentId, 'request', 'Không thể xếp giờ học đã chọn', `Khung giờ không còn khả dụng (${(result as any).errors.join(' ')}). Bạn có thể chọn khung giờ khác.`, `bk-${id}-infeasible`);
    else { await this.notify.send('hoc_vien', r.studentId, 'request', 'Giờ học đã được xếp', 'Lịch chính thức: ' + label, `bk-${id}-done-hv`); await this.notify.send('giao_vien', p.to.giao_vien_id, 'request', 'Có buổi thực hành mới', label, `bk-${id}-done-gv`); }
    await this.audit.log(u, 'review', 'dang-ky-lich', id);
    return { ok: true, result: result.kind };
  }

  async withdraw(u: AuthUser, id: number) {
    const r = await this.prisma.request.findUnique({ where: { id } });
    const p: any = r?.proposedData;
    if (!r || r.studentId !== u.entityId || r.status !== 'pending' || ![3, 4].includes(p?.exchange_version)) throw new BadRequestException('Yêu cầu không thể rút.');
    p.approval_stage = 'withdrawn'; p.history.push({ at: new Date().toISOString(), event: 'Học viên rút đề nghị' });
    await this.prisma.request.update({ where: { id }, data: { status: 'withdrawn', proposedData: p } });
    await this.audit.log(u, 'withdraw', 'dang-ky-lich', id);
    return { ok: true };
  }
}
