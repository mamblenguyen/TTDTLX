import type { SlotLite } from './rules';
import { gocSlots } from './sheet-goc';

/** Các khung giờ thầy đang BẬN theo Google Sheet (ô có buổi/ghi chú khác: DAT, KDC, cảm ứng, trực thi…). Chỉ là ràng buộc MỀM cho việc TỰ XẾP: không tạo buổi nào, không chặn việc xếp tay. */
export interface BusyItem { teacherId: number; teacher: string; date: string; from: string; to: string; text: string }
let all: BusyItem[] = [];
let by = new Map<string, BusyItem[]>();
export function setSheetBusy(items: BusyItem[]): void {
  all = items; by = new Map();
  for (const i of items) { const k = `${i.teacherId}|${i.date}`; (by.get(k) ?? by.set(k, []).get(k)!).push(i); }
}
export const getSheetBusy = (): BusyItem[] => all;
/** Dạng khung nghỉ ảo (đã duyệt) để dùng chung với availabilityErrors; đánh dấu busy để báo đúng lý do. */
export const sheetBusySlots = (teacherId: number, date: string): SlotLite[] =>
  (by.get(`${teacherId}|${date}`) ?? []).map((b) => ({ slotType: 'unavailable', timeFrom: b.from, timeTo: b.to, dateFrom: date, dateTo: date, status: 'approved', busy: true } as SlotLite)).concat(gocSlots(teacherId, date));   // + lịch làm việc chung (chỉ đọc), nếu bật
