'use server';

import { redirect } from 'next/navigation';
import { FAIL_MSG } from '@/lib/biz';
import { api, getMe } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import type { FormState } from '@/types/auth';

const f = (form: FormData, k: string) => String(form.get(k) ?? '');
async function authed() { if (!(await getMe())) redirect('/admin/dang-nhap'); }
function done(r: { status: number; data: any }, ok: string): never {
  redirect(adminUrl('xin-nghi', r.status < 400 ? { msg: ok, type: 'success' } : { msg: r.data?.message || FAIL_MSG, type: 'error' }));
}

/** Gửi đề nghị / ghi lịch nghỉ. */
export async function createLeaveAction(_p: FormState, form: FormData): Promise<FormState> {
  await authed();
  const r = await api<any>('/teacher-slots', { body: { teacherId: Number(f(form, 'teacher_id')), slotType: 'unavailable', dateFrom: f(form, 'date_from'), dateTo: f(form, 'date_to'), timeFrom: f(form, 'time_from'), timeTo: f(form, 'time_to'), reason: f(form, 'reason') } });
  if (r.status >= 400) return { error: r.data?.message || FAIL_MSG };
  done(r, 'Đã lưu nghiệp vụ.');
}
/** Duyệt một chạm: tự thay giáo viên rảnh cho các buổi trùng. */
export async function approveLeaveAction(form: FormData): Promise<void> { await authed(); done(await api<any>(`/teacher-slots/${Number(f(form, 'slot_id'))}/resolve`, { body: { auto: true, acts: {} } }), 'Đã duyệt nghỉ và báo giáo viên, học viên.'); }
export async function rejectLeaveAction(form: FormData): Promise<void> { await authed(); done(await api<any>(`/teacher-slots/${Number(f(form, 'slot_id'))}/reject`, { body: {} }), 'Đã từ chối đơn nghỉ và báo giáo viên.'); }
export async function cancelLeaveAction(form: FormData): Promise<void> { await authed(); done(await api<any>(`/teacher-slots/${Number(f(form, 'slot_id'))}/cancel`, { body: {} }), 'Đã hủy lịch nghỉ.'); }
/** Duyệt nghỉ kèm cách xử lý từng buổi trùng (thay người dạy hoặc dời lịch). */
export async function resolveLeaveAction(form: FormData): Promise<void> {
  await authed();
  const acts: Record<string, any> = {};
  for (const [k, v] of form.entries()) {
    const m = /^(act|sub|date|from|to)\[(\d+)\]$/.exec(k); if (!m || typeof v !== 'string') continue;
    const a = (acts[m[2]] ??= {}); if (m[1] === 'act') a.act = v; else if (m[1] === 'sub') a.teacherId = Number(v); else a[m[1]] = v;
  }
  done(await api<any>(`/teacher-slots/${Number(f(form, 'slot_id'))}/resolve`, { body: { acts } }), 'Đã xử lý các buổi và duyệt nghỉ.');
}
