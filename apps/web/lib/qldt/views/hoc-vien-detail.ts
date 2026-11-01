/** Trang chi tiết học viên (views/student-detail.php + legal_render_student) và in đơn Phụ lục X / bản khai Phụ lục XI (legal_render_form). */
import { dmy, esc, url } from '../html';
import { Ctx, api, isOffice, isScheduler } from '../session';
import { renderDocuments } from './hoc-vien-docs';

const LEGAL_RULES_SINCE = '2026-10-17';
const badgeOf = (ok: boolean, blocking: boolean) => (ok ? 'green' : blocking ? 'red' : 'gray');

interface Detail {
  id: number; name: string; code: string; status: string; className: string; approver: string; approvedAt: string;
  meta: Record<string, string>; checklist: Record<string, boolean>; items: { group: 'hoc' | 'thi'; label: string; ok: boolean; note: string; blocking: boolean }[]; isNew: boolean; upgrade: boolean;
  events: { at: string; actor: string; reason: string; lines: string[] }[]; documents: any[]; operationToken: string;
}

export async function detail(c: Ctx, id: number): Promise<string | null> {
  const r = await api<Detail>(c, `/students/${id}/detail`);
  if (r.status !== 200) return null;
  const d = r.data, m = d.meta;
  const rows: [string, string][] = [['cccd', 'CCCD'], ['ngay_sinh', 'Ngày sinh'], ['gioi_tinh', 'Giới tính'], ['sdt', 'Điện thoại'], ['email', 'Thư điện tử'], ['dia_chi', 'Địa chỉ'], ['hang_dang_ky', 'Hạng đăng ký'], ['gks_so', 'Số giấy khám sức khỏe'], ['gks_han', 'Hạn giấy khám sức khỏe'], ['gplx_so', 'Số GPLX'], ['gplx_ngay_cap', 'Ngày cấp GPLX']];
  let h = `<div class="dtlx-qldt-toolbar"><a class="dtlx-qldt-btn" href="${esc(url('hoc-vien'))}">← Danh sách học viên</a>${isOffice(c.me) ? `<a class="dtlx-qldt-btn dtlx-qldt-btn-primary" href="${esc(url('hoc-vien', { action: 'sua', id }))}">Sửa hồ sơ</a>` : ''}</div>
<div class="dtlx-qldt-card"><h2>${esc(d.name)}</h2><p>${esc((d.code || '') + ' · ' + (d.status || 'Chưa xác định'))}</p><div class="dtlx-qldt-table-wrap"><table class="dtlx-qldt-table"><tbody>
${rows.map(([k, label]) => `<tr><th>${esc(label)}</th><td>${esc(m[k] ?? '') || '—'}</td></tr>`).join('')}
<tr><th>Lớp hiện tại</th><td>${d.className ? esc(d.className) : 'Chưa xếp lớp'}</td></tr>
<tr><th>Người duyệt hồ sơ</th><td>${d.approver ? esc(d.approver) : 'Chưa ghi nhận'}</td></tr>
<tr><th>Thời điểm duyệt</th><td>${esc(d.approvedAt) || '—'}</td></tr>
</tbody></table></div></div>
<div class="dtlx-qldt-card"><h2>Kiểm tra hồ sơ tiếp nhận</h2><p>Danh sách này kiểm tra thông tin tiếp nhận; điều kiện đào tạo và dự thi được theo dõi trong mục tiến độ.</p><div class="dtlx-qldt-table-wrap"><table class="dtlx-qldt-table"><thead><tr><th>Thông tin / giấy tờ</th><th>Kết quả</th></tr></thead><tbody>${Object.entries(d.checklist).map(([label, ok]) => `<tr><td>${esc(label)}</td><td><span class="dtlx-qldt-badge dtlx-qldt-badge-${ok ? 'green' : 'red'}">${ok ? 'Đã có' : 'Thiếu / chưa hợp lệ'}</span></td></tr>`).join('')}</tbody></table></div></div>
`;
  h += renderDocuments(c, d.documents, d.operationToken);
  h += `<div class="dtlx-qldt-card"><h2>Hồ sơ theo quy định hiện hành</h2><p>Theo Điều 13–14 Thông tư 14/2025/TT-BXD (sửa đổi bởi Thông tư 17/2026/TT-BXD), hồ sơ dự sát hạch theo Thông tư 108/2026/TT-BCA và Điều 59–60 Luật TTATGT đường bộ.${d.isNew ? '' : ' <strong>Hồ sơ tiếp nhận trước ' + esc(dmy(LEGAL_RULES_SINCE)) + ': mục thiếu chỉ cảnh báo, không chặn.</strong>'}</p><div class="dtlx-qldt-table-wrap"><table class="dtlx-qldt-table"><thead><tr><th>Giai đoạn</th><th>Yêu cầu</th><th>Kết quả</th><th>Ghi chú</th></tr></thead><tbody>`;
  for (const it of d.items) h += `<tr><td>${it.group === 'hoc' ? 'Hồ sơ học' : 'Dự sát hạch'}</td><td>${esc(it.label)}</td><td><span class="dtlx-qldt-badge dtlx-qldt-badge-${badgeOf(it.ok, it.blocking)}">${it.ok ? 'Đạt' : it.blocking ? 'Thiếu / chưa đạt' : 'Cần bổ sung'}</span></td><td>${esc(it.note)}</td></tr>`;
  h += `</tbody></table></div><div class="dtlx-qldt-form-actions dtlx-no-print"><a class="dtlx-qldt-btn" href="${esc(url('hoc-vien', { action: 'in-don', id, mau: 'x' }))}">In đơn đề nghị học lái xe (Phụ lục X)</a>${d.upgrade ? `<a class="dtlx-qldt-btn" href="${esc(url('hoc-vien', { action: 'in-don', id, mau: 'xi' }))}">In bản khai thời gian lái xe an toàn (Phụ lục XI)</a>` : ''}</div></div>\n`;
  h += '<!-- TODO(Bước 1d): curriculum_render_student (nội dung học / tiến độ) -->\n';
  h += `<div class="dtlx-qldt-card"><h2>Lịch sử hồ sơ</h2><div class="dtlx-qldt-table-wrap"><table class="dtlx-qldt-table"><thead><tr><th>Thời điểm</th><th>Người thực hiện</th><th>Thay đổi</th><th>Lý do / ghi chú</th></tr></thead><tbody>
`;
  for (const e of d.events) h += `<tr><td>${esc(e.at)}</td><td>${esc(e.actor)}</td><td>${esc(e.lines.length ? e.lines.join('; ') : 'Cập nhật thông tin hồ sơ')}</td><td>${esc(e.reason) || '—'}</td></tr>`;
  if (!d.events.length) h += '<tr><td colspan="4">Chưa có lịch sử theo dõi mới. Các thay đổi từ trước vẫn nằm trong nhật ký hệ thống nếu đã được ghi nhận.</td></tr>';
  h += '\n</tbody></table></div></div>\n\n';
  if (!isScheduler(c.me)) h += '<!-- TODO(Bước 1d): biz_student_fees (học phí và khoản phí khác) -->\n';
  return h;
}

/* ---------------- In đơn Phụ lục X / XI ---------------- */
const dots = (value: unknown, width = 30) => (String(value ?? '').trim() !== '' ? `<strong>${esc(String(value).trim())}</strong>` : '.'.repeat(width));
const dateVn = (d: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(String(d ?? '')) ? dmy(String(d)) : '...../...../.......');

const FORM_CSS = '.dtlx-legal-form{background:#fff;max-width:760px;margin:0 auto;padding:40px 48px;line-height:1.9;color:#111;font-family:"Times New Roman",serif;font-size:16px}.dtlx-legal-form h3{text-align:center;margin:18px 0 4px;font-size:18px}.dtlx-legal-form .nation{text-align:center;font-weight:700;margin:0}.dtlx-legal-form .motto{text-align:center;margin:0 0 6px;text-decoration:underline}.dtlx-legal-form .photo{float:left;width:3cm;height:4cm;border:1px solid #333;display:flex;align-items:center;justify-content:center;text-align:center;font-size:12px;margin:0 16px 8px 0}.dtlx-legal-form .sign{text-align:right;margin-top:24px}.dtlx-legal-form .sign p{margin:0;text-align:center;display:inline-block}.dtlx-legal-form .ref{font-size:12px;font-style:italic;text-align:center;margin:0}.dtlx-legal-form,.dtlx-legal-form *{font-family:"Times New Roman",Times,serif!important}@media print{.dtlx-legal-form{padding:0;max-width:none}[sbz-plugin-type=chatbox]{display:none!important}}';

export async function printForm(c: Ctx, id: number, mau: string): Promise<string | null> {
  const r = await api<{ name: string; meta: Record<string, string> }>(c, `/students/${id}/print`);
  if (r.status !== 200) return null;
  const { name, meta: m } = r.data;
  const center = c.siteName;
  const foreign = m.quoc_tich === 'Nước ngoài';
  const idLine = foreign
    ? `Hộ chiếu số: ${dots(m.ho_chieu_so, 20)} · Giấy tờ cư trú: ${dots(`${m.cu_tru_loai ?? ''} ${m.cu_tru_so ?? ''}`.trim(), 20)}`
    : `Số căn cước công dân hoặc Căn cước: ${dots(m.cccd, 15)} ngày cấp ${dateVn(m.cccd_ngay_cap)} nơi cấp: ${dots(m.cccd_noi_cap, 20)}`;
  const licenseLine = `số: ${dots(m.gplx_cu_so, 20)} hạng ${dots(m.gplx_cu_hang, 6)}<br>do: ${dots(m.gplx_cu_noi_cap, 40)} cấp ngày: ${dateVn(m.gplx_cu_ngay_cap)}`;
  let h = `<style>${FORM_CSS}</style>`;
  h += `<div class="dtlx-qldt-toolbar dtlx-no-print"><a class="dtlx-qldt-btn" href="${esc(url('hoc-vien', { action: 'xem', id }))}">← Quay lại hồ sơ</a><button type="button" class="dtlx-qldt-btn dtlx-qldt-btn-primary" onclick="window.print()">In / Lưu PDF</button></div>`;
  h += '<div class="dtlx-legal-form"><p class="nation">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</p><p class="motto">Độc lập - Tự do - Hạnh phúc</p>';
  let signDate = '', who = '';
  if (mau === 'xi') {
    h += '<p class="ref">Mẫu Phụ lục XI ban hành kèm theo Thông tư số 14/2025/TT-BXD</p><h3>BẢN KHAI<br>THỜI GIAN LÁI XE AN TOÀN</h3>';
    h += `<p>Kính gửi: <strong>${esc(center)}</strong></p>`;
    h += `<p>Tôi là: ${dots(name, 40)}<br>Ngày, tháng, năm sinh: ${dateVn(m.ngay_sinh)}<br>${idLine}`;
    h += `<br>Hiện tại tôi có giấy phép lái xe ${licenseLine}`;
    h += `<br>Từ ngày được cấp giấy phép lái xe đến nay, tôi đã có ${dots(m.nam_lai_xe_an_toan, 6)} năm lái xe an toàn.`;
    h += `<br>Đề nghị <strong>${esc(center)}</strong> cho tôi được học nâng hạng giấy phép lái xe hạng ${dots(m.hang_dang_ky, 6)}.</p>`;
    h += '<p>Tôi xin chịu trách nhiệm trước pháp luật về nội dung khai trên.</p>';
    signDate = m.ban_khai_ngay ?? ''; who = 'NGƯỜI KHAI';
  } else {
    h += '<p class="ref">Mẫu Phụ lục X ban hành kèm theo Thông tư số 14/2025/TT-BXD</p><div class="photo">Ảnh màu<br>3 cm x 4 cm<br>chụp không<br>quá 06 tháng</div><h3>ĐƠN ĐỀ NGHỊ HỌC LÁI XE</h3><div style="clear:both"></div>';
    h += `<p>Kính gửi: <strong>${esc(center)}</strong></p>`;
    h += `<p>Tôi là: ${dots(name, 40)}<br>Ngày, tháng, năm sinh: ${dateVn(m.ngay_sinh)}<br>${idLine}`;
    h += `<br>Đã có giấy phép lái xe ${licenseLine}`;
    h += `<br>Đề nghị cho tôi được học lái xe hạng: ${dots(m.hang_dang_ky, 6)}`;
    const tuoc = m.tuoc_gplx ?? '';
    h += `<br>Vi phạm hành chính trong lĩnh vực giao thông đường bộ với hình thức tước quyền sử dụng giấy phép lái xe: có ${tuoc === 'co' ? '☒' : '☐'} &nbsp; không ${tuoc === 'khong' ? '☒' : '☐'}</p>`;
    h += '<p>Tôi xin cam đoan những điều ghi trên là đúng sự thật, nếu sai tôi xin hoàn toàn chịu trách nhiệm.</p>';
    signDate = m.don_ngay ?? ''; who = 'NGƯỜI LÀM ĐƠN';
  }
  const ok = /^\d{4}-\d{2}-\d{2}$/.test(signDate);
  h += `<div class="sign"><p>.................., ngày ${ok ? signDate.slice(8, 10) : '.....'} tháng ${ok ? signDate.slice(5, 7) : '.....'} năm ${ok ? signDate.slice(0, 4) : '20.....'}<br><strong>${who}</strong><br><em>(Ký và ghi rõ họ, tên)</em><br><br><br><br>${esc(name)}</p></div></div>`;
  return h;
}
