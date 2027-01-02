/** Nội dung học theo khóa – port của curriculum.php (clean_row, get, preset, save). */
import { HANG_OPTIONS } from './legal-student';

export const CURRICULUM_TYPES: [string, string, string][] = [
  ['ly_thuyet', 'Lý thuyết tại lớp', 'Lý thuyết'], ['ly_thuyet_online', 'Lý thuyết online (tự học)', ''], ['san_tho', 'Thực hành sân thô', 'Thực hành'], ['sa_hinh', 'Thực hành sa hình', 'Thực hành'], ['duong_truong', 'Thực hành đường trường (DAT)', 'Thực hành'],
  ['ban_dem', 'Chạy ban đêm', 'Thực hành'], ['xe_tu_dong', 'Xe số tự động', 'Thực hành'], ['xe_tai', 'Chạy xe tải', 'Thực hành'], ['cam_ung', 'Cảm ứng sa hình', 'Mô phỏng'],
  ['cam_ung_duong_truong', 'Cảm ứng đường trường', 'Mô phỏng'], ['thi_thu', 'Thực hành thi thử', 'Thực hành'], ['thi', 'Ngày thi', 'Thi'], ['khac', 'Khác', ''],
];
export const CURRICULUM_UNITS: [string, string][] = [['buoi', 'buổi'], ['gio', 'giờ'], ['km', 'km'], ['ngay', 'ngày']];
export interface Row { id: string; ten: string; loai: string; so_luong: number; toi_da: number; don_vi: string; gio_kem: number; ap_dung_tu: string[]; bat_buoc: boolean; ghi_chu: string }

const num = (v: unknown) => { const s = String(v ?? '').trim().replace(',', '.'); const n = Number(s); return s !== '' && Number.isFinite(n) && n >= 0 && n <= 100000 ? Math.round(n * 100) / 100 : 0; };
const rid = () => 'nd_' + Math.random().toString(36).slice(2, 10);

/** Chuẩn hóa 1 dòng (dùng chung cho lưu và đọc); trả null nếu không có tên. */
export function cleanRow(row: any): Row | null {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return null;
  const name = String(row.ten ?? '').replace(/<[^>]*>/g, '').trim();
  if (!name) return null;
  const fromRaw: string = Array.isArray(row.ap_dung_tu) ? row.ap_dung_tu.map(String).join(',') : String(row.ap_dung_tu ?? '');
  const from = fromRaw.toUpperCase().split(/[,;\s]+/u).filter((c) => HANG_OPTIONS.includes(c));
  const qty = num(row.so_luong), max = num(row.toi_da);
  const id = String(row.id ?? '').replace(/[^a-z0-9_]/g, '');
  return {
    id: id || rid(), ten: name.slice(0, 150), loai: CURRICULUM_TYPES.some(([k]) => k === row.loai) ? String(row.loai) : 'khac',
    so_luong: qty, toi_da: max > qty ? max : 0, don_vi: CURRICULUM_UNITS.some(([k]) => k === row.don_vi) ? String(row.don_vi) : 'buoi',
    gio_kem: num(row.gio_kem), ap_dung_tu: [...new Set(from)], bat_buoc: !!row.bat_buoc && row.bat_buoc !== '0', ghi_chu: String(row.ghi_chu ?? '').replace(/<[^>]*>/g, '').trim().slice(0, 300),
  };
}
export const getRows = (raw: unknown): Row[] => (Array.isArray(raw) ? raw : []).map(cleanRow).filter((r): r is Row => !!r);

/** Mẫu nội dung học theo hạng (thông tin trung tâm cung cấp 10/2026). */
export function presetRows(licenseIn: string, titleIn: string): Row[] {
  const license = String(licenseIn ?? '').trim().toUpperCase(), title = String(titleIn ?? '').toLowerCase();
  const r = (ten: string, loai: string, sl: number, dv: string, bb = true, ghi = '', toiDa = 0, gio = 0, tu: string[] = []) => ({ ten, loai, so_luong: sl, toi_da: toiDa, don_vi: dv, gio_kem: gio, ap_dung_tu: tu, bat_buoc: bb, ghi_chu: ghi });
  const rows: any[] = [];
  if (['A1', 'A'].includes(license)) {
    rows.push(r('Lý thuyết tại lớp', 'ly_thuyet', 1, 'buoi'), r('Thực hành thi thử', 'thi_thu', 1, 'buoi'), r('Ngày thi (lý thuyết + thực hành)', 'thi', 1, 'ngay'));
  } else if (['B', 'B1', 'C1'].includes(license)) {
    const auto = title.includes('tự động') || title.includes('std') || license === 'B1';
    rows.push(r('Lý thuyết tại lớp', 'ly_thuyet', 6, 'buoi'), r('Lý thuyết online', 'ly_thuyet_online', 120, 'gio', true, 'Học trên hệ thống online.'), r('Sân thô (làm quen)', 'san_tho', 4, 'buoi', true, 'Học đủ 4 buổi là đủ tiến độ; học thêm tới 6 buổi là tùy học viên. Mỗi buổi 1–1,5 giờ, 2–3 học viên.', 6), r('Thực hành sa hình', 'sa_hinh', 4, 'buoi', false, 'Không bắt buộc, từ 4 đến 6 buổi. Nhân viên báo và xếp lịch.', 6));
    if (license === 'C1') rows.push(r('Thực hành đường trường (DAT)', 'duong_truong', 825, 'km', true, 'Tổng 24 giờ, gồm 1,5 giờ ban đêm và 1 giờ xe số tự động.', 0, 24), r('Chạy ban đêm', 'ban_dem', 1.5, 'gio'), r('Xe số tự động', 'xe_tu_dong', 1, 'gio'));
    else if (auto) rows.push(r('Thực hành đường trường (DAT)', 'duong_truong', 710, 'km', true, 'B số tự động: tổng 12 giờ, gồm 2 giờ ban đêm.', 0, 12), r('Chạy ban đêm', 'ban_dem', 2, 'gio'));
    else rows.push(r('Thực hành đường trường (DAT)', 'duong_truong', 810, 'km', true, 'B số sàn (cơ khí): tổng 20 giờ, gồm 2 giờ ban đêm và 1 giờ xe số tự động.', 0, 20), r('Chạy ban đêm', 'ban_dem', 2, 'gio'), r('Xe số tự động', 'xe_tu_dong', 1, 'gio'));
    rows.push(r('Cảm ứng sa hình', 'cam_ung', 2, 'gio', true, 'Học trước khi thi tốt nghiệp.'));
  } else {
    const routes: Record<string, Record<string, number>> = { C: { B: 210, C1: 210 }, D2: { B: 328, C1: 210, C: 210 }, D: { C: 328, D2: 210 }, CE: { C: 210 } };
    rows.push(r('Lý thuyết tại lớp', 'ly_thuyet', 6, 'buoi'), r('Lý thuyết online', 'ly_thuyet_online', 120, 'gio', true, 'Học trên hệ thống online.'));
    for (const [from, km] of Object.entries(routes[license] ?? {})) rows.push(r('Thực hành đường trường (DAT)', 'duong_truong', km, 'km', true, `Nâng từ hạng ${from} lên ${license}.`, 0, 0, [from]));
    if (!routes[license]) rows.push(r('Thực hành đường trường (DAT)', 'duong_truong', 0, 'km', true, 'Nhập số km theo lộ trình nâng hạng.'));
    rows.push(r('Chạy ban đêm', 'ban_dem', 1, 'gio'));
    if (['D2', 'D'].includes(license)) rows.push(r('Chạy xe tải', 'xe_tai', 1, 'gio'));
    rows.push(r('Cảm ứng sa hình', 'cam_ung', 2, 'gio', true, 'Học trước khi thi tốt nghiệp.'));
  }
  return getRows(rows);
}

/** Dữ liệu form: `nd` là mảng hoặc đối tượng {0:{…}}; tối đa 100 dòng. */
export function rowsFromForm(nd: unknown): Row[] {
  const list = Array.isArray(nd) ? nd : nd && typeof nd === 'object' ? Object.values(nd as object) : [];
  return list.slice(0, 100).map(cleanRow).filter((r): r is Row => !!r);
}
