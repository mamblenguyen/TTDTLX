import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, Module, NotFoundException, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SessionsModule } from '../sessions/sessions.module';
import { SessionsService } from '../sessions/sessions.service';
import { AuditService } from '../common/audit.service';
import { NotifyService } from '../common/notify.service';
import { CurrentUser, StaffOnly } from '../auth/decorators';
import { AuthUser, canAccess, isAdmin, isScheduler } from '../auth/access';
import { availabilityErrors, sessionConflicts, slotsFor, teacherIssues } from '../common/rules';
import { addDays, dateToDb, dbToDate, isDate, isHM, nowVN, overlaps, toMinutes, weekdayOf } from '../common/time';
import { str } from '../common/util';

import { TEACHER_STAFF } from '../common/teacher-staff';
@Injectable()
export class SlotsService {
  constructor(private prisma: PrismaService, private sessions: SessionsService, private audit: AuditService, private notify: NotifyService) {}

  private slotText(s: { dateFrom: any; dateTo: any; timeFrom: string; timeTo: string }) {
    const f = typeof s.dateFrom === 'string' ? s.dateFrom : dbToDate(s.dateFrom), t = typeof s.dateTo === 'string' ? s.dateTo : dbToDate(s.dateTo), vn = (x: string) => x.split('-').reverse().join('/');
    return `${vn(f)}${f !== t ? ' – ' + vn(t) : ''} ${s.timeFrom}–${s.timeTo}`;
  }
  /** Giáo viên gửi đơn chờ xử lý: báo mọi người sắp lịch đang làm việc và quản trị viên. Lỗi gửi không làm hỏng việc tạo đơn. */
  private async tellOffice(slot: { id: number; slotType: string; dateFrom: any; dateTo: any; timeFrom: string; timeTo: string; reason: string | null }, teacherName: string) {
    try {
      const leave = slot.slotType === 'unavailable';
      const title = leave ? 'Giáo viên xin nghỉ dạy, chờ xử lý' : 'Giáo viên đăng ký lịch rảnh, chờ duyệt';
      const msg = `${teacherName}: ${this.slotText(slot)}${slot.reason ? ' · ' + slot.reason : ''}`;
      const sl = await this.prisma.staff.findMany({ where: { role: 'sap_lich', workStatus: { not: 'Ngừng công tác' } }, select: { id: true } });
      for (const s of sl) await this.notify.send('sap_lich', s.id, 'leave', title, msg, `slot-${slot.id}-new-sl${s.id}`);
      await this.notify.send('admin', 0, 'leave', title, msg, `slot-${slot.id}-new-admin`);
    } catch { /* bỏ qua */ }
  }
  /** Báo lại giáo viên khi đơn của mình được duyệt / bị từ chối / bị hủy bởi người khác. */
  private async tellTeacher(slot: { id: number; teacherId: number; slotType: string; dateFrom: any; dateTo: any; timeFrom: string; timeTo: string }, result: 'duyệt' | 'từ chối' | 'hủy', key: string) {
    try {
      const what = slot.slotType === 'unavailable' ? 'Đơn xin nghỉ dạy' : 'Đăng ký lịch rảnh';
      await this.notify.send('giao_vien', slot.teacherId, 'leave', `${what} đã được ${result === 'duyệt' ? 'duyệt' : result === 'từ chối' ? 'từ chối' : 'hủy'}`, `${this.slotText(slot)}`, `slot-${slot.id}-${key}`);
    } catch { /* bỏ qua */ }
  }

  private canManage(u: AuthUser) { return isScheduler(u) || (isAdmin(u) && canAccess(u, 'giao-vien-nghiep-vu')); }

  async list(u: AuthUser, q: any) {
    const where: any = { slotType: q.type ?? 'unavailable' };
    if (!this.canManage(u) && !isAdmin(u)) where.teacherId = u.entityId; else if (q.teacherId) where.teacherId = Number(q.teacherId);
    if (q.status) where.status = String(q.status);
    const rows = await this.prisma.teacherSlot.findMany({ where, orderBy: { id: 'desc' }, take: 100, include: { teacher: { select: { fullName: true } } } });
    return rows.map((s) => ({ id: s.id, teacherId: s.teacherId, teacherName: s.teacher.fullName, slotType: s.slotType, dateFrom: dbToDate(s.dateFrom), dateTo: dbToDate(s.dateTo), timeFrom: s.timeFrom, timeTo: s.timeTo, weekdays: s.weekdays, status: s.status, reason: s.reason }));
  }

  /** Các buổi CHƯA điểm danh của giáo viên trùng khung nghỉ. */
  async conflicts(db: any, slot: { teacherId: number; dateFrom: string; dateTo: string; timeFrom: string; timeTo: string; weekdays?: string | null }) {
    const days = slot.weekdays ? slot.weekdays.split(',').map(Number) : [];
    const rows = await db.session.findMany({ where: { teacherId: slot.teacherId, date: { gte: dateToDb(slot.dateFrom), lte: dateToDb(slot.dateTo) }, attendance: { none: {} } }, orderBy: { date: 'asc' }, include: { class: { select: { name: true } } } });
    return rows.filter((s: any) => (!days.length || days.includes(weekdayOf(dbToDate(s.date)))) && overlaps(toMinutes(slot.timeFrom), toMinutes(slot.timeTo), toMinutes(s.startTime), toMinutes(s.endTime)));
  }

  async create(u: AuthUser, b: any) {
    const teacherId = Number(b.teacherId ?? u.entityId);
    if (!this.canManage(u) && teacherId !== u.entityId) throw new ForbiddenException('Chỉ khai báo lịch của chính mình.');
    if (!(await this.prisma.staff.count({ where: { id: teacherId } }))) throw new BadRequestException('Giáo viên không hợp lệ.');
    const from = String(b.dateFrom), to = String(b.dateTo), today = nowVN().date;
    if (!isDate(from) || !isDate(to) || from < today || from > to || addDays(from, 366) < to) throw new BadRequestException('Khoảng ngày lịch rảnh/nghỉ không hợp lệ.');
    if (!isHM(b.timeFrom) || !isHM(b.timeTo) || b.timeFrom >= b.timeTo) throw new BadRequestException('Khung giờ không hợp lệ (giờ kết thúc phải sau giờ bắt đầu).');
    if (!['available', 'unavailable'].includes(b.slotType)) throw new BadRequestException('Loại lịch không hợp lệ.');
    const reason = str(b.reason, 3000); if (!reason) throw new BadRequestException('Vui lòng nhập lý do.');
    const weekdays = Array.isArray(b.weekdays) && b.weekdays.length ? b.weekdays.map(Number).filter((n: number) => n >= 1 && n <= 7).join(',') : null;
    const slot = await this.prisma.teacherSlot.create({ data: { teacherId, slotType: b.slotType, dateFrom: dateToDb(from), dateTo: dateToDb(to), timeFrom: b.timeFrom, timeTo: b.timeTo, weekdays, reason, createdBy: u.entityId, status: 'pending' } });
    let status = 'pending', conflicts = 0;
    if (isScheduler(u) || (isAdmin(u) && b.autoApprove)) {
      conflicts = b.slotType === 'unavailable' ? (await this.conflicts(this.prisma, { teacherId, dateFrom: from, dateTo: to, timeFrom: b.timeFrom, timeTo: b.timeTo, weekdays })).length : 0;
      if (!conflicts) { await this.prisma.teacherSlot.update({ where: { id: slot.id }, data: { status: 'approved', reviewedBy: u.entityId } }); status = 'approved'; }
      await this.notify.send('giao_vien', teacherId, 'schedule', b.slotType === 'unavailable' ? 'Đã ghi lịch nghỉ cho bạn' : 'Đã ghi lịch rảnh cho bạn', `${from}${from !== to ? ' – ' + to : ''} ${b.timeFrom}–${b.timeTo} · ${reason}${conflicts ? ` · Đang xử lý ${conflicts} buổi dạy trùng.` : ''}`, `slot-${slot.id}-rec`);
    }
    if (u.role === 'giao_vien' && status === 'pending') await this.tellOffice(slot, u.name);
    await this.audit.log(u, 'create', 'xin-nghi', slot.id);
    return { id: slot.id, status, conflicts };
  }

  /** Giáo viên có thể dạy thay buổi $s: rảnh, đủ điều kiện, thuộc nhóm giáo viên của lớp (nếu lớp có khai). */
  async substitutes(db: any, s: any, leaveTeacher: number) {
    const date = dbToDate(s.date); const cls = s.classId ? await db.class.findUnique({ where: { id: s.classId }, include: { teachers: true } }) : null;
    const kind = s.type === 'Thực hành' ? 'Thực hành' : 'Lý thuyết';
    const pool = new Set<number>(); if (cls) { for (const t of cls.teachers.filter((x: any) => x.kind === (kind === 'Thực hành' ? 'th' : 'lt'))) pool.add(t.staffId); const main = kind === 'Thực hành' ? cls.practiceTeacherId : cls.theoryTeacherId; if (main) pool.add(main); }
    const teachers = await db.staff.findMany({ where: { AND: [TEACHER_STAFF], workStatus: 'Đang làm việc', id: { not: leaveTeacher } } });
    const rows = await this.sessions.dayRows(db, date, s.id); const out: { id: number; name: string }[] = [];
    for (const t of teachers) {
      if (pool.size && !pool.has(t.id)) continue;
      const lite = { id: t.id, role: t.role, workStatus: t.workStatus, teacherType: t.teacherType, specialty: t.specialty, permitExpiry: dbToDate(t.permitExpiry) || null, employmentStart: dbToDate(t.employmentStart) || null, employmentEnd: dbToDate(t.employmentEnd) || null };
      if (teacherIssues(lite, kind, cls?.licenseClass, date).length || availabilityErrors(await this.sessions.slotsOf(db, t.id, date), date, s.startTime, s.endTime).length) continue;
      const parts = await db.sessionParticipant.findMany({ where: { sessionId: s.id } });
      const ctx = await this.sessions.studentsCtx(db, [...(s.studentId ? [s.studentId] : []), ...parts.map((p: any) => p.studentId)]);
      if (sessionConflicts({ classId: s.classId, teacherId: t.id, vehicleId: null, date, start: s.startTime, end: s.endTime, studentIds: s.studentId ? [s.studentId] : [] }, rows.filter((r) => r.teacherId === t.id || r.studentId === s.studentId), ctx).length) continue;
      out.push({ id: t.id, name: t.fullName });
    }
    return out;
  }

  /** leave_students: học viên bị ảnh hưởng (chọn riêng hoặc cả lớp còn học). */
  private async studentCount(c: any) {
    const ids = new Set<number>([...(c.studentId ? [c.studentId] : []), ...(await this.prisma.sessionParticipant.findMany({ where: { sessionId: c.id, kind: 'participant' } })).map((p) => p.studentId)]);
    if (ids.size) return ids.size;
    return this.prisma.student.count({ where: { classId: c.classId ?? -1, status: { notIn: ['Bảo lưu', 'Nghỉ', 'Lưu trữ'] } } });
  }

  async detail(u: AuthUser, id: number) {
    if (!this.canManage(u) && !isAdmin(u)) throw new ForbiddenException('Không có quyền.');
    const s = await this.prisma.teacherSlot.findUnique({ where: { id }, include: { teacher: { select: { fullName: true } } } });
    if (!s) throw new NotFoundException('Không tìm thấy khung nghỉ.');
    const conflicts = await this.conflicts(this.prisma, { teacherId: s.teacherId, dateFrom: dbToDate(s.dateFrom), dateTo: dbToDate(s.dateTo), timeFrom: s.timeFrom, timeTo: s.timeTo, weekdays: s.weekdays });
    return { id: s.id, teacherName: s.teacher.fullName, status: s.status, reason: s.reason, dateFrom: dbToDate(s.dateFrom), dateTo: dbToDate(s.dateTo), timeFrom: s.timeFrom, timeTo: s.timeTo, conflicts: await Promise.all(conflicts.map(async (c: any) => ({ id: c.id, date: dbToDate(c.date), start: c.startTime, end: c.endTime, type: c.type, className: c.class?.name ?? '', students: await this.studentCount(c), substitutes: await this.substitutes(this.prisma, c, s.teacherId) }))) };
  }

  /** Xử lý từng buổi bị trùng (thay người dạy / dời lịch) rồi duyệt nghỉ – trong một giao dịch. */
  async resolve(u: AuthUser, id: number, b: { auto?: boolean; acts?: Record<string, { act: 'sub' | 'move'; teacherId?: number; date?: string; from?: string; to?: string }> }) {
    if (!this.canManage(u)) throw new ForbiddenException('Bạn không có quyền thực hiện nghiệp vụ này.');
    const notices: [string, number, string, string, string][] = [];
    await this.sessions.withLock(async (tx) => {
      const slot = await tx.teacherSlot.findUnique({ where: { id } });
      if (!slot || slot.status !== 'pending' || slot.slotType !== 'unavailable') throw new BadRequestException('Khung nghỉ không còn chờ xử lý.');
      const sl = { teacherId: slot.teacherId, dateFrom: dbToDate(slot.dateFrom), dateTo: dbToDate(slot.dateTo), timeFrom: slot.timeFrom, timeTo: slot.timeTo, weekdays: slot.weekdays };
      for (const c of await this.conflicts(tx, sl)) {
        let a = b.acts?.[String(c.id)]; const label = `${dbToDate(c.date)} ${c.startTime}–${c.endTime}`;
        // Duyệt nhanh: buổi chưa chọn cách xử lý thì tự thay bằng giáo viên rảnh đầu tiên (nếu có).
        if ((!a || !['sub', 'move'].includes(a.act)) && b.auto) { const subs = await this.substitutes(tx, c, slot.teacherId); if (subs.length) a = { act: 'sub', teacherId: subs[0].id }; }
        if (!a || !['sub', 'move'].includes(a.act)) throw new BadRequestException(b.auto ? `Buổi ${label} không có giáo viên rảnh để thay. Mở "Chọn cách xử lý từng buổi" để dời lịch.` : `Chọn cách xử lý cho buổi ${label} (thay người dạy hoặc dời lịch).`);
        const parts = await tx.sessionParticipant.findMany({ where: { sessionId: c.id, kind: 'participant' } });
        const students = [...new Set([...(c.studentId ? [c.studentId] : []), ...parts.map((p: any) => p.studentId)])];
        let msg = '';
        if (a.act === 'sub') {
          const ok = (await this.substitutes(tx, c, slot.teacherId)).some((t) => t.id === a.teacherId);
          if (!ok) throw new BadRequestException(`Giáo viên thay cho buổi ${label} không hợp lệ hoặc đã bận.`);
          await tx.session.update({ where: { id: c.id }, data: { teacherId: a.teacherId } });
          msg = `Buổi ${c.class?.name ?? ''} ngày ${label}: giáo viên nghỉ, đổi sang giáo viên khác. Giờ học không đổi.`;
          notices.push(['giao_vien', a.teacherId!, 'Bạn được phân dạy thay', msg, `leave-${id}-${c.id}-sub`]);
        } else {
          const nd = String(a.date), ns = String(a.from), ne = String(a.to);
          if (!isDate(nd) || !isHM(ns) || !isHM(ne) || ns >= ne) throw new BadRequestException(`Giờ mới của buổi ${label} không hợp lệ.`);
          if (nd + ns <= nowVN().date + `${String(Math.floor(nowVN().minutes / 60)).padStart(2, '0')}:${String(nowVN().minutes % 60).padStart(2, '0')}`) throw new BadRequestException(`Giờ mới của buổi ${label} phải ở tương lai.`);
          if (slotsFor([{ slotType: 'unavailable', timeFrom: slot.timeFrom, timeTo: slot.timeTo, dateFrom: sl.dateFrom, dateTo: sl.dateTo, weekdays: slot.weekdays, status: 'approved' }], nd).length && ns < slot.timeTo && ne > slot.timeFrom) throw new BadRequestException(`Giờ mới của buổi ${label} vẫn trùng thời gian giáo viên xin nghỉ.`);
          const t = await tx.staff.findUnique({ where: { id: c.teacherId } });
          const cls = c.classId ? await tx.class.findUnique({ where: { id: c.classId } }) : null;
          const lite = t && { id: t.id, role: t.role, workStatus: t.workStatus, teacherType: t.teacherType, specialty: t.specialty, permitExpiry: dbToDate(t.permitExpiry) || null, employmentStart: dbToDate(t.employmentStart) || null, employmentEnd: dbToDate(t.employmentEnd) || null };
          const errs = [...teacherIssues(lite, c.type === 'Thực hành' ? 'Thực hành' : 'Lý thuyết', cls?.licenseClass, nd), ...availabilityErrors(await this.sessions.slotsOf(tx, c.teacherId, nd), nd, ns, ne),
            ...sessionConflicts({ classId: c.classId, teacherId: c.teacherId, vehicleId: c.vehicleId, date: nd, start: ns, end: ne, studentIds: students }, await this.sessions.dayRows(tx, nd, c.id), await this.sessions.studentsCtx(tx, students))];
          if (errs.length) throw new BadRequestException(`Giờ mới của buổi ${label} không dùng được: ${[...new Set(errs)].join(' ')}`);
          await tx.session.update({ where: { id: c.id }, data: { date: dateToDb(nd), startTime: ns, endTime: ne } });
          msg = `Buổi ${c.class?.name ?? ''} ngày ${label}: giáo viên xin nghỉ, lịch được dời sang ${nd} ${ns}–${ne}.`;
          notices.push(['giao_vien', c.teacherId, 'Buổi dạy được dời lịch', msg, `leave-${id}-${c.id}-mvt`]);
        }
        for (const sid of students) {
          notices.push(['hoc_vien', sid, 'Lịch học thay đổi', msg, `leave-${id}-${c.id}-hv-${sid}`]);
          const owner = (await tx.student.findUnique({ where: { id: sid }, select: { ownerId: true } }))?.ownerId; if (owner) notices.push(['sap_lich', owner, 'Lịch học của học viên bạn phụ trách đã đổi', msg, `leave-${id}-${c.id}-own-${owner}`]);
        }
      }
      if ((await this.conflicts(tx, sl)).length) throw new BadRequestException('Còn buổi chưa xử lý.');
      await tx.teacherSlot.update({ where: { id }, data: { status: 'approved', reviewedBy: u.entityId } });
    });
    for (const [role, rid, title, msg, key] of notices) await this.notify.send(role as any, rid, 'schedule', title, msg, key);
    const done = await this.prisma.teacherSlot.findUnique({ where: { id } });
    if (done) await this.tellTeacher(done, 'duyệt', 'ok');
    await this.audit.log(u, 'resolve', 'xin-nghi', id);
    return { ok: true };
  }

  async cancel(u: AuthUser, id: number) {
    const s = await this.prisma.teacherSlot.findUnique({ where: { id } });
    if (!s) throw new NotFoundException('Không tìm thấy khung nghỉ.');
    if (!(this.canManage(u) || (s.teacherId === u.entityId && s.status === 'pending'))) throw new ForbiddenException('Không có quyền hủy.');
    if (dbToDate(s.dateTo) < nowVN().date || !['pending', 'approved'].includes(s.status)) throw new BadRequestException('Lịch đã xử lý hoặc không thể thay đổi hồi tố.');
    await this.prisma.teacherSlot.update({ where: { id }, data: { status: 'cancelled', reviewedBy: u.entityId } });
    if (s.teacherId !== u.entityId) await this.tellTeacher(s, 'hủy', 'cancel');   // người khác hủy đơn của giáo viên thì báo lại
    await this.audit.log(u, 'cancel', 'xin-nghi', id);
    return { ok: true };
  }
  async reject(u: AuthUser, id: number) {
    if (!this.canManage(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch được từ chối.');
    const s = await this.prisma.teacherSlot.findUnique({ where: { id } }); if (!s || s.status !== 'pending') throw new BadRequestException('Lịch đã xử lý.');
    await this.prisma.teacherSlot.update({ where: { id }, data: { status: 'rejected', reviewedBy: u.entityId } });
    await this.tellTeacher(s, 'từ chối', 'reject');
    return { ok: true };
  }
}

@Controller('teacher-slots') @StaffOnly()
export class SlotsController {
  constructor(private s: SlotsService) {}
  @Get() list(@CurrentUser() u: AuthUser, @Query() q: any) { return this.s.list(u, q); }
  @Post() create(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.create(u, b); }
  @Get(':id') detail(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.detail(u, id); }
  @Post(':id/resolve') resolve(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.s.resolve(u, id, b); }
  @Post(':id/cancel') cancel(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.cancel(u, id); }
  @Post(':id/reject') reject(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.reject(u, id); }
}
@Module({ imports: [SessionsModule], controllers: [SlotsController], providers: [SlotsService], exports: [SlotsService] })
export class SlotsModule {}
