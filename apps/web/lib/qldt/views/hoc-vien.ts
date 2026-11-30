/** views/hoc-vien.php – điều hướng theo ?action=danh-sach|them|sua|xem|xoa|in-don. (Bước 1a: danh sách + gán phụ trách + lưu trữ.) */
import { esc, numberFormat, url } from '../html';
import { assetUrl } from '../assets';
import { Ctx, api, apiForm, isAdmin, isOffice, isScheduler } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import { STUDENT_STATUS as STUDENT_STATUSES } from '../../constants';
import type { View } from '../router';
import { render as renderForm, saveDraft } from './hoc-vien-form';
import { detail as renderDetail, printForm } from './hoc-vien-detail';

const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store' } });
const csrf = (c: Ctx) => `<input type="hidden" name="dtlx_qldt_csrf" value="${esc(c.me!.csrf)}">`;
const NOT_FOUND = 'Không tìm thấy học viên hoặc bạn không có quyền thao tác hồ sơ này.';

interface Item { branch?: string; note?: string; id: number; profileCode: string | null; fullName: string; licenseClass: string | null; phone: string | null; class: { name: string } | null; status: string; owner: { name: string } | null; tuitionTotal?: number; paid?: number }

/** Mỗi lần chỉ tải 10 học viên; nút "Tải thêm" lấy 10 người kế tiếp (không tải lại trang). */
const PER = 10;

async function list(c: Ctx): Promise<string | Response> {
  const q = c.q;
  const search = (q.get('s') ?? '').trim();
  const partial = q.get('partial') === '1';   // yêu cầu lấy thêm các dòng kế tiếp (JSON), không phải cả trang
  const page = partial ? Math.max(1, parseInt(q.get('paged') ?? '1', 10) || 1) : 1;
  let status = (q.get('status') ?? '').trim();
  if (status && status !== 'tat-ca' && !STUDENT_STATUSES.includes(status)) status = '';
  const classId = Math.max(0, parseInt(q.get('class_id') ?? '0', 10) || 0);
  const license = (q.get('license') ?? '').trim();
  const ownerMe = isOffice(c.me) && q.get('owner') === 'me';

  const [r, classes, sched] = await Promise.all([
    api<{ total: number; items: Item[] }>(c, '/students', { query: { q: search || undefined, status: status || undefined, classId: classId ? String(classId) : undefined, license: license || undefined, owner: ownerMe ? 'me' : undefined, page: String(page), limit: String(PER) } }),
    api<{ id: number; name: string }[]>(c, '/classes'),
    isAdmin(c.me) ? api<{ id: number; fullName: string }[]>(c, '/staff', { query: { role: 'sap_lich' } }) : Promise.resolve({ data: [] as any[] }),
  ]);
  const total = r.data.total ?? 0, rows = r.data.items ?? [];
  const schedAccounts = Array.isArray(sched.data) ? sched.data : [];
  const showBulk = isAdmin(c.me) && schedAccounts.length > 0;
  const hasFilter = !!(search || status || classId || license || ownerMe);

  const rowHtml = (s: Item): string => {
      const tt = s.status || 'Đang học';
      const badge = tt === 'Đang học' ? 'blue' : ['Đã thi đạt', 'Đã cấp GPLX'].includes(tt) ? 'green' : 'gray';
      return `<tr>
${showBulk ? `<td><input type="checkbox" name="bulk_ids[]" value="${s.id}" form="dtlx-bulk-owner" aria-label="Chọn học viên"></td>` : ''}
<td><div class="flex items-center gap-[10px] min-w-[170px] [&_img]:w-[42px] [&_img]:h-[42px] [&_img]:[border-radius:50%] [&_img]:[object-fit:cover] [&_img]:[flex:0_0_42px] max-[768px]:[table.dtlx-qldt-table.dtlx-cards_td_&]:justify-end"><span class="w-[42px] h-[42px] [border-radius:50%] [object-fit:cover] [flex:0_0_42px] grid [place-items:center] [background:#e2e7f5] [color:#0d2b6b] font-semibold">${esc([...s.fullName][0] ?? '')}</span><span><small>${esc(s.profileCode ?? '')}</small><br><strong>${esc(s.fullName)}</strong></span></div></td>
<td>${esc(s.licenseClass ?? '')}</td>
<td>${esc(s.phone ?? '')}</td>
<td>${esc(s.branch || '—')}</td>
<td>${s.class ? esc(s.class.name) : '—'}</td>
<td><span class="dtlx-qldt-badge-${badge} [details.dtlx-sec>summary_&]:font-normal [.dtlx-qldt-body_&]:[font-size:var(--fs-small)] inline-block [padding:3px_10px] [border-radius:999px] [font-size:11px] font-bold">${esc(tt)}</span></td>
<td>${s.owner ? esc(s.owner.name) : '—'}</td>
<td>${s.note ? `<span style="display:inline-block;max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;vertical-align:bottom" title="${esc(s.note)}">${esc(s.note)}</span>` : '—'}</td>
${!isScheduler(c.me) ? `<td>${numberFormat(s.paid ?? 0)} / ${numberFormat(s.tuitionTotal ?? 0)}</td>` : ''}
<td class="dtlx-qldt-row-actions">
<a href="${esc(url('hoc-vien', { action: 'xem', id: s.id }))}" class="dtlx-qldt-btn dtlx-qldt-btn-sm inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:6px_12px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:34px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]">Chi tiết</a>
${isOffice(c.me) ? `<a href="${esc(url('hoc-vien', { action: 'sua', id: s.id }))}" class="dtlx-qldt-btn dtlx-qldt-btn-sm inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:6px_12px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:34px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]">Sửa</a>${isAdmin(c.me) && tt !== 'Lưu trữ' ? `<a href="${esc(url('hoc-vien', { action: 'xoa', id: s.id }))}" class="dtlx-qldt-btn dtlx-qldt-btn-sm inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:6px_12px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:34px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]">Lưu trữ</a><a href="${esc(url('hoc-vien', { action: 'xoa-han', id: s.id }))}" class="dtlx-qldt-btn dtlx-qldt-btn-sm ![border-color:#b32d2e] inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:6px_12px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:34px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]">Xóa</a>` : ''}` : ''}
</td>
</tr>
`;
  };
  if (partial) {
    const shown = Math.min(total, page * PER);
    return new Response(JSON.stringify({ html: rows.map(rowHtml).join(''), shown, total, hasMore: shown < total }), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
  }
  const note = (await api<any>(c, '/drafts/note-take', { body: {} }).catch(() => null))?.data?.text;
  let h = layoutStart(c, 'hoc-vien', 'Học viên') + flash(c) + (note ? `<div class="dtlx-qldt-flash dtlx-qldt-flash--success">${esc(note)}</div>` : '');
  h += `<div class="max-[640px]:[.dtlx-qldt-body_&]:gap-[10px] max-[640px]:[.dtlx-qldt-body_&_>_span]:[flex:1_1_auto] flex justify-between items-center mb-[18px] gap-[12px] flex-wrap max-[560px]:items-stretch max-[560px]:[&_.dtlx-qldt-btn]:justify-center [.dtlx-qldt-body_&]:justify-end [.dtlx-qldt-body_&]:items-center [.dtlx-qldt-body_&]:gap-[12px] [.dtlx-qldt-body_&_>_span]:[margin-right:auto] [.dtlx-qldt-body_&_>_span]:[font-size:13px] [.dtlx-qldt-body_&_>_span]:[color:#64748b] [&_.dtlx-ss]:inline-block [&_.dtlx-ss]:[width:auto] [&_.dtlx-ss]:min-w-[170px] [&_form]:items-center">
<form method="get" class="dtlx-qldt-inline-filter max-[640px]:[.dtlx-qldt-body_&_>_:is(button,_.dtlx-qldt-btn)]:[grid-column:1_/_-1] max-[640px]:[.dtlx-qldt-body_&_>_:is(button,_.dtlx-qldt-btn)]:justify-center max-[640px]:[.dtlx-qldt-body_&_>_:is(button,_.dtlx-qldt-btn)]:text-center max-[640px]:[.dtlx-qldt-body_&_>_:is(button,_.dtlx-qldt-btn)]:[margin:0] flex items-center gap-[8px] max-[560px]:w-[100%] [.dtlx-qldt-body_&]:flex [.dtlx-qldt-body_&]:flex-wrap [.dtlx-qldt-body_&]:items-center [.dtlx-qldt-body_&]:gap-[10px] [.dtlx-qldt-body_&]:[min-width:0] [.dtlx-qldt-body_&]:[margin:0_auto_0_0] [.dtlx-qldt-body_&]:[flex:1_1_auto] max-[600px]:[.dtlx-qldt-body_&]:w-[100%] [&_.dtlx-ss]:inline-block [&_.dtlx-ss]:[width:auto] [&_.dtlx-ss]:min-w-[170px]">
<input type="hidden" name="dtlx_qldt" value="hoc-vien">
<input type="text" name="s" value="${esc(search)}" placeholder="Tìm theo tên, mã hồ sơ, SĐT, CCCD...">
<select name="status" aria-label="Trạng thái"><option value="">Hồ sơ đang quản lý</option><option value="tat-ca" ${status === 'tat-ca' ? "selected='selected'" : ''}>Tất cả, gồm lưu trữ</option>${STUDENT_STATUSES.map((t) => `<option ${status === t ? "selected='selected'" : ''}>${esc(t)}</option>`).join('')}</select>
<select name="class_id" aria-label="Lớp"><option value="">Tất cả lớp</option>${(Array.isArray(classes.data) ? classes.data : []).map((k) => `<option value="${k.id}" ${classId === k.id ? "selected='selected'" : ''}>${esc(k.name)}</option>`).join('')}</select>
<select name="license" aria-label="Hạng đăng ký"><option value="">Tất cả hạng</option>${['A1', 'A', 'B1', 'B', 'C1', 'C', 'D1', 'D2', 'D', 'BE', 'C1E', 'CE', 'D1E', 'D2E', 'DE'].map((x) => `<option ${license === x ? "selected='selected'" : ''}>${x}</option>`).join('')}</select>
${isOffice(c.me) ? `<select name="owner" aria-label="Người phụ trách"><option value="">Tất cả học viên</option><option value="me" ${ownerMe ? "selected='selected'" : ''}>Học viên của tôi</option></select>` : ''}
<button class="dtlx-qldt-btn inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]">Tìm</button>
${hasFilter ? `<a class="dtlx-qldt-btn inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${esc(url('hoc-vien'))}">Xoá lọc</a>` : ''}
</form>
<span>${numberFormat(total)} học viên</span>
${isOffice(c.me) ? `<a href="${esc(url('hoc-vien', { action: 'them' }))}" class="dtlx-qldt-btn dtlx-qldt-btn-primary inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]">+ Thêm học viên</a>` : ''}
</div>
`;
  if (showBulk) h += `<form method="post" id="dtlx-bulk-owner" class="dtlx-qldt-inline-filter max-[640px]:[.dtlx-qldt-body_&_>_:is(button,_.dtlx-qldt-btn)]:[grid-column:1_/_-1] max-[640px]:[.dtlx-qldt-body_&_>_:is(button,_.dtlx-qldt-btn)]:justify-center max-[640px]:[.dtlx-qldt-body_&_>_:is(button,_.dtlx-qldt-btn)]:text-center max-[640px]:[.dtlx-qldt-body_&_>_:is(button,_.dtlx-qldt-btn)]:[margin:0] flex items-center gap-[8px] max-[560px]:w-[100%] [.dtlx-qldt-body_&]:flex [.dtlx-qldt-body_&]:flex-wrap [.dtlx-qldt-body_&]:items-center [.dtlx-qldt-body_&]:gap-[10px] [.dtlx-qldt-body_&]:[min-width:0] [.dtlx-qldt-body_&]:[margin:0_auto_0_0] [.dtlx-qldt-body_&]:[flex:1_1_auto] max-[600px]:[.dtlx-qldt-body_&]:w-[100%] [&_.dtlx-ss]:inline-block [&_.dtlx-ss]:[width:auto] [&_.dtlx-ss]:min-w-[170px]" hidden>${csrf(c)}<input type="hidden" name="bulk_action" value="gan-phu-trach">
<link rel="stylesheet" href="${assetUrl('/legacy/inline/hoc-vien.css')}"><strong id="dtlx-bulk-count">Đã chọn 0 học viên</strong>
<label>Gán học viên đã tick cho <select name="bulk_owner"><option value="0">— Bỏ người phụ trách —</option>${schedAccounts.map((s) => `<option value="${s.id}">${esc(s.fullName)}</option>`).join('')}</select></label>
<button class="dtlx-qldt-btn inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]" type="submit">Gán người phụ trách</button>
</form>
<script>(function(){var bar=document.getElementById('dtlx-bulk-owner'),all=document.getElementById('dtlx-bulk-all'),cnt=document.getElementById('dtlx-bulk-count');function boxes(){return Array.prototype.slice.call(document.querySelectorAll('input[name="bulk_ids[]"]'));}function upd(){var n=boxes().filter(function(c){return c.checked}).length;bar.hidden=n===0;cnt.textContent='Đã chọn '+n+' học viên';if(all)all.checked=n>0&&n===boxes().length;}document.addEventListener('change',function(e){if(e.target===all){boxes().forEach(function(c){c.checked=all.checked});upd();}else if(e.target.name==='bulk_ids[]')upd();});})();</script>
`;
  h += `<div class="dtlx-qldt-table-wrap [background:#fff] [border-radius:10px] overflow-x-auto [box-shadow:0_2px_10px_rgba(13,43,107,.06)] [.dtlx-qldt-body_&]:max-w-[100%] [.dtlx-qldt-body_&]:mb-[20px] max-[768px]:[overflow:visible] max-[768px]:[background:transparent] max-[768px]:[box-shadow:none] max-[768px]:[border-radius:0] [&:has(>_.dtlx-qldt-doc-table)]:[overflow:visible] [&:has(>_.dtlx-qldt-doc-table)]:[border:0] [&:has(>_.dtlx-qldt-doc-table)]:[background:transparent]">
<table class="dtlx-qldt-table" data-no-page>
<thead>
<tr>${showBulk ? '<th><input type="checkbox" id="dtlx-bulk-all" aria-label="Chọn tất cả trên trang"></th>' : ''}<th>Mã hồ sơ / Họ tên</th><th>Hạng</th><th>SĐT</th><th>Chi nhánh</th><th>Lớp</th><th>Trạng thái</th><th>Phụ trách</th><th>Ghi chú</th>${!isScheduler(c.me) ? '<th>Học phí</th>' : ''}<th></th></tr>
</thead>
<tbody>
`;
  if (rows.length) {
    for (const s of rows) h += rowHtml(s);
  } else h += `<tr><td colspan="11" class="[.dtlx-qldt-body_&]:[color:#4b5565] max-[640px]:[.dtlx-qldt-body_table.dtlx-qldt-table[data-cards]_tbody_td&]:block max-[640px]:[.dtlx-qldt-body_table.dtlx-qldt-table[data-cards]_tbody_td&]:text-center max-[640px]:[.dtlx-qldt-body_table.dtlx-qldt-table[data-cards]_tbody_td&::before]:hidden [padding:30px] text-center [color:#999] max-[768px]:[table.dtlx-qldt-table.dtlx-cards_td&]:block max-[768px]:[table.dtlx-qldt-table.dtlx-cards_td&]:text-center max-[768px]:[table.dtlx-qldt-table.dtlx-cards_td&::before]:hidden">${search ? 'Không tìm thấy học viên phù hợp.' : 'Chưa có học viên nào.'}</td></tr>\n`;
  h += `</tbody>
</table>
</div>
`;
  if (rows.length) {
    const more = rows.length < total;
    const base = url('hoc-vien', { s: search, status, class_id: classId, license, owner: ownerMe ? 'me' : '', partial: 1 });
    h += `<div class="dtlx-loadmore dtlx-no-print" id="dtlx-loadmore" data-url="${esc(base)}">
<link rel="stylesheet" href="${assetUrl('/legacy/inline/hoc-vien-2.css')}">
<button type="button" class="dtlx-qldt-btn inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]"${more ? '' : ' hidden'}>Tải thêm ${PER} học viên</button><span class="dtlx-loadmore-info">Đang hiện ${rows.length} / ${numberFormat(total)} học viên</span></div>
<script>(function(){var box=document.getElementById('dtlx-loadmore');if(!box)return;var btn=box.querySelector('button'),info=box.querySelector('.dtlx-loadmore-info'),table=document.querySelector('table.dtlx-qldt-table'),tb=table&&table.tBodies[0],next=2,busy=false,label=btn.textContent;if(!tb)return;
btn.addEventListener('click',function(){if(busy)return;busy=true;btn.disabled=true;btn.textContent='Đang tải…';
fetch(box.dataset.url+'&paged='+next,{credentials:'same-origin',headers:{accept:'application/json'}}).then(function(r){if(!r.ok)throw new Error('x');return r.json();}).then(function(d){tb.insertAdjacentHTML('beforeend',d.html);next++;info.textContent='Đang hiện '+d.shown+' / '+d.total+' học viên';if(d.hasMore){btn.textContent=label;btn.disabled=false;}else{btn.hidden=true;}delete table.dataset.mobileDone;if(window.dtlxMobile)window.dtlxMobile.refresh();if(window.dtlxTables)window.dtlxTables.init(table);}).catch(function(){btn.textContent='Không tải được, bấm để thử lại';btn.disabled=false;}).then(function(){busy=false;});});})();</script>
`;
  }
  return h + layoutEnd();
}

/** Trang xác nhận XÓA VĨNH VIỄN (chỉ hồ sơ chưa có lịch sử đào tạo): liệt kê chính xác dữ liệu sẽ mất. */
async function deletePage(c: Ctx, id: number): Promise<string | Response> {
  const r = await api<any>(c, `/students/${id}/delete-preview`);
  if (r.status >= 400) return redirect(url('hoc-vien', { msg: r.data?.message || NOT_FOUND, type: 'error' }));
  const d = r.data, n = d.counts;
  let h = layoutStart(c, 'hoc-vien', 'Xóa hồ sơ học viên') + flash(c);
  h += `<div class="dtlx-qldt-card"><h2>Xóa vĩnh viễn hồ sơ: ${esc(d.name)}</h2><p>${esc((d.code || '') + ' · ' + d.status)}</p>`;
  if (d.blockers.length) {
    h += `<div class="dtlx-qldt-flash dtlx-qldt-flash--error"><strong>Không xóa được hồ sơ này vì đã có lịch sử đào tạo:</strong><br>${(d.blockers as string[]).map(esc).join('<br>')}</div><p>Hãy dùng <strong>Lưu trữ</strong> để giữ lại lịch sử.</p><div class="dtlx-qldt-form-actions"><a class="dtlx-qldt-btn dtlx-qldt-btn-primary inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${esc(url('hoc-vien', { action: 'xoa', id }))}">Lưu trữ hồ sơ</a><a class="dtlx-qldt-btn inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${esc(url('hoc-vien'))}">← Danh sách học viên</a></div></div>`;
    return h + layoutEnd();
  }
  h += `<p>Hồ sơ chưa có lịch sử đào tạo nên có thể xóa. <strong>Dữ liệu sau sẽ mất:</strong></p><ul><li>Hồ sơ học viên và hồ sơ cá nhân${n.person ? ' (người dùng chung)' : ''}</li><li>${n.payments} phiếu thu (tổng ${numberFormat(n.paymentTotal)} VNĐ)${(d.payments as any[]).length ? ': ' + (d.payments as any[]).map((p) => esc(p.code)).join(', ') : ''}</li><li>${n.requests} đơn từ, ${n.contracts} hợp đồng (chưa ký)</li><li>${n.account} tài khoản đăng nhập và thông báo của học viên</li><li>${n.openFees} khoản phụ phí chưa thu (bị hủy)</li></ul><p>Bản sao đầy đủ được lưu vào lịch sử thay đổi trước khi xóa.</p>
<form method="post" class="dtlx-qldt-form" action="${esc(url('hoc-vien', { action: 'xoa-han', id }))}">${csrf(c)}<label><input type="checkbox" name="confirm" value="1" required> Tôi hiểu hồ sơ và các dữ liệu trên sẽ bị xóa vĩnh viễn.</label><div class="dtlx-qldt-form-actions"><button class="dtlx-qldt-btn inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#e0a09d] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#b32d2e] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#b32d2e] hover:bg-[#b32d2e] hover:text-[#fff] active:border-[#8f2223] active:bg-[#8f2223] active:text-[#fff] focus-visible:border-[#b32d2e] focus-visible:[border-radius:4px] focus-visible:bg-[#b32d2e] focus-visible:text-[#fff] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]">Xóa vĩnh viễn</button><a class="dtlx-qldt-btn inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${esc(url('hoc-vien'))}">Huỷ</a></div></form></div>`;
  return h + layoutEnd();
}

/** Trang xác nhận lưu trữ (GET) – xóa mềm có lý do và đối chiếu revision. */
async function archivePage(c: Ctx, id: number): Promise<string | Response> {
  const r = await api<any>(c, `/students/${id}`);
  if (r.status !== 200) return redirect(url('dashboard', { msg: NOT_FOUND, type: 'error' }));
  if (!isAdmin(c.me)) return redirect(url('dashboard'));
  const s = r.data;
  return layoutStart(c, 'hoc-vien', 'Lưu trữ hồ sơ học viên') + flash(c)
    + `<div class="dtlx-qldt-card"><h2>${esc(s.fullName)}</h2><p>Hồ sơ sẽ chuyển sang lưu trữ và giữ nguyên lịch sử học, hợp đồng, học phí.</p><form method="post" class="dtlx-qldt-form">${csrf(c)}<input type="hidden" name="revision" value="${esc(s.revision)}"><div class="dtlx-qldt-field"><label>Lý do lưu trữ *</label><textarea name="change_reason" required></textarea></div><div class="dtlx-qldt-form-actions"><button class="dtlx-qldt-btn dtlx-qldt-btn-primary inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]">Lưu trữ hồ sơ</button><a class="dtlx-qldt-btn inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${esc(url('hoc-vien'))}">Hủy</a></div></form></div>`
    + layoutEnd();
}

const idOf = (c: Ctx) => Math.max(0, parseInt(c.q.get('id') ?? '0', 10) || 0);

/** `fee_dates[]` → mảng; `docs[0][type]` → docs[0].type (như PHP đọc $_POST). */
function setNested(o: Record<string, any>, key: string, v: string) {
  if (key.endsWith('[]')) { (o[key.slice(0, -2)] ??= []).push(v); return; }
  const m = /^([^\[]+)((?:\[[^\]]*\])+)$/.exec(key);
  if (!m) { o[key] = v; return; }
  const parts = [m[1], ...[...m[2].matchAll(/\[([^\]]*)\]/g)].map((x) => x[1])];
  let cur: any = o;
  parts.forEach((p, i) => { if (i === parts.length - 1) cur[p] = v; else cur = cur[p] ??= {}; });
}

export const view: View = {
  async get(c) {
    const action = (c.q.get('action') ?? 'danh-sach').toLowerCase().replace(/[^a-z0-9_-]/g, '');
    const id = idOf(c);
    if (action === 'them' && id) return redirect(url('hoc-vien', { msg: 'Thêm hồ sơ không được sử dụng ID của hồ sơ cũ.', type: 'error' }));
    if (['sua', 'xoa', 'xoa-han', 'xem', 'in-don'].includes(action)) {
      const r = await api(c, `/students/${id}`);
      if (r.status !== 200) return redirect(url('dashboard', { msg: NOT_FOUND, type: 'error' }));
    }
    if (['them', 'sua'].includes(action) && !isOffice(c.me)) return redirect(url('dashboard'));
    if (action === 'xoa') return archivePage(c, id);
    if (action === 'xoa-han') return isAdmin(c.me) ? deletePage(c, id) : redirect(url('dashboard'));
    if (action === 'them' || action === 'sua') {
      const form = await renderForm(c, action, id, layoutStart as any, flash(c));
      return (form ?? layoutStart(c, 'hoc-vien', 'Học viên') + flash(c) + '<p>Không tìm thấy học viên.</p>\n') + layoutEnd();
    }
    if (action === 'xem' || action === 'in-don') {
      const body = action === 'xem' ? await renderDetail(c, id) : await printForm(c, id, c.q.get('mau') === 'xi' ? 'xi' : 'x');
      return layoutStart(c, 'hoc-vien', 'Học viên') + flash(c) + (body ?? '') + layoutEnd();
    }
    return list(c);
  },
  async post(c, form) {
    const action = (c.q.get('action') ?? 'danh-sach').toLowerCase().replace(/[^a-z0-9_-]/g, '');
    const id = idOf(c);
    if (action === 'xem' && id && form.get('business_action') === 'document_intake') {
      const back = url('hoc-vien', { action: 'xem', id });
      const chk = await api(c, `/students/${id}`);
      if (chk.status !== 200) return redirect(url('dashboard', { msg: NOT_FOUND, type: 'error' }));
      const fwd = new FormData(); for (const [k, v] of form.entries()) if (k !== 'dtlx_qldt_csrf') fwd.append(k, v as any);
      const r = await apiForm<any>(c, `/students/${id}/documents-intake`, fwd);
      const msg = r.status < 400 ? r.data.message : r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.';
      return redirect(back + (back.includes('?') ? '&' : '?') + `msg=${encodeURIComponent(msg)}&type=${r.status < 400 ? 'success' : 'error'}#giay-to`);
    }
    if (action === 'xem' && id && form.get('business_action') === 'online_hours') {
      const back = url('hoc-vien', { action: 'xem', id });
      const r = await api<any>(c, `/students/${id}/online-hours`, { body: { operation_token: String(form.get('operation_token') ?? ''), online_hours: String(form.get('online_hours') ?? '') } });
      const msg = r.status < 400 ? r.data.message : r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.';
      return redirect(back + `&msg=${encodeURIComponent(msg)}&type=${r.status < 400 ? 'success' : 'error'}#noi-dung-hoc`);
    }
    if (action === 'danh-sach' && form.get('bulk_action') === 'gan-phu-trach') {
      if (!isAdmin(c.me)) return redirect(url('dashboard'));
      const ids = [...new Set(form.getAll('bulk_ids[]').map((x) => parseInt(String(x), 10)).filter((n) => n > 0))].slice(0, 500);
      const owner = parseInt(String(form.get('bulk_owner') ?? '0'), 10) || 0;
      if (!ids.length) return redirect(url('hoc-vien', { msg: 'Chọn ít nhất một học viên.', type: 'error' }));
      const r = await api<any>(c, '/students/bulk-owner', { body: { ids, ownerId: owner || null } });
      if (r.status >= 400) return redirect(url('hoc-vien', { msg: r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.', type: 'error' }));
      return redirect(url('hoc-vien', { msg: `Đã cập nhật người phụ trách cho ${r.data.updated} học viên.` }));
    }
    if (action === 'xoa-han' && id) {
      if (!isAdmin(c.me)) return redirect(url('dashboard'));
      const r = await api<any>(c, `/students/${id}/delete`, { body: { confirm: String(form.get('confirm') ?? '') } });
      if (r.status >= 400) return redirect(url('hoc-vien', { action: 'xoa-han', id, msg: r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.', type: 'error' }));
      return redirect(url('hoc-vien', { msg: r.data.message }));
    }
    if (action === 'xoa' && id) {
      const chk = await api(c, `/students/${id}`);
      if (chk.status !== 200) return redirect(url('dashboard', { msg: NOT_FOUND, type: 'error' }));
      if (!isAdmin(c.me)) return redirect(url('dashboard'));
      const r = await api<any>(c, `/students/${id}/archive`, { body: { revision: String(form.get('revision') ?? ''), reason: String(form.get('change_reason') ?? '') } });
      if (r.status >= 400) return redirect(url('hoc-vien', { action: 'xoa', id, msg: r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.', type: 'error' }));
      return redirect(url('hoc-vien', { msg: 'Đã lưu trữ hồ sơ; lịch sử được giữ lại.' }));
    }
    if ((action === 'them' || action === 'sua') && isOffice(c.me)) {
      if (action === 'sua') { const chk = await api(c, `/students/${id}`); if (chk.status !== 200) return redirect(url('dashboard', { msg: NOT_FOUND, type: 'error' })); }
      const fwd = new FormData(); const draft: Record<string, any> = {};
      for (const [k, v] of form.entries()) {
        if (k === 'dtlx_qldt_csrf') continue;
        fwd.append(k, v as any);
        if (typeof v === 'string' && !['password', 'operation_token', 'csrf', 'revision'].includes(k)) setNested(draft, k, v);
      }
      const r = await apiForm<any>(c, action === 'sua' ? `/students/${id}/save` : '/students/save', fwd);
      if (r.status < 400) {
        if (action === 'them' && r.data.generatedPassword) await api(c, '/drafts/note-save', { body: { text: `Mật khẩu tài khoản học viên (chỉ hiện một lần, hãy ghi lại và gửi cho học viên): ${r.data.generatedPassword}` } }).catch(() => undefined);
        if (action === 'them' && r.data.receiptId) return redirect(url('hoc-phi', { action: 'in-phieu', id: r.data.receiptId, from: 'hoc-vien', msg: r.data.message }));
        return redirect(url('hoc-vien', { msg: r.data.message }));
      }
      await saveDraft(c, id, action, draft);
      return redirect(url('hoc-vien', { action, id, msg: r.data?.message || 'Không thể lưu hồ sơ học viên.', type: 'error' }));
    }
    return redirect(url('hoc-vien', { msg: 'Biểu mẫu cũ đã hết hạn. Vui lòng tải lại trang.', type: 'error' }));
  },
  /** Bản gốc: bulk → "Phiên làm việc hết hạn." về danh sách; lưu trữ → quay lại trang lưu trữ. */
  csrfFail: (c) => (c.q.get('action') === 'xem' ? url('hoc-vien', { action: 'xem', id: idOf(c), msg: 'Phiên làm việc hết hạn.', type: 'error' }) + '#giay-to' : ['them', 'sua'].includes(c.q.get('action') ?? '') ? url('hoc-vien', { msg: 'Trang đã mở quá lâu. Hãy tải lại trang rồi thử lại.', type: 'error' }) : c.q.get('action') === 'xoa' ? url('hoc-vien', { action: 'xoa', id: idOf(c), msg: 'Phiên làm việc hết hạn.', type: 'error' }) : url('hoc-vien', { msg: 'Phiên làm việc hết hạn.', type: 'error' })),
};
