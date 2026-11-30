'use server';

import { revalidatePath } from 'next/cache';
import { isAdmin } from '@/lib/permissions';
import { api, getMe } from '@/lib/server-api';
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
