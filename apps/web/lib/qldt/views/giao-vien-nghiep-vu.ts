/** Lịch rảnh / đối soát giờ dạy – port của business-screen.php (mục giao-vien-nghiep-vu). */
import { esc, numberFormat, url } from '../html';
import { api } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import { bizForm, bizTable, Options } from './biz';
import type { View } from '../router';

const SLUG = 'giao-vien-nghiep-vu';
const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store' } });
const sel = (rows: { id: number; name: string }[], ph = '— Chọn —'): Options => [['', ph], ...rows.map((r): [string, string] => [String(r.id), r.name])];
const DECISION: Options = [['approve', 'Duyệt'], ['reject', 'Từ chối']];
const WD = ['', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'], WDN = ['', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật'];
const wdLabel = (csv: string) => csv.split(',').map((n) => WD[+n]).filter(Boolean).join(', ');
const dmy = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const TYPES: Options = ['Lý thuyết', 'Thực hành', 'Mô phỏng', 'Thi'].map((t): [string, string] => [t, t]);
const SLOT_LABEL: Record<string, string> = { available: 'Nhận dạy', unavailable: 'Nghỉ / không nhận dạy' };

export const view: View = {
  async get(c) {
    const r = await api<any>(c, '/teacher-hub');
    if (r.status >= 400) return redirect(url('dashboard', { msg: r.data?.message || 'Bạn không có quyền.', type: 'error' }));
    const d = r.data, csrf = c.me!.csrf, T = d.token;
    let h = layoutStart(c, SLUG, 'Lịch rảnh / đối soát giờ dạy') + flash(c);
    h += '<div class="grid [grid-template-columns:repeat(auto-fit,_minmax(180px,_1fr))] gap-[16px] mb-[26px] max-[1100px]:[grid-template-columns:repeat(2,_minmax(0,1fr))] max-[560px]:[grid-template-columns:1fr] max-[560px]:gap-[10px]">' + [['available', 'Khung giờ nhận dạy đã duyệt'], ['unavailable', 'Khung nghỉ đã duyệt'], ['pending', 'Khai báo chờ duyệt']].map(([k, l]) => `<div class="[background:#fff] [border-radius:10px] [padding:18px_20px] [box-shadow:0_2px_10px_rgba(13,43,107,.06)] max-[560px]:[padding:15px_16px]"><div class="[font-size:26px] font-semibold [color:#0d2b6b]">${d.counts[k]}</div><div class="[font-size:12px] [color:#666] [.dtlx-qldt-body_&]:[font-size:var(--fs-small)] [.dtlx-qldt-body_&]:[color:#4b5565] [font-size:13px] [color:#777] mt-[4px]">${l}</div></div>`).join('') + '</div>';
    h += '<div class="dtlx-qldt-card"><h2>Lịch nhận dạy sắp tới</h2><p>Khung giờ nhận dạy cần được duyệt trước khi xếp buổi học. Lịch nghỉ được kiểm tra với các buổi dạy đã có.</p><div class="grid [grid-template-columns:repeat(auto-fit,minmax(240px,1fr))] gap-[16px] max-[640px]:[grid-template-columns:minmax(0,1fr)]">';
    for (const s of d.cards as any[]) h += `<article class="dtlx-qldt-slot-card ${s.type === 'available' ? 'is-available' : 'is-unavailable'} [&.is-unavailable]:[border-left-color:#b45309] [&.is-unavailable]:[background:#fffbeb] [&_h3]:[margin:0_0_10px] [&_p]:[margin:8px_0]"><h3>${esc(s.teacher)}</h3><strong>${esc(SLOT_LABEL[s.type] ?? s.type)}</strong><p>${esc(dmy(s.from) + ' – ' + dmy(s.to))}</p>${s.weekdays ? `<p><strong>${esc(wdLabel(s.weekdays))}</strong></p>` : ''}<p class="text-[20px] font-bold [font-variant-numeric:tabular-nums]">${esc(s.time.replace('–', ' – '))}</p><p>${esc(s.reason)}</p></article>`;
    if (!d.cards.length) h += '<p>Chưa có khung giờ sắp tới được duyệt.</p>';
    h += '</div></div>';
    h += bizForm(csrf, T, 'Đăng ký lịch dạy chờ duyệt', 'schedule_propose', { teacher_id: { label: 'Giáo viên', type: 'select', required: true, options: sel(d.teachers) }, class_id: { label: 'Lớp', type: 'select', required: true, options: sel(d.classes) }, session_date: { label: 'Ngày', type: 'date', required: true }, time_from: { label: 'Giờ bắt đầu', type: 'time', required: true }, time_to: { label: 'Giờ kết thúc', type: 'time', required: true }, session_type: { label: 'Loại buổi', type: 'select', required: true, options: TYPES }, vehicle_id: { label: 'Xe tập lái', type: 'select', options: sel(d.vehicles) }, location: { label: 'Sân tập', type: 'text' }, reason: { label: 'Nội dung / lý do', type: 'textarea', required: true } }, 'Đăng ký này chưa tạo lịch chính thức; quản lý sẽ kiểm tra lại khi duyệt.');
    h += bizTable(['Mã', 'Giáo viên', 'Ngày', 'Từ', 'Đến', 'Trạng thái', 'Buổi chính thức'], d.scheduleRows);
    if (d.admin) h += bizForm(csrf, T, 'Duyệt đăng ký lịch dạy', 'schedule_review', { operation_id: { label: 'Mã đăng ký', type: 'number', required: true }, decision: { label: 'Quyết định', type: 'select', required: true, options: DECISION }, review_note: { label: 'Ý kiến duyệt', type: 'textarea', required: true } });
    // Khai báo lịch cố định theo thứ
    const today = d.today, end = new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7), 0)).toISOString().slice(0, 10);
    const nm = new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7), 1)), nmS = nm.toISOString().slice(0, 10), nmE = new Date(Date.UTC(nm.getUTCFullYear(), nm.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
    const t3 = new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7) + 2, +today.slice(8, 10))).toISOString().slice(0, 10);
    h += `<div class="dtlx-qldt-card"><h2>Khai báo lịch cố định theo thứ trong tuần</h2><p>Chọn các thứ giáo viên nhận dạy (hoặc nghỉ), tối đa 2 khung giờ mỗi ngày (ví dụ sáng và chiều), và khoảng thời gian áp dụng. Ngày không thuộc các thứ đã chọn không bị ảnh hưởng.</p><form method="post" class="dtlx-qldt-form dtlx-weekly-form grid [grid-template-columns:repeat(2,minmax(0,1fr))] [gap:0_20px] max-w-[1100px] [&>.dtlx-qldt-field:has(textarea)]:[grid-column:1/-1] [&>button]:[grid-column:1/-1] [&>button]:[justify-self:start] max-[640px]:[grid-template-columns:minmax(0,1fr)]"><input type="hidden" name="dtlx_qldt_csrf" value="${esc(csrf)}"><input type="hidden" name="operation_token" value="${esc(T)}"><input type="hidden" name="business_action" value="slot_weekly">`;
    h += `<div class="dtlx-qldt-field"><label>Giáo viên *</label><select name="teacher_id" required>${sel(d.teachers).map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select></div><div class="dtlx-qldt-field"><label>Loại *</label><select name="slot_type" required><option value="available">Nhận dạy (chỉ dạy trong các khung giờ này)</option><option value="unavailable">Nghỉ / không nhận dạy</option></select></div>`;
    h += `<fieldset class="[border:1px_solid_#dfe5ef] [border-radius:10px] [padding:8px_14px] [margin:10px_0] [&_legend]:font-bold [&_legend]:[padding:0_6px] [&_label]:inline-flex [&_label]:items-center [&_label]:gap-[6px] [&_label]:[margin:4px_14px_4px_0] [&_label]:font-semibold [&_input]:[width:auto]"><legend>Các thứ trong tuần *</legend>${[1, 2, 3, 4, 5, 6, 7].map((n) => `<label><input type="checkbox" name="weekdays[]" value="${n}"> ${WDN[n]}</label>`).join('')}</fieldset>`;
    h += `<div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>Khung 1: từ giờ *</label><input type="time" name="time_from" required></div><div class="dtlx-qldt-field"><label>Khung 1: đến giờ *</label><input type="time" name="time_to" required></div></div><div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>Khung 2: từ giờ (không bắt buộc)</label><input type="time" name="time_from2"></div><div class="dtlx-qldt-field"><label>Khung 2: đến giờ</label><input type="time" name="time_to2"></div></div>`;
    h += `<div class="dtlx-qldt-field"><label for="dtlx-wk-preset">Áp dụng trong</label><select id="dtlx-wk-preset"><option value="thang">Đến hết tháng này</option><option value="thangsau">Tháng sau</option><option value="3thang">3 tháng tới</option><option value="tuychon">Tùy chọn (chọn ngày bên dưới)</option></select></div><div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>Từ ngày *</label><input type="date" name="date_from" required value="${esc(today)}"></div><div class="dtlx-qldt-field"><label>Đến ngày *</label><input type="date" name="date_to" required value="${esc(end)}"></div></div><div class="dtlx-qldt-field"><label>Ghi chú</label><textarea name="reason" rows="3"></textarea></div><button class="dtlx-qldt-btn dtlx-qldt-btn-primary inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]">Lưu lịch cố định</button></form></div>`;
    h += `<script>(function(){var f=document.querySelector(".dtlx-weekly-form");if(!f)return;var p=document.getElementById("dtlx-wk-preset"),a=f.elements.date_from,b=f.elements.date_to,m={thang:["${today}","${end}"],thangsau:["${nmS}","${nmE}"],"3thang":["${today}","${t3}"]};p.addEventListener("change",function(){if(m[p.value]){a.value=m[p.value][0];b.value=m[p.value][1];}});})();</script>`;
    h += bizForm(csrf, T, 'Khai báo khung nhận dạy / nghỉ', 'slot_create', { teacher_id: { label: 'Giáo viên', type: 'select', required: true, options: sel(d.teachers) }, slot_type: { label: 'Loại', type: 'select', required: true, options: [['available', 'Nhận dạy'], ['unavailable', 'Nghỉ / không nhận dạy']] }, date_from: { label: 'Từ ngày', type: 'date', required: true, value: today }, date_to: { label: 'Đến ngày', type: 'date', required: true, value: today }, time_from: { label: 'Từ giờ', type: 'time', required: true }, time_to: { label: 'Đến giờ', type: 'time', required: true }, reason: { label: 'Nội dung', type: 'textarea', required: true } });
    h += bizTable(['Mã', 'Giáo viên', 'Loại', 'Ngày', 'Giờ', 'Trạng thái', 'Nội dung'], d.slotRows);
    if (d.admin) {
      h += bizForm(csrf, T, 'Duyệt / hủy khung giờ', 'slot_review', { slot_id: { label: 'Mã khai báo', type: 'number', required: true }, decision: { label: 'Quyết định', type: 'select', required: true, options: [['approved', 'Duyệt'], ['rejected', 'Từ chối'], ['cancelled', 'Hủy khung đã duyệt']] } });
      h += bizForm(csrf, T, 'Đối soát giờ dạy thực tế', 'payroll_create', { teacher_id: { label: 'Giáo viên', type: 'select', required: true, options: sel(d.teachers) }, date_from: { label: 'Từ ngày', type: 'date', required: true }, date_to: { label: 'Đến ngày', type: 'date', required: true }, rate: { label: 'Đơn giá mỗi giờ', type: 'number', required: true } }, 'Chỉ tính buổi đã có học viên điểm danh có mặt. Không lập trùng kỳ đã có bảng đối soát.');
      h += bizForm(csrf, T, 'Duyệt tiền dạy', 'payroll_review', { payroll_id: { label: 'Mã bảng đối soát', type: 'number', required: true }, decision: { label: 'Quyết định', type: 'select', required: true, options: DECISION } }, 'Duyệt tạo khoản phải trả; thanh toán tại Tài sản / công nợ để tránh ghi chi hai lần.');
      h += bizForm(csrf, T, 'Hồ sơ giáo viên công khai', 'profile', { teacher_id: { label: 'Giáo viên', type: 'select', required: true, options: sel(d.teachers) }, display_name: { label: 'Tên hiển thị', type: 'text', required: true }, bio: { label: 'Giới thiệu', type: 'textarea' }, experience: { label: 'Kinh nghiệm', type: 'text' }, area: { label: 'Khu vực dạy', type: 'text' }, license_classes: { label: 'Hạng nhận dạy', type: 'text' }, contact_phone: { label: 'Điện thoại công khai', type: 'text' }, contact_email: { label: 'Thư điện tử công khai', type: 'text' }, accepting: { label: 'Đang nhận học viên', type: 'checkbox' }, published: { label: 'Cho phép công bố hồ sơ', type: 'checkbox' } }, 'Chỉ thông tin được nhập ở đây được công khai. Mã nhúng [dtlx_giao_vien] có thể đặt trên trang do trung tâm chọn; không tự thay đổi trang chủ.');
      for (const p of d.profiles as any[]) h += `<p><a target="_blank" href="/?dtlx_giao_vien=${p.id}">Hồ sơ công khai: ${esc(p.name)}</a></p>`;
    }
    return h + bizTable(['Mã', 'Giáo viên', 'Kỳ', 'Giờ', 'Tiền dạy', 'Trạng thái', 'Mã phải trả'], (d.payrollRows as any[]).map((x) => [x[0], x[1], x[2], x[3], x[4], x[5], x[6]])) + layoutEnd();
  },

  async post(c, form) {
    const act = String(form.get('business_action') ?? ''), body: Record<string, any> = {};
    for (const [k, v] of form.entries()) { if (typeof v !== 'string' || ['dtlx_qldt_csrf', 'business_action'].includes(k)) continue; if (k === 'weekdays[]') (body.weekdays ??= []).push(v); else body[k] = v; }
    const done = (r: any) => redirect(url(SLUG, r.status < 400 ? { msg: 'Đã lưu nghiệp vụ.', type: 'success' } : { msg: r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.', type: 'error' }));
    switch (act) {
      case 'slot_weekly': return done(await api<any>(c, '/teacher-hub/weekly', { body }));
      case 'slot_review': return done(await api<any>(c, '/teacher-hub/slot-review', { body }));
      case 'schedule_propose': return done(await api<any>(c, '/teacher-hub/propose', { body }));
      case 'schedule_review': return done(await api<any>(c, '/teacher-hub/schedule-review', { body }));
      case 'payroll_create': return done(await api<any>(c, '/accounting/payroll-create', { body }));
      case 'payroll_review': return done(await api<any>(c, '/accounting/payroll-review', { body }));
      case 'profile': return done(await api<any>(c, '/accounting/profile', { body }));
      case 'slot_create': return done(await api<any>(c, '/teacher-slots', { body: { teacherId: Number(body.teacher_id), slotType: body.slot_type, dateFrom: body.date_from, dateTo: body.date_to, timeFrom: body.time_from, timeTo: body.time_to, reason: body.reason } }));
      default: return redirect(url(SLUG, { msg: 'Thao tác không thuộc màn hình này.', type: 'error' }));
    }
  },
};
