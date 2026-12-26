'use server';

import { redirect } from 'next/navigation';
import { FAIL_MSG } from '@/lib/biz';
import { api, getMe } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';

const f = (form: FormData, k: string) => String(form.get(k) ?? '');
async function office() {
  const me = await getMe();
  if (!me) redirect('/admin/dang-nhap');
  if (me.role !== 'admin' && me.role !== 'sap_lich') redirect(adminUrl('dashboard', { msg: 'Bạn không có quyền truy cập mục này.', type: 'error' }));
  return me;
}
const to = (args: Record<string, string | number | undefined>): never => redirect(adminUrl('xep-thuc-hanh', args));

/** Đổi lựa chọn học sân thô của một học viên. */
export async function wantSanThoAction(form: FormData): Promise<void> {
  await office();
  const r = await api<{ message?: string }>(`/practice/san-tho/${Number(f(form, 'studentId'))}`, { body: { want: f(form, 'want') } });
  to(r.status < 400 ? { msg: r.data.message, type: 'success' } : { msg: r.data?.message || FAIL_MSG, type: 'error' });
}
/** Chọn lại ngày (và thầy, giờ) cho các buổi sa hình, đường trường đã tích; mỗi buổi được kiểm tra lại trùng giờ thầy, xe, học viên. */
export async function reschedulePracticeAction(form: FormData): Promise<void> {
  await office();
  const ids = [...new Set(form.getAll('r').map(Number).filter((n) => n > 0))];
  if (!ids.length) to({ msg: 'Hãy tích chọn ít nhất một buổi để đổi.', type: 'error' });
  const teacherId = Number(form.get('teacherId')) || 0, startTime = String(form.get('startTime') ?? '');
  const items = ids.map((id) => ({ id, date: String(form.get('d_' + id) ?? ''), ...(startTime ? { startTime } : {}), ...(teacherId ? { teacherId } : {}) }));
  const r = await api<{ message?: string; failCount: number; results: { ok: boolean; message: string }[] }>('/practice/sessions/reschedule', { body: { items } });
  if (r.status >= 400) to({ msg: (r.data as any)?.message || FAIL_MSG, type: 'error' });
  const bad = r.data.results.filter((x) => !x.ok).slice(0, 3).map((x) => x.message);
  to({ msg: r.data.message + (bad.length ? ' Lỗi: ' + [...new Set(bad)].join(' ') : ''), type: r.data.failCount ? 'error' : 'success' });
}
/** Bật / tắt cho học viên đang học lý thuyết được học sân thô và sa hình sớm. */
export async function earlyPracticeAction(form: FormData): Promise<void> {
  await office();
  const r = await api<{ message?: string }>(`/practice/early/${Number(f(form, 'studentId'))}`, { body: { on: f(form, 'on') === '1' } });
  to(r.status < 400 ? { msg: r.data.message, type: 'success' } : { msg: r.data?.message || FAIL_MSG, type: 'error' });
}
/** Cấu hình sân thô (chỉ quản trị viên): số học viên tối đa mỗi buổi và thời lượng gợi ý. */
export async function practiceConfigAction(form: FormData): Promise<void> {
  const me = await office();
  if (me.role !== 'admin') to({ msg: 'Chỉ quản trị viên được đổi cấu hình.', type: 'error' });
  const r = await api<{ message?: string }>('/practice/config', { method: 'PUT', body: { sanThoMax: Number(f(form, 'sanThoMax')), sanThoDuration: Number(f(form, 'sanThoDuration')), sanThoAuto: f(form, 'sanThoAuto') === '1', earlyDat: f(form, 'earlyDat') === '1' } });
  to(r.status < 400 ? { msg: r.data.message, type: 'success' } : { msg: r.data?.message || FAIL_MSG, type: 'error' });
}
/** Nhắc học viên phần thực hành còn thiếu. */
export async function remindPracticeAction(form: FormData): Promise<void> {
  await office();
  const r = await api<{ message?: string }>(`/practice/remind/${Number(f(form, 'studentId'))}`, { body: {} });
  to(r.status < 400 ? { msg: r.data.message, type: 'success' } : { msg: r.data?.message || FAIL_MSG, type: 'error' });
}
/** Xếp một buổi thực hành (hoặc ghép vào buổi sân thô có sẵn) rồi quay lại trang gợi ý. */
export async function schedulePracticeAction(form: FormData): Promise<void> {
  await office();
  const id = Number(f(form, 'studentId')) || 0, [loai, dur] = f(form, 'back').split('|');
  const r = await api<{ message?: string }>('/practice/schedule', { body: { studentId: id, category: f(form, 'category'), date: f(form, 'date'), start: f(form, 'start'), end: f(form, 'end'), teacherId: f(form, 'teacherId'), vehicleId: f(form, 'vehicleId'), joinSessionId: f(form, 'joinSessionId') } });
  to({ id, loai: loai || undefined, dur: dur || undefined, ...(r.status < 400 ? { msg: r.data.message, type: 'success' } : { msg: r.data?.message || FAIL_MSG, type: 'error' }) });
}
/** Xếp trọn gói: lưu các buổi đã chọn và báo học viên một lượt. */
export async function confirmPlanAction(form: FormData): Promise<void> {
  await office();
  let all: { key: string }[] = []; try { all = JSON.parse(f(form, 'data')); } catch { /* dữ liệu hỏng */ }
  const picked = new Set(form.getAll('pick').map(String)), items = (Array.isArray(all) ? all : []).filter((i) => picked.has(String(i.key)));
  if (!items.length) to({ msg: 'Chưa chọn buổi nào để xếp.', type: 'error' });
  const r = await api<{ message?: string; okCount: number; failCount: number; results: { ok: boolean; message: string }[] }>('/practice/plan/confirm', { body: { items } });
  if (r.status >= 400) to({ msg: (r.data as any)?.message || FAIL_MSG, type: 'error' });
  const bad = r.data.results.filter((x) => !x.ok).slice(0, 3).map((x) => x.message).join(' ');
  to({ msg: r.data.message + (bad ? ` Lỗi: ${bad}` : ''), type: r.data.okCount ? (r.data.failCount ? 'error' : 'success') : 'error' });
}
const BACK_OK = ['xep-thuc-hanh', 'chay-tu-dong', 'xep-san-tho'];
const backTo = (form: FormData) => { const b = f(form, 'back'); const slug = BACK_OK.includes(b) ? b : 'xep-thuc-hanh'; return (args: Record<string, string | number | undefined>): never => redirect(adminUrl(slug, args)); };
/** Duyệt đề xuất sân thô tự động của một học viên: lưu các buổi đề xuất và báo học viên, thầy một lượt. */
export async function approveProposalAction(form: FormData): Promise<void> {
  await office();
  const to = backTo(form);
  const r = await api<{ message?: string; okCount?: number; failCount?: number; results?: { ok: boolean; message: string }[] }>(`/practice/proposals/${Number(f(form, 'studentId'))}/approve`, { body: { category: f(form, 'category'),} });
  if (r.status >= 400) to({ msg: (r.data as any)?.message || FAIL_MSG, type: 'error' });
  const bad = (r.data.results ?? []).filter((x) => !x.ok).slice(0, 3).map((x) => x.message).join(' ');
  to({ msg: (r.data.message ?? 'Đã duyệt.') + (bad ? ` Lỗi: ${bad}` : ''), type: r.data.okCount ? (r.data.failCount ? 'error' : 'success') : 'error' });
}
/** Duyệt nhiều đề xuất đang hiện (nút "Duyệt tất cả đang lọc"); `onlyNoDebt` = bỏ qua học viên còn nợ học phí. */
export async function approveManyProposalsAction(form: FormData): Promise<void> {
  await office();
  const to = backTo(form), ids = f(form, 'ids').split(',').map(Number).filter((x) => x > 0);
  const r = await api<{ message?: string; okCount?: number; failCount?: number; results?: { ok: boolean; message: string }[] }>('/practice/proposals/approve-many', { body: { category: f(form, 'category'), studentIds: ids, onlyNoDebt: f(form, 'onlyNoDebt') === '1' } });
  if (r.status >= 400) to({ msg: (r.data as any)?.message || FAIL_MSG, type: 'error' });
  const bad = (r.data.results ?? []).filter((x) => !x.ok).slice(0, 3).map((x) => x.message).join(' ');
  to({ msg: (r.data.message ?? 'Đã duyệt.') + (bad ? ` Chưa duyệt: ${bad}` : ''), type: r.data.okCount ? (r.data.failCount ? 'error' : 'success') : 'error' });
}
/** Bỏ đề xuất sân thô (tùy chọn: không đề xuất nữa cho học viên này). */
export async function dismissProposalAction(form: FormData): Promise<void> {
  await office();
  const to = backTo(form);
  const r = await api<{ message?: string }>(`/practice/proposals/${Number(f(form, 'studentId'))}/dismiss`, { body: { off: f(form, 'off') === '1', category: f(form, 'category') } });
  to(r.status < 400 ? { msg: r.data.message, type: 'success' } : { msg: r.data?.message || FAIL_MSG, type: 'error' });
}

const idsOf = (form: FormData) => [...new Set(f(form, 'ids').split(',').map(Number).filter((n) => n > 0))];
const toGroup = (ids: number[], extra: Record<string, string | undefined>): never => redirect(adminUrl('xep-thuc-hanh', { nhom: 'thi_thu', ...(ids.length ? { ids: ids.join(',') } : {}), ...extra }));
/** Mở một buổi thi thử riêng (chưa cần học viên); bấm "Tạo và ghép" thì ghép luôn các học viên đã chọn. */
export async function createGroupSessionAction(form: FormData): Promise<void> {
  await office();
  const ids = idsOf(form);
  const r = await api<{ message?: string; session?: { id: number } }>('/practice/group-sessions', { body: { category: 'thi_thu', date: f(form, 'date'), start: f(form, 'start'), end: f(form, 'end'), teacherId: f(form, 'teacherId'), vehicleId: f(form, 'vehicleId'), location: f(form, 'location') } });
  if (r.status >= 400 || !r.data.session) toGroup(ids, { msg: r.data?.message || FAIL_MSG, type: 'error' });
  if (f(form, 'join') === '1' && ids.length) {
    const j = await api<{ message?: string }>('/practice/group-sessions/join', { body: { sessionId: r.data.session!.id, studentIds: ids } });
    toGroup([], { msg: `${r.data.message?.split('. ')[0]}. ${j.data?.message ?? ''}`, type: j.status < 400 ? 'success' : 'error' });
  }
  toGroup(ids, { msg: r.data.message, type: 'success' });
}
/** Ghép toàn bộ học viên đã chọn vào một buổi thi thử có sẵn. */
export async function joinGroupSessionAction(form: FormData): Promise<void> {
  await office();
  const ids = idsOf(form);
  const r = await api<{ message?: string; okCount?: number }>('/practice/group-sessions/join', { body: { sessionId: Number(f(form, 'sessionId')) || 0, studentIds: ids } });
  if (r.status < 400 && r.data.okCount) toGroup([], { msg: r.data.message, type: 'success' });
  toGroup(ids, { msg: r.data?.message || FAIL_MSG, type: 'error' });
}
