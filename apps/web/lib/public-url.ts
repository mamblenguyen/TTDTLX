/**
 * Địa chỉ công khai để chuyển hướng từ các route handler.
 * Sau reverse proxy (Caddy), `req.url` chỉ là địa chỉ nội bộ (http://localhost:3000), nên chuyển hướng theo nó sẽ đưa người dùng về localhost.
 * Hàm này lấy tên miền và giao thức thật từ các header của proxy (X-Forwarded-Host, X-Forwarded-Proto, Host); không có thì dùng req.url.
 */
export function publicUrl(req: Request, path: string): URL {
  const own = new URL(req.url), h = req.headers;
  const first = (v: string | null) => (v ?? '').split(',')[0].trim();
  const host = first(h.get('x-forwarded-host')) || first(h.get('host')) || own.host;
  const proto = first(h.get('x-forwarded-proto')) || own.protocol.replace(':', '');
  return new URL(path, `${proto}://${host}`);
}
