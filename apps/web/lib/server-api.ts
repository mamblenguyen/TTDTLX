import 'server-only';
import { cookies, headers } from 'next/headers';
import { parseSetCookie } from './cookies';
import type { AuthStatus, Me } from '@/types/auth';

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

/** Đặt lại các cookie mà API vừa cấp (phiên đăng nhập httpOnly) cho trình duyệt. */
export function applySetCookies(list: string[]) {
  const jar = cookies();
  for (const raw of list) {
    const c = parseSetCookie(raw);
    if (c) jar.set(c.name, c.value, { path: c.path ?? '/', httpOnly: c.httpOnly, secure: c.secure, sameSite: c.sameSite, maxAge: c.maxAge, expires: c.expires });
  }
}

export async function getMe(): Promise<Me | null> {
  if (!cookies().toString()) return null;
  const r = await api<Me>('/auth/me').catch(() => null);
  return r && r.status === 200 ? r.data : null;
}

export async function getAuthStatus(): Promise<AuthStatus> {
  const r = await api<AuthStatus>('/auth/status').catch(() => null);
  return r && r.status === 200 ? r.data : { hasStaff: true };
}
