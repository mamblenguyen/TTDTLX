'use server';

import { redirect } from 'next/navigation';
import { FAIL_MSG } from '@/lib/biz';
import { api, getMe } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';

const to = (args: Record<string, string | number | undefined>): never => redirect(adminUrl('xep-san-tho', args));

/** Lưu các buổi sân thô đã chọn trong bản xem trước và báo học viên, thầy một lượt. */
export async function confirmSanThoAction(form: FormData): Promise<void> {
  const me = await getMe();
  if (!me) redirect('/admin/dang-nhap');
  if (me.role !== 'admin' && me.role !== 'sap_lich') redirect(adminUrl('dashboard', { msg: 'Bạn không có quyền truy cập mục này.', type: 'error' }));
  let all: { key: string }[] = []; try { all = JSON.parse(String(form.get('data') ?? '')); } catch { /* dữ liệu hỏng */ }
  const picked = new Set(form.getAll('pick').map(String)), items = (Array.isArray(all) ? all : []).filter((i) => picked.has(String(i.key)));
  if (!items.length) to({ msg: 'Chưa chọn buổi nào để xếp.', type: 'error' });
  const r = await api<{ message?: string; okCount: number; failCount: number; results: { ok: boolean; message: string }[] }>('/practice/plan/confirm', { body: { items } });
  if (r.status >= 400) to({ msg: (r.data as any)?.message || FAIL_MSG, type: 'error' });
  const bad = r.data.results.filter((x) => !x.ok).slice(0, 3).map((x) => x.message).join(' ');
  to({ msg: r.data.message + (bad ? ` Lỗi: ${bad}` : ''), type: r.data.okCount ? (r.data.failCount ? 'error' : 'success') : 'error' });
}
