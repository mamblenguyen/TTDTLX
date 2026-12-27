import { AsyncLocalStorage } from 'node:async_hooks';

/** Ngữ cảnh của request hiện tại (IP người dùng) để nhật ký thao tác ghi được địa chỉ mà không đổi chữ ký các hàm. */
/** Phạm vi chi nhánh của request: ids = null → không lọc; ids có thể chứa 0 (dữ liệu chưa gán = chi nhánh mặc định). current = chi nhánh gán cho bản ghi mới (0 = chưa cấu hình). allowed = chi nhánh người dùng được chọn khi nhập liệu (null = tất cả). */
export interface BranchScope { ids: number[] | null; current: number; allowed: number[] | null }
export interface RequestContext { ip: string | null; /** Thiết bị / trình duyệt thao tác (User-Agent, cắt gọn). */ ua?: string; /** Thay đổi dữ liệu phát sinh trong request, chờ gắn vào dòng nhật ký kế tiếp. */ changes?: import('./change-diff').RecordChange[]; branch?: BranchScope; cache?: Record<string, number[]>; /** Người thao tác (ghi vào lịch sử đổi lịch) */ actor?: string; /** Lịch vừa đổi: đối chiếu chuyến rước trước khi trả kết quả. */ pickupDirty?: boolean }
const store = new AsyncLocalStorage<RequestContext>();

/** IP thật: Next (tầng tin cậy) chuyển qua x-forwarded-for; gọi trực tiếp thì lấy địa chỉ kết nối. */
export function clientIpOf(headers: Record<string, unknown>, remote?: string | null): string | null {
  const fwd = String(headers['x-forwarded-for'] ?? '').split(',')[0].trim();
  const raw = fwd || String(remote ?? '').trim();
  const ip = raw.replace(/^::ffff:/, '');
  return /^[0-9a-fA-F:.]{2,45}$/.test(ip) ? ip : null;
}

export const requestContext = (req: any, _res: any, next: () => void) => store.run({ ip: clientIpOf(req.headers ?? {}, req.socket?.remoteAddress), ua: String(req.headers?.['user-agent'] ?? '').slice(0, 255) || undefined }, next);
export const currentIp = () => store.getStore()?.ip ?? null;

export const setBranchScope = (b: BranchScope) => { const st = store.getStore(); if (st) { st.branch = b; st.cache = {}; } };
export const getRequestContext = () => store.getStore();
/** Lấy (và xóa) các thay đổi dữ liệu đã ghi nhận trong request để đưa vào dòng nhật ký. */
export function takeChanges() { const st = store.getStore(); const c = st?.changes ?? []; if (st) st.changes = []; return c; }
export function recordChange(c: import('./change-diff').RecordChange) { const st = store.getStore(); if (!st) return; (st.changes ??= []); if (st.changes.length < 200) st.changes.push(c); }
export const currentUserAgent = () => store.getStore()?.ua ?? null;
/** Chạy `fn` không lọc chi nhánh (kiểm tra phải nhìn toàn hệ thống: trùng mã, trùng số hợp đồng…). */
export async function withoutBranchFilter<T>(fn: () => Promise<T>): Promise<T> {
  const st = store.getStore(); if (!st || !st.branch) return fn();
  const saved = st.branch; st.branch = { ...saved, ids: null };
  try { return await fn(); } finally { st.branch = saved; }
}

export const setActor = (name: string) => { const st = store.getStore(); if (st) st.actor = name; };
