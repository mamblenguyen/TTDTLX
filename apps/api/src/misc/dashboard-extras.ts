import { Controller, ForbiddenException, Get, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CurrentUser, StaffOnly } from '../auth/decorators';
import { AuthUser, canAccess, isAdmin, isOffice, isScheduler, isStudent } from '../auth/access';
import { dateToDb, dbToDate, nowVN } from '../common/time';
import { scheduleBalance } from '../common/fee-schedule';
import { ScopeService } from '../common/scope.service';
import { changeParts, recentChange, vnStamp } from '../common/schedule-change';
import { Prisma } from '@prisma/client';
import { BookingService } from '../booking/booking.service';
import { studentCanBeReminded, teacherCanBeReminded } from '../common/notify-delivery';
import { TheoryService } from '../sessions/theory.service';
import { PracticeService } from '../sessions/practice.service';
import { PickupService } from '../sessions/pickup.service';

const KINDS: Record<string, string> = { leave: 'Xin nghỉ', makeup: 'Học bù', reserve: 'Bảo lưu', booking: 'Đăng ký lịch học', reschedule: 'Đổi lịch', payment: 'Xác nhận thanh toán' };
const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const weekOf = (d: string) => { const dow = (new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7; return [addDays(d, -dow), addDays(d, 6 - dow)] as const; };

/** Các thẻ phụ của trang Tổng quan + số đơn chờ trên menu (flow_pending_counts, load_idle_card, finance_summary, home_tasks). */
@Injectable()
export class DashboardExtrasService {
  constructor(private prisma: PrismaService, private scope: ScopeService, private booking: BookingService, private theory: TheoryService, private practice: PracticeService, private pickup: PickupService) {}

  private stepCache = new Map<number, { at: number; v: Record<string, number> }>();
  /**
   * Số việc đang chờ ở từng bước của người sắp lịch (hiện thành badge trên các tab Chờ xếp). Cùng cách đếm với danh sách của từng trang.
   * Nhớ 20 giây để không tính lại ở mọi lần mở trang.
   */
  async stepCounts(u: AuthUser): Promise<Record<string, number>> {
    const hit = this.stepCache.get(u.accountId); if (hit && Date.now() - hit.at < 20_000 && process.env.NODE_ENV !== 'test') return hit.v;
    const v: Record<string, number> = { 'duyet-ly-thuyet': 0, 'hoc-som': 0, 'xep-san-tho': 0, 'xep-thuc-hanh': 0, 'xep-ruoc': 0 };
    const [th, ts, q, pk] = await Promise.all([
      this.theory.pending().catch(() => ({ enabled: false, items: [] as any[] })),
      this.practice.theoryStudents(u).catch(() => ({ items: [] as any[] })),
      this.practice.queue(u, {}).catch(() => ({ items: [] as any[] })),
      this.pickup.list(u).catch(() => ({ items: [] as any[] })),
    ]);
    v['duyet-ly-thuyet'] = th.enabled ? (th.items as any[]).length : 0;
    v['hoc-som'] = ((ts as any).items as any[]).filter((x) => !x.early).length;
    const qi = (q as any).items as any[];
    v['xep-thuc-hanh'] = qi.filter((x) => (x.needs?.length ?? 0) > 0).length;
    v['xep-san-tho'] = qi.filter((x) => x.sanTho && !x.sanTho.complete && x.sanTho.want !== 'no' && Math.ceil(x.sanTho.min - x.sanTho.done - 1e-9) - (x.sanTho.upcoming ?? 0) > 0).length;
    v['xep-ruoc'] = ((pk as any).items as any[]).filter((x) => !x.planned).length;
    this.stepCache.set(u.accountId, { at: Date.now(), v });
    return v;
  }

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
    const out = { 'lich-nghiep-vu': 0, 'dang-ky-lich': 0, 'xin-nghi': 0, 'yeu-cau': 0, 'giao-vien-nghiep-vu': 0, 'bao-zalo': 0, 'duyet-ly-thuyet': 0, 'hoc-som': 0, 'xep-san-tho': 0, 'xep-thuc-hanh': 0, 'xep-ruoc': 0, total: 0, items: [] as { id: number; student: string; text: string; page: string }[] };
    if (isStudent(u) || !u.entityId) return out;
    const admin = isAdmin(u), today = nowVN().date;
    if (isOffice(u)) {
      out['bao-zalo'] = await this.prisma.zaloTask.count({ where: { status: 'pending' } });   // việc "Cần báo Zalo" đang chờ
      Object.assign(out, await this.stepCounts(u).catch(() => ({})));                          // số việc từng bước Chờ xếp (không cộng vào total)
    }
    const push = (page: string, id: number, student: string, text: string) => { (out as any)[page]++; out.total++; if (out.items.length < 6) out.items.push({ id, student, text, page }); };
    if (admin) {
      const rows = await this.prisma.request.findMany({ where: { status: 'pending' }, orderBy: { id: 'desc' }, take: 300, include: { student: { select: { fullName: true } } } });
      // Mỗi loại đơn đếm đúng vào trang xử lý nó: thanh toán → Đơn trực tuyến; nghỉ/học bù/bảo lưu → Duyệt lịch; đặt/đổi giờ thực hành → Đăng ký lịch học (đếm ở dưới theo bước duyệt)
      for (const r of rows) {
        if (r.requestType === 'payment') push('yeu-cau', r.id, r.student.fullName, KINDS[r.requestType]);
        else if (['leave', 'makeup', 'reserve'].includes(r.requestType)) push('lich-nghiep-vu', r.id, r.student.fullName, KINDS[r.requestType] ?? r.requestType);
      }
    }
    {
      // Đề nghị đặt/đổi giờ đang chờ CHÍNH BẠN duyệt (theo bước: người sắp lịch → giáo viên → quản lý)
      for (const w of (await this.booking.waiting(u)) as any[]) push('dang-ky-lich', w.id, w.studentName ?? '', w.kind === 'move' ? 'Đề nghị đổi giờ thực hành' : KINDS.booking);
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

  /** Tổng quan riêng của Giáo viên / Sắp lịch: chỉ thông tin công việc của vai trò (không tài chính, không biểu đồ học viên). */
  async mine(u: AuthUser) {
    const role = isScheduler(u) ? 'scheduler' : 'teacher';
    const { date: today, minutes: nowMin } = nowVN();
    const [wFrom, wTo] = weekOf(today), mFrom = today.slice(0, 8) + '01', next7 = addDays(today, 7);
    const dur = (s: { startTime: string | null; endTime: string | null }) => { const m = (t: string | null) => { const x = /^(\d{2}):(\d{2})$/.exec(t ?? ''); return x ? +x[1] * 60 + +x[2] : null; }, a = m(s.startTime), b = m(s.endTime); return a !== null && b !== null && b > a ? (b - a) / 60 : 0; };
    const INC = { class: { select: { name: true } }, teacher: { select: { fullName: true } }, vehicle: { select: { plateNumber: true } }, student: { select: { fullName: true } }, participants: { select: { kind: true } }, attendance: { select: { id: true } } } as const;
    const mineOnly = role === 'teacher' ? { teacherId: u.entityId } : {};
    const shape = (r: any) => ({ id: r.id, date: dbToDate(r.date), start: r.startTime ?? '', end: r.endTime ?? '', type: r.type, content: r.content ?? '', className: r.class?.name ?? (r.student?.fullName ? 'Thực hành: ' + r.student.fullName : ''), teacher: r.teacher?.fullName ?? '', vehicle: r.vehicle?.plateNumber ?? '', place: [r.room, r.location].filter(Boolean).join(' · '), students: (r.participants ?? []).filter((x: any) => x.kind === 'participant').length, attended: (r.attendance?.length ?? 0) > 0, ended: dbToDate(r.date) < today || (dbToDate(r.date) === today && !!r.endTime && /^(\d{2}):(\d{2})$/.test(r.endTime) && +r.endTime.slice(0, 2) * 60 + +r.endTime.slice(3) <= nowMin) });
    const sessionsOf = (from: string, to: string) => this.prisma.session.findMany({ where: { ...mineOnly, date: { gte: dateToDb(from), lte: dateToDb(to) } }, orderBy: [{ date: 'asc' }, { startTime: 'asc' }], include: INC });
    const [todayRows, weekRows, monthRows, upcoming, past] = await Promise.all([
      sessionsOf(today, today), sessionsOf(wFrom, wTo), sessionsOf(mFrom, today.slice(0, 8) + '31'), sessionsOf(today, next7),
      this.prisma.session.findMany({ where: { ...mineOnly, date: { gte: dateToDb(addDays(today, -30)), lte: dateToDb(today) } }, orderBy: [{ date: 'desc' }, { startTime: 'desc' }], take: 200, include: INC }),
    ]);
    const todayList = todayRows.map(shape);
    const nextSession = upcoming.map(shape).find((x) => !x.ended) ?? null;
    const missing = past.map(shape).filter((x) => x.ended && !x.attended && x.type !== 'Thi').slice(0, 8);
    // Lịch vừa thay đổi trong 14 ngày (đổi ngày/giờ/giáo viên/xe): để người xếp lịch và giáo viên nắm tình hình chính xác
    const changedRows = await this.prisma.session.findMany({ where: { ...mineOnly, date: { gte: dateToDb(addDays(today, -14)) }, history: { not: Prisma.DbNull } }, orderBy: [{ date: 'asc' }, { startTime: 'asc' }], take: 300, include: INC });
    const tn = new Map((await this.prisma.staff.findMany({ select: { id: true, fullName: true } })).map((x) => [x.id, x.fullName])), vn = new Map((await this.prisma.vehicle.findMany({ select: { id: true, plateNumber: true } })).map((x) => [x.id, x.plateNumber]));
    const changes = changedRows.flatMap((r) => { const ch = recentChange(r.history); return ch ? [{ ...shape(r), changedAt: vnStamp(ch.at), changedIso: ch.at, by: ch.by ?? '', parts: changeParts(ch, tn, vn) }] : []; }).sort((a, b) => b.changedIso.localeCompare(a.changedIso)).slice(0, 12);
    const out: any = {
      role, today, week: { from: wFrom, to: wTo }, changes,
      stats: { changed: changes.filter((x) => x.date >= today).length, today: todayList.length, week: weekRows.length, weekHours: Math.round(weekRows.reduce((a, r) => a + dur(r), 0) * 10) / 10, monthHours: Math.round(monthRows.reduce((a, r) => a + dur(r), 0) * 10) / 10, missing: missing.length },
      todayList, next: nextSession, missing,
      agenda: upcoming.map(shape).filter((x) => x.date > today).slice(0, 12),
      notifications: await this.prisma.notification.findMany({ where: { recipientRole: role === 'teacher' ? 'giao_vien' : 'sap_lich', recipientId: u.entityId, isRead: false }, orderBy: { id: 'desc' }, take: 5, select: { id: true, title: true, message: true, createdAt: true } }).then((l) => l.map((n) => ({ id: n.id, title: n.title, message: n.message ?? '', at: n.createdAt.toISOString() }))),
    };
    if (role === 'teacher') {
      const vis = (await this.scope.visibleClassIds(u)) ?? [];
      const classes = await this.prisma.class.findMany({ where: { id: { in: vis.length ? vis : [0] }, status: 'Đang mở' }, orderBy: { name: 'asc' }, include: { _count: { select: { students: true } } } });
      const nextByClass = new Map<number, string>();
      for (const r of upcoming) if (r.classId && !nextByClass.has(r.classId)) nextByClass.set(r.classId, dbToDate(r.date) + ' ' + (r.startTime ?? ''));
      out.classes = classes.map((c) => ({ id: c.id, name: c.name, license: c.licenseClass ?? '', students: c._count.students, capacity: c.capacity, next: nextByClass.get(c.id) ?? '' }));
      out.slots = await this.prisma.teacherSlot.findMany({ where: { teacherId: u.entityId, status: 'pending', dateTo: { gte: dateToDb(today) } }, orderBy: { id: 'desc' }, take: 5 }).then((l) => l.map((x) => ({ id: x.id, from: dbToDate(x.dateFrom), to: dbToDate(x.dateTo), time: `${x.timeFrom}–${x.timeTo}`, type: x.slotType })));
      out.waiting = ((await this.booking.waiting(u)) as any[]).slice(0, 5).map((w) => ({ id: w.id, student: w.studentName, text: w.kind === 'move' ? 'Đề nghị đổi giờ thực hành' : KINDS.booking }));
    } else {
      const pend = await this.pending(u);
      out.pending = { total: pend.total, 'dang-ky-lich': pend['dang-ky-lich'], 'xin-nghi': pend['xin-nghi'], items: pend.items };
      out.todo = await this.schedulerTodo(u);
      const teachers = await this.prisma.staff.findMany({ where: { role: 'giao_vien', workStatus: 'Đang làm việc' }, orderBy: { fullName: 'asc' }, select: { id: true, fullName: true } });
      const busyToday = new Set(todayRows.map((r) => r.teacherId).filter(Boolean)), busyWeek = new Set(weekRows.map((r) => r.teacherId).filter(Boolean));
      out.resources = { teachers: teachers.length, teachersToday: busyToday.size, vehiclesToday: new Set(todayRows.map((r) => r.vehicleId).filter(Boolean)).size, idleWeek: teachers.filter((t) => !busyWeek.has(t.id)).slice(0, 8) };
      out.gaps = todayList.filter((x) => x.type === 'Thực hành' && (!x.teacher || !x.vehicle)).slice(0, 8);
      out.alerts = await this.earlyAlerts(today);
    }
    return out;
  }

  /** Cảnh báo sớm cho người sắp lịch: giấy tờ xe / giáo viên / học viên hết hạn trong 30 ngày, và buổi đã qua chưa điểm danh. */
  private async earlyAlerts(today: string) {
    const limit = addDays(today, 30), lim = dateToDb(limit), item = (kind: string, name: string, what: string, date: string) => ({ kind, name, what, date, over: date < today });
    const vehicles: any[] = [], teachers: any[] = [], students: any[] = [];
    for (const v of await this.prisma.vehicle.findMany({ where: { OR: [{ inspectionExpiry: { lte: lim } }, { insuranceExpiry: { lte: lim } }, { permitExpiry: { lte: lim } }] }, take: 100 }))
      for (const [what, d] of [['Kiểm định', v.inspectionExpiry], ['Bảo hiểm', v.insuranceExpiry], ['Giấy phép tập lái', v.permitExpiry]] as const) if (d && dbToDate(d) <= limit) vehicles.push(item('xe', v.plateNumber, what, dbToDate(d)));
    for (const t of await this.prisma.staff.findMany({ where: { role: 'giao_vien', permitExpiry: { lte: lim } }, take: 100 })) if (teacherCanBeReminded(t.workStatus) && t.permitExpiry) teachers.push(item('gv', t.fullName, 'Giấy phép dạy thực hành', dbToDate(t.permitExpiry)));
    for (const s of await this.prisma.student.findMany({ select: { fullName: true, status: true, data: true }, take: 3000 })) { const g = String(((s.data as any) ?? {}).gks_han ?? ''); if (/^\d{4}-\d{2}-\d{2}$/.test(g) && g <= limit && studentCanBeReminded(s.status)) students.push(item('hv', s.fullName, 'Giấy khám sức khỏe', g)); }
    const unattended = await this.prisma.session.findMany({ where: { date: { gte: dateToDb(addDays(today, -14)), lte: dateToDb(today) }, attendance: { none: {} } }, include: { class: { select: { name: true } }, teacher: { select: { fullName: true } } }, orderBy: [{ date: 'desc' }, { startTime: 'desc' }], take: 60 });
    const nowMin = nowVN().minutes, ended = unattended.filter((r) => { const d = dbToDate(r.date); return d < today || (d === today && /^(\d{2}):(\d{2})$/.test(r.endTime ?? '') && +r.endTime.slice(0, 2) * 60 + +r.endTime.slice(3) <= nowMin); });
    const by = (a: any, b: any) => a.date.localeCompare(b.date);
    return { vehicles: vehicles.sort(by).slice(0, 8), teachers: teachers.sort(by).slice(0, 8), students: students.sort(by).slice(0, 8), counts: { vehicles: vehicles.length, teachers: teachers.length, students: students.length, unattended: ended.length },
      unattended: ended.slice(0, 8).map((r) => ({ id: r.id, date: dbToDate(r.date), start: r.startTime, end: r.endTime, className: r.class?.name ?? '', teacher: r.teacher?.fullName ?? '' })) };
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
      const [lich, pay] = await Promise.all([this.prisma.request.count({ where: { status: 'pending', requestType: { in: ['leave', 'makeup', 'reserve'] } } }), this.prisma.request.count({ where: { status: 'pending', requestType: 'payment' } })]);
      if (canAccess(u, 'lich-nghiep-vu') && lich) tasks.push({ n: lich, label: 'Duyệt xin nghỉ / học bù / bảo lưu', page: 'lich-nghiep-vu', kind: 'don' });
      if (pending['dang-ky-lich'] > 0) tasks.push({ n: pending['dang-ky-lich'], label: 'Duyệt đăng ký / đổi giờ thực hành', page: 'dang-ky-lich', kind: 'don' });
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
    const rows = await this.prisma.session.findMany({ where: { date: { gte: dateToDb(addDays(today, -30)), lte: dateToDb(addDays(today, 7)) }, ...(vis === null ? {} : { classId: { in: vis.length ? vis : [0] }, teacherId: u.entityId }) }, orderBy: [{ date: 'asc' }, { id: 'asc' }], include: { class: { select: { name: true } }, attendance: { select: { id: true }, take: 1 } } });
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
  @Get('mine') mine(@CurrentUser() u: AuthUser) { if (isAdmin(u) || isStudent(u)) throw new ForbiddenException('Chỉ dành cho giáo viên và Sắp lịch.'); return this.s.mine(u); }
  @Get('extras') extras(@CurrentUser() u: AuthUser) { return this.s.extras(u); }
}
