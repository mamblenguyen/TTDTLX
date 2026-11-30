import { NextResponse, type NextRequest } from 'next/server';
import { NATIVE, isNativeRequest } from './lib/native-pages';

/**
 * Chuyển dần từng trang sang Next.js: với mỗi trang đã viết lại (xem lib/native-pages.ts), chỉ GET thuộc trang mới
 * do trang mới xử lý. Mọi thao tác còn lại (xem/sửa/xóa, biểu mẫu POST cũ) vẫn do route cũ ở /admin/cu/… xử lý.
 * Server action của Next (có header next-action) luôn đi thẳng vào trang mới.
 */
export function middleware(req: NextRequest) {
  const slug = req.nextUrl.pathname.replace(/^\/admin\//, '');
  if (!(slug in NATIVE)) return NextResponse.next();
  if (req.headers.has('next-action')) return NextResponse.next();
  if (req.method === 'GET' && isNativeRequest(slug, req.nextUrl.searchParams)) return NextResponse.next();
  const url = req.nextUrl.clone();
  url.pathname = `/admin/cu/${slug}`;
  return NextResponse.rewrite(url);
}

/** Phải liệt kê đủ các trang trong NATIVE (matcher cần là giá trị tĩnh). */
export const config = { matcher: ['/admin/hoc-vien', '/admin/lop-hoc', '/admin/ghi-danh', '/admin/giao-vien-nghiep-vu', '/admin/tien-do', '/admin/sat-hach', '/admin/xin-nghi', '/admin/thong-bao', '/admin/nhat-ky', '/admin/ho-so-so', '/admin/yeu-cau', '/admin/cai-dat', '/admin/nhan-vien', '/admin/lich-nghiep-vu', '/admin/hoc-phi', '/admin/chi-nhanh', '/admin/bao-zalo', '/admin/viec-hom-nay', '/admin/cai-dat-giay-to', '/admin/cai-dat-ly-thuyet', '/admin/duyet-ly-thuyet', '/admin/xe-tap-lai', '/admin/san-tho', '/admin/nhap-hoc-vien', '/admin/lich-tong', '/admin/lich-hoc', '/admin/thanh-toan', '/admin/gio-day', '/admin/dang-ky-lich', '/admin/xep-thuc-hanh', '/admin/noi-dung-website', '/admin/lich-ca-nhan', '/admin/ly-thuyet', '/admin/tro-giup', '/admin/cong-cu', '/admin/dat-lai-du-lieu', '/admin/chi-phi-xe', '/admin/bao-duong-xe', '/admin/bao-cao', '/admin/bao-cao-quan-tri'] };
