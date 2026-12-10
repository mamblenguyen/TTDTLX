/**
 * Khi nhiều giáo viên cùng rảnh một khung giờ, sắp thứ tự gợi ý: buổi nhóm đã có (ghép) trước, rồi giáo viên ÍT buổi hơn quanh ngày đó,
 * hòa thì giáo viên có mã nhỏ hơn (kết quả ổn định). Học viên tự chọn giáo viên trong danh sách này.
 */
export interface PickCandidate { teacher: number; group?: boolean }

export function orderByLoad<T extends PickCandidate>(cands: T[], load: Map<number, number>): T[] {
  return [...cands].sort((a, b) => (b.group ? 1 : 0) - (a.group ? 1 : 0) || (load.get(a.teacher) ?? 0) - (load.get(b.teacher) ?? 0) || a.teacher - b.teacher);
}
