import { dmy } from '../format';
import { esc } from './esc';

/** Nội dung đơn Phụ lục X / XI (Thông tư 14/2025/TT-BXD) để in; các chỗ chấm được điền từ hồ sơ học viên. */
const dots = (value: unknown, width = 30) => (String(value ?? '').trim() !== '' ? `<strong>${esc(String(value).trim())}</strong>` : '.'.repeat(width));
const dateVn = (d: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(String(d ?? '')) ? dmy(String(d)) : '...../...../.......');

const FORM_CSS = '.dtlx-legal-form{background:#fff;max-width:760px;margin:0 auto;padding:40px 48px;line-height:1.9;color:#111;font-family:"Times New Roman",serif;font-size:16px}.dtlx-legal-form h3{text-align:center;margin:18px 0 4px;font-size:18px}.dtlx-legal-form .nation{text-align:center;font-weight:700;margin:0}.dtlx-legal-form .motto{text-align:center;margin:0 0 6px;text-decoration:underline}.dtlx-legal-form .photo{float:left;width:3cm;height:4cm;border:1px solid #333;display:flex;align-items:center;justify-content:center;text-align:center;font-size:12px;margin:0 16px 8px 0}.dtlx-legal-form .sign{text-align:right;margin-top:24px}.dtlx-legal-form .sign p{margin:0;text-align:center;display:inline-block}.dtlx-legal-form .ref{font-size:12px;font-style:italic;text-align:center;margin:0}.dtlx-legal-form,.dtlx-legal-form *{font-family:"Times New Roman",Times,serif!important}@media print{.dtlx-legal-form{padding:0;max-width:none}[sbz-plugin-type=chatbox]{display:none!important}}';

export function studentFormHtml(name: string, m: Record<string, string>, center: string, mau: 'x' | 'xi'): string {
  const foreign = m.quoc_tich === 'Nước ngoài';
  const idLine = foreign
    ? `Hộ chiếu số: ${dots(m.ho_chieu_so, 20)} · Giấy tờ cư trú: ${dots(`${m.cu_tru_loai ?? ''} ${m.cu_tru_so ?? ''}`.trim(), 20)}`
    : `Số căn cước công dân hoặc Căn cước: ${dots(m.cccd, 15)} ngày cấp ${dateVn(m.cccd_ngay_cap)} nơi cấp: ${dots(m.cccd_noi_cap, 20)}`;
  const licenseLine = `số: ${dots(m.gplx_cu_so, 20)} hạng ${dots(m.gplx_cu_hang, 6)}<br>do: ${dots(m.gplx_cu_noi_cap, 40)} cấp ngày: ${dateVn(m.gplx_cu_ngay_cap)}`;
  let h = `<style>${FORM_CSS}</style>`;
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
    h += '<p class="ref">Mẫu Phụ lục X ban hành kèm theo Thông tư số 14/2025/TT-BXD</p><div class="photo">Ảnh màu<br>3 cm x 4 cm<br>chụp không<br>quá 06 tháng</div><h3>ĐƠN ĐỀ NGHỊ HỌC LÁI XE</h3><div class="![clear:both]"></div>';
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