import { Controller, Get, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CurrentUser, StaffOnly } from '../auth/decorators';
import { AuthUser, canAccess, isAdmin, isScheduler, isStudent } from '../auth/access';
import { dateToDb, dbToDate, nowVN } from '../common/time';
import { scheduleBalance } from '../common/fee-schedule';
import { ScopeService } from '../common/scope.service';
import { BookingService } from '../booking/booking.service';

const KINDS: Record<string, string> = { leave: 'Xin nghỉ', makeup: 'Học bù', reserve: 'Bảo lưu', booking: 'Đăng ký lịch học', reschedule: 'Đổi lịch', payment: 'Xác nhận thanh toán' };
const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const weekOf = (d: string) => { const dow = (new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7; return [addDays(d, -dow), addDays(d, 6 - dow)] as const; };

/** Các thẻ phụ của trang Tổng quan + số đơn chờ trên menu (flow_pending_counts, load_idle_card, finance_summary, home_tasks). */
@Injectable()
export class DashboardExtrasService {
  constructor(private prisma: PrismaService, private scope: ScopeService, private booking: BookingService) {}

  /** scheduler_todo: học viên mình phụ trách cần xếp thêm lịch thực hành / hồ sơ chờ hoàn thiện (chỉ Sắp lịch). */
  async schedulerTodo(u: AuthUser) {
    const out = { mine: 0, schedule: [] as { id: number; name: string; need: string[] }[], files: [] as { id: number; name: string; status: string }[] };
    const rows = await this.prisma.student.findMany({ where: { ownerId: u.entityId, status: { notIn: ['Bảo lưu', 'Nghỉ', 'Lưu trữ', 'Đã thi đạt', 'Đã cấp GPLX'] } }, orderBy: { fullName: 'asc' }, take: 200, select: { id: true, fullName: true, status: true } });
    out.mine = rows.length;
    for (const r of rows) {
      if (['Mới tiếp nhận', 'Chờ bổ sung', 'Đã duyệt hồ sơ'].includes(r.status)) { out.files.push({ id: r.id, name: r.fullName, status: r.status }); continue; }
      if (!['Đang học', 'Chờ thi'].includes(r.status)) continue;
      const need = Object.values((await this.booking.items(r.id)).items as Record<string, any>).filter((i) => i.status === 'open').map((i) => `${i.label} ${i.note}`);
      if (need.length) out.schedule.push({ id: r.id, name: r.fullName, need });
    }
    return out;
  }

  /** flow_pending_counts: đơn đang chờ bạn xử lý theo trang. */
  async pending(u: AuthUser) {
    const out = { 'lich-nghiep-vu': 0, 'dang-ky-lich': 0, 'xin-nghi': 0, 'yeu-cau': 0, 'giao-vien-nghiep-vu': 0, total: 0, items: [] as { id: number; student: string; text: string; page: string }[] };
    if (isStudent(u) || !u.entityId) return out;
    const admin = isAdmin(u), today = nowVN().date;
    const push = (page: string, id: number, student: string, text: string) => { (out as any)[page]++; out.total++; if (out.items.length < 6) out.items.push({ id, student, text, page }); };
    if (admin) {
      const rows = await this.prisma.request.findMany({ where: { status: 'pending' }, orderBy: { id: 'desc' }, take: 300, include: { student: { select: { fullName: true } } } });
      for (const r of rows) push(r.requestType === 'payment' ? 'yeu-cau' : 'lich-nghiep-vu', r.id, r.student.fullName, KINDS[r.requestType] ?? r.requestType);
    }
    if (admin || isScheduler(u)) {
      const slots = await this.prisma.teacherSlot.findMany({ where: { slotType: 'unavailable', status: 'pending', dateTo: { gte: dateToDb(today) } }, orderBy: { id: 'desc' }, take: 100, include: { teacher: { select: { fullName: true } } } });
      const dmy = (s: Date) => dbToDate(s).split('-').reverse().join('/');
      for (const s of slots) {
        if (isScheduler(u)) push('xin-nghi', s.id, s.teacher.fullName, `Nghỉ chờ xử lý buổi trùng ${dmy(s.dateFrom)} ${s.timeFrom}–${s.timeTo}`);
        if (admin) push('giao-vien-nghiep-vu', s.id, s.teacher.fullName, `Xin nghỉ ${dmy(s.dateFrom)} ${s.timeFrom}–${s.timeTo}`);
      }
    }
    return out;
  }

  async extras(u: AuthUser) {
    const today = nowVN().date, admin = isAdmin(u);
    const pending = await this.pending(u);
    const [from, to] = weekOf(today);
    // load_idle_card (chỉ admin): giáo viên đang làm việc chưa có buổi dạy trong tuần
    let idle: any = null;
    if (admin) {
      const teachers = (await this.prisma.staff.findMany({ where: { role: 'giao_vien', workStatus: 'Đang làm việc' }, orderBy: { fullName: 'asc' }, select: { id: true, fullName: true } }));
      const busy = new Set((await this.prisma.session.findMany({ where: { teacherId: { in: teachers.map((t) => t.id) }, date: { gte: dateToDb(from), lte: dateToDb(to) } }, select: { teacherId: true } })).map((s) => s.teacherId));
      idle = { teachers: teachers.length, idle: teachers.filter((t) => !busy.has(t.id)), from, to };
    }
    // finance_summary (thu-chi hoặc bao-cao): từ đầu tháng đến hôm nay
    let finance: any = null;
    if (canAccess(u, 'thu-chi') || canAccess(u, 'bao-cao')) finance = await this.financeTotals(today.slice(0, 8) + '01', today);
    // home_tasks: việc cần làm (admin) + lịch cần theo dõi (quyền lich-nghiep-vu)
    const tasks: { n: number; label: string; page: string; kind: 'don' | 'item' | 'late' }[] = [];
    let late: { count: number; amount: number } | null = null;
    if (admin) {
      const [lich, pay] = await Promise.all([this.prisma.request.count({ where: { status: 'pending', requestType: { not: 'payment' } } }), this.prisma.request.count({ where: { status: 'pending', requestType: 'payment' } })]);
      if (canAccess(u, 'lich-nghiep-vu') && lich) tasks.push({ n: lich, label: 'Duyệt lịch / học bù / đổi lịch', page: 'lich-nghiep-vu', kind: 'don' });
      if (canAccess(u, 'hoc-phi') && pay) tasks.push({ n: pay, label: 'Đối soát xác nhận chuyển khoản', page: 'yeu-cau', kind: 'don' });
      const defs: [string, string, () => Promise<number>][] = [
        ['ho-so-so', 'Giấy tờ chờ kiểm tra', () => this.prisma.document.count({ where: { status: 'pending' } })],
        ['dieu-chinh-dao-tao', 'Phụ lục / điều chỉnh chờ duyệt', () => this.prisma.businessOperation.count({ where: { status: 'pending', kind: { not: 'schedule' } } })],
        ['giao-vien-nghiep-vu', 'Lịch rảnh / nghỉ chờ duyệt', () => this.prisma.teacherSlot.count({ where: { status: 'pending' } })],
        ['hoc-vien', 'Hồ sơ mới / chờ bổ sung', () => this.prisma.student.count({ where: { status: { in: ['Mới tiếp nhận', 'Chờ bổ sung'] } } })],
      ];
      for (const [page, label, count] of defs) { if (!canAccess(u, page)) continue; const n = await count(); if (n > 0) tasks.push({ n, label, page, kind: 'item' }); }
      if (canAccess(u, 'hoc-phi')) late = await this.lateFees(today);
    }
    let watch: any = null;
    if (canAccess(u, 'lich-nghiep-vu') && !isStudent(u)) watch = await this.watchSessions(u, today);
    const todo = isScheduler(u) ? await this.schedulerTodo(u) : null;
    return { pending, todo, idle, finance, tasks, late, watch };
  }

  private async financeTotals(from: string, to: string) {
    const f = dateToDb(from), t = dateToDb(to);
    const tuition = Number((await this.prisma.payment.aggregate({ where: { paidDate: { gte: f, lte: t } }, _sum: { amount: true } }))._sum.amount ?? 0);
    const vehicle = Number((await this.prisma.vehicleCost.aggregate({ where: { status: 'posted', costDate: { gte: f, lte: t } }, _sum: { amount: true } }))._sum.amount ?? 0);
    const entries = await this.prisma.financeEntry.findMany({ where: { status: 'posted', entryDate: { gte: f, lte: t } }, select: { direction: true, amount: true, cashAmount: true } });
    let income = 0, expense = 0;
    for (const e of entries) { const v = Number(e.cashAmount ?? e.amount); if (e.direction === 'income') income += v; else if (e.direction === 'expense') expense += v; }
    return { from, to, tuition, other_income: income, vehicle, other_expense: expense, income: tuition + income, expense: vehicle + expense, net: tuition + income - vehicle - expense };
  }

  private async lateFees(today: string) {
    const students = await this.prisma.student.findMany({ select: { id: true, feeSchedule: true, data: true } });
    const sums = new Map((await this.prisma.payment.groupBy({ by: ['studentId'], _sum: { amount: true }, _count: { _all: true } })).map((r) => [r.studentId, r]));
    let count = 0, amount = 0;
    for (const s of students) {
      const d: any = s.data && typeof s.data === 'object' ? s.data : {}, g = sums.get(s.id);
      const opening = d.openingPaid, total = Number(g?._sum.amount ?? 0);
      const paid = opening !== undefined && opening !== '' && opening !== null ? Number(opening) + total : g ? total : Number(d.paidLegacy ?? 0);
      const late = scheduleBalance(Array.isArray(s.feeSchedule) ? (s.feeSchedule as any) : [], paid, today).reduce((a, r) => a + (r.overdue ? r.remaining : 0), 0);
      if (late > 0) { count++; amount += late; }
    }
    return { count, amount };
  }

  /** Buổi sắp tới 7 ngày + buổi đã kết thúc chưa điểm danh trong 30 ngày (theo phạm vi lớp của người xem). */
  private async watchSessions(u: AuthUser, today: string) {
    const vis = await this.scope.visibleClassIds(u), now = nowVN();
    const rows = await this.prisma.session.findMany({ where: { date: { gte: dateToDb(addDays(today, -30)), lte: dateToDb(addDays(today, 7)) }, ...(vis === null ? {} : { classId: { in: vis.length ? vis : [0] } }) }, orderBy: [{ date: 'asc' }, { id: 'asc' }], include: { class: { select: { name: true } }, attendance: { select: { id: true }, take: 1 } } });
    const upcoming: { id: number; text: string }[] = [], missing: { id: number; text: string }[] = [];
    for (const r of rows) {
      const date = dbToDate(r.date), text = `${date} ${r.startTime}–${r.endTime} · ${r.class?.name ?? ''} · ${r.type}`;
      const [eh, em] = r.endTime.split(':').map(Number); const ended = date < now.date || (date === now.date && eh * 60 + em <= now.minutes);
      if (ended) { if (!r.attendance.length) missing.push({ id: r.id, text }); } else upcoming.push({ id: r.id, text });
    }
    return upcoming.length || missing.length ? { upcoming, missing } : null;
  }
}

@Controller('dashboard')
@StaffOnly()
export class DashboardExtrasController {
  constructor(private s: DashboardExtrasService) {}
  @Get('pending') pending(@CurrentUser() u: AuthUser) { return this.s.pending(u); }
  @Get('extras') extras(@CurrentUser() u: AuthUser) { return this.s.extras(u); }
}
