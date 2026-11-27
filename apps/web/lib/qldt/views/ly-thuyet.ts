/** Lịch lý thuyết cố định: trang của học viên (chọn online/trực tiếp, xác nhận tham gia) và thẻ xem trong hồ sơ học viên (kèm nút gửi Zalo). */
import { dmy, esc, url } from '../html';
import { api } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import type { Ctx } from '../session';
import type { View } from '../router';

const WD = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
const wd = (d: string) => WD[new Date(d + 'T12:00:00Z').getUTCDay()];
const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store' } });
const csrf = (c: Ctx) => `<input type="hidden" name="dtlx_qldt_csrf" value="${esc(c.me!.csrf)}">`;
const fail = (r: any) => r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.';
export const COPY_SCRIPT = `<script>(function(){document.querySelectorAll('[data-zalo-copy]').forEach(function(b){b.addEventListener('click',function(){var t=document.getElementById(b.getAttribute('data-zalo-copy'));if(!t)return;t.select();var ok=function(){var o=b.textContent;b.textContent='Đã sao chép';setTimeout(function(){b.textContent=o},1500)};if(navigator.clipboard){navigator.clipboard.writeText(t.value).then(ok,function(){document.execCommand('copy');ok()})}else{document.execCommand('copy');ok()}})})})();</script>`;

const where = (s: any) => s.mode === 'online'
  ? (s.joinUrl ? `<a target="_blank" rel="noopener" href="${esc(s.joinUrl)}">Vào lớp học online</a>${s.passcode ? `<br><small>Mật khẩu: ${esc(s.passcode)}</small>` : ''}` : '<small>Link học sẽ được gửi sau</small>')
  : esc(s.place || 'Địa điểm sẽ được thông báo');

/** Bảng các buổi; `student` bật cột thao tác "Xác nhận tham gia". */
function table(c: Ctx, p: any, student: boolean): string {
  const state = (s: any) => s.confirmed ? '<span class="dtlx-qldt-badge dtlx-qldt-badge-green">Đã xác nhận</span>' : s.absent ? '<span class="dtlx-qldt-badge dtlx-qldt-badge-gray">Không xác nhận</span>' : '<span class="dtlx-qldt-badge dtlx-qldt-badge-blue">Chờ xác nhận</span>';
  const act = (s: any) => !student ? '' : s.canConfirm
    ? `<form method="post" class="dtlx-qldt-inline-filter">${csrf(c)}<input type="hidden" name="do" value="confirm"><input type="hidden" name="session_id" value="${s.id}"><button class="dtlx-qldt-btn dtlx-qldt-btn-primary dtlx-qldt-btn-sm">Xác nhận tham gia</button></form>`
    : '—';
  return `<div class="dtlx-qldt-table-wrap"><table class="dtlx-qldt-table"><thead><tr><th>Buổi</th><th>Ngày</th><th>Giờ</th><th>Hình thức</th><th>Link / Địa điểm</th><th>Giáo viên</th><th>Trạng thái</th>${student ? '<th>Thao tác</th>' : ''}</tr></thead><tbody>${
    (p.sessions as any[]).map((s) => `<tr><td>${s.no}/${p.total}</td><td>${esc(wd(s.date))} ${esc(dmy(s.date))}</td><td>${esc(s.start + ' - ' + s.end)}</td><td>${esc(s.modeLabel)}</td><td>${where(s)}</td><td>${esc(s.teacher || '—')}</td><td>${state(s)}</td>${student ? `<td>${act(s)}</td>` : ''}</tr>`).join('') || `<tr><td colspan="${student ? 8 : 7}" class="dtlx-qldt-table-empty">Chưa có buổi nào.</td></tr>`}</tbody></table></div>`;
}

/** Thẻ trong hồ sơ học viên (văn phòng): lịch + soạn tin Zalo kèm link học để gửi tay. */
export async function officeCard(c: Ctx, studentId: number): Promise<string> {
  const r = await api<any>(c, `/theory/students/${studentId}`);
  if (r.status !== 200 || !r.data.enabled || !r.data.eligible) return '';
  const p = r.data, z = p.zalo;
  let h = `<div class="dtlx-qldt-card" id="ly-thuyet"><h2>Lịch học lý thuyết</h2>`;
  if (!p.mode) return h + `<p>${p.pendingMode ? `Đã chọn <strong>${esc(p.pendingLabel)}</strong>, đang chờ duyệt xếp lịch vào thứ Hai.` : 'Chưa chọn hình thức học lý thuyết (online / trực tiếp).'} Duyệt ở mục <a href="${esc(url('duyet-ly-thuyet'))}">Duyệt lịch lý thuyết</a> để hệ thống xếp ${p.total} buổi.</p></div>`;
  h += `<p><strong>${esc(p.modeLabel)}</strong> · đã xác nhận ${p.confirmedCount}/${p.total} buổi${p.finished ? ' · <strong>đã hết chuỗi buổi — tiến độ lý thuyết mặc định hoàn thành</strong>' : ''}</p>${table(c, p, false)}`;
  if (z.text) {
    h += `<div class="dtlx-qldt-field" style="margin-top:12px"><label for="zalo-lt-${studentId}">Tin gửi học viên (kèm link học / địa chỉ)</label><textarea id="zalo-lt-${studentId}" rows="9" readonly>${esc(z.text)}</textarea></div><div class="dtlx-qldt-form-actions">`
      + `<button type="button" class="dtlx-qldt-btn dtlx-qldt-btn-primary" data-zalo-copy="zalo-lt-${studentId}">Sao chép nội dung</button>`
      + (z.link ? `<a class="dtlx-qldt-btn" target="_blank" rel="noopener" href="${esc(z.link)}">Mở Zalo ${esc(z.phone)}</a>` : '<small>Học viên chưa có số điện thoại Zalo hợp lệ.</small>') + `</div>${COPY_SCRIPT}`;
  }
  return h + '</div>';
}

export const view: View = {
  async get(c) {
    const r = await api<any>(c, '/theory/me');
    if (r.status >= 400) return redirect(url('dashboard', { msg: fail(r), type: 'error' }));
    const p = r.data;
    let h = layoutStart(c, 'ly-thuyet', 'Lịch học lý thuyết') + flash(c) + `<div class="dtlx-qldt-card"><h2>Lịch học lý thuyết</h2>`;
    if (!p.enabled || !p.eligible) return h + '<p>Hạng đăng ký của bạn không học lý thuyết theo lịch cố định của trung tâm.</p></div>' + layoutEnd();
    const modes: [string, string][] = [['offline', p.modes.offline], ['online', p.modes.online]];
    const choose = (title: string) => `<p>${title}</p><div style="display:flex;gap:12px;flex-wrap:wrap">${modes.map(([m, l]) => `<form method="post" class="dtlx-qldt-form dtlx-qldt-card" style="flex:1;min-width:240px">${csrf(c)}<input type="hidden" name="do" value="enroll"><input type="hidden" name="mode" value="${m}"><strong>${esc(l)}</strong><p>${p.total} buổi, mỗi tuần một buổi</p><button class="dtlx-qldt-btn dtlx-qldt-btn-primary"${p.pendingMode === m ? ' disabled' : ''}>${p.pendingMode === m ? 'Đang chọn' : 'Chọn ' + esc(l.split(' (')[0].toLowerCase())}</button></form>`).join('')}</div>`;
    if (!p.mode) return h + (p.pendingMode ? `<p>Bạn đã chọn <strong>${esc(p.pendingLabel)}</strong>. Trung tâm duyệt và xếp lịch vào thứ Hai hằng tuần, bạn sẽ nhận thông báo kèm ngày giờ và link học. Bạn vẫn có thể đổi lựa chọn trước khi được duyệt.</p>` : '') + choose(p.pendingMode ? 'Đổi hình thức học:' : 'Chọn hình thức học lý thuyết. Trung tâm sẽ duyệt và xếp lịch cho bạn vào thứ Hai hằng tuần.') + '</div>' + layoutEnd();
    h += `<p><strong>${esc(p.modeLabel)}</strong> · bạn đã xác nhận ${p.confirmedCount}/${p.total} buổi.</p>${table(c, p, true)}`
      + `<p class="description">Bấm <strong>Xác nhận tham gia</strong> để báo bạn sẽ đến học (xác nhận được ngay khi đã có lịch). Việc xác nhận <strong>không ảnh hưởng tiến độ</strong>. Hết ${p.total} tuần, tiến độ lý thuyết tự động được tính hoàn thành, kể cả khi bạn vắng một số buổi.</p></div>`;
    if (!p.finished) h += '<p class="description">Muốn đổi hình thức học, hãy liên hệ trung tâm.</p>';
    return h + layoutEnd();
  },

  async post(c, form) {
    const kind = String(form.get('do') ?? '');
    const r = kind === 'confirm'
      ? await api<any>(c, `/theory/sessions/${Number(form.get('session_id')) || 0}/confirm`, { body: {} })
      : await api<any>(c, '/theory/me/enroll', { body: { mode: String(form.get('mode') ?? '') } });
    if (r.status >= 400) return redirect(url('ly-thuyet', { msg: fail(r), type: 'error' }));
    return redirect(url('ly-thuyet', { msg: kind === 'confirm' ? 'Đã xác nhận tham gia buổi học.' : `Đã ghi nhận bạn chọn ${String(r.data.pendingLabel || r.data.modeLabel).toLowerCase()}. Trung tâm sẽ duyệt và xếp lịch vào thứ Hai.` }));
  },
};
