/** Mô tả dễ hiểu một lần đổi lịch của buổi học (dùng cho lịch, Tổng quan của Sắp lịch/Giáo viên/Học viên). */
const WD = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
export interface ChangeEntry { at: string; from: { ngay?: string | null; gio_bat_dau?: string; gio_ket_thuc?: string; giao_vien_id?: number; xe_id?: number }; to: ChangeEntry['from']; by?: string; reason?: string }

const dayText = (d?: string | null) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? `${WD[new Date(d + 'T12:00:00Z').getUTCDay()]} ${d.slice(8, 10)}/${d.slice(5, 7)}` : '—');
const slot = (x: ChangeEntry['from']) => `${dayText(x.ngay)} · ${x.gio_bat_dau || '--'}–${x.gio_ket_thuc || '--'}`;
export const vnStamp = (iso: string) => { const t = Date.parse(iso); if (!Number.isFinite(t)) return ''; const x = new Date(t + 7 * 3600e3).toISOString(); return `${x.slice(8, 10)}/${x.slice(5, 7)} ${x.slice(11, 16)}`; };

/** Các thay đổi cụ thể: thời gian, giáo viên, xe — chỉ liệt kê phần thực sự đổi. */
export function changeParts(e: ChangeEntry, teachers: Map<number, string>, vehicles: Map<number, string>): string[] {
  const parts: string[] = [];
  if (e.from.ngay !== e.to.ngay || e.from.gio_bat_dau !== e.to.gio_bat_dau || e.from.gio_ket_thuc !== e.to.gio_ket_thuc) parts.push(`Giờ: ${slot(e.from)}  →  ${slot(e.to)}`);
  if ((e.from.giao_vien_id ?? 0) !== (e.to.giao_vien_id ?? 0)) parts.push(`Giáo viên: ${teachers.get(e.from.giao_vien_id ?? 0) || '—'}  →  ${teachers.get(e.to.giao_vien_id ?? 0) || '—'}`);
  if ((e.from.xe_id ?? 0) !== (e.to.xe_id ?? 0)) parts.push(`Xe: ${vehicles.get(e.from.xe_id ?? 0) || '—'}  →  ${vehicles.get(e.to.xe_id ?? 0) || '—'}`);
  return parts;
}

/** Lần đổi gần nhất còn "mới" (mặc định 14 ngày) của một buổi, hoặc null. */
export function recentChange(history: unknown, days = 14, now = Date.now()): ChangeEntry | null {
  const h = Array.isArray(history) ? (history as any[]) : [];
  for (let i = h.length - 1; i >= 0; i--) { const e = h[i]; if (e?.at && e.from && e.to) return now - Date.parse(e.at) <= days * 864e5 ? (e as ChangeEntry) : null; }
  return null;
}

/** "Thứ Năm 26/11/2026" (đủ năm) — dùng trong tin nhắn gửi học viên. */
export const dayFull = (d?: string | null) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? `${WD[new Date(d + 'T12:00:00Z').getUTCDay()]} ${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '');
