'use server';

import { redirect } from 'next/navigation';
import { FAIL_MSG } from '@/lib/biz';
import { api, apiForm, getMe } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import type { FormState } from '@/types/auth';

/** Tạo đợt sát hạch với các học viên dự thi. */
export async function createExamAction(_p: FormState, form: FormData): Promise<FormState> {
  if (!(await getMe())) redirect('/admin/dang-nhap');
  const body: Record<string, any> = { hoc_vien_ids: form.getAll('hoc_vien_ids[]').map(String) };
  for (const [k, v] of form.entries()) if (typeof v === 'string' && !k.startsWith('$ACTION') && !['business_action', 'hoc_vien_ids[]'].includes(k)) body[k] = v;
  const r = await api<{ message?: string }>('/sat-hach/create', { body });
  if (r.status >= 400) return { error: r.data?.message || FAIL_MSG };
  redirect(adminUrl('sat-hach', { msg: r.data?.message || 'Đã lưu nghiệp vụ.', type: 'success' }));
}

/** Nhập kết quả một đợt (kèm biên bản/tệp kết quả của từng học viên). */
export async function examResultsAction(_p: FormState, form: FormData): Promise<FormState> {
  if (!(await getMe())) redirect('/admin/dang-nhap');
  const fd = new FormData();
  for (const [k, v] of form.entries()) if (!k.startsWith('$ACTION') && k !== 'business_action') fd.append(k, v);
  const r = await apiForm<{ message?: string }>('/sat-hach/results', fd);
  if (r.status >= 400) return { error: r.data?.message || FAIL_MSG };
  redirect(adminUrl('sat-hach', { msg: 'Đã lưu nghiệp vụ.', type: 'success' }));
}

/** Cài đặt điều kiện học phí khi lập đợt thi (chỉ quản trị). */
export async function examPolicyAction(_p: FormState, form: FormData): Promise<FormState> {
  if (!(await getMe())) redirect('/admin/dang-nhap');
  const r = await api<{ message?: string }>('/sat-hach/policy', { method: 'PUT', body: { debt: String(form.get('debt') ?? '') } });
  if (r.status >= 400) return { error: r.data?.message || FAIL_MSG };
  redirect(adminUrl('sat-hach', { msg: 'Đã lưu điều kiện học phí khi lập đợt thi.', type: 'success' }));
}
