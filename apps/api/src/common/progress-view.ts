/** Hiển thị tiến độ (port của flow_item_percent / flow_item_text / trạng thái từng mục trong views/tien-do). */
import type { ProgressItem } from './progress';
import { flowNum } from './teacher-load';

const UNITS: Record<string, string> = { buoi: 'buổi', gio: 'giờ', km: 'km', ngay: 'ngày' };

export function itemPercent(p: ProgressItem): number {
  const need = Number(p.row.so_luong), parts: number[] = [];
  if (need > 0) parts.push(p.value / need);
  if (Number(p.row.gio_kem) > 0) parts.push(p.hours / Number(p.row.gio_kem));
  if (!parts.length) return p.ok ? 100 : 0;
  return Math.floor(Math.min(1, Math.max(0, Math.min(...parts))) * 100);
}
export function itemText(p: ProgressItem): string {
  let t = `${flowNum(p.value)}/${flowNum(Number(p.row.so_luong))} ${UNITS[p.row.don_vi] ?? p.row.don_vi}`;
  if (Number(p.row.gio_kem) > 0) t += ` · ${flowNum(p.hours)}/${flowNum(Number(p.row.gio_kem))} giờ`;
  return t;
}
/** Nhãn + màu trạng thái của một mục ở trang chi tiết. */
export function itemStatus(p: ProgressItem): [string, string] {
  if (!p.tracked) return ['gray', 'Ngoài lịch'];
  return p.ok ? ['green', 'Đủ'] : p.row.bat_buoc ? ['red', 'Chưa đủ'] : ['gray', 'Không bắt buộc'];
}
/** flow_progress_badge: số mục bắt buộc đã đủ / cần. */
export function mandatoryCount(items: ProgressItem[]) { let need = 0, done = 0; for (const p of items) if (p.row.bat_buoc) { need++; if (p.ok) done++; } return { need, done }; }
export const findItem = (items: ProgressItem[], loai: string) => items.find((p) => p.row.loai === loai) ?? null;
