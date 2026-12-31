import { BadRequestException, Body, Controller, Get, Injectable, NotFoundException, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { Prisma } from '@prisma/client';
import { getRequestContext } from '../common/request-context';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../common/audit.service';
import { ScopeService } from '../common/scope.service';
import { NotifyService } from '../common/notify.service';
import { Access, CurrentUser, StaffOnly } from '../auth/decorators';
import { AuthUser, canAccess, isAdmin } from '../auth/access';
import { dateToDb, dbToDate, isDate, nowVN } from '../common/time';
import { withNamedLock } from '../common/lock';
import { sanitizeText } from '../common/fee-schedule';
import { paidAmount } from '../common/student-rules';
import { toCents } from '../common/person';
import { EXTRA_FEE_TYPES } from '../common/extra-fees';
import { PAY_METHODS, fmt, paymentAllocation, paymentOptions, paymentQuote, receiptCode } from '../common/payment';
import { scheduleBalance } from '../common/fee-schedule';
import { moneyToWords } from '../common/money-words';
import { hoSoThuIds } from '../common/ho-so-thu';

const fail = (m: string): never => { throw new BadRequestException(m); };
const dataOf = (s: any): Record<string, any> => (s?.data && typeof s.data === 'object' && !Array.isArray(s.data) ? { ...s.data } : {});
const LIMIT = 20;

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

  /** Danh sách công nợ + lịch sử thu gộp phụ phí. Nạp trước một lần tổng đã thu / ngày thu gần nhất / công nợ phụ phí; lọc, sắp xếp, phân trang ở máy chủ. */
  async list(u: AuthUser, q: Record<string, string | undefined>) {
    const today = nowVN().date, where = await this.visibleWhere(u);
    const students = await this.prisma.student.findMany({ where, orderBy: { id: 'desc' }, include: { class: { select: { id: true, name: true } } } });
    const sums = await this.prisma.payment.groupBy({ by: ['studentId'], where: Object.keys(where).length ? { student: where } : {}, _sum: { amount: true }, _count: { _all: true }, _max: { paidDate: true } });
    const byStudent = new Map(sums.map((r) => [r.studentId, r]));
    const obIds: number[] = [];
    for (const s of students) for (const f of Array.isArray(dataOf(s).extra_fees) ? dataOf(s).extra_fees : []) if (f?.id) obIds.push(Number(f.id));
    const obs = new Map((obIds.length ? await this.prisma.obligation.findMany({ where: { id: { in: obIds }, direction: 'income', status: 'open' } }) : []).map((o) => [o.id, o]));
    const dayDiff = (a: string, b: string) => Math.round((Date.parse(a) - Date.parse(b)) / 86400000);

    type Row = { id: number; name: string; code: string; phone: string; license: string; classId: number; className: string; total: number; paid: number; debt: number; overdue: number; lateDays: number; status: string; nextDue: string; nextAmount: number; lastPaid: string; extraDebt: number; sort: number };
    const rows: Row[] = [];
    for (const s of students) {
      const agg = byStudent.get(s.id), d = dataOf(s);
      const total = Number(s.tuitionTotal), paid = paidAmount(d.openingPaid, Number(agg?._sum.amount ?? 0), agg?._count._all ?? 0, d.paidLegacy), debt = Math.max(0, total - paid);
      let extraDebt = 0;
      for (const f of Array.isArray(d.extra_fees) ? d.extra_fees : []) { const o = obs.get(Number(f?.id)); if (o) extraDebt += Math.max(0, Number(o.amount) - Number(o.settledAmount)); }
      if (debt <= 0 && extraDebt <= 0) continue;
      const sched = scheduleBalance(Array.isArray(s.feeSchedule) ? (s.feeSchedule as any) : [], paid, today).filter((r) => r.remaining > 0);
      const late = sched.filter((r) => r.overdue), dated = sched.filter((r) => r.date && !r.overdue), undated = sched.filter((r) => !r.date);
      let status = 'extra', nextDue = '', nextAmount = 0, lateDays = 0, overdue = 0;
      if (debt > 0) {
        if (late.length) { status = 'overdue'; overdue = late.reduce((a, r) => a + r.remaining, 0); lateDays = Math.max(...late.map((r) => dayDiff(today, r.date))); nextDue = late[0].date; nextAmount = late[0].remaining; }
        else if (dated.length) { nextDue = dated[0].date; nextAmount = dated[0].remaining; status = dayDiff(nextDue, today) <= 7 ? 'soon' : 'later'; }
        else if (undated.length) { status = 'undated'; nextAmount = undated[0].remaining; }
        else status = 'noschedule';
      }
      rows.push({ id: s.id, name: s.fullName, code: s.profileCode ?? '', phone: s.phone ?? '', license: s.licenseClass ?? '', classId: s.classId ?? 0, className: s.class?.name ?? '', total, paid, debt, overdue, lateDays, status, nextDue, nextAmount, lastPaid: dbToDate(agg?._max.paidDate ?? null), extraDebt, sort: s.id });
    }
    const thuIds = await hoSoThuIds(this.prisma), thuSet = new Set(thuIds), real = rows.filter((r) => !thuSet.has(r.id)), monthStart = today.slice(0, 8) + '01', monthSum = await this.prisma.payment.aggregate({ where: { paidDate: { gte: dateToDb(monthStart), lte: dateToDb(today) }, ...(Object.keys(where).length ? { student: where } : {}), ...(thuIds.length ? { studentId: { notIn: thuIds } } : {}) }, _sum: { amount: true } });
    const summary = { count: real.length, debt: real.reduce((a, r) => a + r.debt, 0), overdueCount: real.filter((r) => r.status === 'overdue').length, extraDebt: real.reduce((a, r) => a + r.extraDebt, 0), monthPaid: Number(monthSum._sum.amount ?? 0) };

    // --- bộ lọc danh sách nợ ---
    const text = sanitizeText(q.q ?? '').toLowerCase(), hang = String(q.hang ?? '').toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean),   // chọn nhiều hạng: B,C,D
       lop = parseInt(String(q.lop ?? '0'), 10) || 0, han = String(q.han ?? ''), minDebt = Math.max(0, Number(q.tu) || 0), sx = String(q.sx ?? 'debt');
    const cccd = new Map(students.map((s) => [s.id, s.cccd ?? '']));
    const list = rows.filter((r) => (!text || [r.name, r.code, r.phone, cccd.get(r.id) ?? ''].some((x) => x.toLowerCase().includes(text)))
      && (!hang.length || hang.includes(String(r.license ?? '').toUpperCase())) && (!lop || r.classId === lop) && (!han || r.status === han) && (!minDebt || r.debt >= minDebt));
    list.sort(sx === 'late' ? (a, b) => b.lateDays - a.lateDays || b.debt - a.debt : sx === 'name' ? (a, b) => a.name.localeCompare(b.name, 'vi') : sx === 'newest' ? (a, b) => b.sort - a.sort : (a, b) => b.debt - a.debt);
    const dPage = Math.max(1, parseInt(String(q.pg ?? '1'), 10) || 1), debts = list.slice((dPage - 1) * LIMIT, dPage * LIMIT);

    // --- lịch sử thu: UNION phiếu thu học phí + bút toán thu phụ phí, lọc/phân trang/tổng bằng SQL ---
    const search = sanitizeText(q.s ?? ''), hPage = Math.max(1, parseInt(String(q.paged ?? '1'), 10) || 1);
    const from = isDate(String(q.tu_ngay ?? '')) ? String(q.tu_ngay) : '', to = isDate(String(q.den_ngay ?? '')) ? String(q.den_ngay) : '';
    const method = PAY_METHODS.includes(String(q.ht ?? '')) ? String(q.ht) : '', loai = ['tuition', 'extra'].includes(String(q.loai ?? '')) ? String(q.loai) : '', collector = parseInt(String(q.nguoi ?? '0'), 10) || 0;
    const vis = await this.scope.visibleClassIds(u);
    const cond: Prisma.Sql[] = [];
    if (search) { const like = `%${search.replace(/[\\%_]/g, '\\$&')}%`; cond.push(Prisma.sql`(u.code LIKE ${like} OR s.full_name LIKE ${like} OR s.profile_code LIKE ${like} OR s.phone LIKE ${like} OR (u.kind = 'extra' AND u.note LIKE ${like}))`); }
    if (from) cond.push(Prisma.sql`u.d >= ${from}`);
    if (to) cond.push(Prisma.sql`u.d <= ${to}`);
    if (method) cond.push(Prisma.sql`u.method = ${method}`);
    if (loai) cond.push(Prisma.sql`u.kind = ${loai}`);
    if (collector) cond.push(Prisma.sql`u.cid = ${collector}`);
    const bs = getRequestContext()?.branch; if (bs?.ids) cond.push(Prisma.sql`s.branch_id IN (${Prisma.join(bs.ids)})`);
    if (vis !== null) cond.push(vis.length ? Prisma.sql`s.class_id IN (${Prisma.join(vis)})` : Prisma.sql`1 = 0`);
    const whereSql = cond.length ? Prisma.sql`WHERE ${Prisma.join(cond, ' AND ')}` : Prisma.empty;
    const base = Prisma.sql`FROM (
      SELECT 'tuition' AS kind, p.id AS id, p.receipt_code AS code, p.paid_date AS d, p.student_id AS sid, p.amount AS amount, p.method AS method, p.collector_id AS cid, COALESCE(JSON_UNQUOTE(JSON_EXTRACT(p.data, '$.note')), '') AS note, COALESCE(JSON_UNQUOTE(JSON_EXTRACT(p.data, '$.payment_allocation[0].installment')), '') AS inst FROM payments p
      UNION ALL
      SELECT 'extra', e.id, COALESCE(e.voucher_no, CONCAT('PK-', e.id)), e.entry_date, CAST(SUBSTRING_INDEX(SUBSTRING_INDEX(SUBSTRING_INDEX(e.note, '#', 2), '#', -1), ' ', 1) AS UNSIGNED), e.amount, e.method, e.created_by, e.note, '' FROM finance_entries e
      WHERE e.obligation_id > 0 AND e.direction = 'income' AND e.status = 'posted' AND e.note LIKE 'Hồ sơ #%'
    ) u JOIN students s ON s.id = u.sid LEFT JOIN staff st ON st.id = u.cid LEFT JOIN classes c ON c.id = s.class_id ${whereSql}`;
    const [[cnt], hist] = await Promise.all([
      this.prisma.$queryRaw<{ n: bigint; t: any }[]>(Prisma.sql`SELECT COUNT(*) AS n, COALESCE(SUM(u.amount), 0) AS t ${base}`),
      this.prisma.$queryRaw<any[]>(Prisma.sql`SELECT u.kind, u.id, u.code, u.d, u.sid, u.amount, u.method, u.note, u.inst, s.full_name AS sname, s.profile_code AS scode, s.phone AS sphone, s.license_class AS slicense, c.name AS cname, st.full_name AS collector ${base} ORDER BY u.d DESC, u.id DESC, u.kind LIMIT ${LIMIT} OFFSET ${(hPage - 1) * LIMIT}`),
    ]);
    const collectors = await this.prisma.staff.findMany({ where: { role: { in: ['admin', 'sap_lich'] } }, select: { id: true, fullName: true }, orderBy: { fullName: 'asc' } });
    const classes = [...new Map(students.filter((s) => s.class).map((s) => [s.class!.id, s.class!.name])).entries()].map(([id, name]) => ({ id, name }));
    return {
      summary, debts: debts.map((r) => ({ ...r, extra: r.extraDebt })), debtTotal: list.length, debtPage: dPage, debtLimit: LIMIT, classes, collectors: collectors.map((c) => ({ id: c.id, name: c.fullName })),
      total: Number(cnt.n), sum: Number(cnt.t), page: hPage, limit: LIMIT, search,
      receipts: hist.map((h) => ({ id: Number(h.id), kind: h.kind, code: h.code, date: dbToDate(h.d), student: h.sname, studentId: Number(h.sid), studentCode: h.scode ?? '', phone: h.sphone ?? '', license: h.slicense ?? '', className: h.cname ?? '', amount: Number(h.amount), method: h.method ?? '', collector: h.collector ?? '', content: h.kind === 'extra' ? String(h.note ?? '').replace(/^Hồ sơ #\d+ — /, '') : ['Học phí' + (h.inst ? ` — đợt ${h.inst}` : ''), h.note].filter(Boolean).join(' — ') })),
    };
  }

  async form(u: AuthUser, studentId: number) {
    const today = nowVN().date, where = await this.visibleWhere(u);
    const students = await this.prisma.student.findMany({ where, orderBy: { fullName: 'asc' } });
    const options: Record<string, [string, any][]> = {};
    for (const s of students) options[s.id] = await this.optionsFor(this.prisma, s, today);
    return { token: await this.token(u), today, selected: students.some((s) => s.id === studentId) ? studentId : 0, students: students.map((s) => ({ id: s.id, name: s.fullName, phone: s.phone ?? '', code: s.profileCode ?? '', hang: s.licenseClass ?? '' })), options };
  }

  async receipt(u: AuthUser, id: number) {
    const p = await this.prisma.payment.findUnique({ where: { id }, include: { student: { select: { fullName: true, classId: true, address: true, licenseClass: true } }, collector: { select: { fullName: true } } } });
    if (!p || !(await this.scope.canSeeClass(u, p.student.classId))) throw new NotFoundException('Không tìm thấy phiếu thu.');
    const d = dataOf(p);
    const allocation = Array.isArray(d.payment_allocation) ? d.payment_allocation : [];
    const installments = allocation.map((a: any) => Math.trunc(Number(a?.installment)) || 0).filter((n: number) => n > 0);
    return { code: p.receiptCode, student: p.student.fullName, address: p.student.address ?? '', licenseClass: p.student.licenseClass ?? '', date: dbToDate(p.paidDate), amount: Number(p.amount), note: d.note ?? '', method: p.method ?? '', collector: p.collector?.fullName ?? '', allocation, installments, kind: 'tuition', words: moneyToWords(Number(p.amount)) };
  }

  /** Phiếu thu khoản phí khác (phụ phí): đọc từ bút toán thu của sổ thu chi, gắn với học viên qua mô tả "Hồ sơ #<id> — <loại> — <ghi chú>". */
  async extraReceipt(u: AuthUser, entryId: number) {
    const e = await this.prisma.financeEntry.findUnique({ where: { id: entryId } });
    const m = e && e.obligationId > 0 && e.direction === 'income' && e.status === 'posted' ? /^Hồ sơ #(\d+) — ([^—]+?)(?: — ([\s\S]*))?$/.exec(e.note ?? '') : null;
    const s = m ? await this.prisma.student.findUnique({ where: { id: Number(m[1]) }, select: { fullName: true, classId: true, address: true, licenseClass: true } }) : null;
    if (!e || !m || !s || !(await this.scope.canSeeClass(u, s.classId))) throw new NotFoundException('Không tìm thấy phiếu thu.');
    const collector = e.createdBy ? await this.prisma.staff.findUnique({ where: { id: e.createdBy }, select: { fullName: true } }) : null;
    return { code: e.voucherNo ?? `PK-${e.id}`, student: s.fullName, address: s.address ?? '', licenseClass: s.licenseClass ?? '', date: dbToDate(e.entryDate), amount: Number(e.amount), note: [m[2].trim(), (m[3] ?? '').trim()].filter(Boolean).join(' — '), feeType: m[2].trim(), method: e.method ?? '', collector: collector?.fullName ?? '', allocation: [], installments: [], kind: 'extra', words: moneyToWords(Number(e.amount)) };
  }

  /** Nhắc nợ thủ công một học viên: thông báo trong hệ thống + Zalo/Thư điện tử/SMS theo Cài đặt thông báo. */
  async remind(u: AuthUser, studentId: number) {
    const where = await this.visibleWhere(u);
    const s = await this.prisma.student.findFirst({ where: { id: studentId, ...where } });
    if (!s) throw new NotFoundException('Không tìm thấy học viên hoặc ngoài phạm vi của bạn.');
    const today = nowVN().date, paid = await this.paidOf(this.prisma, s), debt = Math.max(0, Number(s.tuitionTotal) - paid);
    if (debt <= 0) fail('Học viên này không còn nợ học phí.');
    const next = scheduleBalance(Array.isArray(s.feeSchedule) ? (s.feeSchedule as any) : [], paid, today).find((r) => r.remaining > 0 && r.date);
    const late = next && next.date < today;
    const body = `Học viên ${s.fullName}${s.profileCode ? ' (' + s.profileCode + ')' : ''} còn nợ ${fmt(debt)} VNĐ học phí.${next ? ` ${late ? 'Khoản quá hạn' : 'Khoản gần nhất'}: ${fmt(next.remaining)} VNĐ, hạn ${next.date.slice(8, 10)}/${next.date.slice(5, 7)}/${next.date.slice(0, 4)}.` : ''} Vui lòng đóng học phí hoặc liên hệ trung tâm để được hỗ trợ.`;
    await this.notify.send('hoc_vien', s.id, 'debt', 'Nhắc học phí còn thiếu', body, `debt-manual-${s.id}-${Date.now()}`);
    await this.audit.log(u, 'create', 'hoc-phi', s.id, 'Nhắc nợ thủ công: ' + s.fullName);
    return { message: `Đã gửi nhắc nợ ${fmt(debt)} VNĐ cho ${s.fullName} (thông báo trong hệ thống; Zalo / Thư điện tử / SMS nếu đã bật trong Cài đặt thông báo và hồ sơ có số điện thoại / email).` };
  }

  /** Xóa phiếu thu nhập sai (chỉ quản trị): chỉ phiếu dương, chưa có chứng từ điều chỉnh đi kèm; lưu bản sao vào lịch sử thay đổi trước. Đã thu và công nợ tự tính lại như chưa lập phiếu. */
  async preDelete(u: AuthUser, id: number) {
    if (!isAdmin(u)) throw new BadRequestException('Chỉ quản trị viên được xóa phiếu thu.');
    const p = await this.prisma.payment.findUnique({ where: { id }, include: { student: true } });
    if (!p) throw new NotFoundException('Không tìm thấy phiếu thu.');
    const reasons: string[] = [];
    if (Number(p.amount) <= 0) reasons.push('Chứng từ điều chỉnh/hoàn tiền (số âm) không xóa được.');
    const adj = (await this.prisma.payment.findMany({ where: { studentId: p.studentId, amount: { lt: 0 } } })).filter((x) => String((x.data as any)?.note ?? '').includes(p.receiptCode) || (x.data as any)?.original_receipt === p.receiptCode);
    if (adj.length) reasons.push(`Phiếu đã có chứng từ điều chỉnh đi kèm (${adj.map((x) => x.receiptCode).join(', ')}).`);
    const paid = await this.paidOf(this.prisma, p.student);
    return { id: p.id, code: p.receiptCode, student: p.student.fullName, amount: Number(p.amount), date: dbToDate(p.paidDate), method: p.method ?? '', reasons, paid, debtAfter: Math.max(0, Number(p.student.tuitionTotal) - (paid - Number(p.amount))) };
  }

  async deleteReceipt(u: AuthUser, id: number, b: any) {
    if (String(b?.confirm ?? '') !== '1') fail('Cần tick xác nhận trước khi xóa phiếu thu.');
    return withNamedLock(this.prisma, 'student-save', async (tx: any) => {
      const p0 = await tx.payment.findUnique({ where: { id }, select: { studentId: true } });
      if (!p0) throw new NotFoundException('Không tìm thấy phiếu thu.');
      const lock = `dtlx-payment-student-${p0.studentId}`;
      if (Number((await tx.$queryRaw`SELECT GET_LOCK(${lock}, 5) AS l`)[0]?.l) !== 1) fail('Hệ thống đang xử lý thao tác khác. Vui lòng thử lại.');
      try {
        const info = await this.preDeleteWith(tx, u, id);
        if (info.reasons.length) fail(info.reasons.join(' '));
        const p = await tx.payment.findUnique({ where: { id } });
        await this.audit.log(u, 'delete', 'hoc-phi', id, p.receiptCode, { payment: p, student_id: p.studentId, reason: sanitizeText(b?.reason) });
        await tx.payment.delete({ where: { id } });
        const s = await tx.student.findUnique({ where: { id: p.studentId } });
        const paid = await this.paidOf(tx, s), debt = Math.max(0, Number(s.tuitionTotal) - paid);
        return { message: `Đã xóa phiếu thu ${p.receiptCode} (${fmt(Number(p.amount))} VNĐ) của ${s.fullName}. Đã thu còn ${fmt(paid)} VNĐ; công nợ còn ${fmt(debt)} VNĐ.`, paid, debt };
      } finally { await tx.$queryRaw`SELECT RELEASE_LOCK(${lock}) AS l`; }
    });
  }
  private async preDeleteWith(tx: any, u: AuthUser, id: number) {
    const p = await tx.payment.findUnique({ where: { id }, include: { student: true } });
    const reasons: string[] = [];
    if (!isAdmin(u)) reasons.push('Chỉ quản trị viên được xóa phiếu thu.');
    if (Number(p.amount) <= 0) reasons.push('Chứng từ điều chỉnh/hoàn tiền (số âm) không xóa được.');
    const adj = (await tx.payment.findMany({ where: { studentId: p.studentId, amount: { lt: 0 } } })).filter((x: any) => String(x.data?.note ?? '').includes(p.receiptCode) || x.data?.original_receipt === p.receiptCode);
    if (adj.length) reasons.push(`Phiếu đã có chứng từ điều chỉnh đi kèm (${adj.map((x: any) => x.receiptCode).join(', ')}).`);
    return { reasons };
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
          return { message: 'Đã thu khoản phí khác; chứng từ nằm tại Thu / chi.', entryId: entry.id };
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
  @Get('extra-receipt/:id') extraReceipt(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.extraReceipt(u, id); }
  @Get('delete-preview/:id') preDelete(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.preDelete(u, id); }
  @Post('delete-receipt/:id') deleteReceipt(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.s.deleteReceipt(u, id, b); }
  @Post('remind/:id') remind(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.remind(u, id); }
  @Post('collect') collect(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.collect(u, b); }
}
