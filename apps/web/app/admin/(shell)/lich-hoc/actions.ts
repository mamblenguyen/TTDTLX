'use server';

import { redirect } from 'next/navigation';
import { FAIL_MSG } from '@/lib/biz';
import { api, getMe } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import type { FormState } from '@/types/auth';

/** Thêm (id = 0) hoặc sửa một buổi học; xong chuyển tới buổi đó trên lịch. */
export async function saveLessonAction(id: number, _p: FormState, form: FormData): Promise<FormState> {
  if (!(await getMe())) redirect('/admin/dang-nhap');
  const body: Record<string, string> = { calendar_action: 'save' };
  for (const [k, v] of form.entries()) if (typeof v === 'string' && !k.startsWith('$ACTION')) body[k] = v;
  if (id) { body.id = String(id); body.revision = body.calendar_revision ?? ''; } else delete body.id;
  const r = await api<{ id?: number; message?: string }>('/calendar/write', { body });
  if (r.status >= 400) return { error: r.data?.message || FAIL_MSG };
  redirect(adminUrl('lich-ca-nhan', { ngay: body.ngay, event: r.data.id, msg: 'Đã lưu lịch.', type: 'success' }));
}

/** Gửi lịch một buổi qua Zalo OA cho người chưa bật thông báo đẩy. */
export async function sendZaloOaAction(form: FormData): Promise<void> {
  if (!(await getMe())) redirect('/admin/dang-nhap');
  const z = await api<{ message?: string; failed?: number }>(`/attendance/session/${Number(form.get('id'))}/zalo-oa`, { body: {} });
  redirect(adminUrl('lich-hoc', { bang: 1, msg: z.data?.message || 'Không gửi được Zalo OA.', ...(z.status >= 400 || z.data?.failed ? { type: 'error' } : { type: 'success' }) }));
}
