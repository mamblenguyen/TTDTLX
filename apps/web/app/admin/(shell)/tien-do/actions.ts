'use server';

import { redirect } from 'next/navigation';
import { FAIL_MSG } from '@/lib/biz';
import { api, getMe } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import type { FormState } from '@/types/auth';

/** Học viên treo giờ: đánh dấu / bỏ đánh dấu "đã cấp tài khoản" trên website học của Bộ. */
export async function tkTreoGioAction(form: FormData): Promise<void> {
  if (!(await getMe())) redirect('/admin/dang-nhap');
  const id = Number(form.get('id')) || 0;
  const r = await api<{ message?: string }>(`/students/${id}/tk-treo-gio`, { body: { on: String(form.get('on') ?? '') === '1' } });
  redirect(adminUrl('tien-do', { action: 'xem', id, msg: r.status < 400 ? r.data.message : (r.data as any)?.message || FAIL_MSG, type: r.status < 400 ? 'success' : 'error' }));
}

/** Ghi ngày học viên bắt đầu học treo giờ (trống = xóa). */
export async function treoGioBatDauAction(form: FormData): Promise<void> {
  if (!(await getMe())) redirect('/admin/dang-nhap');
  const id = Number(form.get('id')) || 0;
  const r = await api<{ message?: string }>(`/students/${id}/treo-gio-bat-dau`, { body: { ngay: String(form.get('ngay') ?? '') } });
  redirect(adminUrl('tien-do', { action: 'xem', id, msg: r.status < 400 ? r.data.message : (r.data as any)?.message || FAIL_MSG, type: r.status < 400 ? 'success' : 'error' }));
}

/** Tick / bỏ tick "đã học xong 120 giờ lý thuyết online". */
export async function onlineDoneAction(form: FormData): Promise<void> {
  if (!(await getMe())) redirect('/admin/dang-nhap');
  const id = Number(form.get('id')) || 0;
  const r = await api<{ message?: string }>(`/students/${id}/online-done`, { body: { on: String(form.get('on') ?? '') === '1' } });
  redirect(adminUrl('tien-do', { action: 'xem', id, msg: r.status < 400 ? r.data.message : (r.data as any)?.message || FAIL_MSG, type: r.status < 400 ? 'success' : 'error' }));
}
/** Gửi học viên link học online 120 giờ và tài khoản đăng nhập. */
export async function onlineInfoAction(form: FormData): Promise<void> {
  if (!(await getMe())) redirect('/admin/dang-nhap');
  const id = Number(form.get('id')) || 0;
  const r = await api<{ message?: string }>(`/students/${id}/online-info`, { body: {} });
  redirect(adminUrl('tien-do', { action: 'xem', id, msg: r.status < 400 ? r.data.message : (r.data as any)?.message || FAIL_MSG, type: r.status < 400 ? 'success' : 'error' }));
}

/** Chuyển học viên đủ nội dung học sang trạng thái Chờ thi bằng một nút. */
export async function readyForExamAction(form: FormData): Promise<void> {
  if (!(await getMe())) redirect('/admin/dang-nhap');
  const id = Number(form.get('id')) || 0;
  const r = await api<{ message?: string }>(`/students/${id}/cho-thi`, { body: {} });
  redirect(adminUrl('tien-do', { action: 'xem', id, msg: r.status < 400 ? r.data.message : (r.data as any)?.message || FAIL_MSG, type: r.status < 400 ? 'success' : 'error' }));
}

/** Lưu số giờ lý thuyết online đã hoàn thành của học viên (nhập ở trang Tiến độ). */
export async function onlineHoursAction(id: number, _p: FormState, form: FormData): Promise<FormState> {
  if (!(await getMe())) redirect('/admin/dang-nhap');
  const r = await api<{ message?: string }>(`/students/${id}/online-hours`, { body: { operation_token: String(form.get('operation_token') ?? ''), online_hours: String(form.get('online_hours') ?? '') } });
  if (r.status >= 400) return { error: r.data?.message || FAIL_MSG };
  redirect(adminUrl('tien-do', { action: 'xem', id, msg: r.data.message ?? 'Đã lưu giờ online.', type: 'success' }));
}
