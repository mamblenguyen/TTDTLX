/** Đặt lại dữ liệu test (chỉ quản trị cấp cao) – port của views/dat-lai-du-lieu.php. */
import { esc, url } from '../html';
import { api } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import type { View } from '../router';

const SLUG = 'dat-lai-du-lieu';
const PHRASE = 'XOA DU LIEU TEST';
const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store' } });

export const view: View = {
  async get(c) {
    const r = await api<any>(c, '/tools/reset-plan');
    if (r.status >= 400) return redirect(url('dashboard', { msg: 'Chỉ quản trị cấp cao dùng công cụ này.', type: 'error' }));
    const p = r.data, rows: [string, number][] = [['Học viên', p.labels.students], ['Giáo viên / nhân viên (trừ tài khoản giữ lại)', p.labels.staff], ['Lớp học', p.labels.classes], ['Buổi học (lịch)', p.labels.sessions], ['Phiếu thu học phí', p.labels.payments], ['Đợt thi', p.labels.exam_sessions], ['Kết quả thi', p.labels.exam_results]];
    let h = layoutStart(c, SLUG, 'Đặt lại dữ liệu test') + flash(c);
    h += `<div class="dtlx-qldt-card"><h2>Sẽ xóa</h2><div class="dtlx-qldt-table-wrap [background:#fff] [border-radius:10px] overflow-x-auto [box-shadow:0_2px_10px_rgba(13,43,107,.06)] [.dtlx-qldt-body_&]:max-w-[100%] [.dtlx-qldt-body_&]:mb-[20px] max-[768px]:[overflow:visible] max-[768px]:[background:transparent] max-[768px]:[box-shadow:none] max-[768px]:[border-radius:0] [&:has(>_.dtlx-qldt-doc-table)]:[overflow:visible] [&:has(>_.dtlx-qldt-doc-table)]:[border:0] [&:has(>_.dtlx-qldt-doc-table)]:[background:transparent]"><table class="dtlx-qldt-table"><thead><tr><th>Dữ liệu</th><th>Số lượng</th></tr></thead><tbody>${rows.map(([l, n]) => `<tr><td>${esc(l)}</td><td>${n}</td></tr>`).join('')}</tbody></table></div><p>Kèm theo: điểm danh, hợp đồng, giấy tờ, thông báo, yêu cầu, nhận xét, mã QR, lịch rảnh/nghỉ, bảng lương, thao tác nghiệp vụ, hồ sơ cá nhân, tài khoản đăng nhập học viên/giáo viên, và các khoản thu chi/công nợ gắn với lớp hoặc học viên.</p>`;
    h += `<h3>Được giữ lại</h3><ul><li>Tài khoản quản trị cấp cao: ${esc((p.keep as string[]).join(', ') || '(không có)')}</li><li>Khóa học và nội dung học, xe tập lái, cấu hình, nhật ký / lịch sử thay đổi, thu chi chung không gắn lớp.</li></ul><p><strong>Trước khi xóa, hệ thống sao lưu toàn bộ bản ghi bị xóa vào tệp JSON trong thư mục uploads. Thao tác không hoàn tác được từ giao diện.</strong></p>`;
    h += `<form method="post" class="dtlx-qldt-form"><input type="hidden" name="dtlx_qldt_csrf" value="${esc(c.me!.csrf)}"><div class="dtlx-qldt-field"><label>Gõ <code>${PHRASE}</code> để xác nhận</label><input name="confirm" autocomplete="off" required></div><div class="dtlx-qldt-form-actions"><button class="dtlx-qldt-btn inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#e0a09d] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#b32d2e] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#b32d2e] hover:bg-[#b32d2e] hover:text-[#fff] active:border-[#8f2223] active:bg-[#8f2223] active:text-[#fff] focus-visible:border-[#b32d2e] focus-visible:[border-radius:4px] focus-visible:bg-[#b32d2e] focus-visible:text-[#fff] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]">Xóa dữ liệu test</button></div></form></div>`;
    return h + layoutEnd();
  },
  async post(c, form) {
    const r = await api<any>(c, '/tools/reset', { body: { confirm: String(form.get('confirm') ?? '') } });
    return redirect(url(SLUG, { msg: r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.', type: r.status < 400 ? 'success' : 'error' }));
  },
};
