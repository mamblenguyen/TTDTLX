import type { PickupRideInfo } from '../sessions/pickup-info';

/** Rước học viên văn phòng tỉnh (trang "Chờ xếp rước") vừa được ghép / đổi giờ đón / gỡ ghép: báo bên gửi tin W1 cho n8n mà không nối cứng module. */
export interface RuocEvent { hanhDong: 'da_xep' | 'da_sua' | 'da_huy'; info: PickupRideInfo }
let handler: ((e: RuocEvent) => void) | null = null;
export const onRuoc = (fn: ((e: RuocEvent) => void) | null) => { handler = fn; };
/** Lỗi bên nhận không ảnh hưởng việc xếp rước. */
export const emitRuoc = (e: RuocEvent) => { try { handler?.(e); } catch { /* bỏ qua */ } };
