/** Trang Chi nhánh (chỉ Quản trị viên cấp cao) + nhận bộ lọc chi nhánh trên thanh menu (mọi nhân viên có từ 2 chi nhánh). */
import { esc, url } from '../html';
import { Ctx, api, isSuperAdmin } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import type { View } from '../router';

const SLUG = 'chi-nhanh';
const redirect = (to: string, cookie?: string) => {
  const h = new Headers({ location: to, 'cache-control': 'no-store' });
  if (cookie) h.append('set-cookie', cookie);
  return new Response(null, { status: 303, headers: h });
};
const csrf = (c: Ctx) => `<input type="hidden" name="dtlx_qldt_csrf" value="${esc(c.me!.csrf)}">`;
const f = (label: string, input: string, hint = '') => `<div class="dtlx-qldt-field"><label>${label}</label>${input}${hint ? `<p class="description">${hint}</p>` : ''}</div>`;

function listHtml(c: Ctx, d: any): string {
  const active = (d.rows as any[]).filter((r) => r.status === 'hoat_dong').length;
  let h = layoutStart(c, SLUG, 'Chi nhánh') + flash(c);
  for (const w of d.warnings as string[]) h += `<div class="dtlx-qldt-flash dtlx-qldt-flash--error">${esc(w)}</div>`;
  h += `<style>.dtlx-code{display:inline-block;background:#e4ecff;color:#1c3d8f;border-radius:6px;padding:1px 8px;font-weight:700}.dtlx-def{background:#e0f3e7;color:#1d6b3a;font-size:11px;padding:0 6px;border-radius:8px;margin-left:6px}.dtlx-off{opacity:.55}.dtlx-bdg{display:inline-block;padding:1px 10px;border-radius:10px;font-size:12px}.dtlx-bdg.on{background:#e0f3e7;color:#1d6b3a}.dtlx-bdg.off{background:#e6e6e6;color:#555}@media(max-width:760px){.dtlx-branch-table thead{display:none}.dtlx-branch-table td{display:block;padding:3px 0}.dtlx-branch-table td::before{content:attr(data-l) ': ';font-weight:600;color:#666}.dtlx-branch-table tr{display:block;border:1px solid #dfe3ee;border-radius:8px;padding:8px;margin-bottom:8px}}</style>`;
  h += `<div class="dtlx-qldt-toolbar"><span>${d.rows.length} chi nhánh, ${active} đang hoạt động</span><a class="dtlx-qldt-btn dtlx-qldt-btn-primary" href="${esc(url(SLUG, { action: 'them' }))}">+ Thêm chi nhánh</a></div>`;
  h += '<div class="dtlx-qldt-card"><div class="dtlx-qldt-table-wrap"><table class="dtlx-qldt-table dtlx-branch-table"><thead><tr><th>Mã</th><th>Chi nhánh</th><th>Liên hệ</th><th>Người phụ trách</th><th>Trạng thái</th><th></th></tr></thead><tbody>';
  for (const r of d.rows as any[]) {
    const off = r.status !== 'hoat_dong';
    h += `<tr class="${off ? 'dtlx-off' : ''}"><td data-l="Mã"><span class="dtlx-code">${esc(r.code)}</span></td><td data-l="Chi nhánh"><strong style="color:#1c3d8f">${esc(r.name)}</strong>${r.isDefault ? '<span class="dtlx-def">Mặc định</span>' : ''}${r.address ? `<br><small>${esc(r.address)}</small>` : ''}</td>`
      + `<td data-l="Liên hệ">${esc(r.phone || '—')}${r.email ? `<br><small>${esc(r.email)}</small>` : ''}</td><td data-l="Người phụ trách">${esc(r.manager || '—')}</td><td data-l="Trạng thái"><span class="dtlx-bdg ${off ? 'off' : 'on'}">${off ? 'Ngừng' : 'Hoạt động'}</span></td>`
      + `<td class="dtlx-qldt-row-actions"><a class="dtlx-qldt-btn dtlx-qldt-btn-sm" href="${esc(url(SLUG, { action: 'sua', id: r.id }))}">Sửa</a>`
      + (r.isDefault ? '' : `<form method="post" style="display:inline" action="${esc(url(SLUG, { action: 'doi-trang-thai' }))}">${csrf(c)}<input type="hidden" name="id" value="${r.id}"><button class="dtlx-qldt-btn dtlx-qldt-btn-sm">${off ? 'Mở lại' : 'Ngừng'}</button></form>`
        + `<form method="post" style="display:inline" action="${esc(url(SLUG, { action: 'xoa' }))}" data-dtlx-confirm="Xóa chi nhánh ${esc(r.name)}? Chỉ xóa được chi nhánh chưa có dữ liệu." data-dtlx-confirm-title="Xóa chi nhánh" data-dtlx-confirm-button="Xóa chi nhánh">${csrf(c)}<input type="hidden" name="id" value="${r.id}"><button class="dtlx-qldt-btn dtlx-qldt-btn-sm" style="color:#b32d2e">Xóa</button></form>`)
      + '</td></tr>';
  }
  return h + '</tbody></table></div></div>' + layoutEnd();
}

function formHtml(c: Ctx, d: any, id: number): string {
  const r = (d.rows as any[]).find((x) => x.id === id) ?? { id: 0, code: '', name: '', address: '', phone: '', email: '', managerId: 0, foundedDate: '', licenseNo: '', taxCode: '', note: '', status: 'hoat_dong', isDefault: false };
  let h = layoutStart(c, SLUG, id ? 'Sửa chi nhánh' : 'Thêm chi nhánh') + flash(c);
  h += `<div class="dtlx-qldt-card"><form method="post" class="dtlx-qldt-form" action="${esc(url(SLUG, { action: 'luu' }))}">${csrf(c)}<input type="hidden" name="id" value="${id}">`;
  h += `<div class="dtlx-qldt-field-row">${f('Mã chi nhánh *', `<input name="ma" required maxlength="30" value="${esc(r.code)}" style="text-transform:uppercase">`, 'Duy nhất, in hoa, không dấu (ví dụ CT, HN).')}${f('Tên chi nhánh *', `<input name="ten" required maxlength="190" value="${esc(r.name)}">`)}</div>`;
  h += f('Địa chỉ', `<input name="dia_chi" value="${esc(r.address)}">`);
  h += `<div class="dtlx-qldt-field-row">${f('Số điện thoại', `<input name="sdt" value="${esc(r.phone)}">`)}${f('Email', `<input type="email" name="email" value="${esc(r.email)}">`)}</div>`;
  h += `<div class="dtlx-qldt-field-row">${f('Người phụ trách', `<select name="nguoi_phu_trach"><option value="">— Chưa chọn —</option>${(d.staff as any[]).map((s) => `<option value="${s.id}"${s.id === r.managerId ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}</select>`)}${f('Ngày thành lập', `<input type="date" name="ngay_thanh_lap" value="${esc(r.foundedDate)}">`)}</div>`;
  h += `<div class="dtlx-qldt-field-row">${f('Số giấy phép đào tạo', `<input name="so_giay_phep_dao_tao" value="${esc(r.licenseNo)}">`)}${f('Mã số thuế', `<input name="mst" value="${esc(r.taxCode)}">`)}</div>`;
  h += f('Ghi chú', `<textarea name="ghi_chu" rows="3">${esc(r.note)}</textarea>`);
  h += f('Trạng thái', r.isDefault ? '<input type="hidden" name="trang_thai" value="hoat_dong"><input disabled value="Hoạt động (chi nhánh mặc định không ngừng được)">' : `<select name="trang_thai"><option value="hoat_dong"${r.status === 'hoat_dong' ? ' selected' : ''}>Hoạt động</option><option value="ngung"${r.status === 'ngung' ? ' selected' : ''}>Ngừng</option></select>`);
  h += `<div class="dtlx-qldt-form-actions"><button class="dtlx-qldt-btn dtlx-qldt-btn-primary">Lưu</button><a class="dtlx-qldt-btn" href="${esc(url(SLUG))}">Huỷ</a></div></form></div>`;
  return h + layoutEnd();
}

export const view: View = {
  async get(c) {
    if (!isSuperAdmin(c.me)) return redirect(url('dashboard', { msg: 'Chỉ Quản trị viên cấp cao được quản lý chi nhánh.', type: 'error' }));
    const r = await api<any>(c, '/branches');
    if (r.status >= 400) return redirect(url('dashboard', { msg: r.data?.message || 'Bạn không có quyền.', type: 'error' }));
    const action = c.q.get('action') ?? '', id = parseInt(c.q.get('id') ?? '0', 10) || 0;
    if (action === 'them' || action === 'sua') return formHtml(c, r.data, action === 'sua' ? id : 0);
    return listHtml(c, r.data);
  },
  async post(c, form) {
    const action = c.q.get('action') ?? '';
    // Bộ lọc chi nhánh: mọi nhân viên (giới hạn phạm vi được kiểm tra ở API khi áp dụng).
    if (action === 'loc') {
      if (!c.me || c.me.isStudent) return redirect(url('dashboard'));
      const ids = form.getAll('chi_nhanh[]').map((x) => parseInt(String(x), 10)).filter((x) => x > 0);
      const total = c.branchFilter?.branches.length ?? 0;
      const value = !ids.length || ids.length >= total ? '' : ids.join('_');
      const back = String(form.get('back') ?? '');
      const to = back.startsWith('/admin') && !back.startsWith('//') ? back : url('dashboard');
      return redirect(to, `dtlx_branch=${value}; Path=/; SameSite=Lax; HttpOnly; Max-Age=${value ? 60 * 60 * 24 * 30 : 0}`);
    }
    if (!isSuperAdmin(c.me)) return redirect(url('dashboard', { msg: 'Chỉ Quản trị viên cấp cao được quản lý chi nhánh.', type: 'error' }));
    const body: Record<string, string> = {};
    for (const [k, v] of form.entries()) if (k !== 'dtlx_qldt_csrf' && typeof v === 'string') body[k] = v;
    if (action === 'luu') {
      const r = await api<any>(c, '/branches/save', { body });
      if (r.status >= 400) return redirect(url(SLUG, { action: body.id && body.id !== '0' ? 'sua' : 'them', id: body.id, msg: r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.', type: 'error' }));
      return redirect(url(SLUG, { msg: r.data.message }));
    }
    if (action === 'doi-trang-thai' || action === 'xoa') {
      const r = await api<any>(c, action === 'xoa' ? '/branches/delete' : '/branches/toggle', { body: { id: body.id } });
      return redirect(url(SLUG, r.status >= 400 ? { msg: r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.', type: 'error' } : { msg: r.data.message }));
    }
    return redirect(url(SLUG));
  },
};
