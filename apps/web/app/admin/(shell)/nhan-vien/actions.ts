'use server';

import { redirect } from 'next/navigation';
import { FAIL_MSG } from '@/lib/biz';
import { api, getMe } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';

/** Xóa tài khoản nhân sự (chỉ Quản trị viên cấp cao). */
export async function deleteStaffAction(form: FormData): Promise<void> {
  const me = await getMe();
  if (!me) redirect('/admin/dang-nhap');
  if (!me.superAdmin) redirect(adminUrl('nhan-vien', { msg: 'Chỉ Quản trị viên cấp cao được tạo, sửa hoặc ngừng tài khoản nhân sự.', type: 'error' }));
  const r = await api<{ message?: string }>(`/staff-form/${Number(form.get('id'))}/delete`, { body: {} });
  redirect(adminUrl('nhan-vien', { msg: r.data?.message || (r.status < 400 ? 'Đã xóa tài khoản.' : FAIL_MSG), type: r.status < 400 ? 'success' : 'error' }));
}
