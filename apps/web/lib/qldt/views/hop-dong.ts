/** Hợp đồng đào tạo – port của views/hop-dong.php (danh sách, lập/sửa, xem + in, học viên ký). */
import { esc, numberFormat, url } from '../html';
import { Ctx, api, apiForm } from '../session';
import { flash, layoutEnd, layoutStart } from '../layout';
import { bizLabel } from './biz';
import type { View } from '../router';

const SLUG = 'hop-dong';
const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to, 'cache-control': 'no-store' } });
const fmtDay = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)}` : '......../......../..............');
const dots = (v: unknown) => (String(v ?? '') === '' ? '.....................' : esc(v));
const num = (v: unknown) => (v === null || v === undefined || v === '' ? '.....................' : esc(v));
const sel = (a: unknown, b: unknown) => (String(a) === String(b) ? ' selected' : '');

/** wpautop đơn giản cho phần điều khoản. */
const autop = (t: string) => t.trim() ? t.split(/\n\s*\n/).map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('\n') : '';

export const view: View = {
  async get(c) {
    const action = c.q.get('action') ?? 'list', id = parseInt(c.q.get('id') ?? '0', 10) || 0, csrf = c.me!.csrf, student = c.me!.role === 'hoc_vien';
    if (action === 'delete' && !student && id && c.q.get('_wpnonce') === csrf) {
      const r = await api<any>(c, '/contracts/delete', { body: { id } });
      return redirect(url(SLUG, r.status < 400 ? { msg: 'Đã xóa hợp đồng.' } : { msg: r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.', type: 'error' }));
    }
    if (!student && (action === 'add' || action === 'edit')) {
      const r = await api<any>(c, '/contracts/form', { query: { id: id ? String(id) : undefined } });
      if (r.status >= 400) return redirect(url(SLUG, { msg: r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.', type: 'error' }));
      const d = r.data, row = d.row;
      let h = layoutStart(c, SLUG, 'Hợp đồng đào tạo') + flash(c);
      h += `<div class="dtlx-qldt-card"><h2>${id ? 'Cập nhật' : 'Lập'} hợp đồng</h2><form method="post" enctype="multipart/form-data" class="dtlx-qldt-form" id="dtlx-hop-dong-form" action="${esc(url(SLUG, { action: 'save', id }))}"><input type="hidden" name="dtlx_qldt_csrf" value="${esc(csrf)}"><input type="hidden" name="operation_token" value="${esc(d.token)}"><input type="hidden" name="business_action" value="contract_save"><input type="hidden" name="contract_id" value="${id}">`;
      h += `<div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>Học viên *</label><select name="student_id" id="dtlx-hd-student" required><option value="">— Chọn học viên —</option>${(d.students as any[]).map((s) => `<option value="${s.id}"${sel(row?.studentId ?? 0, s.id)} data-hoc-phi="${s.fee}">${esc(s.name)}</option>`).join('')}</select></div><div class="dtlx-qldt-field"><label>Số hợp đồng *</label><input required name="contract_no" id="dtlx-hd-so" value="${esc(row ? row.no : d.defaultNo)}"></div></div>`;
      h += `<div class="dtlx-qldt-field-row"><div class="dtlx-qldt-field"><label>Ngày ký</label><input type="date" name="signed_date" id="dtlx-hd-ngay-ky" value="${esc(row ? row.signedDate : d.today)}"></div><div class="dtlx-qldt-field"><label>Giá trị hợp đồng</label><input type="number" step="1000" name="tuition_amount" id="dtlx-hd-hoc-phi" value="${esc(row ? row.amount : 0)}"></div></div>`;
      h += `<div class="dtlx-qldt-field"><label>Trạng thái</label><select name="status">${[['draft', 'Bản nháp'], ['pending', 'Chờ ký'], ['signed', 'Đã ký'], ['cancelled', 'Đã hủy']].map(([k, v]) => `<option value="${k}"${sel(row?.status ?? 'draft', k)}>${v}</option>`).join('')}</select></div><div class="dtlx-qldt-field"><label>Tệp hợp đồng PDF/ảnh</label><input type="file" name="attachment" accept=".pdf,image/*"></div>`;
      h += `<div class="dtlx-qldt-field"><label>Điều khoản ${row ? '' : '<button type="button" class="dtlx-qldt-btn dtlx-qldt-btn-sm" id="dtlx-hd-dien-mau">Điền mẫu chuẩn</button>'}</label><textarea rows="16" name="terms" id="dtlx-hd-terms">${esc(row?.terms ?? '')}</textarea></div><button class="dtlx-qldt-btn dtlx-qldt-btn-primary">Lưu hợp đồng</button></form></div>`;
      if (!row) h += `<p class="dtlx-qldt-note" style="margin-top:-8px;">Nội dung đào tạo (hạng, giờ học) và học phí sẽ được lấy tự động từ hồ sơ học viên và lớp học thật khi xem/in hợp đồng ở trang "Xem chi tiết" — không cần nhập lại ở đây.</p><script>(function(){var TEMPLATE=${JSON.stringify(d.template).replace(/</g, '\\u003c')};document.getElementById('dtlx-hd-dien-mau').addEventListener('click',function(){document.getElementById('dtlx-hd-terms').value=TEMPLATE;});document.getElementById('dtlx-hd-student').addEventListener('change',function(){var e=document.getElementById('dtlx-hd-hoc-phi'),o=this.options[this.selectedIndex];if(o&&o.dataset.hocPhi&&Number(e.value)===0)e.value=o.dataset.hocPhi;});})();</script>`;
      return h + layoutEnd();
    }
    if (action === 'xem' && id) {
      const r = await api<any>(c, `/contracts/view/${id}`, { query: { site: c.siteName } });
      let h = layoutStart(c, SLUG, student ? 'Hợp đồng của tôi' : 'Hợp đồng đào tạo') + flash(c);
      if (r.status >= 400) return h + `<p>${esc(r.data?.message || 'Không tìm thấy hợp đồng.')}</p>` + layoutEnd();
      const d = r.data, P = d.program, B = d.b, T = d.center;
      h += `<div class="dtlx-qldt-toolbar dtlx-no-print"><a class="dtlx-qldt-btn" href="${esc(url(SLUG))}">← Quay lại</a><span></span>${d.canEdit ? `<a class="dtlx-qldt-btn" href="${esc(url(SLUG, { action: 'edit', id }))}">Sửa</a>` : ''}<button class="dtlx-qldt-btn dtlx-qldt-btn-primary" onclick="window.print()">In hợp đồng</button></div>`;
      h += `<div class="dtlx-qldt-card dtlx-qldt-contract-print"><p class="text-center font-bold">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</p><p class="text-center font-bold">Độc lập - Tự do - Hạnh phúc</p><p class="text-center">---o0o---</p><p class="text-center font-bold text-[18px] uppercase mt-[14px]">HỢP ĐỒNG ĐÀO TẠO LÁI XE</p><p class="text-center">Số: ${esc(d.no)}</p>`;
      h += `<p class="italic text-[#444]">Căn cứ Bộ luật Dân sự; Luật Trật tự, an toàn giao thông đường bộ; Thông tư 35/2024/TT-BGTVT, Thông tư 14/2025/TT-BXD và các văn bản hiện hành về đào tạo, sát hạch, cấp giấy phép lái xe;<br>Căn cứ nhu cầu và khả năng của hai bên.</p><p>Hôm nay, ngày ${esc(fmtDay(d.signedDate))}, chúng tôi gồm:</p>`;
      h += `<p><strong>BÊN A (CƠ SỞ ĐÀO TẠO):</strong> ${esc(T.ten)}<br>Địa chỉ: ${esc(T.dia_chi)}<br>Điện thoại: ${esc(T.dien_thoai)}<br>Đại diện: ${esc(T.dai_dien)} — Chức vụ: ${esc(T.chuc_vu)}</p>`;
      h += `<p><strong>BÊN B (HỌC VIÊN):</strong> ${esc(d.name)}<br>Ngày sinh: ${esc(fmtDay(B.ngay_sinh))}<br>CCCD số: ${dots(B.cccd)} — Ngày cấp: ${esc(fmtDay(B.cccd_ngay_cap))} — Nơi cấp: ${dots(B.cccd_noi_cap)}<br>Địa chỉ: ${dots(B.dia_chi)}<br>Điện thoại: ${dots(B.sdt)}</p><p>Hai bên thống nhất ký kết hợp đồng đào tạo lái xe với các điều khoản sau:</p>`;
      h += `<p><strong>ĐIỀU 1. NỘI DUNG ĐÀO TẠO</strong><br>Bên A nhận đào tạo cho Bên B khóa học lái xe hạng ${B.hang ? esc(B.hang) : '.....................'}${d.className ? ', lớp ' + esc(d.className) : ''}, với chương trình đào tạo gồm:<br>- Số giờ học lý thuyết: ${num(P.gio_lt)} giờ<br>- Số giờ học thực hành: ${num(P.gio_th)} giờ<br>- Số giờ học mô phỏng: ${num(P.gio_mp)} giờ<br>- Quãng đường thực hành: ${num(P.km_th)} km<br>Thời gian, địa điểm học cụ thể theo lịch học/lịch thi do Bên A bố trí và thông báo cho Bên B.</p>`;
      h += `<p><strong>ĐIỀU 2. HỌC PHÍ VÀ PHƯƠNG THỨC THANH TOÁN</strong><br>Tổng học phí khóa học: ${esc(numberFormat(d.amount))} VNĐ (đã bao gồm chi phí tài liệu, giờ thực hành, mô phỏng theo chương trình tại Điều 1; chưa bao gồm lệ phí sát hạch, cấp giấy phép lái xe theo quy định của cơ quan sát hạch).<br>Bên B có thể đóng học phí một lần hoặc nhiều lần theo tiến độ khóa học; mỗi lần đóng được Bên A lập phiếu thu xác nhận.</p>`;
      if ((d.fees as any[]).length) h += `<p><strong>Lịch đóng học phí đã thỏa thuận:</strong><br>${(d.fees as any[]).map((f) => esc((f.date ? fmtDay(f.date) : 'Chưa định ngày') + ': ' + numberFormat(f.amount) + ' VNĐ')).join('<br>')}<br></p>`;
      h += `<div class="mt-[18px] [padding:16px] bg-[#f8f9fc] rounded-[8px] [line-height:1.65]">${autop(d.terms)}</div>`;
      if (d.file) h += `<p><a href="${esc(url('tep-ho-so', { id: d.file }))}">Tải bản hợp đồng đã ký</a></p>`;
      h += `<div class="grid [grid-template-columns:1fr_1fr] gap-[20px] text-center mt-[30px]"><div><strong>ĐẠI DIỆN BÊN A</strong><br><em>(Ký, ghi rõ họ tên)</em></div><div><strong>BÊN B (HỌC VIÊN)</strong><br><em>(Ký, ghi rõ họ tên)</em>${d.signature ? `<br><img class="block [width:min(360px,100%)] max-h-[160px] [object-fit:contain] [object-position:left_center] [border-bottom:1px_solid_#333]" src="${esc(d.signature)}" alt="Chữ ký">` : ''}</div></div>`;
      if (d.canSign) h += `<form method="post" action="${esc(url(SLUG, { action: 'sign', id }))}" class="dtlx-signature-form dtlx-no-print"><input type="hidden" name="dtlx_qldt_csrf" value="${esc(csrf)}"><input type="hidden" name="operation_token" value="${esc(d.token)}"><input type="hidden" name="business_action" value="contract_sign"><input type="hidden" name="contract_id" value="${id}"><label><strong>Ký xác nhận trong khung:</strong></label><canvas class="dtlx-signature-pad" width="700" height="220"></canvas><input type="hidden" name="signature_data"><div class="dtlx-qldt-form-actions"><button type="button" class="dtlx-qldt-btn dtlx-signature-clear">Ký lại</button><button class="dtlx-qldt-btn dtlx-qldt-btn-primary">Xác nhận và ký</button></div></form>`;
      return h + '</div>' + layoutEnd();
    }
    const r = await api<any>(c, '/contracts');
    if (r.status >= 400) return redirect(url('dashboard', { msg: r.data?.message || 'Bạn không có quyền.', type: 'error' }));
    let h = layoutStart(c, SLUG, student ? 'Hợp đồng của tôi' : 'Hợp đồng đào tạo') + flash(c);
    if (!student) h += `<div class="dtlx-qldt-toolbar"><span></span><a class="dtlx-qldt-btn dtlx-qldt-btn-primary" href="${esc(url(SLUG, { action: 'add' }))}">+ Lập hợp đồng</a></div>`;
    for (const x of r.data.rows as any[]) {
      h += `<div class="dtlx-qldt-card"><div class="dtlx-qldt-card-heading"><div><h2>${esc(x.no)}</h2><p>${esc(x.student)} · ${esc(numberFormat(x.amount))} VNĐ · ${esc(bizLabel(x.status))}${x.signed ? ' · Đã ký' : ''}</p></div><div><a class="dtlx-qldt-btn dtlx-qldt-btn-sm dtlx-qldt-btn-primary" href="${esc(url(SLUG, { action: 'xem', id: x.id }))}">Xem chi tiết</a> `;
      if (!student && x.status !== 'signed' && !x.signed) h += `<a class="dtlx-qldt-btn dtlx-qldt-btn-sm" href="${esc(url(SLUG, { action: 'edit', id: x.id }))}">Sửa</a> <a class="dtlx-qldt-btn dtlx-qldt-btn-sm dtlx-qldt-btn-danger" data-dtlx-confirm="Xoá hợp đồng này?" data-dtlx-confirm-title="Xác nhận xóa hợp đồng" data-dtlx-confirm-button="Xóa hợp đồng" href="${esc(url(SLUG, { action: 'delete', id: x.id, _wpnonce: csrf }))}">Xóa</a>`;
      h += '</div></div></div>';
    }
    if (!r.data.rows.length) h += '<div class="dtlx-qldt-card">Chưa có hợp đồng.</div>';
    return h + layoutEnd();
  },

  async post(c, form) {
    const act = String(form.get('business_action') ?? ''), id = parseInt(c.q.get('id') ?? '0', 10) || 0;
    if (act === 'contract_save') {
      const fd = new FormData(); for (const [k, v] of form.entries()) if (!['dtlx_qldt_csrf', 'business_action'].includes(k)) fd.append(k, v as any);
      const r = await apiForm<any>(c, '/contracts/save', fd);
      return redirect(url(SLUG, r.status < 400 ? { msg: 'Đã lưu nghiệp vụ.', type: 'success' } : { msg: r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.', type: 'error' }));
    }
    if (act === 'contract_sign') {
      const body: Record<string, string> = {}; for (const [k, v] of form.entries()) if (typeof v === 'string' && !['dtlx_qldt_csrf', 'business_action'].includes(k)) body[k] = v;
      const r = await api<any>(c, '/contracts/sign', { body });
      return redirect(url(SLUG, r.status < 400 ? { msg: 'Đã ghi nhận chữ ký.', type: 'success' } : { action: 'xem', id, msg: r.data?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.', type: 'error' }));
    }
    return redirect(url(SLUG, { msg: 'Biểu mẫu cũ đã hết hạn; vui lòng tải lại.', type: 'error' }));
  },
};
