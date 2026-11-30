'use server';

import { redirect } from 'next/navigation';
import { FAIL_MSG } from '@/lib/biz';
import { api, getMe } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import type { FormState } from '@/types/auth';

const ONLY = 'Chỉ Quản trị viên cấp cao được quản lý chi nhánh.';
async function superOnly() {
  const me = await getMe();
  if (!me) redirect('/admin/dang-nhap');
  if (!me.superAdmin) redirect(adminUrl('dashboard', { msg: ONLY, type: 'error' }));
}

/** Thêm (id = 0) hoặc sửa chi nhánh. */
export async function saveBranchAction(_p: FormState, form: FormData): Promise<FormState> {
  await superOnly();
  const body: Record<string, string> = {};
  for (const [k, v] of form.entries()) if (typeof v === 'string' && !k.startsWith('$ACTION')) body[k] = v;
  const r = await api<{ message?: string }>('/branches/save', { body });
  if (r.status >= 400) return { error: r.data?.message || FAIL_MSG };
  redirect(adminUrl('chi-nhanh', { msg: r.data.message ?? 'Đã lưu.', type: 'success' }));
}

async function change(path: string, form: FormData): Promise<void> {
  await superOnly();
  const r = await api<{ message?: string }>(path, { body: { id: String(form.get('id') ?? '') } });
  redirect(adminUrl('chi-nhanh', r.status >= 400 ? { msg: r.data?.message || FAIL_MSG, type: 'error' } : { msg: r.data.message ?? 'Đã lưu.', type: 'success' }));
}
export async function toggleBranchAction(form: FormData): Promise<void> { await change('/branches/toggle', form); }
export async function deleteBranchAction(form: FormData): Promise<void> { await change('/branches/delete', form); }
