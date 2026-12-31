import { isDate } from './time';
import { isEmail, normalizePhone, sanitizeText } from './fee-schedule';

/**
 * Lỗi của TỪNG Ô trong biểu mẫu học viên (tên ô → câu báo), trả hết một lần để nhân viên sửa một lượt.
 * Chỉ là lớp báo lỗi cho biểu mẫu trên web: hàm lưu hồ sơ vẫn tự kiểm tra lại đầy đủ như trước.
 */
export function loiHoSo(b: Record<string, any>, today: string, them: boolean): Record<string, string> {
  const e: Record<string, string> = {}, s = (k: string) => String(b[k] ?? '').trim();
  if (!sanitizeText(b.ho_ten)) e.ho_ten = 'Chưa nhập họ tên.';
  if (normalizePhone(b.sdt) === null) e.sdt = 'Số điện thoại chưa đúng. Nhập từ 9 đến 15 chữ số.';
  const cccd = s('cccd').replace(/\s+/g, '');
  if (cccd && !/^[0-9]{12}$/.test(cccd)) e.cccd = `CCCD phải đủ 12 chữ số (đang có ${cccd.length} ký tự).`;
  if (them && !s('tinh_noi_o')) e.tinh_noi_o = 'Chưa chọn tỉnh nơi ở.';
  if (s('email') && !isEmail(s('email'))) e.email = 'Thư điện tử chưa đúng.';
  if (s('ngay_sinh') && (!isDate(s('ngay_sinh')) || s('ngay_sinh') >= today)) e.ngay_sinh = 'Ngày sinh chưa đúng.';
  const qua: [string, string][] = [['cccd_ngay_cap', 'Ngày cấp CCCD'], ['don_ngay', 'Ngày nộp đơn'], ['anh_ngay_chup', 'Ngày chụp ảnh'], ['gplx_cu_ngay_cap', 'Ngày cấp bằng đang có'], ['ban_khai_ngay', 'Ngày ký bản khai'], ['xn_hoan_thanh_ngay', 'Ngày cấp xác nhận']];
  for (const [k, ten] of qua) if (s(k) && (!isDate(s(k)) || s(k) > today)) e[k] = `${ten} không được ở tương lai.`;
  for (const k of ['gks_ngay_cap', 'gks_han']) if (s(k) && !isDate(s(k))) e[k] = 'Ngày chưa đúng.';
  if (!e.gks_han && s('gks_ngay_cap') && s('gks_han') && s('gks_ngay_cap') > s('gks_han')) e.gks_han = 'Hạn giấy khám phải sau ngày cấp.';
  const nam = s('nam_lai_xe_an_toan');
  if (nam && (!Number.isFinite(Number(nam)) || Number(nam) < 0 || Number(nam) > 80)) e.nam_lai_xe_an_toan = 'Nhập số năm từ 0 đến 80.';
  const hp = s('hocphi_tong'), dong = s('fee_deposit');
  if (hp && !(Number(hp) >= 0)) e.hocphi_tong = 'Tổng học phí chưa đúng.';
  if (dong && !/^[0-9]{1,13}$/.test(dong)) e.fee_deposit = 'Số tiền đã đóng chưa đúng.';
  else if (dong && (them || s('fee_installments') !== 'existing') && Number(dong) > (Number(hp) || 0)) e.fee_deposit = 'Số tiền đã đóng không được lớn hơn tổng học phí.';
  if (them && Number(dong) > 0 && !isDate(s('fee_deposit_date'))) e.fee_deposit_date = 'Chọn ngày đóng.';
  return e;
}
