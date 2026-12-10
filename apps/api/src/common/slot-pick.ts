/**
 * Khi nhiều giáo viên cùng rảnh một khung giờ, chọn người ít buổi nhất quanh ngày đó để việc tự xếp không dồn vào một thầy
 * (trước đây luôn lấy thầy đứng đầu bảng chữ cái). Buổi nhóm đã có (ghép) luôn được ưu tiên; hòa thì lấy giáo viên có mã nhỏ hơn cho kết quả ổn định.
 */
export interface PickCandidate { teacher: number; group?: boolean }

export function pickLeastLoaded<T extends PickCandidate>(cands: T[], load: Map<number, number>): T | undefined {
  let best: T | undefined;
  for (const c of cands) {
    if (!best) { best = c; continue; }
    if (!!c.group !== !!best.group) { if (c.group) best = c; continue; }
    const lc = load.get(c.teacher) ?? 0, lb = load.get(best.teacher) ?? 0;
    if (lc < lb || (lc === lb && c.teacher < best.teacher)) best = c;
  }
  return best;
}
