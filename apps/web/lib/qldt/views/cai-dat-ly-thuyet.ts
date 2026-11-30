/** Cài đặt → Lịch lý thuyết: thứ, giờ, địa chỉ, link học dùng chung cho mọi học viên. */
import { esc, url } from '../html';
import { api, isAdmin } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import type { View } from '../router';

const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store' } });
const WD = ['', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ nhật'];
const fail = (r: any) => r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.';

export const view: View = {
  async get(c) {
    const r = await api<any>(c, '/theory/config');
    if (r.status >= 400) return redirect(url('dashboard', { msg: fail(r), type: 'error' }));
    const { config: g, teacher, teachers } = r.data as { config: any; teacher: { id: number; name: string } | null; teachers: { id: number; name: string; type: string }[] };
    const admin = isAdmin(c.me), dis = admin ? '' : ' disabled';
    const mode = (k: 'online' | 'offline', title: string) => {
      const m = g[k];
      return `<div class="dtlx-qldt-card"><h2>${title}</h2><div class="dtlx-qldt-field-row">
<div class="dtlx-qldt-field"><label>Ngày học trong tuần</label><select name="${k}_weekday"${dis}>${[1, 2, 3, 4, 5, 6, 7].map((d) => `<option value="${d}"${m.weekday === d ? ' selected' : ''}>${WD[d]}</option>`).join('')}</select></div>
<div class="dtlx-qldt-field"><label>Giờ bắt đầu</label><input type="time" name="${k}_start" value="${esc(m.start)}"${dis}></div>
<div class="dtlx-qldt-field"><label>Giờ kết thúc</label><input type="time" name="${k}_end" value="${esc(m.end)}"${dis}></div></div>
${k === 'online'
    ? `<div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>Link học (Zoom, Google Meet…)</label><input name="online_joinUrl" value="${esc(m.joinUrl)}" placeholder="https://"${dis}></div><div class="dtlx-qldt-field"><label>Mật khẩu phòng học (nếu có)</label><input name="online_passcode" value="${esc(m.passcode)}"${dis}></div></div>`
    : `<div class="dtlx-qldt-field"><label>Địa chỉ phòng học</label><input name="offline_place" value="${esc(m.place)}"${dis}></div>`}</div>`;
    };
    let h = layoutStart(c, 'cai-dat-ly-thuyet', 'Lịch lý thuyết') + flash(c);
    h += `<form method="post" class="dtlx-qldt-form"><input type="hidden" name="dtlx_qldt_csrf" value="${esc(c.me!.csrf)}">`;
    h += `<div class="dtlx-qldt-card"><h2>Lịch học lý thuyết cố định</h2><p><strong>Mỗi buổi lý thuyết là một buổi chung: tất cả học viên học chung với một giáo viên và một link học</strong> (nhập bên dưới). Khi văn phòng duyệt lịch cho học viên, hệ thống tự xếp ${g.sessions} buổi liên tiếp, mỗi tuần một buổi, theo thứ và giờ dưới đây. Đổi giờ, địa chỉ, link hoặc giáo viên sẽ áp dụng ngay cho các buổi chưa diễn ra; đổi thứ chỉ áp dụng cho học viên xếp lịch sau đó.</p>
<div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>Số buổi mỗi học viên</label><input type="number" min="1" max="24" name="sessions" value="${g.sessions}"${dis}></div>
<div class="dtlx-qldt-field"><label>Đăng ký sát giờ: cần trước giờ học tối thiểu (giờ)</label><input type="number" min="0" max="168" name="leadHours" value="${g.leadHours}"${dis}><small>Ít hơn mức này thì buổi đầu lùi sang tuần sau.</small></div>
<div class="dtlx-qldt-field"><label>Giáo viên lý thuyết</label><select name="teacherId"${dis}><option value="0">Tự chọn giáo viên lý thuyết đang làm việc${teacher && !g.teacherId ? ' (hiện: ' + esc(teacher.name) + ')' : ''}</option>${teachers.map((t) => `<option value="${t.id}"${g.teacherId === t.id ? ' selected' : ''}>${esc(t.name)}${t.type ? ' · ' + esc(t.type) : ''}</option>`).join('')}</select></div></div>
<label><input type="checkbox" name="enabled" value="1"${g.enabled ? ' checked' : ''}${dis}> Bật xếp lịch lý thuyết tự động</label>
<p class="description">Áp dụng cho hạng: ${esc((g.licenses as string[]).join(', '))}.${teacher ? '' : ' <strong>Chưa có giáo viên lý thuyết đang làm việc — các buổi sẽ chưa gán giáo viên.</strong>'}</p></div>`;
    h += mode('online', 'Học online') + mode('offline', 'Học trực tiếp');
    if (admin) h += '<div class="dtlx-qldt-form-actions"><button class="dtlx-qldt-btn dtlx-qldt-btn-primary inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]">Lưu lịch lý thuyết</button></div>';
    return h + '</form>' + layoutEnd();
  },

  async post(c, form) {
    const f = (k: string) => String(form.get(k) ?? '');
    const mode = (k: 'online' | 'offline') => ({ weekday: Number(f(k + '_weekday')), start: f(k + '_start'), end: f(k + '_end'), place: f(k + '_place'), joinUrl: f(k + '_joinUrl'), passcode: f(k + '_passcode') });
    const r = await api<any>(c, '/theory/config', { method: 'PUT', body: { enabled: form.get('enabled') === '1', sessions: Number(f('sessions')), leadHours: Number(f('leadHours')), teacherId: Number(f('teacherId')), online: mode('online'), offline: mode('offline') } });
    return redirect(url('cai-dat-ly-thuyet', r.status < 400 ? { msg: r.data.message } : { msg: fail(r), type: 'error' }));
  },
};
