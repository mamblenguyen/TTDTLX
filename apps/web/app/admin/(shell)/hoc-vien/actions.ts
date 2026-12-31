'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { encodeAccountNote } from '@/lib/account-message';
import { FAIL_MSG } from '@/lib/biz';
import { isAdmin, isOffice } from '@/lib/permissions';
import { api, apiForm, getMe } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import type { FormState } from '@/types/auth';

/** Gán người phụ trách cho các học viên đã chọn (chỉ quản trị viên). */
export async function bulkOwnerAction(_prev: FormState, form: FormData): Promise<FormState> {
  const me = await getMe();
  const ids = [...new Set(form.getAll('bulk_ids').map((x) => parseInt(String(x), 10)).filter((n) => n > 0))].slice(0, 500), kind = String(form.get('bulk_action') ?? 'owner');
  if (kind === 'docs-on' || kind === 'docs-off') {   // Đủ giấy tờ hàng loạt: quản trị và sắp lịch
    if (!isOffice(me)) return { error: 'Bạn không có quyền thực hiện thao tác này.' };
    if (!ids.length) return { error: 'Chọn ít nhất một học viên.' };
    const d = await api<{ message?: string }>('/students/du-giay-to', { body: { ids, on: kind === 'docs-on' } });
    if (d.status >= 400) return { error: (d.data as any)?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại.' };
    revalidatePath('/admin/hoc-vien');
    return { ok: d.data.message || 'Đã cập nhật.' };
  }
  if (!isAdmin(me)) return { error: 'Bạn không có quyền thực hiện thao tác này.' };
  if (!ids.length) return { error: 'Chọn ít nhất một học viên.' };
  const owner = parseInt(String(form.get('bulk_owner') ?? '0'), 10) || 0;
  const r = await api<{ updated: number; message?: string }>('/students/bulk-owner', { body: { ids, ownerId: owner || null } });
  if (r.status >= 400) return { error: (r.data as any)?.message || 'Chưa thực hiện được. Hãy kiểm tra lại thông tin rồi thử lại.' };
  revalidatePath('/admin/hoc-vien');
  return { ok: `Đã cập nhật người phụ trách cho ${r.data.updated} học viên.` };
}

/** Nút "Đủ giấy tờ" / "Bỏ đánh dấu" ở hồ sơ học viên. */
export async function docsCompleteAction(form: FormData): Promise<void> {
  if (!(await getMe())) redirect('/admin/dang-nhap');
  const id = Number(form.get('id')) || 0, on = form.get('on') === '1';
  const r = await api<{ message?: string }>(`/students/${id}/du-giay-to`, { body: { on } });
  redirect(adminUrl('hoc-vien', { action: 'xem', id, msg: r.status < 400 ? r.data.message : (r.data as any)?.message || 'Chưa thực hiện được.', type: r.status < 400 ? 'success' : 'error' }));
}

/** Nút "Đánh dấu hồ sơ thử" ở hồ sơ học viên (dữ liệu thử không lẫn số liệu thật). */
export async function hoSoThuAction(form: FormData): Promise<void> {
  if (!(await getMe())) redirect('/admin/dang-nhap');
  const id = Number(form.get('id')) || 0, on = form.get('on') === '1';
  const r = await api<{ message?: string }>('/students/ho-so-thu', { body: { ids: [id], on } });
  redirect(adminUrl('hoc-vien', { action: 'xem', id, msg: r.status < 400 ? r.data.message : (r.data as any)?.message || 'Chưa thực hiện được.', type: r.status < 400 ? 'success' : 'error' }));
}

/** Nút "Bằng đã về" / "Bỏ đánh dấu": n8n báo học viên đến nhận bằng. */
export async function bangVeAction(form: FormData): Promise<void> {
  if (!(await getMe())) redirect('/admin/dang-nhap');
  const id = Number(form.get('id')) || 0, on = form.get('on') === '1', s = (k: string) => String(form.get(k) ?? '');
  const r = await api<{ message?: string }>(`/students/${id}/bang-ve`, { body: { on, nhanTu: s('nhanTu'), diaDiem: s('diaDiem'), giayTo: s('giayTo') } });
  redirect(adminUrl('hoc-vien', { action: 'xem', id, msg: r.status < 400 ? r.data.message : (r.data as any)?.message || 'Chưa thực hiện được.', type: r.status < 400 ? 'success' : 'error' }));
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

/** Thêm (id = 0) hoặc sửa hồ sơ học viên. Thêm mới xong: mở trang "Đã thêm học viên" (tài khoản hiện một lần, link in phiếu thu, việc cần làm tiếp). */
export async function saveStudentAction(id: number, _p: FormState, form: FormData): Promise<FormState> {
  const me = await getMe();
  if (!me) redirect('/admin/dang-nhap');
  if (me.role !== 'admin' && me.role !== 'sap_lich') redirect(adminUrl('dashboard'));
  const fd = new FormData();
  for (const [k, v] of form.entries()) if (!k.startsWith('$ACTION') && k !== 'khoa_hoc_ui' && k !== 'da_dong_ui') fd.append(k, v);
  fd.set('loi_tung_o', '1');
  const r = await apiForm<{ id?: number; message?: string; generatedPassword?: string; receiptId?: number }>(id ? `/students/${id}/save` : '/students/save', fd);
  if (r.status >= 400) return { error: r.data?.message || 'Không thể lưu hồ sơ học viên.', loi: (r.data as { loi?: Record<string, string> })?.loi };
  if (!id && r.data.generatedPassword) await api('/drafts/note-save', { body: { text: encodeAccountNote({ phone: String(form.get('sdt') ?? ''), user: String(form.get('username') ?? '').trim() || String(form.get('sdt') ?? '').replace(/\D+/g, ''), pass: r.data.generatedPassword, name: String(form.get('ho_ten') ?? '') }) } }).catch(() => undefined);
  if (!id && r.data.id) redirect(adminUrl('hoc-vien', { action: 'da-tao', id: r.data.id, pt: r.data.receiptId || undefined, msg: r.data.message ?? 'Đã thêm học viên.', type: 'success' }));
  redirect(adminUrl('hoc-vien', { msg: r.data.message ?? 'Đã lưu hồ sơ.', type: 'success' }));
}

export interface HoSoTrung { id: number; ten: string; ma: string; trang_thai: string; hang: string }
/** Trong lúc nhập: tìm hồ sơ đã có cùng số điện thoại hoặc CCCD (gửi trong thân yêu cầu, không nằm trên địa chỉ). */
export async function kiemTrungAction(b: { sdt?: string; cccd?: string; bo?: number }): Promise<{ sdt: HoSoTrung[]; cccd: HoSoTrung[] }> {
  if (!isOffice(await getMe())) return { sdt: [], cccd: [] };
  const r = await api<{ sdt: HoSoTrung[]; cccd: HoSoTrung[] }>('/students/kiem-trung', { body: { sdt: String(b?.sdt ?? ''), cccd: String(b?.cccd ?? ''), bo: Number(b?.bo) || 0 } });
  return r.status < 400 ? r.data : { sdt: [], cccd: [] };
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
