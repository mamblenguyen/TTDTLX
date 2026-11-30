import { NextResponse, type NextRequest } from 'next/server';

/**
 * Chuyển dần từng trang sang Next.js: với mỗi trang đã viết lại, chỉ phần "danh sách" (GET, không có ?action=…)
 * do trang mới xử lý. Mọi thao tác còn lại (xem/sửa/thêm/xóa, biểu mẫu POST cũ) vẫn do route cũ ở /admin/cu/… xử lý.
 * Server action của Next (có header next-action) luôn đi thẳng vào trang mới.
 */
const NATIVE_LIST = new Set(['hoc-vien']);

export function middleware(req: NextRequest) {
  const slug = req.nextUrl.pathname.replace(/^\/admin\//, '');
  if (!NATIVE_LIST.has(slug)) return NextResponse.next();
  if (req.headers.has('next-action')) return NextResponse.next();
  const action = req.nextUrl.searchParams.get('action');
  const nativeGet = req.method === 'GET' && (!action || action === 'danh-sach') && !req.nextUrl.searchParams.has('partial');
  if (nativeGet) return NextResponse.next();
  const url = req.nextUrl.clone();
  url.pathname = `/admin/cu/${slug}`;
  return NextResponse.rewrite(url);
}

export const config = { matcher: ['/admin/hoc-vien'] };
