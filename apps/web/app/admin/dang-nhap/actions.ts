'use server';

import { redirect } from 'next/navigation';
import { api, applySetCookies } from '@/lib/server-api';
import type { FormState } from '@/types/auth';

const text = (form: FormData, k: string) => String(form.get(k) ?? '');

/** Đăng nhập: gọi API, đặt cookie phiên cho trình duyệt rồi chuyển vào trang Tổng quan. */
export async function loginAction(_prev: FormState, form: FormData): Promise<FormState> {
  const username = text(form, 'username').trim(), password = text(form, 'password');
  if (!username || !password) return { error: 'Vui lòng nhập tên đăng nhập và mật khẩu.' };
  const r = await api('/auth/login', { body: { username, password, remember: form.get('remember') === '1' } });
  if (r.status === 423) return { error: 'Tài khoản tạm khoá do đăng nhập sai quá nhiều lần. Vui lòng thử lại sau 15 phút.' };
  if (r.status !== 200) return { error: 'Sai tên đăng nhập hoặc mật khẩu.' };
  applySetCookies(r.setCookies);
  redirect('/admin');
}

/** Lần đầu cài đặt (chưa có tài khoản nào): tạo quản trị viên cấp cao đầu tiên rồi đăng nhập. */
export async function bootstrapAction(_prev: FormState, form: FormData): Promise<FormState> {
  const r = await api('/auth/bootstrap', { body: { fullName: text(form, 'ho_ten'), username: text(form, 'username').trim(), password: text(form, 'password') } });
  if (r.status !== 200) return { error: (r.data as any)?.message || 'Có lỗi xảy ra, vui lòng thử lại.' };
  applySetCookies(r.setCookies);
  redirect('/admin');
}
