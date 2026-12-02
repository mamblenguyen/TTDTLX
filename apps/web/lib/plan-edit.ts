/** Chỉnh tay bản xem trước khi xếp lịch: đổi ngày một buổi (hoặc cả buổi nhóm) mà không trùng các buổi khác trong bản xem trước. Hàm thuần để kiểm thử. */

export interface EditRow {
  key: string; studentId: number; studentName?: string; category: string; date: string; start: string; end: string;
  teacherId: number; teacherName?: string; vehicleId: number; joinSessionId?: number; group?: string; seats?: number;
}

const mins = (t: string): number => { const [h, m] = String(t).split(':').map(Number); return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : -1; };
const overlap = (a: EditRow, b: EditRow): boolean => mins(a.start) < mins(b.end) && mins(b.start) < mins(a.end);

/** Các dòng cùng được đổi ngày với dòng `key`: cả buổi nhóm mới (cùng `group`) hoặc chỉ dòng đó. */
export function movingKeys(rows: EditRow[], key: string): string[] {
  const r = rows.find((x) => x.key === key);
  if (!r) return [];
  return r.group ? rows.filter((x) => x.group === r.group).map((x) => x.key) : [r.key];
}

/** Buổi ghép vào buổi sân thô đã có trong CSDL không đổi ngày ở đây được (đổi ở thẻ "Chọn lại ngày"). */
export const canMove = (r: EditRow): boolean => !r.joinSessionId;

/** Lý do không đổi sang `date` được, so với các dòng KHÁC trong bản xem trước (thầy/xe trùng giờ, học viên đã có buổi cùng ngày). Rỗng = được. */
export function clashes(rows: EditRow[], key: string, date: string): string[] {
  const moving = new Set(movingKeys(rows, key)), mine = rows.filter((r) => moving.has(r.key)), others = rows.filter((r) => !moving.has(r.key));
  const out: string[] = [];
  for (const m of mine) {
    const moved = { ...m, date };
    for (const o of others.filter((x) => x.date === date)) {
      if (m.teacherId && o.teacherId === m.teacherId && overlap(moved, o)) out.push(`Thầy ${o.teacherName ?? ''} đã có buổi ${o.start}–${o.end} trong bản xem trước ngày này.`.replace('Thầy Thầy', 'Thầy'));
      if (m.vehicleId && o.vehicleId === m.vehicleId && overlap(moved, o)) out.push(`Xe đã có buổi ${o.start}–${o.end} trong bản xem trước ngày này.`);
      if (o.studentId === m.studentId) out.push(`${m.studentName ?? 'Học viên'} đã có buổi khác trong bản xem trước ngày này (mỗi ngày tối đa một buổi).`);
    }
  }
  return [...new Set(out)];
}

/** Áp dụng đổi ngày cho dòng `key` (và cả buổi nhóm của nó). Không sửa mảng gốc. */
export function moveRows(rows: EditRow[], key: string, date: string): EditRow[] {
  const moving = new Set(movingKeys(rows, key));
  return rows.map((r) => (moving.has(r.key) ? { ...r, date } : r));
}

/** Các học viên cùng học một buổi nhóm mới với dòng `key` (để kiểm tra trùng lịch cho tất cả). */
export function groupStudents(rows: EditRow[], key: string): number[] {
  const moving = new Set(movingKeys(rows, key));
  return [...new Set(rows.filter((r) => moving.has(r.key)).map((r) => r.studentId))];
}
