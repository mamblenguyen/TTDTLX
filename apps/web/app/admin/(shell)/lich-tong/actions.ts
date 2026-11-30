'use server';

import { redirect } from 'next/navigation';
import { api, getMe } from '@/lib/server-api';

export type SaveResult = { ok: true; token?: string } | { ok: false; message: string };

/** Xếp một buổi thực hành từ Lịch tổng (cùng API ghi lịch với trang Lịch). */
export async function saveBoardSessionAction(fields: Record<string, string | number>): Promise<SaveResult> {
  if (!(await getMe())) redirect('/admin/dang-nhap');
  const body: Record<string, string> = { calendar_action: 'save', id: '', revision: '', loai: 'Thực hành', so_km: '0' };
  for (const [k, v] of Object.entries(fields)) body[k] = String(v);
  const r = await api<{ operation_token?: string; message?: string }>('/calendar/write', { body });
  if (r.status >= 400) return { ok: false, message: r.data?.message || 'Không lưu được lịch.' };
  return { ok: true, token: r.data?.operation_token };
}
