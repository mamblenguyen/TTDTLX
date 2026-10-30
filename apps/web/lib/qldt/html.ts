/** Tiện ích dựng HTML phía máy chủ – tương đương các hàm esc_*, add_query_arg, daotaolaixe_qldt_vn_dates_html của bản WordPress. */

/** esc_html / esc_attr của WordPress. */
export const esc = (s: unknown): string => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');

/** daotaolaixe_qldt_url(): '/admin' hoặc '/admin/<slug>' kèm tham số. */
export function url(page = 'dashboard', args: Record<string, string | number | boolean | null | undefined> = {}): string {
  const base = '/admin' + ('dashboard' === page ? '' : '/' + page.toLowerCase().replace(/[^a-z0-9_-]/g, ''));
  // như add_query_arg: giữ giá trị rỗng, bỏ null/undefined
  const qs = Object.entries(args).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`).join('&');
  return qs ? `${base}?${qs}` : base;
}

/**
 * Đổi YYYY-MM-DD (kể cả trong YYYY-MM-DD HH:MM:SS) trong VĂN BẢN hiển thị thành dd/mm/yyyy.
 * Không đụng vào thuộc tính (value của ô ngày cần ISO), script, style, textarea, pre, code, title.
 * Port nguyên văn từ localization.php.
 */
export function vnDatesHtml(html: string): string {
  if (!html) return html;
  const convert = (text: string) => text.replace(/(?<![\d\-/])(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])(?![\d-])/g, (_m, y, mo, d) => `${d}/${mo}/${y}`);
  return html.replace(/(<(script|style|textarea|pre|code|title)\b.*?<\/\2>)|>([^<]+)(?=<)/gis, (m, whole, _tag, text) => (whole ? m : '>' + convert(text)));
}

/** number_format() của PHP với dấu phẩy ngăn nghìn. */
export const numberFormat = (n: number, decimals = 0): string => (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });

/** Ngày YYYY-MM-DD → dd/mm/yyyy (như date('d/m/Y', strtotime())). Rỗng nếu không hợp lệ. */
export const dmy = (d?: string | null): string => (d && /^\d{4}-\d{2}-\d{2}/.test(d) ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '');

export const jsonAttr = (v: unknown): string => esc(JSON.stringify(v));
