/** Đọc tiêu đề Set-Cookie do API trả về để máy chủ Next đặt lại cùng cookie phiên cho trình duyệt. */
export interface ParsedCookie {
  name: string; value: string; path?: string; httpOnly?: boolean; secure?: boolean; sameSite?: 'lax' | 'strict' | 'none'; maxAge?: number; expires?: Date;
}

export function parseSetCookie(header: string): ParsedCookie | null {
  const parts = header.split(';').map((p) => p.trim()).filter(Boolean);
  const first = parts.shift();
  if (!first || !first.includes('=')) return null;
  const i = first.indexOf('=');
  const c: ParsedCookie = { name: first.slice(0, i), value: first.slice(i + 1) };
  for (const p of parts) {
    const j = p.indexOf('='), k = (j < 0 ? p : p.slice(0, j)).toLowerCase(), v = j < 0 ? '' : p.slice(j + 1);
    if (k === 'path') c.path = v;
    else if (k === 'httponly') c.httpOnly = true;
    else if (k === 'secure') c.secure = true;
    else if (k === 'samesite') { const s = v.toLowerCase(); if (s === 'lax' || s === 'strict' || s === 'none') c.sameSite = s; }
    else if (k === 'max-age') { const n = Number(v); if (Number.isFinite(n)) c.maxAge = n; }
    else if (k === 'expires') { const d = new Date(v); if (!Number.isNaN(d.getTime())) c.expires = d; }
  }
  return c;
}
