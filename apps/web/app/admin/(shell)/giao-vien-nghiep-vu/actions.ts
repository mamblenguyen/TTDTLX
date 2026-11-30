'use server';

import { redirect } from 'next/navigation';
import { FAIL_MSG } from '@/lib/biz';
import { api, getMe } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import type { FormState } from '@/types/auth';

const ROUTES: Record<string, string> = {
  slot_weekly: '/teacher-hub/weekly', slot_review: '/teacher-hub/slot-review', schedule_propose: '/teacher-hub/propose', schedule_review: '/teacher-hub/schedule-review',
  payroll_create: '/accounting/payroll-create', payroll_review: '/accounting/payroll-review', profile: '/accounting/profile', slot_create: '/teacher-slots',
};

/** Mọi biểu mẫu của màn Lịch rảnh / đối soát giờ dạy; `business_action` cho biết gọi API nào. */
export async function teacherHubAction(_prev: FormState, form: FormData): Promise<FormState> {
  if (!(await getMe())) redirect('/admin/dang-nhap');
  const act = String(form.get('business_action') ?? ''), path = ROUTES[act];
  if (!path) return { error: 'Thao tác không thuộc màn hình này.' };
  const body: Record<string, any> = {};
  for (const [k, v] of form.entries()) {
    if (typeof v !== 'string' || k.startsWith('$ACTION') || k === 'business_action') continue;
    if (k === 'weekdays[]') (body.weekdays ??= []).push(v); else body[k] = v;
  }
  const payload = act === 'slot_create' ? { teacherId: Number(body.teacher_id), slotType: body.slot_type, dateFrom: body.date_from, dateTo: body.date_to, timeFrom: body.time_from, timeTo: body.time_to, reason: body.reason } : body;
  const r = await api<{ message?: string }>(path, { body: payload });
  if (r.status >= 400) return { error: r.data?.message || FAIL_MSG };
  redirect(adminUrl('giao-vien-nghiep-vu', { msg: 'Đã lưu nghiệp vụ.', type: 'success' }));
}
