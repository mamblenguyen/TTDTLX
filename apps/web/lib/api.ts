export class ApiError extends Error { constructor(message: string, public status: number) { super(message); } }

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; query?: Record<string, any> } = {}): Promise<T> {
  const qs = opts.query ? '?' + new URLSearchParams(Object.entries(opts.query).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => [k, String(v)])).toString() : '';
  const res = await fetch(`/api${path}${qs}`, { method: opts.method || (opts.body ? 'POST' : 'GET'), credentials: 'include', headers: opts.body ? { 'Content-Type': 'application/json' } : undefined, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.message || 'Có lỗi xảy ra.', res.status);
  return data as T;
}

/** Gửi multipart (tải tệp). Không tự đặt Content-Type để trình duyệt thêm boundary. */
export async function apiForm<T = any>(path: string, form: FormData, method = 'POST'): Promise<T> {
  const res = await fetch(`/api${path}`, { method, credentials: 'include', body: form });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.message || 'Có lỗi xảy ra.', res.status);
  return data as T;
}

export const money = (n: number | null | undefined) => (Number(n) || 0).toLocaleString('vi-VN') + ' đ';
export const vnDate = (d?: string | null) => (d ? d.slice(0, 10).split('-').reverse().join('/') : '');
export const today = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
export const addDays = (d: string, n: number) => { const t = new Date(d + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
export const weekStart = (d: string) => addDays(d, -((new Date(d + 'T12:00:00Z').getUTCDay() + 6) % 7));
