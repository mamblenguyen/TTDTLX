'use server';

import { redirect } from 'next/navigation';
import { FAIL_MSG, formBody } from '@/lib/biz';
import { api, getMe } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import type { FormState } from '@/types/auth';

/** Học viên gửi yêu cầu (nghỉ, học bù, bảo lưu, đăng ký lịch, đổi lịch). */
export async function createRequestAction(_p: FormState, form: FormData): Promise<FormState> {
  if (!(await getMe())) redirect('/admin/dang-nhap');
  const r = await api<{ message?: string }>('/requests-create', { body: formBody(form) });
  if (r.status >= 400) return { error: r.data?.message || FAIL_MSG };
  redirect(adminUrl('yeu-cau', { msg: 'Đã gửi yêu cầu.', type: 'success' }));
}

/** Nhân viên duyệt hoặc từ chối đơn xác nhận thanh toán. */
export async function handleRequestAction(form: FormData): Promise<void> {
  if (!(await getMe())) redirect('/admin/dang-nhap');
  const r = await api<{ message?: string }>('/requests-handle', { body: { ...formBody(form), id: Number(form.get('id')) } });
  redirect(adminUrl('yeu-cau', r.status < 400 ? { msg: 'Đã xử lý yêu cầu.', type: 'success' } : { msg: r.data?.message || FAIL_MSG, type: 'error' }));
}
