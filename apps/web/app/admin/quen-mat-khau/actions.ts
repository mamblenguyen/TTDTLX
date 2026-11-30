'use server';

import { redirect } from 'next/navigation';
import { api } from '@/lib/server-api';
import type { FormState } from '@/types/auth';

const text = (form: FormData, k: string) => String(form.get(k) ?? '').trim();

/** Bước 1: gửi mã xác nhận 6 số tới số điện thoại trong hồ sơ học viên. */
export async function sendCodeAction(_prev: FormState, form: FormData): Promise<FormState> {
  const username = text(form, 'username');
  const r = await api<{ message?: string }>('/auth/forgot', { body: { username, phone: text(form, 'phone') } });
  if (r.status !== 200) return { error: r.data?.message || 'Không gửi được mã. Hãy thử lại.' };
  redirect(`/admin/quen-mat-khau?buoc=2&u=${encodeURIComponent(username)}&msg=${encodeURIComponent(r.data?.message || 'Đã gửi mã xác nhận.')}&type=success`);
}

/** Bước 2: nhập mã và đặt mật khẩu mới. */
export async function resetPasswordAction(_prev: FormState, form: FormData): Promise<FormState> {
  const pw = String(form.get('password') ?? '');
  if (pw !== String(form.get('password2') ?? '')) return { error: 'Hai ô mật khẩu mới chưa giống nhau.' };
  const r = await api<{ message?: string }>('/auth/reset', { body: { username: text(form, 'username'), code: text(form, 'code'), password: pw } });
  if (r.status !== 200) return { error: r.data?.message || 'Không đặt lại được mật khẩu. Hãy thử lại.' };
  redirect(`/admin/dang-nhap?msg=${encodeURIComponent(r.data?.message || 'Đã đặt lại mật khẩu.')}&type=success`);
}
