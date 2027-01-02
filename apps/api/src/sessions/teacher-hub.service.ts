/** Lịch rảnh / đối soát giờ dạy (port của business-screen.php mục giao-vien-nghiep-vu + biz_slot_weekly, schedule_propose/review, slot_review). */
import { DAT_CAT, ganDiemDen } from '../common/diem-den';
import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, Post } from '@nestjs/common';
import { xeLabel } from '../common/xe-label';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../common/audit.service';
import { NotifyService } from '../common/notify.service';
import { CurrentUser, StaffOnly } from '../auth/decorators';
import { AuthUser, canAccess, isAdmin, isScheduler, isStudent } from '../auth/access';
import { addDays, dateToDb, dbToDate, isDate, isHM, nowVN, toMinutes, weekdayOf } from '../common/time';
import { sanitizeText } from '../common/fee-schedule';
import { withNamedLock } from '../common/lock';
import { SessionsService } from './sessions.service';
import { SlotsService } from '../slots/slots.module';

import { TEACHER_STAFF } from '../common/teacher-staff';
const fail = (m: string): never => { throw new BadRequestException(m); };
const text = (b: any, k: string, required: boolean, max: number) => { const v = b?.[k] ?? ''; if (typeof v === 'object') fail(`Dữ liệu ${k} không hợp lệ.`); const s = sanitizeText(v); if ((required && !s) || s.length > max) fail(`Vui lòng kiểm tra ${k}.`); return s; };
const idIn = (b: any, k: string, required = true): number => { const v = b?.[k]; if (!required && (v === undefined || v === '' || v === 0 || v === '0')) return 0; if (typeof v === 'object' || !/^[1-9][0-9]{0,17}$/.test(String(v ?? ''))) fail('Mã đối tượng không hợp lệ: ' + k); return Number(v); };
const dateIn = (b: any, k: string) => { const v = String(b?.[k] ?? ''); if (!isDate(v)) fail(`Ngày không hợp lệ: ${k}.`); return v; };

/** Kiểm tra khai báo lịch lặp theo thứ (thuần để kiểm thử). */
export function parseWeekly(b: Record<string, any>, today: string): { days: number[]; from: string; to: string; windows: [string, string][] } | { error: string } {
  const raw = b.weekdays; const arr = Array.isArray(raw) ? raw : raw !== undefined && raw !== '' ? [raw] : [];
  if (!arr.length) return { error: 'Chọn ít nhất một thứ trong tuần.' };
  const days = [...new Set(arr.map((x: any) => Math.trunc(Number(x))))].sort((a, c) => a - c);
  if (days.some((d) => !(d >= 1 && d <= 7))) return { error: 'Thứ trong tuần không hợp lệ.' };
  const from = String(b.date_from ?? ''), to = String(b.date_to ?? '');
  if (!isDate(from) || !isDate(to)) return { error: 'Ngày không hợp lệ: ' + (isDate(from) ? 'date_to' : 'date_from') + '.' };
  if (!(from >= today && from <= to && addDays(from, 366) >= to)) return { error: 'Khoảng ngày áp dụng không hợp lệ (từ hôm nay, tối đa 12 tháng).' };
  const windows: [string, string][] = [];
  for (const [i, keys] of [['time_from', 'time_to'], ['time_from2', 'time_to2']].entries()) {
    const a = String(b[keys[0]] ?? '').trim(), c = String(b[keys[1]] ?? '').trim();
    if (!a && !c) { if (i === 0) return { error: 'Vui lòng kiểm tra time_from.' }; continue; }
    if (!isHM(a) || !isHM(c)) return { error: 'Giờ không hợp lệ.' };
    if (a >= c) return { error: 'Giờ kết thúc phải sau giờ bắt đầu.' };
    windows.push([a, c]);
  }
  if (!windows.length) return { error: 'Nhập ít nhất một khung giờ.' };
  if (windows.length === 2 && !(windows[0][1] <= windows[1][0] || windows[1][1] <= windows[0][0])) return { error: 'Hai khung giờ không được chồng nhau.' };
  return { days, from, to, windows };
}

@Injectable()
export class TeacherHubService {
  constructor(private prisma: PrismaService, private audit: AuditService, private notify: NotifyService, private sessions: SessionsService, private slots: SlotsService) {}
  private async token(u: AuthUser) { const token = randomBytes(16).toString('hex'); await this.prisma.businessToken.create({ data: { token, actionName: 'teacher-hub', accountId: u.accountId } }); return token; }
  private async consume(tx: any, b: any) { const t = String(b?.operation_token ?? ''); if (!/^[a-f0-9]{32}$/.test(t) || (await tx.businessToken.deleteMany({ where: { token: t } })).count === 0) fail('Biểu mẫu đã xử lý hoặc hết hạn.'); }
  private access(u: AuthUser) { if (isStudent(u) || !(isScheduler(u) || canAccess(u, 'giao-vien-nghiep-vu'))) throw new ForbiddenException('Bạn không có quyền truy cập mục này. Vui lòng liên hệ Quản trị viên cấp cao để được cấp quyền.'); }
  private manage(u: AuthUser) { return isAdmin(u) && canAccess(u, 'giao-vien-nghiep-vu'); }

  async hub(u: AuthUser) {
    this.access(u);
    const today = nowVN().date, admin = isAdmin(u), mine = admin ? {} : { teacherId: u.entityId };
    const [slots, ops, teachers, classes, vehicles, payroll, staff] = await Promise.all([
      this.prisma.teacherSlot.findMany({ where: mine, orderBy: { id: 'desc' }, take: 200, include: { teacher: { select: { fullName: true } } } }),
      this.prisma.businessOperation.findMany({ where: { kind: 'schedule', ...(admin ? {} : { requestedBy: u.entityId }) }, orderBy: { id: 'desc' }, take: 100 }),
      this.prisma.staff.findMany({ where: { AND: [TEACHER_STAFF], ...(admin ? {} : { id: u.entityId }) }, orderBy: { fullName: 'asc' }, select: { id: true, fullName: true } }),
      this.prisma.class.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true } }), this.prisma.vehicle.findMany({ orderBy: { plateNumber: 'asc' }, select: { id: true, plateNumber: true, name: true } }),
      this.prisma.payroll.findMany({ where: admin ? {} : { teacherId: u.entityId }, orderBy: { id: 'desc' }, take: 200 }), admin ? this.prisma.staff.findMany({ select: { id: true, fullName: true, data: true } }) : Promise.resolve([] as any[]),
    ]);
    const names = new Map((await this.prisma.staff.findMany({ select: { id: true, fullName: true } })).map((s) => [s.id, s.fullName]));
    const upcoming = slots.filter((s) => dbToDate(s.dateTo) >= today);
    const counts = { pending: 0, available: 0, unavailable: 0 }; for (const s of upcoming) { if (s.status === 'pending') counts.pending++; else if (s.status === 'approved') (counts as any)[s.slotType]++; }
    const cards = upcoming.filter((s) => s.status === 'approved').sort((a, b) => dbToDate(a.dateFrom).localeCompare(dbToDate(b.dateFrom)) || a.timeFrom.localeCompare(b.timeFrom)).slice(0, 24).map((s) => ({ teacher: s.teacher.fullName, type: s.slotType, from: dbToDate(s.dateFrom), to: dbToDate(s.dateTo), weekdays: s.weekdays ?? '', time: `${s.timeFrom}–${s.timeTo}`, reason: s.reason ?? '' }));
    const profiles = staff.filter((s) => (s.data as any)?.public_profile?.published).map((s) => ({ id: s.id, name: (s.data as any).public_profile.display_name }));
    return { token: await this.token(u), admin, scheduler: isScheduler(u), today, counts, cards, teachers: teachers.map((t) => ({ id: t.id, name: t.fullName })), classes: classes.map((c) => ({ id: c.id, name: c.name })), vehicles: vehicles.map((v) => ({ id: v.id, name: xeLabel(v) })),
      scheduleRows: ops.map((o) => { const v = (o.payload as any) ?? {}; return [o.id, names.get(o.entityId) ?? '', v.date ?? '', v.startTime ?? '', v.endTime ?? '', o.status, v.session_id || '—']; }),
      slotRows: slots.map((r) => [r.id, r.teacher.fullName, r.slotType, `${dbToDate(r.dateFrom)} → ${dbToDate(r.dateTo)}`, `${r.timeFrom}–${r.timeTo}`, r.status, r.reason ?? '']),
      payrollRows: payroll.map((r) => [r.id, names.get(r.teacherId) ?? '', `${dbToDate(r.dateFrom)} → ${dbToDate(r.dateTo)}`, Number(r.hours), Math.round(Number(r.amount)).toLocaleString('en-US'), r.status, r.obligationId]), profiles };
  }

  /** biz_slot_weekly: lịch cố định theo thứ, tối đa 2 khung giờ. */
  async weekly(u: AuthUser, b: Record<string, any>) {
    this.access(u);
    await withNamedLock(this.prisma, 'business-ledger', async (tx) => {
      await this.consume(tx, b);
      const tid = idIn(b, 'teacher_id', false), t = tid ? await tx.staff.findUnique({ where: { id: tid } }) : null; if (!t) fail('Mã đối tượng không hợp lệ: teacher_id');
      if (!(this.manage(u) || tid === u.entityId)) fail('Chỉ khai báo lịch của chính mình.');
      const kind = text(b, 'slot_type', true, 20); if (!['available', 'unavailable'].includes(kind)) fail('Loại lịch không hợp lệ.');
      const p = parseWeekly(b, nowVN().date); if ('error' in p) fail(p.error);
      const q = p as Exclude<typeof p, { error: string }>, reason = text(b, 'reason', false, 3000);
      let status = isAdmin(u) ? 'approved' : 'pending';
      if (kind === 'unavailable' && status === 'approved') for (const w of q.windows) if ((await this.slots.conflicts(tx, { teacherId: tid, dateFrom: q.from, dateTo: q.to, timeFrom: w[0], timeTo: w[1], weekdays: q.days.join(',') })).length) { status = 'pending'; break; }
      for (const w of q.windows) {
        const s = await tx.teacherSlot.create({ data: { teacherId: tid, slotType: kind, dateFrom: dateToDb(q.from), dateTo: dateToDb(q.to), timeFrom: w[0], timeTo: w[1], weekdays: q.days.join(','), status, reason, reviewedBy: status === 'approved' ? u.entityId : 0, createdBy: u.entityId } });
        await this.audit.log(u, 'create', 'giao-vien-nghiep-vu', s.id, 'Lịch giáo viên (lặp theo thứ)', { weekdays: q.days, window: w, from: q.from, to: q.to, type: kind, status });
      }
    });
    return { message: 'Đã lưu nghiệp vụ.' };
  }

  /** slot_review: duyệt / từ chối / hủy khung giờ. */
  async slotReview(u: AuthUser, b: Record<string, any>) {
    this.access(u);
    const status = text(b, 'decision', true, 20);
    if (!(isScheduler(u) || this.manage(u))) fail('Bạn không có quyền thực hiện nghiệp vụ này.');
    if (isScheduler(u) && !['rejected', 'cancelled'].includes(status)) fail('Dùng nút "Duyệt nghỉ" ở mục xử lý nghỉ để duyệt.');
    await withNamedLock(this.prisma, 'business-ledger', async (tx) => {
      await this.consume(tx, b);
      const id = idIn(b, 'slot_id', false), r = id ? await tx.teacherSlot.findUnique({ where: { id } }) : null;
      const today = nowVN().date;
      if (!(r && ['approved', 'rejected', 'cancelled'].includes(status) && (r.status === 'pending' || (r.status === 'approved' && status === 'cancelled' && dbToDate(r.dateFrom) >= today)))) fail('Lịch đã xử lý hoặc không thể thay đổi hồi tố.');
      if (status === 'approved' && r!.slotType === 'unavailable' && (await this.slots.conflicts(tx, { teacherId: r!.teacherId, dateFrom: dbToDate(r!.dateFrom), dateTo: dbToDate(r!.dateTo), timeFrom: r!.timeFrom, timeTo: r!.timeTo, weekdays: r!.weekdays })).length) fail('Có buổi dạy trùng khung nghỉ. Hãy xử lý (thay người dạy hoặc dời lịch) ở mục "Xử lý giáo viên xin nghỉ" rồi mới duyệt.');
      await tx.teacherSlot.update({ where: { id }, data: { status, reviewedBy: u.entityId } });
      await this.audit.log(u, 'update', 'giao-vien-nghiep-vu', id, 'Lịch giáo viên', { status });
    });
    return { message: 'Đã lưu nghiệp vụ.' };
  }

  /** schedule_propose: đăng ký lịch dạy chờ duyệt (chưa tạo buổi chính thức). */
  async propose(u: AuthUser, b: Record<string, any>) {
    this.access(u);
    await withNamedLock(this.prisma, 'calendar-write', async (tx) => {
      await this.consume(tx, b);
      const date = dateIn(b, 'session_date'), input = { classId: idIn(b, 'class_id'), teacherId: idIn(b, 'teacher_id'), vehicleId: idIn(b, 'vehicle_id', false), date, startTime: text(b, 'time_from', true, 5), endTime: text(b, 'time_to', true, 5), type: text(b, 'session_type', true, 30), location: text(b, 'location', false, 1000), content: text(b, 'reason', true, 3000), km: 0 };
      await this.sessions.validate(tx, u, input as any);
      if (date < nowVN().date) fail('Không đăng ký lịch trong quá khứ.');
      const op = await tx.businessOperation.create({ data: { kind: 'schedule', entityId: input.teacherId, payload: { ...input, session_id: 0 }, reason: input.content, requestedBy: u.entityId } });
      await this.audit.log(u, 'create', 'giao-vien-nghiep-vu', op.id, 'Đăng ký lịch dạy');
    });
    return { message: 'Đã lưu nghiệp vụ.' };
  }
  async scheduleReview(u: AuthUser, b: Record<string, any>) {
    if (!this.manage(u)) fail('Bạn không có quyền thực hiện nghiệp vụ này.');
    let tid = 0, approved = false, note = '', id = 0;
    await withNamedLock(this.prisma, 'calendar-write', async (tx) => {
      await this.consume(tx, b);
      id = idIn(b, 'operation_id'); const r = await tx.businessOperation.findFirst({ where: { id, kind: 'schedule' } }); if (!r || r.status !== 'pending') fail('Đăng ký lịch đã được xử lý.');
      const d = text(b, 'decision', true, 20); if (!['approve', 'reject'].includes(d)) fail('Quyết định không hợp lệ.'); approved = d === 'approve'; note = text(b, 'review_note', true, 3000);
      const payload: any = { ...(r!.payload as any) }; let sessionId = 0;
      if (approved) {
        if (payload.date < nowVN().date) fail('Ngày đăng ký đã qua.');
        const v = await this.sessions.validate(tx, u, payload);
        const s = await tx.session.create({ data: { ...v.data, allocationMode: 'individual', participants: { create: v.participants } } }); sessionId = s.id;
        if (s.category === DAT_CAT) await ganDiemDen(tx, { ids: [s.id] });
      }
      payload.session_id = sessionId; tid = r!.entityId;
      await tx.businessOperation.update({ where: { id }, data: { status: approved ? 'applied' : 'rejected', payload, reviewedBy: u.entityId, reviewNote: note, reviewedAt: new Date() } });
      await this.audit.log(u, 'update', 'giao-vien-nghiep-vu', id, 'Duyệt đăng ký lịch dạy', { approved, session_id: sessionId });
    });
    await this.notify.send('giao_vien', tid, 'schedule', `Đăng ký lịch dạy đã được ${approved ? 'duyệt' : 'từ chối'}`, note, `schedule-op-${id}`);
    return { message: 'Đã lưu nghiệp vụ.' };
  }
}

@Controller('teacher-hub')
@StaffOnly()
export class TeacherHubController {
  constructor(private s: TeacherHubService) {}
  @Get() hub(@CurrentUser() u: AuthUser) { return this.s.hub(u); }
  @Post('weekly') weekly(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.weekly(u, b); }
  @Post('slot-review') slotReview(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.slotReview(u, b); }
  @Post('propose') propose(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.propose(u, b); }
  @Post('schedule-review') scheduleReview(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.scheduleReview(u, b); }
}
