/** Tài sản / công nợ, báo cáo quản trị, đơn thuê xe, đối soát tiền dạy, hồ sơ giáo viên (port của business-finance.php, business-reporting.php, business-resources.php). */
import { BranchService } from '../common/branch.service';
import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, Post, Query, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { xeLabel } from '../common/xe-label';
import { AnyFilesInterceptor } from '@nestjs/platform-express';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../common/audit.service';
import { PrivateFilesService } from '../common/private-files.service';
import { CurrentUser, StaffOnly } from '../auth/decorators';
import { AuthUser, canAccess, isAdmin } from '../auth/access';
import { dateToDb, dbToDate, isDate, nowVN } from '../common/time';
import { sanitizeText, sanitizeTextarea } from '../common/fee-schedule';
import { withNamedLock } from '../common/lock';
import { centsToDecimal, toCents } from '../common/person';
import { depreciation, rentalBalance } from '../common/accounting';
import { hoursBetween } from '../common/attendance';
import { SettingsService } from '../common/settings.service';
import { LedgerService, METHODS } from './ledger.service';

const fail = (m: string): never => { throw new BadRequestException(m); };
const text = (b: any, k: string, required: boolean, max: number) => { const v = b?.[k] ?? ''; if (typeof v === 'object') fail(`Dữ liệu ${k} không hợp lệ.`); const s = sanitizeText(v); if ((required && !s) || s.length > max) fail(`Vui lòng kiểm tra ${k}.`); return s; };
const idIn = (b: any, k: string, required = true): number => { const v = b?.[k]; if (!required && (v === undefined || v === '' || v === 0 || v === '0')) return 0; if (typeof v === 'object' || !/^[1-9][0-9]{0,17}$/.test(String(v ?? ''))) fail('Mã đối tượng không hợp lệ: ' + k); return Number(v); };
const cents = (v: unknown, positive = false) => { const c = toCents(String(v ?? ''), positive) as any; if (!c.ok) fail(c.error); return c.value as number; };
const dateIn = (b: any, k: string, required = true) => { const v = String(b?.[k] ?? ''); if (!v && !required) return ''; if (!isDate(v)) fail(`Ngày không hợp lệ: ${k}.`); return v; };
const hm = (d: Date) => new Date(d.getTime() + 7 * 3600e3).toISOString().slice(0, 19).replace('T', ' ');

@Injectable()
export class AccountingService {
  constructor(private prisma: PrismaService, private audit: AuditService, private files: PrivateFilesService, private ledger: LedgerService, private settings: SettingsService, private branches: BranchService) {}
  private async token(u: AuthUser) { const token = randomBytes(16).toString('hex'); await this.prisma.businessToken.create({ data: { token, actionName: 'accounting', accountId: u.accountId } }); return token; }
  private async consume(tx: any, b: any) { const t = String(b?.operation_token ?? ''); if (!/^[a-f0-9]{32}$/.test(t) || (await tx.businessToken.deleteMany({ where: { token: t } })).count === 0) fail('Biểu mẫu đã xử lý hoặc hết hạn.'); return t; }
  private module(u: AuthUser, slug: string, admin = false) { if (!canAccess(u, slug) || (admin && !isAdmin(u))) throw new ForbiddenException('Bạn không có quyền thực hiện nghiệp vụ này.'); }

  /* ---------------- tài sản / công nợ ---------------- */
  async assets(u: AuthUser) {
    this.module(u, 'tai-san-cong-no');
    const [obs, assets, classes, vehicles] = await Promise.all([this.prisma.obligation.findMany({ orderBy: [{ dueDate: 'asc' }, { id: 'desc' }], take: 200 }), this.prisma.asset.findMany({ orderBy: { id: 'desc' } }), this.prisma.class.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true } }), this.prisma.vehicle.findMany({ orderBy: { plateNumber: 'asc' }, select: { id: true, plateNumber: true, name: true } })]);
    const vn = new Map(vehicles.map((v) => [v.id, xeLabel(v)]));
    return { token: await this.token(u), today: nowVN().date, classes: classes.map((c) => ({ id: c.id, name: c.name })), vehicles: vehicles.map((v) => ({ id: v.id, name: xeLabel(v) })),
      obligations: obs.map((r) => [r.id, r.direction === 'expense' ? 'Phải trả' : 'Phải thu', r.counterparty, r.description, dbToDate(r.dueDate), Math.round(Number(r.amount) - Number(r.settledAmount)).toLocaleString('en-US'), r.status]),
      assets: assets.map((r) => [r.id, vn.get(r.vehicleId) ?? '', Math.round(Number(r.cost)).toLocaleString('en-US'), r.usefulMonths, dbToDate(r.startDate), dbToDate(r.endDate) || '—']) };
  }
  async obligation(u: AuthUser, b: any) {
    this.module(u, 'tai-san-cong-no', true);
    await withNamedLock(this.prisma, 'business-ledger', async (tx) => {
      await this.consume(tx, b);
      const dir = text(b, 'direction', true, 10); if (!['income', 'expense'].includes(dir)) fail('Loại phải thu/phải trả không hợp lệ.');
      const due = dateIn(b, 'due_date'), inc = dateIn(b, 'incurred_date');
      if (!(inc <= nowVN().date && due >= inc)) fail('Ngày phát sinh/hạn thanh toán không hợp lệ.');
      const cls = idIn(b, 'class_id', false); if (cls && !(await tx.class.findUnique({ where: { id: cls } }))) fail('Mã đối tượng không hợp lệ: class_id');
      const o = await tx.obligation.create({ data: { direction: dir, counterparty: text(b, 'counterparty', true, 255), description: text(b, 'description', true, 3000), amount: centsToDecimal(cents(b.amount, true)), dueDate: dateToDb(due), incurredDate: dateToDb(inc), classId: cls, createdBy: u.entityId } });
      await this.audit.log(u, 'create', 'tai-san-cong-no', o.id, 'Công nợ');
    });
    return { message: 'Đã lưu nghiệp vụ.' };
  }
  async settle(u: AuthUser, b: any) {
    this.module(u, 'tai-san-cong-no', true); this.module(u, 'thu-chi');
    await withNamedLock(this.prisma, 'business-ledger', async (tx) => {
      const tok = await this.consume(tx, b), id = idIn(b, 'obligation_id', false), o = id ? await tx.obligation.findUnique({ where: { id } }) : null;
      if (!o || o.status !== 'open') fail('Khoản công nợ đã đóng hoặc không tồn tại.');
      const amt = cents(b.amount, true), total = cents(String(o!.amount)), paid = cents(String(o!.settledAmount));
      if (amt > total - paid) fail('Số thanh toán vượt công nợ.');
      const date = dateIn(b, 'entry_date'); if (!(date >= dbToDate(o!.incurredDate) && date <= nowVN().date)) fail('Ngày thanh toán không hợp lệ.');
      const method = text(b, 'method', true, 30); if (!METHODS.includes(method)) fail('Hình thức không hợp lệ.');
      const e = await tx.financeEntry.create({ data: { direction: o!.direction, category: o!.direction === 'income' ? 'Thu phải thu' : 'Thanh toán phải trả', entryDate: dateToDb(date), amount: centsToDecimal(amt), note: o!.description, classId: o!.classId, counterparty: o!.counterparty, method, voucherNo: text(b, 'voucher_no', true, 100), status: 'posted', operationToken: tok, obligationId: id, createdBy: u.entityId, reviewedBy: u.entityId, reviewedAt: new Date() } });
      await tx.obligation.update({ where: { id }, data: { settledAmount: centsToDecimal(paid + amt), status: paid + amt === total ? 'settled' : 'open' } });
      await this.audit.log(u, 'update', 'tai-san-cong-no', id, 'Thanh toán công nợ', { amount: centsToDecimal(amt), entry_id: e.id });
    });
    return { message: 'Đã lưu nghiệp vụ.' };
  }
  async asset(u: AuthUser, b: any) {
    this.module(u, 'tai-san-cong-no', true);
    await withNamedLock(this.prisma, 'business-ledger', async (tx) => {
      await this.consume(tx, b);
      const vid = idIn(b, 'vehicle_id', false); if (!vid || !(await tx.vehicle.findUnique({ where: { id: vid } }))) fail('Mã đối tượng không hợp lệ: vehicle_id');
      const cost = cents(b.cost, true), residual = cents(String(b.residual ?? '') === '' ? '0' : b.residual), months = idIn(b, 'useful_months', false);
      if (!(cost > residual && months > 0 && months <= 600)) fail('Giá trị còn lại phải thấp hơn nguyên giá; thời gian khấu hao 1–600 tháng.');
      const start = dateIn(b, 'start_date'), end = dateIn(b, 'end_date', false); if (end && end < start) fail('Ngày kết thúc không hợp lệ.');
      const cls = idIn(b, 'class_id', false); if (cls && !(await tx.class.findUnique({ where: { id: cls } }))) fail('Mã đối tượng không hợp lệ: class_id');
      const before = await tx.asset.findUnique({ where: { vehicleId: vid } });
      if (before) {
        if (!(cost === cents(String(before.cost)) && residual === cents(String(before.residual)) && months === before.usefulMonths && start === dbToDate(before.startDate) && cls === before.classId)) fail('Nguyên giá, thời gian và phân bổ tài sản đã ghi không sửa hồi tố.');
        if (!(end && !before.endDate)) fail('Chỉ được chốt ngày ngừng khấu hao một lần.');
        await tx.asset.update({ where: { id: before.id }, data: { endDate: dateToDb(end) } }); return;
      }
      await tx.asset.create({ data: { vehicleId: vid, cost: centsToDecimal(cost), residual: centsToDecimal(residual), usefulMonths: months, startDate: dateToDb(start), endDate: end ? dateToDb(end) : null, classId: cls, note: sanitizeText(b.note) || null } });
    });
    return { message: 'Đã lưu nghiệp vụ.' };
  }

  /* ---------------- báo cáo quản trị ---------------- */
  async report(u: AuthUser, q: { from?: string; to?: string }) {
    this.module(u, 'bao-cao-quan-tri');
    const today = nowVN().date, from = q.from || today.slice(0, 8) + '01', to = q.to || today;
    if (!isDate(from) || !isDate(to) || from > to) fail('Khoảng ngày không hợp lệ.');
    const [f, t] = [dateToDb(from), dateToDb(to)], sumC = (x: any) => Math.round(Number(x ?? 0) * 100);
    const [rev, oth, dirF, dirV, acc, rec, pay, assets, cash] = await Promise.all([
      this.prisma.revenueEntry.aggregate({ where: { recognitionDate: { gte: f, lte: t } }, _sum: { amount: true } }),
      this.prisma.financeEntry.aggregate({ where: { status: 'posted', direction: 'income', rentalOrderId: 0, entryDate: { gte: f, lte: t } }, _sum: { amount: true } }),
      this.prisma.financeEntry.aggregate({ where: { status: 'posted', direction: 'expense', obligationId: 0, entryDate: { gte: f, lte: t } }, _sum: { amount: true } }),
      this.prisma.vehicleCost.aggregate({ where: { status: 'posted', costDate: { gte: f, lte: t } }, _sum: { amount: true } }),
      this.prisma.obligation.aggregate({ where: { direction: 'expense', status: { not: 'cancelled' }, incurredDate: { gte: f, lte: t } }, _sum: { amount: true } }),
      this.prisma.obligation.findMany({ where: { direction: 'income', status: 'open', incurredDate: { lte: t } }, select: { amount: true, settledAmount: true } }),
      this.prisma.obligation.findMany({ where: { direction: 'expense', status: 'open', incurredDate: { lte: t } }, select: { amount: true, settledAmount: true } }),
      this.prisma.asset.findMany(), this.ledger.totals(from, to),
    ]);
    const open = (rows: any[]) => rows.reduce((a, r) => a + sumC(Number(r.amount) - Number(r.settledAmount)), 0);
    const dep = (a: any, a0 = from, a1 = to) => depreciation({ costCents: sumC(a.cost), residualCents: sumC(a.residual), usefulMonths: a.usefulMonths, startDate: dbToDate(a.startDate), endDate: dbToDate(a.endDate) || null }, a0, a1);
    const r = { recognized: sumC(rev._sum.amount), other_revenue: sumC(oth._sum.amount), direct_cost: sumC(dirF._sum.amount) + sumC(dirV._sum.amount), accrued_cost: sumC(acc._sum.amount), depreciation: assets.reduce((a, x) => a + dep(x), 0), receivable: open(rec), payable: open(pay), profit: 0 };
    r.profit = r.recognized + r.other_revenue - r.direct_cost - r.accrued_cost - r.depreciation;
    const students = await this.prisma.student.findMany({ orderBy: { fullName: 'asc' } }), by: Record<string, number> = {}, rows: any[] = [];
    const { StudentFormService } = await import('../students/student-form.service'); void StudentFormService;
    for (const s of students) {
      const d = (s.data as any) ?? {}, date = d.intake_date ?? '';
      if (date && date >= from && date <= to) { const src = d.source || 'Chưa khai báo'; by[src] = (by[src] ?? 0) + 1; }
    }
    const classes = await this.prisma.class.findMany({ orderBy: { name: 'asc' } }), classRows = [];
    for (const c of classes) {
      const inc = Number((await this.prisma.revenueEntry.aggregate({ where: { classId: c.id, recognitionDate: { gte: f, lte: t } }, _sum: { amount: true } }))._sum.amount ?? 0);
      const cost = Number((await this.prisma.vehicleCost.aggregate({ where: { status: 'posted', classId: c.id, costDate: { gte: f, lte: t } }, _sum: { amount: true } }))._sum.amount ?? 0) + Number((await this.prisma.financeEntry.aggregate({ where: { status: 'posted', direction: 'expense', obligationId: 0, classId: c.id, entryDate: { gte: f, lte: t } }, _sum: { amount: true } }))._sum.amount ?? 0) + Number((await this.prisma.obligation.aggregate({ where: { status: { not: 'cancelled' }, direction: 'expense', classId: c.id, incurredDate: { gte: f, lte: t } }, _sum: { amount: true } }))._sum.amount ?? 0);
      const depr = assets.filter((a) => a.classId === c.id).reduce((s, a) => s + dep(a) / 100, 0);
      classRows.push({ name: c.name, income: inc, cost: cost + depr, diff: inc - cost - depr });
    }
    const orders = await this.prisma.rentalOrder.findMany({ where: { status: { in: ['returned', 'closed'] } }, orderBy: { id: 'desc' } });
    return { token: await this.token(u), from, to, today, totals: cash, report: r, sources: Object.entries(by), classRows, students: students.map((s) => ({ id: s.id, name: s.fullName })), orders: orders.map((o) => ({ id: o.id, label: `#${o.id} · ${o.customerName}` })), studentRows: await this.studentRows(students, today) };
  }
  private async studentRows(students: any[], today: string) {
    const out: any[][] = [];
    const { StudentFormService } = await import('../students/student-form.service'); void StudentFormService;
    for (const s of students) {
      const d = (s.data as any) ?? {}, a = await this.prisma.payment.aggregate({ where: { studentId: s.id }, _sum: { amount: true }, _count: { _all: true } });
      const { paidAmount } = await import('../common/student-rules'); const { scheduleBalance } = await import('../common/fee-schedule');
      const paid = paidAmount(d.openingPaid, Number(a._sum.amount ?? 0), a._count._all, d.paidLegacy), fee = Number(s.tuitionTotal);
      let over = 0; for (const v of scheduleBalance(Array.isArray(s.feeSchedule) ? (s.feeSchedule as any) : [], paid, today)) if (v.overdue) over += v.remaining;
      out.push([s.profileCode ?? '', s.fullName, d.source ?? '—', s.status, Math.max(0, fee - paid), Math.max(0, paid - fee), over, s.id]);
    }
    return out;
  }
  async revenue(u: AuthUser, b: any) {
    this.module(u, 'bao-cao-quan-tri', true); this.module(u, 'thu-chi');
    await withNamedLock(this.prisma, 'business-ledger', async (tx) => {
      const tok = await this.consume(tx, b), kind = text(b, 'kind', true, 20), ent = idIn(b, 'entity_id', false);
      if (!['tuition', 'rental'].includes(kind)) fail('Nguồn doanh thu không hợp lệ.');
      let cap = 0, cls = 0;
      if (kind === 'tuition') { const s = ent ? await tx.student.findUnique({ where: { id: ent } }) : null; if (!s) fail('Mã đối tượng không hợp lệ: entity_id'); cap = Math.round(Number(s!.tuitionTotal) * 100); cls = s!.classId ?? 0; }
      else { const o = ent ? await tx.rentalOrder.findUnique({ where: { id: ent } }) : null; if (!o || !['returned', 'closed'].includes(o.status)) fail('Chỉ ghi nhận doanh thu đơn đã trả xe.'); cap = cents(String(o!.rentalFee)) + cents(String(o!.extras)); }
      let amount = cents(b.amount, true); if (b.adjustment === 'reduce') amount = -amount;
      const cur = Math.round(Number((await tx.revenueEntry.aggregate({ where: { sourceKind: kind, entityId: ent }, _sum: { amount: true } }))._sum.amount ?? 0) * 100);
      if (!(cur + amount >= 0 && cur + amount <= cap)) fail('Doanh thu ghi nhận vượt giá trị hồ sơ/đơn thuê hoặc bị âm.');
      const date = dateIn(b, 'recognition_date'); if (date > nowVN().date) fail('Không ghi nhận doanh thu trong tương lai.');
      const e = await tx.revenueEntry.create({ data: { sourceKind: kind, entityId: ent, classId: cls, amount: centsToDecimal(amount), recognitionDate: dateToDb(date), reason: text(b, 'reason', true, 3000), operationToken: tok, createdBy: u.entityId } });
      await this.audit.log(u, 'create', 'bao-cao-quan-tri', e.id, 'Ghi nhận doanh thu', { source: kind, entity: ent, amount: centsToDecimal(amount) });
    });
    return { message: 'Đã lưu nghiệp vụ.' };
  }

  /* ---------------- thuê xe ---------------- */
  async rentals(u: AuthUser) {
    this.module(u, 'don-thue-xe');
    const orders = await this.prisma.rentalOrder.findMany({ orderBy: { id: 'desc' }, take: 200 });
    const vs = await this.prisma.rentalVehicle.findMany({ orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] }), vn = new Map(vs.map((v) => [v.id, v.name]));
    const rows = [];
    for (const o of orders) { const mv = await this.prisma.rentalMovement.findMany({ where: { orderId: o.id } }); const b = rentalBalance(mv.map((m) => ({ type: m.movementType, cents: cents(String(m.amount)) }))); rows.push([o.id, vn.get(o.vehicleId) ?? '', o.customerName, `${hm(o.dateFrom)} → ${hm(o.dateTo)}`, o.status, Math.round(Number(o.rentalFee) + Number(o.extras)).toLocaleString('en-US'), Math.round(b.paid / 100).toLocaleString('en-US'), Math.round(b.deposit / 100).toLocaleString('en-US')]); }
    return { token: await this.token(u), today: nowVN().date, vehicles: vs.map((v) => ({ id: v.id, name: v.name })), rows, files: orders.filter((o) => o.privateFileId).map((o) => ({ id: o.id, file: o.privateFileId })) };
  }
  async rentalCreate(u: AuthUser, b: any, files: Express.Multer.File[]) {
    this.module(u, 'don-thue-xe');
    const id = await withNamedLock(this.prisma, 'business-ledger', async (tx) => {
      await this.consume(tx, b);
      const vid = idIn(b, 'vehicle_id', false); if (!vid || !(await tx.rentalVehicle.findUnique({ where: { id: vid } }))) fail('Mã đối tượng không hợp lệ: vehicle_id');
      const from = text(b, 'date_from', true, 16), to = text(b, 'date_to', true, 16);
      for (const v of [from, to]) if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v) || !isDate(v.slice(0, 10)) || +v.slice(11, 13) > 23 || +v.slice(14, 16) > 59) fail('Ngày giờ thuê xe không hợp lệ.');
      if (!(from < to && from.slice(0, 10) >= nowVN().date)) fail('Khoảng thuê xe không hợp lệ.');
      const f = new Date(from + ':00+07:00'), t = new Date(to + ':00+07:00');
      if (await tx.rentalOrder.findFirst({ where: { vehicleId: vid, status: { in: ['reserved', 'out', 'returned'] }, dateFrom: { lt: t }, dateTo: { gt: f } } })) fail('Xe đã có đơn thuê trùng thời gian.');
      const phone = text(b, 'customer_phone', true, 30); if (!/^\+?[0-9]{9,15}$/.test(phone)) fail('Điện thoại khách không hợp lệ.');
      const created: string[] = [], file = files.find((x) => x.fieldname === 'attachment' && x.size > 0);
      try {
        const o = await tx.rentalOrder.create({ data: { vehicleId: vid, customerName: text(b, 'customer_name', true, 255), customerPhone: phone, dateFrom: f, dateTo: t, rentalFee: centsToDecimal(cents(b.rental_fee, true)), depositRequired: centsToDecimal(cents(String(b.deposit ?? '') === '' ? '0' : b.deposit)), terms: text(b, 'terms', true, 5000), createdBy: u.entityId } });
        if (file) await tx.rentalOrder.update({ where: { id: o.id }, data: { privateFileId: await this.files.store(tx, file.buffer, file.originalname || 'hop-dong-thue', 'rental', o.id, u.entityId, created) } });
        return o.id as number;
      } catch (e) { await this.files.cleanup(created); throw e; }
    });
    return { id, message: 'Đã lưu nghiệp vụ.' };
  }
  async rentalAction(u: AuthUser, b: any, files: Express.Multer.File[]) {
    this.module(u, 'don-thue-xe');
    await withNamedLock(this.prisma, 'business-ledger', async (tx) => {
      const tok = await this.consume(tx, b), id = idIn(b, 'order_id', false), r = id ? await tx.rentalOrder.findUnique({ where: { id } }) : null; if (!r) fail('Không tìm thấy đơn thuê.');
      const action = text(b, 'rental_action', true, 30), today = nowVN().date;
      const mv = await tx.rentalMovement.findMany({ where: { orderId: id } }), bal = rentalBalance(mv.map((m: any) => ({ type: m.movementType, cents: cents(String(m.amount)) }))), total = cents(String(r!.rentalFee)) + cents(String(r!.extras));
      let updates: any = {}; const created: string[] = [];
      try {
        if (['handover_out', 'handover_in'].includes(action)) {
          if (!((action === 'handover_out' && r!.status === 'reserved') || (action === 'handover_in' && r!.status === 'out'))) fail('Trạng thái bàn giao không hợp lệ.');
          const date = dateIn(b, 'action_date'); if (!(date <= today && date >= hm(r!.dateFrom).slice(0, 10))) fail('Ngày bàn giao không hợp lệ.');
          if (action === 'handover_out' && bal.deposit < cents(String(r!.depositRequired))) fail('Chưa thu đủ tiền cọc.');
          const f = files.find((x) => x.fieldname === 'attachment' && x.size > 0);
          const rec: any = { date, odometer: centsToDecimal(cents(String(b.odometer ?? '') === '' ? '0' : b.odometer)), condition: text(b, 'condition', true, 3000), fuel: text(b, 'fuel', true, 100), staff: u.entityId, file_id: f ? await this.files.store(tx, f.buffer, f.originalname || 'ban-giao', 'rental', id, u.entityId, created) : 0 };
          if (action === 'handover_in') {
            const old = r!.handoverOut ? JSON.parse(r!.handoverOut) : {}; if (Number(rec.odometer) < Number(old.odometer ?? 0)) fail('Km trả xe thấp hơn khi nhận.');
            rec.extras_reason = text(b, 'extras_reason', false, 3000); const extra = cents(String(b.extras ?? '') === '' ? '0' : b.extras); if (extra && rec.extras_reason === '') fail('Cần lý do/phát sinh được khách xác nhận.');
            updates = { status: 'returned', handoverIn: JSON.stringify(rec), extras: centsToDecimal(extra) };
          } else updates = { status: 'out', handoverOut: JSON.stringify(rec) };
        } else if (['close', 'cancel'].includes(action)) {
          if (bal.deposit !== 0) fail('Cần hoàn/trừ hết tiền cọc trước khi đóng/hủy.');
          if (action === 'close') { if (!(r!.status === 'returned' && bal.paid === total)) fail('Cần nhận lại xe và thanh toán đủ trước khi đóng.'); } else if (!(r!.status === 'reserved' && bal.paid === 0)) fail('Chỉ hủy đơn chưa giao xe và đã hoàn khoản đã thu.');
          updates = { status: action === 'close' ? 'closed' : 'cancelled' };
        } else {
          this.module(u, 'thu-chi', true);
          if (!(['deposit_in', 'deposit_return', 'deposit_apply', 'rent_pay', 'rent_refund'].includes(action) && !['closed', 'cancelled'].includes(r!.status))) fail('Thao tác tiền thuê xe không hợp lệ.');
          const amt = cents(b.amount, true), date = dateIn(b, 'action_date'); if (date > today) fail('Chỉ ghi nhận giao dịch thực tế.');
          const ref = text(b, 'reference', true, 100), method = text(b, 'method', true, 30); if (!METHODS.includes(method)) fail('Hình thức tiền thuê xe không hợp lệ.');
          const note = text(b, 'note', true, 3000);
          if (['deposit_return', 'deposit_apply'].includes(action) && amt > bal.deposit) fail('Số hoàn/trừ cọc vượt cọc đang giữ.');
          if (['rent_pay', 'deposit_apply'].includes(action) && amt > total - bal.paid) fail('Số thu vượt tiền thuê còn thiếu.');
          if (action === 'rent_refund' && amt > bal.paid) fail('Hoàn tiền thuê vượt số đã thu.');
          const entry = await tx.financeEntry.create({ data: { direction: 'income', category: 'Thuê xe', entryDate: dateToDb(date), amount: centsToDecimal(['deposit_in', 'deposit_return'].includes(action) ? 0 : action === 'rent_refund' ? -amt : amt), cashAmount: centsToDecimal(action === 'deposit_apply' ? 0 : ['rent_refund', 'deposit_return'].includes(action) ? -amt : amt), counterparty: r!.customerName, method, voucherNo: ref, rentalOrderId: id, note, status: 'posted', operationToken: tok, createdBy: u.entityId, reviewedBy: u.entityId, reviewedAt: new Date() } });
          await tx.rentalMovement.create({ data: { orderId: id, movementType: action, amount: centsToDecimal(amt), movementDate: dateToDb(date), reference: ref, note, financeEntryId: entry.id, createdBy: u.entityId } });
        }
        await tx.rentalOrder.update({ where: { id }, data: updates });
        await this.audit.log(u, 'update', 'don-thue-xe', id, 'Thuê xe', { action, updates });
      } catch (e) { await this.files.cleanup(created); throw e; }
    });
    return { message: 'Đã lưu nghiệp vụ.' };
  }

  /* ---------------- dịch vụ thuê xe (xe cho thuê + cài đặt trang) ---------------- */
  async loaiOptions(): Promise<string[]> { const v = await this.settings.get<string[]>('dtlx_thuexe_loai_options'); return Array.isArray(v) ? v : ['Xe điện 4 chỗ', 'Xe điện 7 chỗ', 'Xe xăng 4 chỗ', 'Xe xăng 7 chỗ']; }
  async rentalPage(u: AuthUser, q: { id?: string }) {
    this.module(u, 'thue-xe');
    const id = Number(q.id) || 0, v = id ? await this.prisma.rentalVehicle.findUnique({ where: { id } }) : null;
    const loai = await this.loaiOptions(); if (v?.vehicleType && !loai.includes(v.vehicleType)) loai.push(v.vehicleType);
    const defaults = { tieu_de: '', hotline: '', video_nen: '', tieu_de_xe: '', cf7_tai_xe: '', cf7_tu_lai: '', cf7_thue_tx: '' };
    return { items: (await this.prisma.rentalVehicle.findMany({ orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] })).map((x) => ({ id: x.id, name: x.name, type: x.vehicleType ?? '', price: x.price ?? '', order: x.sortOrder, image: x.imageFileId, branch: x.branchId })), vehicle: v ? { branch: v.branchId || await this.branches.defaultId(), id: v.id, name: v.name, type: v.vehicleType ?? '', price: v.price ?? '', order: v.sortOrder, image: v.imageFileId } : null, loai, loaiList: await this.loaiOptions(), branchOptions: (await this.branches.options(u)).branches, defaultBranch: (await this.branches.options(u)).current, settings: { ...defaults, ...((await this.settings.get<Record<string, string>>('dtlx_thuexe_settings')) ?? {}) } };
  }
  async rentalVehicleSave(u: AuthUser, b: any, files: Express.Multer.File[]) {
    this.module(u, 'thue-xe');
    const id = Number(b.id) || 0, name = sanitizeText(b.ten_xe); if (!name) fail('Vui lòng nhập tên xe.');
    const created: string[] = [], f = files.find((x) => x.fieldname === 'anh_xe' && x.size > 0);
    try {
      const data: any = { name, vehicleType: sanitizeText(b.loai_xe), price: sanitizeText(b.gia), sortOrder: parseInt(String(b.thu_tu ?? '0'), 10) || 0 };
      if (String(b.chi_nhanh ?? '') !== '') data.branchId = await this.branches.pick(b.chi_nhanh, id ? (await this.prisma.rentalVehicle.findUnique({ where: { id }, select: { branchId: true } }))?.branchId ?? 0 : 0);
      const row = id ? await this.prisma.rentalVehicle.update({ where: { id }, data }) : await this.prisma.rentalVehicle.create({ data });
      if (f) await this.prisma.rentalVehicle.update({ where: { id: row.id }, data: { imageFileId: await this.files.store(this.prisma, f.buffer, f.originalname || 'anh-xe', 'rental_vehicle', row.id, u.entityId, created) } });
      await this.audit.log(u, id ? 'update' : 'create', 'thue-xe', row.id, name);
    } catch (e) { await this.files.cleanup(created); throw e; }
    return { message: 'Đã lưu thông tin xe.' };
  }
  async rentalVehicleDelete(u: AuthUser, id: number) { this.module(u, 'thue-xe'); await this.prisma.rentalVehicle.delete({ where: { id } }); await this.audit.log(u, 'delete', 'thue-xe', id); return { message: 'Đã xoá xe.' }; }
  async saveLoai(u: AuthUser, b: any) { this.module(u, 'thue-xe'); const lines = [...new Set(String(b.loai_options ?? '').split(/\r\n|\r|\n/).map((x) => sanitizeText(x)).filter(Boolean))]; await this.settings.set(u, 'dtlx_thuexe_loai_options', lines); return { message: 'Đã lưu danh sách loại xe.' }; }
  async saveRentalSettings(u: AuthUser, b: any) { this.module(u, 'thue-xe'); const t = (k: string) => sanitizeText(b[k]); await this.settings.set(u, 'dtlx_thuexe_settings', { tieu_de: t('tieu_de'), hotline: t('hotline'), video_nen: /^https?:\/\//.test(t('video_nen')) ? t('video_nen') : '', tieu_de_xe: t('tieu_de_xe'), cf7_tai_xe: t('cf7_tai_xe'), cf7_tu_lai: t('cf7_tu_lai'), cf7_thue_tx: t('cf7_thue_tx') }); return { message: 'Đã lưu cài đặt trang thuê xe.' }; }

  /* ---------------- tiền dạy giáo viên ---------------- */
  /** actual_teaching(): buổi đã có học viên có mặt (trừ buổi Thi); thực hành tính theo tổng giờ điểm danh nhưng không vượt thời lượng. */
  private async actualTeaching(db: any, teacher: number, from: string, to: string) {
    const rows = await db.session.findMany({ where: { teacherId: teacher, date: { gte: dateToDb(from), lte: dateToDb(to < nowVN().date ? to : nowVN().date) } }, orderBy: [{ date: 'asc' }, { id: 'asc' }], include: { attendance: { where: { attendanceStatus: 'co_mat' } } } });
    const out: { session_id: number; class_id: number; hours: number; date: string }[] = [];
    for (const r of rows) {
      if (!r.attendance.length || r.type === 'Thi') continue;
      const dur = hoursBetween(r.startTime, r.endTime), hours = r.type === 'Thực hành' ? Math.min(dur, r.attendance.reduce((a: number, v: any) => a + Number(v.hours), 0)) : dur;
      if (hours > 0) out.push({ session_id: r.id, class_id: r.classId ?? 0, hours, date: dbToDate(r.date) });
    }
    return out;
  }
  async payrollCreate(u: AuthUser, b: any) {
    this.module(u, 'giao-vien-nghiep-vu', true);
    await withNamedLock(this.prisma, 'business-ledger', async (tx) => {
      await this.consume(tx, b);
      const tid = idIn(b, 'teacher_id', false); if (!tid || !(await tx.staff.findUnique({ where: { id: tid } }))) fail('Mã đối tượng không hợp lệ: teacher_id');
      const from = dateIn(b, 'date_from'), to = dateIn(b, 'date_to'); if (!(from <= to && to <= nowVN().date)) fail('Chỉ đối soát kỳ đã diễn ra.');
      const rate = cents(b.rate, true);
      if (await tx.payroll.findFirst({ where: { teacherId: tid, status: { not: 'rejected' }, dateFrom: { lte: dateToDb(to) }, dateTo: { gte: dateToDb(from) } } })) fail('Kỳ đã có bảng đối soát trùng ngày.');
      const rows = await this.actualTeaching(tx, tid, from, to), hours = rows.reduce((a, r) => a + r.hours, 0); if (!(hours > 0)) fail('Chưa có giờ dạy thực tế được điểm danh.');
      const p = await tx.payroll.create({ data: { teacherId: tid, dateFrom: dateToDb(from), dateTo: dateToDb(to), rate: centsToDecimal(rate), hours, amount: centsToDecimal(Math.round(hours * rate)), sessionIds: rows, createdBy: u.entityId } });
      await this.audit.log(u, 'create', 'giao-vien-nghiep-vu', p.id, 'Đối soát giờ dạy');
    });
    return { message: 'Đã lưu nghiệp vụ.' };
  }
  async payrollReview(u: AuthUser, b: any) {
    this.module(u, 'giao-vien-nghiep-vu', true); this.module(u, 'thu-chi');
    await withNamedLock(this.prisma, 'business-ledger', async (tx) => {
      await this.consume(tx, b);
      const id = idIn(b, 'payroll_id', false), row = id ? await tx.payroll.findUnique({ where: { id } }) : null; if (!row || row.status !== 'pending') fail('Bảng giờ dạy đã được xử lý.');
      const d = text(b, 'decision', true, 20); if (!['approve', 'reject'].includes(d)) fail('Quyết định không hợp lệ.');
      const approved = d === 'approve'; let obligation = 0;
      if (approved) {
        const actual = await this.actualTeaching(tx, row!.teacherId, dbToDate(row!.dateFrom), dbToDate(row!.dateTo));
        const canon = (a: any) => JSON.stringify((Array.isArray(a) ? a : []).map((x: any) => [Number(x.session_id), Number(x.class_id), Number(x.hours), String(x.date)])); // MySQL JSON không giữ thứ tự khóa
        if (canon(actual) !== canon(row!.sessionIds)) fail('Điểm danh/giờ dạy đã đổi. Hãy lập lại bảng đối soát.');
        const byClass = new Map<number, number>(); for (const s of actual) byClass.set(s.class_id, (byClass.get(s.class_id) ?? 0) + s.hours);
        const total = cents(String(row!.amount)), keys = [...byClass.keys()], last = keys[keys.length - 1], tname = (await tx.staff.findUnique({ where: { id: row!.teacherId } }))?.fullName ?? '';
        let remaining = total; const obs: number[] = [];
        for (const cid of keys) { const share = cid === last ? remaining : Math.round(total * (byClass.get(cid) as number) / Number(row!.hours)); remaining -= share; if (share <= 0) continue; obs.push((await tx.obligation.create({ data: { direction: 'expense', counterparty: tname, description: 'Đối soát tiền dạy #' + id, amount: centsToDecimal(share), classId: cid, incurredDate: row!.dateTo, dueDate: dateToDb(nowVN().date), createdBy: u.entityId } })).id); }
        obligation = obs[0] ?? 0;
      }
      await tx.payroll.update({ where: { id }, data: { status: approved ? 'approved' : 'rejected', obligationId: obligation, reviewedBy: u.entityId } });
      await this.audit.log(u, 'update', 'giao-vien-nghiep-vu', id, 'Đối soát giờ dạy', { approved, obligation_id: obligation });
    });
    return { message: 'Đã lưu nghiệp vụ.' };
  }
  async payroll(u: AuthUser) {
    if (!canAccess(u, 'giao-vien-nghiep-vu')) throw new ForbiddenException('Bạn không có quyền truy cập mục này.');
    const rows = await this.prisma.payroll.findMany({ where: isAdmin(u) ? {} : { teacherId: u.entityId }, orderBy: { id: 'desc' }, take: 200 });
    const names = new Map((await this.prisma.staff.findMany({ select: { id: true, fullName: true } })).map((s) => [s.id, s.fullName]));
    return rows.map((r) => [r.id, names.get(r.teacherId) ?? '', `${dbToDate(r.dateFrom)} → ${dbToDate(r.dateTo)}`, Number(r.hours), Math.round(Number(r.amount)).toLocaleString('en-US'), r.status, r.obligationId]);
  }
  async profile(u: AuthUser, b: any) {
    this.module(u, 'giao-vien-nghiep-vu', true);
    await withNamedLock(this.prisma, 'business-ledger', async (tx) => {
      await this.consume(tx, b);
      const id = idIn(b, 'teacher_id', false), s = id ? await tx.staff.findUnique({ where: { id } }) : null; if (!s) fail('Mã đối tượng không hợp lệ: teacher_id');
      const p: Record<string, any> = {}; for (const k of ['display_name', 'bio', 'experience', 'area', 'license_classes', 'contact_phone', 'contact_email']) p[k] = text(b, k, k === 'display_name', k === 'bio' ? 3000 : 255);
      p.accepting = !!b.accepting; p.published = !!b.published;
      if (p.contact_phone && !/^\+?[0-9]{9,15}$/.test(p.contact_phone)) fail('Điện thoại công khai không hợp lệ.');
      if (p.contact_email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(p.contact_email)) fail('Email công khai không hợp lệ.');
      const d = ((s!.data as any) ?? {}); await tx.staff.update({ where: { id }, data: { data: { ...d, public_profile: p } } });
      await this.audit.log(u, 'update', 'giao-vien-nghiep-vu', id, 'Hồ sơ giáo viên', p);
    });
    return { message: 'Đã lưu nghiệp vụ.' };
  }
}

@Controller('accounting')
@StaffOnly()
export class AccountingController {
  constructor(private s: AccountingService) {}
  @Get('assets') assets(@CurrentUser() u: AuthUser) { return this.s.assets(u); }
  @Post('obligation') obligation(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.obligation(u, b); }
  @Post('settle') settle(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.settle(u, b); }
  @Post('asset') asset(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.asset(u, b); }
  @Get('report') report(@CurrentUser() u: AuthUser, @Query() q: any) { return this.s.report(u, q); }
  @Post('revenue') revenue(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.revenue(u, b); }
  @Get('rentals') rentals(@CurrentUser() u: AuthUser) { return this.s.rentals(u); }
  @Post('rental-create') @UseInterceptors(AnyFilesInterceptor({ limits: { fileSize: 15 * 1024 * 1024 } })) rc(@CurrentUser() u: AuthUser, @Body() b: any, @UploadedFiles() f: Express.Multer.File[]) { return this.s.rentalCreate(u, b, f ?? []); }
  @Post('rental-action') @UseInterceptors(AnyFilesInterceptor({ limits: { fileSize: 15 * 1024 * 1024 } })) ra(@CurrentUser() u: AuthUser, @Body() b: any, @UploadedFiles() f: Express.Multer.File[]) { return this.s.rentalAction(u, b, f ?? []); }
  @Get('rental-page') rentalPage(@CurrentUser() u: AuthUser, @Query() q: any) { return this.s.rentalPage(u, q); }
  @Post('rental-vehicle') @UseInterceptors(AnyFilesInterceptor({ limits: { fileSize: 15 * 1024 * 1024 } })) rv(@CurrentUser() u: AuthUser, @Body() b: any, @UploadedFiles() f: Express.Multer.File[]) { return this.s.rentalVehicleSave(u, b, f ?? []); }
  @Post('rental-vehicle-delete') rvd(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.rentalVehicleDelete(u, Number(b.id) || 0); }
  @Post('rental-loai') rl(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.saveLoai(u, b); }
  @Post('rental-settings') rs(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.saveRentalSettings(u, b); }
  @Get('payroll') payroll(@CurrentUser() u: AuthUser) { return this.s.payroll(u); }
  @Post('payroll-create') payrollCreate(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.payrollCreate(u, b); }
  @Post('payroll-review') payrollReview(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.payrollReview(u, b); }
  @Post('profile') profile(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.profile(u, b); }
}
