'use server';

import { redirect } from 'next/navigation';
import { FAIL_MSG } from '@/lib/biz';
import { api, getMe } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import type { FormState } from '@/types/auth';

/** Thêm (id = 0) hoặc sửa trường đào tạo. Quyền do API kiểm tra (quản trị viên có quyền Cài đặt). */
export async function saveSchoolAction(_p: FormState, form: FormData): Promise<FormState> {
  if (!(await getMe())) redirect('/admin/dang-nhap');
  const body: Record<string, string> = {};
  for (const k of ['id', 'ten', 'link', 'ghi_chu']) body[k] = String(form.get(k) ?? '');
  const r = await api<{ message?: string }>('/schools/save', { body });
  if (r.status >= 400) return { error: r.data?.message || FAIL_MSG };
  redirect(adminUrl('truong-dao-tao', { msg: r.data.message ?? 'Đã lưu.', type: 'success' }));
}

export async function deleteSchoolAction(form: FormData): Promise<void> {
  if (!(await getMe())) redirect('/admin/dang-nhap');
  const r = await api<{ message?: string }>('/schools/delete', { body: { id: String(form.get('id') ?? '') } });
  redirect(adminUrl('truong-dao-tao', r.status >= 400 ? { msg: r.data?.message || FAIL_MSG, type: 'error' } : { msg: r.data.message ?? 'Đã xóa.', type: 'success' }));
}
