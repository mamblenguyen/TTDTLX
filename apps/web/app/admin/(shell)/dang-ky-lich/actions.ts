'use server';

import { redirect } from 'next/navigation';
import { FAIL_MSG } from '@/lib/biz';
import { api, getMe } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';

const f = (form: FormData, k: string) => String(form.get(k) ?? '');
const to = (msg: string, ok: boolean): never => redirect(adminUrl('dang-ky-lich', { msg, type: ok ? 'success' : 'error' }));
async function authed() { if (!(await getMe())) redirect('/admin/dang-nhap'); }

/** Duyệt hoặc từ chối một đề nghị đăng ký / đổi lịch (nút `decision` do hộp thoại gửi kèm). */
export async function reviewBookingOneAction(form: FormData): Promise<void> {
  await authed();
  const id = Number(f(form, 'request_id')) || 0;
  const r = await api<{ message?: string }>(`/booking/${id}/review`, { body: { approve: f(form, 'decision') === 'approve', stage: f(form, 'approval_stage'), note: f(form, 'admin_note'), ...(Number(f(form, 'teacher_id')) ? { teacherId: Number(f(form, 'teacher_id')) } : {}), ...(Number(f(form, 'vehicle_id')) ? { vehicleId: Number(f(form, 'vehicle_id')) } : {}) } });
  const back = f(form, 'back');
  if (back.startsWith('/admin') && !back.startsWith('//')) { const u = new URL(back, 'http://x'); u.searchParams.set('msg', r.status < 400 ? 'Đã lưu nghiệp vụ.' : r.data?.message || FAIL_MSG); u.searchParams.set('type', r.status < 400 ? 'success' : 'error'); redirect(u.pathname + u.search); }
  to(r.status < 400 ? 'Đã lưu nghiệp vụ.' : r.data?.message || FAIL_MSG, r.status < 400);
}

/** Duyệt / từ chối hàng loạt các đề nghị đã chọn (mỗi đề nghị đúng bước duyệt của người đang đăng nhập). */
export async function bulkReviewBookingAction(form: FormData): Promise<void> {
  await authed();
  const ids = [...new Set(form.getAll('ids').map((x) => Number(x)).filter((n) => n > 0))].slice(0, 100), approve = f(form, 'decision') === 'approve';
  if (!ids.length) to('Chưa chọn đề nghị nào.', false);
  if (!approve && !f(form, 'admin_note').trim()) to('Cần ghi ý kiến khi từ chối.', false);
  const waiting = (await api<{ id: number; stage: string }[]>('/booking/waiting')).data ?? [], stage = new Map(waiting.map((e) => [e.id, e.stage]));
  let ok = 0; const fails: string[] = [];
  for (const i of ids) {
    if (!stage.has(i)) { fails.push(`#${i}: không còn chờ bạn duyệt`); continue; }
    const r = await api<{ message?: string }>(`/booking/${i}/review`, { body: { approve, stage: stage.get(i), note: f(form, 'admin_note') } });
    if (r.status < 400) ok++; else fails.push(`#${i}: ${String(r.data?.message || 'lỗi').slice(0, 90)}`);
  }
  to(`${approve ? 'Đã duyệt' : 'Đã từ chối'} ${ok}/${ids.length} đề nghị.${fails.length ? ` Chưa xử lý được: ${fails.slice(0, 3).join('; ')}${fails.length > 3 ? ` (+${fails.length - 3})` : ''}` : ''}`, !fails.length);
}
