import { publicUrl } from '@/lib/public-url';
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

/** Địa chỉ /admin/<tên> không có trang nào (đã bỏ hoặc gõ sai): về Tổng quan, giữ lại thông báo nếu có. */
export function GET(req: Request) {
  const q = new URL(req.url).searchParams, keep = new URLSearchParams();
  for (const k of ['msg', 'type']) if (q.get(k)) keep.set(k, q.get(k)!);
  return NextResponse.redirect(publicUrl(req, `/admin${keep.size ? `?${keep}` : ''}`), 303);
}
