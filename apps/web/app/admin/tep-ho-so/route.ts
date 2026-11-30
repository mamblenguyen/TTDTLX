import { cookies } from 'next/headers';

export const dynamic = 'force-dynamic';

const text = (status: number, body: string) => new Response(body, { status, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });

/** Phát tệp riêng tư (đã mã hóa ở API) sau khi API kiểm tra quyền của phiên đăng nhập hiện tại. */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams, id = Math.max(0, parseInt(q.get('id') ?? '0', 10) || 0);
  const r = await fetch(`${process.env.API_URL || 'http://localhost:4000'}/api/private-files/${id}${q.get('inline') ? '?inline=1' : ''}`, { headers: { cookie: cookies().toString() }, cache: 'no-store' });
  if (r.status === 403) return text(403, 'Không có quyền tải tài liệu.');
  if (r.status !== 200) return text(404, ((await r.json().catch(() => ({}))) as { message?: string }).message ?? 'Không tìm thấy tài liệu.');
  const h = new Headers();
  for (const k of ['content-type', 'x-content-type-options', 'cache-control', 'content-security-policy', 'content-disposition', 'content-length']) { const v = r.headers.get(k); if (v) h.set(k, v); }
  return new Response(await r.arrayBuffer(), { headers: h });
}
