'use server';

import { redirect } from 'next/navigation';
import { FAIL_MSG } from '@/lib/biz';
import { api, apiForm, getMe } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';

async function authed() { if (!(await getMe())) redirect('/admin/dang-nhap'); }

/** Tạo bản sao lưu ngay. */
export async function backupAction(): Promise<void> {
  await authed();
  const r = await api<{ id?: number; message?: string }>('/tools/backup', { method: 'POST', body: {} });
  redirect(adminUrl('cong-cu', r.status < 400 ? { msg: `Đã tạo bản sao lưu #${r.data.id}`, type: 'success' } : { msg: r.data?.message || 'Không thể tạo bản sao lưu.', type: 'error' }));
}

/** Phục hồi dữ liệu từ tệp sao lưu (phải gõ đúng cụm xác nhận). */
export async function restoreAction(form: FormData): Promise<void> {
  await authed();
  const fd = new FormData();
  fd.append('confirm_text', String(form.get('confirm_text') ?? ''));
  const f = form.get('backup_file'); if (f instanceof Blob && f.size) fd.append('backup_file', f, 'backup.json');
  const r = await apiForm<{ message?: string }>('/tools/restore', fd);
  redirect(adminUrl('cong-cu', r.status < 400 ? { msg: 'Đã phục hồi dữ liệu.', type: 'success' } : { msg: r.data?.message || 'Phục hồi thất bại.', type: 'error' }));
}

/** Xóa dữ liệu test (chỉ quản trị cấp cao). */
export async function resetAction(form: FormData): Promise<void> {
  await authed();
  const r = await api<{ message?: string }>('/tools/reset', { body: { confirm: String(form.get('confirm') ?? '') } });
  redirect(adminUrl('dat-lai-du-lieu', { msg: r.data?.message || FAIL_MSG, type: r.status < 400 ? 'success' : 'error' }));
}
