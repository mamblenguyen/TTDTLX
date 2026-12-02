import { publicUrl } from '@/lib/public-url';
import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { getMe } from '@/lib/server-api';
import { isDate } from '@/lib/schedule';

export const dynamic = 'force-dynamic';

/** Xuất Excel lịch tổng theo khoảng ngày (tối đa 3 tháng): chuyển tiếp tệp từ API với phiên đăng nhập hiện tại. */
export async function GET(req: Request) {
  const back = (msg: string) => NextResponse.redirect(publicUrl(req, `/admin/lich-tong?msg=${encodeURIComponent(msg)}&type=error`), 303);
  if (!(await getMe())) return NextResponse.redirect(publicUrl(req, '/admin/dang-nhap'), 303);
  const q = new URL(req.url).searchParams, tu = q.get('tu') ?? '', den = q.get('den') ?? '';
  if (!isDate(tu) || !isDate(den) || tu > den) return back('Khoảng ngày xuất không hợp lệ.');
  if (Date.parse(den) - Date.parse(tu) > 92 * 864e5) return back('Chỉ xuất tối đa 3 tháng mỗi lần.');
  const res = await fetch(`${process.env.API_URL || 'http://localhost:4000'}/api/board/export.xlsx?from=${tu}&to=${den}`, { headers: { cookie: cookies().toString() }, cache: 'no-store' });
  if (!res.ok) return back(((await res.json().catch(() => ({}))) as { message?: string }).message || 'Không thể xuất Excel.');
  return new Response(await res.arrayBuffer(), { headers: { 'content-type': res.headers.get('content-type') || 'application/octet-stream', 'content-disposition': res.headers.get('content-disposition') || 'attachment; filename="lich-tong.xlsx"', 'cache-control': 'no-store' } });
}
