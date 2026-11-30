'use server';

import { redirect } from 'next/navigation';
import { api, getMe } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';

/** Gửi nhắc nợ cho một học viên (Zalo / thư điện tử nếu đã bật). */
export async function remindDebtAction(form: FormData): Promise<void> {
  if (!(await getMe())) redirect('/admin/dang-nhap');
  const r = await api<{ message?: string }>(`/hoc-phi/remind/${Number(form.get('id'))}`, { body: {} });
  redirect(adminUrl('hoc-phi', r.status < 400 ? { msg: r.data.message ?? 'Đã gửi nhắc nợ.', type: 'success' } : { msg: r.data?.message || 'Không gửi được nhắc nợ.', type: 'error' }));
}
