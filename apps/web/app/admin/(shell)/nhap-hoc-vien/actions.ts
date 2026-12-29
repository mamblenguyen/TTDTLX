'use server';

import { redirect } from 'next/navigation';
import { api, getMe } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';

const FAIL = 'Chưa thực hiện được. Hãy kiểm tra lại danh sách rồi thử lại.';
export interface PreviewRow { line: number; name: string; phone: string; license: string; tinh_noi_o?: string; can_xac_nhan_tinh?: boolean; errors: string[]; dup?: string }
export interface Preview { rows: PreviewRow[]; ok: number; dup: number; bad: number; truncated?: boolean; max?: number }
export type PreviewResult = { error: string } | { preview: Preview };
export type CommitResult = { error: string } | { message: string; bad: { line: number; name: string; message: string }[] };

/** Xem trước danh sách dán từ Excel: dòng tạo được, trùng, lỗi. */
export async function previewImportAction(text: string): Promise<PreviewResult> {
  if (!(await getMe())) redirect('/admin/dang-nhap');
  const r = await api<Preview & { message?: string }>('/students-import/preview', { method: 'POST', body: { text } });
  return r.status >= 400 ? { error: r.data?.message || FAIL } : { preview: r.data };
}

/** Tạo học viên từ danh sách. Nếu mọi dòng đều tạo được thì về danh sách học viên. */
export async function commitImportAction(text: string, start: boolean): Promise<CommitResult> {
  if (!(await getMe())) redirect('/admin/dang-nhap');
  const r = await api<{ message: string; results: { ok: boolean; line: number; name: string; message: string }[] }>('/students-import/commit', { method: 'POST', body: { text, start } });
  if (r.status >= 400) return { error: (r.data as any)?.message || FAIL };
  const bad = r.data.results.filter((x) => !x.ok);
  if (!bad.length) redirect(adminUrl('hoc-vien', { msg: r.data.message, type: 'success' }));
  return { message: r.data.message, bad };
}
