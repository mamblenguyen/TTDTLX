'use server';

import { redirect } from 'next/navigation';
import { FAIL_MSG } from '@/lib/biz';
import { api, getMe } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';

const to = (args: Record<string, string | number | undefined>): never => redirect(adminUrl('xep-san-tho', args));

/** Thêm các học viên đã tích vào các buổi sân thô đã chọn (mỗi cặp học viên × buổi được kiểm tra lại đủ quy tắc: trùng lịch, số chỗ, thầy, xe). */
export async function addToGroupsAction(form: FormData): Promise<void> {
  const me = await getMe();
  if (!me) redirect('/admin/dang-nhap');
  if (me.role !== 'admin' && me.role !== 'sap_lich') redirect(adminUrl('dashboard', { msg: 'Bạn không có quyền truy cập mục này.', type: 'error' }));
  const gs = [...new Set(form.getAll('g').map(Number).filter((n) => n > 0))], ss = [...new Set(form.getAll('s').map(Number).filter((n) => n > 0))];
  if (!gs.length || !ss.length) to({ msg: 'Hãy tích chọn ít nhất một buổi sân thô và một học viên để thêm.', type: 'error' });
  let ok = 0; const bad: string[] = [];
  for (const g of gs) for (const s of ss) {
    const r = await api<{ message?: string }>('/practice/schedule', { body: { studentId: s, category: 'san_tho', joinSessionId: g } });
    if (r.status < 400) ok++; else if (bad.length < 3) bad.push(String((r.data as any)?.message ?? FAIL_MSG));
  }
  to({ msg: `Đã thêm ${ok}/${gs.length * ss.length} lượt học viên vào buổi sân thô và báo học viên.${bad.length ? ' Không thêm được: ' + [...new Set(bad)].join(' ') : ''}`, type: ok === gs.length * ss.length ? 'success' : ok ? 'error' : 'error' });
}

/** Chọn lại ngày (và thầy, giờ) cho các buổi sân thô đã tích; mỗi buổi được kiểm tra lại trùng giờ thầy, xe, học viên. */
export async function rescheduleAction(form: FormData): Promise<void> {
  const me = await getMe();
  if (!me) redirect('/admin/dang-nhap');
  if (me.role !== 'admin' && me.role !== 'sap_lich') redirect(adminUrl('dashboard', { msg: 'Bạn không có quyền truy cập mục này.', type: 'error' }));
  const ids = [...new Set(form.getAll('r').map(Number).filter((n) => n > 0))];
  if (!ids.length) to({ msg: 'Hãy tích chọn ít nhất một buổi sân thô để đổi.', type: 'error' });
  const teacherId = Number(form.get('teacherId')) || 0, startTime = String(form.get('startTime') ?? '');
  const items = ids.map((id) => ({ id, date: String(form.get('d_' + id) ?? ''), ...(startTime ? { startTime } : {}), ...(teacherId ? { teacherId } : {}) }));
  const r = await api<{ message?: string; okCount: number; failCount: number; results: { id: number; ok: boolean; message: string }[] }>('/practice/san-tho-groups/reschedule', { body: { items } });
  if (r.status >= 400) to({ msg: (r.data as any)?.message || FAIL_MSG, type: 'error' });
  const bad = r.data.results.filter((x) => !x.ok).slice(0, 3).map((x) => x.message);
  to({ msg: r.data.message + (bad.length ? ' Lỗi: ' + [...new Set(bad)].join(' ') : ''), type: r.data.failCount ? 'error' : 'success' });
}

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
