import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/PageHeader';
import { Tag } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ConfirmForm } from '@/components/ui/ConfirmForm';
import { DataTable } from '@/components/ui/DataTable';
import { LinkButton } from '@/components/ui/Panel';
import { requirePage } from '@/lib/guard';
import { api } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import { ActionForm } from '@/components/forms/ActionForm';
import { StaffDetail, type StaffDetailData } from '@/components/staff/StaffDetail';
import { StaffFields, type StaffFormData } from '@/components/staff/StaffForm';
import { Card } from '@/components/ui/Card';
import { deleteStaffAction, saveStaffAction, staffDocsAction } from './actions';
import { RowMenu } from '@/components/ui/RowMenu';

const SUPER_ONLY = 'Chỉ Quản trị viên cấp cao được tạo, sửa hoặc ngừng tài khoản nhân sự.';

export const metadata: Metadata = { title: 'Nhân viên / Giáo viên' };

const ROLE: Record<string, string> = { admin: 'Quản trị viên', sap_lich: 'Sắp lịch', giao_vien: 'Giáo viên' };
interface Data { page: number; hasNext: boolean; search?: string; me: number; rows: { id: number; name: string; username: string; role: string; phone: string; branches: string; specialty: string }[] }
const pager = 'inline-flex min-h-[40px] items-center rounded-lg border border-slate-400 bg-white px-4 text-sm font-semibold text-slate-800 hover:border-brand hover:bg-brand-soft hover:text-brand';

/** Danh sách nhân sự (quản trị viên, sắp lịch, giáo viên). Thêm/sửa/xem chi tiết dùng trang cũ; xóa là server action. */
export default async function StaffPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  const { me, shell } = await requirePage('nhan-vien');
  const action = searchParams.action, id = Math.max(0, parseInt(searchParams.id ?? '0', 10) || 0);
  const head = <PageHeader me={me} slug="nhan-vien" title="Nhân viên / Giáo viên" pending={shell.pending} />;
  if ((action === 'them' || action === 'sua') && !me.superAdmin) redirect(adminUrl('nhan-vien', { msg: SUPER_ONLY, type: 'error' }));
  if (action === 'them' || action === 'sua') {
    const f = await api<StaffFormData>(action === 'sua' ? `/staff-form/${id}/edit` : '/staff-form/new');
    if (f.status >= 400) redirect(adminUrl('nhan-vien', { msg: f.status === 404 ? 'Không tìm thấy tài khoản.' : (f.data as any)?.message || SUPER_ONLY, type: 'error' }));
    return (
      <>{head}
        <Card><h2 className="mb-2 mt-0 text-lg font-bold text-slate-800">{action === 'them' ? 'Thêm tài khoản' : 'Sửa tài khoản'}</h2>
          <ActionForm action={saveStaffAction.bind(null, action === 'sua' ? id : 0)} submit="Lưu" encType="multipart/form-data"><StaffFields key={`${action}-${id}`} action={action} id={id} f={f.data} /></ActionForm>
          <div className="mt-3"><LinkButton href={adminUrl('nhan-vien')}>Hủy</LinkButton></div></Card>
      </>
    );
  }
  if (action === 'xem' && id) {
    const dr = await api<StaffDetailData>(`/staff-form/${id}/detail`);
    if (dr.status >= 400) redirect(adminUrl(dr.status === 403 ? 'dashboard' : 'nhan-vien', { msg: (dr.data as any)?.message || 'Hồ sơ nhân sự không hợp lệ.', type: 'error' }));
    return <>{head}<StaffDetail id={id} d={dr.data} canEdit={me.superAdmin} docsAction={staffDocsAction.bind(null, id)} /></>;
  }
  const s = (searchParams.s ?? '').trim(), paged = Math.max(1, parseInt(searchParams.paged ?? '1', 10) || 1);
  const r = await api<Data>(`/staff-form?${new URLSearchParams({ s, paged: String(paged) })}`);
  if (r.status === 403) redirect(adminUrl('dashboard', { msg: (r.data as any)?.message || 'Bạn không có quyền.', type: 'error' }));
  const d = r.data;
  return (
    <>
      <PageHeader me={me} slug="nhan-vien" title="Nhân viên / Giáo viên" pending={shell.pending} actions={me.superAdmin ? <LinkButton primary href={adminUrl('nhan-vien', { action: 'them' })}>+ Thêm tài khoản</LinkButton> : undefined} />
      <form method="get" className="mb-4 flex flex-wrap items-center gap-2.5">
        <input type="search" name="s" defaultValue={s} placeholder="Tìm tên nhân sự" aria-label="Tìm nhân sự" className="min-h-[42px] w-full max-w-[300px] rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand-ring/30" />
        <Button type="submit" variant="secondary">Tìm</Button>{s ? <LinkButton href={adminUrl('nhan-vien')}>Xóa lọc</LinkButton> : null}
      </form>
      <DataTable empty="Chưa có tài khoản nào." head={['Họ tên', 'Tên đăng nhập', 'Vai trò', 'SĐT', 'Chi nhánh', 'Chuyên môn', '']}
        rows={d.rows.map((x) => [
          <span key="n" className="flex items-center gap-2.5"><span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full bg-brand-soft text-sm font-bold text-brand">{Array.from(x.name)[0] ?? ''}</span><strong>{x.name}</strong></span>,
          x.username, <Tag key="r" tone="info">{ROLE[x.role] ?? 'Giáo viên'}</Tag>, x.phone, x.branches || '—', x.specialty,
          <div key="a" className="flex flex-wrap gap-1.5"><LinkButton href={adminUrl('nhan-vien', { action: 'xem', id: x.id })}>Chi tiết</LinkButton>
            {me.superAdmin ? <LinkButton href={adminUrl('nhan-vien', { action: 'sua', id: x.id })}>Sửa</LinkButton> : null}
            {me.superAdmin && x.id !== d.me ? <RowMenu><ConfirmForm action={deleteStaffAction} fields={{ id: x.id }} label="Xóa" variant="danger" confirm={`Xóa tài khoản ${x.name}?`} /></RowMenu> : null}</div>,
        ])} />
      {d.page > 1 || d.hasNext ? (
        <nav aria-label="Phân trang" className="mt-4 flex items-center justify-center gap-3">
          {d.page > 1 ? <Link className={pager} href={adminUrl('nhan-vien', { s, paged: d.page - 1 })}>Trang trước</Link> : null}
          {d.hasNext ? <Link className={pager} href={adminUrl('nhan-vien', { s, paged: d.page + 1 })}>Trang sau</Link> : null}
        </nav>
      ) : null}
    </>
  );
}
