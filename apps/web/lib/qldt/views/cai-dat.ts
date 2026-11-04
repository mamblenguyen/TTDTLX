/** Cài đặt thông báo – port của views/cai-dat.php. */
import { esc, url } from '../html';
import { api } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import type { View } from '../router';

const SLUG = 'cai-dat';
const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store' } });
const chk = (v: unknown) => (v ? ' checked' : '');

export const view: View = {
  async get(c) {
    const r = await api<any>(c, '/notify-settings');
    if (r.status >= 400) return redirect(url('dashboard', { msg: r.data?.message || 'Bạn không có quyền.', type: 'error' }));
    const s = r.data, v = (k: string) => esc(s[k] ?? '');
    let h = layoutStart(c, SLUG, 'Cài đặt thông báo') + flash(c);
    h += `<div class="dtlx-qldt-card"><h2>Thư điện tử</h2><form method="post" class="dtlx-qldt-form"><input type="hidden" name="dtlx_qldt_csrf" value="${esc(c.me!.csrf)}">
<div class="dtlx-qldt-field"><label><input type="checkbox" name="email_enabled" value="1"${chk(s.email_enabled)}> Bật gửi Thư điện tử thông báo</label></div>
<div class="dtlx-qldt-field"><label><input type="checkbox" name="email_delivery_verified" value="1"${chk(s.email_delivery_verified)}> Tôi đã kiểm tra Thư điện tử/SMTP gửi thành công</label><p class="description">Chỉ bật ô này sau khi xử lý lỗi tiện ích gửi thư SMTP. Nếu chưa bật, thông báo vẫn lưu trong QLĐT nhưng không gọi dịch vụ Thư điện tử, nên không làm lỗi thao tác lưu.</p></div>
<div class="dtlx-qldt-field"><label>Thư điện tử nhận cảnh báo chung (Quản trị viên)</label><input type="email" name="admin_email" value="${v('admin_email')}"></div>
<div class="dtlx-qldt-card"><h2>SMS (eSMS.vn)</h2><div class="dtlx-qldt-field"><label><input type="checkbox" name="sms_enabled" value="1"${chk(s.sms_enabled)}> Bật gửi SMS</label></div><div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>API Key</label><input type="text" name="sms_api_key" value="${v('sms_api_key')}"></div><div class="dtlx-qldt-field"><label>Secret Key</label><input type="text" name="sms_api_secret" value="${v('sms_api_secret')}"></div></div><div class="dtlx-qldt-field"><label>Brandname (nếu có)</label><input type="text" name="sms_brandname" value="${v('sms_brandname')}"></div><p class="description">Chưa có tài khoản eSMS.vn thì để trống — hệ thống sẽ chỉ ghi thông báo trong QLĐT, không gửi SMS ra ngoài.</p></div>
<div class="dtlx-qldt-card"><h2>Zalo OA &amp; thanh toán trực tuyến</h2><p class="description">Lưu sẵn thông tin tích hợp. Chức năng gửi/tạo giao dịch chỉ được bật sau khi trung tâm cung cấp và kiểm tra API chính thức.</p>
<div class="dtlx-qldt-field"><label><input type="checkbox" name="zalo_oa_enabled" value="1"${chk(s.zalo_oa_enabled)}> Đã sẵn sàng dùng Zalo OA</label><input name="zalo_oa_token" placeholder="Zalo OA access token" value="${v('zalo_oa_token')}"></div>
<div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>VietQR — ngân hàng</label><input name="vietqr_bank" value="${v('vietqr_bank')}"></div><div class="dtlx-qldt-field"><label>Số tài khoản</label><input name="vietqr_account" value="${v('vietqr_account')}"></div></div><div class="dtlx-qldt-field"><label>Chủ tài khoản VietQR</label><input name="vietqr_account_name" value="${v('vietqr_account_name')}"></div>
<div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>MoMo Partner Code</label><input name="momo_partner_code" value="${v('momo_partner_code')}"></div><div class="dtlx-qldt-field"><label>MoMo Access Key</label><input name="momo_access_key" value="${v('momo_access_key')}"></div></div><div class="dtlx-qldt-field"><label>MoMo Secret Key</label><input name="momo_secret_key" value="${v('momo_secret_key')}"></div>
<div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>ZaloPay App ID</label><input name="zalopay_app_id" value="${v('zalopay_app_id')}"></div><div class="dtlx-qldt-field"><label>ZaloPay Key 1</label><input name="zalopay_key1" value="${v('zalopay_key1')}"></div></div><div class="dtlx-qldt-field"><label>ZaloPay Key 2</label><input name="zalopay_key2" value="${v('zalopay_key2')}"></div></div>
<div class="dtlx-qldt-form-actions"><button type="submit" class="dtlx-qldt-btn dtlx-qldt-btn-primary">Lưu cài đặt</button></div></form></div>`;
    return h + layoutEnd();
  },
  async post(c, form) {
    const body: Record<string, string> = {};
    for (const [k, v] of form.entries()) if (k !== 'dtlx_qldt_csrf' && typeof v === 'string') body[k] = v;
    const r = await api<any>(c, '/notify-settings', { body });
    return redirect(url(SLUG, r.status < 400 ? { msg: 'Đã lưu cài đặt thông báo.' } : { msg: r.data?.message || 'Có lỗi xảy ra.', type: 'error' }));
  },
};
