import { NextResponse, type NextRequest } from 'next/server';

/**
 * Chuyển dần từng trang sang Next.js: với mỗi trang đã viết lại, chỉ phần "danh sách" (GET, không có ?action=…)
 * do trang mới xử lý. Mọi thao tác còn lại (xem/sửa/thêm/xóa, biểu mẫu POST cũ) vẫn do route cũ ở /admin/cu/… xử lý.
 * Server action của Next (có header next-action) luôn đi thẳng vào trang mới.
 */
/** Trang đã chuyển → các giá trị ?action= do trang mới tự xử lý (còn lại về bản cũ). 'danh-sach' luôn là của trang mới. */
const NATIVE: Record<string, string[]> = { 'hoc-vien': [], 'lop-hoc': ['them', 'sua'], 'ghi-danh': [], 'giao-vien-nghiep-vu': [], 'tien-do': ['xem'], 'sat-hach': ['them-dot', 'ket-qua'], 'xin-nghi': [], 'thong-bao': [], 'nhat-ky': [], 'ho-so-so': ['add', 'edit'] };

export function middleware(req: NextRequest) {
  const slug = req.nextUrl.pathname.replace(/^\/admin\//, '');
  if (!(slug in NATIVE)) return NextResponse.next();
  if (req.headers.has('next-action')) return NextResponse.next();
  const action = req.nextUrl.searchParams.get('action');
  const nativeGet = req.method === 'GET' && (!action || action === 'danh-sach' || NATIVE[slug].includes(action)) && !req.nextUrl.searchParams.has('partial');
  if (nativeGet) return NextResponse.next();
  const url = req.nextUrl.clone();
  url.pathname = `/admin/cu/${slug}`;
  return NextResponse.rewrite(url);
}

export const config = { matcher: ['/admin/hoc-vien', '/admin/lop-hoc', '/admin/ghi-danh', '/admin/giao-vien-nghiep-vu', '/admin/tien-do', '/admin/sat-hach', '/admin/xin-nghi', '/admin/thong-bao', '/admin/nhat-ky', '/admin/ho-so-so'] };
