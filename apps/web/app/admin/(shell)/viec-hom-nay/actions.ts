'use server';

import { redirect } from 'next/navigation';
import { api, getMe } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';

const FAIL = 'Chưa thực hiện được. Hãy thử lại.';
async function run(path: string, ok: string): Promise<never> {
  if (!(await getMe())) redirect('/admin/dang-nhap');
  const r = await api<{ message?: string }>(path, { method: 'POST', body: {} });
  redirect(adminUrl('viec-hom-nay', r.status >= 400 ? { msg: r.data?.message || FAIL, type: 'error' } : { msg: ok === '' ? r.data?.message ?? 'Đã nhắc giáo viên.' : ok, type: 'success' }));
}
/** Nhắc giáo viên điểm danh một buổi. */
export async function remindTeacherAction(form: FormData): Promise<void> { await run(`/inbox/remind-teacher/${Number(form.get('id'))}`, ''); }
/** Ghi nhận đã báo khách qua Zalo. */
export async function zaloDoneAction(form: FormData): Promise<void> { await run(`/zalo-tasks/${Number(form.get('id'))}/done`, 'Đã ghi nhận đã báo khách.'); }
