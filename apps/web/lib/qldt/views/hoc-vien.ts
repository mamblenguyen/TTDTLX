/** views/hoc-vien.php – điều hướng theo ?action=danh-sach|them|sua|xem|xoa|in-don. (Bước 1a: danh sách + gán phụ trách + lưu trữ.) */
import { esc, numberFormat, url } from '../html';
import { Ctx, api, apiForm, isAdmin, isOffice, isScheduler } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import { STUDENT_STATUS as STUDENT_STATUSES } from '../../constants';
import type { View } from '../router';
import { render as renderForm, saveDraft } from './hoc-vien-form';
import { detail as renderDetail, printForm } from './hoc-vien-detail';

const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store' } });
const csrf = (c: Ctx) => `<input type="hidden" name="dtlx_qldt_csrf" value="${esc(c.me!.csrf)}">`;
const NOT_FOUND = 'Không tìm thấy học viên hoặc bạn không có quyền thao tác hồ sơ này.';

interface Item { id: number; profileCode: string | null; fullName: string; licenseClass: string | null; phone: string | null; class: { name: string } | null; status: string; owner: { name: string } | null; tuitionTotal?: number; paid?: number }

async function list(c: Ctx): Promise<string> {
  const q = c.q;
  const search = (q.get('s') ?? '').trim();
  const page = Math.max(1, parseInt(q.get('paged') ?? '1', 10) || 1);
  let status = (q.get('status') ?? '').trim();
  if (status && status !== 'tat-ca' && !STUDENT_STATUSES.includes(status)) status = '';
  const classId = Math.max(0, parseInt(q.get('class_id') ?? '0', 10) || 0);
  const license = (q.get('license') ?? '').trim();
  const ownerMe = isOffice(c.me) && q.get('owner') === 'me';

  const [r, classes, sched] = await Promise.all([
    api<{ total: number; items: Item[] }>(c, '/students', { query: { q: search || undefined, status: status || undefined, classId: classId ? String(classId) : undefined, license: license || undefined, owner: ownerMe ? 'me' : undefined, page: String(page) } }),
    api<{ id: number; name: string }[]>(c, '/classes'),
    isAdmin(c.me) ? api<{ id: number; fullName: string }[]>(c, '/staff', { query: { role: 'sap_lich' } }) : Promise.resolve({ data: [] as any[] }),
  ]);
  const total = r.data.total ?? 0, rows = r.data.items ?? [], limit = 50;
  const schedAccounts = Array.isArray(sched.data) ? sched.data : [];
  const showBulk = isAdmin(c.me) && schedAccounts.length > 0;
  const hasFilter = !!(search || status || classId || license || ownerMe);

  let h = layoutStart(c, 'hoc-vien', 'Học viên') + flash(c);
  h += `<div class="dtlx-qldt-toolbar">
<form method="get" class="dtlx-qldt-inline-filter">
<input type="hidden" name="dtlx_qldt" value="hoc-vien">
<input type="text" name="s" value="${esc(search)}" placeholder="Tìm theo tên, mã hồ sơ, SĐT, CCCD...">
<select name="status" aria-label="Trạng thái"><option value="">Hồ sơ đang quản lý</option><option value="tat-ca" ${status === 'tat-ca' ? "selected='selected'" : ''}>Tất cả, gồm lưu trữ</option>${STUDENT_STATUSES.map((t) => `<option ${status === t ? "selected='selected'" : ''}>${esc(t)}</option>`).join('')}</select>
<select name="class_id" aria-label="Lớp"><option value="">Tất cả lớp</option>${(Array.isArray(classes.data) ? classes.data : []).map((k) => `<option value="${k.id}" ${classId === k.id ? "selected='selected'" : ''}>${esc(k.name)}</option>`).join('')}</select>
<input name="license" value="${esc(license)}" placeholder="Lọc hạng đăng ký" aria-label="Hạng đăng ký">
${isOffice(c.me) ? `<select name="owner" aria-label="Người phụ trách"><option value="">Tất cả học viên</option><option value="me" ${ownerMe ? "selected='selected'" : ''}>Học viên của tôi</option></select>` : ''}
<button class="dtlx-qldt-btn">Tìm</button>
${hasFilter ? `<a class="dtlx-qldt-btn" href="${esc(url('hoc-vien'))}">Xoá lọc</a>` : ''}
</form>
<span>${numberFormat(total)} học viên</span>
${isOffice(c.me) ? `<a href="${esc(url('hoc-vien', { action: 'them' }))}" class="dtlx-qldt-btn dtlx-qldt-btn-primary">+ Thêm học viên</a>` : ''}
</div>
`;
  if (showBulk) h += `<form method="post" id="dtlx-bulk-owner" class="dtlx-qldt-inline-filter">${csrf(c)}<input type="hidden" name="bulk_action" value="gan-phu-trach">
<label>Gán học viên đã tick cho <select name="bulk_owner"><option value="0">— Bỏ người phụ trách —</option>${schedAccounts.map((s) => `<option value="${s.id}">${esc(s.fullName)}</option>`).join('')}</select></label>
<button class="dtlx-qldt-btn" type="submit">Gán người phụ trách</button> <label><input type="checkbox" onclick="document.querySelectorAll('input[name=\\'bulk_ids[]\\']').forEach(function(c){c.checked=this.checked}.bind(this))"> Chọn tất cả trên trang</label>
</form>
`;
  h += `<div class="dtlx-qldt-table-wrap">
<table class="dtlx-qldt-table">
<thead>
<tr>${showBulk ? '<th></th>' : ''}<th>Mã hồ sơ / Họ tên</th><th>Hạng</th><th>SĐT</th><th>Lớp</th><th>Trạng thái</th><th>Phụ trách</th>${!isScheduler(c.me) ? '<th>Học phí</th>' : ''}<th></th></tr>
</thead>
<tbody>
`;
  if (rows.length) {
    for (const s of rows) {
      const tt = s.status || 'Đang học';
      const badge = tt === 'Đang học' ? 'blue' : ['Đã thi đạt', 'Đã cấp GPLX'].includes(tt) ? 'green' : 'gray';
      h += `<tr>
${showBulk ? `<td><input type="checkbox" name="bulk_ids[]" value="${s.id}" form="dtlx-bulk-owner" aria-label="Chọn học viên"></td>` : ''}
<td><div class="dtlx-qldt-person"><span class="dtlx-qldt-avatar-placeholder">${esc([...s.fullName][0] ?? '')}</span><span><small>${esc(s.profileCode ?? '')}</small><br><strong>${esc(s.fullName)}</strong></span></div></td>
<td>${esc(s.licenseClass ?? '')}</td>
<td>${esc(s.phone ?? '')}</td>
<td>${s.class ? esc(s.class.name) : '—'}</td>
<td><span class="dtlx-qldt-badge dtlx-qldt-badge-${badge}">${esc(tt)}</span></td>
<td>${s.owner ? esc(s.owner.name) : '—'}</td>
${!isScheduler(c.me) ? `<td>${numberFormat(s.paid ?? 0)} / ${numberFormat(s.tuitionTotal ?? 0)}</td>` : ''}
<td class="dtlx-qldt-row-actions">
<a href="${esc(url('hoc-vien', { action: 'xem', id: s.id }))}" class="dtlx-qldt-btn dtlx-qldt-btn-sm">Chi tiết</a>
${isOffice(c.me) ? `<a href="${esc(url('hoc-vien', { action: 'sua', id: s.id }))}" class="dtlx-qldt-btn dtlx-qldt-btn-sm">Sửa</a>${isAdmin(c.me) && tt !== 'Lưu trữ' ? `<a href="${esc(url('hoc-vien', { action: 'xoa', id: s.id }))}" class="dtlx-qldt-btn dtlx-qldt-btn-sm">Lưu trữ</a>` : ''}` : ''}
</td>
</tr>
`;
    }
  } else h += `<tr><td colspan="9" class="dtlx-qldt-table-empty">${search ? 'Không tìm thấy học viên phù hợp.' : 'Chưa có học viên nào.'}</td></tr>\n`;
  h += `</tbody>
</table>
</div>
`;
  if (total > limit) {
    h += '<div class="dtlx-qldt-pagination">\n';
    for (let i = 1; i <= Math.ceil(total / limit); i++) h += `<a class="${i === page ? 'is-active' : ''}" href="${esc(url('hoc-vien', { s: search, status, class_id: classId, license, paged: i }))}">${i}</a>\n`;
    h += '</div>\n';
  }
  return h + layoutEnd();
}

/** Trang xác nhận lưu trữ (GET) – xóa mềm có lý do và đối chiếu revision. */
async function archivePage(c: Ctx, id: number): Promise<string | Response> {
  const r = await api<any>(c, `/students/${id}`);
  if (r.status !== 200) return redirect(url('dashboard', { msg: NOT_FOUND, type: 'error' }));
  if (!isAdmin(c.me)) return redirect(url('dashboard'));
  const s = r.data;
  return layoutStart(c, 'hoc-vien', 'Lưu trữ hồ sơ học viên') + flash(c)
    + `<div class="dtlx-qldt-card"><h2>${esc(s.fullName)}</h2><p>Hồ sơ sẽ chuyển sang lưu trữ và giữ nguyên lịch sử học, hợp đồng, học phí.</p><form method="post" class="dtlx-qldt-form">${csrf(c)}<input type="hidden" name="revision" value="${esc(s.revision)}"><div class="dtlx-qldt-field"><label>Lý do lưu trữ *</label><textarea name="change_reason" required></textarea></div><div class="dtlx-qldt-form-actions"><button class="dtlx-qldt-btn dtlx-qldt-btn-primary">Lưu trữ hồ sơ</button><a class="dtlx-qldt-btn" href="${esc(url('hoc-vien'))}">Hủy</a></div></form></div>`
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
    if (['sua', 'xoa', 'xem', 'in-don'].includes(action)) {
      const r = await api(c, `/students/${id}`);
      if (r.status !== 200) return redirect(url('dashboard', { msg: NOT_FOUND, type: 'error' }));
    }
    if (['them', 'sua'].includes(action) && !isOffice(c.me)) return redirect(url('dashboard'));
    if (action === 'xoa') return archivePage(c, id);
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
      const msg = r.status < 400 ? r.data.message : r.data?.message || 'Có lỗi xảy ra.';
      return redirect(back + (back.includes('?') ? '&' : '?') + `msg=${encodeURIComponent(msg)}&type=${r.status < 400 ? 'success' : 'error'}#giay-to`);
    }
    if (action === 'xem' && id && form.get('business_action') === 'online_hours') {
      const back = url('hoc-vien', { action: 'xem', id });
      const r = await api<any>(c, `/students/${id}/online-hours`, { body: { operation_token: String(form.get('operation_token') ?? ''), online_hours: String(form.get('online_hours') ?? '') } });
      const msg = r.status < 400 ? r.data.message : r.data?.message || 'Có lỗi xảy ra.';
      return redirect(back + `&msg=${encodeURIComponent(msg)}&type=${r.status < 400 ? 'success' : 'error'}#noi-dung-hoc`);
    }
    if (action === 'danh-sach' && form.get('bulk_action') === 'gan-phu-trach') {
      if (!isAdmin(c.me)) return redirect(url('dashboard'));
      const ids = [...new Set(form.getAll('bulk_ids[]').map((x) => parseInt(String(x), 10)).filter((n) => n > 0))].slice(0, 500);
      const owner = parseInt(String(form.get('bulk_owner') ?? '0'), 10) || 0;
      if (!ids.length) return redirect(url('hoc-vien', { msg: 'Chọn ít nhất một học viên.', type: 'error' }));
      const r = await api<any>(c, '/students/bulk-owner', { body: { ids, ownerId: owner || null } });
      if (r.status >= 400) return redirect(url('hoc-vien', { msg: r.data?.message || 'Có lỗi xảy ra.', type: 'error' }));
      return redirect(url('hoc-vien', { msg: `Đã cập nhật người phụ trách cho ${r.data.updated} học viên.` }));
    }
    if (action === 'xoa' && id) {
      const chk = await api(c, `/students/${id}`);
      if (chk.status !== 200) return redirect(url('dashboard', { msg: NOT_FOUND, type: 'error' }));
      if (!isAdmin(c.me)) return redirect(url('dashboard'));
      const r = await api<any>(c, `/students/${id}/archive`, { body: { revision: String(form.get('revision') ?? ''), reason: String(form.get('change_reason') ?? '') } });
      if (r.status >= 400) return redirect(url('hoc-vien', { action: 'xoa', id, msg: r.data?.message || 'Có lỗi xảy ra.', type: 'error' }));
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
      if (r.status < 400) return redirect(url('hoc-vien', { msg: r.data.message }));
      await saveDraft(c, id, action, draft);
      return redirect(url('hoc-vien', { action, id, msg: r.data?.message || 'Không thể lưu hồ sơ học viên.', type: 'error' }));
    }
    return redirect(url('hoc-vien', { msg: 'Biểu mẫu cũ đã hết hạn. Vui lòng tải lại trang.', type: 'error' }));
  },
  /** Bản gốc: bulk → "Phiên làm việc hết hạn." về danh sách; lưu trữ → quay lại trang lưu trữ. */
  csrfFail: (c) => (c.q.get('action') === 'xem' ? url('hoc-vien', { action: 'xem', id: idOf(c), msg: 'Phiên làm việc hết hạn.', type: 'error' }) + '#giay-to' : ['them', 'sua'].includes(c.q.get('action') ?? '') ? url('hoc-vien', { msg: 'Phiên làm việc hết hạn, vui lòng thử lại.', type: 'error' }) : c.q.get('action') === 'xoa' ? url('hoc-vien', { action: 'xoa', id: idOf(c), msg: 'Phiên làm việc hết hạn.', type: 'error' }) : url('hoc-vien', { msg: 'Phiên làm việc hết hạn.', type: 'error' })),
};
