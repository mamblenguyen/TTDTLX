'use server';

import { redirect } from 'next/navigation';
import { api, applySetCookies, getMe } from '@/lib/server-api';
import type { FormState } from '@/types/auth';

/** Tự đổi mật khẩu (mọi vai trò). API cấp lại cookie phiên mới để thiết bị này không bị đăng xuất. */
export async function changePasswordAction(_prev: FormState, form: FormData): Promise<FormState> {
  if (!(await getMe())) redirect('/admin/dang-nhap');
  const cur = String(form.get('current_password') ?? ''), nw = String(form.get('new_password') ?? ''), again = String(form.get('confirm_password') ?? '');
  if (!cur || !nw) return { error: 'Vui lòng nhập mật khẩu hiện tại và mật khẩu mới.' };
  if (nw.length < 6) return { error: 'Mật khẩu mới cần tối thiểu 6 ký tự.' };
  if (nw !== again) return { error: 'Mật khẩu nhập lại không khớp.' };
  const r = await api<{ message?: string }>('/auth/change-password', { body: { current_password: cur, new_password: nw } });
  if (r.status >= 400) return { error: r.data?.message || 'Chưa đổi được mật khẩu. Hãy thử lại.' };
  applySetCookies(r.setCookies);
  return { ok: 'Đã đổi mật khẩu. Các thiết bị khác cần đăng nhập lại.' };
}
