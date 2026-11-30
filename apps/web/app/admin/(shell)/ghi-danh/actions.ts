'use server';

import { redirect } from 'next/navigation';
import { FAIL_MSG, formBody } from '@/lib/biz';
import { api, getMe } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import type { FormState } from '@/types/auth';

async function submit(path: string, form: FormData): Promise<FormState> {
  if (!(await getMe())) redirect('/admin/dang-nhap');
  const r = await api<{ message?: string }>(path, { body: formBody(form) });
  if (r.status >= 400) return { error: r.data?.message || FAIL_MSG };
  const id = String(form.get('student_id') ?? '');
  redirect(adminUrl('ghi-danh', { student_id: id || undefined, msg: r.data.message ?? 'Đã lưu.', type: 'success' }));
}
/** Ghi danh thêm khóa cho người đã có hồ sơ. */
export async function enrollAction(_p: FormState, form: FormData): Promise<FormState> { return submit('/enrollment/enroll', form); }
/** Cập nhật thông tin cá nhân chung. */
export async function personAction(_p: FormState, form: FormData): Promise<FormState> { return submit('/enrollment/person-update', form); }
