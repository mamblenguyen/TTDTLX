/** Thông báo và cảnh báo – port của views/thong-bao.php. */
import { esc, url } from '../html';
import { api } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import type { View } from '../router';

const SLUG = 'thong-bao';
const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store' } });
const TYPES: Record<string, string> = { expiry: 'Giấy tờ sắp hết hạn', absence: 'Vắng học', request: 'Đơn trực tuyến', feedback: 'Nhận xét giáo viên', payment: 'Xác nhận thanh toán', reminder: 'Nhắc lịch học', debt: 'Nhắc học phí' };
const translate = (t: string) => String(t ?? '').replace(/approved/gi, 'đã duyệt').replace(/rejected/gi, 'đã từ chối').replace(/pending/gi, 'đang chờ').replace(/unread/gi, 'chưa đọc').replace(/\bread\b/gi, 'đã đọc');
const dmyHm = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)} ${s.slice(11, 16)}`;

export const view: View = {
  async get(c) {
    const nonce = c.q.get('_wpnonce') ?? '';
    const read = parseInt(c.q.get('read') ?? '0', 10) || 0, del = parseInt(c.q.get('delete') ?? '0', 10) || 0;
    if (read && nonce === c.me!.csrf) { await api(c, `/notices/${read}/mark-read`, { method: 'POST', body: {} }); return redirect(url(SLUG, { msg: 'Đã đánh dấu thông báo là đã đọc.' })); }
    if (del && nonce === c.me!.csrf) { await api(c, `/notices/${del}`, { method: 'DELETE' }); return redirect(url(SLUG, { msg: 'Đã xóa thông báo.' })); }
    const r = await api<any[]>(c, '/notices');
    const rows = Array.isArray(r.data) ? r.data : [];
    let h = layoutStart(c, SLUG, 'Thông báo và cảnh báo') + flash(c);
    h += '<div class="dtlx-qldt-card dtlx-qldt-note">Hệ thống quét giấy tờ hết hạn mỗi ngày. Thông báo chưa đọc được ưu tiên ở đầu danh sách.</div><div class="dtlx-qldt-notice-list">';
    for (const n of rows) {
      const badge = ['expiry', 'debt', 'absence'].includes(n.type) ? 'dtlx-qldt-badge-red' : 'dtlx-qldt-badge-blue';
      h += `<article class="dtlx-qldt-notice ${n.read ? '' : 'is-unread'}"><div class="dtlx-qldt-notice-content"><span class="dtlx-qldt-badge ${badge}">${esc(TYPES[n.type] ?? 'Thông báo hệ thống')}</span><h3>${esc(translate(n.title))}</h3><p>${esc(translate(n.message))}</p><small>${esc(dmyHm(n.at))}</small></div><div class="dtlx-qldt-notice-actions">`;
      if (!n.read) h += `<a class="dtlx-qldt-btn dtlx-qldt-btn-sm" href="${esc(url(SLUG, { read: n.id, _wpnonce: c.me!.csrf }))}">Đã đọc</a>`;
      h += `<a class="dtlx-qldt-btn dtlx-qldt-btn-sm dtlx-qldt-btn-danger" data-dtlx-confirm="Xóa thông báo này? Thao tác không thể hoàn tác." href="${esc(url(SLUG, { delete: n.id, _wpnonce: c.me!.csrf }))}">Xóa</a></div></article>`;
    }
    if (!rows.length) h += '<p class="dtlx-qldt-notice-empty">Chưa có thông báo.</p>';
    return h + '</div>' + layoutEnd();
  },
};
