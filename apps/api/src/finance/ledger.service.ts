/** Sổ thu chi + chi phí xe + đối soát ngân hàng + bảo dưỡng (port của biz_finance_*, biz_bank_*, maintenance — business-finance.php / business-ui.php). */
import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, Post, Query, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { xeLabel } from '../common/xe-label';
import { AnyFilesInterceptor } from '@nestjs/platform-express';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../common/audit.service';
import { SettingsService } from '../common/settings.service';
import { PrivateFilesService } from '../common/private-files.service';
import { CurrentUser, StaffOnly } from '../auth/decorators';
import { AuthUser, canAccess, isAdmin } from '../auth/access';
import { dateToDb, dbToDate, isDate, nowVN } from '../common/time';
import { sanitizeText, sanitizeTextarea } from '../common/fee-schedule';
import { withNamedLock } from '../common/lock';
import { toCents, centsToDecimal } from '../common/person';

export const KINDS = { finance: 'thu-chi', vehicle: 'chi-phi-xe' } as const;
type Kind = keyof typeof KINDS;
export const METHODS = ['Tiền mặt', 'Chuyển khoản', 'Thẻ/POS'];
export const COST_TYPES = ['Nhiên liệu', 'Bảo dưỡng', 'Sửa chữa', 'Kiểm định', 'Bảo hiểm', 'Khác'];
export const DEFAULT_CATEGORIES: Record<string, { label: string; direction: string }> = { salary: { label: 'Lương / tiền dạy', direction: 'expense' }, rent: { label: 'Thuê mặt bằng', direction: 'expense' }, utilities: { label: 'Điện nước', direction: 'expense' }, supplies: { label: 'Vật tư', direction: 'expense' }, other_expense: { label: 'Chi khác', direction: 'expense' }, other_income: { label: 'Thu khác', direction: 'income' } };
const fail = (m: string): never => { throw new BadRequestException(m); };
const text = (b: any, k: string, required: boolean, max: number) => { const v = b?.[k] ?? ''; if (typeof v === 'object') fail(`Dữ liệu ${k} không hợp lệ.`); const s = sanitizeText(v); if ((required && !s) || s.length > max) fail(`Vui lòng kiểm tra ${k}.`); return s; };
const idIn = (b: any, k: string, required = true): number => { const v = b?.[k]; if (!required && (v === undefined || v === '' || v === 0 || v === '0')) return 0; if (typeof v === 'object' || !/^[1-9][0-9]{0,17}$/.test(String(v ?? ''))) fail('Mã đối tượng không hợp lệ: ' + k); return Number(v); };
const dec = (v: unknown, positive = false) => { const c = toCents(String(v ?? ''), positive) as any; if (!c.ok) fail(c.error); return c.value as number; };
export const slug = (label: string) => label.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().replace(/[^a-z0-9_-]/g, '');
export const STATUS_LABEL: Record<string, string> = { posted: 'Đã ghi nhận', pending: 'Chờ duyệt', rejected: 'Từ chối' };

/** Phân tích CSV sao kê: đúng 5 cột; bỏ BOM; tối đa 10.000 dòng. */
export function parseStatement(buf: Buffer): { ok: true; rows: string[][] } | { ok: false; error: string } {
  const txt = buf.toString('utf8').replace(/^﻿/, ''), rows: string[][] = [];
  let cur: string[] = [], cell = '', q = false;
  for (let i = 0; i < txt.length; i++) {
    const ch = txt[i];
    if (q) { if (ch === '"') { if (txt[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"') q = true; else if (ch === ',') { cur.push(cell); cell = ''; } else if (ch === '\n' || ch === '\r') { if (ch === '\r' && txt[i + 1] === '\n') i++; cur.push(cell); cell = ''; if (!(cur.length === 1 && cur[0] === '')) rows.push(cur); cur = []; } else cell += ch;
  }
  if (cell !== '' || cur.length) { cur.push(cell); rows.push(cur); }
  const head = rows.shift();
  if (!head || head.join(',') !== 'reference,date,amount,direction,counterparty') return { ok: false, error: 'CSV phải có cột reference,date,amount,direction,counterparty.' };
  if (rows.length > 10000 || rows.some((r) => r.length !== 5)) return { ok: false, error: 'CSV sai số cột hoặc vượt 10.000 dòng.' };
  return { ok: true, rows };
}

@Injectable()
export class LedgerService {
  constructor(private prisma: PrismaService, private audit: AuditService, private settings: SettingsService, private files: PrivateFilesService) {}
  private tbl = (k: Kind): any => (k === 'finance' ? this.prisma.financeEntry : this.prisma.vehicleCost);
  private module(u: AuthUser, kind: Kind, admin = false) { if (!canAccess(u, KINDS[kind]) || (admin && !isAdmin(u))) throw new ForbiddenException('Bạn không có quyền thực hiện nghiệp vụ này.'); }
  private async token(u: AuthUser) { const token = randomBytes(16).toString('hex'); await this.prisma.businessToken.create({ data: { token, actionName: 'ledger', accountId: u.accountId } }); return token; }
  private async consume(tx: any, b: any) { const t = String(b?.operation_token ?? ''); if (!/^[a-f0-9]{32}$/.test(t) || (await tx.businessToken.deleteMany({ where: { token: t } })).count === 0) fail('Biểu mẫu đã xử lý hoặc hết hạn.'); return t; }
  async categories() { return (await this.settings.get<Record<string, { label: string; direction: string }>>('dtlx_finance_categories')) ?? DEFAULT_CATEGORIES; }

  /** Dữ liệu màn Thu chi / Chi phí xe. */
  async view(u: AuthUser, kind: Kind, q: { from?: string; to?: string } = {}) {
    this.module(u, kind);
    const rows = await this.tbl(kind).findMany({ orderBy: { id: 'desc' }, take: 500 });
    const classes = new Map((await this.prisma.class.findMany({ select: { id: true, name: true } })).map((c) => [c.id, c.name]));
    const admin = isAdmin(u);
    const out: any = { kind, token: await this.token(u), admin, today: nowVN().date, classes: [...classes].map(([id, name]) => ({ id, name })), rows: rows.map((r: any) => ({ id: r.id, date: dbToDate(kind === 'finance' ? r.entryDate : r.costDate), category: kind === 'finance' ? r.category : r.costType, amount: Number(r.amount), status: r.status, counterparty: r.counterparty ?? '', className: r.classId ? classes.get(r.classId) ?? '' : 'Chung', note: r.note ?? '', file: r.privateFileId || 0, voucher: r.voucherNo ?? '' })) };
    if (kind === 'finance') {
      const today = nowVN().date, from = q.from || today.slice(0, 8) + '01', to = q.to || today;
      if (!isDate(from) || !isDate(to) || from > to) fail('Khoảng ngày không hợp lệ.');
      out.from = from; out.to = to; out.totals = await this.totals(from, to);
    }
    if (kind === 'finance') out.categories = Object.entries(await this.categories()).map(([k, c]) => [k, (c.direction === 'income' ? 'Thu: ' : 'Chi: ') + c.label]);
    else out.vehicles = (await this.prisma.vehicle.findMany({ orderBy: { plateNumber: 'asc' } })).map((v) => ({ id: v.id, name: xeLabel(v) }));
    if (kind === 'finance' && admin) {
      const posted = await this.prisma.financeEntry.findMany({ where: { status: 'posted' }, orderBy: { id: 'desc' } });
      const pay = await this.prisma.payment.findMany({ orderBy: { id: 'desc' }, include: { student: { select: { fullName: true } } } });
      const veh = await this.prisma.vehicleCost.findMany({ where: { status: 'posted' }, orderBy: { id: 'desc' } });
      const lbl = (e: any) => `#${e.id} · ${e.counterparty ?? ''} · ${Math.round(Number(e.amount)).toLocaleString('en-US')} đ`;
      out.ledgers = { tuition: pay.map((p) => [p.id, `${p.receiptCode} · ${p.student.fullName}`]), finance: posted.map((e) => [e.id, lbl(e)]), vehicle: veh.map((e) => [e.id, lbl(e)]) };
      out.bank = (await this.prisma.bankTransaction.findMany({ orderBy: { id: 'desc' }, take: 200 })).map((b) => [b.id, b.bankAccount, b.reference, dbToDate(b.transactionDate), Math.round(Number(b.amount)).toLocaleString('en-US'), b.direction, b.status, b.matchedKind || '—', b.matchedId || '—']);
    }
    return out;
  }

  /** finance_totals(): chỉ dòng tiền thực (không tính số dư đầu kỳ). */
  async totals(from: string, to: string) {
    const [tu, ve, fe] = await Promise.all([
      this.prisma.payment.aggregate({ where: { paidDate: { gte: dateToDb(from), lte: dateToDb(to) } }, _sum: { amount: true } }),
      this.prisma.vehicleCost.aggregate({ where: { status: 'posted', costDate: { gte: dateToDb(from), lte: dateToDb(to) } }, _sum: { amount: true } }),
      this.prisma.financeEntry.findMany({ where: { status: 'posted', entryDate: { gte: dateToDb(from), lte: dateToDb(to) } }, select: { direction: true, amount: true, cashAmount: true } }),
    ]);
    const tuition = Number(tu._sum.amount ?? 0), vehicle = Number(ve._sum.amount ?? 0);
    let income = 0, expense = 0; for (const r of fe) { const v = Number(r.cashAmount ?? r.amount); if (r.direction === 'income') income += v; else if (r.direction === 'expense') expense += v; }
    return { tuition, other_income: income, vehicle, other_expense: expense, income: tuition + income, expense: vehicle + expense, net: tuition + income - vehicle - expense };
  }

  async create(u: AuthUser, kind: Kind, b: Record<string, any>, files: Express.Multer.File[]) {
    this.module(u, kind);
    const id = await withNamedLock(this.prisma, 'business-ledger', async (tx) => {
      const tok = await this.consume(tx, b);
      const date = String(b.entry_date ?? ''); if (!isDate(date)) fail('Ngày không hợp lệ: entry_date.');
      if (date > nowVN().date) fail('Ngày chứng từ không được ở tương lai.');
      const amount = centsToDecimal(dec(b.amount, true)), cls = idIn(b, 'class_id', false);
      if (cls && !(await tx.class.findUnique({ where: { id: cls } }))) fail('Mã đối tượng không hợp lệ: class_id');
      const method = text(b, 'method', true, 30); if (!METHODS.includes(method)) fail('Hình thức không hợp lệ.');
      const row: any = { amount, status: 'pending', classId: cls, counterparty: text(b, 'counterparty', true, 255), method, voucherNo: text(b, 'voucher_no', true, 100), note: text(b, 'note', false, 3000) || null, operationToken: tok, createdBy: u.entityId };
      const created: string[] = [], f = files.find((x) => x.fieldname === 'attachment' && x.size > 0);
      try {
        if (kind === 'finance') {
          const key = text(b, 'category_key', true, 80), cat = (await this.categories())[key]; if (!cat) fail('Danh mục thu chi không tồn tại.');
          Object.assign(row, { direction: cat.direction, category: cat.label, entryDate: dateToDb(date) });
          row.privateFileId = f ? await this.files.store(tx, f.buffer, f.originalname || 'chung-tu', 'finance', 0, u.entityId, created) : 0;
        } else {
          const vid = idIn(b, 'vehicle_id', false); if (!vid || !(await tx.vehicle.findUnique({ where: { id: vid } }))) fail('Mã đối tượng không hợp lệ: vehicle_id');
          const type = text(b, 'cost_type', true, 40); if (!COST_TYPES.includes(type)) fail('Loại chi xe không hợp lệ.');
          for (const k of ['odometer', 'quantity']) row[k] = centsToDecimal(dec(b[k] === '' || b[k] === undefined ? '0' : b[k]));
          Object.assign(row, { vehicleId: vid, costType: type, costDate: dateToDb(date) });
          row.privateFileId = f ? await this.files.store(tx, f.buffer, f.originalname || 'chung-tu', 'vehicle', vid, u.entityId, created) : 0;
        }
        const dup = await (kind === 'finance' ? tx.financeEntry : tx.vehicleCost).findFirst({ where: { status: { in: ['pending', 'posted'] }, reversalOf: null, voucherNo: row.voucherNo, counterparty: row.counterparty } });
        if (dup) fail('Số chứng từ đã có cho đối tác này. Vui lòng đối soát, không nhập lại.');
        const r = await (kind === 'finance' ? tx.financeEntry : tx.vehicleCost).create({ data: row });
        await this.audit.log(u, 'create', KINDS[kind], r.id, kind === 'finance' ? 'Thu chi' : 'Chi phí xe', row); return r.id as number;
      } catch (e) { await this.files.cleanup(created); throw e; }
    });
    return { id, message: 'Đã gửi chứng từ chờ duyệt; chưa cộng vào số đã ghi nhận.' };
  }

  async reverse(u: AuthUser, kind: Kind, b: Record<string, any>) {
    this.module(u, kind);
    const id = await withNamedLock(this.prisma, 'business-ledger', async (tx) => {
      const tok = await this.consume(tx, b), t = kind === 'finance' ? tx.financeEntry : tx.vehicleCost;
      const oid = idIn(b, 'original_id', false), row = oid ? await t.findUnique({ where: { id: oid } }) : null;
      if (!row || row.status !== 'posted' || !(Number(row.amount) > 0) || row.reversalOf) fail('Chỉ đảo giao dịch gốc dương đã duyệt.');
      const date = String(b.reverse_date ?? ''); if (!isDate(date)) fail('Ngày không hợp lệ: reverse_date.');
      const od = dbToDate(kind === 'finance' ? row.entryDate : row.costDate);
      if (!(date >= od && date <= nowVN().date)) fail('Ngày điều chỉnh không hợp lệ.');
      if (await t.findFirst({ where: { reversalOf: oid } })) fail('Giao dịch đã có đề nghị/chứng từ đảo.');
      if (kind === 'finance' && row.rentalOrderId) fail('Giao dịch thuê xe phải điều chỉnh tại Đơn thuê xe để giữ đúng số cọc/công nợ.');
      const reason = text(b, 'reason', true, 3000), { id: _i, ...data } = row;
      Object.assign(data, { amount: centsToDecimal(-dec(String(row.amount), true)), [kind === 'finance' ? 'entryDate' : 'costDate']: dateToDb(date), status: 'pending', reversalOf: oid, sourceId: oid, operationToken: tok, createdBy: u.entityId, createdAt: new Date(), reviewedBy: 0, reviewedAt: null, note: `Đảo #${oid}: ${reason}` });
      const n = await t.create({ data }); await this.audit.log(u, 'create', KINDS[kind], n.id, 'Điều chỉnh chi', { original: oid }); return n.id as number;
    });
    return { id, message: 'Đã gửi chứng từ chờ duyệt; chưa cộng vào số đã ghi nhận.' };
  }

  async review(u: AuthUser, kind: Kind, b: Record<string, any>) {
    this.module(u, kind, true);
    await withNamedLock(this.prisma, 'business-ledger', async (tx) => {
      await this.consume(tx, b);
      const t = kind === 'finance' ? tx.financeEntry : tx.vehicleCost, id = idIn(b, 'entry_id', false), row = id ? await t.findUnique({ where: { id } }) : null;
      if (!row || row.status !== 'pending') fail('Giao dịch không còn chờ duyệt.');
      const d = text(b, 'decision', true, 20); if (!['approve', 'reject'].includes(d)) fail('Quyết định không hợp lệ.');
      const note = text(b, 'review_note', true, 3000), approved = d === 'approve';
      if (approved && row.reversalOf) {
        const src = await t.findUnique({ where: { id: row.reversalOf } });
        if (!src || src.status !== 'posted' || !(Number(src.amount) > 0) || Number(row.amount) !== -Number(src.amount)) fail('Chứng từ gốc không còn phù hợp.');
        if (kind === 'finance' && src.obligationId) {
          const ob = await tx.obligation.findUnique({ where: { id: src.obligationId } });
          if (!ob || Number(ob.settledAmount) < Number(src.amount)) fail('Công nợ không khớp giao dịch gốc.');
          await tx.obligation.update({ where: { id: ob.id }, data: { settledAmount: centsToDecimal(dec(String(ob.settledAmount)) - dec(String(src.amount))), status: 'open' } });
        }
      }
      const data: any = { status: approved ? 'posted' : 'rejected', reviewedBy: u.entityId, reviewedAt: new Date() };
      if (!approved && row.reversalOf) data.reversalOf = null;
      await t.update({ where: { id }, data }); await this.audit.log(u, 'update', KINDS[kind], id, 'Duyệt thu chi', { ...data, review_note: note });
    });
    return { message: 'Đã lưu nghiệp vụ.' };
  }

  async addCategory(u: AuthUser, b: Record<string, any>) {
    this.module(u, 'finance', true);
    await withNamedLock(this.prisma, 'business-ledger', async (tx) => {
      await this.consume(tx, b);
      const cats = { ...(await this.categories()) }, label = text(b, 'label', true, 100); let key = slug(label); if (!key) key = 'danh-muc-' + randomBytes(4).toString('hex');
      const dir = text(b, 'direction', true, 10);
      if (!key || cats[key] || !['income', 'expense'].includes(dir)) fail('Mã danh mục đã có hoặc loại không hợp lệ.');
      cats[key] = { label, direction: dir }; await this.settings.set(u, 'dtlx_finance_categories', cats);
    });
    return { message: 'Đã lưu nghiệp vụ.' };
  }

  async bankImport(u: AuthUser, b: Record<string, any>, files: Express.Multer.File[]) {
    this.module(u, 'finance', true);
    const n = await withNamedLock(this.prisma, 'business-ledger', async (tx) => {
      await this.consume(tx, b);
      const account = text(b, 'bank_account', true, 100), f = files.find((x) => x.fieldname === 'statement');
      if (!f || f.size > 5 * 1024 * 1024) fail('CSV đối soát không hợp lệ hoặc vượt 5 MB.');
      const p = parseStatement(f!.buffer); if (!p.ok) fail(p.error);
      let count = 0;
      for (const r of (p as any).rows as string[][]) {
        const ref = text({ ref: r[0] }, 'ref', true, 100), date = r[1]; if (!isDate(date)) fail('Ngày không hợp lệ: date.');
        if (!(date <= nowVN().date && ['income', 'expense'].includes(r[3]))) fail('Ngày/loại giao dịch ngân hàng không hợp lệ.');
        const amount = centsToDecimal(dec(r[2], true)), ex = await tx.bankTransaction.findFirst({ where: { bankAccount: account, reference: ref, direction: r[3] } });
        if (ex) { if (centsToDecimal(dec(String(ex.amount))) !== amount || dbToDate(ex.transactionDate) !== date) fail('Mã giao dịch trùng nhưng số tiền/ngày khác; không ghi đè.'); continue; }
        await tx.bankTransaction.create({ data: { bankAccount: account, reference: ref, transactionDate: dateToDb(date), amount, direction: r[3], counterparty: sanitizeText(r[4]) } }); count++;
      }
      return count;
    });
    return { count: n, message: 'Đã lưu nghiệp vụ.' };
  }

  async bankMatch(u: AuthUser, b: Record<string, any>) {
    this.module(u, 'finance', true);
    await withNamedLock(this.prisma, 'business-ledger', async (tx) => {
      await this.consume(tx, b);
      const bid = idIn(b, 'bank_id', false), r = bid ? await tx.bankTransaction.findUnique({ where: { id: bid } }) : null;
      if (!r || r.status !== 'unmatched') fail('Giao dịch ngân hàng đã đối soát.');
      const kind = text(b, 'ledger_kind', true, 20), lid = idIn(b, 'ledger_id', false);
      if (!['tuition', 'finance', 'vehicle'].includes(kind)) fail('Sổ đối soát không hợp lệ.');
      let row: any = null;
      if (kind === 'tuition') { if (!canAccess(u, 'hoc-phi')) fail('Bạn không có quyền thực hiện nghiệp vụ này.'); row = lid ? await tx.payment.findUnique({ where: { id: lid } }) : null; }
      else { if (kind === 'vehicle' && !canAccess(u, 'chi-phi-xe')) fail('Bạn không có quyền thực hiện nghiệp vụ này.'); row = lid ? await (kind === 'finance' ? tx.financeEntry : tx.vehicleCost).findFirst({ where: { id: lid, status: 'posted' } }) : null; }
      if (!row || row.method !== 'Chuyển khoản') fail('Chứng từ chưa ghi nhận hoặc không phải chuyển khoản.');
      const value = kind === 'finance' && row.cashAmount !== null ? Number(row.cashAmount) : Number(row.amount), positiveIncome = kind === 'tuition' || (kind === 'finance' && row.direction === 'income');
      const direction = (value > 0) === positiveIncome ? 'income' : 'expense';
      if (!(value !== 0 && direction === r.direction && Math.round(Math.abs(value) * 100) === dec(String(r.amount)))) fail('Loại hoặc số tiền chứng từ không khớp sao kê.');
      if (await tx.bankTransaction.findFirst({ where: { matchedKind: kind, matchedId: lid } })) fail('Chứng từ đã ghép với giao dịch ngân hàng khác.');
      await tx.bankTransaction.update({ where: { id: bid }, data: { status: 'matched', matchedKind: kind, matchedId: lid, reviewedBy: u.entityId, reviewNote: text(b, 'review_note', true, 3000), reviewedAt: new Date() } });
      await this.audit.log(u, 'update', 'thu-chi', bid, 'Đối soát ngân hàng', { ledger: kind, id: lid });
    });
    return { message: 'Đã lưu nghiệp vụ.' };
  }

  /* ---------------- bảo dưỡng xe ---------------- */
  async maintenance(u: AuthUser) {
    if (!canAccess(u, 'bao-duong-xe')) throw new ForbiddenException('Bạn không có quyền truy cập mục này.');
    const vs = new Map((await this.prisma.vehicle.findMany({ select: { id: true, plateNumber: true, name: true } })).map((v) => [v.id, xeLabel(v)]));
    const rows = await this.prisma.vehicleMaintenance.findMany({ orderBy: [{ dueDate: 'asc' }, { id: 'desc' }] });
    return { token: await this.token(u), admin: isAdmin(u), today: nowVN().date, vehicles: [...vs].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)), rows: rows.map((r) => ({ vehicle: vs.get(r.vehicleId) ?? '', type: `#${r.id} ${r.maintenanceType}`, status: r.status, due: dbToDate(r.dueDate) || '—', km: Number(r.dueOdometer) || '—', note: r.note ?? '' })) };
  }
  async maintenanceCreate(u: AuthUser, b: Record<string, any>) {
    if (!canAccess(u, 'bao-duong-xe')) fail('Bạn không có quyền thực hiện nghiệp vụ này.');
    await withNamedLock(this.prisma, 'business-ledger', async (tx) => {
      await this.consume(tx, b);
      const vid = idIn(b, 'vehicle_id', false); if (!vid || !(await tx.vehicle.findUnique({ where: { id: vid } }))) fail('Mã đối tượng không hợp lệ: vehicle_id');
      const type = text(b, 'maintenance_type', true, 100), due = String(b.due_date ?? ''), last = String(b.last_date ?? '');
      if ((due && !isDate(due)) || (last && !isDate(last))) fail('Ngày không hợp lệ.');
      if (!due && !b.due_odometer) fail('Cần hạn ngày hoặc mốc km.');
      const km = dec(String(b.due_odometer ?? '') === '' ? '0' : b.due_odometer);
      await tx.vehicleMaintenance.create({ data: { vehicleId: vid, maintenanceType: type, dueDate: due ? dateToDb(due) : null, dueOdometer: centsToDecimal(km), lastDate: last ? dateToDb(last) : null, status: 'planned', note: sanitizeTextarea(b.note) || null, createdBy: u.entityId } });
    });
    return { message: 'Đã thêm lịch bảo dưỡng.' };
  }
  async maintenanceComplete(u: AuthUser, b: Record<string, any>) {
    if (!canAccess(u, 'bao-duong-xe') || !isAdmin(u)) fail('Bạn không có quyền thực hiện nghiệp vụ này.');
    await withNamedLock(this.prisma, 'business-ledger', async (tx) => {
      await this.consume(tx, b);
      const id = idIn(b, 'maintenance_id', false), r = id ? await tx.vehicleMaintenance.findUnique({ where: { id } }) : null; if (!r || r.status !== 'planned') fail('Lịch bảo dưỡng đã xử lý.');
      const date = String(b.completed_date ?? ''); if (!isDate(date) || date > nowVN().date) fail('Ngày hoàn tất không hợp lệ.');
      const cost = idIn(b, 'cost_id', false);
      if (cost) { const c = await tx.vehicleCost.findUnique({ where: { id: cost } }); if (!c || c.status !== 'posted' || c.vehicleId !== r!.vehicleId || !(Number(c.amount) > 0)) fail('Chứng từ chi xe không hợp lệ.'); }
      await tx.vehicleMaintenance.update({ where: { id }, data: { status: 'completed', lastDate: dateToDb(date), note: `${r!.note ?? ''}; Hoàn tất: ${text(b, 'note', true, 1000)}; Chi phí #${cost}` } });
    });
    return { message: 'Đã lưu nghiệp vụ.' };
  }
}

@Controller('ledger')
@StaffOnly()
export class LedgerController {
  constructor(private s: LedgerService) {}
  private k(v: string): Kind { return v === 'vehicle' ? 'vehicle' : 'finance'; }
  @Get('view') view(@CurrentUser() u: AuthUser, @Query('kind') kind: string, @Query('from') from?: string, @Query('to') to?: string) { return this.s.view(u, this.k(kind), { from, to }); }
  @Post('create') @UseInterceptors(AnyFilesInterceptor({ limits: { fileSize: 15 * 1024 * 1024 } })) create(@CurrentUser() u: AuthUser, @Body() b: any, @UploadedFiles() f: Express.Multer.File[]) { return this.s.create(u, this.k(b.kind), b, f ?? []); }
  @Post('reverse') reverse(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.reverse(u, this.k(b.kind), b); }
  @Post('review') review(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.review(u, this.k(b.kind), b); }
  @Post('category') category(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.addCategory(u, b); }
  @Post('bank-import') @UseInterceptors(AnyFilesInterceptor({ limits: { fileSize: 6 * 1024 * 1024 } })) bankImport(@CurrentUser() u: AuthUser, @Body() b: any, @UploadedFiles() f: Express.Multer.File[]) { return this.s.bankImport(u, b, f ?? []); }
  @Post('bank-match') bankMatch(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.bankMatch(u, b); }
  @Get('maintenance') maintenance(@CurrentUser() u: AuthUser) { return this.s.maintenance(u); }
  @Post('maintenance') maintenanceCreate(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.maintenanceCreate(u, b); }
  @Post('maintenance-complete') maintenanceComplete(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.maintenanceComplete(u, b); }
}
