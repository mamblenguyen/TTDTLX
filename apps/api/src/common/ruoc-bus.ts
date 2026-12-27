import type { PickupRideInfo } from '../sessions/pickup-info';
import type { PickupKind } from './pickup';

/** Câu hỏi "về hôm sau" khi chặng về không có chuyến trong ngày học. */
export interface RuocHoi { returnId: number; diId: number; studentId: number; kind: PickupKind; sourceId: number; ngayHoc: string; batDau: string; ketThuc: string; /** Buổi học hôm sau ('' = không có): nên ở lại, về hôm sau. */ homSauCoHoc: string }
/**
 * Rước học viên văn phòng tỉnh (trang "Chờ xếp rước") vừa được ghép / đổi giờ đón / gỡ ghép, hoặc cần hỏi về hôm sau: báo bên gửi tin W1 cho n8n mà không nối cứng module.
 * `delayMs`: gửi chậm (W1 hủy rước do đổi / hủy buổi phải tới sau tin xác nhận đổi buổi).
 */
export interface RuocEvent { hanhDong: 'da_xep' | 'da_sua' | 'da_huy' | 'hoi'; info?: PickupRideInfo; hoi?: RuocHoi; delayMs?: number }
let handler: ((e: RuocEvent) => void) | null = null;
export const onRuoc = (fn: ((e: RuocEvent) => void) | null) => { handler = fn; };
/** Lỗi bên nhận không ảnh hưởng việc xếp rước. */
export const emitRuoc = (e: RuocEvent) => { try { handler?.(e); } catch { /* bỏ qua */ } };
