'use server';

import { redirect } from 'next/navigation';
import { FAIL_MSG } from '@/lib/biz';
import { api, getMe } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';

/** Lưu cấu hình giấy tờ bắt buộc theo hạng, hoặc khôi phục mặc định (nút `reset`). */
export async function saveDocSettingsAction(form: FormData): Promise<void> {
  if (!(await getMe())) redirect('/admin/dang-nhap');
  const req: Record<string, string[]> = {};
  for (const [k, v] of form.entries()) { const m = /^req\[(.+)\]\[\]$/.exec(k); if (m) (req[m[1]] ??= []).push(String(v)); }
  const r = await api<{ message?: string }>('/settings/documents', { body: { req, reset: !!form.get('reset') } });
  redirect(adminUrl('cai-dat-giay-to', r.status < 400 ? { msg: r.data.message ?? 'Đã lưu.', type: 'success' } : { msg: r.data?.message || FAIL_MSG, type: 'error' }));
}
