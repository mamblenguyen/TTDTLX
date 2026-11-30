'use server';

import { redirect } from 'next/navigation';
import { api, getMe } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';

/** Học viên chọn có học sân thô (yes) hay không (no). */
export async function sanThoAction(form: FormData): Promise<void> {
  if (!(await getMe())) redirect('/admin/dang-nhap');
  const r = await api<{ message?: string }>('/practice-me/san-tho', { body: { want: String(form.get('want') ?? '') } });
  redirect(adminUrl('san-tho', r.status < 400 ? { msg: r.data.message ?? 'Đã lưu.', type: 'success' } : { msg: r.data?.message || 'Chưa thực hiện được. Hãy thử lại.', type: 'error' }));
}
