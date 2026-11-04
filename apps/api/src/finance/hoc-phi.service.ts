import { BadRequestException, Body, Controller, Get, Injectable, NotFoundException, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../common/audit.service';
import { ScopeService } from '../common/scope.service';
import { NotifyService } from '../common/notify.service';
import { Access, CurrentUser, StaffOnly } from '../auth/decorators';
import { AuthUser, canAccess } from '../auth/access';
import { dateToDb, dbToDate, isDate, nowVN } from '../common/time';
import { withNamedLock } from '../common/lock';
import { sanitizeText } from '../common/fee-schedule';
import { paidAmount } from '../common/student-rules';
import { toCents } from '../common/person';
import { EXTRA_FEE_TYPES } from '../common/extra-fees';
import { PAY_METHODS, fmt, paymentAllocation, paymentOptions, paymentQuote, receiptCode } from '../common/payment';
import { scheduleBalance } from '../common/fee-schedule';

const fail = (m: string): never => { throw new BadRequestException(m); };
const dataOf = (s: any): Record<string, any> => (s?.data && typeof s.data === 'object' && !Array.isArray(s.data) ? { ...s.data } : {});
const LIMIT = 50;

/** Học phí / Công nợ (port của views/hoc-phi.php + payment-options.php). */
@Injectable()
export class HocPhiService {
  constructor(private prisma: PrismaService, private audit: AuditService, private scope: ScopeService, private notify: NotifyService) {}

  private async token(u: AuthUser) { const token = randomBytes(16).toString('hex'); await this.prisma.businessToken.create({ data: { token, actionName: 'hoc-phi', accountId: u.accountId } }); return token; }
  private async visibleWhere(u: AuthUser) { const vis = await this.scope.visibleClassIds(u); return vis === null ? {} : { classId: { in: vis.length ? vis : [0] } }; }
  private async paidOf(db: any, s: any) {
    const a = await db.payment.aggregate({ where: { studentId: s.id }, _sum: { amount: true }, _count: { _all: true } });
    const d = dataOf(s);
    return paidAmount(d.openingPaid, Number(a._sum.amount ?? 0), a._count._all, d.paidLegacy);
  }
  private async optionsFor(db: any, s: any, today: string) {
    const d = dataOf(s);
    const extras = [];
    for (const f of Array.isArray(d.extra_fees) ? d.extra_fees : []) {
      if (!f?.id) continue;
      const o = await db.obligation.findUnique({ where: { id: Number(f.id) } });
      if (!o) continue;
      extras.push({ id: o.id, label: EXTRA_FEE_TYPES[f.type] ?? 'Khoản phí khác', amount: Number(o.amount), settled: Number(o.settledAmount), status: o.status, direction: o.direction, due: dbToDate(o.dueDate) });
    }
    return paymentOptions(Number(s.tuitionTotal), await this.paidOf(db, s), Array.isArray(s.feeSchedule) ? (s.feeSchedule as any) : [], extras, today);
  }

  async list(u: AuthUser, q: { s?: string; paged?: string }) {
    const today = nowVN().date, where = await this.visibleWhere(u);
    const students = await this.prisma.student.findMany({ where, orderBy: { id: 'desc' } });
    const debts = [];
    for (const s of students) {
      const total = Number(s.tuitionTotal), paid = await this.paidOf(this.prisma, s);
      if (total <= paid) continue;
      let overdue = 0;
      for (const f of scheduleBalance(Array.isArray(s.feeSchedule) ? (s.feeSchedule as any) : [], paid, today)) if (f.overdue) overdue += f.remaining;
      debts.push({ id: s.id, name: s.fullName, total, paid, debt: total - paid, overdue });
    }
    const search = sanitizeText(q.s ?? ''), page = Math.max(1, parseInt(String(q.paged ?? '1'), 10) || 1);
    const rw: any = { ...(search ? { receiptCode: { contains: search } } : {}), ...(Object.keys(where).length ? { student: where } : {}) };
    const [total, rows] = await Promise.all([this.prisma.payment.count({ where: rw }), this.prisma.payment.findMany({ where: rw, orderBy: [{ paidDate: 'desc' }, { id: 'desc' }], skip: (page - 1) * LIMIT, take: LIMIT, include: { student: { select: { fullName: true } }, collector: { select: { fullName: true } } } })]);
    return { debts, total, page, limit: LIMIT, search, receipts: rows.map((p) => ({ id: p.id, code: p.receiptCode, date: dbToDate(p.paidDate), student: p.student.fullName, amount: Number(p.amount), method: p.method ?? '', collector: p.collector?.fullName ?? '' })) };
  }

  async form(u: AuthUser, studentId: number) {
    const today = nowVN().date, where = await this.visibleWhere(u);
    const students = await this.prisma.student.findMany({ where, orderBy: { fullName: 'asc' } });
    const options: Record<string, [string, any][]> = {};
    for (const s of students) options[s.id] = await this.optionsFor(this.prisma, s, today);
    return { token: await this.token(u), today, selected: students.some((s) => s.id === studentId) ? studentId : 0, students: students.map((s) => ({ id: s.id, name: s.fullName })), options };
  }

  async receipt(u: AuthUser, id: number) {
    const p = await this.prisma.payment.findUnique({ where: { id }, include: { student: { select: { fullName: true, classId: true } }, collector: { select: { fullName: true } } } });
    if (!p || !(await this.scope.canSeeClass(u, p.student.classId))) throw new NotFoundException('Không tìm thấy phiếu thu.');
    const d = dataOf(p);
    return { code: p.receiptCode, student: p.student.fullName, date: dbToDate(p.paidDate), amount: Number(p.amount), note: d.note ?? '', method: p.method ?? '', collector: p.collector?.fullName ?? '', allocation: Array.isArray(d.payment_allocation) ? d.payment_allocation : [] };
  }

  /** Lựa chọn thanh toán của một học viên (dùng cho cổng học viên). */
  async optionsForStudent(st: any, today: string, db: any = this.prisma) { return this.optionsFor(db, st, today); }

  /** Duyệt đơn xác nhận thanh toán của học viên: tạo phiếu thu (hoặc thu khoản phí khác) rồi chốt đơn. */
  async approveRequest(tx: any, u: AuthUser, r: any, st: any, note: string) {
    const today = nowVN().date, amount = Number(r.paymentAmount), choice = (r.proposedData as any)?.payment_choice ?? null;
    let quote: any = null;
    if (choice) {
      const q = paymentQuote(await this.optionsFor(tx, st, today), { payment_target: choice.target ?? '', payment_mode: 'custom', payment_revision: choice.revision ?? '', amount: String(amount) });
      if ('error' in q) fail(q.error); quote = q;
    }
    if (quote && quote.kind === 'extra') {
      if (!canAccess(u, 'tai-san-cong-no') || !canAccess(u, 'thu-chi')) fail('Bạn không có quyền thực hiện nghiệp vụ này.');
      const o = await tx.obligation.findUnique({ where: { id: quote.obligationId } });
      if (!o || o.status !== 'open') fail('Khoản công nợ đã đóng hoặc không tồn tại.');
      const total = toCents(String(o.amount), true) as any, paid = toCents(String(o.settledAmount)) as any, amt = quote.amount * 100;
      if (amt > total.value - paid.value) fail('Số thanh toán vượt công nợ.');
      const entry = await tx.financeEntry.create({ data: { direction: o.direction, category: 'Thu phải thu', entryDate: dateToDb(today), amount: quote.amount, note: o.description, classId: o.classId, counterparty: o.counterparty, method: 'Chuyển khoản', voucherNo: 'XN-PK-' + r.id, status: 'posted', operationToken: randomBytes(16).toString('hex'), obligationId: o.id, createdBy: u.entityId, reviewedBy: u.entityId, reviewedAt: new Date() } });
      await tx.obligation.update({ where: { id: o.id }, data: { settledAmount: (paid.value + amt) / 100, status: paid.value + amt === total.value ? 'settled' : 'open' } });
      await tx.request.update({ where: { id: r.id }, data: { status: 'approved', adminNote: note + ' · Chứng từ thu/chi #' + entry.id, handledBy: u.entityId } });
      return;
    }
    const debt = Math.max(0, Number(st.tuitionTotal) - (await this.paidOf(tx, st)));
    if (!(Number.isFinite(amount) && amount > 0 && amount <= debt)) fail('Số tiền không hợp lệ hoặc vượt công nợ hiện tại. Cần đối soát lại.');
    if ((await tx.payment.findMany({ where: { student: { id: st.id } }, select: { data: true } })).some((x: any) => x.data?.payment_request_id === r.id)) fail('Đơn đã có phiếu thu. Cần đối soát trạng thái trước khi tiếp tục.');
    const d = dataOf(st);
    if (d.openingPaid === undefined || d.openingPaid === '' || d.openingPaid === null) { const n = await tx.payment.count({ where: { studentId: st.id } }); await tx.student.update({ where: { id: st.id }, data: { data: { ...d, openingPaid: n ? 0 : Math.max(0, Number(d.paidLegacy) || 0) } } }); }
    const paid = await this.paidOf(tx, st), alloc = paymentAllocation(Array.isArray(st.feeSchedule) ? (st.feeSchedule as any) : [], paid, amount, today);
    const hms = new Date(Date.now() + 7 * 3600e3).toISOString().slice(11, 19);
    const p = await tx.payment.create({ data: { receiptCode: receiptCode('PT', { date: today, time: hms }, randomBytes(4).toString('hex').slice(0, 6)), studentId: st.id, amount, paidDate: dateToDb(today), method: 'Chuyển khoản', collectorId: u.entityId, data: { note: 'Duyệt xác nhận #' + r.id, payment_request_id: r.id, proof_file: r.attachmentId ?? 0, payment_choice: quote ?? {}, payment_allocation: alloc } } });
    await tx.request.update({ where: { id: r.id }, data: { status: 'approved', adminNote: note, handledBy: u.entityId } });
    await this.audit.log(u, 'create', 'hoc-phi', p.id, p.receiptCode);
  }

  async collect(u: AuthUser, b: Record<string, any>) {
    const tok = String(b.operation_token ?? '');
    const sid = Number(b.hoc_vien_id) || 0;
    const date = String(b.ngay_thu ?? ''), method = String(b.hinh_thuc ?? '');
    const today = nowVN().date;
    if (!/^[a-f0-9]{32}$/.test(tok)) fail('Biểu mẫu đã xử lý hoặc hết hạn.');
    const raw = String(b.so_tien ?? '').trim();
    const amountIn = raw === '' ? NaN : Number(raw);
    if (!Number.isFinite(amountIn) || amountIn <= 0 || !isDate(date) || date > today) fail('Số tiền hoặc ngày thu không hợp lệ.');
    if (!PAY_METHODS.includes(method)) fail('Hình thức thu không hợp lệ.');
    if (b.action === 'sua') fail('Không được sửa trực tiếp chứng từ đã ghi nhận. Vui lòng đối soát với quản trị viên.');
    return withNamedLock(this.prisma, 'student-save', async (tx) => {
      const lock = `dtlx-payment-student-${sid}`;
      if (Number((await tx.$queryRaw`SELECT GET_LOCK(${lock}, 5) AS l`)[0]?.l) !== 1) fail('Hệ thống đang xử lý thao tác khác. Vui lòng thử lại.');
      try {
        if ((await tx.businessToken.deleteMany({ where: { token: tok } })).count === 0) fail('Biểu mẫu đã xử lý hoặc hết hạn.');
        const s = sid ? await tx.student.findUnique({ where: { id: sid } }) : null;
        if (!s || !(await this.scope.canSeeClass(u, s.classId))) fail('Học viên không hợp lệ hoặc ngoài phạm vi phụ trách.');
        const st = s as any;
        const quote = paymentQuote(await this.optionsFor(tx, st, today), b);
        if ('error' in quote) fail(quote.error);
        const q = quote as Exclude<typeof quote, { error: string }>;
        const rand = randomBytes(4).toString('hex').slice(0, 6);
        const hms = new Date(Date.now() + 7 * 3600e3).toISOString().slice(11, 19);
        if (q.kind === 'extra') {
          if (!canAccess(u, 'tai-san-cong-no') || !canAccess(u, 'thu-chi')) fail('Bạn không có quyền thực hiện nghiệp vụ này.');
          const o = await tx.obligation.findUnique({ where: { id: q.obligationId } });
          if (!o || o.status !== 'open') fail('Khoản công nợ đã đóng hoặc không tồn tại.');
          const total = toCents(String(o.amount), true) as any, paid = toCents(String(o.settledAmount)) as any, amt = q.amount * 100;
          if (amt > total.value - paid.value) fail('Số thanh toán vượt công nợ.');
          if (date < dbToDate(o.incurredDate) || date > today) fail('Ngày thanh toán không hợp lệ.');
          const entry = await tx.financeEntry.create({ data: { direction: o.direction, category: 'Thu phải thu', entryDate: dateToDb(date), amount: q.amount, note: o.description, classId: o.classId, counterparty: o.counterparty, method, voucherNo: `PK-${today.replace(/-/g, '')}-${hms.replace(/:/g, '')}-${rand}`, status: 'posted', operationToken: tok, obligationId: o.id, createdBy: u.entityId, reviewedBy: u.entityId, reviewedAt: new Date() } });
          const settled = (paid.value + amt) / 100;
          await tx.obligation.update({ where: { id: o.id }, data: { settledAmount: settled, status: paid.value + amt === total.value ? 'settled' : 'open' } });
          await this.audit.log(u, 'update', 'tai-san-cong-no', o.id, 'Thanh toán công nợ', { amount: q.amount, entry_id: entry.id });
          await this.notify.send('hoc_vien', s.id, 'payment', 'Đã ghi nhận khoản phí khác', `${q.label}: ${fmt(q.amount)} VNĐ.`, `extra-payment-${entry.id}`);
          return { message: 'Đã thu khoản phí khác; chứng từ nằm tại Thu / chi.' };
        }
        const paid = await this.paidOf(tx, st);
        const debt = Math.max(0, Number(s.tuitionTotal) - paid);
        if (q.amount > debt) fail('Số tiền vượt công nợ còn lại.');
        const d = dataOf(s);
        if (d.openingPaid === undefined || d.openingPaid === '' || d.openingPaid === null) {
          const n = await tx.payment.count({ where: { studentId: s.id } });
          await tx.student.update({ where: { id: s.id }, data: { data: { ...d, openingPaid: n ? 0 : Math.max(0, Number(d.paidLegacy) || 0) } } });
        }
        const alloc = paymentAllocation(Array.isArray(s.feeSchedule) ? (s.feeSchedule as any) : [], paid, q.amount, today);
        const p = await tx.payment.create({ data: { receiptCode: receiptCode('PT', { date: today, time: hms }, rand), studentId: s.id, amount: q.amount, paidDate: dateToDb(date), method, collectorId: u.entityId, data: { note: sanitizeText(b.ghi_chu), payment_choice: q, payment_allocation: alloc } } });
        await this.audit.log(u, 'create', 'hoc-phi', p.id, p.receiptCode);
        return { message: 'Đã lập phiếu thu.', id: p.id };
      } finally { await tx.$queryRaw`SELECT RELEASE_LOCK(${lock}) AS l`; }
    });
  }
}

@Controller('hoc-phi')
@StaffOnly()
@Access('hoc-phi')
export class HocPhiController {
  constructor(private s: HocPhiService) {}
  @Get() list(@CurrentUser() u: AuthUser, @Query() q: any) { return this.s.list(u, q); }
  @Get('form') form(@CurrentUser() u: AuthUser, @Query('hoc_vien_id') id?: string) { return this.s.form(u, Number(id) || 0); }
  @Get('receipt/:id') receipt(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.receipt(u, id); }
  @Post('collect') collect(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.collect(u, b); }
}
