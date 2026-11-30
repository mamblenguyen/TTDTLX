/** Trang Chi nhánh (chỉ Quản trị viên cấp cao) + nhận bộ lọc chi nhánh trên thanh menu (mọi nhân viên có từ 2 chi nhánh). */
import { esc, url } from '../html';
import { assetUrl } from '../assets';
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
  h += `<link rel="stylesheet" href="${assetUrl('/legacy/inline/chi-nhanh.css')}">`;
  h += `<div class="max-[640px]:[.dtlx-qldt-body_&]:gap-[10px] max-[640px]:[.dtlx-qldt-body_&_>_span]:[flex:1_1_auto] flex justify-between items-center mb-[18px] gap-[12px] flex-wrap max-[560px]:items-stretch max-[560px]:[&_.dtlx-qldt-btn]:justify-center [.dtlx-qldt-body_&]:justify-end [.dtlx-qldt-body_&]:items-center [.dtlx-qldt-body_&]:gap-[12px] [.dtlx-qldt-body_&_>_span]:[margin-right:auto] [.dtlx-qldt-body_&_>_span]:[font-size:13px] [.dtlx-qldt-body_&_>_span]:[color:#64748b] [&_.dtlx-ss]:inline-block [&_.dtlx-ss]:[width:auto] [&_.dtlx-ss]:min-w-[170px] [&_form]:items-center"><span>${d.rows.length} chi nhánh, ${active} đang hoạt động</span><a class="dtlx-qldt-btn dtlx-qldt-btn-primary inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${esc(url(SLUG, { action: 'them' }))}">+ Thêm chi nhánh</a></div>`;
  h += '<div class="dtlx-qldt-card"><div class="dtlx-qldt-table-wrap [background:#fff] [border-radius:10px] overflow-x-auto [box-shadow:0_2px_10px_rgba(13,43,107,.06)] [.dtlx-qldt-body_&]:max-w-[100%] [.dtlx-qldt-body_&]:mb-[20px] max-[768px]:[overflow:visible] max-[768px]:[background:transparent] max-[768px]:[box-shadow:none] max-[768px]:[border-radius:0] [&:has(>_.dtlx-qldt-doc-table)]:[overflow:visible] [&:has(>_.dtlx-qldt-doc-table)]:[border:0] [&:has(>_.dtlx-qldt-doc-table)]:[background:transparent]"><table class="dtlx-qldt-table dtlx-branch-table"><thead><tr><th>Mã</th><th>Chi nhánh</th><th>Liên hệ</th><th>Người phụ trách</th><th>Trạng thái</th><th></th></tr></thead><tbody>';
  for (const r of d.rows as any[]) {
    const off = r.status !== 'hoat_dong';
    h += `<tr class="${off ? 'dtlx-off' : ''}"><td data-l="Mã"><span class="inline-block [background:#e4ecff] [color:#1c3d8f] [border-radius:6px] [padding:1px_8px] font-bold">${esc(r.code)}</span></td><td data-l="Chi nhánh"><strong class="!text-[#1c3d8f]">${esc(r.name)}</strong>${r.isDefault ? '<span class="[background:#e0f3e7] [color:#1d6b3a] [font-size:11px] [padding:0_6px] [border-radius:8px] ml-[6px]">Mặc định</span>' : ''}${r.address ? `<br><small>${esc(r.address)}</small>` : ''}</td>`
      + `<td data-l="Liên hệ">${esc(r.phone || '—')}${r.email ? `<br><small>${esc(r.email)}</small>` : ''}</td><td data-l="Người phụ trách">${esc(r.manager || '—')}</td><td data-l="Trạng thái"><span class="${off ? 'off' : 'on'} inline-block [padding:1px_10px] [border-radius:10px] [font-size:12px] [&.on]:[background:#e0f3e7] [&.on]:[color:#1d6b3a] [&.off]:[background:#e6e6e6] [&.off]:[color:#555]">${off ? 'Ngừng' : 'Hoạt động'}</span></td>`
      + `<td class="dtlx-qldt-row-actions"><a class="dtlx-qldt-btn dtlx-qldt-btn-sm inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:6px_12px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:34px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${esc(url(SLUG, { action: 'sua', id: r.id }))}">Sửa</a>`
      + (r.isDefault ? '' : `<form method="post" style="display:inline" action="${esc(url(SLUG, { action: 'doi-trang-thai' }))}">${csrf(c)}<input type="hidden" name="id" value="${r.id}"><button class="dtlx-qldt-btn dtlx-qldt-btn-sm inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:6px_12px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:34px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]">${off ? 'Mở lại' : 'Ngừng'}</button></form>`
        + `<form method="post" style="display:inline" action="${esc(url(SLUG, { action: 'xoa' }))}" data-dtlx-confirm="Xóa chi nhánh ${esc(r.name)}? Chỉ xóa được chi nhánh chưa có dữ liệu." data-dtlx-confirm-title="Xóa chi nhánh" data-dtlx-confirm-button="Xóa chi nhánh">${csrf(c)}<input type="hidden" name="id" value="${r.id}"><button class="dtlx-qldt-btn dtlx-qldt-btn-sm inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:6px_12px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:34px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]">Xóa</button></form>`)
      + '</td></tr>';
  }
  return h + '</tbody></table></div></div>' + layoutEnd();
}

function formHtml(c: Ctx, d: any, id: number): string {
  const r = (d.rows as any[]).find((x) => x.id === id) ?? { id: 0, code: '', name: '', address: '', phone: '', email: '', managerId: 0, foundedDate: '', licenseNo: '', taxCode: '', note: '', status: 'hoat_dong', isDefault: false };
  let h = layoutStart(c, SLUG, id ? 'Sửa chi nhánh' : 'Thêm chi nhánh') + flash(c);
  h += `<div class="dtlx-qldt-card"><form method="post" class="dtlx-qldt-form" action="${esc(url(SLUG, { action: 'luu' }))}">${csrf(c)}<input type="hidden" name="id" value="${id}">`;
  h += `<div class="dtlx-qldt-field-row">${f('Mã chi nhánh *', `<input class="![text-transform:uppercase]" name="ma" required maxlength="30" value="${esc(r.code)}">`, 'Duy nhất, in hoa, không dấu (ví dụ CT, HN).')}${f('Tên chi nhánh *', `<input name="ten" required maxlength="190" value="${esc(r.name)}">`)}</div>`;
  h += f('Địa chỉ', `<input name="dia_chi" value="${esc(r.address)}">`);
  h += `<div class="dtlx-qldt-field-row">${f('Số điện thoại', `<input name="sdt" value="${esc(r.phone)}">`)}${f('Email', `<input type="email" name="email" value="${esc(r.email)}">`)}</div>`;
  h += `<div class="dtlx-qldt-field-row">${f('Người phụ trách', `<select name="nguoi_phu_trach"><option value="">— Chưa chọn —</option>${(d.staff as any[]).map((s) => `<option value="${s.id}"${s.id === r.managerId ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}</select>`)}${f('Ngày thành lập', `<input type="date" name="ngay_thanh_lap" value="${esc(r.foundedDate)}">`)}</div>`;
  h += `<div class="dtlx-qldt-field-row">${f('Số giấy phép đào tạo', `<input name="so_giay_phep_dao_tao" value="${esc(r.licenseNo)}">`)}${f('Mã số thuế', `<input name="mst" value="${esc(r.taxCode)}">`)}</div>`;
  h += f('Ghi chú', `<textarea name="ghi_chu" rows="3">${esc(r.note)}</textarea>`);
  h += f('Trạng thái', r.isDefault ? '<input type="hidden" name="trang_thai" value="hoat_dong"><input disabled value="Hoạt động (chi nhánh mặc định không ngừng được)">' : `<select name="trang_thai"><option value="hoat_dong"${r.status === 'hoat_dong' ? ' selected' : ''}>Hoạt động</option><option value="ngung"${r.status === 'ngung' ? ' selected' : ''}>Ngừng</option></select>`);
  h += `<div class="dtlx-qldt-form-actions"><button class="dtlx-qldt-btn dtlx-qldt-btn-primary inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]">Lưu</button><a class="dtlx-qldt-btn inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${esc(url(SLUG))}">Huỷ</a></div></form></div>`;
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
