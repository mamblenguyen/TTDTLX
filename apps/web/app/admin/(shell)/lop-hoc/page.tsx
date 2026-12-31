import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { ClassForm } from '@/components/classes/ClassForm';
import { ClassTable } from '@/components/classes/ClassTable';
import { HangFilter } from '@/components/ui/HangFilter';
import { parseHang } from '@/lib/hang';
import { PageHeader } from '@/components/layout/PageHeader';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { LinkButton } from '@/components/ui/Panel';
import { isHiddenPage } from '@/lib/menu-data.ts';
import { numberFormat } from '@/lib/format';
import { canAccessModule, isOffice, isStudent, needsModule } from '@/lib/permissions';
import { api, getMe, getShellData } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import type { ClassFormData, ClassList } from '@/types/class';

export const metadata: Metadata = { title: 'Lớp học' };

/** Lớp học: danh sách, thêm, sửa (xóa là server action). Thao tác khác vẫn qua trang cũ nhờ middleware. */
export default async function ClassesPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  const me = await getMe();
  if (!me) redirect('/admin/dang-nhap');
  if (isStudent(me) || isHiddenPage('lop-hoc')) redirect('/admin');
  if (needsModule('lop-hoc') && !canAccessModule(me, 'lop-hoc')) redirect(adminUrl('dashboard', { msg: 'Bạn không có quyền truy cập mục này. Vui lòng liên hệ Quản trị viên cấp cao để được cấp quyền.', type: 'error' }));
  const shell = await getShellData(me), action = searchParams.action, id = Math.max(0, parseInt(searchParams.id ?? '0', 10) || 0);

  if (action === 'them' || action === 'sua') {
    if (action === 'them' && !isOffice(me)) redirect(adminUrl('dashboard', { msg: 'Chỉ quản trị viên hoặc Sắp lịch được thêm lớp.', type: 'error' }));
    const r = await api<ClassFormData>(action === 'sua' ? `/class-form/${id}` : '/class-form/new');
    if (r.status >= 400) redirect(adminUrl('lop-hoc', { msg: (r.data as any)?.message || 'Không mở được lớp học này.', type: 'error' }));
    return (<><PageHeader me={me} slug="lop-hoc" title="Lớp học" pending={shell.pending} /><ClassForm key={`${action}-${id}-${searchParams.luu ?? ''}`} data={r.data} /></>);
  }

  const s = (searchParams.s ?? '').trim(), paged = Math.max(1, parseInt(searchParams.paged ?? '1', 10) || 1);
  const hang = parseHang(searchParams.hang).join(',');
  const r = await api<ClassList>(`/class-form?s=${encodeURIComponent(s)}&paged=${paged}&hang=${encodeURIComponent(hang)}`);
  if (r.status >= 400) return (<><PageHeader me={me} slug="lop-hoc" title="Lớp học" pending={shell.pending} /><Alert>{(r.data as any)?.message || 'Không tải được danh sách lớp.'}</Alert></>);
  const d = r.data, pages = Math.ceil(d.total / d.perPage);
  return (
    <>
      <PageHeader me={me} slug="lop-hoc" title="Lớp học" pending={shell.pending} actions={d.canCreate ? <LinkButton primary href={adminUrl('lop-hoc', { action: 'them' })}>+ Thêm lớp học</LinkButton> : undefined} />
      <form method="get" className="mb-4 flex flex-wrap items-center gap-2.5">
        <input type="search" name="s" defaultValue={s} placeholder="Tìm theo tên lớp..." aria-label="Tìm lớp" className="min-h-[42px] w-full max-w-[300px] rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand-ring/30" />
        <Button type="submit" variant="secondary">Tìm</Button>
        {hang ? <input type="hidden" name="hang" value={hang} /> : null}
        {s || hang ? <LinkButton href={adminUrl('lop-hoc')}>Xóa lọc</LinkButton> : null}
        <span className="text-sm text-slate-500 sm:ml-auto">{numberFormat(d.total)} lớp</span>
      </form>
      <HangFilter url resetParams={['paged']} className="mb-4" />
      <ClassTable rows={d.rows} isAdmin={d.isAdmin} />
      {pages > 1 ? (
        <nav aria-label="Phân trang" className="mt-4 flex flex-wrap justify-center gap-1.5">
          {Array.from({ length: pages }, (_, i) => i + 1).map((p) => <Link key={p} href={adminUrl('lop-hoc', { s, hang, paged: p })} aria-current={p === d.page ? 'page' : undefined} className={`grid min-h-[36px] min-w-[36px] place-items-center rounded-lg border px-2 text-sm font-semibold ${p === d.page ? 'border-brand bg-brand text-white' : 'border-slate-300 bg-white text-slate-800 hover:border-brand'}`}>{p}</Link>)}
        </nav>
      ) : null}
    </>
  );
}
