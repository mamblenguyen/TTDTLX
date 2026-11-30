'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getMe, getShellData } from '@/lib/server-api';
import { isStudent } from '@/lib/permissions';

/** Bộ lọc chi nhánh trên thanh menu: lưu lựa chọn vào cookie (rỗng = tất cả) rồi quay lại trang đang xem. */
export async function setBranchFilterAction(form: FormData): Promise<void> {
  const me = await getMe();
  if (!me || isStudent(me)) redirect('/admin');
  const ids = form.getAll('chi_nhanh[]').map((x) => parseInt(String(x), 10)).filter((x) => x > 0);
  const total = (await getShellData(me)).branch?.branches.length ?? 0;
  const value = !ids.length || ids.length >= total ? '' : ids.join('_');
  if (value) cookies().set('dtlx_branch', value, { path: '/', sameSite: 'lax', httpOnly: true, maxAge: 60 * 60 * 24 * 30 }); else cookies().set('dtlx_branch', '', { path: '/', sameSite: 'lax', httpOnly: true, maxAge: 0 });
  const back = String(form.get('back') ?? '');
  redirect(back.startsWith('/admin') && !back.startsWith('//') ? back : '/admin');
}
