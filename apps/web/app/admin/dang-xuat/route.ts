import { publicUrl } from '@/lib/public-url';
import { NextResponse } from 'next/server';
import { api, applySetCookies } from '@/lib/server-api';

export const dynamic = 'force-dynamic';

/** Đăng xuất: API xóa cookie phiên, rồi về trang đăng nhập. */
export async function GET(req: Request) {
  const r = await api('/auth/logout', { method: 'POST', body: {} }).catch(() => null);
  if (r) applySetCookies(r.setCookies);
  const res = NextResponse.redirect(publicUrl(req, '/admin/dang-nhap'), 303);
  res.headers.set('cache-control', 'no-store');
  return res;
}
