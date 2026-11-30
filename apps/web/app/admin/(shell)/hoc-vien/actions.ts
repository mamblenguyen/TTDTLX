'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { encodeAccountNote } from '@/lib/account-message';
import { FAIL_MSG } from '@/lib/biz';
import { isAdmin } from '@/lib/permissions';
import { api, apiForm, getMe } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import type { FormState } from '@/types/auth';

/** Gán người phụ trách cho các học viên đã chọn (chỉ quản trị viên). */
export async function bulkOwnerAction(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await getMe();
  if (!isAdmin(me)) return { error: 'Bạn không có quyền thực hiện thao tác này.' };
  const ids = [...new Set(form.getAll('bulk_ids').map((x) => parseInt(String(x), 10)).filter((n) => n > 0))].slice(0, 500);
  if (!ids.length) return { error: 'Chọn ít nhất một học viên.' };
  const owner = parseInt(String(form.get('bulk_owner') ?? '0'), 10) || 0;
  const r = await api<{ updated: number; message?: string }>('/students/bulk-owner', { body: { ids, ownerId: owner || null } });
  if (r.status >= 400) return { error: (r.data as any)?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại.' };
  revalidatePath('/admin/hoc-vien');
  return { ok: `Đã cập nhật người phụ trách cho ${r.data.updated} học viên.` };
}

const back = (id: number, msg: string, ok: boolean, anchor: string) => adminUrl('hoc-vien', { action: 'xem', id, msg, type: ok ? 'success' : 'error' }) + anchor;

/** Lưu giấy tờ đã nhận của học viên (từ trang hồ sơ). */
export async function studentDocsAction(id: number, _p: FormState, form: FormData): Promise<FormState> {
  if (!(await getMe())) redirect('/admin/dang-nhap');
  const fd = new FormData();
  for (const [k, v] of form.entries()) if (!k.startsWith('$ACTION') && k !== 'business_action') fd.append(k, v);
  const r = await apiForm<{ message?: string }>(`/students/${id}/documents-intake`, fd);
  if (r.status >= 400) return { error: r.data?.message || FAIL_MSG };
  redirect(back(id, r.data.message ?? 'Đã lưu giấy tờ.', true, '#giay-to'));
}

/** Lưu số giờ lý thuyết online đã hoàn thành. */
export async function onlineHoursAction(id: number, _p: FormState, form: FormData): Promise<FormState> {
  if (!(await getMe())) redirect('/admin/dang-nhap');
  const r = await api<{ message?: string }>(`/students/${id}/online-hours`, { body: { operation_token: String(form.get('operation_token') ?? ''), online_hours: String(form.get('online_hours') ?? '') } });
  if (r.status >= 400) return { error: r.data?.message || FAIL_MSG };
  redirect(back(id, r.data.message ?? 'Đã lưu giờ online.', true, '#noi-dung-hoc'));
}

/** Thêm (id = 0) hoặc sửa hồ sơ học viên. Thêm mới xong: nếu có đóng trước thì mở phiếu thu; mật khẩu tự sinh được ghi chú để hiện một lần ở danh sách. */
export async function saveStudentAction(id: number, _p: FormState, form: FormData): Promise<FormState> {
  const me = await getMe();
  if (!me) redirect('/admin/dang-nhap');
  if (me.role !== 'admin' && me.role !== 'sap_lich') redirect(adminUrl('dashboard'));
  const fd = new FormData();
  for (const [k, v] of form.entries()) if (!k.startsWith('$ACTION') && k !== 'khoa_hoc_ui') fd.append(k, v);
  const r = await apiForm<{ message?: string; generatedPassword?: string; receiptId?: number }>(id ? `/students/${id}/save` : '/students/save', fd);
  if (r.status >= 400) return { error: r.data?.message || 'Không thể lưu hồ sơ học viên.' };
  if (!id && r.data.generatedPassword) await api('/drafts/note-save', { body: { text: encodeAccountNote({ phone: String(form.get('sdt') ?? ''), user: String(form.get('username') ?? '').trim(), pass: r.data.generatedPassword, name: String(form.get('ho_ten') ?? '') }) } }).catch(() => undefined);
  if (!id && r.data.receiptId) redirect(adminUrl('phieu-thu', { id: r.data.receiptId, from: 'hoc-vien', msg: r.data.message }));
  redirect(adminUrl('hoc-vien', { msg: r.data.message ?? 'Đã lưu hồ sơ.', type: 'success' }));
}

/** Lưu trữ hồ sơ (xóa mềm, giữ nguyên lịch sử học/hợp đồng/học phí), cần lý do và đối chiếu bản sửa. Chỉ quản trị viên. */
export async function archiveStudentAction(id: number, _prev: FormState, form: FormData): Promise<FormState> {
  const me = await getMe();
  if (!isAdmin(me)) return { error: 'Chỉ quản trị viên được thực hiện thao tác này.' };
  const r = await api<{ message?: string }>(`/students/${id}/archive`, { body: { revision: String(form.get('revision') ?? ''), reason: String(form.get('change_reason') ?? '') } });
  if (r.status >= 400) return { error: r.data?.message || FAIL_MSG };
  redirect(adminUrl('hoc-vien', { msg: 'Đã lưu trữ hồ sơ; lịch sử được giữ lại.', type: 'success' }));
}

/** Xóa vĩnh viễn hồ sơ chưa có lịch sử đào tạo (đã xem trước dữ liệu sẽ mất). Chỉ quản trị viên. */
export async function deleteStudentAction(id: number, _prev: FormState, form: FormData): Promise<FormState> {
  const me = await getMe();
  if (!isAdmin(me)) return { error: 'Chỉ quản trị viên được thực hiện thao tác này.' };
  const r = await api<{ message?: string }>(`/students/${id}/delete`, { body: { confirm: String(form.get('confirm') ?? '') } });
  if (r.status >= 400) return { error: r.data?.message || FAIL_MSG };
  redirect(adminUrl('hoc-vien', { msg: r.data.message, type: 'success' }));
}
