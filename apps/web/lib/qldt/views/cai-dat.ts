/** Cài đặt thông báo – port của views/cai-dat.php. */
import { esc, url } from '../html';
import { api } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import type { View } from '../router';

const SLUG = 'cai-dat';
const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store' } });
const chk = (v: unknown) => (v ? ' checked' : '');

const webhookUrl = (c: any): string => { const h = c.req.headers, host = h.get('x-forwarded-host') || h.get('host') || 'localhost', proto = h.get('x-forwarded-proto') || (/^localhost|^127\./.test(host) ? 'http' : 'https'); return `${proto}://${host}/api/zalo-oa/webhook`; };

export const view: View = {
  async get(c) {
    const r = await api<any>(c, '/notify-settings');
    if (r.status >= 400) return redirect(url('dashboard', { msg: r.data?.message || 'Bạn không có quyền.', type: 'error' }));
    const s = r.data, v = (k: string) => esc(s[k] ?? '');
    const TYPES: [string, string][] = [['debt', 'Nhắc học phí còn thiếu'], ['installment', 'Nhắc hạn đóng từng đợt'], ['schedule', 'Lịch học mới / đổi / hủy'], ['request', 'Đề nghị đặt/đổi giờ được duyệt, từ chối'], ['attendance', 'Điểm danh (có mặt / vắng)'], ['reminder', 'Nhắc lịch ngày mai'], ['payment', 'Ghi nhận thanh toán / phí khác'], ['feedback', 'Nhận xét của giáo viên'], ['training', 'Đề nghị đào tạo được duyệt']];
    const zaloSel = String(s.zalo_types || 'debt,schedule').split(','), emailSel = String(s.email_types || '').split(',').filter(Boolean);
    const typeBoxes = (name: string, sel: string[]) => TYPES.map(([k, l]) => `<label style="display:block"><input type="checkbox" name="${name}" value="${k}"${sel.includes(k) ? ' checked' : ''}> ${esc(l)}</label>`).join('');
    const log = ((await api<any[]>(c, '/notify-log')).data ?? []) as any[];
    const contactCard = `<div class="dtlx-qldt-card"><h2>Thông tin liên hệ &amp; trợ giúp</h2><p class="description">Hiển thị cho học viên, giáo viên và người sắp lịch ở nút "Gọi trung tâm", trang Trợ giúp và màn hình hướng dẫn.</p>
<div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>Số điện thoại / hotline</label><input name="contact_phone" inputmode="tel" value="${v('contact_phone')}"></div><div class="dtlx-qldt-field"><label>Liên kết Zalo (https://zalo.me/…)</label><input name="contact_zalo" value="${v('contact_zalo')}"></div></div>
<div class="dtlx-qldt-field"><label>Tên trung tâm (mở đầu tin báo Zalo)</label><input name="contact_center_name" maxlength="100" value="${v('contact_center_name')}"></div>
<div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>Giờ làm việc</label><input name="contact_hours" placeholder="VD: 7h30–17h, thứ 2–thứ 7" value="${v('contact_hours')}"></div><div class="dtlx-qldt-field"><label>Địa chỉ trung tâm</label><input name="contact_address" value="${v('contact_address')}"></div></div></div>`;
    const pushSel = String(s.push_types || '').split(',').filter(Boolean);
    const pushCard = `<div class="dtlx-qldt-card"><h2>Thông báo đẩy trên ứng dụng (miễn phí)</h2><p class="description">Gửi thẳng tới điện thoại / máy tính đã cài ứng dụng và bấm "Bật thông báo lịch học" (cần HTTPS). Không tốn phí như Zalo ZNS hay SMS, nên có thể bật cho mọi loại tin, kể cả nhắc lịch ngày mai.</p>
<div class="dtlx-qldt-field"><label><input type="checkbox" name="push_enabled" value="1"${s.push_enabled === 0 || s.push_enabled === '0' ? '' : ' checked'}> Bật thông báo đẩy</label></div>
<div class="dtlx-qldt-field"><label>Loại thông báo gửi đẩy</label><div class="dtlx-types">${typeBoxes('push_types', pushSel)}</div><p class="description">Không tick loại nào = gửi mọi loại thông báo.</p></div></div>`;
    const zs = (await api<any>(c, '/zalo-oa/status')).data ?? null;
    const mark = (ok: boolean, label: string, todo: string) => `<li class="!flex !gap-[8px] !items-start !py-[3px]"><span class="dtlx-qldt-badge dtlx-qldt-badge-${ok ? 'green' : 'red'}">${ok ? 'Xong' : 'Chưa'}</span><span>${esc(label)}${ok ? '' : ` — <em>${esc(todo)}</em>`}</span></li>`;
    const zaloStatus = zs ? `<div class="dtlx-qldt-card"><h2>Zalo OA: bảng kiểm cấu hình ${zs.ready ? '<span class="dtlx-qldt-badge dtlx-qldt-badge-green">Sẵn sàng</span>' : '<span class="dtlx-qldt-badge dtlx-qldt-badge-red">Chưa sẵn sàng</span>'}</h2><ul class="!m-0 !pl-0 !list-none">${[
      mark(zs.token, 'Đã nhập Access token của OA', 'dán token ở phần Zalo bên dưới'),
      mark(zs.enabled, 'Đã bật tin tư vấn tự soạn (miễn phí cho học viên đã nhắn OA)', 'tích "Gửi tin tư vấn tự soạn" bên dưới'),
      mark(zs.secret, 'Đã nhập Khóa bí mật của OA (xác thực webhook)', 'nên nhập để chặn tin giả mạo'),
      mark(zs.events, `Đã nhận sự kiện từ Zalo${zs.lastEvent ? ' (gần nhất ' + zs.lastEvent + ')' : ''}`, 'dán địa chỉ webhook vào ứng dụng Zalo, bật sự kiện follow và user_send_text, rồi nhắn thử 1 tin cho OA'),
    ].join('')}</ul><p class="description">Địa chỉ webhook: <strong>${esc(webhookUrl(c))}</strong><br>${zs.total} người đã nhắn OA, <strong>${zs.linked}</strong> đã gắn hồ sơ, ${zs.unlinked} chưa gắn (gắn ở <a href="${esc(url('bao-zalo'))}">Báo khách qua Zalo</a>). Khung gửi tin tư vấn: ${zs.windowHours} giờ sau tin nhắn cuối của học viên.${zs.noPhone ? ` Có <strong>${zs.noPhone}</strong> học viên đang học chưa có số điện thoại nên không tự gắn được Zalo.` : ''}</p></div>` : '';
    let h = layoutStart(c, SLUG, 'Cài đặt thông báo') + flash(c);
    const zaloCard = `<div class="dtlx-qldt-card"><h2>Zalo — gửi theo số điện thoại học viên (ZNS)</h2>
<p class="description">Hệ thống gửi tin cho học viên qua <strong>Zalo Notification Service (ZNS)</strong> của Zalo Official Account, theo <strong>số điện thoại trong hồ sơ</strong>. Cần: Official Account đã bật ZNS, <strong>mẫu tin (template) đã được Zalo duyệt</strong> có 3 tham số (họ tên, tiêu đề, nội dung) và access token của OA. Zalo không cho gửi tin tự do theo số điện thoại nên bắt buộc dùng mẫu tin đã duyệt. Nội dung dài sẽ được cắt cho vừa giới hạn của mẫu.</p>
<div class="dtlx-qldt-field"><label><input type="checkbox" name="zalo_oa_enabled" value="1"${chk(s.zalo_oa_enabled)}> Bật gửi Zalo cho học viên</label></div>
<div class="dtlx-qldt-field"><label><input type="checkbox" name="zalo_cs_enabled" value="1"${chk(s.zalo_cs_enabled)}> Gửi <strong>tin tư vấn tự soạn</strong> cho học viên đã nhắn tin với OA (không cần mẫu ZNS)</label><p class="description">Ưu tiên dùng khi học viên còn trong khung cho phép; hết khung thì dùng mẫu ZNS (nếu bật) hoặc báo tay. Địa chỉ nhận sự kiện của Zalo (dán vào mục Webhook của ứng dụng Zalo): <code>${esc(webhookUrl(c))}</code>. Đăng ký sự kiện <em>follow</em> và <em>user_send_text</em>.</p></div>
<div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>Khóa bí mật của OA (xác thực webhook)</label><input name="zalo_oa_secret" autocomplete="off" value="${v('zalo_oa_secret')}"></div><div class="dtlx-qldt-field"><label>Khung gửi sau lần nhắn gần nhất (giờ)</label><input type="number" min="1" max="168" name="zalo_cs_hours" value="${v('zalo_cs_hours') || 24}"><p class="description">Theo quy định của Zalo; kiểm tra trong tài khoản OA.</p></div></div>
<div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>Access token của OA</label><input name="zalo_oa_token" autocomplete="off" value="${v('zalo_oa_token')}"></div><div class="dtlx-qldt-field"><label>Template ID (mẫu tin ZNS đã duyệt)</label><input name="zalo_template_id" inputmode="numeric" value="${v('zalo_template_id')}"></div></div>
<div class="dtlx-qldt-field"><label>Mẫu tin riêng theo loại thông báo (tùy chọn)</label><input name="zalo_templates" placeholder="debt=111111, schedule=222222" value="${v('zalo_templates')}"><p class="description">Mỗi loại có thể dùng một mẫu tin ZNS riêng (Zalo duyệt mẫu theo mục đích: báo nợ, lịch học…). Loại không khai báo dùng Template ID mặc định ở trên. Các mẫu nên cùng 3 tham số (họ tên, tiêu đề, nội dung). Loại: debt, installment, schedule, request, attendance, reminder, payment, feedback, training.</p></div>
<div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>Tên tham số: họ tên</label><input name="zalo_param_name" value="${v('zalo_param_name')}"></div><div class="dtlx-qldt-field"><label>Tên tham số: tiêu đề</label><input name="zalo_param_title" value="${v('zalo_param_title')}"></div><div class="dtlx-qldt-field"><label>Tên tham số: nội dung</label><input name="zalo_param_content" value="${v('zalo_param_content')}"></div></div>
<details class="dtlx-qldt-more dtlx-qldt-fold"><summary>Tự làm mới token (khuyến nghị): App ID, Secret, Refresh token</summary>
<div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>App ID</label><input name="zalo_app_id" value="${v('zalo_app_id')}"></div><div class="dtlx-qldt-field"><label>App Secret</label><input name="zalo_app_secret" autocomplete="off" value="${v('zalo_app_secret')}"></div></div>
<div class="dtlx-qldt-field"><label>Refresh token</label><input name="zalo_refresh_token" autocomplete="off" value="${v('zalo_refresh_token')}"><p class="description">Khi token hết hạn, hệ thống tự làm mới và lưu lại token mới.</p></div></details>
<div class="dtlx-qldt-field"><label><input type="checkbox" name="zalo_dev_mode" value="1"${chk(s.zalo_dev_mode)}> Chế độ thử (development): chỉ gửi tới số điện thoại đã đăng ký thử với Zalo</label></div>
<div class="dtlx-qldt-field"><label>Loại thông báo gửi qua Zalo</label><div class="dtlx-types">${typeBoxes('zalo_types', zaloSel)}</div></div>
<div class="dtlx-qldt-field"><label>Loại thông báo gửi qua Thư điện tử</label><div class="dtlx-types">${typeBoxes('email_types', emailSel)}</div><p class="description">Không tick loại nào = gửi mọi loại thông báo.</p></div>
</div>`;
    h += `<div class="dtlx-qldt-card"><h2>Thư điện tử</h2><form method="post" class="dtlx-qldt-form"><input type="hidden" name="dtlx_qldt_csrf" value="${esc(c.me!.csrf)}">
<div class="dtlx-qldt-field"><label><input type="checkbox" name="email_enabled" value="1"${chk(s.email_enabled)}> Bật gửi Thư điện tử thông báo</label></div>
<div class="dtlx-qldt-field"><label><input type="checkbox" name="email_delivery_verified" value="1"${chk(s.email_delivery_verified)}> Tôi đã kiểm tra Thư điện tử/SMTP gửi thành công</label><p class="description">Chỉ bật ô này sau khi xử lý lỗi tiện ích gửi thư SMTP. Nếu chưa bật, thông báo vẫn lưu trong QLĐT nhưng không gọi dịch vụ Thư điện tử, nên không làm lỗi thao tác lưu.</p></div>
<div class="dtlx-qldt-field"><label>Thư điện tử nhận cảnh báo chung (Quản trị viên)</label><input type="email" name="admin_email" value="${v('admin_email')}"></div>
${contactCard}${pushCard}${zaloStatus}${zaloCard}
<div class="dtlx-qldt-card"><h2>SMS (eSMS.vn)</h2><div class="dtlx-qldt-field"><label><input type="checkbox" name="sms_enabled" value="1"${chk(s.sms_enabled)}> Bật gửi SMS</label></div><div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>API Key</label><input type="text" name="sms_api_key" value="${v('sms_api_key')}"></div><div class="dtlx-qldt-field"><label>Secret Key</label><input type="text" name="sms_api_secret" value="${v('sms_api_secret')}"></div></div><div class="dtlx-qldt-field"><label>Brandname (nếu có)</label><input type="text" name="sms_brandname" value="${v('sms_brandname')}"></div><p class="description">Chưa có tài khoản eSMS.vn thì để trống — hệ thống sẽ chỉ ghi thông báo trong QLĐT, không gửi SMS ra ngoài.</p></div>
<div class="dtlx-qldt-card"><h2>Thanh toán trực tuyến</h2><p class="description">Lưu sẵn thông tin tích hợp. Chức năng tạo giao dịch chỉ được bật sau khi trung tâm cung cấp và kiểm tra API chính thức.</p>
<div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>VietQR — ngân hàng</label><input name="vietqr_bank" value="${v('vietqr_bank')}"></div><div class="dtlx-qldt-field"><label>Số tài khoản</label><input name="vietqr_account" value="${v('vietqr_account')}"></div></div><div class="dtlx-qldt-field"><label>Chủ tài khoản VietQR</label><input name="vietqr_account_name" value="${v('vietqr_account_name')}"></div>
<div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>MoMo Partner Code</label><input name="momo_partner_code" value="${v('momo_partner_code')}"></div><div class="dtlx-qldt-field"><label>MoMo Access Key</label><input name="momo_access_key" value="${v('momo_access_key')}"></div></div><div class="dtlx-qldt-field"><label>MoMo Secret Key</label><input name="momo_secret_key" value="${v('momo_secret_key')}"></div>
<div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>ZaloPay App ID</label><input name="zalopay_app_id" value="${v('zalopay_app_id')}"></div><div class="dtlx-qldt-field"><label>ZaloPay Key 1</label><input name="zalopay_key1" value="${v('zalopay_key1')}"></div></div><div class="dtlx-qldt-field"><label>ZaloPay Key 2</label><input name="zalopay_key2" value="${v('zalopay_key2')}"></div></div>
<div class="dtlx-qldt-form-actions"><button type="submit" class="dtlx-qldt-btn dtlx-qldt-btn-primary inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]">Lưu cài đặt</button></div></form></div>`;
    const sch = (await api<any>(c, '/notify-schedule')).data as { config?: any; labels?: Record<string, string> };
    if (sch?.config) {
      const g = sch.config, L = sch.labels ?? {}, WD = ['', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ nhật'];
      const wdSel = (name: string, v: number) => `<select name="${name}">${[1, 2, 3, 4, 5, 6, 7].map((d) => `<option value="${d}"${d === v ? ' selected' : ''}>${WD[d]}</option>`).join('')}</select>`;
      const row = (k: string, param: string) => `<tr><td><label><input type="checkbox" name="${k}_enabled" value="1"${g[k].enabled ? ' checked' : ''}> <strong>${esc(L[k] ?? k)}</strong></label></td><td><input type="time" name="${k}_time" value="${esc(g[k].time)}" required></td><td>${param}</td></tr>`;
      h += `<div class="dtlx-qldt-card"><h2>Lịch gửi thông báo tự động</h2><p class="description">Chọn giờ gửi và thời gian báo cho từng loại. Có hiệu lực ngay, không cần khởi động lại. Giờ theo giờ Việt Nam. Bỏ tick để tắt hẳn loại đó.</p>
<form method="post" class="dtlx-qldt-form" action="${esc(url(SLUG, { action: 'lich-gui' }))}"><input type="hidden" name="dtlx_qldt_csrf" value="${esc(c.me!.csrf)}">
<div class="dtlx-qldt-table-wrap"><table class="dtlx-qldt-table"><thead><tr><th>Loại thông báo</th><th>Giờ gửi</th><th>Thời gian báo</th></tr></thead><tbody>
${row('classReminder', `Báo trước <input type="number" min="0" max="14" name="classReminder_daysBefore" value="${g.classReminder.daysBefore}" style="width:70px"> ngày <small>(0 = gửi ngay trong ngày học; 1 = hôm trước)</small>`)}
${row('theoryApproval', `Vào ${wdSel('theoryApproval_weekday', g.theoryApproval.weekday)} hằng tuần <small>(nhắc văn phòng duyệt lịch lý thuyết)</small>`)}
${g.practiceReady ? row('practiceReady', '<small>Mỗi ngày kiểm tra học viên vừa xong chuỗi lý thuyết: báo học viên phần thực hành còn thiếu và báo người sắp lịch (mỗi học viên một lần)</small>') : ''}
${row('debt', `Vào ${wdSel('debt_weekday', g.debt.weekday)} hằng tuần`)}
${row('installment', `Mốc ngày so với hạn: <input name="installment_marks" value="${esc((g.installment.marks as number[]).join(', '))}" style="width:150px"> <small>(dương = trước hạn, 0 = đúng hạn, âm = trễ; vd 3, 0, -1, -7)</small>`)}
${row('expiry', `Cảnh báo trước <input type="number" min="1" max="365" name="expiry_withinDays" value="${g.expiry.withinDays}" style="width:80px"> ngày`)}
</tbody></table></div>
<div class="dtlx-qldt-form-actions"><button class="dtlx-qldt-btn dtlx-qldt-btn-primary inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]">Lưu lịch gửi</button></div></form></div>`;
    }
    h += `<section class="![background:#fff] ![border-radius:10px] ![padding:16px_20px] !mt-[14px] ![box-shadow:0_2px_10px_rgba(13,43,107,.06)]"><h2>Gửi thử</h2><p class="description">Lưu cài đặt trước, rồi gửi thử tới số điện thoại / email của bạn để kiểm tra kênh đã chạy đúng.</p><form method="post" action="${esc(url(SLUG, { action: 'gui-thu' }))}" class="dtlx-qldt-form"><input type="hidden" name="dtlx_qldt_csrf" value="${esc(c.me!.csrf)}"><div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>Kênh</label><select name="channel"><option value="zalo">Zalo (nhập số điện thoại)</option><option value="email">Thư điện tử (nhập email)</option><option value="sms">SMS (nhập số điện thoại)</option></select></div><div class="dtlx-qldt-field"><label>Số điện thoại / email nhận</label><input name="to" required></div></div><button class="dtlx-qldt-btn inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]">Gửi thử</button></form></section>`;
    h += `<section class="![background:#fff] ![border-radius:10px] ![padding:16px_20px] !mt-[14px] ![box-shadow:0_2px_10px_rgba(13,43,107,.06)]"><h2>30 lần gửi gần nhất (Zalo / Thư điện tử / SMS)</h2><ul class="![list-style:none] !m-0 !p-0">${log.map((r) => `<li style="display:flex;flex-wrap:wrap;gap:6px 14px;padding:7px 0;border-bottom:1px solid #eef1f6;align-items:baseline"><span class="!text-[#667] !min-w-[110px]">${esc(r.at)}</span><strong class="!min-w-[92px]">${esc({ zalo: 'Zalo', email: 'Thư điện tử', sms: 'SMS' }[r.channel as string] ?? r.channel)}</strong><span class="dtlx-qldt-badge dtlx-qldt-badge-${r.status === 'sent' ? 'green' : 'red'}">${r.status === 'sent' ? 'Đã gửi' : 'Lỗi'}</span><span class="!min-w-[100px]">${esc(r.target)}</span><span class="![flex:1] !min-w-[200px]">${esc(r.text)}</span></li>`).join('') || '<li class="dtlx-qldt-table-empty">Chưa có lần gửi nào.</li>'}</ul></section>`;
    return h + layoutEnd();
  },
  async post(c, form) {
    if (c.q.get('action') === 'lich-gui') {
      const f = (k: string) => String(form.get(k) ?? ''), on = (k: string) => form.get(k) === '1';
      const body = {
        classReminder: { enabled: on('classReminder_enabled'), time: f('classReminder_time'), daysBefore: f('classReminder_daysBefore') },
        theoryApproval: { enabled: on('theoryApproval_enabled'), time: f('theoryApproval_time'), weekday: f('theoryApproval_weekday') },
        practiceReady: { enabled: on('practiceReady_enabled'), time: f('practiceReady_time') },
        debt: { enabled: on('debt_enabled'), time: f('debt_time'), weekday: f('debt_weekday') },
        installment: { enabled: on('installment_enabled'), time: f('installment_time'), marks: f('installment_marks') },
        expiry: { enabled: on('expiry_enabled'), time: f('expiry_time'), withinDays: f('expiry_withinDays') },
      };
      const r = await api<any>(c, '/notify-schedule', { method: 'PUT', body });
      return redirect(url(SLUG, r.status < 400 ? { msg: r.data.message } : { msg: r.data?.message || 'Không lưu được lịch gửi.', type: 'error' }));
    }
    if (c.q.get('action') === 'gui-thu') {
      const r = await api<any>(c, '/notify-test', { body: { channel: String(form.get('channel') ?? ''), to: String(form.get('to') ?? '') } });
      return redirect(url(SLUG, r.status < 400 ? { msg: r.data.message } : { msg: r.data?.message || 'Không gửi thử được.', type: 'error' }));
    }
    const body: Record<string, string> = {};
    for (const [k, v] of form.entries()) if (k !== 'dtlx_qldt_csrf' && typeof v === 'string') body[k] = k.endsWith('_types') && body[k] ? body[k] + ',' + v : v;
    const r = await api<any>(c, '/notify-settings', { body });
    return redirect(url(SLUG, r.status < 400 ? { msg: 'Đã lưu cài đặt thông báo.' } : { msg: r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.', type: 'error' }));
  },
};
