/** Nhân viên / Giáo viên – port của views/nhan-vien.php + staff-detail.php. */
import { dmy, esc, url } from '../html';
import { isHiddenPage } from '../../menu-data';
import { Ctx, api, apiForm } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import { docRow, docTableHead } from './hoc-vien-docs';
import { DETAIL_CSS, chip, fold } from './hoc-vien-detail';
import type { View } from '../router';

const SLUG = 'nhan-vien';
const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store' } });
const back = (msg: string, type: 'success' | 'error' = 'error', extra: Record<string, string | number> = {}) => redirect(url(SLUG, { ...extra, msg, type }));
const idOf = (c: Ctx) => Math.max(0, parseInt(c.q.get('id') ?? '0', 10) || 0);
const csrf = (c: Ctx) => `<input type="hidden" name="dtlx_qldt_csrf" value="${esc(c.me!.csrf)}">`;
const chk = (b: boolean) => (b ? " checked='checked'" : '');
const sel = (a: unknown, b: unknown) => (String(a ?? '') === String(b ?? '') ? " selected='selected'" : '');
const ROLE_LABEL: Record<string, string> = { admin: 'Quản trị viên', sap_lich: 'Sắp lịch', giao_vien: 'Giáo viên' };
const SUPER_ONLY = 'Chỉ Quản trị viên cấp cao được tạo, sửa hoặc ngừng tài khoản nhân sự.';

async function listPage(c: Ctx): Promise<string | Response> {
  const r = await api<any>(c, '/staff-form', { query: { s: c.q.get('s') ?? '', paged: c.q.get('paged') ?? '1' } });
  if (r.status === 403) return redirect(url('dashboard', { msg: r.data?.message || 'Bạn không có quyền.', type: 'error' }));
  const d = r.data, search = String(d.search ?? '');
  let h = layoutStart(c, SLUG, 'Nhân viên / Giáo viên') + flash(c);
  h += `
    <div class="max-[640px]:[.dtlx-qldt-body_&]:gap-[10px] max-[640px]:[.dtlx-qldt-body_&_>_span]:[flex:1_1_auto] flex justify-between items-center mb-[18px] gap-[12px] flex-wrap max-[560px]:items-stretch max-[560px]:[&_.dtlx-qldt-btn]:justify-center [.dtlx-qldt-body_&]:justify-end [.dtlx-qldt-body_&]:items-center [.dtlx-qldt-body_&]:gap-[12px] [.dtlx-qldt-body_&_>_span]:[margin-right:auto] [.dtlx-qldt-body_&_>_span]:[font-size:13px] [.dtlx-qldt-body_&_>_span]:[color:#64748b] [&_.dtlx-ss]:inline-block [&_.dtlx-ss]:[width:auto] [&_.dtlx-ss]:min-w-[170px] [&_form]:items-center">
<form method="get" class="dtlx-qldt-inline-filter max-[640px]:[.dtlx-qldt-body_&_>_:is(button,_.dtlx-qldt-btn)]:[grid-column:1_/_-1] max-[640px]:[.dtlx-qldt-body_&_>_:is(button,_.dtlx-qldt-btn)]:justify-center max-[640px]:[.dtlx-qldt-body_&_>_:is(button,_.dtlx-qldt-btn)]:text-center max-[640px]:[.dtlx-qldt-body_&_>_:is(button,_.dtlx-qldt-btn)]:[margin:0] flex items-center gap-[8px] max-[560px]:w-[100%] [.dtlx-qldt-body_&]:flex [.dtlx-qldt-body_&]:flex-wrap [.dtlx-qldt-body_&]:items-center [.dtlx-qldt-body_&]:gap-[10px] [.dtlx-qldt-body_&]:[min-width:0] [.dtlx-qldt-body_&]:[margin:0_auto_0_0] [.dtlx-qldt-body_&]:[flex:1_1_auto] max-[600px]:[.dtlx-qldt-body_&]:w-[100%] [&_.dtlx-ss]:inline-block [&_.dtlx-ss]:[width:auto] [&_.dtlx-ss]:min-w-[170px]"><input name="s" placeholder="Tìm tên nhân sự" value="${esc(search)}"><button class="dtlx-qldt-btn inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]">Tìm</button></form>
        <a href="${esc(url(SLUG, { action: 'them' }))}" class="dtlx-qldt-btn dtlx-qldt-btn-primary inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]">+ Thêm tài khoản</a>
    </div>
    <div class="dtlx-qldt-table-wrap [background:#fff] [border-radius:10px] overflow-x-auto [box-shadow:0_2px_10px_rgba(13,43,107,.06)] [.dtlx-qldt-body_&]:max-w-[100%] [.dtlx-qldt-body_&]:mb-[20px] max-[768px]:[overflow:visible] max-[768px]:[background:transparent] max-[768px]:[box-shadow:none] max-[768px]:[border-radius:0] [&:has(>_.dtlx-qldt-doc-table)]:[overflow:visible] [&:has(>_.dtlx-qldt-doc-table)]:[border:0] [&:has(>_.dtlx-qldt-doc-table)]:[background:transparent]">
        <table class="dtlx-qldt-table">
            <thead>
                <tr><th>Họ tên</th><th>Tên đăng nhập</th><th>Vai trò</th><th>SĐT</th><th>Chi nhánh</th><th>Chuyên môn</th><th></th></tr>
            </thead>
            <tbody>`;
  for (const s of d.rows as any[]) h += `
                        <tr>
                            <td><div class="flex items-center gap-[10px] min-w-[170px] [&_img]:w-[42px] [&_img]:h-[42px] [&_img]:[border-radius:50%] [&_img]:[object-fit:cover] [&_img]:[flex:0_0_42px] max-[768px]:[table.dtlx-qldt-table.dtlx-cards_td_&]:justify-end"><span class="w-[42px] h-[42px] [border-radius:50%] [object-fit:cover] [flex:0_0_42px] grid [place-items:center] [background:#e2e7f5] [color:#0d2b6b] font-semibold">${esc(Array.from(s.name)[0] ?? '')}</span><strong>${esc(s.name)}</strong></div></td>
                            <td>${esc(s.username)}</td>
                            <td><span class="${s.role === 'admin' ? 'dtlx-qldt-badge-red' : s.role === 'sap_lich' ? 'dtlx-qldt-badge-green' : 'dtlx-qldt-badge-blue'} [details.dtlx-sec>summary_&]:font-normal [.dtlx-qldt-body_&]:[font-size:var(--fs-small)] inline-block [padding:3px_10px] [border-radius:999px] [font-size:11px] font-bold">${ROLE_LABEL[s.role] ?? 'Giáo viên'}</span></td>
                            <td>${esc(s.phone)}</td>
                            <td>${esc(s.branches || '—')}</td>
                            <td>${esc(s.specialty)}</td>
                            <td class="dtlx-qldt-row-actions">
                                <a class="dtlx-qldt-btn dtlx-qldt-btn-sm inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:6px_12px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:34px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${esc(url(SLUG, { action: 'xem', id: s.id }))}">Chi tiết</a>
                                <a href="${esc(url(SLUG, { action: 'sua', id: s.id }))}" class="dtlx-qldt-btn dtlx-qldt-btn-sm inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:6px_12px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:34px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]">Sửa</a>
                                ${s.id !== d.me ? `<a href="${esc(url(SLUG, { action: 'xoa', id: s.id, confirm: c.me!.csrf }))}" class="dtlx-qldt-btn dtlx-qldt-btn-sm inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#e0a09d] [border-radius:7px] [padding:6px_12px] [gap:6px] bg-[#fff] text-[#b32d2e] [min-height:34px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#b32d2e] hover:bg-[#b32d2e] hover:text-[#fff] active:border-[#8f2223] active:bg-[#8f2223] active:text-[#fff] focus-visible:border-[#b32d2e] focus-visible:[border-radius:4px] focus-visible:bg-[#b32d2e] focus-visible:text-[#fff] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" data-dtlx-confirm="Xoá tài khoản này?" data-dtlx-confirm-title="Xác nhận xóa tài khoản" data-dtlx-confirm-button="Xóa tài khoản">Xoá</a>` : ''}
                            </td>
                        </tr>`;
  if (!d.rows.length) h += '<tr><td colspan="6" class="[.dtlx-qldt-body_&]:[color:#4b5565] max-[640px]:[.dtlx-qldt-body_table.dtlx-qldt-table[data-cards]_tbody_td&]:block max-[640px]:[.dtlx-qldt-body_table.dtlx-qldt-table[data-cards]_tbody_td&]:text-center max-[640px]:[.dtlx-qldt-body_table.dtlx-qldt-table[data-cards]_tbody_td&::before]:hidden [padding:30px] text-center [color:#999] max-[768px]:[table.dtlx-qldt-table.dtlx-cards_td&]:block max-[768px]:[table.dtlx-qldt-table.dtlx-cards_td&]:text-center max-[768px]:[table.dtlx-qldt-table.dtlx-cards_td&::before]:hidden">Chưa có tài khoản nào.</td></tr>';
  h += '</tbody></table></div><div class="max-[640px]:[.dtlx-qldt-body_&]:gap-[10px] max-[640px]:[.dtlx-qldt-body_&_>_span]:[flex:1_1_auto] flex justify-between items-center mb-[18px] gap-[12px] flex-wrap max-[560px]:items-stretch max-[560px]:[&_.dtlx-qldt-btn]:justify-center [.dtlx-qldt-body_&]:justify-end [.dtlx-qldt-body_&]:items-center [.dtlx-qldt-body_&]:gap-[12px] [.dtlx-qldt-body_&_>_span]:[margin-right:auto] [.dtlx-qldt-body_&_>_span]:[font-size:13px] [.dtlx-qldt-body_&_>_span]:[color:#64748b] [&_.dtlx-ss]:inline-block [&_.dtlx-ss]:[width:auto] [&_.dtlx-ss]:min-w-[170px] [&_form]:items-center">';
  if (d.page > 1) h += `<a class="dtlx-qldt-btn inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${esc(url(SLUG, { s: search, paged: d.page - 1 }))}">Trang trước</a>`;
  if (d.hasNext) h += `<a class="dtlx-qldt-btn inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${esc(url(SLUG, { s: search, paged: d.page + 1 }))}">Trang sau</a>`;
  return h + '</div>' + layoutEnd();
}

async function formPage(c: Ctx, action: 'them' | 'sua', id: number): Promise<string | Response> {
  const r = await api<any>(c, action === 'sua' ? `/staff-form/${id}/edit` : '/staff-form/new');
  if (r.status === 403) return back(r.data?.message === SUPER_ONLY || r.data?.message?.startsWith('Chỉ Quản trị viên cấp cao') ? SUPER_ONLY : r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.');
  if (r.status === 404) return layoutStart(c, SLUG, 'Nhân viên / Giáo viên') + flash(c) + '<p>Không tìm thấy tài khoản.</p>' + layoutEnd();
  const f = r.data, v = f.v;
  const field = (label: string, input: string) => `<div class="dtlx-qldt-field"><label>${label}</label>${input}</div>`;
  const text = (label: string, name: string, val: unknown, extra = '') => field(label, `<input type="text" name="${name}" value="${esc(val)}"${extra}>`);
  const selfEdit = action === 'sua' && id === f.me;
  let h = layoutStart(c, SLUG, 'Nhân viên / Giáo viên') + flash(c);
  h += `
    <div class="dtlx-qldt-card">
        <h2>${action === 'them' ? 'Thêm tài khoản' : 'Sửa tài khoản'}</h2>
        <div class="dtlx-qldt-staff-form [&_>_form]:[max-width:none] [&_>_form]:grid [&_>_form]:[grid-template-columns:minmax(0,_1fr)] [&_>_form]:gap-[20px] [&_>_form]:items-stretch [&_>_form_>_.dtlx-qldt-card]:[margin:0] [&_>_form_>_.dtlx-qldt-card]:[min-width:0] [&_>_form_>_#giay-to]:[grid-column:1_/_-1] min-[1000px]:[&_>_form]:[grid-template-columns:repeat(2,_minmax(0,_1fr))] [&_>_form]:[align-items:start]"><form method="post" enctype="multipart/form-data" class="dtlx-qldt-form">
            ${csrf(c)}<input type="hidden" name="staff_revision" value="${esc(f.revision)}">
            <div class="dtlx-qldt-card"><h2>Thông tin cơ bản</h2>
            <div class="dtlx-qldt-field-row">
                <div class="dtlx-qldt-field">
                    <label>Họ tên *</label>
                    <input type="text" name="ho_ten" value="${esc(v.name)}" required>
                </div>
                <div class="dtlx-qldt-field">
                    <label>Vai trò</label>
                    <select name="vai_tro">
                        <option value="giao_vien" ${sel(v.role || 'giao_vien', 'giao_vien')}>Giáo viên</option>
                        <option value="sap_lich" ${sel(v.role, 'sap_lich')}>Sắp lịch</option>
                        <option value="admin" ${sel(v.role, 'admin')}>Quản trị viên</option>
                    </select>
                </div>
            </div>
            ${(f.branchOptions as any[])?.length ? `<div class="dtlx-qldt-field"><label>Chi nhánh làm việc</label><input type="hidden" name="chi_nhanh_submitted" value="1"><div style="display:flex;flex-wrap:wrap;gap:14px">${(f.branchOptions as any[]).map((b) => `<label><input type="checkbox" name="chi_nhanh_ids[]" value="${b.id}"${(f.branchIds as number[]).includes(b.id) ? ' checked' : ''}${f.isSuper ? '' : ' disabled'}> ${esc(b.name)}</label>`).join('')}</div><p class="description">Không tick chi nhánh nào = chi nhánh mặc định. Giáo viên chỉ ghi nhận nơi làm việc, không bị lọc dữ liệu theo chi nhánh.</p></div>` : ''}
            <div class="dtlx-qldt-field-row">
                <div class="dtlx-qldt-field">
                    <label>Số điện thoại</label>
                    <input type="text" name="sdt" value="${esc(v.phone)}">
                </div>
                <div class="dtlx-qldt-field">
                    <label>Thư điện tử</label>
                    <input type="email" name="email" value="${esc(v.email)}">
                </div>
            </div>
            <div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>Phân loại giáo viên</label><select name="loai_giao_vien"><option value="">— Không áp dụng —</option>${['Lý thuyết', 'Thực hành', 'Cả hai'].map((t) => `<option ${sel(v.teacherType, t)}>${t}</option>`).join('')}</select></div><div class="dtlx-qldt-field"><label>Hạng GPLX</label><input name="hang_gplx" value="${esc(v.license)}" placeholder="VD: C"></div></div>
            </div>
            <div class="dtlx-qldt-card"><h2>Tài khoản đăng nhập <small>(không bắt buộc)</small></h2>
            <div class="dtlx-qldt-field-row">
                <div class="dtlx-qldt-field">
                    <label>Tên đăng nhập</label>
                    <input type="text" name="username" value="${esc(v.username)}">
                </div>
                <div class="dtlx-qldt-field">
                    <label>Mật khẩu ${action === 'sua' ? '(để trống nếu không đổi)' : '(từ 6 ký tự)'}</label>
                    <input type="password" name="password" minlength="6">
                </div>
            </div>
            </div>
            <div class="dtlx-qldt-card" id="giay-to"><h2>Giấy tờ</h2><p class="description">Tick “Đã nhận bản giấy” và nhập ngày nhận, số giấy tờ, ngày cấp, ngày hết hạn, nơi cấp để tra cứu. Có thể bổ sung scan sau; xác nhận hợp lệ được ghi riêng. Không bắt buộc khi tạo hồ sơ nhân viên.</p>
                ${docTableHead()}${(f.docs as any[]).map((d, i) => docRow(i, d.type, d.label, d.note, d.required ? 'Bắt buộc' : '', d.status, true)).join('')}</tbody></table></div>
            </div>
            <details class="[margin:18px_0] [padding:0_16px] [border:1px_solid_#dfe5ef] [border-radius:10px] [background:#fafbfe] [&_>_summary]:cursor-pointer [&_>_summary]:[padding:14px_0] [&_>_summary]:font-bold [&_>_summary]:[color:#0d2b6b] [&[open]]:pb-[16px] [&_h3]:[margin:18px_0_8px] [&_h3]:[color:#0d2b6b] [&_h3]:[font-size:15px] [.dtlx-qldt-card&]:[padding-top:0] [.dtlx-qldt-card&]:[padding-bottom:0] [.dtlx-qldt-card&[open]]:pb-[20px] [.dtlx-qldt-card&_>_summary]:[padding:18px_0] [.dtlx-qldt-staff-form_>_form_>_&]:[grid-column:1_/_-1] [.dtlx-qldt-staff-form_>_form_>_&]:[margin:0]"><summary>Thông tin bổ sung (không bắt buộc)</summary>
            <div class="dtlx-qldt-field">
                <label>Chuyên môn (nếu là Giáo viên)</label>
                <input type="text" name="chuyen_mon" value="${esc(v.specialty)}" placeholder="VD: Dạy hạng B2, C">
            </div>
            <div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>Số giấy chứng nhận giáo viên dạy thực hành / tập huấn</label><input name="gp_day_so" value="${esc(v.permitNo)}"></div><div class="dtlx-qldt-field"><label>Ngày hết hạn</label><input type="date" name="gp_day_han" value="${esc(v.permitExpiry)}"></div></div>
            <div class="dtlx-qldt-card"><h2>Tiêu chuẩn theo Nghị định 94/2026/NĐ-CP</h2><p class="description">Dùng để rà soát hồ sơ giáo viên; tải bản scan văn bằng tại Kho hồ sơ số.</p><div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>Trình độ bằng tốt nghiệp</label><select name="trinh_do"><option value="">— Chọn —</option>${['Trung cấp', 'Cao đẳng', 'Đại học', 'Thạc sĩ', 'Tiến sĩ', 'Khác'].map((t) => `<option ${sel(v.level, t)}>${t}</option>`).join('')}</select></div><div class="dtlx-qldt-field"><label>Chuyên ngành</label><input name="chuyen_nganh" value="${esc(v.major)}" placeholder="VD: Công nghệ kỹ thuật ô tô"></div></div><div class="dtlx-qldt-field"><label>Văn bằng / chứng chỉ nghiệp vụ sư phạm</label><input name="su_pham" value="${esc(v.pedagogy)}" placeholder="VD: Chứng chỉ nghiệp vụ sư phạm bậc 1, số ..."></div></div>
            <div class="dtlx-qldt-field"><label>Ảnh giáo viên</label><input type="file" name="anh_dai_dien" accept="image/jpeg,image/png,image/webp"></div>
            <div class="dtlx-qldt-card"><h2>Hồ sơ công tác</h2><p>Chức danh và bộ phận được quản lý riêng với quyền đăng nhập.</p><div class="dtlx-qldt-field"><label>Mã nhân sự</label><input type="text" name="staff_code" value="${esc(v.staffCode)}"></div><div class="dtlx-qldt-field"><label>Bộ phận</label><input type="text" name="department" value="${esc(v.department)}"></div><div class="dtlx-qldt-field"><label>Chức danh</label><input type="text" name="job_title" value="${esc(v.jobTitle)}"></div><div class="dtlx-qldt-field"><label>Ngày bắt đầu</label><input type="date" name="employment_start" value="${esc(v.start)}"></div><div class="dtlx-qldt-field"><label>Ngày kết thúc</label><input type="date" name="employment_end" value="${esc(v.end)}"></div><div class="dtlx-qldt-field"><label>Số GPLX</label><input type="text" name="license_no" value="${esc(v.licenseNo)}"></div><div class="dtlx-qldt-field"><label>Hạn GPLX</label><input type="date" name="license_expiry" value="${esc(v.licenseExpiry)}"></div><div class="dtlx-qldt-field"><label>Trạng thái công tác</label><select name="work_status">${['Đang làm việc', 'Tạm ngưng', 'Ngừng công tác'].map((w) => `<option ${sel(v.work || 'Đang làm việc', w)}>${w}</option>`).join('')}</select></div></div>            <div class="dtlx-qldt-field"><label>Lý do thay đổi công tác / vai trò</label><textarea name="staff_reason"></textarea></div>
            </details>
            <details class="dtlx-qldt-card--nhaycam [border-left:4px_solid_#ffb020] [background:#fffdf7] [&_h2]:flex [&_h2]:items-center [&_h2]:gap-[8px] [.dtlx-qldt-staff-form_>_form_>_&]:[grid-column:1_/_-1] [.dtlx-qldt-staff-form_>_form_>_&]:[border-color:#f0c36d] [.dtlx-qldt-staff-form_>_form_>_&]:[background:#fffdf6] [margin:18px_0] [padding:0_16px] [border:1px_solid_#dfe5ef] [border-radius:10px] [background:#fafbfe] [&_>_summary]:cursor-pointer [&_>_summary]:[padding:14px_0] [&_>_summary]:font-bold [&_>_summary]:[color:#0d2b6b] [&[open]]:pb-[16px] [&_h3]:[margin:18px_0_8px] [&_h3]:[color:#0d2b6b] [&_h3]:[font-size:15px] [.dtlx-qldt-card&]:[padding-top:0] [.dtlx-qldt-card&]:[padding-bottom:0] [.dtlx-qldt-card&[open]]:pb-[20px] [.dtlx-qldt-card&_>_summary]:[padding:18px_0] [.dtlx-qldt-staff-form_>_form_>_&]:[margin:0]"><summary>Phân quyền (chỉ Quản trị viên cấp cao thấy mục này)</summary>
                    <div class="dtlx-qldt-field">
                        <label>
                            <input type="checkbox" name="super_admin" value="1"${chk(v.superAdmin)}${selfEdit ? ' disabled' : ''}>
                            Quản trị viên cấp cao (toàn quyền, có thể cấp/thu hồi quyền truy cập từng mục cho Quản trị viên khác)
                        </label>${selfEdit ? '\n                            <p class="description">Không thể tự bỏ quyền Quản trị viên cấp cao của chính mình ở đây — nhờ 1 Quản trị viên cấp cao khác thực hiện nếu cần.</p>\n                            <input type="hidden" name="super_admin" value="1">' : ''}
                    </div>
                    <div class="dtlx-qldt-field">
                        <label>Được truy cập các mục sau (chỉ áp dụng khi Vai trò = Quản trị viên, không phải Quản trị viên cấp cao)</label>
                        <p class="description">Không chọn mục nào khi lưu = không được truy cập phân hệ nào. Tài khoản chưa cấu hình được áp dụng quyền mặc định. Muốn giới hạn thì chọn đúng các mục được phép, các mục còn lại sẽ tự ẩn khỏi trình đơn và chặn truy cập trực tiếp.</p>
                        <input type="hidden" name="module_quyen_submitted" value="1">
                        <div class="max-h-[280px] overflow-auto grid [grid-template-columns:repeat(2,_1fr)] [gap:4px_8px] [padding:8px] [background:#f7f8fb] [border:1px_solid_#e8eaef] [border-radius:8px] [&_label]:[padding:7px_10px] [&_label]:[border-radius:6px] [&_label]:[transition:background_.12s_ease] [&_label:hover]:[background:#eef1f8] max-[900px]:[grid-template-columns:1fr]">
                            ${(f.modules as [string, string][]).filter(([slug]) => isHiddenPage(slug)).map(([slug]) => (Array.isArray(v.perms) && v.perms.includes(slug) ? `<input type="hidden" name="module_quyen[]" value="${esc(slug)}">` : '')).join('')}
                            ${(f.modules as [string, string][]).filter(([slug]) => !isHiddenPage(slug)).map(([slug, label]) => `<label><input type="checkbox" name="module_quyen[]" value="${esc(slug)}"${chk(Array.isArray(v.perms) && v.perms.includes(slug))}> ${esc(label)}</label>`).join('\n                            ')}
                        </div>
                    </div>
                </details>
            <div class="dtlx-qldt-form-actions">
                <button type="submit" class="dtlx-qldt-btn dtlx-qldt-btn-primary inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]">Lưu</button>
                <a href="${esc(url(SLUG))}" class="dtlx-qldt-btn inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]">Huỷ</a>
            </div>
        </form></div>
    </div>
`;
  return h + layoutEnd();
}

async function detailPage(c: Ctx, id: number): Promise<string | Response> {
  const r = await api<any>(c, `/staff-form/${id}/detail`);
  if (r.status === 403) return redirect(url('dashboard', { msg: r.data?.message || 'Bạn không có quyền.', type: 'error' }));
  if (r.status >= 400) return back(r.data?.message || 'Hồ sơ nhân sự không hợp lệ.');
  const d = r.data, info = new Map<string, string>(d.info as [string, string][]);
  const cell = (label: string, v: unknown, wide = false) => `<div${wide ? ' class="wide"' : ''}><small>${esc(label)}</small><span>${esc(v === undefined || v === null || String(v) === '' ? '—' : String(v))}</span></div>`;
  const items = d.items as any[], okN = items.filter((x) => x.ok).length, teacher = d.role === 'giao_vien';
  const roleTone = d.role === 'admin' ? 'red' : d.role === 'sap_lich' ? 'green' : 'blue';
  const eduLine = [d.education.level, d.education.major, d.education.pedagogy ? 'Sư phạm: ' + d.education.pedagogy : ''].filter(Boolean).join(' · ');
  let h = layoutStart(c, SLUG, 'Nhân viên / Giáo viên') + flash(c) + DETAIL_CSS;
  h += `<div class="flex gap-[14px] items-center flex-wrap [background:#fff] [border-radius:10px] [padding:12px_16px] [box-shadow:0_2px_10px_rgba(13,43,107,.06)] mb-[10px]"><div class="w-[46px] h-[46px] [border-radius:50%] [background:#0d2b6b] [color:#fff] grid [place-items:center] font-bold [font-size:20px] [flex:none]">${esc([...String(d.name)][0] ?? '')}</div><div class="[flex:1] min-w-[200px] [&_h2]:[margin:0] [&_h2]:[font-size:18px] [&_h2]:[line-height:1.2]"><h2>${esc(d.name)}</h2><div class="[color:#667] [font-size:13px] mt-[2px] flex gap-[6px] flex-wrap items-center"><span>${esc(info.get('Mã nhân sự') || '')}</span>${chip(ROLE_LABEL[d.role] ?? 'Giáo viên', roleTone as any)}${d.superAdmin ? chip('Cấp cao', 'red') : ''}${chip(d.workStatus || 'Đang làm việc', d.workStatus === 'Đang làm việc' ? 'green' : 'gray')}${teacher && info.get('Loại giáo viên') ? `<span>· ${esc(info.get('Loại giáo viên')!)}</span>` : ''}${(d.branches as string[]).length ? `<span>· ${esc((d.branches as string[]).join(', '))}</span>` : ''}</div></div>`
    + `<div class="dtlx-no-print" style="display:flex;gap:8px;flex-wrap:wrap"><a class="dtlx-qldt-btn inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${esc(url(SLUG))}">← Danh sách</a>${c.me!.superAdmin ? `<a class="dtlx-qldt-btn dtlx-qldt-btn-primary inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]" href="${esc(url(SLUG, { action: 'sua', id }))}">Sửa tài khoản</a>` : ''}</div></div>`;
  h += `<div class="flex gap-[8px] flex-wrap mb-[10px]"><div class="[flex:1] min-w-[130px] [background:#fff] [border-radius:8px] [padding:7px_12px] [box-shadow:0_1px_6px_rgba(13,43,107,.06)] [font-size:12px] [color:#667] [&_b]:block [&_b]:[font-size:15px] [&_b]:[color:#111] [&.bad_b]:[color:#b32d2e] [&.ok_b]:[color:#1d6b3a]">Giấy tờ<b>${(d.documents as any[]).length} loại</b></div>${items.length ? `<div class="${okN === items.length ? 'ok' : 'bad'} [flex:1] min-w-[130px] [background:#fff] [border-radius:8px] [padding:7px_12px] [box-shadow:0_1px_6px_rgba(13,43,107,.06)] [font-size:12px] [color:#667] [&_b]:block [&_b]:[font-size:15px] [&_b]:[color:#111] [&.bad_b]:[color:#b32d2e] [&.ok_b]:[color:#1d6b3a]">Tiêu chuẩn giáo viên<b>${okN}/${items.length} đạt</b></div>` : ''}<div class="[flex:1] min-w-[130px] [background:#fff] [border-radius:8px] [padding:7px_12px] [box-shadow:0_1px_6px_rgba(13,43,107,.06)] [font-size:12px] [color:#667] [&_b]:block [&_b]:[font-size:15px] [&_b]:[color:#111] [&.bad_b]:[color:#b32d2e] [&.ok_b]:[color:#1d6b3a]">Lịch sử công tác<b>${(d.events as any[]).length} sự kiện</b></div></div>`;
  h += `<div class="[background:#fff] [border-radius:10px] [padding:10px_16px_12px] [box-shadow:0_2px_10px_rgba(13,43,107,.06)] mb-[10px] grid [grid-template-columns:repeat(auto-fill,minmax(200px,1fr))] [gap:8px_18px] [&_div]:[min-width:0] [&_small]:block [&_small]:[color:#889] [&_small]:[font-size:11px] [&_small]:uppercase [&_small]:[letter-spacing:.02em] [&_span]:[font-size:13px] [&_span]:[word-break:break-word] [&_.wide]:[grid-column:1/-1]">${cell('Điện thoại', d.phone)}${cell('Thư điện tử', d.email)}${cell('Tên đăng nhập', info.get('Tên đăng nhập'))}${cell('Bộ phận', info.get('Bộ phận'))}${cell('Chức danh', info.get('Chức danh'))}${cell('Làm việc', [info.get('Ngày bắt đầu') ? 'từ ' + dmy(info.get('Ngày bắt đầu')!) : '', info.get('Ngày kết thúc') ? 'đến ' + dmy(info.get('Ngày kết thúc')!) : ''].filter(Boolean).join(' '))}${cell('Chi nhánh làm việc', (d.branches as string[]).join(', '))}${eduLine ? cell('Trình độ / chuyên ngành', eduLine) : ''}`
    + (teacher || info.get('Hạng/chuyên môn được dạy') ? `${cell('Hạng / chuyên môn dạy', info.get('Hạng/chuyên môn được dạy'))}${cell('Giấy phép dạy thực hành', [info.get('Giấy phép dạy thực hành'), info.get('Hạn giấy phép') ? 'hạn ' + dmy(info.get('Hạn giấy phép')!) : ''].filter(Boolean).join(' · '))}${cell('GPLX', [info.get('Số GPLX'), info.get('Hạn GPLX') ? 'hạn ' + dmy(info.get('Hạn GPLX')!) : ''].filter(Boolean).join(' · '))}` : '')
    + '</div>';
  let docs = `<div class="dtlx-qldt-card" id="giay-to"><h2>Giấy tờ đã nộp</h2><p>Bản giấy và bản scan có thể lưu cùng một giấy tờ. Tick “Đã nhận bản giấy” để ghi nhận tiếp nhận; chỉ tick “Đã kiểm tra bản giấy hợp lệ” sau khi đối chiếu.</p><form method="post" enctype="multipart/form-data" class="dtlx-qldt-form">${csrf(c)}<input type="hidden" name="operation_token" value="${esc(d.operationToken)}"><input type="hidden" name="business_action" value="document_intake">`;
  docs += docTableHead() + (d.documents as any[]).map((x, i) => docRow(i, x.type, x.label, x.note, x.required ? 'Bắt buộc' : '', x.status, true)).join('') + '</tbody></table></div><div class="dtlx-qldt-form-actions"><button class="dtlx-qldt-btn dtlx-qldt-btn-primary inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]">Lưu giấy tờ</button></div></form></div>';
  h += fold(docs, chip(`${(d.documents as any[]).length} loại`));
  if (items.length) {
    let t = '<div class="dtlx-qldt-card"><h2>Tiêu chuẩn giáo viên theo Nghị định 94/2026/NĐ-CP</h2><p>Từ 01/7/2026 không còn yêu cầu số năm lái xe; giáo viên lý thuyết không bắt buộc GPLX. Bảng này để rà soát, không chặn xếp lịch.</p><div class="dtlx-qldt-table-wrap [background:#fff] [border-radius:10px] overflow-x-auto [box-shadow:0_2px_10px_rgba(13,43,107,.06)] [.dtlx-qldt-body_&]:max-w-[100%] [.dtlx-qldt-body_&]:mb-[20px] max-[768px]:[overflow:visible] max-[768px]:[background:transparent] max-[768px]:[box-shadow:none] max-[768px]:[border-radius:0] [&:has(>_.dtlx-qldt-doc-table)]:[overflow:visible] [&:has(>_.dtlx-qldt-doc-table)]:[border:0] [&:has(>_.dtlx-qldt-doc-table)]:[background:transparent]"><table class="dtlx-qldt-table"><thead><tr><th>Tiêu chuẩn</th><th>Kết quả</th><th>Ghi chú</th></tr></thead><tbody>';
    for (const it of items) t += `<tr><td>${esc(it.label)}</td><td><span class="dtlx-qldt-badge-${it.ok ? 'green' : 'red'} [details.dtlx-sec>summary_&]:font-normal [.dtlx-qldt-body_&]:[font-size:var(--fs-small)] inline-block [padding:3px_10px] [border-radius:999px] [font-size:11px] font-bold">${it.ok ? 'Đạt' : 'Cần bổ sung'}</span></td><td>${esc(it.note)}</td></tr>`;
    h += fold(t + '</tbody></table></div></div>', chip(`${okN}/${items.length} đạt`, okN === items.length ? 'green' : 'red'));
  }
  let ev = '<div class="dtlx-qldt-card"><h2>Lịch sử công tác và quyền</h2><div class="dtlx-qldt-table-wrap [background:#fff] [border-radius:10px] overflow-x-auto [box-shadow:0_2px_10px_rgba(13,43,107,.06)] [.dtlx-qldt-body_&]:max-w-[100%] [.dtlx-qldt-body_&]:mb-[20px] max-[768px]:[overflow:visible] max-[768px]:[background:transparent] max-[768px]:[box-shadow:none] max-[768px]:[border-radius:0] [&:has(>_.dtlx-qldt-doc-table)]:[overflow:visible] [&:has(>_.dtlx-qldt-doc-table)]:[border:0] [&:has(>_.dtlx-qldt-doc-table)]:[background:transparent]"><table class="dtlx-qldt-table"><thead><tr><th>Thời điểm</th><th>Người thực hiện</th><th>Trạng thái công tác</th><th>Vai trò</th><th>Lý do</th></tr></thead><tbody>';
  for (const e of d.events as any[]) ev += `<tr><td>${esc(e.at)}</td><td>${esc(e.actor)}</td><td>${esc((e.from || '—') + ' → ' + (e.to || '—'))}</td><td>${esc((ROLE_LABEL[e.roleFrom] ?? (e.roleFrom || '—')) + ' → ' + (ROLE_LABEL[e.roleTo] ?? (e.roleTo || '—')))}</td><td>${esc(e.reason) || '—'}</td></tr>`;
  if (!(d.events as any[]).length) ev += '<tr><td colspan="5" class="[.dtlx-qldt-body_&]:[color:#4b5565] max-[640px]:[.dtlx-qldt-body_table.dtlx-qldt-table[data-cards]_tbody_td&]:block max-[640px]:[.dtlx-qldt-body_table.dtlx-qldt-table[data-cards]_tbody_td&]:text-center max-[640px]:[.dtlx-qldt-body_table.dtlx-qldt-table[data-cards]_tbody_td&::before]:hidden [padding:30px] text-center [color:#999] max-[768px]:[table.dtlx-qldt-table.dtlx-cards_td&]:block max-[768px]:[table.dtlx-qldt-table.dtlx-cards_td&]:text-center max-[768px]:[table.dtlx-qldt-table.dtlx-cards_td&::before]:hidden">Chưa có lịch sử công tác.</td></tr>';
  h += fold(ev + '</tbody></table></div></div>', chip(String((d.events as any[]).length)));
  return h + layoutEnd();
}

export const view: View = {
  async get(c) {
    const action = (c.q.get('action') ?? 'danh-sach').toLowerCase().replace(/[^a-z0-9_-]/g, ''), id = idOf(c);
    if (['them', 'sua', 'xoa'].includes(action) && !c.me!.superAdmin) return back(SUPER_ONLY);
    if (action === 'xoa' && id) {
      if (c.q.get('confirm') !== c.me!.csrf) return listPage(c);
      const r = await api<any>(c, `/staff-form/${id}/delete`, { body: {} });
      return back(r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.');
    }
    if (action === 'xem' && id) return detailPage(c, id);
    if (action === 'them' || action === 'sua') return formPage(c, action, id);
    return listPage(c);
  },

  async post(c, form) {
    const action = (c.q.get('action') ?? '').toLowerCase().replace(/[^a-z0-9_-]/g, ''), id = idOf(c);
    if (action === 'xem' && id && form.get('business_action') === 'document_intake') {
      const fwd = new FormData(); for (const [k, v] of form.entries()) if (!['dtlx_qldt_csrf', 'business_action'].includes(k)) fwd.append(k, v as any);
      const r = await apiForm<any>(c, `/staff-form/${id}/documents-intake`, fwd);
      const msg = r.status < 400 ? r.data.message : r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.';
      return redirect(url(SLUG, { action: 'xem', id, msg, type: r.status < 400 ? 'success' : 'error' }) + '#giay-to');
    }
    if (!['them', 'sua'].includes(action)) return back('Biểu mẫu cũ đã hết hạn. Vui lòng tải lại trang.');
    if (!c.me!.superAdmin) return back(SUPER_ONLY);
    const fwd = new FormData(); for (const [k, v] of form.entries()) if (k !== 'dtlx_qldt_csrf') fwd.append(k, v as any);
    const r = await apiForm<any>(c, action === 'sua' ? `/staff-form/${id}/save` : '/staff-form/save', fwd);
    if (r.status < 400) return back(r.data.message, 'success');
    const msg = r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.';
    return ['Vui lòng nhập đầy đủ Họ tên và Tên đăng nhập.', 'Mật khẩu tối thiểu 6 ký tự.'].includes(msg) && !(action === 'sua' && msg.startsWith('Mật')) ? back(msg, 'error', { action, ...(action === 'sua' ? { id } : {}) }) : back(msg);
  },
};
