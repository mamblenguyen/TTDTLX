'use server';

import { redirect } from 'next/navigation';
import { api, getMe } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';

async function authed() { if (!(await getMe())) redirect('/admin/dang-nhap'); }

export async function markReadAction(form: FormData): Promise<void> {
  await authed();
  await api(`/notices/${Number(form.get('id'))}/mark-read`, { method: 'POST', body: {} });
  redirect(adminUrl('thong-bao', { msg: 'Đã đánh dấu thông báo là đã đọc.' }));
}
export async function deleteNoticeAction(form: FormData): Promise<void> {
  await authed();
  await api(`/notices/${Number(form.get('id'))}`, { method: 'DELETE' });
  redirect(adminUrl('thong-bao', { msg: 'Đã xóa thông báo.' }));
}
