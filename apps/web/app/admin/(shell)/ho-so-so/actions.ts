'use server';

import { redirect } from 'next/navigation';
import { FAIL_MSG } from '@/lib/biz';
import { api, apiForm, getMe } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import type { FormState } from '@/types/auth';

/** Lưu tài liệu hồ sơ (kèm tệp scan/PDF). */
export async function saveDocumentAction(_p: FormState, form: FormData): Promise<FormState> {
  if (!(await getMe())) redirect('/admin/dang-nhap');
  const fd = new FormData();
  for (const [k, v] of form.entries()) if (!k.startsWith('$ACTION') && k !== 'business_action') fd.append(k, v);
  const r = await apiForm<{ message?: string }>('/documents-hub/save', fd);
  if (r.status >= 400) return { error: r.data?.message || FAIL_MSG };
  redirect(adminUrl('ho-so-so', { msg: 'Đã lưu nghiệp vụ.', type: 'success' }));
}

/** Kiểm tra / duyệt tài liệu (quản trị viên). */
export async function reviewDocumentAction(_p: FormState, form: FormData): Promise<FormState> {
  if (!(await getMe())) redirect('/admin/dang-nhap');
  const body: Record<string, string> = {};
  for (const [k, v] of form.entries()) if (typeof v === 'string' && !k.startsWith('$ACTION') && k !== 'business_action') body[k] = v;
  const r = await api<{ message?: string }>('/documents-hub/review', { body });
  if (r.status >= 400) return { error: r.data?.message || FAIL_MSG };
  redirect(adminUrl('ho-so-so', { msg: 'Đã lưu nghiệp vụ.', type: 'success' }));
}
