'use server';

import { redirect } from 'next/navigation';
import { FAIL_MSG } from '@/lib/biz';
import { api, getMe } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import type { FormState } from '@/types/auth';

/** Gửi nhắc nợ cho một học viên (Zalo / thư điện tử nếu đã bật). */
export async function remindDebtAction(form: FormData): Promise<void> {
  if (!(await getMe())) redirect('/admin/dang-nhap');
  const r = await api<{ message?: string }>(`/hoc-phi/remind/${Number(form.get('id'))}`, { body: {} });
  redirect(adminUrl('hoc-phi', r.status < 400 ? { msg: r.data.message ?? 'Đã gửi nhắc nợ.', type: 'success' } : { msg: r.data?.message || 'Không gửi được nhắc nợ.', type: 'error' }));
}

/** Lập phiếu thu; xong chuyển tới trang in phiếu. */
export async function collectAction(_p: FormState, form: FormData): Promise<FormState> {
  if (!(await getMe())) redirect('/admin/dang-nhap');
  const body: Record<string, string> = { action: 'thu-tien' };
  for (const [k, v] of form.entries()) if (typeof v === 'string' && !k.startsWith('$ACTION')) body[k] = v;
  const r = await api<{ message?: string; id?: number; entryId?: number }>('/hoc-phi/collect', { body });
  if (r.status >= 400) return { error: r.data?.message || FAIL_MSG };
  const msg = r.data?.message || 'Đã lập phiếu thu.';
  if (r.data?.id) redirect(adminUrl('phieu-thu', { id: r.data.id, msg }));
  if (r.data?.entryId) redirect(adminUrl('phieu-thu', { id: r.data.entryId, loai: 'phu-phi', msg }));
  redirect(adminUrl('hoc-phi', { msg, type: 'success' }));
}

/** Xóa phiếu thu nhập sai (chỉ quản trị viên, phiếu chưa có lịch sử ràng buộc). */
export async function deleteReceiptAction(id: number, _p: FormState, form: FormData): Promise<FormState> {
  const me = await getMe();
  if (!me) redirect('/admin/dang-nhap');
  if (me.role !== 'admin') redirect(adminUrl('dashboard', { msg: 'Chỉ quản trị viên được thực hiện thao tác này.', type: 'error' }));
  const r = await api<{ message?: string }>(`/hoc-phi/delete-receipt/${id}`, { body: { confirm: String(form.get('confirm') ?? ''), reason: String(form.get('reason') ?? '') } });
  if (r.status >= 400) return { error: r.data?.message || FAIL_MSG };
  redirect(adminUrl('hoc-phi', { msg: r.data.message ?? 'Đã xóa phiếu thu.', type: 'success' }));
}
