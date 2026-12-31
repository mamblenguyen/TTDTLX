'use server';

import { redirect } from 'next/navigation';
import { isAdmin, isOffice } from '@/lib/permissions';
import { api, getMe } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import type { FormState } from '@/types/auth';

const FAIL = 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại, hoặc xem mục Trợ giúp.';

/** Thêm hoặc sửa lớp (id = 0: thêm). Văn phòng lưu xong ở lại trang lớp (để gửi tin khai giảng), người khác về danh sách. */
export async function saveClassAction(id: number, _prev: FormState, form: FormData): Promise<FormState> {
  const me = await getMe();
  if (!me) redirect('/admin/dang-nhap');
  const body: Record<string, string | string[]> = {};
  for (const [k, v] of form.entries()) {
    if (k.startsWith('$ACTION')) continue;
    if (k.endsWith('[]')) ((body[k.slice(0, -2)] ??= []) as string[]).push(String(v)); else body[k] = String(v);
  }
  const r = await api<{ id?: number; message?: string }>(id ? `/class-form/${id}/save` : '/class-form/save', { body });
  if (r.status >= 400) return { error: r.data?.message || FAIL };
  const lop = Number(r.data.id) || id;
  redirect(adminUrl('lop-hoc', { ...(isOffice(me) && lop ? { action: 'sua', id: lop, luu: Date.now().toString(36) } : {}), msg: r.data.message, type: 'success' }));
}

/** Xóa lớp (chỉ quản trị viên). */
export async function deleteClassAction(id: number): Promise<void> {
  const me = await getMe();
  if (!isAdmin(me)) redirect(adminUrl('dashboard', { msg: 'Chỉ quản trị viên được thực hiện thao tác này.', type: 'error' }));
  const r = await api<{ message?: string }>(`/class-form/${id}/delete`, { body: {} });
  redirect(adminUrl('lop-hoc', { msg: r.status < 400 ? r.data.message : r.data?.message || FAIL, type: r.status < 400 ? 'success' : 'error' }));
}
