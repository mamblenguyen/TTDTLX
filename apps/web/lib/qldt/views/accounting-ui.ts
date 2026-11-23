/** Tài sản / công nợ, Báo cáo quản trị, Đơn thuê xe, Dịch vụ thuê xe – port của business-screen.php (các mục tương ứng) và views/thue-xe.php. */
import { esc, numberFormat, url } from '../html';
import { Ctx, api, apiForm } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import { bizForm, bizTable, Options } from './biz';
import type { View } from '../router';

const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store' } });
const METHODS: Options = [['Tiền mặt', 'Tiền mặt'], ['Chuyển khoản', 'Chuyển khoản'], ['Thẻ/POS', 'Thẻ/POS']];
const sel = (rows: { id: number; name: string }[], ph = '— Chọn —'): Options => [['', ph], ...rows.map((r): [string, string] => [String(r.id), r.name])];
const form2body = (form: FormData, skip: string[] = ['dtlx_qldt_csrf', 'business_action']) => { const b: Record<string, string> = {}; for (const [k, v] of form.entries()) if (typeof v === 'string' && !skip.includes(k)) b[k] = v; return b; };

/** Chuyển biểu mẫu nghiệp vụ → API JSON và quay lại trang. */
async function simplePost(c: Ctx, form: FormData, slug: string, map: Record<string, string>, ok = 'Đã lưu nghiệp vụ.'): Promise<Response> {
  const act = String(form.get('business_action') ?? ''), path = map[act];
  if (!path) return redirect(url(slug, { msg: 'Thao tác không thuộc màn hình này.', type: 'error' }));
  const r = await api<any>(c, '/accounting/' + path, { body: form2body(form) });
  return redirect(url(slug, r.status < 400 ? { msg: ok, type: 'success' } : { msg: r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.', type: 'error' }));
}
async function filePost(c: Ctx, form: FormData, slug: string, path: string, okMsg = 'Đã lưu nghiệp vụ.'): Promise<Response> {
  const fd = new FormData(); for (const [k, v] of form.entries()) if (!['dtlx_qldt_csrf', 'business_action'].includes(k)) fd.append(k, v as any);
  const r = await apiForm<any>(c, '/accounting/' + path, fd);
  return redirect(url(slug, r.status < 400 ? { msg: okMsg, type: 'success' } : { msg: r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.', type: 'error' }));
}

/* ---------------- Tài sản / công nợ ---------------- */
export const taiSanCongNo: View = {
  async get(c) {
    const r = await api<any>(c, '/accounting/assets');
    if (r.status >= 400) return redirect(url('dashboard', { msg: r.data?.message || 'Bạn không có quyền.', type: 'error' }));
    const d = r.data, csrf = c.me!.csrf;
    let h = layoutStart(c, 'tai-san-cong-no', 'Tài sản / phải thu / phải trả') + flash(c);
    h += bizForm(csrf, d.token, 'Ghi nhận phải thu / phải trả ngoài học phí', 'obligation', { direction: { label: 'Loại', type: 'select', required: true, options: [['expense', 'Phải trả'], ['income', 'Phải thu']] }, counterparty: { label: 'Đối tác', type: 'text', required: true }, description: { label: 'Nội dung khoản phát sinh', type: 'textarea', required: true }, amount: { label: 'Số tiền', type: 'number', required: true }, incurred_date: { label: 'Ngày phát sinh', type: 'date', required: true, value: d.today }, due_date: { label: 'Hạn thanh toán', type: 'date', required: true, value: d.today }, class_id: { label: 'Phân bổ lớp', type: 'select', options: sel(d.classes) } }, 'Không nhập lại công nợ học phí tại đây. Thanh toán khoản này tự tạo chứng từ thu/chi, không ghi lần nữa ở sổ chung.');
    h += bizTable(['Mã', 'Loại', 'Đối tác', 'Nội dung', 'Hạn', 'Còn lại', 'Trạng thái'], d.obligations);
    h += bizForm(csrf, d.token, 'Thanh toán / thu công nợ', 'settle', { obligation_id: { label: 'Mã khoản công nợ', type: 'number', required: true }, amount: { label: 'Số thanh toán thực tế', type: 'number', required: true }, entry_date: { label: 'Ngày', type: 'date', required: true, value: d.today }, method: { label: 'Phương thức', type: 'select', required: true, options: METHODS }, voucher_no: { label: 'Số chứng từ / đối soát', type: 'text', required: true } }, 'Người có quyền tài chính xác nhận khoản đã thanh toán.');
    h += bizForm(csrf, d.token, 'Tài sản và khấu hao quản trị', 'asset', { vehicle_id: { label: 'Xe tập lái', type: 'select', required: true, options: sel(d.vehicles) }, cost: { label: 'Nguyên giá', type: 'number', required: true }, residual: { label: 'Giá trị còn lại dự kiến', type: 'number', required: true, value: '0' }, useful_months: { label: 'Số tháng sử dụng', type: 'number', required: true }, start_date: { label: 'Ngày bắt đầu khấu hao', type: 'date', required: true }, end_date: { label: 'Ngày ngừng khấu hao (nếu có)', type: 'date' }, class_id: { label: 'Lớp được phân bổ', type: 'select', options: sel(d.classes) }, note: { label: 'Căn cứ / ghi chú', type: 'textarea' } }, 'Đường thẳng theo kỳ tháng từ ngày bắt đầu, phân bổ theo số ngày thực tế. Bản đã ghi không đổi nguyên giá/thời gian hồi tố; chỉ chốt ngày ngừng một lần.');
    return h + bizTable(['Mã', 'Xe', 'Nguyên giá', 'Tháng', 'Bắt đầu', 'Ngừng'], d.assets) + layoutEnd();
  },
  post: (c, f) => simplePost(c, f, 'tai-san-cong-no', { obligation: 'obligation', settle: 'settle', asset: 'asset' }),
};

/* ---------------- Báo cáo quản trị ---------------- */
export const baoCaoQuanTri: View = {
  async get(c) {
    const r = await api<any>(c, '/accounting/report', { query: { from: c.q.get('from') ?? undefined, to: c.q.get('to') ?? undefined } });
    if (r.status >= 400) return redirect(url(r.data?.message === 'Khoảng ngày không hợp lệ.' ? 'bao-cao-quan-tri' : 'dashboard', { msg: r.data?.message || 'Bạn không có quyền.', type: 'error' }));
    const d = r.data, csrf = c.me!.csrf, t = d.totals, R = d.report;
    let h = layoutStart(c, 'bao-cao-quan-tri', 'Báo cáo quản trị') + flash(c);
    h += `<div class="dtlx-qldt-card"><h2>Thu chi từ ${esc(d.from)} đến ${esc(d.to)}</h2><form method="get" class="dtlx-qldt-form"><div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>Từ ngày</label><input type="date" name="from" required value="${esc(d.from)}"></div><div class="dtlx-qldt-field"><label>Đến ngày</label><input type="date" name="to" required value="${esc(d.to)}"></div></div><button class="dtlx-qldt-btn dtlx-qldt-btn-primary">Xem báo cáo</button></form><div class="dtlx-qldt-stats">${[['income', 'Tổng thu'], ['expense', 'Tổng chi'], ['net', 'Chênh lệch thu chi']].map(([k, l]) => `<div class="dtlx-qldt-stat-card"><div class="dtlx-qldt-stat-num">${esc(numberFormat(t[k]))}</div><div class="dtlx-qldt-stat-label">${l} (VNĐ)</div></div>`).join('')}</div><p>Thu học phí: ${esc(numberFormat(t.tuition))}; thu khác: ${esc(numberFormat(t.other_income))}; chi xe: ${esc(numberFormat(t.vehicle))}; chi khác: ${esc(numberFormat(t.other_expense))} VNĐ.</p><p>Chênh lệch tính theo tiền thực thu và chi phí đã ghi nhận trong kỳ. Đây chưa phải lợi nhuận kế toán; chưa tính khấu hao, chi phí chưa nhập và các khoản phải thu/phải trả.</p></div>`;
    h += bizTable(['Chỉ tiêu', 'VNĐ'], [['Doanh thu dịch vụ đã ghi nhận', 'recognized'], ['Thu nhập khác đã ghi nhận', 'other_revenue'], ['Chi phí trực tiếp', 'direct_cost'], ['Chi phí phát sinh phải trả (không cộng trùng khi thanh toán)', 'accrued_cost'], ['Khấu hao quản trị', 'depreciation'], ['Kết quả quản trị theo các khoản đã ghi nhận', 'profit'], ['Phải thu ngoài học phí chưa thanh toán hiện tại', 'receivable'], ['Phải trả chưa thanh toán hiện tại', 'payable']].map(([l, k]) => [l, numberFormat(R[k] / 100)]));
    h += '<p>Doanh thu dịch vụ phải được ghi nhận theo phần đào tạo/thuê đã thực hiện. Dữ liệu chưa ghi nhận sẽ chưa có trong kết quả quản trị. Số công nợ là trạng thái hiện tại, không phải số dư phục dựng của một ngày quá khứ.</p>';
    for (const [source, title] of [['tuition', 'Học phí theo lần ghi danh'], ['rental', 'Đơn thuê đã trả xe']] as const) {
      const opts: Options = source === 'tuition' ? sel(d.students) : [['', '— Chọn đơn thuê —'], ...(d.orders as any[]).map((o): [string, string] => [String(o.id), o.label])];
      h += bizForm(csrf, d.token, 'Ghi nhận / giảm doanh thu: ' + title, 'revenue', { entity_id: { label: source === 'tuition' ? 'Học viên / lần ghi danh' : 'Đơn thuê', type: 'select', required: true, options: opts }, recognition_date: { label: 'Ngày ghi nhận', type: 'date', required: true, value: d.today }, amount: { label: 'Số tiền ghi nhận / giảm', type: 'number', required: true }, adjustment: { label: 'Thao tác', type: 'select', required: true, options: [['increase', 'Ghi nhận thêm'], ['reduce', 'Giảm khoản đã ghi nhận']] }, reason: { label: 'Căn cứ dịch vụ đã thực hiện / lý do', type: 'textarea', required: true } }, '', { kind: source });
    }
    h += bizTable(['Nguồn tuyển sinh', 'Số hồ sơ tiếp nhận trong kỳ'], d.sources);
    h += bizTable(['Mã', 'Học viên', 'Nguồn', 'Trạng thái', 'Còn nợ', 'Dư cần đối soát/hoàn', 'Quá hạn', 'Tiến độ'], (d.studentRows as any[]).map((s) => [s[0], s[1], s[2], s[3], numberFormat(s[4]), numberFormat(s[5]), numberFormat(s[6]), s[7]]));
    h += bizTable(['Lớp', 'Doanh thu ghi nhận', 'Chi phí + khấu hao đã phân bổ', 'Chênh lệch'], (d.classRows as any[]).map((x) => [x.name, numberFormat(x.income), numberFormat(x.cost), numberFormat(x.diff)]));
    return h + '<p>Các khoản chưa gắn lớp vẫn nằm trong kết quả toàn trung tâm, chưa được chia vào từng lớp.</p>' + layoutEnd();
  },
  post: (c, f) => simplePost(c, f, 'bao-cao-quan-tri', { revenue: 'revenue' }),
};

/* ---------------- Đơn thuê xe ---------------- */
const ACTIONS: Options = [['deposit_in', 'Nhận cọc'], ['handover_out', 'Giao xe'], ['handover_in', 'Nhận lại xe'], ['rent_pay', 'Thu tiền thuê'], ['deposit_apply', 'Trừ cọc vào tiền thuê'], ['deposit_return', 'Hoàn cọc'], ['rent_refund', 'Hoàn tiền thuê'], ['close', 'Đóng đơn đã thanh toán'], ['cancel', 'Hủy đơn chưa giao xe']];
export const donThueXe: View = {
  async get(c) {
    const r = await api<any>(c, '/accounting/rentals');
    if (r.status >= 400) return redirect(url('dashboard', { msg: r.data?.message || 'Bạn không có quyền.', type: 'error' }));
    const d = r.data, csrf = c.me!.csrf;
    let h = layoutStart(c, 'don-thue-xe', 'Đơn thuê xe / bàn giao') + flash(c);
    h += bizForm(csrf, d.token, 'Đặt xe / lập đơn thuê', 'rental_create', { vehicle_id: { label: 'Xe cho thuê', type: 'select', required: true, options: sel(d.vehicles) }, customer_name: { label: 'Tên khách', type: 'text', required: true }, customer_phone: { label: 'Điện thoại', type: 'text', required: true }, date_from: { label: 'Nhận xe dự kiến', type: 'datetime-local' as any, required: true }, date_to: { label: 'Trả xe dự kiến', type: 'datetime-local' as any, required: true }, rental_fee: { label: 'Tiền thuê', type: 'number', required: true }, deposit: { label: 'Cọc yêu cầu', type: 'number', value: '0' }, terms: { label: 'Điều khoản / thỏa thuận', type: 'textarea', required: true }, attachment: { label: 'Hợp đồng / file', type: 'file' } });
    h += bizTable(['Mã', 'Xe', 'Khách', 'Khoảng thuê', 'Trạng thái', 'Tổng thuê', 'Đã thu tiền thuê', 'Cọc đang giữ'], d.rows);
    h += bizForm(csrf, d.token, 'Bàn giao / thu tiền / đóng đơn', 'rental_action', { order_id: { label: 'Mã đơn', type: 'number', required: true }, rental_action: { label: 'Thao tác', type: 'select', required: true, options: ACTIONS }, action_date: { label: 'Ngày thực hiện', type: 'date', value: d.today }, amount: { label: 'Số tiền giao dịch', type: 'number' }, method: { label: 'Phương thức', type: 'select', options: METHODS }, reference: { label: 'Mã giao dịch / chứng từ', type: 'text' }, odometer: { label: 'Km đồng hồ khi bàn giao', type: 'number' }, fuel: { label: 'Mức nhiên liệu', type: 'text' }, condition: { label: 'Tình trạng xe / xác nhận bàn giao', type: 'textarea' }, extras: { label: 'Phí phát sinh được khách xác nhận', type: 'number', value: '0' }, extras_reason: { label: 'Lý do phát sinh', type: 'textarea' }, attachment: { label: 'Biên bản bàn giao', type: 'file' }, note: { label: 'Nội dung giao dịch', type: 'textarea' } }, 'Cọc là khoản giữ hộ, không phải doanh thu. Chỉ trừ cọc/thu tiền thuê một lần; đóng đơn cần nhận lại xe, đủ tiền thuê và không còn cọc.');
    for (const f of d.files as any[]) h += `<p>Đơn #${f.id}: <a href="${esc(url('tep-ho-so', { id: f.file }))}">Tải hợp đồng thuê</a></p>`;
    return h + layoutEnd();
  },
  post: async (c, f) => {
    const act = String(f.get('business_action') ?? '');
    return act === 'rental_create' ? filePost(c, f, 'don-thue-xe', 'rental-create') : act === 'rental_action' ? filePost(c, f, 'don-thue-xe', 'rental-action') : redirect(url('don-thue-xe', { msg: 'Thao tác không thuộc màn hình này.', type: 'error' }));
  },
};

/* ---------------- Dịch vụ thuê xe (xe cho thuê + cài đặt trang) ---------------- */
export const thueXe: View = {
  async get(c) {
    const action = c.q.get('action') ?? 'danh-sach', id = parseInt(c.q.get('id') ?? '0', 10) || 0, csrf = c.me!.csrf, S = 'thue-xe';
    if (action === 'xoa' && id && c.q.get('confirm') === csrf) { const r = await api<any>(c, '/accounting/rental-vehicle-delete', { body: { id } }); return redirect(url(S, r.status < 400 ? { msg: 'Đã xoá xe.' } : { msg: r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.', type: 'error' })); }
    const r = await api<any>(c, '/accounting/rental-page', { query: { id: id ? String(id) : undefined } });
    if (r.status >= 400) return redirect(url('dashboard', { msg: r.data?.message || 'Bạn không có quyền.', type: 'error' }));
    const d = r.data, host = c.req.headers.get('host') ?? '';
    let h = layoutStart(c, S, 'Dịch vụ thuê xe') + flash(c);
    h += `<p style="margin:0 0 18px;"><a href="https://${esc(host)}/dich-vu-thue-xe-tron-goi-tai-can-tho/" target="_blank" rel="noopener noreferrer">Xem trang thuê xe trên website ↗</a></p>`;
    const hid = `<input type="hidden" name="dtlx_qldt_csrf" value="${esc(csrf)}">`, back = `<a class="dtlx-qldt-btn" href="${esc(url(S))}">Quay lại danh sách xe</a>`;
    if (action === 'cai-dat') {
      const s = d.settings, v = (k: string) => esc(s[k] ?? '');
      h += `<div class="dtlx-qldt-card"><h2>Cài đặt chung trang thuê xe</h2><form method="post" class="dtlx-qldt-form" action="${esc(url(S, { action: 'cai-dat' }))}">${hid}<div class="dtlx-qldt-field"><label>Tiêu đề chính (H1)</label><input name="tieu_de" value="${v('tieu_de')}"></div><div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>Số điện thoại liên hệ</label><input name="hotline" value="${v('hotline')}"></div><div class="dtlx-qldt-field"><label>Video nền (URL .mp4, có thể để trống)</label><input name="video_nen" value="${v('video_nen')}"></div></div><div class="dtlx-qldt-field"><label>Tiêu đề khu vực danh sách xe</label><input name="tieu_de_xe" value="${v('tieu_de_xe')}"></div><div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>Contact Form 7 ID — tab "Thuê xe có tài xế"</label><input name="cf7_tai_xe" value="${v('cf7_tai_xe')}"></div><div class="dtlx-qldt-field"><label>Contact Form 7 ID — tab "Thuê xe tự lái"</label><input name="cf7_tu_lai" value="${v('cf7_tu_lai')}"></div><div class="dtlx-qldt-field"><label>Contact Form 7 ID — tab "Thuê tài xế"</label><input name="cf7_thue_tx" value="${v('cf7_thue_tx')}"></div></div><div class="dtlx-qldt-form-actions"><button class="dtlx-qldt-btn dtlx-qldt-btn-primary">Lưu cài đặt</button>${back}</div></form></div>`;
    } else if (action === 'loai-xe') {
      h += `<div class="dtlx-qldt-card"><h2>Quản lý loại xe</h2><p style="margin:0 0 14px;color:#666;">Mỗi loại xe 1 dòng — đây là danh sách hiện ra ở ô chọn "Loại xe" khi thêm/sửa xe bên dưới. Xoá 1 dòng = xoá loại đó khỏi danh sách chọn (không ảnh hưởng xe đã lưu sẵn loại đó).</p><p style="margin:0 0 14px;color:#b23a2e;font-size:13.5px;">Lưu ý: ô "Chọn loại xe" khách thấy ở form trên trang thuê xe (tab "Tự lái") có 4 lựa chọn cố định riêng (Xe điện 4 chỗ / Xe điện 7 chỗ / Xe xăng 4 chỗ / Xe xăng 7 chỗ) và KHÔNG tự đổi theo danh sách này. Nếu thêm loại mới khác với 4 lựa chọn đó, nút "Chọn xe này" trên xe loại mới sẽ không tự chọn đúng loại trong form được (khách vẫn có thể tự chọn tay).</p><form method="post" class="dtlx-qldt-form" action="${esc(url(S, { action: 'loai-xe' }))}">${hid}<div class="dtlx-qldt-field"><label>Danh sách loại xe</label><textarea name="loai_options" rows="8" style="width:100%;font-family:inherit;padding:10px;">${esc((d.loaiList as string[]).join('\n'))}</textarea></div><div class="dtlx-qldt-form-actions"><button class="dtlx-qldt-btn dtlx-qldt-btn-primary">Lưu danh sách</button>${back}</div></form></div>`;
    } else if (action === 'them' || action === 'sua') {
      const v = d.vehicle ?? {};
      h += `<div class="dtlx-qldt-card"><h2>${id ? 'Cập nhật xe' : 'Thêm xe cho thuê'}</h2><form method="post" enctype="multipart/form-data" class="dtlx-qldt-form" action="${esc(url(S, { action, id: id || undefined }))}">${hid}${(d.branchOptions as any[])?.length ? `<div class="dtlx-qldt-field"><label>Chi nhánh</label><select name="chi_nhanh">${(d.branchOptions as any[]).map((b) => `<option value="${b.id}"${b.id === (Number(v.branch) || Number(d.defaultBranch)) ? ' selected' : ''}>${esc(b.name)}</option>`).join('')}</select></div>` : ''}<div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>Tên xe *</label><input name="ten_xe" required value="${esc(v.name ?? '')}" placeholder="Vinfast VF3"></div><div class="dtlx-qldt-field"><label>Loại xe</label><select name="loai_xe"><option value="">— Chọn loại xe —</option>${(d.loai as string[]).map((x) => `<option value="${esc(x)}"${v.type === x ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select></div></div><div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>Giá thuê</label><input name="gia" value="${esc(v.price ?? '')}" placeholder="300.000 đ"></div><div class="dtlx-qldt-field"><label>Thứ tự hiển thị (số nhỏ hiện trước)</label><input type="number" name="thu_tu" value="${esc(v.order ?? 0)}"></div></div><div class="dtlx-qldt-field"><label>Ảnh xe</label>${v.image ? `<div style="margin-bottom:8px;"><img src="${esc(url('tep-ho-so', { id: v.image }))}" alt="" width="150"></div>` : ''}<input type="file" name="anh_xe" accept="image/*"></div><div class="dtlx-qldt-form-actions"><button class="dtlx-qldt-btn dtlx-qldt-btn-primary">Lưu</button><a class="dtlx-qldt-btn" href="${esc(url(S))}">Huỷ</a></div></form></div>`;
    } else {
      h += `<div class="dtlx-qldt-toolbar"><span>Danh sách xe hiển thị ở khu vực "Chọn thuê xe tự lái" trên trang thuê xe.</span><a class="dtlx-qldt-btn" href="${esc(url(S, { action: 'loai-xe' }))}">Quản lý loại xe</a><a class="dtlx-qldt-btn" href="${esc(url(S, { action: 'cai-dat' }))}">Cài đặt chung</a><a class="dtlx-qldt-btn dtlx-qldt-btn-primary" href="${esc(url(S, { action: 'them' }))}">+ Thêm xe</a></div><div class="dtlx-qldt-table-wrap"><table class="dtlx-qldt-table"><thead><tr><th>Ảnh</th><th>Tên xe</th><th>Loại xe</th><th>Giá thuê</th><th>Thứ tự</th><th></th></tr></thead><tbody>`;
      for (const x of d.items as any[]) h += `<tr><td>${x.image ? `<img src="${esc(url('tep-ho-so', { id: x.image }))}" alt="" width="60" height="45">` : '—'}</td><td><strong>${esc(x.name)}</strong></td><td>${esc(x.type)}</td><td>${esc(x.price)}</td><td>${x.order}</td><td class="dtlx-qldt-row-actions"><a class="dtlx-qldt-btn dtlx-qldt-btn-sm" href="${esc(url(S, { action: 'sua', id: x.id }))}">Sửa</a><a class="dtlx-qldt-btn dtlx-qldt-btn-sm dtlx-qldt-btn-danger" data-dtlx-confirm="Xoá xe này?" data-dtlx-confirm-title="Xác nhận xóa xe" data-dtlx-confirm-button="Xóa xe" href="${esc(url(S, { action: 'xoa', id: x.id, confirm: csrf }))}">Xoá</a></td></tr>`;
      if (!d.items.length) h += '<tr><td colspan="6" class="dtlx-qldt-table-empty">Chưa có xe cho thuê nào.</td></tr>';
      h += '</tbody></table></div>';
    }
    return h + layoutEnd();
  },
  async post(c, form) {
    const S = 'thue-xe', action = c.q.get('action') ?? '', id = parseInt(c.q.get('id') ?? '0', 10) || 0;
    const done = (r: any, msg: string, back: Record<string, any>) => redirect(url(S, r.status < 400 ? { msg } : { ...back, msg: r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.', type: 'error' }));
    if (action === 'loai-xe') return done(await api<any>(c, '/accounting/rental-loai', { body: form2body(form) }), 'Đã lưu danh sách loại xe.', { action });
    if (action === 'cai-dat') return done(await api<any>(c, '/accounting/rental-settings', { body: form2body(form) }), 'Đã lưu cài đặt trang thuê xe.', { action });
    if (action === 'them' || action === 'sua') {
      const fd = new FormData(); for (const [k, v] of form.entries()) if (k !== 'dtlx_qldt_csrf') fd.append(k, v as any); if (action === 'sua') fd.append('id', String(id));
      return done(await apiForm<any>(c, '/accounting/rental-vehicle', fd), 'Đã lưu thông tin xe.', { action, id: id || undefined });
    }
    return redirect(url(S));
  },
};
