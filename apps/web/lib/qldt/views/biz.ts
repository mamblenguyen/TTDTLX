/** Bảng/nhãn dùng chung của business-ui.php (biz_label, biz_table). */
import { esc } from '../html';

const LABELS: Record<string, string> = { pending: 'Chờ duyệt', approved: 'Đã duyệt', applied: 'Đã áp dụng', rejected: 'Từ chối', withdrawn: 'Đã rút', infeasible: 'Không thể thực hiện', cancelled: 'Đã hủy', posted: 'Đã ghi nhận', planned: 'Đã lên lịch', completed: 'Hoàn tất', open: 'Chưa tất toán', closed: 'Đã đóng', matched: 'Đã đối soát', unmatched: 'Chưa đối soát', available: 'Nhận dạy', unavailable: 'Nghỉ / không nhận dạy', leave: 'Xin nghỉ', makeup: 'Học bù', reserve: 'Bảo lưu', booking: 'Đăng ký lịch học', reschedule: 'Đề nghị đổi lịch', payment: 'Thanh toán', income: 'Thu', expense: 'Chi', transfer: 'Chuyển lớp', resume: 'Học lại', withdraw: 'Chấm dứt', fee: 'Điều chỉnh học phí', refund: 'Hoàn tiền', license_handover: 'Bàn giao giấy phép', tuition: 'Học phí', finance: 'Thu chi', vehicle: 'Chi phí xe', rental: 'Thuê xe', ID: 'Mã', draft: 'Bản nháp', signed: 'Đã ký', reserved: 'Đã đặt', out: 'Đã giao xe', returned: 'Đã nhận lại xe', settled: 'Đã tất toán', schedule: 'Lịch dạy', valid: 'Hợp lệ', expired: 'Hết hạn', superseded: 'Đã thay thế' };
export const bizLabel = (v: unknown): string => (Object.prototype.hasOwnProperty.call(LABELS, String(v)) ? LABELS[String(v)] : String(v ?? ''));

export type Cell = string | number | { url: string; text: string };
export function bizTable(head: string[], rows: Cell[][]): string {
  return `<div class="dtlx-qldt-table-wrap"><table class="dtlx-qldt-table"><thead><tr>${head.map((v) => `<th>${esc(bizLabel(v))}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((v) => `<td>${typeof v === 'object' ? `<a class="dtlx-qldt-voucher-link" href="${esc(v.url)}">${esc(v.text)}</a>` : esc(bizLabel(v))}</td>`).join('')}</tr>`).join('')}${rows.length ? '' : `<tr><td colspan="${head.length}">Chưa có dữ liệu.</td></tr>`}</tbody></table></div>`;
}
