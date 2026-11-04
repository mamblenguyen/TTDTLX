/** Nhật ký hệ thống – port của views/nhat-ky.php. */
import { esc, numberFormat, url } from '../html';
import { api } from '../session';
import { layoutEnd, layoutStart } from '../layout';
import type { View } from '../router';

const SLUG = 'nhat-ky';
const dmyHms = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)} ${s.slice(11, 19)}`;

export const view: View = {
  async get(c) {
    const r = await api<any>(c, '/audit-page', { query: { module: c.q.get('module') ?? undefined, paged: c.q.get('paged') ?? undefined } });
    if (r.status >= 400) return new Response(null, { status: 303, headers: { location: url('dashboard', { msg: r.data?.message || 'Bạn không có quyền.', type: 'error' }) } });
    const d = r.data;
    let h = layoutStart(c, SLUG, 'Nhật ký hệ thống');
    h += `<div class="dtlx-qldt-toolbar"><form method="get" class="dtlx-qldt-inline-filter"><input type="hidden" name="dtlx_qldt" value="nhat-ky"><select name="module"><option value="">Tất cả phân hệ</option>${(d.modules as string[]).map((m) => `<option${m === d.module ? ' selected' : ''}>${esc(m)}</option>`).join('')}</select><button class="dtlx-qldt-btn">Lọc</button></form><span>${numberFormat(d.total)} hoạt động</span></div>`;
    h += '<div class="dtlx-qldt-table-wrap"><table class="dtlx-qldt-table"><thead><tr><th>Thời gian</th><th>Người thực hiện</th><th>Hành động</th><th>Module</th><th>Đối tượng</th><th>IP</th></tr></thead><tbody>';
    for (const l of d.rows as any[]) h += `<tr><td>${esc(l.at ? dmyHms(l.at) : '—')}</td><td>${esc(l.actor)}</td><td><span class="dtlx-qldt-badge ${l.action === 'Xóa' ? 'dtlx-qldt-badge-red' : l.action === 'Thêm mới' ? 'dtlx-qldt-badge-green' : 'dtlx-qldt-badge-blue'}">${esc(l.action)}</span></td><td>${esc(l.module)}</td><td>${esc(l.title)} <small>#${l.id}</small></td><td>${esc(l.ip)}</td></tr>`;
    if (!d.rows.length) h += '<tr><td colspan="6" class="dtlx-qldt-table-empty">Chưa có hoạt động nào.</td></tr>';
    h += '</tbody></table></div>';
    if (d.total > d.limit) { h += '<div class="dtlx-qldt-pagination">'; for (let i = 1; i <= Math.ceil(d.total / d.limit); i++) h += `<a class="${i === d.page ? 'is-active' : ''}" href="${esc(url(SLUG, { module: d.module, paged: i }))}">${i}</a>`; h += '</div>'; }
    return h + layoutEnd();
  },
};
