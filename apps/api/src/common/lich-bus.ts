import { dbToDate } from './time';

/** Ảnh chụp một buổi học tại thời điểm xảy ra sự kiện (đủ để dựng tin xác nhận mà không phụ thuộc buổi còn tồn tại hay không). */
export interface SessSnap { id?: number; date: string; start: string; end: string; type: string; category: string | null; classId: number | null; teacherId: number | null; vehicleId: number | null; location: string; online: boolean; /** Điểm đến (tỉnh) của buổi DAT. */ diemDen?: string }
export type LichSuKien = 'dang_ky' | 'doi' | 'huy';
/** Học viên đăng ký / đổi / hủy buổi thành công. nguon: link (học viên chọn trên link), zalo (n8n gọi), nhan_vien (nhân viên trên web). */
/** khongBao: nhân viên chọn "Hủy, không báo học viên" (dọn hồ sơ thử, nhập nhầm): chỉ gỡ tin lịch cũ, không gửi tin xác nhận. */
export interface LichEvent { suKien: LichSuKien; studentIds: number[]; nguon: 'link' | 'zalo' | 'nhan_vien'; moi?: SessSnap; cu?: SessSnap; /** Đổi lịch lý thuyết: mọi buổi chưa diễn ra của lịch mới (moi = buổi gần nhất). */ moiDs?: SessSnap[]; /** Link học online của lịch lý thuyết mới. */ linkHoc?: string; khongBao?: boolean; /** doi_tuyen: buổi DAT chỉ đổi điểm đến (giờ học không đổi). */ lyDo?: 'doi_tuyen' }

let handler: ((e: LichEvent) => void) | null = null;
export const onLich = (fn: ((e: LichEvent) => void) | null) => { handler = fn; };
/** Báo cho bên quan tâm (tin xác nhận gửi n8n) mà không nối cứng module. Lỗi bên nhận không ảnh hưởng việc xếp lịch. */
export const emitLich = (e: LichEvent) => { try { handler?.(e); } catch { /* không để lỗi bên nhận ảnh hưởng lịch học */ } };
export const snapOf = (s: any): SessSnap => ({ id: s.id, date: s.date instanceof Date ? dbToDate(s.date) : String(s.date), start: s.startTime, end: s.endTime, type: s.type, category: s.category ?? null, classId: s.classId ?? null, teacherId: s.teacherId ?? null, vehicleId: s.vehicleId ?? null, location: s.location ?? '', online: String((s.data as any)?.mode ?? '') === 'online', ...(s.destination ? { diemDen: String(s.destination) } : {}) });
export const snapKey = (s: { date: string; start: string }) => `${s.date} ${s.start}`;
