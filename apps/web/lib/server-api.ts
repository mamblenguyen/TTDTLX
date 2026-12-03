import 'server-only';
import { cache } from 'react';
import { cookies, headers } from 'next/headers';
import { parseSetCookie } from './cookies';
import type { AuthStatus, Me } from '@/types/auth';
import type { BranchFilterData, Pending } from '@/types/shell';

const API = () => process.env.API_URL || 'http://localhost:4000';

export interface ApiResult<T> { status: number; data: T; setCookies: string[] }

/** Gọi API NestJS từ máy chủ Next, chuyển cookie phiên và địa chỉ IP thật của người dùng. */
export async function api<T = any>(path: string, init: { method?: string; body?: unknown } = {}): Promise<ApiResult<T>> {
  const h = headers(), ip = (h.get('x-forwarded-for') ?? h.get('x-real-ip') ?? '').split(',')[0].trim();
  const cookie = cookies().toString();
  const res = await fetch(`${API()}/api${path}`, {
    method: init.method ?? (init.body ? 'POST' : 'GET'),
    cache: 'no-store',
    headers: { ...(cookie ? { cookie } : {}), ...(ip ? { 'x-forwarded-for': ip } : {}), ...(init.body ? { 'content-type': 'application/json' } : {}) },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
  return { status: res.status, data: (await res.json().catch(() => ({}))) as T, setCookies: res.headers.getSetCookie?.() ?? [] };
}

/** Gửi biểu mẫu nhiều phần (có tệp) tới API. */
export async function apiForm<T = any>(path: string, form: FormData): Promise<ApiResult<T>> {
  const h = headers(), ip = (h.get('x-forwarded-for') ?? h.get('x-real-ip') ?? '').split(',')[0].trim(), cookie = cookies().toString();
  const res = await fetch(`${API()}/api${path}`, { method: 'POST', cache: 'no-store', headers: { ...(cookie ? { cookie } : {}), ...(ip ? { 'x-forwarded-for': ip } : {}) }, body: form });
  return { status: res.status, data: (await res.json().catch(() => ({}))) as T, setCookies: res.headers.getSetCookie?.() ?? [] };
}

/** Đặt lại các cookie mà API vừa cấp (phiên đăng nhập httpOnly) cho trình duyệt. */
export function applySetCookies(list: string[]) {
  const jar = cookies();
  for (const raw of list) {
    const c = parseSetCookie(raw);
    if (c) jar.set(c.name, c.value, { path: c.path ?? '/', httpOnly: c.httpOnly, secure: c.secure, sameSite: c.sameSite, maxAge: c.maxAge, expires: c.expires });
  }
}

export const getMe = cache(async (): Promise<Me | null> => {
  if (!cookies().toString()) return null;
  const r = await api<Me>('/auth/me').catch(() => null);
  return r && r.status === 200 ? r.data : null;
});

export async function getAuthStatus(): Promise<AuthStatus> {
  const r = await api<AuthStatus>('/auth/status').catch(() => null);
  return r && r.status === 200 ? r.data : { hasStaff: true };
}

/** Dữ liệu của khung trang: số đơn cần xử lý và bộ lọc chi nhánh (chỉ nhân viên). Lỗi mạng thì bỏ qua, không làm hỏng trang. */
export const getShellData = cache(async (me: Me): Promise<{ pending: Pending; branch?: BranchFilterData; unread: number }> => {
  const u = await api<{ count: number }>('/notices/unread-count').catch(() => null), unread = u && u.status === 200 ? Number(u.data.count) || 0 : 0;
  if (me.isStudent) return { pending: { total: 0 }, unread };
  const [p, b] = await Promise.all([api<Pending>('/dashboard/pending').catch(() => null), api<BranchFilterData>('/branches/filter').catch(() => null)]);
  return { pending: p && p.status === 200 ? p.data : { total: 0 }, branch: b && b.status === 200 ? b.data : undefined, unread };
});
