'use server';

import { redirect } from 'next/navigation';
import { FAIL_MSG } from '@/lib/biz';
import { apiForm, getMe } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import type { FormState } from '@/types/auth';

/** Học viên gửi xác nhận đã chuyển khoản (kèm ảnh / PDF biên lai); trung tâm đối soát trước khi ghi nhận thu tiền. */
export async function confirmPaymentAction(_p: FormState, form: FormData): Promise<FormState> {
  if (!(await getMe())) redirect('/admin/dang-nhap');
  const fd = new FormData();
  for (const [k, v] of form.entries()) if (!k.startsWith('$ACTION')) fd.append(k === 'amount' ? 'so_tien' : k, v);
  const r = await apiForm<{ message?: string }>('/pay-confirm', fd);
  if (r.status >= 400) return { error: r.data?.message || FAIL_MSG };
  redirect(adminUrl('thanh-toan', { msg: 'Đã gửi xác nhận thanh toán. Trung tâm sẽ đối soát trước khi ghi nhận đã thu tiền.', type: 'success' }));
}
