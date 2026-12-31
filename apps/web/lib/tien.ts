/** Số tiền dạng chữ số trần ("15000000"): bỏ mọi ký tự khác; giá trị có phần lẻ từ dữ liệu cũ ("15000000.00") được làm tròn. */
export function soTien(v: unknown): string {
  const s = String(v ?? '').trim();
  if (/^\d+\.\d{1,2}$/.test(s)) return String(Math.round(Number(s)));
  return s.replace(/\D+/g, '').replace(/^0+(?=\d)/, '').slice(0, 13);
}
/** "15000000" → "15.000.000". */
export const chamTien = (raw: string): string => raw.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
/** Đọc nhanh để tránh nhập thừa/thiếu số 0: "15 triệu đồng", "1 tỷ 250 triệu đồng", "7 triệu 500 nghìn đồng". */
export function docTien(raw: string): string {
  const n = Number(raw); if (!raw || !n) return '';
  const ty = Math.floor(n / 1e9), tr = Math.floor((n % 1e9) / 1e6), ng = Math.floor((n % 1e6) / 1e3), le = n % 1e3;
  return [ty ? `${chamTien(String(ty))} tỷ` : '', tr ? `${tr} triệu` : '', ng ? `${ng} nghìn` : '', le ? String(le) : ''].filter(Boolean).join(' ') + ' đồng';
}
