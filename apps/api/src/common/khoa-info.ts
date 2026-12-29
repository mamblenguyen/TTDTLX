/** Thông tin chung của một khóa (lớp) dùng cho tin khai giảng: lưu trong Class.data.khoa. Hàm thuần, không đụng CSDL. */
import { School } from './schools';
import { taiKhoanCccd } from './tin-text';

export interface KhoaInfo {
  /** Trường đào tạo của cả khóa (0 = chưa chọn: dùng trường của từng hồ sơ). */
  truongId: number;
  /** Ngày bắt đầu học lý thuyết online (YYYY-MM-DD) hoặc ''. */
  ltOnline: string;
  /** Ngày bắt đầu chạy DAT (YYYY-MM-DD) hoặc ''. */
  datTu: string;
  /** Tháng dự kiến thi (YYYY-MM) hoặc ''. */
  thiThang: string;
  ghiChu: string;
  /** Đợt tin khai giảng đã gửi (0 = chưa gửi). Mỗi lần bấm "Gửi tin khai giảng" tăng 1, học viên nhận lại tin của đợt mới. */
  dot: number;
  /** Lúc bấm gửi gần nhất (ISO) hoặc ''. */
  guiLuc: string;
}
export const KHOA_DEFAULT: KhoaInfo = { truongId: 0, ltOnline: '', datTu: '', thiThang: '', ghiChu: '', dot: 0, guiLuc: '' };

const isDay = (v: unknown) => /^\d{4}-\d{2}-\d{2}$/.test(String(v ?? '')) && !Number.isNaN(Date.parse(String(v) + 'T00:00:00Z'));
const isMonth = (v: unknown) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(v ?? ''));
const text = (v: unknown, max: number) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

export function normalizeKhoa(raw: unknown): KhoaInfo {
  const r: any = raw && typeof raw === 'object' ? raw : {}, id = Math.trunc(Number(r.truongId)), dot = Math.trunc(Number(r.dot));
  return {
    truongId: id > 0 ? id : 0, ltOnline: isDay(r.ltOnline) ? String(r.ltOnline) : '', datTu: isDay(r.datTu) ? String(r.datTu) : '', thiThang: isMonth(r.thiThang) ? String(r.thiThang) : '',
    ghiChu: text(r.ghiChu, 300), dot: dot > 0 && dot < 1000 ? dot : 0, guiLuc: Number.isFinite(Date.parse(String(r.guiLuc ?? ''))) ? String(r.guiLuc) : '',
  };
}
export const khoaOf = (classData: unknown): KhoaInfo => normalizeKhoa((classData as any)?.khoa);

/** Lỗi khi lưu thông tin khóa (rỗng nếu hợp lệ). Giá trị gửi lên sai định dạng thì báo, không im lặng bỏ. */
export function khoaErrors(input: { truongId?: unknown; ltOnline?: unknown; datTu?: unknown; thiThang?: unknown }, schools: School[]): string[] {
  const e: string[] = [], s = (v: unknown) => String(v ?? '').trim();
  if (s(input.ltOnline) && !isDay(s(input.ltOnline))) e.push('Ngày học lý thuyết online không hợp lệ.');
  if (s(input.datTu) && !isDay(s(input.datTu))) e.push('Ngày bắt đầu chạy DAT không hợp lệ.');
  if (s(input.thiThang) && !isMonth(s(input.thiThang))) e.push('Tháng dự kiến thi không hợp lệ (dạng yyyy-mm).');
  if (s(input.ltOnline) && s(input.datTu) && isDay(s(input.ltOnline)) && isDay(s(input.datTu)) && s(input.datTu) < s(input.ltOnline)) e.push('Ngày chạy DAT phải sau ngày bắt đầu lý thuyết online.');
  const id = Math.trunc(Number(input.truongId));
  if (s(input.truongId) && s(input.truongId) !== '0' && !schools.some((x) => x.id === id)) e.push('Trường đào tạo không tồn tại.');
  return e;
}

const dmy = (d: string) => d.split('-').reverse().join('/');
export const thangText = (m: string) => (m ? `tháng ${Number(m.slice(5, 7))}/${m.slice(0, 4)}` : '');

/** Tin khai giảng gợi ý cho học viên (n8n có thể dùng nguyên văn hoặc tự soạn từ `du_lieu`). `matKhau` rỗng = không gửi mật khẩu trong tin, chỉ ghi trung tâm gửi riêng. */
export function khoaTinNhan(o: { hoTen: string; tenKhoa: string; khoa: KhoaInfo; truong: string; link: string; cccd: string; matKhau: string }): string {
  const k = o.khoa, dong: string[] = [`Chào ${o.hoTen || 'bạn'}, trung tâm thông báo lịch khóa ${o.tenKhoa}:`];
  if (k.ltOnline) dong.push(`• Học lý thuyết online từ ngày ${dmy(k.ltOnline)}`);
  if (k.datTu) dong.push(`• Bắt đầu chạy DAT từ ngày ${dmy(k.datTu)}`);
  if (k.thiThang) dong.push(`• Dự kiến thi ${thangText(k.thiThang)}`);
  if (k.ghiChu) dong.push(`• ${k.ghiChu}`);
  if (o.link) dong.push(`Link học online${o.truong ? ` (${o.truong})` : ''}: ${o.link}`, `Tài khoản: ${taiKhoanCccd(o.cccd)}`, o.matKhau ? `Mật khẩu: ${o.matKhau}` : 'Mật khẩu: trung tâm gửi riêng khi anh/chị đăng nhập lần đầu');
  return dong.join('\n');
}
