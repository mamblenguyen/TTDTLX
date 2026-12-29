'use server';

import { redirect } from 'next/navigation';
import { FAIL_MSG } from '@/lib/biz';
import { api, getMe } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';

const to = (msg: string, ok: boolean): never => redirect(adminUrl('duyet-ly-thuyet', { msg, type: ok ? 'success' : 'error' }));

/** Lưu lựa chọn hình thức học (do=save) hoặc duyệt & xếp lịch cho học viên đã có hình thức học (do=approve). */
export async function theoryApprovalAction(form: FormData): Promise<void> {
  if (!(await getMe())) redirect('/admin/dang-nhap');
  const kind = String(form.get('do') ?? ''), name = (id: string) => String(form.get(`name_${id}`) ?? `#${id}`);
  if (kind === 'save') {
    let n = 0; const errs: string[] = [];
    for (const [k, v] of form.entries()) {
      const m = /^mode_(\d+)$/.exec(k); if (!m) continue;
      const r = await api<{ message?: string }>(`/theory/students/${m[1]}/choose`, { body: { mode: String(v) } });
      if (r.status < 400) n++; else errs.push(`${name(m[1])}: ${r.data?.message || FAIL_MSG}`);
    }
    if (errs.length) to(`Đã lưu ${n} lựa chọn. Lỗi: ${errs.join('; ')}`, false);
    to(`Đã lưu lựa chọn của ${n} học viên (chưa xếp lịch).`, true);
  }
  const items = [...form.entries()].map(([k, v]) => ({ m: /^mode_(\d+)$/.exec(k), mode: String(v) })).filter((x) => x.m && x.mode).map((x) => ({ studentId: Number(x.m![1]), mode: x.mode, batDau: String(form.get(`batdau_${x.m![1]}`) ?? '') }));
  if (!items.length) to('Chưa có học viên nào được chọn hình thức học để duyệt.', false);
  const r = await api<{ okCount: number; results: { ok: boolean; studentId: number; message: string }[]; message?: string }>('/theory/approve', { body: { items } });
  if (r.status >= 400) to(r.data?.message || FAIL_MSG, false);
  const bad = r.data.results.filter((x) => !x.ok).map((x) => `${name(String(x.studentId))}: ${x.message}`);
  if (bad.length) to(`Đã xếp lịch cho ${r.data.okCount} học viên. Chưa xếp được: ${bad.join('; ')}`, false);
  to(`Đã duyệt và xếp lịch lý thuyết cho ${r.data.okCount} học viên.`, true);
}
