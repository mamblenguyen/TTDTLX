'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { FAIL_MSG } from '@/lib/biz';
import { api, getMe } from '@/lib/server-api';
import type { FormState } from '@/types/auth';

/** Lưu lịch lý thuyết dùng chung: thứ, giờ, địa chỉ, link học, số buổi, giáo viên. */
export async function saveTheoryConfigAction(_p: FormState, form: FormData): Promise<FormState> {
  if (!(await getMe())) redirect('/admin/dang-nhap');
  const f = (k: string) => String(form.get(k) ?? '');
  const mode = (k: 'online' | 'offline') => ({ weekday: Number(f(`${k}_weekday`)), start: f(`${k}_start`), end: f(`${k}_end`), place: f(`${k}_place`), joinUrl: f(`${k}_joinUrl`), passcode: f(`${k}_passcode`) });
  const r = await api<{ message?: string }>('/theory/config', { method: 'PUT', body: { enabled: form.get('enabled') === '1', autoApprove: form.get('autoApprove') === '1', sessions: Number(f('sessions')), leadHours: Number(f('leadHours')), earlyAfterDays: Number(f('earlyAfterDays')), teacherId: Number(f('teacherId')), online: mode('online'), offline: mode('offline'), lms: { url: f('lms_url'), account: f('lms_account'), password: f('lms_password') } } });
  if (r.status >= 400) return { error: r.data?.message || FAIL_MSG };
  revalidatePath('/admin/cai-dat-ly-thuyet');
  return { ok: r.data.message ?? 'Đã lưu lịch lý thuyết.' };
}
