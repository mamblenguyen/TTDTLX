/** Địa chỉ trang quản lý: /admin hoặc /admin/<trang>, kèm tham số (bỏ null/undefined, giữ giá trị rỗng). */
export function adminUrl(page = 'dashboard', args: Record<string, string | number | boolean | null | undefined> = {}): string {
  const base = '/admin' + (page === 'dashboard' ? '' : '/' + page.toLowerCase().replace(/[^a-z0-9_-]/g, ''));
  const qs = Object.entries(args).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`).join('&');
  return qs ? `${base}?${qs}` : base;
}

/** Tên trang (slug) từ đường dẫn hiện tại: /admin → dashboard, /admin/hoc-vien → hoc-vien. */
export function slugOf(pathname: string): string {
  const m = /^\/admin(?:\/([^/?#]+))?/.exec(pathname);
  return m?.[1] ? m[1].toLowerCase() : 'dashboard';
}
