/** Báo cáo / Thống kê + Nhận xét học viên (port của views/bao-cao.php, views/nhan-xet.php). */
import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, Post, Query } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ScopeService } from '../common/scope.service';
import { AuditService } from '../common/audit.service';
import { NotifyService } from '../common/notify.service';
import { Access, CurrentUser, StaffOnly } from '../auth/decorators';
import { AuthUser, canAccess, isAdmin, isStudent } from '../auth/access';
import { dateToDb, dbToDate, isDate, nowVN } from '../common/time';
import { sanitizeTextarea, sanitizeText } from '../common/fee-schedule';
import { hoursBetween } from '../common/attendance';
import { flowNum } from '../common/teacher-load';
import { LedgerService } from '../finance/ledger.service';

const fail = (m: string): never => { throw new BadRequestException(m); };
const expiring = (d: string, today: string) => !!d && d <= new Date(Date.parse(today + 'T00:00:00Z') + 30 * 864e5).toISOString().slice(0, 10);
export const COMPLETION = ['Hoàn thành tốt', 'Cần luyện thêm', 'Chưa hoàn thành'];

@Injectable()
export class ReportsService {
  constructor(private prisma: PrismaService, private scope: ScopeService, private audit: AuditService, private notify: NotifyService, private ledger: LedgerService) {}

  async report(q: { from?: string; to?: string }) {
    const today = nowVN().date, from = q.from || today.slice(0, 8) + '01', to = q.to || today;
    if (!isDate(from) || !isDate(to) || from > to) fail('Khoảng ngày không hợp lệ.');
    const pays = await this.prisma.payment.findMany({ where: { paidDate: { not: null } }, select: { paidDate: true, amount: true } }), by = new Map<string, number>();
    for (const p of pays) { const k = dbToDate(p.paidDate).slice(0, 7); by.set(k, (by.get(k) ?? 0) + Number(p.amount)); }
    const revenue = [...by].sort((a, b) => b[0].localeCompare(a[0])).slice(0, 12);
    const alerts: [string, string, string][] = [];
    for (const v of await this.prisma.vehicle.findMany()) for (const [k, l] of [['inspectionExpiry', 'Kiểm định'], ['insuranceExpiry', 'Bảo hiểm'], ['permitExpiry', 'Giấy phép tập lái']] as const) { const d = dbToDate((v as any)[k]); if (expiring(d, today)) alerts.push([v.plateNumber, l, d]); }
    const teachers = await this.prisma.staff.findMany({ where: { role: 'giao_vien' }, orderBy: { id: 'asc' } });
    for (const t of teachers) { const d = dbToDate(t.permitExpiry); if (expiring(d, today)) alerts.push([t.fullName, 'Giấy phép dạy thực hành', d]); }
    const classes = await this.prisma.class.findMany({ orderBy: { id: 'desc' }, include: { students: { select: { id: true } } } }), passRows = [];
    for (const c of classes) {
      let total = 0, pass = 0;
      for (const s of c.students) { const r = await this.prisma.examResult.findFirst({ where: { studentId: s.id }, orderBy: { id: 'desc' }, select: { overallResult: true } }); if (r && r.overallResult !== null) { total++; if (r.overallResult === 'dat') pass++; } }
      passRows.push([c.name, c.licenseClass ?? '', c.students.length, total, pass, (total ? Math.round(pass / total * 1000) / 10 : 0) + '%']);
    }
    const hours = [];
    for (const t of teachers) { const rows = await this.prisma.session.findMany({ where: { teacherId: t.id }, select: { startTime: true, endTime: true } }); hours.push([t.fullName, (t.data as any)?.loai_giao_vien ?? t.teacherType ?? '', rows.length, flowNum(rows.reduce((a, r) => a + hoursBetween(r.startTime, r.endTime), 0))]); }
    return { from, to, totals: await this.ledger.totals(from, to), revenue: revenue.map(([m, a]) => [m, Math.round(a).toLocaleString('en-US') + ' VNĐ']), alerts, passRows, hours };
  }

  /* ---------------- nhận xét học viên ---------------- */
  private async scoped(u: AuthUser) {
    const vis = await this.scope.visibleClassIds(u);
    const students = await this.prisma.student.findMany({ where: vis === null ? {} : { classId: { in: vis.length ? vis : [0] } }, orderBy: { fullName: 'asc' }, select: { id: true, fullName: true, classId: true } });
    return { vis, students };
  }
  /** Nhận xét học viên: giáo viên (trong phạm vi lớp/buổi của mình) hoặc quản trị có module "Nhận xét học viên". */
  private feedbackAllowed(u: AuthUser) { return !isStudent(u) && (u.role === 'giao_vien' || canAccess(u, 'nhan-xet')); }
  async feedbackPage(u: AuthUser) {
    if (!this.feedbackAllowed(u)) throw new ForbiddenException('Bạn không có quyền.');
    const { students } = await this.scoped(u), classIds = [...new Set(students.map((s) => s.classId).filter((x): x is number => !!x))];
    const sessions = await this.prisma.session.findMany({ where: { classId: { in: classIds.length ? classIds : [0] }, ...(isAdmin(u) ? {} : { teacherId: u.entityId }) }, orderBy: [{ date: 'desc' }, { id: 'desc' }], take: 200, include: { class: { select: { name: true } } } });
    const ids = students.map((s) => s.id), rows = await this.prisma.studentFeedback.findMany({ where: isAdmin(u) ? {} : { studentId: { in: ids.length ? ids : [0] } }, orderBy: { id: 'desc' }, take: 100 });
    const names = new Map((await this.prisma.student.findMany({ where: { id: { in: rows.map((r) => r.studentId) } }, select: { id: true, fullName: true } })).map((s) => [s.id, s.fullName])), tn = new Map((await this.prisma.staff.findMany({ select: { id: true, fullName: true } })).map((s) => [s.id, s.fullName]));
    return { students: students.map((s) => ({ id: s.id, name: s.fullName, classId: s.classId ?? 0 })), completion: COMPLETION,
      sessions: sessions.map((s) => ({ id: s.id, classId: s.classId ?? 0, label: [dbToDate(s.date).split('-').reverse().join('/'), s.startTime, s.type, s.class?.name ?? ''].filter(Boolean).join(' · ') })),
      rows: rows.map((r) => [dbToDate(r.feedbackDate), names.get(r.studentId) ?? '', tn.get(r.teacherId) ?? '', r.completionStatus ?? '', r.content ?? '']) };
  }
  async feedbackSave(u: AuthUser, b: Record<string, any>) {
    if (!this.feedbackAllowed(u)) throw new ForbiddenException('Bạn không có quyền.');
    const { students } = await this.scoped(u), sid = Number(b.student_id) || 0, s = students.find((x) => x.id === sid);
    if (!s) fail('Học viên không thuộc phạm vi được phép.');
    const content = sanitizeTextarea(b.content).trim(); if (!content) fail('Vui lòng nhập nhận xét.');
    const session = Number(b.session_id) || 0;
    if (session) { const x = await this.prisma.session.findUnique({ where: { id: session } }); if (!x || x.classId !== s!.classId || (!isAdmin(u) && x.teacherId !== u.entityId)) fail('Buổi học được chọn không thuộc học viên này hoặc bạn không có quyền truy cập.'); }
    const f = await this.prisma.studentFeedback.create({ data: { studentId: sid, sessionId: session, teacherId: u.entityId, feedbackDate: dateToDb(nowVN().date), content, completionStatus: sanitizeText(b.completion_status) } });
    await this.notify.send('hoc_vien', sid, 'feedback', 'Nhận xét mới từ giáo viên', content, 'feedback-' + f.id);
    return { message: 'Đã gửi nhận xét cho học viên.' };
  }
}

@Controller()
@StaffOnly()
export class ReportsController {
  constructor(private s: ReportsService) {}
  @Get('stats-report') @Access('bao-cao') report(@Query() q: any) { return this.s.report(q); }
  @Get('feedback') feedback(@CurrentUser() u: AuthUser) { return this.s.feedbackPage(u); }
  @Post('feedback') save(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.feedbackSave(u, b); }
}
