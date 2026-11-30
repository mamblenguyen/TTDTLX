'use server';

import { redirect } from 'next/navigation';
import { FAIL_MSG } from '@/lib/biz';
import { api, getMe } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import type { FormState } from '@/types/auth';

/** Lưu số giờ lý thuyết online đã hoàn thành của học viên (nhập ở trang Tiến độ). */
export async function onlineHoursAction(id: number, _p: FormState, form: FormData): Promise<FormState> {
  if (!(await getMe())) redirect('/admin/dang-nhap');
  const r = await api<{ message?: string }>(`/students/${id}/online-hours`, { body: { operation_token: String(form.get('operation_token') ?? ''), online_hours: String(form.get('online_hours') ?? '') } });
  if (r.status >= 400) return { error: r.data?.message || FAIL_MSG };
  redirect(adminUrl('tien-do', { action: 'xem', id, msg: r.data.message ?? 'Đã lưu giờ online.', type: 'success' }));
}
