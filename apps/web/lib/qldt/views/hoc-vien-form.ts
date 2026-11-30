/** Form thêm/sửa học viên – port của nhánh 'them'/'sua' trong views/hoc-vien.php (+ legal_identity_fields, legal_upgrade_fields, legal_extra_fields). */
import { esc, numberFormat, url } from '../html';
import { Ctx, api, isAdmin } from '../session';
import { STUDENT_STATUS, LICENSES } from '../../constants';
import { formDocuments, formGksk } from './hoc-vien-docs';
import { extraFeesForm } from './extra-fees';

const sel = (a: unknown, b: unknown) => (String(a ?? '') === String(b ?? '') ? " selected='selected'" : '');
const csrf = (c: Ctx) => `<input type="hidden" name="dtlx_qldt_csrf" value="${esc(c.me!.csrf)}">`;

/** Nháp biểu mẫu khi lưu lỗi (student_error → $_SESSION['dtlx_student_draft']): lưu ở API theo tài khoản, 30 phút, lấy một lần. */
export const saveDraft = (c: Ctx, id: number, action: string, values: Record<string, any>) => api(c, '/drafts/save', { body: { id, action, values } }).catch(() => undefined);

interface Opt { id: number; name?: string; title?: string; fullName?: string; licenseClass?: string; price?: number; salePrice?: number | null; status?: string }

export async function render(c: Ctx, action: 'them' | 'sua', id: number, layoutStart: (c: Ctx, a: string, t: string) => string, flashHtml: string): Promise<string | null> {
  let base: Record<string, any> = {}, revision = '', paid = 0, hasStudent = false, docForm: any = null;
  if (action === 'sua') {
    const r = await api<any>(c, `/students/${id}/form`);
    if (r.status !== 200) return null;
    base = r.data.values; revision = r.data.revision; paid = r.data.paid; hasStudent = true; docForm = r.data.docForm;
  }
  const dr = (await api<any>(c, '/drafts/take', { body: {} })).data;
  const draft = dr && !dr.none && dr.id === id && dr.action === action ? (dr as { values: Record<string, any> }) : null;
  const m = (k: string): any => draft?.values[k] ?? base[k] ?? '';
  if (!docForm) docForm = (await api<any>(c, '/students/doc-form')).data;
  const [classes, courses, sched, token] = await Promise.all([
    api<Opt[]>(c, '/classes'), api<Opt[]>(c, '/courses'),
    isAdmin(c.me) ? api<Opt[]>(c, '/staff', { query: { role: 'sap_lich' } }) : Promise.resolve({ data: [] as Opt[] }),
    hasStudent ? Promise.resolve(null) : api<{ token: string }>(c, '/students/operation-token', { method: 'POST', body: {} }),
  ]);
  const feeRows: { date: string; amount: number }[] = draft?.values.fee_dates
    ? (draft.values.fee_dates as string[]).map((d, i) => ({ date: d, amount: Number((draft.values.fee_amounts as any[])[i] ?? 0) })).filter((r) => r.date || r.amount) : (base.fee_schedule ?? []);
  const feeChoice = String(draft?.values.fee_installments ?? (feeRows.length ? 'existing' : '0'));

  const thc = (await api<any>(c, '/theory/config')).data?.config, TWD = ['', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ nhật'];
  const thLabel = (k: 'online' | 'offline') => (k === 'online' ? 'Học online' : 'Học trực tiếp') + (thc?.[k] ? ` (${TWD[thc[k].weekday]} ${thc[k].start})` : '');
  const bopt = (await api<any>(c, '/branches/options')).data ?? { branches: [], current: 0, multi: false };
  const curBranch = Number(draft?.values.chi_nhanh ?? base.chi_nhanh ?? 0) || bopt.current;
  const branchSelect = (bopt.branches as any[]).length ? `<div class="dtlx-qldt-field"><label for="dtlx-hv-branch">Chi nhánh</label><select id="dtlx-hv-branch" name="chi_nhanh">${(bopt.branches as any[]).map((b) => `<option value="${b.id}"${b.id === curBranch ? ' selected' : ''}>${esc(b.name)}</option>`).join('')}${base.chi_nhanh && !(bopt.branches as any[]).some((b) => b.id === base.chi_nhanh) ? `<option value="${base.chi_nhanh}" selected>(chi nhánh hiện tại — ngoài phạm vi của bạn)</option>` : ''}</select></div>` : '';
  const f = (label: string, input: string) => `<div class="dtlx-qldt-field"><label>${label}</label>${input}</div>`;
  const hangOptions = LICENSES;
  const courseList = (Array.isArray(courses.data) ? courses.data : []).filter((k) => k.licenseClass && k.status === 'publish');
  const curLicense = String(m('hang_dang_ky')), curCourse = Number(m('course_id')) || 0;
  let selId = 0; const seen: string[] = [];
  const licenseOptions = courseList.map((k) => {
    seen.push(k.licenseClass!);
    const price = Number(k.salePrice) || Number(k.price) || 0;
    const isSel = !selId && (curCourse ? curCourse === k.id : curLicense === k.licenseClass);
    if (isSel) selId = k.id;
    return `<option value="${esc(k.licenseClass)}" data-course-id="${k.id}" data-hoc-phi="${esc(price)}"${isSel ? ' selected' : ''}>${esc(`${k.title} (${k.licenseClass})`)}</option>`;
  }).join('') + (curLicense && !seen.includes(curLicense) ? `<option selected value="${esc(curLicense)}">${esc(curLicense)} (đang lưu trong hồ sơ)</option>` : '');
  const classOptions = `<option value="">— Chưa xếp lớp —</option>` + (Array.isArray(classes.data) ? classes.data : []).map((k) => `<option value="${k.id}" ${sel(Number(m('lop_id')) || 0, k.id)}>${esc(k.name)}</option>`).join('');
  const statusSelect = `<div class="dtlx-qldt-field-row">\n<div class="dtlx-qldt-field">\n<label>Trạng thái</label>\n<select name="trang_thai">\n${STUDENT_STATUS.map((tt) => `<option value="${esc(tt)}" ${sel(m('trang_thai') || 'Mới tiếp nhận', tt)}>${esc(tt)}</option>`).join('\n')}\n</select>\n<p class="description">Có thể chuyển thẳng sang Đang học (cần số điện thoại, hạng, lớp và tick Hồ sơ đã đủ).</p>\n</div>\n<div class="dtlx-qldt-field">\n<label>Hồ sơ</label>\n<input type="hidden" name="ho_so_du_f" value="1"><label class="dtlx-qldt-doc-check flex items-center gap-[8px] [margin:0_0_4px] font-semibold [white-space:normal] [.dtlx-qldt-student-form_&]:[white-space:normal] [.dtlx-qldt-staff-form_&]:[white-space:normal] [padding:4px_0] [font-size:13px] font-medium gap-[9px]"><input type="checkbox" name="ho_so_du" value="1"${m('ho_so_du') === '1' || m('ho_so_du') === 1 ? ' checked' : ''}> Hồ sơ đã đủ</label>\n<p class="description">Tick để xác nhận đã nhận đủ giấy tờ. Chi tiết giấy tờ điền sau, không bắt buộc.</p>\n</div>\n</div>`;
  const hangSelect = (cur: string) => '<option value="">— Chưa có —</option>' + hangOptions.map((h) => `<option${sel(cur, h)}>${esc(h)}</option>`).join('');
  const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
  const isNew = !hasStudent;
  const don = m('don_ngay') || (isNew ? today : ''), tuoc = m('tuoc_gplx') || (isNew ? 'khong' : '');

  let h = layoutStart(c, 'hoc-vien', 'Học viên') + flashHtml;
  h += `<div class="dtlx-qldt-student-form">
<form method="post" enctype="multipart/form-data" class="dtlx-qldt-form">
${csrf(c)}${token ? `<input type="hidden" name="operation_token" value="${esc(token.data.token)}">` : ''}
<input type="hidden" name="revision" value="${esc(revision)}">
<div class="dtlx-qldt-card">
<h2>${action === 'them' ? 'Thêm học viên' : 'Sửa thông tin học viên'} — Thông tin chính</h2>
<p class="description">Điền thông tin chính ở đây; các mục ít dùng nằm trong phần thu gọn bên dưới (bấm để mở, không mất trường nào). Khi biểu mẫu báo lỗi, các trường đã nhập được giữ lại; file và mật khẩu cần chọn lại.</p>
${branchSelect}
<div class="dtlx-qldt-field-row">
${f('Họ tên *', `<input type="text" name="ho_ten" value="${esc(draft?.values.ho_ten ?? base.ho_ten ?? '')}" required>`)}
${f('Số điện thoại', `<input name="sdt" id="dtlx-hv-sdt" inputmode="tel" value="${esc(m('sdt'))}">`)}
${f('Học lý thuyết (chờ duyệt thứ Hai)', `<select name="ly_thuyet_mode">${[['', '— Chưa chọn —'], ['offline', thLabel('offline')], ['online', thLabel('online')]].map(([v, l]) => `<option value="${v}"${String(m('ly_thuyet_mode') || '') === v ? ' selected' : ''}>${l}</option>`).join('')}</select><small>Chỉ hạng B trở lên. Lưu hồ sơ chỉ ghi nhận lựa chọn; mỗi thứ Hai duyệt ở mục "Duyệt lịch lý thuyết" thì mới xếp 6 buổi. Học viên đã được xếp lịch mà đổi hình thức thì xếp lại ngay.</small>`)}
${f('Kênh nhận thông báo', `<select name="kenh_nhan_tin">${[['auto', 'Tự động (app nếu đã cài, không thì Zalo)'], ['zalo', 'Luôn báo qua Zalo'], ['app', 'Chỉ báo qua app']].map(([v, l]) => `<option value="${v}"${(m('kenh_nhan_tin') || 'auto') === v ? ' selected' : ''}>${l}</option>`).join('')}</select><small>Học viên không dùng app sẽ nằm trong mục "Báo khách qua Zalo" để người sắp lịch báo tay.</small>`)}
</div>
<div class="dtlx-qldt-field-row">
${f('Ngày sinh', `<input type="date" name="ngay_sinh" value="${esc(m('ngay_sinh'))}">`)}
${f('Số CCCD', `<input name="cccd" maxlength="12" inputmode="numeric" value="${esc(m('cccd'))}">`)}
</div>
${f('Địa chỉ', `<input name="dia_chi" value="${esc(m('dia_chi'))}">`)}
<div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>Hạng đăng ký học</label><select id="dtlx-qldt-hang-dang-ky" name="hang_dang_ky"><option value="">— Chọn hạng —</option>${licenseOptions}</select><input type="hidden" name="course_id" id="dtlx-hv-course-id" value="${selId}"></div><div class="dtlx-qldt-field"><label>Lớp học</label><select name="lop_id">${classOptions}</select></div></div>
${statusSelect}
${isAdmin(c.me) ? `<div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>Người phụ trách lịch học (Sắp lịch)</label><select name="nguoi_phu_trach"><option value="0">— Chưa gán —</option>\n${(Array.isArray(sched.data) ? sched.data : []).map((s) => `<option value="${s.id}" ${sel(Number(m('nguoi_phu_trach')) || 0, s.id)}>${esc(s.fullName)}</option>`).join('\n')}\n</select></div></div>` : ''}
<details class="!mt-[10px] [margin:18px_0] [padding:0_16px] [border:1px_solid_#dfe5ef] [border-radius:10px] [background:#fafbfe] [&_>_summary]:cursor-pointer [&_>_summary]:[padding:14px_0] [&_>_summary]:font-bold [&_>_summary]:[color:#0d2b6b] [&[open]]:pb-[16px] [&_h3]:[margin:18px_0_8px] [&_h3]:[color:#0d2b6b] [&_h3]:[font-size:15px] [.dtlx-qldt-card&]:[padding-top:0] [.dtlx-qldt-card&]:[padding-bottom:0] [.dtlx-qldt-card&[open]]:pb-[20px] [.dtlx-qldt-card&_>_summary]:[padding:18px_0] [.dtlx-qldt-staff-form_>_form_>_&]:[grid-column:1_/_-1] [.dtlx-qldt-staff-form_>_form_>_&]:[margin:0]"><summary>Thông tin định danh bổ sung (giới tính, ngày/nơi cấp CCCD…)</summary>
<div class="dtlx-qldt-field-row">
${f('Giới tính', `<select name="gioi_tinh"><option value="">— Chọn —</option>${['Nam', 'Nữ', 'Khác'].map((g) => `<option ${sel(m('gioi_tinh'), g)}>${g}</option>`).join('')}</select>`)}
${f('Ngày cấp CCCD', `<input type="date" name="cccd_ngay_cap" value="${esc(m('cccd_ngay_cap'))}">`)}
</div>
${f('Nơi cấp CCCD', `<input name="cccd_noi_cap" list="dtlx-noi-cap" value="${esc(m('cccd_noi_cap'))}"><datalist id="dtlx-noi-cap"><option value="Cục Cảnh sát quản lý hành chính về trật tự xã hội"><option value="Bộ Công an"></datalist>`)}
<div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>Quốc tịch</label><select name="quoc_tich"><option value="">Việt Nam</option><option value="Nước ngoài"${sel(m('quoc_tich'), 'Nước ngoài')}>Người nước ngoài</option></select></div><div class="dtlx-qldt-field" data-dtlx-foreign="1"><label>Số hộ chiếu</label><input name="ho_chieu_so" value="${esc(m('ho_chieu_so'))}"></div></div>
<div class="dtlx-qldt-field-row" data-dtlx-foreign="1"><div class="dtlx-qldt-field"><label>Loại giấy tờ cư trú</label><input name="cu_tru_loai" value="${esc(m('cu_tru_loai'))}" placeholder="Thẻ tạm trú / thẻ thường trú"></div><div class="dtlx-qldt-field"><label>Số giấy tờ cư trú</label><input name="cu_tru_so" value="${esc(m('cu_tru_so'))}"></div></div>
</details>
</div>
<div class="dtlx-qldt-card"><h2>Học phí và khoản phí khác</h2>
<div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>Tổng học phí (VNĐ)</label><input type="number" step="1" id="dtlx-qldt-hocphi-tong" name="hocphi_tong" value="${esc(m('hocphi_tong') || 0)}"><p class="description">Tự điền theo hạng đã chọn, có thể sửa.</p></div>${hasStudent ? `
<div class="dtlx-qldt-field">
<label>Đã đóng (VNĐ)</label>
<input type="text" readonly disabled value="${esc(numberFormat(paid))}">
<p class="description">Tính tự động từ tổng các phiếu thu đã lập ở mục Học phí, không sửa tay ở đây được. Vào <a href="${esc(url('hoc-phi'))}">Học phí / Công nợ</a> để lập phiếu thu mới.</p>
</div>` : ''}</div>
<div class="dtlx-qldt-card"><h2>Lịch đóng học phí</h2>
<p class="description">Đóng trước chính là số đã đóng: khi tạo hồ sơ mới có Đóng trước và ngày đóng trước không ở tương lai, hệ thống tự lập phiếu thu. Phần còn lại chia đều theo số đợt (đợt cuối nhận phần dư). Ngày hạn của các đợt sau đóng trước có thể để trống ("Chưa định ngày"). Tổng các đợt phải bằng tổng học phí.</p>
<div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label for="dtlx-fee-deposit">Đóng trước (VNĐ)</label><input type="number" min="0" step="1" id="dtlx-fee-deposit" name="fee_deposit" value="${esc(m('fee_deposit'))}" placeholder="Để trống nếu không đóng trước"></div><div class="dtlx-qldt-field"><label for="dtlx-fee-deposit-date">Ngày đóng trước</label><input type="date" id="dtlx-fee-deposit-date" name="fee_deposit_date" value="${esc(m('fee_deposit_date') || today)}"></div>${isNew ? `<div class="dtlx-qldt-field"><label for="dtlx-fee-deposit-method">Hình thức thu</label><select id="dtlx-fee-deposit-method" name="fee_deposit_method">${['Tiền mặt', 'Chuyển khoản', 'Thẻ/POS'].map((x) => `<option${sel(String(m('fee_deposit_method') || 'Tiền mặt'), x)}>${x}</option>`).join('')}</select></div>` : ''}</div>
<div class="dtlx-qldt-field"><label for="dtlx-fee-count">Số đợt đóng (chia phần còn lại sau khi đóng trước)</label><select id="dtlx-fee-count" name="fee_installments">
${feeRows.length ? `<option value="existing" ${sel(feeChoice, 'existing')}>Lịch đã lưu — có thể chỉnh sửa (${feeRows.length} đợt)</option>` : ''}
<option value="0" ${sel(feeChoice, '0')}>Không chia đợt (đóng đủ một lần, hoặc chưa lập lịch)</option>
${Array.from({ length: 100 }, (_, i) => `<option value="${i + 1}" ${sel(feeChoice, String(i + 1))}>${i + 1} đợt</option>`).join('\n')}
</select></div>
<div id="dtlx-fee-schedule">${feeRows.map((fee, i) => `<div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>Hạn đóng đợt ${i + 1} (có thể bỏ trống)</label><input type="date" name="fee_dates[]" value="${esc(fee.date)}"></div><div class="dtlx-qldt-field"><label>Số tiền đợt (VNĐ)</label><input type="number" min="1" step="1" name="fee_amounts[]" value="${esc(fee.amount)}" required></div></div>`).join('')}</div>
<p id="dtlx-fee-summary" class="description" aria-live="polite"></p>
<p id="dtlx-fee-explain" class="description" aria-live="polite"></p>
<noscript>Chức năng tự chia đợt cần JavaScript trên trình duyệt. Lịch đã lưu vẫn được giữ nguyên.</noscript>
</div>
<script>${FEE_SCRIPT}</script>
${extraFeesForm(m('extra_fees') || [])}
</div>
${formDocuments(c, docForm.rows, m, draft?.values.docs ?? null)}
<div class="dtlx-qldt-card"><h2>Nguồn và ghi chú</h2>
<div class="dtlx-qldt-field"><label>Nguồn tuyển sinh</label><input name="source" value="${esc(m('source'))}"></div>
<div class="dtlx-qldt-field"><label>Ghi chú</label><textarea name="ghi_chu" rows="3" maxlength="5000">${esc(m('ghi_chu'))}</textarea></div>
</div>
<details class="dtlx-qldt-card [margin:18px_0] [padding:0_16px] [border:1px_solid_#dfe5ef] [border-radius:10px] [background:#fafbfe] [&_>_summary]:cursor-pointer [&_>_summary]:[padding:14px_0] [&_>_summary]:font-bold [&_>_summary]:[color:#0d2b6b] [&[open]]:pb-[16px] [&_h3]:[margin:18px_0_8px] [&_h3]:[color:#0d2b6b] [&_h3]:[font-size:15px] [.dtlx-qldt-card&]:[padding-top:0] [.dtlx-qldt-card&]:[padding-bottom:0] [.dtlx-qldt-card&[open]]:pb-[20px] [.dtlx-qldt-card&_>_summary]:[padding:18px_0] [.dtlx-qldt-staff-form_>_form_>_&]:[grid-column:1_/_-1] [.dtlx-qldt-staff-form_>_form_>_&]:[margin:0]" id="dtlx-more-rare"${draft?.values.username ? ' open' : ''}>
<summary>Thông tin bổ sung (ít dùng): mã hồ sơ, email, liên hệ khẩn cấp, pháp lý, GPLX, giấy khám sức khỏe, tài khoản đăng nhập</summary>
<div class="dtlx-qldt-field-row">
<div class="dtlx-qldt-field"><label>Mã hồ sơ</label><input name="ma_ho_so" value="${esc(m('ma_ho_so'))}" placeholder="Tự sinh nếu để trống"></div>
<div class="dtlx-qldt-field"><label>Thư điện tử</label><input type="email" name="email" value="${esc(m('email'))}"></div>
</div>
<div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>Người liên hệ khẩn cấp</label><input name="emergency_name" value="${esc(m('emergency_name'))}"></div><div class="dtlx-qldt-field"><label>Điện thoại khẩn cấp</label><input name="emergency_phone" value="${esc(m('emergency_phone'))}"></div></div>

<div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>Ngày nộp đơn đề nghị học</label><input type="date" name="don_ngay" value="${esc(don)}"></div><div class="dtlx-qldt-field"><label>Từng bị tước quyền sử dụng GPLX</label><select name="tuoc_gplx">${[['', '— Chưa khai —'], ['khong', 'Không'], ['co', 'Có']].map(([v, t]) => `<option value="${v}"${sel(tuoc, v)}>${t}</option>`).join('')}</select></div></div>
<div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>Ngày chụp ảnh 3×4 (nếu biết)</label><input type="date" name="anh_ngay_chup" value="${esc(m('anh_ngay_chup'))}"></div><div class="dtlx-qldt-field"><label>Ngày ký bản khai thời gian lái xe an toàn</label><input type="date" name="ban_khai_ngay" value="${esc(m('ban_khai_ngay'))}"></div></div>
<div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>Số xác nhận hoàn thành khóa / chứng chỉ</label><input name="xn_hoan_thanh_so" value="${esc(m('xn_hoan_thanh_so'))}"></div><div class="dtlx-qldt-field"><label>Ngày cấp xác nhận</label><input type="date" name="xn_hoan_thanh_ngay" value="${esc(m('xn_hoan_thanh_ngay'))}"></div></div>
<div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>Số GPLX đã cấp</label><input name="gplx_so" value="${esc(m('gplx_so'))}"></div><div class="dtlx-qldt-field"><label>Ngày cấp GPLX</label><input type="date" name="gplx_ngay_cap" value="${esc(m('gplx_ngay_cap'))}"></div></div>
<div class="dtlx-qldt-card" data-dtlx-hang="C,D1,D2,D,BE,C1E,CE,D1E,D2E,DE"${m('gplx_cu_hang') !== '' ? ' data-dtlx-keep="1"' : ''}><h2>GPLX đang có (nâng hạng)</h2>
<input type="hidden" name="gplx_cu_truc_tiep_f" value="1"><label class="dtlx-qldt-doc-check flex items-center gap-[8px] [margin:0_0_4px] font-semibold [white-space:normal] [.dtlx-qldt-student-form_&]:[white-space:normal] [.dtlx-qldt-staff-form_&]:[white-space:normal] [padding:4px_0] [font-size:13px] font-medium gap-[9px]"><input type="checkbox" name="gplx_cu_truc_tiep" value="1"${String(m('gplx_cu_truc_tiep')) === '1' ? ' checked="checked"' : ''}> Đã nhận bản giấy GPLX trực tiếp, không nhập vào máy</label>
<p class="description">Tick khi đã nhận và đối chiếu bản giấy: hệ thống không bắt nhập hạng, số, ngày cấp, nơi cấp GPLX đang có. Nếu nhập thì cứ nhập để hệ thống kiểm tra thời gian lái xe an toàn.</p>
<div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>Hạng GPLX đang có</label><select name="gplx_cu_hang">${hangSelect(String(m('gplx_cu_hang')))}</select></div><div class="dtlx-qldt-field"><label>Số GPLX</label><input name="gplx_cu_so" value="${esc(m('gplx_cu_so'))}"></div></div>
<div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>Ngày cấp</label><input type="date" name="gplx_cu_ngay_cap" value="${esc(m('gplx_cu_ngay_cap'))}"></div><div class="dtlx-qldt-field"><label>Nơi cấp</label><input name="gplx_cu_noi_cap" value="${esc(m('gplx_cu_noi_cap'))}"></div></div>
<div class="dtlx-qldt-field"><label>Số năm lái xe an toàn (theo bản khai)</label><input name="nam_lai_xe_an_toan" inputmode="decimal" value="${esc(m('nam_lai_xe_an_toan'))}" placeholder="VD: 3"></div></div>
<div class="dtlx-qldt-card"><h2>Giấy khám sức khỏe</h2><p class="description">Bắt buộc khi dự sát hạch (không bắt buộc lúc nhận hồ sơ học). Hạn tự điền 12 tháng từ ngày cấp, có thể sửa.</p>
<div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>Số giấy</label><input name="gks_so" value="${esc(m('gks_so'))}"></div><div class="dtlx-qldt-field"><label>Cơ sở y tế cấp</label><input name="gks_co_so" value="${esc(m('gks_co_so'))}"></div></div>
<div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>Ngày cấp</label><input type="date" id="dtlx-gks-cap" name="gks_ngay_cap" value="${esc(m('gks_ngay_cap'))}"></div><div class="dtlx-qldt-field"><label>Hạn sử dụng</label><input type="date" id="dtlx-gks-han" name="gks_han" value="${esc(m('gks_han'))}"></div></div>
${formGksk(c, docForm.gksk, draft?.values.docs ?? null)}
</div>
<div class="dtlx-qldt-card"><h2>Tài khoản đăng nhập học viên</h2><p class="description">Không bắt buộc. Tài khoản chỉ được tạo khi nhập tên đăng nhập hoặc bấm “Tạo mật khẩu” (tự điền tên đăng nhập theo số điện thoại). Có tên đăng nhập mà bỏ trống mật khẩu thì hệ thống tự sinh mật khẩu 8 ký tự và chỉ hiện một lần sau khi lưu.</p>
<div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>Tên đăng nhập</label><input name="username" id="dtlx-hv-username" autocomplete="off" value="${esc(m('username'))}" placeholder="VD: số điện thoại"></div><div class="dtlx-qldt-field"><label>Mật khẩu ${hasStudent ? '(để trống nếu giữ nguyên)' : '(tối thiểu 6 ký tự; để trống = tự sinh)'}</label><div class="flex gap-[8px] items-center [&_input]:[flex:1_1_auto] [&_input]:[min-width:0] [&_.dtlx-qldt-btn]:[flex:0_0_auto] [&_.dtlx-qldt-btn]:whitespace-nowrap"><input type="password" name="password" id="dtlx-hv-password" minlength="6" autocomplete="new-password"><button type="button" class="dtlx-qldt-btn dtlx-qldt-btn-sm inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:6px_12px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:34px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]" id="dtlx-hv-genpass">Tạo mật khẩu</button></div></div></div>
</div>
</details>
<div class="dtlx-qldt-card">
<div class="dtlx-qldt-field"><label>Ghi chú thay đổi (không bắt buộc)</label><textarea name="change_reason" rows="2">${esc(draft?.values.change_reason ?? '')}</textarea><p class="description">Có thể bỏ trống. Hệ thống vẫn lưu người đổi và thời điểm vào lịch sử hồ sơ.</p></div>
<div class="dtlx-qldt-form-actions">
<button type="submit" class="dtlx-qldt-btn dtlx-qldt-btn-primary inline-flex cursor-pointer items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#0d2b6b] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#0d2b6b] text-[#fff] [min-height:42px] ![font-family:inherit] [line-height:20px] [vertical-align:middle] hover:border-[#1a43a0] hover:bg-[#1a43a0] active:border-[#091f4d] active:bg-[#091f4d] focus-visible:border-[#1a43a0] focus-visible:[border-radius:4px] focus-visible:bg-[#1a43a0] focus-visible:[outline-color:#1269e8] disabled:cursor-not-allowed disabled:border-[#cbd5e1] disabled:bg-[#f1f5f9] disabled:text-[#526077]">Lưu</button>
<a href="${esc(url('hoc-vien'))}" class="dtlx-qldt-btn inline-flex items-center font-semibold justify-center whitespace-normal [border-width:1px] [border-style:solid] border-[#94a3b8] [border-radius:7px] [padding:10px_16px] [gap:6px] bg-[#fff] text-[#1e293b] [min-height:42px] [text-align:center] [letter-spacing:normal] [line-height:20px] [text-transform:none] [vertical-align:middle] hover:border-[#0d2b6b] hover:bg-[#eaf0ff] hover:text-[#0d2b6b] active:border-[#0d2b6b] active:bg-[#d6e2ff] active:text-[#0d2b6b] focus-visible:border-[#0d2b6b] focus-visible:[border-radius:4px] focus-visible:bg-[#eaf0ff] focus-visible:text-[#0d2b6b] focus-visible:[outline-color:#1269e8] aria-disabled:cursor-not-allowed aria-disabled:border-[#cbd5e1] aria-disabled:bg-[#f1f5f9] aria-disabled:text-[#526077]">Huỷ</a>
</div>
</div>
</form>
</div>
<script>(function(){var form=document.querySelector('.dtlx-qldt-student-form form');if(!form)return;function open(el){var d=el.closest('details');while(d){d.open=true;d=d.parentElement&&d.parentElement.closest('details');}}
form.addEventListener('invalid',function(e){open(e.target);},true);
if(form.querySelector('[data-dtlx-open-rare]'))document.getElementById('dtlx-more-rare').open=true;})();</script>
<script>${SYNC_SCRIPT}</script>
<script>${PRICE_SCRIPT}</script>
`;
  return h;
}

/* Ba đoạn JS nội tuyến: chép nguyên văn từ views/hoc-vien.php gốc. */
const FEE_SCRIPT = String.raw`
(function(){
var count=document.getElementById('dtlx-fee-count'),total=document.getElementById('dtlx-qldt-hocphi-tong'),box=document.getElementById('dtlx-fee-schedule'),summary=document.getElementById('dtlx-fee-summary'),explain=document.getElementById('dtlx-fee-explain');
var deposit=document.getElementById('dtlx-fee-deposit'),depositDate=document.getElementById('dtlx-fee-deposit-date');
function vnd(n){return Number(n).toLocaleString('vi-VN');}
function say(el,text,bad){el.textContent=text;el.style.color=bad?'#b32d2e':'';}
function explainSchedule(){
var rows=Array.from(box.querySelectorAll('.dtlx-qldt-field-row')),money=Number(total.value);
if(!rows.length){say(explain,'',false);return;}
var amounts=rows.map(function(r){return Number(r.querySelector('[name="fee_amounts[]"]').value)||0;});
var sum=amounts.reduce(function(a,b){return a+b;},0),hasDeposit=!!box.querySelector('[data-deposit]'),diff=money-sum;
if(diff!==0){say(explain,'Tổng các đợt '+vnd(sum)+' đ '+(diff>0?'còn thiếu ':'vượt ')+vnd(Math.abs(diff))+' đ so với tổng học phí '+vnd(money)+' đ.',true);return;}
if(hasDeposit&&rows.length===1){say(explain,'Đóng đủ một lần: '+vnd(amounts[0])+' đ = tổng học phí. Không còn đợt nào phải đóng sau đó.',false);return;}
var parts=[],k=hasDeposit?1:0;
if(hasDeposit)parts.push('đóng trước '+vnd(amounts[0]));
for(var i=k;i<amounts.length;i++)parts.push('đợt '+(i-k+1)+' '+vnd(amounts[i]));
var t='Khớp: tổng học phí '+vnd(money)+' đ = '+parts.join(' + ')+'.';
var n=amounts.length-k;
if(n>0){var rest=money-(hasDeposit?amounts[0]:0),base=Math.floor(rest/n);t+=' Còn lại '+vnd(rest)+' đ chia '+n+' đợt = '+vnd(base)+' đ/đợt'+(rest%n?' (đợt cuối '+vnd(amounts[amounts.length-1])+' đ gồm phần dư '+vnd(rest%n)+' đ)':'')+'.';}
say(explain,t,false);
}
function checkSum(){
count.setCustomValidity('');
var amounts=Array.from(box.querySelectorAll('[name="fee_amounts[]"]'));
if(!amounts.length){say(summary,'Chưa lập lịch đóng học phí.',false);say(explain,'',false);return;}
var sum=amounts.reduce(function(value,el){return value+Number(el.value);},0),money=Number(total.value);
var valid=amounts.every(function(el){return el.value!==''&&Number.isSafeInteger(Number(el.value))&&Number(el.value)>0;});
var difference=money-sum;
summary.textContent='Tổng '+amounts.length+' dòng: '+vnd(sum)+' VNĐ'+(valid&&difference===0?' — khớp tổng học phí.':(valid?' — '+(difference>0?'còn thiếu ':'vượt ')+vnd(Math.abs(difference))+' VNĐ.':' — cần nhập số tiền nguyên dương cho từng đợt.'));
if(!valid||difference!==0)count.setCustomValidity('Số tiền từng đợt phải là số nguyên dương và tổng các đợt phải bằng tổng học phí.');
explainSchedule();
}
function addRow(labelText,dateValue,amountValue,isDeposit){
var row=document.createElement('div');row.className='dtlx-qldt-field-row';if(isDeposit)row.setAttribute('data-deposit','1');
var dateField=document.createElement('div');dateField.className='dtlx-qldt-field';var dateLabel=document.createElement('label');dateLabel.textContent=labelText;var date=document.createElement('input');date.type='date';date.name='fee_dates[]';date.value=dateValue||'';date.required=isDeposit;dateField.append(dateLabel,date);
var amountField=document.createElement('div');amountField.className='dtlx-qldt-field';var amountLabel=document.createElement('label');amountLabel.textContent=isDeposit?'Số tiền đóng trước (VNĐ) — khóa theo ô Đóng trước':'Số tiền đợt (VNĐ)';var amount=document.createElement('input');amount.type='number';amount.name='fee_amounts[]';amount.min='1';amount.step='1';amount.required=true;amount.value=String(amountValue);if(isDeposit)amount.readOnly=true;amountField.append(amountLabel,amount);row.append(dateField,amountField);box.appendChild(row);
}
function bad(el,msg){el.setCustomValidity(msg);box.replaceChildren();say(summary,msg,true);say(explain,'',false);}
function update(){
count.setCustomValidity('');deposit.setCustomValidity('');
var pre=deposit.value===''?0:Number(deposit.value),money=Number(total.value);
if(count.value==='existing'){checkSum();if(pre>0)say(summary,summary.textContent+' Chọn số đợt để chia lại lịch có khoản đóng trước.',false);return;}
var dates=Array.from(box.querySelectorAll('.dtlx-qldt-field-row:not([data-deposit]) input[type="date"]')).map(function(el){return el.value;});
var n=Number(count.value);
if(!Number.isSafeInteger(pre)||pre<0){bad(deposit,'Số tiền đóng trước phải là số nguyên VNĐ không âm.');return;}
if(pre>money){bad(deposit,'Số tiền đóng trước không được lớn hơn tổng học phí.');return;}
if(pre>0&&pre===money&&n!==0){bad(count,'Đóng trước bằng tổng học phí là đóng đủ một lần: hãy chọn "Không chia đợt".');return;}
if(pre>0&&pre<money&&n===0){bad(count,'Đóng trước nhỏ hơn tổng học phí: hãy chọn số đợt để chia phần còn lại, hoặc nhập đóng trước bằng tổng học phí.');return;}
box.replaceChildren();
if(pre>0&&pre===money&&n===0){addRow('Đóng trước — hạn đóng',depositDate.value,pre,true);checkSum();return;}
if(n===0){say(summary,'Chưa lập lịch đóng học phí.',false);say(explain,'',false);return;}
var rest=money-pre;
if(!Number.isSafeInteger(money)||rest<n||money>9000000000000){bad(count,'Phần học phí còn lại phải là số nguyên VNĐ dương và không nhỏ hơn số đợt đã chọn.');return;}
if(pre>0)addRow('Đóng trước — hạn đóng',depositDate.value,pre,true);
var base=Math.floor(rest/n);
for(var i=0;i<n;i++)addRow('Hạn đóng đợt '+(i+1)+' (có thể bỏ trống)',dates[i],base+(i===n-1?rest%n:0),false);
checkSum();
}
count.addEventListener('change',update);total.addEventListener('input',function(){if(count.value==='existing')checkSum();else update();});box.addEventListener('input',checkSum);
deposit.addEventListener('input',update);
depositDate.addEventListener('change',function(){var first=box.querySelector('[data-deposit] input[type="date"]');if(first)first.value=depositDate.value;});
checkSum();
})();
`;
const SYNC_SCRIPT = String.raw`
(function () {
var form = document.querySelector('.dtlx-qldt-student-form');
var hang = document.getElementById('dtlx-qldt-hang-dang-ky'), nation = form.querySelector('select[name="quoc_tich"]');
function sync() {
var code = hang ? hang.value : '', foreign = nation && nation.value === 'Nước ngoài';
form.querySelectorAll('[data-dtlx-hang],[data-dtlx-foreign]').forEach(function (el) {
var list = el.getAttribute('data-dtlx-hang'), f = el.getAttribute('data-dtlx-foreign');
el.hidden = !((!list || list === '*' || list.split(',').indexOf(code) >= 0 || el.getAttribute('data-dtlx-keep') === '1') && (f === null || (f === '1') === foreign));
});
form.querySelectorAll('[data-dtlx-req]').forEach(function (el) { el.hidden = !code || el.getAttribute('data-dtlx-req').split(',').indexOf(code) < 0; });
}
if (hang) hang.addEventListener('change', sync);
if (nation) nation.addEventListener('change', sync);
sync();
var cap = document.getElementById('dtlx-gks-cap'), han = document.getElementById('dtlx-gks-han');
if (cap && han) cap.addEventListener('change', function () {
if (!cap.value || (han.value && han.dataset.auto !== '1')) return;
var parts = cap.value.split('-');
han.value = (Number(parts[0]) + 1) + '-' + parts[1] + '-' + (parts[1] === '02' && parts[2] === '29' ? '28' : parts[2]); han.dataset.auto = '1';
});
var phone = document.getElementById('dtlx-hv-sdt'), user = document.getElementById('dtlx-hv-username');
var gen = document.getElementById('dtlx-hv-genpass'), pass = document.getElementById('dtlx-hv-password');
if (gen && pass) gen.addEventListener('click', function () {
var chars = 'abcdefghjkmnpqrstuvwxyz23456789', out = '', rnd = new Uint32Array(8); crypto.getRandomValues(rnd);
for (var i = 0; i < 8; i++) out += chars[rnd[i] % chars.length];
pass.type = 'text'; pass.value = out;
if (user && !user.value && phone) user.value = phone.value.replace(/\D+/g, '');
});
})();
`;
const PRICE_SCRIPT = String.raw`
(function () {
var selHang = document.getElementById( 'dtlx-qldt-hang-dang-ky' );
var inpHocPhi = document.getElementById( 'dtlx-qldt-hocphi-tong' );
if ( selHang && inpHocPhi ) {
selHang.addEventListener( 'change', function () {
var opt = selHang.options[ selHang.selectedIndex ];
var gia = opt ? Number( opt.dataset.hocPhi || 0 ) : 0;
var courseInput = document.getElementById( 'dtlx-hv-course-id' );
if ( courseInput ) courseInput.value = opt && opt.dataset.courseId ? opt.dataset.courseId : '';
if ( gia > 0 ) { inpHocPhi.value = gia; inpHocPhi.dispatchEvent(new Event('input',{bubbles:true})); }
} );
}
})();
`;
