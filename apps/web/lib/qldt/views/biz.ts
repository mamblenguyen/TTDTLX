/** Bảng/nhãn dùng chung của business-ui.php (biz_label, biz_table). */
import { esc } from '../html';

const LABELS: Record<string, string> = { pending: 'Chờ duyệt', approved: 'Đã duyệt', applied: 'Đã áp dụng', rejected: 'Từ chối', withdrawn: 'Đã rút', infeasible: 'Không thể thực hiện', cancelled: 'Đã hủy', posted: 'Đã ghi nhận', planned: 'Đã lên lịch', completed: 'Hoàn tất', open: 'Chưa tất toán', closed: 'Đã đóng', matched: 'Đã đối soát', unmatched: 'Chưa đối soát', available: 'Nhận dạy', unavailable: 'Nghỉ / không nhận dạy', leave: 'Xin nghỉ', makeup: 'Học bù', reserve: 'Bảo lưu', booking: 'Đăng ký lịch học', reschedule: 'Đề nghị đổi lịch', payment: 'Thanh toán', income: 'Thu', expense: 'Chi', transfer: 'Chuyển lớp', resume: 'Học lại', withdraw: 'Chấm dứt', fee: 'Điều chỉnh học phí', refund: 'Hoàn tiền', license_handover: 'Bàn giao giấy phép', tuition: 'Học phí', finance: 'Thu chi', vehicle: 'Chi phí xe', rental: 'Thuê xe', ID: 'Mã', draft: 'Bản nháp', signed: 'Đã ký', reserved: 'Đã đặt', out: 'Đã giao xe', returned: 'Đã nhận lại xe', settled: 'Đã tất toán', schedule: 'Lịch dạy', valid: 'Hợp lệ', expired: 'Hết hạn', superseded: 'Đã thay thế' };
export const bizLabel = (v: unknown): string => (Object.prototype.hasOwnProperty.call(LABELS, String(v)) ? LABELS[String(v)] : String(v ?? ''));

export type Cell = string | number | { url: string; text: string };
export function bizTable(head: string[], rows: Cell[][]): string {
  return `<div class="dtlx-qldt-table-wrap"><table class="dtlx-qldt-table"><thead><tr>${head.map((v) => `<th>${esc(bizLabel(v))}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((v) => `<td>${typeof v === 'object' ? `<a class="inline-flex whitespace-nowrap items-center [padding:6px_10px] rounded-[6px] bg-[#eff6ff] text-[#1d4ed8] font-semibold" href="${esc(v.url)}">${esc(v.text)}</a>` : esc(bizLabel(v))}</td>`).join('')}</tr>`).join('')}${rows.length ? '' : `<tr><td colspan="${head.length}">Chưa có dữ liệu.</td></tr>`}</tbody></table></div>`;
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
  return `<div class="dtlx-qldt-card"><h2>${esc(title)}</h2>${description ? `<p>${esc(description)}</p>` : ''}<form method="post" enctype="multipart/form-data" class="dtlx-qldt-form dtlx-qldt-business-form"><input type="hidden" name="dtlx_qldt_csrf" value="${esc(csrf)}"><input type="hidden" name="operation_token" value="${esc(token)}"><input type="hidden" name="business_action" value="${esc(action)}">${Object.entries(hidden).map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join('')}${Object.entries(fields).map(([k, f]) => bizField(k, f)).join('')}<button class="dtlx-qldt-btn dtlx-qldt-btn-primary">${esc(button)}</button></form></div>`;
}
