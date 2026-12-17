/**
 * Hai giới hạn khi HỆ THỐNG tự chọn thầy và xe (link đăng ký, ứng dụng học viên, đề xuất xếp lịch).
 * Người sắp lịch xếp tay không bị chặn.
 */
import type { SlotLite } from './rules';

/** Giờ bắt đầu tính là "buổi tối" (buổi chiều kết thúc đúng 17:30 không bị tính). */
export const EVENING_FROM = '17:30';
/** Giáo viên có nhận dạy buổi tối không; chưa khai báo = có nhận (giữ như trước). */
export const teachesEvening = (data: unknown): boolean => (data as any)?.day_toi !== false;
/** Khung "không nhận" buổi tối của một ngày, để trộn vào lịch rảnh khi tự xếp. */
export const eveningOffSlot = (date: string): SlotLite => ({ slotType: 'unavailable', timeFrom: EVENING_FROM, timeTo: '23:59', dateFrom: date, dateTo: date, weekdays: null, status: 'approved' });

/** Loại số học viên đăng ký: chỉ phân biệt hạng B/B1 theo tên khóa học; không rõ thì null (không lọc). */
export type Gear = 'auto' | 'manual' | null;
export function studentGear(license: string | null | undefined, courseTitle: string | null | undefined): Gear {
  const l = String(license ?? '').trim().toUpperCase(), t = String(courseTitle ?? '').toLowerCase();
  if (l === 'B1') return 'auto';
  if (l !== 'B') return null;
  if (/số\s*tự\s*động/.test(t)) return 'auto';
  if (/số\s*sàn/.test(t)) return 'manual';
  return null;
}
/** Xe số tự động: đánh dấu trong "loại xe", hoặc xe đăng ký hạng B1 (hạng B1 chỉ lái số tự động). */
export const isAutomatic = (autoByType: boolean, licenseClass?: string | null): boolean => autoByType || String(licenseClass ?? '').trim().toUpperCase() === 'B1';
/**
 * Xe có hợp loại số không: học viên số tự động chỉ đi xe tự động; học viên số sàn chỉ đi xe số sàn,
 * trừ buổi DAT khi còn thiếu giờ "xe số tự động" bắt buộc (`needsAutoHours`).
 */
export function gearOk(gear: Gear, vehicleAuto: boolean, category = '', needsAutoHours = false): boolean {
  if (!gear) return true;
  if (gear === 'auto') return vehicleAuto;
  return !vehicleAuto || (category === 'duong_truong' && needsAutoHours);
}
