/**
 * Các địa chỉ /admin/<tên> KHÔNG phải trang Next.js (route handler trả tệp/trang in, hoặc trang công khai/đăng nhập cần tải trọn trang).
 * Liên kết tới những địa chỉ này dùng thẻ <a> thường; mọi trang còn lại chuyển trang tức thì bằng <Link>.
 */
const PLAIN = new Set(['phieu-thu', 'in-don', 'dang-xuat', 'tep-ho-so', 'dang-nhap', 'quen-mat-khau', 'dang-ky-hoc', 'xac-nhan-ly-thuyet', 'dang-ky-san-tho', 'dang-ky-sa-hinh', 'dang-ky-dat', 'dang-ky-ghep-ruoc', 'chon-tiep', 'sw.js', 'manifest.webmanifest']);

/** Địa chỉ này do trang Next.js xử lý (chuyển trang không cần tải lại)? Tổng quan (/admin) cũng là trang mới. */
export function isNativeHref(href: string): boolean {
  const m = /^\/admin(?:\/([a-z0-9_.-]+))?(?:\?([^#]*))?(?:#.*)?$/i.exec(href);
  return !!m && !PLAIN.has((m[1] ?? '').toLowerCase());
}
