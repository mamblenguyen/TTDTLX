/** Định dạng hiển thị thống nhất (giờ Việt Nam, dd/mm/yyyy, số có dấu phẩy ngăn nghìn). */
export const numberFormat = (n: number, decimals = 0): string =>
  (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });

/** YYYY-MM-DD (hoặc YYYY-MM-DD hh:mm) → dd/mm/yyyy; rỗng nếu không hợp lệ. */
export const dmy = (d?: string | null): string => (d && /^\d{4}-\d{2}-\d{2}/.test(d) ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '');

const WEEKDAYS = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
export const weekdayOf = (d: string): string => WEEKDAYS[new Date(d + 'T12:00:00Z').getUTCDay()] ?? '';

/** Ngày giờ theo giờ Việt Nam, dạng dd/mm/yyyy HH:MM (từ chuỗi ISO); rỗng nếu không hợp lệ. */
export const dmyHmVN = (iso?: string | null): string => { const t = iso ? Date.parse(iso) : NaN; if (!Number.isFinite(t)) return ''; const v = new Date(t + 7 * 3600e3).toISOString(); return `${dmy(v)} ${v.slice(11, 16)}`; };

/** Ngày hôm nay theo giờ Việt Nam (YYYY-MM-DD). */
export const todayVN = (): string => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);

/** Tổng số rút gọn cho huy hiệu: 100 trở lên hiện 99+. */
export const badgeText = (n: number): string => (n > 99 ? '99+' : String(n));

/** Đổi mọi ngày YYYY-MM-DD trong một đoạn chữ sang dd/mm/yyyy (chuỗi do API trả về). */
export const vnDates = (text: string): string => text.replace(/(?<![\d-])(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])(?![\d-])/g, '$3/$2/$1');
