import { isDate } from './time';

/** Nhân viên tạm dừng tin Zalo tự động của MỘT học viên (hồ sơ → khung "Tin Zalo"). Lưu ở student.data.tamDungTin. */
export interface TamDungTin { /** Dừng đến HẾT ngày này (YYYY-MM-DD); trống = đến khi nhân viên bật lại. */ den: string; lyDo: string; nguoi: string; luc: string }
export const TAM_DUNG_NHAN = 'Đang tạm dừng tin';

/** Đang tạm dừng trong ngày `today` thì trả thông tin; hết hạn hoặc không dừng thì null. */
export function tamDungCua(data: unknown, today: string): TamDungTin | null {
  const x = data && typeof data === 'object' ? (data as any).tamDungTin : null;
  if (!x || typeof x !== 'object') return null;
  const den = isDate(x.den) ? String(x.den) : '';
  if (den && den < today) return null;
  return { den, lyDo: String(x.lyDo ?? ''), nguoi: String(x.nguoi ?? ''), luc: String(x.luc ?? '') };
}
