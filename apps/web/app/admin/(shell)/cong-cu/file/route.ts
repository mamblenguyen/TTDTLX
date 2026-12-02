import { publicUrl } from '@/lib/public-url';
import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { getMe } from '@/lib/server-api';

export const dynamic = 'force-dynamic';
const API = () => process.env.API_URL || 'http://localhost:4000';
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Tải CSV / bản sao lưu (chuyển tiếp từ API) hoặc trang báo cáo in (PDF) với phiên đăng nhập hiện tại. */
export async function GET(req: Request) {
  const back = (msg: string) => NextResponse.redirect(publicUrl(req, `/admin/cong-cu?msg=${encodeURIComponent(msg)}&type=error`), 303);
  if (!(await getMe())) return NextResponse.redirect(publicUrl(req, '/admin/dang-nhap'), 303);
  const q = new URL(req.url).searchParams, kind = q.get('kind');
  const opts = { headers: { cookie: cookies().toString() }, cache: 'no-store' as const };
  if (kind === 'pdf') {
    const r = await fetch(`${API()}/api/tools/pdf`, opts);
    if (!r.ok) return back('Bạn không có quyền.');
    const rows = (await r.json()) as { code: string; name: string; license: string; className: string; status: string }[];
    const n = new Date(Date.now() + 7 * 3600e3), p2 = (x: number) => String(x).padStart(2, '0'), stamp = `${p2(n.getUTCDate())}/${p2(n.getUTCMonth() + 1)}/${n.getUTCFullYear()} ${p2(n.getUTCHours())}:${p2(n.getUTCMinutes())}`;
    const body = rows.map((s) => `<tr><td>${esc(s.code)}</td><td>${esc(s.name)}</td><td>${esc(s.license)}</td><td>${esc(s.className)}</td><td>${esc(s.status)}</td></tr>`).join('');
    return new Response(`<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>Báo cáo quản lý đào tạo</title><style>body{font:14px Arial;margin:30px}h1{text-align:center}table{width:100%;border-collapse:collapse}th,td{border:1px solid #999;padding:7px;text-align:left}@media print{button{display:none}}</style></head><body><h1>BÁO CÁO QUẢN LÝ ĐÀO TẠO</h1><p>Ngày xuất: ${stamp}</p><table><thead><tr><th>Mã hồ sơ</th><th>Học viên</th><th>Hạng</th><th>Lớp</th><th>Trạng thái</th></tr></thead><tbody>${body}</tbody></table><p><button onclick="window.print()">In / Lưu PDF</button></p></body></html>`, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
  }
  const path = kind === 'csv' ? `/tools/csv?type=${encodeURIComponent(q.get('type') ?? 'students')}` : kind === 'backup' ? `/tools/download/${parseInt(q.get('id') ?? '0', 10) || 0}` : '';
  if (!path) return back('Yêu cầu không hợp lệ.');
  const res = await fetch(`${API()}/api${path}`, opts);
  if (!res.ok) return back(((await res.json().catch(() => ({}))) as { message?: string }).message || 'Không tải được tệp.');
  return new Response(await res.arrayBuffer(), { headers: { 'content-type': res.headers.get('content-type') || 'application/octet-stream', 'content-disposition': res.headers.get('content-disposition') || 'attachment', 'cache-control': 'no-store' } });
}
