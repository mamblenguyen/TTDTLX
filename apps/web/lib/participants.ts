/**
 * Danh sách học viên trong hộp thoại buổi học: tách người ĐANG trong buổi (luôn hiện, bỏ tick để bỏ ra)
 * và người CÓ THỂ THÊM (chỉ hiện khi bấm "Thêm học viên", lọc theo ô tìm).
 * Người đang trong buổi mà không còn trong danh sách học viên đang học (nghỉ, lưu trữ…) vẫn hiện để bỏ ra được.
 */
export interface RosterStudent { id: number; name: string }

export function splitParticipants<T extends RosterStudent>(all: T[], roster: T[], picked: string[], find: string): { selected: (T | (RosterStudent & { missing: true }))[]; others: T[] } {
  const byId = new Map(all.map((s) => [String(s.id), s]));
  const set = new Set(picked);
  const selected = picked.map((id) => byId.get(id) ?? { id: Number(id), name: `Học viên #${id}`, missing: true as const });
  const q = find.trim().toLowerCase();
  const others = roster.filter((s) => !set.has(String(s.id)) && (!q || s.name.toLowerCase().includes(q)));
  return { selected, others };
}
