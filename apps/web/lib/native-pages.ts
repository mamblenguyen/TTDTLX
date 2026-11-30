/**
 * Các trang đã viết lại bằng Next.js → các giá trị ?action= do trang mới tự xử lý (còn lại về bản cũ qua middleware).
 * 'danh-sach' (hoặc không có action) luôn là của trang mới. Dùng chung cho middleware và liên kết (AppLink).
 * Khi chuyển thêm một trang: thêm vào đây và vào `matcher` của middleware.ts.
 */
export const NATIVE: Record<string, string[]> = {
  'hoc-vien': ['xem', 'them', 'sua'], 'lop-hoc': ['them', 'sua'], 'ghi-danh': [], 'giao-vien-nghiep-vu': [], 'tien-do': ['xem'],
  'sat-hach': ['them-dot', 'ket-qua'], 'xin-nghi': [], 'thong-bao': [], 'nhat-ky': [], 'ho-so-so': ['add', 'edit'], 'yeu-cau': [], 'cai-dat': [], 'nhan-vien': ['them', 'sua', 'xem'],
  'lich-nghiep-vu': [], 'hoc-phi': ['thu-tien', 'xoa-phieu', 'bien-lai'], 'chi-nhanh': ['them', 'sua'], 'bao-zalo': [], 'viec-hom-nay': [], 'cai-dat-giay-to': [], 'cai-dat-ly-thuyet': [], 'duyet-ly-thuyet': [], 'xe-tap-lai': ['them', 'sua'], 'san-tho': [], 'nhap-hoc-vien': [], 'lich-tong': [], 'lich-hoc': ['them', 'sua'], 'thanh-toan': [], 'gio-day': [], 'dang-ky-lich': [], 'xep-thuc-hanh': [], 'noi-dung-website': ['course-add', 'course-edit'], 'lich-ca-nhan': [], 'ly-thuyet': [], 'tro-giup': [], 'cong-cu': [], 'dat-lai-du-lieu': [], 'chi-phi-xe': [], 'bao-duong-xe': [], 'bao-cao': [], 'bao-cao-quan-tri': [],
};

/** Tham số làm một yêu cầu thuộc về bản cũ dù trang đã chuyển (vd. điểm danh một buổi: ?session_id=…). */
export const LEGACY_PARAMS: Record<string, string[]> = {};

/** Yêu cầu GET tới /admin/<slug>?<query> do trang Next.js xử lý? */
export function isNativeRequest(slug: string, params: URLSearchParams): boolean {
  if (!(slug in NATIVE)) return false;
  if ((LEGACY_PARAMS[slug] ?? []).some((p) => params.has(p))) return false;
  const action = params.get('action');
  // /lich-hoc trơn (không ?bang=1, không action) là lối chuyển tới Lịch cá nhân của bản cũ
  if (slug === 'lich-hoc' && !action && !params.has('bang')) return false;
  return (!action || action === 'danh-sach' || NATIVE[slug].includes(action)) && !params.has('partial');
}

/** Địa chỉ này do trang Next.js xử lý (chuyển trang không cần tải lại)? Tổng quan (/admin) cũng là trang mới. */
export function isNativeHref(href: string): boolean {
  const m = /^\/admin(?:\/([a-z0-9_-]+))?(?:\?([^#]*))?(?:#.*)?$/i.exec(href);
  if (!m) return false;
  const slug = (m[1] ?? '').toLowerCase();
  return !slug || isNativeRequest(slug, new URLSearchParams(m[2] ?? ''));
}
