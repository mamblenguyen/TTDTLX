'use server';

import { redirect } from 'next/navigation';
import { api, getMe } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';

/** Học viên có nhiều lần ghi danh: chọn hồ sơ muốn xem. */
export async function selectEnrollmentAction(form: FormData): Promise<void> {
  if (!(await getMe())) redirect('/admin/dang-nhap');
  const r = await api<{ message?: string }>('/portal/enrollment', { body: { enrollment_id: String(form.get('enrollment_id') ?? '') } });
  redirect(r.status < 400 ? adminUrl('dashboard') : adminUrl('dashboard', { msg: r.data?.message || 'Không thể chuyển hồ sơ.', type: 'error' }));
}
