/** Nội dung gửi sang n8n sau khi học viên đăng ký sân thô qua link (xem n8n/n8n-hook.service.ts). Chỉ logic thuần, có test. */
export interface RegisteredBuoi { key: string; ok: boolean; official?: boolean; teacher?: string; vehicle?: string }
export interface N8nBody {
  ma_link: string; sdt: string; su_kien: 'dang_ky' | 'thu_nghiem'; /** Loại đăng ký: san_tho | sa_hinh | duong_truong (không gửi = sân thô như trước) */ loai?: string; trang_thai?: 'da_xep' | 'cho_duyet';
  cac_buoi: { ngay: string; buoi: 'sang' | 'chieu' | 'toi'; giao_vien: string; xe: string }[];
}
/** "Thầy Dũng" → "Dũng" (đúng cách họ ghi: tên ngắn, không có chữ "Thầy"). */
export const teacherShort = (name: string): string => String(name ?? '').replace(/^\s*(thầy|cô|thay)\s+/i, '').replace(/\s+/g, ' ').trim();
const PARTS = ['sang', 'chieu', 'toi'];

/**
 * ma_link = giá trị tham số `t` của đường dẫn đăng ký. Chỉ các buổi XẾP ĐƯỢC mới được gửi (buổi hết chỗ / lỗi thì không).
 * Không có buổi nào xếp được → trả null (không gọi n8n). trang_thai: "da_xep" khi buổi đã chính thức, "cho_duyet" khi còn chờ duyệt (thầy/xe là dự kiến).
 */
export function buildN8nBody(o: { token: string; phone?: string | null; results: RegisteredBuoi[]; includeStatus?: boolean; cat?: string }): N8nBody | null {
  const ok = o.results.filter((r) => r.ok).map((r) => { const [date, part] = String(r.key).split('|'); return { r, date, part }; }).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x.date) && PARTS.includes(x.part));
  if (!ok.length) return null;
  ok.sort((a, b) => a.date.localeCompare(b.date) || PARTS.indexOf(a.part) - PARTS.indexOf(b.part));
  const body: N8nBody = { ma_link: o.token, sdt: String(o.phone ?? '').trim(), su_kien: 'dang_ky', cac_buoi: ok.map(({ r, date, part }) => ({ ngay: date, buoi: part as 'sang' | 'chieu' | 'toi', giao_vien: teacherShort(r.teacher ?? ''), xe: String(r.vehicle ?? '').trim() })) };
  if (o.cat) body.loai = o.cat;
  if (o.includeStatus !== false) body.trang_thai = ok.every(({ r }) => r.official) ? 'da_xep' : 'cho_duyet';
  return body;
}

/** Địa chỉ webhook hợp lệ: https tới máy chủ công khai. Khi không phải production cho phép http://localhost / 127.0.0.1 (để thử). */
export function hookUrlError(raw: string, production = process.env.NODE_ENV === 'production'): string | null {
  let u: URL; try { u = new URL(String(raw ?? '').trim()); } catch { return 'Địa chỉ không hợp lệ.'; }
  if (u.username || u.password) return 'Địa chỉ không được chứa tên đăng nhập / mật khẩu.';
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  if (u.protocol === 'https:' && !local) return /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|0\.)/.test(u.hostname) ? 'Không dùng địa chỉ mạng nội bộ.' : null;
  if (!production && u.protocol === 'http:' && local) return null;
  return 'Chỉ nhận địa chỉ https tới máy chủ công khai.';
}
