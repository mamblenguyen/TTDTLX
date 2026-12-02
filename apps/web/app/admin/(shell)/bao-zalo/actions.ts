'use server';

import { redirect } from 'next/navigation';
import { api, getMe } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';

async function authed() { if (!(await getMe())) redirect('/admin/dang-nhap'); }
const to = (msg: string, ok: boolean, anchor = '') => redirect(adminUrl('bao-zalo', { msg, type: ok ? 'success' : 'error' }) + anchor);

/** Ghi nhận đã báo khách (done) hoặc bỏ qua (skip, cần lý do). */
export async function zaloTaskAction(form: FormData): Promise<void> {
  await authed();
  const act = String(form.get('act') ?? ''), id = Number(form.get('id')) || 0;
  if (!id || !['done', 'skip'].includes(act)) to('Yêu cầu không hợp lệ.', false);
  const r = await api<{ message?: string }>(`/zalo-tasks/${id}/${act}`, { method: 'POST', body: { note: String(form.get('note') ?? '') } });
  if (r.status >= 400) to(r.data?.message ?? 'Không cập nhật được.', false);
  to(act === 'done' ? 'Đã ghi nhận đã báo khách.' : 'Đã bỏ qua mục này.', true);
}

/** Ghi nhận đã báo cho tất cả học viên đang hiển thị trong danh sách chờ. */
export async function zaloDoneAllAction(form: FormData): Promise<void> {
  await authed();
  let ids: number[] = [];
  try { ids = JSON.parse(String(form.get('ids') ?? '[]')); } catch { /* bỏ qua */ }
  const r = await api<{ message?: string }>('/zalo-tasks/done-all', { method: 'POST', body: { ids } });
  to(r.status < 400 ? r.data?.message ?? 'Đã ghi nhận.' : r.data?.message ?? 'Không cập nhật được.', r.status < 400);
}

/** Gắn một người đã nhắn OA với hồ sơ học viên (mã hồ sơ hoặc số điện thoại). */
export async function linkContactAction(form: FormData): Promise<void> {
  await authed();
  const cid = Number(form.get('contact')) || 0;
  const r = await api<{ message?: string }>(`/zalo-oa/contacts/${cid}/link`, { method: 'POST', body: { ref: String(form.get('ref') ?? '') } });
  to(r.status < 400 ? r.data?.message ?? 'Đã lưu.' : r.data?.message ?? 'Không gắn được.', r.status < 400);
}
