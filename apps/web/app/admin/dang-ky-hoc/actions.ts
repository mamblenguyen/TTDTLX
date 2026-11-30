'use server';

import { api } from '@/lib/server-api';
import type { FormState } from '@/types/auth';

/** Học viên tự đăng ký (công khai): hồ sơ vào "Mới tiếp nhận", văn phòng được báo ngay. Ô `hp` là bẫy cho trình gửi tự động. */
export async function registerAction(_prev: FormState, form: FormData): Promise<FormState> {
  const f = (k: string) => String(form.get(k) ?? '');
  const branch = /^\d{1,6}$/.test(f('branch')) ? f('branch') : '';
  const r = await api<{ message?: string }>('/public/register', { body: { name: f('name').trim(), phone: f('phone').trim(), license: f('license'), note: f('note'), hp: f('hp'), branch } });
  if (r.status !== 200) return { error: r.data?.message || 'Không gửi được đăng ký. Hãy thử lại hoặc gọi trực tiếp cho trung tâm.' };
  return { ok: r.data?.message || 'Đã nhận đăng ký. Trung tâm sẽ liên hệ tư vấn cho bạn.' };
}
