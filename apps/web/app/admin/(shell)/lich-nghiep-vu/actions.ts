'use server';

import { redirect } from 'next/navigation';
import { FAIL_MSG, formBody } from '@/lib/biz';
import { api, apiForm, getMe } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import type { FormState } from '@/types/auth';

/** Duyệt hoặc từ chối đăng ký / học bù / đổi lịch (form đầy đủ dành cho quản trị viên). */
export async function reviewBookingAction(_p: FormState, form: FormData): Promise<FormState> {
  if (!(await getMe())) redirect('/admin/dang-nhap');
  const r = await api<{ message?: string }>('/requests-review', { body: formBody(form) });
  if (r.status >= 400) return { error: r.data?.message || FAIL_MSG };
  redirect(adminUrl('lich-nghiep-vu', { msg: 'Đã lưu nghiệp vụ.', type: 'success' }));
}

/** Duyệt / từ chối một chạm một yêu cầu đổi buổi (nút bấm trong thẻ; `decision` do nút gửi kèm). */
export async function reviewExchangeAction(form: FormData): Promise<void> {
  if (!(await getMe())) redirect('/admin/dang-nhap');
  const r = await api<{ message?: string }>('/requests-review', { body: formBody(form) });
  redirect(adminUrl('lich-nghiep-vu', r.status < 400 ? { msg: 'Đã lưu nghiệp vụ.', type: 'success' } : { msg: r.data?.message || FAIL_MSG, type: 'error' }));
}

/** Bổ sung ảnh phiên chạy DAT cho một học viên sau khi đã điểm danh. */
export async function addDatPhotosAction(form: FormData): Promise<void> {
  if (!(await getMe())) redirect('/admin/dang-nhap');
  const sid = String(form.get('session_id') ?? ''), fd = new FormData();
  fd.append('session_id', sid); fd.append('student_id', String(form.get('student_id') ?? ''));
  for (const [k, v] of form.entries()) if (typeof v !== 'string' && k === 'photos' && v.size > 0) fd.append('photos', v, v.name);
  const r = await apiForm<{ message?: string }>('/attendance/photos', fd);
  redirect(adminUrl('lich-nghiep-vu', { session_id: sid, msg: r.status < 400 ? r.data?.message || 'Đã tải ảnh.' : r.data?.message || 'Chưa tải được ảnh. Hãy kiểm tra lại tệp (ảnh JPEG, PNG, WebP, tối đa 15 MB mỗi ảnh).', type: r.status < 400 ? 'success' : 'error' }));
}
