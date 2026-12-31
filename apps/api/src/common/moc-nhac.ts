import { GIA_ZBS_DEFAULT, KENH_GUI_VALUES, ngayHopLe } from './n8n-jobs';

/** Khoảng cho phép của từng ô số ở "Cài đặt tin Zalo". Khóa có dấu chấm = ô nằm trong nhóm con. */
export const O_SO: Record<string, { ten: string; min: number; max: number }> = {
  remindEveryDays: { ten: 'Nhắc lại sau (ngày)', min: 1, max: 60 }, maxReminders: { ten: 'Số lần nhắc tối đa', min: 1, max: 20 }, boQuaNgay: { ten: 'Tin bị bỏ qua: thử lại sau (ngày)', min: 1, max: 60 },
  sanThoAfterTheoryDays: { ten: 'Mời sân thô sau buổi lý thuyết đầu (ngày)', min: 0, max: 60 }, treoGioAfterSanThoDays: { ten: 'Hỏi 120 giờ sau khi đủ sân thô (ngày)', min: 0, max: 120 },
  treoGioSauXongLyThuyetNgay: { ten: 'Hỏi 120 giờ sau buổi lý thuyết cuối (ngày)', min: 1, max: 60 }, treoGioSauLyThuyetNgay: { ten: 'Hỏi 120 giờ khi không học sân thô (ngày)', min: 0, max: 180 },
  docWarnDays: { ten: 'Báo giấy tờ sắp hết hạn trước (ngày)', min: 1, max: 180 }, noticeMaxAgeHours: { ten: 'Chỉ gửi tin thông báo trong (giờ)', min: 1, max: 168 }, nhacLichTruocNgay: { ten: 'Nhắc trước buổi học (ngày)', min: 0, max: 14 },
  hoiTkTreoGioDays: { ten: 'Hỏi tài khoản treo giờ sau (ngày)', min: 0, max: 60 }, hoiLaiTkDays: { ten: 'Hỏi lại tài khoản treo giờ sau (ngày)', min: 0, max: 30 }, giaZbs: { ten: 'Đơn giá một tin ZBS (đồng)', min: 0, max: 5000 },
  'xacNhanLich.chaoGiuNgay': { ten: 'Giữ các tin khác chờ tin chào (ngày)', min: 1, max: 30 },
  'tuHuyDoi.huyTruocGio': { ten: 'Phải hủy trước giờ bắt đầu (giờ)', min: 0, max: 168 }, 'tuHuyDoi.soLanHuy': { ten: 'Số lần tự hủy tối đa', min: 0, max: 50 }, 'tuHuyDoi.soLanDoi': { ten: 'Số lần tự đổi tối đa', min: 0, max: 50 }, 'tuHuyDoi.doiTrongNgay': { ten: 'Link chọn lịch mới dùng được trong (ngày)', min: 1, max: 30 },
  ...Object.fromEntries(Object.keys(GIA_ZBS_DEFAULT).map((k) => [`giaZbsLoai.${k}`, { ten: `Giá ZBS (${k})`, min: 0, max: 5000 }])),
};
/** Câu báo lỗi của một ô số; rỗng = đúng. */
export function loiOSo(v: unknown, min: number, max: number): string {
  const s = String(v ?? '').trim();
  if (!s) return `Chưa nhập số. Nhập từ ${min} đến ${max}.`;
  if (!/^-?\d+$/.test(s)) return `Chỉ nhập số, không có chữ hay dấu phẩy. Nhập từ ${min} đến ${max}.`;
  const n = Number(s);
  return n < min || n > max ? `Số ${s} ngoài khoảng cho phép. Nhập từ ${min} đến ${max}.` : '';
}
export const cungDuong = (o: any, k: string): unknown => k.split('.').reduce((x, p) => (x && typeof x === 'object' ? x[p] : undefined), o);

/** Kiểm các ô CÓ gửi lên (ô không gửi thì bỏ qua): khóa ô → câu báo lỗi. Rỗng = lưu được. */
export function loiMocNhac(body: any): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, o] of Object.entries(O_SO)) { const v = cungDuong(body, k); if (v === undefined) continue; const e = loiOSo(v, o.min, o.max); if (e) out[k] = e; }
  for (const k of ['chiGuiTuNgay', 'xacNhanLich.hoSoMoiTu']) { const v = String(cungDuong(body, k) ?? '').trim(); if (v && !ngayHopLe(v)) out[k] = 'Ngày không hợp lệ. Chọn lại ngày trên lịch.'; }
  if (body?.kenhGui && typeof body.kenhGui === 'object') for (const [k, v] of Object.entries(body.kenhGui)) if (!(KENH_GUI_VALUES as readonly string[]).includes(v as string)) out[`kenhGui.${k}`] = 'Kênh gửi không hợp lệ. Chọn lại trong danh sách.';
  return out;
}
export const tenO = (k: string): string => O_SO[k]?.ten ?? (k === 'chiGuiTuNgay' ? 'Chỉ gửi cho hồ sơ tạo từ ngày' : k === 'xacNhanLich.hoSoMoiTu' ? 'Tin chào: hồ sơ tạo từ ngày' : k.startsWith('kenhGui.') ? 'Kênh gửi' : k);
export const cauLoi = (loi: Record<string, string>): string => 'Chưa lưu. ' + Object.entries(loi).map(([k, e]) => `${tenO(k)}: ${e}`).join(' ');
