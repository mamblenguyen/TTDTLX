/** Bảng/nhãn dùng chung của business-ui.php (biz_label, biz_table). */
import { esc } from '../html';

const LABELS: Record<string, string> = { pending: 'Chờ duyệt', approved: 'Đã duyệt', applied: 'Đã áp dụng', rejected: 'Từ chối', withdrawn: 'Đã rút', infeasible: 'Không thể thực hiện', cancelled: 'Đã hủy', posted: 'Đã ghi nhận', planned: 'Đã lên lịch', completed: 'Hoàn tất', open: 'Chưa tất toán', closed: 'Đã đóng', matched: 'Đã đối soát', unmatched: 'Chưa đối soát', available: 'Nhận dạy', unavailable: 'Nghỉ / không nhận dạy', leave: 'Xin nghỉ', makeup: 'Học bù', reserve: 'Bảo lưu', booking: 'Đăng ký lịch học', reschedule: 'Đề nghị đổi lịch', payment: 'Thanh toán', income: 'Thu', expense: 'Chi', transfer: 'Chuyển lớp', resume: 'Học lại', withdraw: 'Chấm dứt', fee: 'Điều chỉnh học phí', refund: 'Hoàn tiền', license_handover: 'Bàn giao giấy phép', tuition: 'Học phí', finance: 'Thu chi', vehicle: 'Chi phí xe', rental: 'Thuê xe', ID: 'Mã', draft: 'Bản nháp', signed: 'Đã ký', reserved: 'Đã đặt', out: 'Đã giao xe', returned: 'Đã nhận lại xe', settled: 'Đã tất toán', schedule: 'Lịch dạy', valid: 'Hợp lệ', expired: 'Hết hạn', superseded: 'Đã thay thế' };
export const bizLabel = (v: unknown): string => (Object.prototype.hasOwnProperty.call(LABELS, String(v)) ? LABELS[String(v)] : String(v ?? ''));

export type Cell = string | number | { url: string; text: string };
export function bizTable(head: string[], rows: Cell[][]): string {
  return `<div class="dtlx-qldt-table-wrap [background:#fff] [border-radius:10px] overflow-x-auto [box-shadow:0_2px_10px_rgba(13,43,107,.06)] [.dtlx-qldt-body_&]:max-w-[100%] [.dtlx-qldt-body_&]:mb-[20px] max-[768px]:[overflow:visible] max-[768px]:[background:transparent] max-[768px]:[box-shadow:none] max-[768px]:[border-radius:0] [&:has(>_.dtlx-qldt-doc-table)]:[overflow:visible] [&:has(>_.dtlx-qldt-doc-table)]:[border:0] [&:has(>_.dtlx-qldt-doc-table)]:[background:transparent]"><table class="dtlx-qldt-table"><thead><tr>${head.map((v) => `<th>${esc(bizLabel(v))}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((v) => `<td>${typeof v === 'object' ? `<a class="inline-flex whitespace-nowrap items-center [padding:6px_10px] rounded-[6px] bg-[#eff6ff] text-[#1d4ed8] font-semibold" href="${esc(v.url)}">${esc(v.text)}</a>` : esc(bizLabel(v))}</td>`).join('')}</tr>`).join('')}${rows.length ? '' : `<tr><td colspan="${head.length}">Chưa có dữ liệu.</td></tr>`}</tbody></table></div>`;
}

/* ---- biz_field / biz_form (business-ui.php) ---- */
export type FieldType = 'text' | 'number' | 'date' | 'select' | 'textarea' | 'checkbox' | 'csv' | 'file' | 'time';
/** options là mảng cặp [giá trị, nhãn] để giữ đúng thứ tự như array của PHP (object JS tự xếp khoá số lên trước). */
export type Options = [string, string][];
export interface Field { label: string; type?: FieldType; required?: boolean; options?: Options; value?: unknown }
export function bizField(key: string, f: Field): string {
  const type = f.type ?? 'text', v = f.value ?? '', req = f.required ? ' required' : '';
  let h = `<div class="dtlx-qldt-field"><label>${esc(f.label)}${f.required ? ' *' : ''}</label>`;
  if (type === 'select') h += `<select name="${esc(key)}"${req}>${(f.options ?? []).map(([k, l]) => `<option value="${esc(k)}"${String(v) === k ? " selected='selected'" : ''}>${esc(l)}</option>`).join('')}</select>`;
  else if (type === 'textarea') h += `<textarea name="${esc(key)}" rows="3"${req}>${esc(v)}</textarea>`;
  else if (type === 'checkbox') h += `<input type="checkbox" name="${esc(key)}" value="1"${v ? " checked='checked'" : ''}>`;
  else if (type === 'csv') h += `<input type="file" name="${esc(key)}" accept=".csv,text/csv" required>`;
  else h += `<input type="${type}" name="${esc(key)}" value="${esc(v)}"${req}${type === 'number' ? ` min="0" step="${/(?:_id$|_months$|^minutes$|\[lan_thi\]$)/.test(key) ? '1' : '0.01'}"` : ''}${type === 'file' ? ' accept=".pdf,image/jpeg,image/png,image/webp"' : ''}>`;
  return h + '</div>';
}
/** biz_form: thẻ có biểu mẫu nghiệp vụ (csrf + operation_token + business_action). */
export function bizForm(csrf: string, token: string, title: string, action: string, fields: Record<string, Field>, description = '', hidden: Record<string, string> = {}, button = 'Lưu'): string {
  return `<div class="dtlx-qldt-card"><h2>${esc(title)}</h2>${description ? `<p>${esc(description)}</p>` : ''}<form method="post" enctype="multipart/form-data" class="dtlx-qldt-form grid [grid-template-columns:repeat(2,minmax(0,1fr))] [gap:0_20px] max-w-[1100px] [&>.dtlx-qldt-field:has(textarea)]:[grid-column:1/-1] [&>button]:[grid-column:1/-1] [&>button]:[justify-self:start] max-[640px]:[grid-template-columns:minmax(0,1fr)]"><input type="hidden" name="dtlx_qldt_csrf" value="${esc(csrf)}"><input type="hidden" name="operation_token" value="${esc(token)}"><input type="hidden" name="business_action" value="${esc(action)}">${Object.entries(hidden).map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join('')}${Object.entries(fields).map(([k, f]) => bizField(k, f)).join('')}<button class="dtlx-qldt-btn dtlx-qldt-btn-primary inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]">${esc(button)}</button></form></div>`;
}
