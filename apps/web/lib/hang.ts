import { LICENSES } from './constants';

/** Đọc danh sách hạng từ chuỗi "B,C1;D" → mã hợp lệ, đúng thứ tự chuẩn, không trùng. Dùng được cả ở máy chủ lẫn trình duyệt. */
export const parseHang = (v: unknown): string[] => {
  const set = new Set((Array.isArray(v) ? v.join(',') : String(v ?? '')).toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean));
  return LICENSES.filter((h) => set.has(h));
};
