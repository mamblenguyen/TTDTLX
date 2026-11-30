'use server';

import { redirect } from 'next/navigation';
import { FAIL_MSG } from '@/lib/biz';
import { api, apiForm, getMe } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import type { FormState } from '@/types/auth';

const SUPER_ONLY = 'Chỉ Quản trị viên cấp cao được tạo, sửa hoặc ngừng tài khoản nhân sự.';
const clean = (form: FormData) => { const fd = new FormData(); for (const [k, v] of form.entries()) if (!k.startsWith('$ACTION') && k !== 'business_action') fd.append(k, v); return fd; };

/** Xóa tài khoản nhân sự (chỉ Quản trị viên cấp cao). */
export async function deleteStaffAction(form: FormData): Promise<void> {
  const me = await getMe();
  if (!me) redirect('/admin/dang-nhap');
  if (!me.superAdmin) redirect(adminUrl('nhan-vien', { msg: SUPER_ONLY, type: 'error' }));
  const r = await api<{ message?: string }>(`/staff-form/${Number(form.get('id'))}/delete`, { body: {} });
  redirect(adminUrl('nhan-vien', { msg: r.data?.message || (r.status < 400 ? 'Đã xóa tài khoản.' : FAIL_MSG), type: r.status < 400 ? 'success' : 'error' }));
}

/** Thêm (id = 0) hoặc sửa tài khoản nhân sự. Lỗi giữ nguyên biểu mẫu để sửa tiếp. */
export async function saveStaffAction(id: number, _p: FormState, form: FormData): Promise<FormState> {
  const me = await getMe();
  if (!me) redirect('/admin/dang-nhap');
  if (!me.superAdmin) return { error: SUPER_ONLY };
  const r = await apiForm<{ message?: string }>(id ? `/staff-form/${id}/save` : '/staff-form/save', clean(form));
  if (r.status >= 400) return { error: r.data?.message || FAIL_MSG };
  redirect(adminUrl('nhan-vien', { msg: r.data.message ?? 'Đã lưu.', type: 'success' }));
}

/** Lưu giấy tờ đã nhận của nhân sự (từ trang chi tiết). */
export async function staffDocsAction(id: number, _p: FormState, form: FormData): Promise<FormState> {
  if (!(await getMe())) redirect('/admin/dang-nhap');
  const r = await apiForm<{ message?: string }>(`/staff-form/${id}/documents-intake`, clean(form));
  if (r.status >= 400) return { error: r.data?.message || FAIL_MSG };
  redirect(adminUrl('nhan-vien', { action: 'xem', id, msg: r.data.message ?? 'Đã lưu giấy tờ.', type: 'success' }) + '#giay-to');
}
