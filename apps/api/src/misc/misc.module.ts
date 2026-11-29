import { DashboardExtrasController, DashboardExtrasService } from './dashboard-extras';
import { PagesController, PagesService } from './pages.service';
import { ToolsController, ToolsService } from './tools.service';
import { DraftsController, DraftsService } from './drafts.service';
import { InboxController, InboxService } from './inbox.service';
import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Injectable, Module, Param, ParseIntPipe, Patch, Post, Query } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ProgressService } from '../common/progress.service';
import { ScopeService } from '../common/scope.service';
import { AuditService } from '../common/audit.service';
import { Access, AdminOnly, CurrentUser, StaffOnly } from '../auth/decorators';
import { AuthUser, canAccess, isAdmin, isOffice, isScheduler, isStudent } from '../auth/access';
import { BookingService } from '../booking/booking.service';
import { SessionsModule } from '../sessions/sessions.module';
import { dateToDb, dbToDate, isDate, nowVN } from '../common/time';
import { dateOrNull, intOrNull, money, page, reqStr, str } from '../common/util';
import { RANGE_PRESETS, buildRevenueSeries, rangeFromPreset } from '../common/ranges';

@Injectable()
export class MiscService {
  constructor(private prisma: PrismaService, private progress: ProgressService, private scope: ScopeService, private audit: AuditService, private booking: BookingService) {}

  /** Việc cần làm của Sắp lịch: học viên của mình cần xếp thêm lịch (theo tiến độ) và hồ sơ chờ hoàn thiện. */
  async todo(u: AuthUser) {
    if (!isScheduler(u)) return null;
    const rows = await this.prisma.student.findMany({ where: { ownerId: u.entityId, status: { notIn: ['Bảo lưu', 'Nghỉ', 'Lưu trữ', 'Đã thi đạt', 'Đã cấp GPLX'] } }, orderBy: { fullName: 'asc' }, take: 200, select: { id: true, fullName: true, status: true } });
    const out = { mine: rows.length, schedule: [] as any[], files: [] as any[] };
    for (const s of rows) {
      if (['Mới tiếp nhận', 'Chờ bổ sung', 'Đã duyệt hồ sơ'].includes(s.status)) { out.files.push({ id: s.id, name: s.fullName, status: s.status }); continue; }
      const st = await this.booking.items(s.id);
      const need = Object.values(st.items).filter((i: any) => i.status === 'open').map((i: any) => `${i.label} ${i.note}`);
      if (need.length) out.schedule.push({ id: s.id, name: s.fullName, need });
    }
    return out;
  }

  async dashboard(u: AuthUser) {
    const today = dateToDb(nowVN().date);
    if (isStudent(u)) {
      const [next, progress, requests] = await Promise.all([this.prisma.session.findMany({ where: { date: { gte: today }, OR: [{ studentId: u.entityId }, { participants: { some: { studentId: u.entityId } } }] }, orderBy: [{ date: 'asc' }, { startTime: 'asc' }], take: 5, include: { teacher: { select: { fullName: true } } } }), this.progress.forStudent(u.entityId), this.prisma.request.count({ where: { studentId: u.entityId, status: 'pending' } })]);
      return { kind: 'student', next: next.map((s) => ({ id: s.id, date: dbToDate(s.date), start: s.startTime, end: s.endTime, type: s.type, content: s.content, teacher: s.teacher?.fullName })), progress, pendingRequests: requests };
    }
    const vis = await this.scope.visibleClassIds(u);
    const classWhere = vis === null ? {} : { classId: { in: vis.length ? vis : [0] } };
    const [students, classes, teachers, vehicles, todaySessions] = await Promise.all([this.prisma.student.count({ where: { ...classWhere, status: { notIn: ['Lưu trữ', 'Nghỉ'] } } }), this.prisma.class.count({ where: { ...(vis === null ? {} : { id: { in: vis.length ? vis : [0] } }), status: 'Đang mở' } }), this.prisma.staff.count({ where: { role: 'giao_vien', workStatus: 'Đang làm việc' } }), this.prisma.vehicle.count(), this.prisma.session.count({ where: { date: today, ...(isOffice(u) ? {} : { teacherId: u.entityId }) } })]);
    const waiting = await this.booking.waiting(u);
    const unread = await this.prisma.notification.count({ where: { recipientRole: u.role, recipientId: { in: [0, u.entityId] }, isRead: false } });
    return { kind: 'staff', counts: { students, classes, teachers, vehicles, todaySessions, unread }, waiting: waiting.length, waitingItems: waiting.slice(0, 6), todo: await this.todo(u) };
  }

  /** Số liệu trang Tổng quan của nhân viên (port của views/dashboard.php), có phạm vi theo lớp/học viên được xem. */
  async overview(u: AuthUser, q: { dt?: string; dt_from?: string; dt_to?: string }) {
    if (!isAdmin(u)) throw new ForbiddenException('Tổng quan số liệu chỉ dành cho quản trị viên.');
    const vis = await this.scope.visibleClassIds(u);
    const classWhere: any = vis === null ? {} : { id: { in: vis.length ? vis : [0] } };
    const studentWhere: any = vis === null ? {} : { classId: { in: vis.length ? vis : [0] } };
    const today = nowVN().date;
    const preset = q.dt && q.dt in RANGE_PRESETS ? q.dt : '30ngay';
    const [from, to] = rangeFromPreset(preset, String(q.dt_from ?? ''), String(q.dt_to ?? ''), today);
    const [students, classesAll, classesOpen] = await Promise.all([this.prisma.student.count({ where: studentWhere }), this.prisma.class.count({ where: classWhere }), this.prisma.class.count({ where: { ...classWhere, status: 'Đang mở' } })]);
    let teachers: number;
    if (vis !== null) {
      const rows = await this.prisma.class.findMany({ where: classWhere, select: { theoryTeacherId: true, practiceTeacherId: true } });
      teachers = new Set(rows.flatMap((r) => [r.theoryTeacherId, r.practiceTeacherId]).filter((x): x is number => !!x && x > 0)).size;
    } else teachers = await this.prisma.staff.count({ where: { role: 'giao_vien' } });
    const results = await this.prisma.examResult.findMany({ where: { overallResult: { in: ['dat', 'khong_dat'] }, ...(vis === null ? {} : { studentId: { in: (await this.prisma.student.findMany({ where: studentWhere, select: { id: true } })).map((s) => s.id) } }) }, select: { overallResult: true } });
    const examTotal = results.length, examPassed = results.filter((r) => r.overallResult === 'dat').length;
    const pays = await this.prisma.payment.findMany({ where: { paidDate: { gte: dateToDb(from), lte: dateToDb(to) }, ...(vis === null ? {} : { student: studentWhere }) }, select: { paidDate: true, amount: true } });
    const sums: Record<string, number> = {};
    for (const p of pays) if (p.paidDate) { const k = dbToDate(p.paidDate); sums[k] = (sums[k] ?? 0) + Number(p.amount); }
    const series = buildRevenueSeries(from, to, sums);
    const chart: Record<string, number> = { 'Đang học': 0, 'Bảo lưu': 0, 'Chờ thi': 0, 'Đã thi đạt': 0, 'Đã cấp GPLX': 0 };
    for (const g of await this.prisma.student.groupBy({ by: ['status'], where: studentWhere, _count: { _all: true } })) { const k = g.status || 'Đang học'; if (k in chart) chart[k] += g._count._all; }
    const open = await this.prisma.class.findMany({ where: { ...classWhere, status: 'Đang mở' }, orderBy: { id: 'desc' }, take: 8, include: { theoryTeacher: { select: { fullName: true } }, practiceTeacher: { select: { fullName: true } }, _count: { select: { students: true } } } });
    return {
      counts: { students, classesOpen, classesAll, teachers }, exam: { total: examTotal, passed: examPassed, rate: examTotal ? Math.round((examPassed / examTotal) * 100) : 0 },
      revenue: { ...series, from, to, preset, presets: RANGE_PRESETS }, statusChart: chart,
      openClasses: open.map((c) => ({ id: c.id, name: c.name, licenseClass: c.licenseClass ?? '', teacher: c.theoryTeacher?.fullName ?? c.practiceTeacher?.fullName ?? '', studentCount: c._count.students, capacity: c.capacity, startDate: dbToDate(c.startDate) })),
    };
  }

  /* ---------- thông báo ---------- */
  notifications(u: AuthUser, q: any) { return this.prisma.notification.findMany({ where: { recipientRole: u.role, recipientId: { in: [0, u.entityId] }, ...(q.unread === '1' ? { isRead: false } : {}) }, orderBy: { id: 'desc' }, take: 100 }); }
  async markRead(u: AuthUser, id: number) { if ((await this.prisma.notification.updateMany({ where: { id, recipientRole: u.role, recipientId: { in: [0, u.entityId] } }, data: { isRead: true } })).count) await this.prisma.notificationDelivery.updateMany({ where: { notificationId: id, readAt: null }, data: { readAt: new Date() } }); return { ok: true }; }
  async deleteNotice(u: AuthUser, id: number) { await this.prisma.notification.deleteMany({ where: { id, recipientRole: u.role, recipientId: { in: [0, u.entityId] } } }); return { ok: true }; }

  async audits(q: any) { const { skip, take } = page(q); return this.prisma.auditLog.findMany({ orderBy: { id: 'desc' }, skip, take }); }
}

@Controller()
export class MiscController {
  constructor(private s: MiscService) {}
  @Get('dashboard') dashboard(@CurrentUser() u: AuthUser) { return this.s.dashboard(u); }
  @Get('dashboard/overview') @StaffOnly() overview(@CurrentUser() u: AuthUser, @Query() q: any) { return this.s.overview(u, q); }
  @Get('todo') @StaffOnly() todo(@CurrentUser() u: AuthUser) { return this.s.todo(u); }
  @Get('notifications') notifications(@CurrentUser() u: AuthUser, @Query() q: any) { return this.s.notifications(u, q); }
  @Post('notifications/:id/read') read(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.markRead(u, id); }
  @Delete('notifications/:id') del(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.deleteNotice(u, id); }
  @Get('audit-logs') @StaffOnly() @Access('nhat-ky') audits(@Query() q: any) { return this.s.audits(q); }
}
@Module({ imports: [SessionsModule], controllers: [MiscController, DashboardExtrasController, PagesController, ToolsController, DraftsController, InboxController], providers: [MiscService, BookingService, DashboardExtrasService, PagesService, ToolsService, DraftsService, InboxService] })
export class MiscModule {}
