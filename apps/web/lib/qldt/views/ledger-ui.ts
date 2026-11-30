/** Màn Thu chi / Chi phí xe (biz_finance_ui) + Bảo dưỡng xe – port của business-ui.php, views/thu-chi.php, chi-phi-xe.php, bao-duong-xe.php. */
import { esc, numberFormat, url } from '../html';
import { Ctx, api, apiForm } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import { bizForm, bizTable, Options } from './biz';
import type { View } from '../router';

const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store' } });
const STATUS: Record<string, string> = { posted: 'Đã ghi nhận', pending: 'Chờ duyệt', rejected: 'Từ chối' };
const METHODS: Options = [['Tiền mặt', 'Tiền mặt'], ['Chuyển khoản', 'Chuyển khoản'], ['Thẻ/POS', 'Thẻ/POS']];
const DECISION: Options = [['approve', 'Duyệt'], ['reject', 'Từ chối']];
const sel = (rows: { id: number; name: string }[]): Options => [['', '— Chọn —'], ...rows.map((r): [string, string] => [String(r.id), r.name])];

function common(d: any): Record<string, any> {
  return { amount: { label: 'Số tiền VNĐ', type: 'number', required: true }, entry_date: { label: 'Ngày', type: 'date', required: true, value: d.today }, class_id: { label: 'Phân bổ cho lớp (để trống nếu chi chung)', type: 'select', options: sel(d.classes) },
    counterparty: { label: 'Người nộp / nhận', type: 'text', required: true }, method: { label: 'Phương thức', type: 'select', required: true, options: METHODS }, voucher_no: { label: 'Số chứng từ / mã đối soát', type: 'text', required: true }, attachment: { label: 'Hóa đơn / chứng từ', type: 'file' }, note: { label: 'Nội dung', type: 'textarea' } };
}

function summary(d: any): string {
  const t = d.totals;
  return `<div class="dtlx-qldt-card"><h2>Thu chi từ ${esc(d.from)} đến ${esc(d.to)}</h2><form method="get" class="dtlx-qldt-form"><div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>Từ ngày</label><input type="date" name="from" required value="${esc(d.from)}"></div><div class="dtlx-qldt-field"><label>Đến ngày</label><input type="date" name="to" required value="${esc(d.to)}"></div></div><button class="dtlx-qldt-btn dtlx-qldt-btn-primary inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]">Xem báo cáo</button></form><div class="grid [grid-template-columns:repeat(auto-fit,_minmax(180px,_1fr))] gap-[16px] mb-[26px] max-[1100px]:[grid-template-columns:repeat(2,_minmax(0,1fr))] max-[560px]:[grid-template-columns:1fr] max-[560px]:gap-[10px]">${[['income', 'Tổng thu'], ['expense', 'Tổng chi'], ['net', 'Chênh lệch thu chi']].map(([k, l]) => `<div class="[background:#fff] [border-radius:10px] [padding:18px_20px] [box-shadow:0_2px_10px_rgba(13,43,107,.06)] max-[560px]:[padding:15px_16px]"><div class="[font-size:26px] font-semibold [color:#0d2b6b]">${esc(numberFormat(t[k]))}</div><div class="[font-size:12px] [color:#666] [.dtlx-qldt-body_&]:[font-size:var(--fs-small)] [.dtlx-qldt-body_&]:[color:#4b5565] [font-size:13px] [color:#777] mt-[4px]">${l} (VNĐ)</div></div>`).join('')}</div><p>Thu học phí: ${esc(numberFormat(t.tuition))}; thu khác: ${esc(numberFormat(t.other_income))}; chi xe: ${esc(numberFormat(t.vehicle))}; chi khác: ${esc(numberFormat(t.other_expense))} VNĐ.</p><p>Chênh lệch tính theo tiền thực thu và chi phí đã ghi nhận trong kỳ. Đây chưa phải lợi nhuận kế toán; chưa tính khấu hao, chi phí chưa nhập và các khoản phải thu/phải trả.</p></div>`;
}

async function page(c: Ctx, kind: 'finance' | 'vehicle'): Promise<string | Response> {
  const slug = kind === 'finance' ? 'thu-chi' : 'chi-phi-xe';
  const r = await api<any>(c, '/ledger/view', { query: { kind, from: c.q.get('from') ?? undefined, to: c.q.get('to') ?? undefined } });
  if (r.status >= 400) return redirect(url(r.data?.message === 'Khoảng ngày không hợp lệ.' ? slug : 'dashboard', { msg: r.data?.message || 'Bạn không có quyền.', type: 'error' }));
  const d = r.data, csrf = c.me!.csrf;
  let h = layoutStart(c, slug, kind === 'finance' ? 'Thu chi' : 'Chi phí xe') + flash(c);
  if (kind === 'finance') h += summary(d);
  const fields: Record<string, any> = kind === 'finance'
    ? { category_key: { label: 'Danh mục', type: 'select', required: true, options: d.categories }, ...common(d) }
    : { vehicle_id: { label: 'Xe', type: 'select', required: true, options: sel(d.vehicles) }, cost_type: { label: 'Loại chi', type: 'select', required: true, options: ['Nhiên liệu', 'Bảo dưỡng', 'Sửa chữa', 'Kiểm định', 'Bảo hiểm', 'Khác'].map((x): [string, string] => [x, x]) }, odometer: { label: 'Km đồng hồ', type: 'number' }, quantity: { label: 'Số lít / số lượng', type: 'number' }, ...common(d) };
  h += bizForm(csrf, d.token, 'Ghi nhận ' + (kind === 'finance' ? 'thu khác / chi chung' : 'chi phí xe'), 'create', fields, 'Khoản mới ở trạng thái chờ duyệt. Học phí lấy từ phiếu thu; chi xe không nhập lại ở chi chung.', { kind });
  h += bizTable(['Mã', 'Ngày', 'Danh mục', 'Số tiền', 'Trạng thái', 'Đối tác', 'Lớp', 'Nội dung', 'Chứng từ'], (d.rows as any[]).map((x) => [x.id, x.date, x.category, numberFormat(x.amount), STATUS[x.status] ?? x.status, x.counterparty || '—', x.className, x.note, x.file ? { url: url('tep-ho-so', { id: x.file }), text: x.voucher || 'Xem chứng từ' } : x.voucher || 'Chưa đính kèm']));
  if (d.admin) h += bizForm(csrf, d.token, 'Duyệt chứng từ', 'review', { entry_id: { label: 'Mã giao dịch chờ duyệt', type: 'number', required: true }, decision: { label: 'Quyết định', type: 'select', required: true, options: DECISION }, review_note: { label: 'Ý kiến đối soát', type: 'textarea', required: true } }, '', { kind });
  h += bizForm(csrf, d.token, 'Điều chỉnh chứng từ ghi sai', 'reverse', { original_id: { label: 'Mã giao dịch gốc', type: 'number', required: true }, reverse_date: { label: 'Ngày điều chỉnh', type: 'date', required: true, value: d.today }, reason: { label: 'Lý do', type: 'textarea', required: true } }, 'Giữ bản gốc và lập đề nghị đảo toàn bộ; giao dịch đảo cũng cần duyệt.', { kind });
  if (kind === 'finance' && d.admin) {
    h += bizForm(csrf, d.token, 'Nhập sao kê CSV để đối soát', 'bank_import', { bank_account: { label: 'Ngân hàng / tài khoản nhận', type: 'text', required: true }, statement: { label: 'CSV sao kê', type: 'csv', required: true } }, 'Cột bắt buộc: reference,date,amount,direction,counterparty. direction là income hoặc expense. Nhập sao kê không tự tạo phiếu thu.');
    for (const [ledger, title] of [['tuition', 'Phiếu thu học phí'], ['finance', 'Thu chi chung'], ['vehicle', 'Chi phí xe']] as const)
      h += bizForm(csrf, d.token, 'Ghép sao kê: ' + title, 'bank_match', { bank_id: { label: 'Dòng sao kê', type: 'number', required: true }, ledger_id: { label: 'Chứng từ đã ghi nhận', type: 'select', required: true, options: [['', '— Chọn chứng từ —'], ...(d.ledgers[ledger] as [number, string][]).map(([i, l]): [string, string] => [String(i), l])] }, review_note: { label: 'Kết quả đối soát', type: 'textarea', required: true } }, '', { ledger_kind: ledger });
    h += bizTable(['Mã', 'Tài khoản', 'Mã giao dịch', 'Ngày', 'Số tiền', 'Loại', 'Trạng thái', 'Sổ ghép', 'Chứng từ'], d.bank);
    h += bizForm(csrf, d.token, 'Thêm danh mục chuẩn', 'category', { label: { label: 'Tên danh mục', type: 'text', required: true }, direction: { label: 'Loại', type: 'select', required: true, options: [['expense', 'Chi'], ['income', 'Thu']] } });
  }
  return h + layoutEnd();
}

/** POST chung của các biểu mẫu nghiệp vụ sổ: create/reverse/review/category/bank_*. */
async function post(c: Ctx, form: FormData, slug: string): Promise<Response> {
  const act = String(form.get('business_action') ?? ''), kind = String(form.get('kind') ?? 'finance');
  const back = (r: any, okMsg: string) => redirect(url(slug, r.status < 400 ? { msg: okMsg, type: 'success' } : { msg: r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.', type: 'error' }));
  const allowed = slug === 'thu-chi' ? ['create', 'reverse', 'review', 'category', 'bank_import', 'bank_match'] : ['create', 'reverse', 'review'];
  if (!allowed.includes(act) || (slug === 'chi-phi-xe' && kind !== 'vehicle') || (slug === 'thu-chi' && kind !== 'finance' && ['create', 'reverse', 'review'].includes(act))) return redirect(url(slug, { msg: 'Thao tác không thuộc màn hình này.', type: 'error' }));
  const path = { create: 'create', reverse: 'reverse', review: 'review', category: 'category', bank_import: 'bank-import', bank_match: 'bank-match' }[act]!;
  if (act === 'create' || act === 'bank_import') {
    const fd = new FormData(); for (const [k, v] of form.entries()) if (!['dtlx_qldt_csrf', 'business_action'].includes(k)) fd.append(k, v as any);
    return back(await apiForm<any>(c, '/ledger/' + path, fd), 'Đã gửi chứng từ chờ duyệt; chưa cộng vào số đã ghi nhận.');
  }
  const body: Record<string, string> = {}; for (const [k, v] of form.entries()) if (typeof v === 'string' && !['dtlx_qldt_csrf', 'business_action'].includes(k)) body[k] = v;
  const okMsg = act === 'reverse' ? 'Đã gửi chứng từ chờ duyệt; chưa cộng vào số đã ghi nhận.' : 'Đã lưu nghiệp vụ.';
  return back(await api<any>(c, '/ledger/' + path, { body }), okMsg);
}

export const thuChi: View = { get: (c) => page(c, 'finance'), post: (c, f) => post(c, f, 'thu-chi') };
export const chiPhiXe: View = { get: (c) => page(c, 'vehicle'), post: (c, f) => post(c, f, 'chi-phi-xe') };

/** Bảo dưỡng xe. */
export const baoDuongXe: View = {
  async get(c) {
    const r = await api<any>(c, '/ledger/maintenance');
    if (r.status >= 400) return redirect(url('dashboard', { msg: r.data?.message || 'Bạn không có quyền.', type: 'error' }));
    const d = r.data, csrf = c.me!.csrf;
    let h = layoutStart(c, 'bao-duong-xe', 'Bảo dưỡng xe') + flash(c);
    if (d.admin) h += bizForm(csrf, d.token, 'Xác nhận bảo dưỡng hoàn tất', 'maintenance_complete', { maintenance_id: { label: 'Mã lịch bảo dưỡng', type: 'number', required: true }, completed_date: { label: 'Ngày hoàn tất', type: 'date', required: true, value: d.today }, cost_id: { label: 'Mã chứng từ chi xe đã duyệt (nếu có)', type: 'number' }, note: { label: 'Nội dung hoàn tất', type: 'textarea', required: true } });
    h += `<div class="dtlx-qldt-card"><h2>Lập lịch bảo dưỡng</h2><form method="post" class="dtlx-qldt-form"><input type="hidden" name="dtlx_qldt_csrf" value="${esc(csrf)}"><input type="hidden" name="operation_token" value="${esc(d.token)}"><input type="hidden" name="business_action" value="maintenance_create"><div class="dtlx-qldt-field"><label>Xe *</label><select name="vehicle_id" required><option value="">— Chọn xe —</option>${(d.vehicles as any[]).map((v) => `<option value="${v.id}">${esc(v.name)}</option>`).join('')}</select></div><div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>Hạng mục *</label><input name="maintenance_type" required placeholder="VD: Thay dầu"></div><div class="dtlx-qldt-field"><label>Hạn bảo dưỡng</label><input type="date" name="due_date"></div></div><div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>Mốc km</label><input type="number" min="0" name="due_odometer"></div><div class="dtlx-qldt-field"><label>Lần bảo dưỡng gần nhất</label><input type="date" name="last_date"></div></div><div class="dtlx-qldt-field"><label>Ghi chú</label><textarea name="note"></textarea></div><button class="dtlx-qldt-btn dtlx-qldt-btn-primary inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]">Lưu lịch</button></form></div>`;
    h += '<div class="dtlx-qldt-card"><h2>Lịch bảo dưỡng</h2><div class="dtlx-qldt-table-wrap [background:#fff] [border-radius:10px] overflow-x-auto [box-shadow:0_2px_10px_rgba(13,43,107,.06)] [.dtlx-qldt-body_&]:max-w-[100%] [.dtlx-qldt-body_&]:mb-[20px] max-[768px]:[overflow:visible] max-[768px]:[background:transparent] max-[768px]:[box-shadow:none] max-[768px]:[border-radius:0] [&:has(>_.dtlx-qldt-doc-table)]:[overflow:visible] [&:has(>_.dtlx-qldt-doc-table)]:[border:0] [&:has(>_.dtlx-qldt-doc-table)]:[background:transparent]"><table class="dtlx-qldt-table"><thead><tr><th>Xe</th><th>Hạng mục</th><th>Hạn</th><th>Mốc km</th><th>Ghi chú</th></tr></thead><tbody>';
    const L: Record<string, string> = { planned: 'Đã lên lịch', completed: 'Hoàn tất' };
    for (const x of d.rows as any[]) h += `<tr><td>${esc(x.vehicle)}</td><td>${esc(x.type + ' — ' + (L[x.status] ?? x.status))}</td><td>${esc(x.due)}</td><td>${esc(x.km)}</td><td>${esc(x.note)}</td></tr>`;
    if (!d.rows.length) h += '<tr><td colspan="5">Chưa có lịch bảo dưỡng.</td></tr>';
    return h + '</tbody></table></div></div>' + layoutEnd();
  },
  async post(c, form) {
    const act = String(form.get('business_action') ?? ''), body: Record<string, string> = {};
    for (const [k, v] of form.entries()) if (typeof v === 'string' && !['dtlx_qldt_csrf', 'business_action'].includes(k)) body[k] = v;
    const path = act === 'maintenance_create' ? 'maintenance' : act === 'maintenance_complete' ? 'maintenance-complete' : '';
    if (!path) return redirect(url('bao-duong-xe', { msg: 'Thao tác không thuộc màn hình này.', type: 'error' }));
    const r = await api<any>(c, '/ledger/' + path, { body });
    return redirect(url('bao-duong-xe', r.status < 400 ? { msg: act === 'maintenance_create' ? 'Đã thêm lịch bảo dưỡng.' : 'Đã lưu nghiệp vụ.', type: 'success' } : { msg: r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.', type: 'error' }));
  },
};
