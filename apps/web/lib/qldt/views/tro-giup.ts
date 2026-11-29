/** Trợ giúp: thông tin liên hệ trung tâm, hướng dẫn nhanh theo vai trò, câu hỏi thường gặp. Mở được cho mọi vai trò. */
import { esc, url } from '../html';
import { Ctx, api } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import type { View } from '../router';
import { redirect } from './dang-nhap';

const GUIDE: Record<string, [string, string][]> = {
  hoc_vien: [
    ['Xem lịch học hôm nay', 'Vào "Tổng quan": khung xanh trên cùng cho biết hôm nay có học không, mấy giờ, ở đâu, với giáo viên nào.'],
    ['Xin đổi giờ học', 'Bấm "Xin đổi giờ" ở Tổng quan, chọn ngày, chọn khung giờ còn trống rồi gửi. Giáo viên và quản lý duyệt, bạn nhận thông báo kết quả. Lịch cũ được giữ cho đến khi duyệt xong.'],
    ['Xem tiến độ học', 'Mục "Tiến độ học" ở Tổng quan: thanh phần trăm cho từng nội dung, kèm số giờ/km còn thiếu.'],
    ['Xem và đóng học phí', 'Công nợ hiển thị ở Tổng quan. Vào "Đóng học phí" để xem thông tin chuyển khoản.'],
    ['Nhận nhắc lịch trên điện thoại', 'Vào Cài đặt & Trợ giúp, bấm "🔔 Bật thông báo lịch học". Trên iPhone, cần cài ứng dụng lên màn hình chính trước (Chia sẻ → Thêm vào MH chính).'],
  ],
  giao_vien: [
    ['Xem việc hôm nay', 'Tổng quan: mỗi buổi dạy hôm nay là một thẻ lớn (giờ, lớp, số học viên, xe, địa điểm) với nút Điểm danh.'],
    ['Điểm danh nhanh', 'Sau khi buổi kết thúc, bấm "Điểm danh ngay". Mặc định "Có mặt"; chạm "Vắng" cho người vắng; chỉnh giờ/km bằng nút + / −; bấm Lưu ở đáy màn hình.'],
    ['Khi không có mạng', 'Vẫn điểm danh được: bản điểm danh được lưu tạm (mã hóa) trên máy và tự gửi khi có mạng. Bạn có thể rời trang. Thanh báo hiển thị số bản đang chờ.'],
    ['Xin nghỉ dạy', 'Thanh "Xin nghỉ dạy & lịch nghỉ" ở đầu trang. Người sắp lịch sẽ xử lý và bạn nhận thông báo.'],
    ['Nhận lịch dạy mới trên điện thoại', 'Vào Cài đặt & Trợ giúp rồi bấm "🔔 Bật thông báo lịch học".'],
  ],
  sap_lich: [
    ['Duyệt đề nghị của học viên', '"Đăng ký lịch học" → bảng "Hàng chờ duyệt" (cũ nhất ở trên). Lọc theo loại, tick nhiều đề nghị rồi duyệt/từ chối hàng loạt, hoặc "Xem & duyệt" từng đề nghị.'],
    ['Xếp lịch', 'Bấm + trên lịch hoặc "Xếp lịch". Chọn "Lặp hằng tuần" để tạo nhiều buổi một lần. Kéo thả để đổi ngày/giờ; hộp xác nhận tô nổi mốc thời gian mới.'],
    ['Khi bị trùng lịch', 'Hệ thống báo lý do và gợi ý ngay 3 khung giờ gần nhất còn trống và các giáo viên đang rảnh; bấm một gợi ý để áp dụng luôn.'],
    ['Cảnh báo sớm', 'Cuối Tổng quan: xe, giấy phép giáo viên, giấy khám học viên sắp hết hạn trong 30 ngày; buổi đã qua chưa điểm danh.'],
    ['Điều chỉnh giờ buổi đã điểm danh', 'Mở buổi → "Điều chỉnh giờ (có lý do)". Tick ô cập nhật giờ điểm danh nếu muốn tiến độ học viên đổi theo.'],
  ],
  admin: [
    ['Thông tin liên hệ & thông báo', 'Hệ thống → Cài đặt thông báo: nhập số điện thoại, Zalo, giờ làm việc; bật kênh đẩy trên ứng dụng, email, Zalo, SMS.'],
    ['Quyền truy cập', 'Đào tạo → Nhân viên / Giáo viên: tạo tài khoản và cấp quyền theo từng mục.'],
    ['Xe và lịch học', 'Xe & thuê xe → Xe tập lái: có nút "Tắt lịch học" cho xe có thời gian dùng riêng.'],
  ],
};
const FAQ: [string, string][] = [
  ['Đổi mật khẩu như thế nào?', 'Vào Cài đặt & Trợ giúp, kéo xuống thẻ "Đổi mật khẩu", nhập mật khẩu hiện tại và mật khẩu mới (tối thiểu 6 ký tự). Sau khi đổi, các thiết bị khác đang đăng nhập phải đăng nhập lại.'],
  ['Tôi quên mật khẩu?', 'Học viên: ở trang đăng nhập bấm "Quên mật khẩu", nhập tên đăng nhập và số điện thoại đã đăng ký để nhận mã xác nhận. Giáo viên, nhân viên: liên hệ quản trị viên.'],
  ['Chữ nhỏ khó đọc?', 'Vào mục Cài đặt & Trợ giúp, dùng nút A− / A+ ở phần Cài đặt cá nhân để đổi cỡ chữ. Cài đặt này được nhớ trên máy của bạn.'],
  ['Cài ứng dụng như thế nào?', 'Chrome/Edge: bấm biểu tượng cài đặt ở thanh địa chỉ hoặc nút "Cài đặt" ở thanh xanh dưới màn hình. iPhone (Safari): nút Chia sẻ → Thêm vào MH chính.'],
  ['Không nhận được thông báo?', 'Kiểm tra đã bấm "Bật thông báo lịch học" ở Cài đặt & Trợ giúp và trình duyệt chưa chặn thông báo cho trang này. Trên iPhone cần cài ứng dụng lên màn hình chính.'],
  ['Dữ liệu của tôi có an toàn khi dùng ứng dụng?', 'Ứng dụng không lưu trang hay dữ liệu cá nhân trên máy. Khi đăng xuất, mọi dữ liệu tạm đều bị xóa.'],
];

export const view: View = {
  async get(c: Ctx) {
    const role = c.me!.role, ct = ((await api<any>(c, '/contact')).data ?? {}) as { phone?: string; zalo?: string; hours?: string; address?: string };
    let h = layoutStart(c, 'tro-giup', 'Cài đặt & Trợ giúp') + flash(c);
    h += `<div class="dtlx-qldt-card"><h2>Cài đặt cá nhân (chỉ áp dụng trên máy này)</h2>
<div class="dtlx-qldt-field"><label>Cỡ chữ</label><div data-dtlx-fs-host></div><p class="description">Chọn mức chữ dễ đọc nhất với bạn. Cài đặt được nhớ trên máy này.</p></div>
<div class="dtlx-qldt-field"><label>Thông báo trên thiết bị</label><div data-dtlx-push-host></div><p class="description">Nhận nhắc lịch học và tin quan trọng ngay trên điện thoại hoặc máy tính, miễn phí. Trên iPhone cần cài ứng dụng lên màn hình chính trước.</p></div>
<div class="dtlx-qldt-field"><label>Hướng dẫn</label><button type="button" class="dtlx-qldt-btn inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]" data-dtlx-onboard>▶ Xem lại hướng dẫn từng bước</button></div></div>`;
    h += `<div class="dtlx-qldt-card" id="doi-mat-khau"><h2>Đổi mật khẩu</h2>
<form method="post" class="dtlx-qldt-form" autocomplete="off"><input type="hidden" name="dtlx_qldt_csrf" value="${esc(c.me!.csrf)}">
<div class="dtlx-qldt-field"><label for="mk-cu">Mật khẩu hiện tại</label><input type="password" id="mk-cu" name="current_password" autocomplete="current-password" required></div>
<div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label for="mk-moi">Mật khẩu mới (tối thiểu 6 ký tự)</label><input type="password" id="mk-moi" name="new_password" autocomplete="new-password" minlength="6" required></div>
<div class="dtlx-qldt-field"><label for="mk-lai">Nhập lại mật khẩu mới</label><input type="password" id="mk-lai" name="confirm_password" autocomplete="new-password" minlength="6" required></div></div>
<p class="description">Sau khi đổi, các thiết bị khác đang đăng nhập bằng tài khoản này phải đăng nhập lại. Thiết bị này giữ nguyên.</p>
<button type="submit" class="dtlx-qldt-btn dtlx-qldt-btn-primary inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]">Đổi mật khẩu</button></form></div>`;
    const rows = [
      ct.phone ? `<p>📞 <strong>Hotline:</strong> <a href="tel:${esc(ct.phone.replace(/[^0-9+]/g, ''))}">${esc(ct.phone)}</a></p>` : '',
      ct.zalo && /^https:\/\//.test(ct.zalo) ? `<p>💬 <strong>Zalo:</strong> <a href="${esc(ct.zalo)}" target="_blank" rel="noopener">${esc(ct.zalo)}</a></p>` : '',
      ct.hours ? `<p>🕘 <strong>Giờ làm việc:</strong> ${esc(ct.hours)}</p>` : '',
      ct.address ? `<p>📍 <strong>Địa chỉ:</strong> ${esc(ct.address)} · <a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(ct.address)}" target="_blank" rel="noopener">Xem bản đồ</a></p>` : '',
    ].filter(Boolean).join('');
    h += `<div class="dtlx-qldt-card"><h2>Liên hệ trung tâm</h2>${rows || '<p>Trung tâm chưa nhập thông tin liên hệ. Hãy hỏi trực tiếp giáo viên hoặc quản lý.</p>'}</div>`;
    h += `<div class="dtlx-qldt-card"><h2>Hướng dẫn nhanh</h2><ol class="!m-0 ![padding-left:22px] ![line-height:1.7]">${(GUIDE[role] ?? GUIDE.admin).map(([t, d]) => `<li><strong>${esc(t)}.</strong> ${esc(d)}</li>`).join('')}</ol></div>`;
    h += `<div class="dtlx-qldt-card"><h2>Câu hỏi thường gặp</h2>${FAQ.map(([q, a]) => `<details class="![padding:8px_0] ![border-bottom:1px_solid_#eef1f6]"><summary class="!cursor-pointer !font-bold ![min-height:32px]">${esc(q)}</summary><p class="![margin:8px_0_0]">${esc(a)}</p></details>`).join('')}</div>`;
    return h + layoutEnd();
  },

  async post(c: Ctx, form: FormData) {
    const back = (msg: string, type: 'success' | 'error', cookies: string[] = []) => redirect(c, url('tro-giup', { msg, type }) + '#doi-mat-khau', cookies);
    const cur = String(form.get('current_password') ?? ''), nw = String(form.get('new_password') ?? ''), again = String(form.get('confirm_password') ?? '');
    if (!cur || !nw) return back('Vui lòng nhập mật khẩu hiện tại và mật khẩu mới.', 'error');
    if (nw !== again) return back('Mật khẩu nhập lại không khớp.', 'error');
    const r = await api<any>(c, '/auth/change-password', { body: { current_password: cur, new_password: nw } });
    return r.status < 400 ? back('Đã đổi mật khẩu. Các thiết bị khác cần đăng nhập lại.', 'success', r.setCookies) : back(r.data?.message || 'Chưa đổi được mật khẩu. Hãy thử lại.', 'error');
  },
};
