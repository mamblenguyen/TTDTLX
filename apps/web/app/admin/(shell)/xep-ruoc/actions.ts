'use server';

import { redirect } from 'next/navigation';
import { FAIL_MSG } from '@/lib/biz';
import { api, getMe } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';

const f = (form: FormData, k: string) => String(form.get(k) ?? '');
async function office() {
  const me = await getMe();
  if (!me) redirect('/admin/dang-nhap');
  if (me.role !== 'admin' && me.role !== 'sap_lich') redirect(adminUrl('dashboard', { msg: 'Bạn không có quyền truy cập mục này.', type: 'error' }));
  return me;
}

/** Ghép yêu cầu rước vào một buổi DAT có sẵn (kéo dài buổi, báo học viên và thầy). */
export async function assignPickupAction(form: FormData): Promise<void> {
  await office();
  const id = Number(f(form, 'id')) || 0;
  const r = await api<{ message?: string }>(`/pickup/${id}/assign`, { body: { datSessionId: f(form, 'datSessionId'), extraMinutes: f(form, 'extraMinutes'), address: f(form, 'address') } });
  if (r.status < 400) redirect(adminUrl('xep-ruoc', { msg: r.data.message, type: 'success' }));
  redirect(adminUrl('xep-ruoc', { id, extra: f(form, 'extraMinutes'), msg: (r.data as any)?.message || FAIL_MSG, type: 'error' }));
}

/** Ghép rước cho mọi yêu cầu đã có điểm đón và có buổi DAT cùng ngày ghép được (một lần bấm). */
export async function assignAllPickupAction(): Promise<void> {
  await office();
  const r = await api<{ message?: string }>('/pickup/assign-all', { body: {} });
  redirect(adminUrl('xep-ruoc', r.status < 400 ? { msg: r.data.message, type: 'success' } : { msg: (r.data as any)?.message || FAIL_MSG, type: 'error' }));
}

/** Gỡ ghép rước khỏi buổi DAT (trả lại giờ kết thúc cũ). */
export async function cancelPickupAction(form: FormData): Promise<void> {
  await office();
  const r = await api<{ message?: string }>(`/pickup/${Number(f(form, 'id'))}/cancel`, { body: {} });
  redirect(adminUrl('xep-ruoc', r.status < 400 ? { msg: r.data.message, type: 'success' } : { msg: (r.data as any)?.message || FAIL_MSG, type: 'error' }));
}

/** Bước c: xếp buổi DAT mới (điểm đến = tỉnh của học viên) cho học viên đang chờ DAT rồi ghép chặng rước. */
export async function newDatPickupAction(form: FormData): Promise<void> {
  await office();
  const id = Number(f(form, 'id')) || 0;
  const r = await api<{ message?: string }>(`/pickup-route/${id}/new-dat`, { body: { studentId: f(form, 'studentId'), teacherId: f(form, 'teacherId'), vehicleId: f(form, 'vehicleId'), date: f(form, 'date'), start: f(form, 'start'), address: f(form, 'address') } });
  if (r.status < 400) redirect(adminUrl('xep-ruoc', { msg: r.data.message, type: 'success' }));
  redirect(adminUrl('xep-ruoc', { id, msg: (r.data as any)?.message || FAIL_MSG, type: 'error' }));
}

/** Đặt / bỏ "học viên tự lo" (tự đi hoặc tự về) và "về hôm sau" cho một chặng. */
export async function flagPickupAction(form: FormData): Promise<void> {
  await office();
  const id = Number(f(form, 'id')) || 0, key = f(form, 'key'), on = f(form, 'on') === '1';
  const r = await api<{ message?: string }>(`/pickup/${id}/flag`, { body: { [key === 'veHomSau' ? 'veHomSau' : 'tuLo']: on } });
  redirect(adminUrl('xep-ruoc', r.status < 400 ? { msg: r.data.message, type: 'success' } : { msg: (r.data as any)?.message || FAIL_MSG, type: 'error' }));
}

/** Bỏ cờ "học viên xin đổi" / "cần ghép lại" sau khi đã xử lý. */
export async function clearPickupAction(form: FormData): Promise<void> {
  await office();
  const r = await api<{ message?: string }>(`/pickup/${Number(f(form, 'id'))}/clear`, { body: {} });
  redirect(adminUrl('xep-ruoc', r.status < 400 ? { msg: r.data.message, type: 'success' } : { msg: (r.data as any)?.message || FAIL_MSG, type: 'error' }));
}
