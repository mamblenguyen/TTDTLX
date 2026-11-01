/** views/tep-ho-so.php – phát tài liệu đã giải mã sau khi kiểm tra quyền (tệp mã hóa, không truy cập trực tiếp). */
import { Ctx } from '../session';

const API = () => process.env.API_URL || 'http://localhost:4000';
const plain = (status: number, text: string) => new Response(text, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });

export async function get(c: Ctx): Promise<Response> {
  const id = Math.max(0, parseInt(c.q.get('id') ?? '0', 10) || 0);
  const r = await fetch(`${API()}/api/private-files/${id}${c.q.get('inline') ? '?inline=1' : ''}`, { headers: { cookie: c.cookie }, cache: 'no-store' });
  if (r.status === 403) return plain(403, 'Không có quyền tải tài liệu.');
  if (r.status !== 200) return plain(404, ((await r.json().catch(() => ({}))) as any).message ?? 'Không tìm thấy tài liệu.');
  const h = new Headers();
  for (const k of ['content-type', 'x-content-type-options', 'cache-control', 'content-security-policy', 'content-disposition', 'content-length']) { const v = r.headers.get(k); if (v) h.set(k, v); }
  return new Response(await r.arrayBuffer(), { headers: h });
}
