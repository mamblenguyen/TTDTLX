import { publicUrl } from '@/lib/public-url';
import { NextResponse } from 'next/server';
import { esc } from '@/lib/print/esc';
import { studentFormHtml } from '@/lib/print/student-form';
import { api, getMe } from '@/lib/server-api';
import { isStudent } from '@/lib/permissions';
import { adminUrl } from '@/lib/urls';

export const dynamic = 'force-dynamic';

/** In đơn đề nghị học lái xe (Phụ lục X) hoặc bản khai thời gian lái xe an toàn (Phụ lục XI) của một học viên. */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams, id = parseInt(q.get('id') ?? '0', 10) || 0, mau = q.get('mau') === 'xi' ? 'xi' : 'x';
  const me = await getMe();
  if (!me || isStudent(me)) return NextResponse.redirect(publicUrl(req, me ? '/admin' : '/admin/dang-nhap'), 303);
  const r = await api<{ name: string; meta: Record<string, string> }>(`/students/${id}/print`);
  if (r.status !== 200) return NextResponse.redirect(publicUrl(req, adminUrl('hoc-vien', { msg: 'Không tìm thấy học viên.', type: 'error' })), 303);
  const back = adminUrl('hoc-vien', { action: 'xem', id });
  const body = studentFormHtml(r.data.name, r.data.meta, process.env.SITE_NAME || 'Trung tâm đào tạo lái xe', mau);
  const title = mau === 'xi' ? 'Bản khai thời gian lái xe an toàn' : 'Đơn đề nghị học lái xe';
  return new Response(`<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>body{margin:0;background:#e9ecf3;padding:16px}.bar{max-width:760px;margin:0 auto 14px;display:flex;gap:10px;justify-content:space-between;flex-wrap:wrap;font:14px Arial,sans-serif}.bar a,.bar button{padding:9px 14px;border:1px solid #0d2b6b;border-radius:8px;background:#fff;color:#0d2b6b;font:inherit;font-weight:600;text-decoration:none;cursor:pointer}.bar button{background:#0d2b6b;color:#fff}@media print{body{background:#fff;padding:0}.bar{display:none}}</style></head><body><div class="bar"><a href="${esc(back)}">← Quay lại hồ sơ</a><button type="button" onclick="window.print()">In đơn</button></div>${body}</body></html>`, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}
