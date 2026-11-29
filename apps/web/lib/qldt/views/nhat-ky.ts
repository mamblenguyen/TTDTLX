/** Nhật ký hệ thống – port của views/nhat-ky.php. */
import { esc, numberFormat, url } from '../html';
import { assetUrl } from '../assets';
import { api } from '../session';
import { layoutEnd, layoutStart } from '../layout';
import type { View } from '../router';

const SLUG = 'nhat-ky';
/** Lần đầu hiện 20 dòng, mỗi lần "Tải thêm" lấy 10 dòng cũ hơn. */
const FIRST = 20, MORE = 10;
const dmyHms = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)} ${s.slice(11, 19)}`;

export const view: View = {
  async get(c) {
    const partial = c.q.get('partial') === '1';   // lấy thêm các dòng cũ hơn (JSON)
    const r = await api<any>(c, '/audit-page', { query: { module: c.q.get('module') ?? undefined, limit: String(partial ? MORE : FIRST), before: partial ? c.q.get('before') ?? undefined : undefined } });
    if (r.status >= 400) return new Response(null, { status: 303, headers: { location: url('dashboard', { msg: r.data?.message || 'Bạn không có quyền.', type: 'error' }) } });
    const d = r.data;
    const rowHtml = (l: any) => `<tr><td>${esc(l.at ? dmyHms(l.at) : '—')}</td><td>${esc(l.actor)}</td><td><span class="dtlx-qldt-badge ${l.action === 'Xóa' ? 'dtlx-qldt-badge-red' : l.action === 'Thêm mới' ? 'dtlx-qldt-badge-green' : 'dtlx-qldt-badge-blue'}">${esc(l.action)}</span></td><td>${esc(l.module)}</td><td>${esc(l.title)} <small>#${l.id}</small></td><td>${esc(l.ip)}</td></tr>`;
    const lastId = d.rows.length ? Number(d.rows[d.rows.length - 1].logId) : 0;
    if (partial) return new Response(JSON.stringify({ html: (d.rows as any[]).map(rowHtml).join(''), count: d.rows.length, lastId, total: d.total, hasMore: d.remaining > 0 }), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
    let h = layoutStart(c, SLUG, 'Nhật ký hệ thống');
    h += `<div class="dtlx-qldt-toolbar"><form method="get" class="dtlx-qldt-inline-filter"><input type="hidden" name="dtlx_qldt" value="nhat-ky"><select name="module"><option value="">Tất cả phân hệ</option>${(d.modules as string[]).map((m) => `<option${m === d.module ? ' selected' : ''}>${esc(m)}</option>`).join('')}</select><button class="dtlx-qldt-btn inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]">Lọc</button></form><span>${numberFormat(d.total)} hoạt động</span></div>`;
    h += '<div class="dtlx-qldt-table-wrap"><table class="dtlx-qldt-table" data-no-page><thead><tr><th>Thời gian</th><th>Người thực hiện</th><th>Hành động</th><th>Module</th><th>Đối tượng</th><th>IP</th></tr></thead><tbody>';
    for (const l of d.rows as any[]) h += rowHtml(l);
    if (!d.rows.length) h += '<tr><td colspan="6" class="dtlx-qldt-table-empty">Chưa có hoạt động nào.</td></tr>';
    h += '</tbody></table></div>';
    if (d.rows.length) {
      const base = url(SLUG, { module: d.module, partial: 1 });
      h += `<div class="dtlx-loadmore dtlx-no-print" id="dtlx-loadmore" data-url="${esc(base)}" data-last="${lastId}" data-shown="${d.rows.length}">
<link rel="stylesheet" href="${assetUrl('/legacy/inline/nhat-ky.css')}">
<button type="button" class="dtlx-qldt-btn inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]"${d.remaining > 0 ? '' : ' hidden'}>Tải thêm ${MORE} bản ghi</button><span class="dtlx-loadmore-info">Đang hiện ${d.rows.length} / ${numberFormat(d.total)} hoạt động</span></div>
<script>(function(){var box=document.getElementById('dtlx-loadmore');if(!box)return;var btn=box.querySelector('button'),info=box.querySelector('.dtlx-loadmore-info'),table=document.querySelector('table.dtlx-qldt-table'),tb=table&&table.tBodies[0],last=box.dataset.last,shown=Number(box.dataset.shown),busy=false,label=btn.textContent;if(!tb)return;
btn.addEventListener('click',function(){if(busy)return;busy=true;btn.disabled=true;btn.textContent='Đang tải…';
fetch(box.dataset.url+'&before='+last,{credentials:'same-origin',headers:{accept:'application/json'}}).then(function(r){if(!r.ok)throw new Error('x');return r.json();}).then(function(d){tb.insertAdjacentHTML('beforeend',d.html);last=d.lastId;shown+=d.count;info.textContent='Đang hiện '+shown+' / '+d.total+' hoạt động';if(d.hasMore){btn.textContent=label;btn.disabled=false;}else{btn.hidden=true;}delete table.dataset.mobileDone;if(window.dtlxMobile)window.dtlxMobile.refresh();if(window.dtlxTables)window.dtlxTables.init(table);}).catch(function(){btn.textContent='Không tải được, bấm để thử lại';btn.disabled=false;}).then(function(){busy=false;});});})();</script>`;
    }
    return h + layoutEnd();
  },
};
