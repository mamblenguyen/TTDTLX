import { getRequestContext } from './request-context';

/**
 * Buổi học / học viên của buổi / đợt thi vừa đổi → đối chiếu lại các chuyến rước học viên tỉnh.
 * Trong request: đánh dấu, interceptor chạy đối chiếu một lần trước khi trả kết quả (kết quả đúng ngay trong request).
 * Ngoài request (việc nền): gom lại, chạy sau vài giây.
 */
let handler: (() => void) | null = null;
export const onPickupKick = (fn: (() => void) | null) => { handler = fn; };
export const kickPickup = () => {
  const ctx = getRequestContext();
  if (ctx) { ctx.pickupDirty = true; return; }
  try { handler?.(); } catch { /* không ảnh hưởng nghiệp vụ */ }
};
