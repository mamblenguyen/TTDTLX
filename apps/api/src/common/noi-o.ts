/**
 * Tỉnh nơi ở của học viên và điểm đến buổi DAT (yêu cầu 29/12/2026): hàm thuần, không đụng CSDL.
 * `homeProvince` trên hồ sơ chỉ có giá trị khi nhân viên đã chọn hoặc xác nhận; chưa có thì dùng tạm tỉnh gợi ý từ địa chỉ theo bảng từ khóa.
 */
import { needsPickup, noPickup } from './pickup';

export const TINH_KHAC = 'Tỉnh khác (ngoài vùng)';
export interface TuKhoaTinh { tu: string; tinh: string }
export interface NoiOCfg { tinhDiemDen: string[]; diemDenMacDinh: string; tuKhoaTinh: TuKhoaTinh[] }

const T = (tinh: string, ds: string): TuKhoaTinh[] => [tinh, ...ds.split(',').map((x) => x.trim()).filter(Boolean)].map((tu) => ({ tu, tinh }));
/** Bảng mặc định (theo tên tỉnh trước 07/2025, là các tên đang dùng ở danh sách điểm đến). Trung tâm sửa ở Ghép rước DAT → Cài đặt. Bỏ các tên huyện trùng ở nhiều tỉnh (Châu Thành, Phú Tân…). */
export const TU_KHOA_TINH_DEFAULT: TuKhoaTinh[] = [
  ...T('Cần Thơ', 'Ninh Kiều, Cái Răng, Bình Thủy, Ô Môn, Thốt Nốt, Phong Điền, Cờ Đỏ, Thới Lai'),
  ...T('Vĩnh Long', 'Long Hồ, Mang Thít, Vũng Liêm, Tam Bình, Trà Ôn, Bình Minh'),
  ...T('Hậu Giang', 'Vị Thanh, Ngã Bảy, Phụng Hiệp, Vị Thủy, Long Mỹ, Châu Thành A'),
  ...T('Sóc Trăng', 'Kế Sách, Mỹ Tú, Mỹ Xuyên, Thạnh Trị, Vĩnh Châu, Trần Đề, Cù Lao Dung, Long Phú, Ngã Năm'),
  ...T('An Giang', 'Long Xuyên, Châu Đốc, Tân Châu, Châu Phú, Chợ Mới, Thoại Sơn, Tri Tôn, Tịnh Biên'),
  ...T('Đồng Tháp', 'Cao Lãnh, Sa Đéc, Hồng Ngự, Lấp Vò, Lai Vung, Tháp Mười, Tam Nông, Thanh Bình, Tân Hồng'),
  ...T('Kiên Giang', 'Rạch Giá, Hà Tiên, Phú Quốc, Giồng Riềng, Gò Quao, Hòn Đất, Kiên Lương, An Biên, An Minh, U Minh Thượng, Tân Hiệp, Giang Thành'),
  ...T('Bến Tre', 'Ba Tri, Giồng Trôm, Mỏ Cày, Chợ Lách, Thạnh Phú, Bình Đại'),
  ...T('Trà Vinh', 'Càng Long, Cầu Kè, Tiểu Cần, Cầu Ngang, Trà Cú, Duyên Hải'),
  ...T('Bạc Liêu', 'Giá Rai, Hồng Dân, Phước Long, Đông Hải'),
  ...T('Cà Mau', 'Năm Căn, Đầm Dơi, Cái Nước, Thới Bình, Trần Văn Thời, U Minh, Ngọc Hiển'),
  ...T('Tiền Giang', 'Mỹ Tho, Gò Công, Cai Lậy, Cái Bè, Chợ Gạo, Tân Phước'),
  ...['Long An', 'Tây Ninh', 'Hồ Chí Minh', 'TP HCM', 'TPHCM', 'Sài Gòn', 'Bình Dương', 'Đồng Nai', 'Bà Rịa', 'Vũng Tàu', 'Bình Phước', 'Bình Thuận', 'Lâm Đồng', 'Đắk Lắk', 'Gia Lai', 'Khánh Hòa', 'Đà Nẵng', 'Hà Nội'].map((tu) => ({ tu, tinh: TINH_KHAC })),
];
/** Tỉnh cũ → tỉnh mới sau sáp nhập 07/2025 (dùng khi danh sách điểm đến ghi theo tên mới, và để hiểu địa chỉ gõ lẫn tên cũ, tên mới). */
const SAP_NHAP: Record<string, string> = { 'Tiền Giang': 'Đồng Tháp', 'Bến Tre': 'Vĩnh Long', 'Trà Vinh': 'Vĩnh Long', 'Kiên Giang': 'An Giang', 'Sóc Trăng': 'Cần Thơ', 'Hậu Giang': 'Cần Thơ', 'Bạc Liêu': 'Cà Mau' };

export const chuanHoa = (v: unknown): string => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const cungTen = (a: string, b: string) => chuanHoa(a) === chuanHoa(b);

/** Đọc bảng từ khóa: mảng {tu, tinh} hoặc văn bản mỗi dòng "từ khóa = tỉnh". Chưa cấu hình thì dùng bảng mặc định. */
export function normalizeTuKhoa(raw: unknown): TuKhoaTinh[] {
  if (raw === undefined || raw === null) return TU_KHOA_TINH_DEFAULT.map((x) => ({ ...x }));
  const list: any[] = Array.isArray(raw) ? raw : String(raw).split(/\r?\n/).map((l) => { const i = l.indexOf('='); return i < 0 ? null : { tu: l.slice(0, i), tinh: l.slice(i + 1) }; });
  const seen = new Set<string>(), out: TuKhoaTinh[] = [];
  for (const x of list) {
    const tu = String(x?.tu ?? '').replace(/\s+/g, ' ').trim().slice(0, 100), k = chuanHoa(tu); let tinh = String(x?.tinh ?? '').replace(/\s+/g, ' ').trim().slice(0, 100);
    if (!k || !tinh || seen.has(k)) continue;
    if (/^tinh khac/.test(chuanHoa(tinh))) tinh = TINH_KHAC;
    seen.add(k); out.push({ tu, tinh }); if (out.length >= 1000) break;
  }
  return out;
}

/** Đưa một tên tỉnh về đúng tên trong danh sách điểm đến ('' = không có): cùng tên, hoặc tỉnh mới sau sáp nhập. */
export function trongDanhSach(tinh: string, cfg: Pick<NoiOCfg, 'tinhDiemDen'>): string {
  const t = String(tinh ?? '').trim(); if (!t) return '';
  const hit = (x: string) => cfg.tinhDiemDen.find((y) => cungTen(x, y)) ?? '';
  const cu = Object.keys(SAP_NHAP).find((k) => cungTen(k, t));
  return hit(t) || (cu ? hit(SAP_NHAP[cu]) : '');
}

/**
 * Gợi ý tỉnh nơi ở từ địa chỉ. Địa chỉ viết từ nhỏ tới lớn nên lấy từ khóa nằm SAU CÙNG (trùng chỗ thì từ dài hơn).
 * Nếu từ sau cùng là tên tỉnh mới mà trước đó có từ khóa thuộc tỉnh cũ đã nhập vào tỉnh đó thì lấy tỉnh cũ (chính xác hơn). '' = không gợi ý được.
 */
export function goiYTinh(diaChi: unknown, cfg: NoiOCfg): string {
  const s = ` ${chuanHoa(diaChi)} `; if (!s.trim()) return '';
  const hits: { a: number; z: number; tinh: string }[] = [];
  for (const k of cfg.tuKhoaTinh) {
    const w = ` ${chuanHoa(k.tu)} `; if (w.length < 4) continue;
    for (let i = s.indexOf(w); i >= 0; i = s.indexOf(w, i + 1)) hits.push({ a: i, z: i + w.length, tinh: k.tinh });
  }
  const top = hits.filter((h) => !hits.some((o) => o !== h && o.a <= h.a && o.z >= h.z && o.z - o.a > h.z - h.a)).sort((x, y) => y.z - x.z);   // bỏ từ nằm lọt trong từ dài hơn (U Minh ⊂ U Minh Thượng)
  if (!top.length) return '';
  const cu = top.slice(1).find((h) => cungTen(SAP_NHAP[h.tinh] ?? '', top[0].tinh)), pick = (cu ?? top[0]).tinh;
  return pick === TINH_KHAC ? TINH_KHAC : trongDanhSach(pick, cfg) || TINH_KHAC;
}

export interface HocVienNoiO { homeProvince?: string | null; address?: string | null; province?: string | null; data?: unknown }
export interface NoiO { /** Tỉnh đang dùng ('' = chưa biết). */ tinh: string; daXacNhan: boolean; goiY: string }
export function noiOCua(st: HocVienNoiO, cfg: NoiOCfg): NoiO {
  const chon = String(st.homeProvince ?? '').trim(), goiY = goiYTinh(st.address, cfg);
  return { tinh: chon || goiY, daXacNhan: !!chon, goiY };
}

/** Kiểm tra giá trị "Tỉnh nơi ở" gửi lên; trả tên đúng trong danh sách, hoặc null nếu không hợp lệ. `giu`: giá trị đang lưu (tỉnh đã bị gỡ khỏi danh sách vẫn giữ được). */
export function docTinhNoiO(v: unknown, cfg: NoiOCfg, giu?: string | null): string | null {
  const t = String(v ?? '').replace(/\s+/g, ' ').trim(); if (!t) return '';
  if (/^tinh khac/.test(chuanHoa(t))) return TINH_KHAC;
  return cfg.tinhDiemDen.find((x) => cungTen(x, t)) ?? (giu && giu === t ? giu : null);
}

export interface DiemDen { /** null = tỉnh mặc định (Cần Thơ). */ den: string | null; /** Nhân viên cần chọn điểm đến (học viên ở ngoài vùng). */ canChon: boolean }
/**
 * Điểm đến buổi DAT theo học viên (người thứ nhất của buổi):
 * văn phòng tỉnh → tỉnh của văn phòng (học DAT tại nơi đăng ký); Không rước → mặc định; Cần Thơ có rước → tỉnh nơi ở; ngoài vùng → mặc định + cần nhân viên chọn.
 */
export function diemDenCua(st: HocVienNoiO, cfg: NoiOCfg): DiemDen {
  const ve = (t: string): string | null => (!t || cungTen(t, cfg.diemDenMacDinh) ? null : t);
  if (needsPickup(st.province)) {
    const vp = String(st.province).trim(), qua = trongDanhSach(vp, cfg) || goiYTinh(vp, cfg);
    return { den: ve(qua && qua !== TINH_KHAC ? qua : vp), canChon: false };
  }
  if (noPickup(st.data)) return { den: null, canChon: false };
  const t = noiOCua(st, cfg).tinh;
  return t === TINH_KHAC ? { den: null, canChon: true } : { den: ve(t), canChon: false };
}

/** Câu "vị trí đón" cho thầy (tin nhắn, ghi chú sheet). */
export const viTriDonText = (st: { pickupSpot?: string | null; pickupLat?: unknown; pickupLng?: unknown }): string => String(st.pickupSpot ?? '').replace(/\s+/g, ' ').trim() || (st.pickupLat != null && st.pickupLng != null ? `vị trí gửi qua Zalo https://maps.google.com/?q=${Number(st.pickupLat)},${Number(st.pickupLng)}` : '');
export const HEN_CHO_DON = 'Thầy liên hệ học viên để hẹn chỗ đón';
