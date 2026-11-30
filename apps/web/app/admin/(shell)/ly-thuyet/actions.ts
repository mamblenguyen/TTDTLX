'use server';

import { redirect } from 'next/navigation';
import { FAIL_MSG } from '@/lib/biz';
import { api, getMe } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';

async function authed() { if (!(await getMe())) redirect('/admin/dang-nhap'); }

/** Học viên chọn hình thức học lý thuyết (online / trực tiếp), chờ trung tâm duyệt. */
export async function enrollTheoryAction(form: FormData): Promise<void> {
  await authed();
  const r = await api<{ message?: string; pendingLabel?: string; modeLabel?: string }>('/theory/me/enroll', { body: { mode: String(form.get('mode') ?? '') } });
  redirect(adminUrl('ly-thuyet', r.status < 400
    ? { msg: `Đã ghi nhận bạn chọn ${String(r.data.pendingLabel || r.data.modeLabel).toLowerCase()}. Trung tâm sẽ duyệt và xếp lịch vào thứ Hai.`, type: 'success' }
    : { msg: r.data?.message || FAIL_MSG, type: 'error' }));
}

/** Học viên xác nhận sẽ tham gia một buổi lý thuyết. */
export async function confirmTheoryAction(form: FormData): Promise<void> {
  await authed();
  const r = await api<{ message?: string }>(`/theory/sessions/${Number(form.get('session_id')) || 0}/confirm`, { body: {} });
  redirect(adminUrl('ly-thuyet', r.status < 400 ? { msg: 'Đã xác nhận tham gia buổi học.', type: 'success' } : { msg: r.data?.message || FAIL_MSG, type: 'error' }));
}
