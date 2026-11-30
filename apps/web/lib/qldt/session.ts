/** Phiên làm việc, gọi API và quyền – phía máy chủ Next (route handler /admin). */
import { randomBytes } from 'crypto';
import { MODULE_PAGES, SCHEDULER_PAGES } from '../menu-data';

export interface Me {
  id: number; name: string; username: string; role: 'admin' | 'giao_vien' | 'sap_lich' | 'hoc_vien'; superAdmin: boolean; isStudent: boolean;
  access: string[]; csrf: string; schedulerPages?: string[];
}
export interface Ctx { req: Request; q: URLSearchParams; me: Me | null; cookie: string; siteName: string; /** flow_pending_counts của người đang xem (menu + thẻ Đơn cần xử lý) */ pending?: any; /** Bộ lọc chi nhánh trên thanh menu (chỉ hiện khi có từ 2 chi nhánh) */ branchFilter?: { show: boolean; branches: { id: number; name: string }[]; selected: number[] } }
export interface ApiResult<T = any> { status: number; data: T; setCookies: string[] }

const API = () => process.env.API_URL || 'http://localhost:4000';
export const siteName = () => process.env.SITE_NAME || 'Trung tâm đào tạo lái xe';

export async function callApi<T = any>(cookie: string, path: string, init: { method?: string; body?: unknown; query?: Record<string, string | undefined>; ip?: string } = {}): Promise<ApiResult<T>> {
  const entries = init.query ? Object.entries(init.query).filter(([, v]) => v !== undefined && v !== '') as [string, string][] : [];
  const qs = entries.length ? '?' + new URLSearchParams(entries).toString() : '';
  const res = await fetch(`${API()}/api${path}${qs}`, {
    method: init.method || (init.body ? 'POST' : 'GET'),
    headers: { ...(cookie ? { cookie } : {}), ...(init.ip ? { 'x-forwarded-for': init.ip } : {}), ...(init.body ? { 'content-type': 'application/json' } : {}) },
    body: init.body ? JSON.stringify(init.body) : undefined, cache: 'no-store',
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data: data as T, setCookies: res.headers.getSetCookie?.() ?? [] };
}

/** Gửi multipart (biểu mẫu có tệp) tới API, giữ nguyên các trường và tệp của trình duyệt. */
export async function callApiForm<T = any>(cookie: string, path: string, form: FormData, ip?: string): Promise<ApiResult<T>> {
  const res = await fetch(`${API()}/api${path}`, { method: 'POST', headers: { ...(cookie ? { cookie } : {}), ...(ip ? { 'x-forwarded-for': ip } : {}) }, body: form, cache: 'no-store' });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data: data as T, setCookies: res.headers.getSetCookie?.() ?? [] };
}

/** IP người dùng thật (Next đứng sau proxy): chuyển cho API ghi nhật ký. */
export const clientIp = (req: Request) => (req.headers.get('x-forwarded-for') ?? req.headers.get('x-real-ip') ?? '').split(',')[0].trim() || undefined;

export async function makeCtx(req: Request): Promise<Ctx> {
  const cookie = req.headers.get('cookie') ?? '';
  const q = new URL(req.url).searchParams;
  const r = cookie ? await callApi<Me>(cookie, '/auth/me', { ip: clientIp(req) }).catch(() => null) : null;
  const me = r && r.status === 200 ? r.data : null;
  const pending = me && !me.isStudent ? await callApi(cookie, '/dashboard/pending').then((x) => (x.status === 200 ? x.data : undefined)).catch(() => undefined) : undefined;
  const branchFilter = me && !me.isStudent ? await callApi(cookie, '/branches/filter').then((x) => (x.status === 200 ? x.data : undefined)).catch(() => undefined) : undefined;
  return { req, q, cookie, siteName: siteName(), me, pending, branchFilter };
}

export const api = <T = any>(c: Ctx, path: string, init: Parameters<typeof callApi>[2] = {}) => callApi<T>(c.cookie, path, { ip: clientIp(c.req), ...init });
export const apiForm = <T = any>(c: Ctx, path: string, form: FormData) => callApiForm<T>(c.cookie, path, form, clientIp(c.req));
export const newToken = () => randomBytes(16).toString('hex');

/* ----- vai trò / quyền (auth.php) ----- */
export const isStudent = (m: Me | null) => !!m && m.role === 'hoc_vien';
export const isAdmin = (m: Me | null) => !!m && m.role === 'admin';
export const isScheduler = (m: Me | null) => !!m && m.role === 'sap_lich';
export const isOffice = (m: Me | null) => isAdmin(m) || isScheduler(m);
export const isSuperAdmin = (m: Me | null) => !!m && m.role === 'admin' && m.superAdmin;
/** daotaolaixe_qldt_co_quyen_module(): Sắp lịch theo danh sách trang; còn lại theo `access` do API tính. */
export function coQuyenModule(m: Me | null, slug: string): boolean {
  if (!m || isStudent(m)) return false;
  if (isScheduler(m)) return (m.schedulerPages ?? SCHEDULER_PAGES).includes(slug);
  return m.access.includes(slug);
}
export const needsModule = (slug: string) => MODULE_PAGES.includes(slug);

/** Gọi API và trả nguyên phản hồi nhị phân (tải tệp: CSV, Excel, sao lưu) kèm tiêu đề tải xuống. */
export async function apiFile(c: Ctx, path: string): Promise<Response> {
  const res = await fetch(`${API()}/api${path}`, { headers: { cookie: c.cookie }, cache: 'no-store' });
  if (!res.ok) return new Response(JSON.stringify(await res.json().catch(() => ({}))), { status: res.status, headers: { 'content-type': 'application/json' } });
  return new Response(await res.arrayBuffer(), { headers: { 'content-type': res.headers.get('content-type') || 'application/octet-stream', 'content-disposition': res.headers.get('content-disposition') || 'attachment', 'cache-control': 'no-store' } });
}
