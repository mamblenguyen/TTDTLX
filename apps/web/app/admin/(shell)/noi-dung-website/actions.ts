'use server';

import { redirect } from 'next/navigation';
import { FAIL_MSG } from '@/lib/biz';
import { api, getMe } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import type { FormState } from '@/types/auth';

/** Gom FormData thành body lồng nhau như PHP: `nd[0][ten]` → { nd: { 0: { ten } } }, `a[]` → mảng. */
function nested(form: FormData): Record<string, any> {
  const b: Record<string, any> = {};
  for (const [k, v] of form.entries()) {
    if (typeof v !== 'string' || k.startsWith('$ACTION')) continue;
    if (k.endsWith('[]')) { (b[k.slice(0, -2)] ??= []).push(v); continue; }
    const m = /^([^[]+)((?:\[[^\]]*\])+)$/.exec(k);
    if (!m) { b[k] = v; continue; }
    const parts = [m[1], ...[...m[2].matchAll(/\[([^\]]*)\]/g)].map((x) => x[1])];
    let cur: any = b; parts.forEach((p, i) => { if (i === parts.length - 1) cur[p] = v; else cur = cur[p] ??= {}; });
  }
  return b;
}
async function authed() { if (!(await getMe())) redirect('/admin/dang-nhap'); }

/** Tạo (id = 0) hoặc sửa khóa học. */
export async function saveCourseAction(id: number, _p: FormState, form: FormData): Promise<FormState> {
  await authed();
  const r = await api<{ message?: string }>(id ? `/course-form/${id}/save` : '/course-form/save', { body: nested(form) });
  if (r.status >= 400) return { error: r.data?.message || FAIL_MSG };
  redirect(adminUrl('noi-dung-website', { msg: r.data.message ?? 'Đã lưu khóa học.', type: 'success' }));
}

/** Lưu nội dung học của khóa; `load_preset` thay toàn bộ bằng mẫu theo hạng. */
export async function saveCurriculumAction(id: number, form: FormData): Promise<void> {
  await authed();
  const r = await api<{ message?: string }>(`/course-form/${id}/curriculum`, { body: nested(form) });
  redirect(adminUrl('noi-dung-website', { action: 'course-edit', id, tab: 'noi-dung', ...(r.status < 400 ? { msg: r.data.message, type: 'success' } : { msg: r.data?.message || FAIL_MSG, type: 'error' }) }));
}

/** Chuyển khóa học vào thùng rác. */
export async function deleteCourseAction(form: FormData): Promise<void> {
  await authed();
  const r = await api<{ message?: string }>(`/course-form/${Number(form.get('id'))}/delete`, { body: {} });
  redirect(adminUrl('noi-dung-website', r.status < 400 ? { msg: r.data.message, type: 'success' } : { msg: r.data?.message || FAIL_MSG, type: 'error' }));
}
