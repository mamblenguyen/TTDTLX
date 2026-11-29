/** Báo khách qua Zalo – hàng đợi các tin người sắp lịch phải báo tay cho học viên không dùng app. */
import { esc, url } from '../html';
import { api } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import type { View } from '../router';

const SLUG = 'bao-zalo';
const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store' } });
const csrf = (c: any) => `<input type="hidden" name="dtlx_qldt_csrf" value="${esc(c.me.csrf)}">`;
const STATUS: [string, string][] = [['pending', 'Đang chờ'], ['done', 'Đã báo'], ['skipped', 'Đã bỏ qua']];
const COPY_SCRIPT = `<script>(function(){document.querySelectorAll('[data-zalo-copy]').forEach(function(b){b.addEventListener('click',function(){var t=document.getElementById(b.getAttribute('data-zalo-copy'));if(!t)return;t.select();var ok=function(){var o=b.textContent;b.textContent='Đã sao chép';setTimeout(function(){b.textContent=o},1500)};if(navigator.clipboard){navigator.clipboard.writeText(t.value).then(ok,function(){document.execCommand('copy');ok()})}else{document.execCommand('copy');ok()}})})})();</script>`;

export const view: View = {
  async get(c) {
    if (c.me!.role === 'hoc_vien' || c.me!.role === 'giao_vien') return redirect(url('dashboard'));
    const status = ['pending', 'done', 'skipped'].includes(c.q.get('status') ?? '') ? c.q.get('status')! : 'pending', mine = c.q.get('mine') === '1';
    const r = await api<any>(c, '/zalo-tasks', { query: { status, mine: mine ? '1' : undefined } });
    const items: any[] = r.data?.items ?? [], sum = r.data?.summary ?? { pending: 0, doneToday: 0, skippedToday: 0, overdue: 0 };
    let h = layoutStart(c, SLUG, 'Báo khách qua Zalo') + flash(c);
    h += `<div class="dtlx-qldt-card dtlx-qldt-note">Danh sách học viên cần <strong>báo tay qua Zalo</strong>: khách chọn nhận qua Zalo, chưa cài app, lâu không mở app, hoặc tin Zalo tự động gửi lỗi. Bấm <em>Mở Zalo</em>, dán nội dung đã soạn sẵn rồi bấm <em>Đã báo</em>.</div>`;
    h += `<div class="dtlx-qldt-card"><strong>Hôm nay:</strong> ${sum.pending} đang chờ${sum.overdue ? ` (<span class="dtlx-qldt-badge dtlx-qldt-badge-red">${sum.overdue} quá 2 giờ</span>)` : ''} · ${sum.doneToday} đã báo · ${sum.skippedToday} bỏ qua</div>`;
    h += '<nav class="dtlx-qldt-subtabs dtlx-no-print" aria-label="Trạng thái">';
    for (const [k, label] of STATUS) h += `<a href="${esc(url(SLUG, { status: k, mine: mine ? 1 : undefined }))}" class="${k === status ? 'is-active' : ''}">${esc(label)}</a>`;
    if (c.me!.role === 'sap_lich') h += `<a href="${esc(url(SLUG, { status, mine: mine ? undefined : 1 }))}" class="${mine ? 'is-active' : ''}">${mine ? '✓ ' : ''}Chỉ việc của tôi</a>`;
    h += '</nav>';
    const oa = await api<any>(c, '/zalo-oa/contacts'), un: any[] = oa.data?.unlinked ?? [];
    if (un.length) {
      h += `<div class="dtlx-qldt-card"><h3>Người đã nhắn OA, chưa gắn hồ sơ (${un.length})</h3><p class="description">Nhập mã hồ sơ (HV-…) hoặc số điện thoại học viên để gắn. Gắn xong, tin gửi cho học viên đó sẽ đi thẳng qua OA khi còn trong khung ${esc(String(oa.data.windowHours))} giờ.</p>`
        + un.map((u) => `<form method="post" class="dtlx-qldt-inline-filter" style="margin:6px 0;align-items:center">${csrf(c)}<input type="hidden" name="act" value="link"><input type="hidden" name="contact" value="${u.id}"><span style="min-width:160px"><strong>Zalo ${esc(u.userId.slice(-6))}</strong><br><small>${esc(u.lastAt)}${u.inWindow ? '' : ' · hết khung'}</small></span><span style="flex:1 1 200px;min-width:0">${esc(u.lastText || '(chưa có nội dung)')}</span><input name="ref" placeholder="Mã hồ sơ hoặc số điện thoại" required><button class="dtlx-qldt-btn dtlx-qldt-btn-sm dtlx-qldt-btn-primary">Gắn</button></form>`).join('') + '</div>';
    }
    if (!items.length) h += `<p class="dtlx-qldt-notice-empty">${status === 'pending' ? 'Không có học viên nào cần báo Zalo.' : 'Chưa có mục nào.'}</p>`;
    for (const t of items) {
      h += `<section class="dtlx-qldt-card${t.overdue ? ' is-overdue' : ''}" id="zalo-${t.id}"><h3>${esc(t.name)}${t.code ? ` <small>${esc(t.code)}</small>` : ''} ${t.overdue ? '<span class="dtlx-qldt-badge dtlx-qldt-badge-red">Quá hạn báo</span>' : ''}</h3>`;
      h += `<p><span class="dtlx-qldt-badge dtlx-qldt-badge-blue">${esc(t.reasonLabel)}</span> · ${esc(t.phone || 'chưa có số điện thoại')}${t.owner ? ' · phụ trách: ' + esc(t.owner) : ''} · ${t.count} thay đổi · từ ${esc(t.at)}${t.nextIn !== null && t.nextIn <= 180 ? ` · <strong>học ${t.nextIn <= 0 ? 'đang diễn ra' : 'sau ' + t.nextIn + ' phút'}</strong>` : ''}</p>`;
      h += `<textarea id="zalo-text-${t.id}" rows="${Math.min(10, 3 + t.count)}" readonly style="width:100%">${esc(t.text)}</textarea>`;
      if (t.status === 'pending') {
        h += '<div class="dtlx-qldt-actions" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">';
        h += `<button type="button" class="dtlx-qldt-btn dtlx-qldt-btn-sm" data-zalo-copy="zalo-text-${t.id}">Sao chép nội dung</button>`;
        h += t.link ? `<a class="dtlx-qldt-btn dtlx-qldt-btn-sm" href="${esc(t.link)}" target="_blank" rel="noopener">Mở Zalo</a>` : '<span class="description">Thiếu/sai số điện thoại – không mở được Zalo.</span>';
        h += `<form method="post">${csrf(c)}<input type="hidden" name="act" value="done"><input type="hidden" name="id" value="${t.id}"><button class="dtlx-qldt-btn dtlx-qldt-btn-sm dtlx-qldt-btn-primary">Đã báo</button></form>`;
        h += `<form method="post" style="display:flex;gap:4px">${csrf(c)}<input type="hidden" name="act" value="skip"><input type="hidden" name="id" value="${t.id}"><input name="note" placeholder="Lý do bỏ qua" required maxlength="200"><button class="dtlx-qldt-btn dtlx-qldt-btn-sm dtlx-qldt-btn-danger">Bỏ qua</button></form></div>`;
      } else h += `<p class="description">${status === 'done' ? 'Đã báo' : 'Bỏ qua'} lúc ${esc(t.doneAt)}${t.note ? ' · ' + esc(t.note) : ''}</p>`;
      h += '</section>';
    }
    return h + COPY_SCRIPT + layoutEnd();
  },
  async post(c, form) {
    const act = String(form.get('act') ?? ''), id = parseInt(String(form.get('id') ?? '0'), 10) || 0;
    if (act === 'link' || act === 'unlink') {
      const cid = parseInt(String(form.get('contact') ?? '0'), 10) || 0;
      const r = await api<any>(c, `/zalo-oa/contacts/${cid}/${act}`, { method: 'POST', body: { ref: String(form.get('ref') ?? '') } });
      return redirect(url(SLUG, r.status < 400 ? { msg: r.data?.message ?? 'Đã lưu.' } : { msg: r.data?.message ?? 'Không gắn được.', type: 'error' }));
    }
    if (!id || !['done', 'skip'].includes(act)) return redirect(url(SLUG, { msg: 'Yêu cầu không hợp lệ.', type: 'error' }));
    const r = await api<any>(c, `/zalo-tasks/${id}/${act}`, { method: 'POST', body: { note: String(form.get('note') ?? '') } });
    if (r.status >= 400) return redirect(url(SLUG, { msg: r.data?.message ?? 'Không cập nhật được.', type: 'error' }));
    return redirect(url(SLUG, { msg: act === 'done' ? 'Đã ghi nhận đã báo khách.' : 'Đã bỏ qua mục này.' }));
  },
};
