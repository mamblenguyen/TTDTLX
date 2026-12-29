'use server';

import { redirect } from 'next/navigation';
import { isAdmin } from '@/lib/permissions';
import { api, getMe } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import type { FormState } from '@/types/auth';

const FAIL = 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.';

/** Thêm hoặc sửa lớp (id = 0: thêm). Thành công thì về danh sách kèm thông báo. */
export async function saveClassAction(id: number, _prev: FormState, form: FormData): Promise<FormState> {
  if (!(await getMe())) redirect('/admin/dang-nhap');
  const body: Record<string, string | string[]> = {};
  for (const [k, v] of form.entries()) {
    if (k.startsWith('$ACTION')) continue;
    if (k.endsWith('[]')) ((body[k.slice(0, -2)] ??= []) as string[]).push(String(v)); else body[k] = String(v);
  }
  const r = await api<{ message?: string }>(id ? `/class-form/${id}/save` : '/class-form/save', { body });
  if (r.status >= 400) return { error: r.data?.message || FAIL };
  redirect(adminUrl('lop-hoc', { msg: r.data.message, type: 'success' }));
}

/** Bấm "Gửi tin khai giảng": tạo việc cho n8n gửi từng học viên của lớp (xem ClassFormService.guiTinKhoa). */
export async function sendKhoaNoticeAction(id: number, _form: FormData): Promise<void> {
  if (!(await getMe())) redirect('/admin/dang-nhap');
  const r = await api<{ message?: string }>(`/class-form/${id}/gui-tin-khoa`, { body: {} });
  redirect(adminUrl('lop-hoc', { action: 'sua', id, msg: r.status < 400 ? r.data.message : r.data?.message || FAIL, type: r.status < 400 ? 'success' : 'error' }));
}

/** Xóa lớp (chỉ quản trị viên). */
export async function deleteClassAction(id: number): Promise<void> {
  const me = await getMe();
  if (!isAdmin(me)) redirect(adminUrl('dashboard', { msg: 'Chỉ quản trị viên được thực hiện thao tác này.', type: 'error' }));
  const r = await api<{ message?: string }>(`/class-form/${id}/delete`, { body: {} });
  redirect(adminUrl('lop-hoc', { msg: r.status < 400 ? r.data.message : r.data?.message || FAIL, type: r.status < 400 ? 'success' : 'error' }));
}
