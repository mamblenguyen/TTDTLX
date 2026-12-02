'use server';

import { redirect } from 'next/navigation';
import { FAIL_MSG } from '@/lib/biz';
import { api, getMe } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';

/** Bật / tắt cho học viên đang học lý thuyết được học sân thô và sa hình sớm. */
export async function earlyPracticeAction(form: FormData): Promise<void> {
  const me = await getMe();
  if (!me) redirect('/admin/dang-nhap');
  if (me.role !== 'admin' && me.role !== 'sap_lich') redirect(adminUrl('dashboard', { msg: 'Bạn không có quyền truy cập mục này.', type: 'error' }));
  const r = await api<{ message?: string }>(`/practice/early/${Number(form.get('studentId')) || 0}`, { body: { on: String(form.get('on') ?? '') === '1' } });
  redirect(adminUrl('hoc-som', r.status < 400 ? { msg: r.data.message, type: 'success' } : { msg: r.data?.message || FAIL_MSG, type: 'error' }));
}

/** Bật học sớm cho nhiều học viên đã tích chọn cùng lúc. */
export async function earlyManyAction(form: FormData): Promise<void> {
  const me = await getMe();
  if (!me) redirect('/admin/dang-nhap');
  if (me.role !== 'admin' && me.role !== 'sap_lich') redirect(adminUrl('dashboard', { msg: 'Bạn không có quyền truy cập mục này.', type: 'error' }));
  const ids = [...new Set(form.getAll('ids').map(Number).filter((n) => n > 0))], on = String(form.get('on') ?? '') === '1';
  if (!ids.length) redirect(adminUrl('hoc-som', { msg: 'Hãy tích chọn ít nhất một học viên.', type: 'error' }));
  let ok = 0, bad = '';
  for (const id of ids) { const r = await api<{ message?: string }>(`/practice/early/${id}`, { body: { on } }); if (r.status < 400) ok++; else bad ||= r.data?.message || FAIL_MSG; }
  redirect(adminUrl('hoc-som', { msg: `${on ? 'Đã bật' : 'Đã tắt'} học sớm cho ${ok}/${ids.length} học viên.${bad ? ' Lỗi: ' + bad : ''}`, type: ok === ids.length ? 'success' : 'error' }));
}
