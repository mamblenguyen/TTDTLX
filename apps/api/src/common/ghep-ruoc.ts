/**
 * Ghép rước khi học DAT (học viên đăng ký ở Cần Thơ): hàm thuần, không đụng CSDL.
 * Một "chuyến rước" là một buổi DAT ghép 2 người: học viên A đang lái thì xe chạy từ trung tâm tới điểm đón để đón học viên B.
 * Giờ đón = giờ bắt đầu buổi + thời gian xe từ trung tâm tới điểm đón. Kịp giờ = B tới điểm đón trước giờ đón (cộng phút dự phòng), trong bán kính tối đa.
 */
import { toMinutes } from './time';
import { TuKhoaTinh, normalizeTuKhoa } from './noi-o';

export interface GhepRuocCfg {
  /** Bật tính năng (API R1–R4 trả "chưa mở" khi tắt). */
  bat: boolean;
  /** Học viên ở xa điểm đón quá bấy nhiêu km (ước tính đường bộ) thì không gợi ý điểm đó. */
  banKinhKm: number;
  /** Phút dự phòng cộng thêm khi kiểm tra kịp giờ. */
  phutDuPhong: number;
  /** Tốc độ trung bình (km/h) để ước tính thời gian di chuyển; quãng dài hơn nguongXaKm dùng tocDoXa (liên tỉnh). */
  tocDo: number;
  tocDoXa: number;
  nguongXaKm: number;
  /** Đường bộ ≈ đường chim bay × hệ số này. */
  heSoDuong: number;
  /** Yêu cầu chờ quá bấy nhiêu giờ mà chưa xếp thì báo nhóm nhân viên. */
  gioCanhBao: number;
  /** Tọa độ nơi xe xuất phát (trung tâm). Chưa nhập thì giờ đón = giờ bắt đầu buổi. */
  trungTamLat: number | null;
  trungTamLng: number | null;
  /** Văn phòng tỉnh (nơi đăng ký ngoài Cần Thơ) hiện ở ô "Nơi đăng ký" trên hồ sơ học viên. */
  vanPhong: string[];
  /** Danh sách tỉnh để chọn điểm đến của buổi DAT và tỉnh của điểm đón; ghép rước chỉ ghép cùng tỉnh. */
  tinhDiemDen: string[];
  /** Buổi DAT / điểm đón chưa chọn tỉnh thì coi là tỉnh này. */
  diemDenMacDinh: string;
  /** Bảng từ khóa trong địa chỉ → tỉnh (gợi ý tỉnh nơi ở). */
  tuKhoaTinh: TuKhoaTinh[];
}
export const GHEP_RUOC_KEY = 'ghep_ruoc_dat';
export const GHEP_RUOC_DEFAULT: GhepRuocCfg = { bat: false, banKinhKm: 10, phutDuPhong: 10, tocDo: 30, tocDoXa: 40, nguongXaKm: 20, heSoDuong: 1.3, gioCanhBao: 24, trungTamLat: null, trungTamLng: null, vanPhong: ['Bến Tre', 'Trà Vinh', 'Rạch Giá'],
  tinhDiemDen: ['Cần Thơ', 'Vĩnh Long', 'Hậu Giang', 'Sóc Trăng', 'An Giang', 'Đồng Tháp', 'Kiên Giang', 'Bến Tre', 'Trà Vinh', 'Bạc Liêu', 'Cà Mau', 'Tiền Giang'], diemDenMacDinh: 'Cần Thơ', tuKhoaTinh: normalizeTuKhoa(undefined) };
const listOf = (v: unknown, def: string[]): string[] => (v === undefined ? [...def] : [...new Set((Array.isArray(v) ? v : String(v ?? '').split(/[\n,;]+/)).map((x: unknown) => String(x ?? '').replace(/\s+/g, ' ').trim().slice(0, 100)).filter(Boolean))].slice(0, 70) as string[]);

const num = (v: unknown, def: number, min: number, max: number) => { const n = Number(String(v ?? '').replace(',', '.')); return String(v ?? '').trim() !== '' && Number.isFinite(n) && n >= min && n <= max ? n : def; };
const coord = (v: unknown, min: number, max: number): number | null => { const n = Number(String(v ?? '').replace(',', '.')); return String(v ?? '').trim() !== '' && Number.isFinite(n) && n >= min && n <= max ? n : null; };
export function normalizeGhepRuoc(raw: unknown): GhepRuocCfg {
  const r: any = raw && typeof raw === 'object' ? raw : {}, d = GHEP_RUOC_DEFAULT;
  const lat = coord(r.trungTamLat, -90, 90), lng = coord(r.trungTamLng, -180, 180);
  return {
    bat: r.bat === true || r.bat === 'true' || r.bat === 1 || r.bat === '1' || r.bat === 'on',
    banKinhKm: num(r.banKinhKm, d.banKinhKm, 0.5, 200), phutDuPhong: Math.round(num(r.phutDuPhong, d.phutDuPhong, 0, 120)),
    tocDo: num(r.tocDo, d.tocDo, 5, 120), tocDoXa: num(r.tocDoXa, d.tocDoXa, 5, 120), nguongXaKm: num(r.nguongXaKm, d.nguongXaKm, 1, 500), heSoDuong: num(r.heSoDuong, d.heSoDuong, 1, 3),
    gioCanhBao: Math.round(num(r.gioCanhBao, d.gioCanhBao, 1, 720)),
    trungTamLat: lat !== null && lng !== null ? lat : null, trungTamLng: lat !== null && lng !== null ? lng : null,
    vanPhong: listOf(r.vanPhong, d.vanPhong).slice(0, 30), ...diemDen(r), tuKhoaTinh: normalizeTuKhoa(r.tuKhoaTinh),
  };
}

/** Danh sách tỉnh điểm đến + tỉnh mặc định (mặc định phải nằm trong danh sách; danh sách trống thì dùng mặc định gốc). */
function diemDen(r: any): { tinhDiemDen: string[]; diemDenMacDinh: string } {
  let list = listOf(r.tinhDiemDen, GHEP_RUOC_DEFAULT.tinhDiemDen); if (!list.length) list = [...GHEP_RUOC_DEFAULT.tinhDiemDen];
  const md = String(r.diemDenMacDinh ?? '').trim();
  return { tinhDiemDen: list, diemDenMacDinh: list.includes(md) ? md : list.includes(GHEP_RUOC_DEFAULT.diemDenMacDinh) ? GHEP_RUOC_DEFAULT.diemDenMacDinh : list[0] };
}
/** Tỉnh thực tế của buổi DAT / điểm đón (trống = tỉnh mặc định). */
export const tinhOf = (v: string | null | undefined, cfg: { diemDenMacDinh: string }): string => String(v ?? '').trim() || cfg.diemDenMacDinh;

export interface LatLng { lat: number; lng: number }
export const validLatLng = (lat: unknown, lng: unknown): LatLng | null => { const a = coord(lat, -90, 90), b = coord(lng, -180, 180); return a === null || b === null ? null : { lat: a, lng: b }; };

/** Đọc tọa độ từ chuỗi "10.03, 105.78" hoặc link Google Maps (…@10.03,105.78,17z / ?q=10.03,105.78 / !3d10.03!4d105.78). */
export function parseLatLng(input: unknown): LatLng | null {
  const s = decodeURIComponent(String(input ?? '').trim()).slice(0, 2000);
  if (!s) return null;
  const pats = [/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/, /@(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/, /[?&](?:q|query|ll|destination)=(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/, /^(-?\d+(?:\.\d+)?)\s*[,;]\s*(-?\d+(?:\.\d+)?)$/];
  for (const p of pats) { const m = p.exec(s); if (m) { const v = validLatLng(m[1], m[2]); if (v) return v; } }
  return null;
}

/** Khoảng cách đường chim bay (km). */
export function haversineKm(a: LatLng, b: LatLng): number {
  const R = 6371, rad = (x: number) => (x * Math.PI) / 180, dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
/** Quãng đường bộ ước tính (km, làm tròn 0,1). */
export const roadKm = (a: LatLng, b: LatLng, cfg: GhepRuocCfg): number => Math.round(haversineKm(a, b) * cfg.heSoDuong * 10) / 10;
/** Thời gian di chuyển ước tính (phút, làm tròn lên). */
export const travelMinutes = (km: number, cfg: GhepRuocCfg): number => (km <= 0 ? 0 : Math.ceil((km / (km > cfg.nguongXaKm ? cfg.tocDoXa : cfg.tocDo)) * 60));
export const hhmm = (min: number): string => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

/** Buổi phải còn ít nhất bấy nhiêu phút sau khi đón để hai người cùng học. */
export const PHUT_HOC_SAU_DON = 30;

/**
 * Giờ đón đề xuất của một buổi DAT tại một điểm đón: xe xuất phát từ trung tâm lúc bắt đầu buổi (A lái quãng đi đón),
 * tới điểm đón sau thời gian di chuyển (làm tròn lên 5 phút). null = buổi quá ngắn, đón xong không còn đủ PHUT_HOC_SAU_DON phút.
 */
export function pickupTimeFor(start: string, end: string, point: LatLng, cfg: GhepRuocCfg): { gioDon: string; phutXe: number; kmXe: number } | null {
  const s = toMinutes(start), e = toMinutes(end);
  const center = cfg.trungTamLat !== null && cfg.trungTamLng !== null ? { lat: cfg.trungTamLat, lng: cfg.trungTamLng } : null;
  const kmXe = center ? roadKm(center, point, cfg) : 0, phutXe = center ? travelMinutes(kmXe, cfg) : 0;
  const don = Math.ceil((s + phutXe) / 5) * 5;
  if (don + PHUT_HOC_SAU_DON > e) return null;
  return { gioDon: hhmm(don), phutXe, kmXe };
}

/**
 * Kịp giờ: học viên tới điểm đón trước giờ đón (tính từ lúc kiểm tra, cộng phút dự phòng) và điểm đón trong bán kính tối đa.
 * nowDate / nowMin: giờ Việt Nam lúc kiểm tra.
 */
export function kipGio(o: { ngay: string; gioDon: string; kmHocVien: number; nowDate: string; nowMin: number }, cfg: GhepRuocCfg): { kip: boolean; phutDi: number; lyDo: string } {
  const phutDi = travelMinutes(o.kmHocVien, cfg);
  if (o.kmHocVien > cfg.banKinhKm) return { kip: false, phutDi, lyDo: `Điểm đón cách quá ${cfg.banKinhKm} km.` };
  if (o.ngay < o.nowDate) return { kip: false, phutDi, lyDo: 'Buổi đã qua.' };
  if (o.ngay === o.nowDate && o.nowMin + phutDi + cfg.phutDuPhong > toMinutes(o.gioDon)) return { kip: false, phutDi, lyDo: `Không kịp tới điểm đón lúc ${o.gioDon}.` };
  return { kip: true, phutDi, lyDo: '' };
}

/** Mã ghép rước hiển thị (GR-000123) và mã chuyến n8n gửi lại khi chọn (gr-<buổi>-<điểm đón>). */
export const rideCode = (id: number): string => `GR-${String(id).padStart(6, '0')}`;
export const parseRideCode = (v: unknown): number => { const m = /^GR-?(\d{1,9})$/i.exec(String(v ?? '').trim()); return m ? Number(m[1]) : 0; };
export const tripCode = (sessionId: number, pointCode: string): string => `gr-${sessionId}-${pointCode.toLowerCase()}`;
export const parseTripCode = (v: unknown): { sessionId: number; pointCode: string } | null => { const m = /^gr-(\d{1,9})-([a-z0-9]{1,20})$/i.exec(String(v ?? '').trim()); return m ? { sessionId: Number(m[1]), pointCode: m[2].toUpperCase() } : null; };

export const RIDE_STATUS_LABEL: Record<string, string> = { cho: 'Chờ ghép rước', da_xep: 'Đã xếp', tu_choi: 'Học viên từ chối', huy: 'Đã hủy' };
export const KHUNG_RUOC: Record<string, (start: string) => boolean> = { sang: (s) => s < '12:00', chieu: (s) => s >= '12:00' && s < '17:00', toi: (s) => s >= '17:00' };
