import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { ActionForm } from '@/components/forms/ActionForm';
import { BizField } from '@/components/forms/BizForm';
import { PageHeader } from '@/components/layout/PageHeader';
import { Alert } from '@/components/ui/Alert';
import { Tag } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { ConfirmForm } from '@/components/ui/ConfirmForm';
import { DataTable } from '@/components/ui/DataTable';
import { LinkButton } from '@/components/ui/Panel';
import { getMe, api, getShellData } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import { deleteBranchAction, saveBranchAction, toggleBranchAction } from './actions';
import { RowMenu } from '@/components/ui/RowMenu';

export const metadata: Metadata = { title: 'Chi nhánh' };

interface Row { id: number; code: string; name: string; address: string; phone: string; email: string; manager: string; managerId: number; foundedDate: string; licenseNo: string; taxCode: string; note: string; status: string; isDefault: boolean }
const select = 'block min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm';
const lab = 'mb-1.5 block text-[13px] font-bold text-slate-700';

/** Chi nhánh (chỉ Quản trị viên cấp cao). */
export default async function BranchesPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  const me = await getMe();
  if (!me) redirect('/admin/dang-nhap');
  if (!me.superAdmin) redirect(adminUrl('dashboard', { msg: 'Chỉ Quản trị viên cấp cao được quản lý chi nhánh.', type: 'error' }));
  const [r, shell] = await Promise.all([api<{ rows: Row[]; warnings: string[]; staff: { id: number; name: string }[] }>('/branches'), getShellData(me)]);
  if (r.status >= 400) redirect(adminUrl('dashboard', { msg: (r.data as any)?.message || 'Bạn không có quyền.', type: 'error' }));
  const d = r.data, action = searchParams.action, id = Math.max(0, parseInt(searchParams.id ?? '0', 10) || 0);

  if (action === 'them' || action === 'sua') {
    const x = d.rows.find((y) => y.id === (action === 'sua' ? id : 0)) ?? { id: 0, code: '', name: '', address: '', phone: '', email: '', managerId: 0, foundedDate: '', licenseNo: '', taxCode: '', note: '', status: 'hoat_dong', isDefault: false } as Row;
    return (
      <>
        <PageHeader me={me} slug="chi-nhanh" title={action === 'sua' ? 'Sửa chi nhánh' : 'Thêm chi nhánh'} pending={shell.pending} />
        <Card>
          <ActionForm action={saveBranchAction} submit="Lưu" className="max-w-[900px]">
            <input type="hidden" name="id" value={action === 'sua' ? id : 0} />
            <div className="grid gap-x-5 sm:grid-cols-2"><BizField name="ma" f={{ label: 'Mã chi nhánh', required: true, value: x.code }} /><BizField name="ten" f={{ label: 'Tên chi nhánh', required: true, value: x.name }} /></div>
            <p className="-mt-2 mb-3 text-xs text-slate-500">Mã duy nhất, in hoa, không dấu (ví dụ CT, HN).</p>
            <BizField name="dia_chi" f={{ label: 'Địa chỉ', value: x.address }} />
            <div className="grid gap-x-5 sm:grid-cols-2"><BizField name="sdt" f={{ label: 'Số điện thoại', value: x.phone }} /><BizField name="email" f={{ label: 'Email', value: x.email }} /></div>
            <div className="grid gap-x-5 sm:grid-cols-2">
              <div className="mb-4"><label htmlFor="b-mgr" className={lab}>Người phụ trách</label><select id="b-mgr" name="nguoi_phu_trach" defaultValue={x.managerId ? String(x.managerId) : ''} className={select}><option value="">— Chưa chọn —</option>{d.staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
              <BizField name="ngay_thanh_lap" f={{ label: 'Ngày thành lập', type: 'date', value: x.foundedDate }} />
            </div>
            <div className="grid gap-x-5 sm:grid-cols-2"><BizField name="so_giay_phep_dao_tao" f={{ label: 'Số giấy phép đào tạo', value: x.licenseNo }} /><BizField name="mst" f={{ label: 'Mã số thuế', value: x.taxCode }} /></div>
            <BizField name="ghi_chu" f={{ label: 'Ghi chú', type: 'textarea', value: x.note }} />
            {x.isDefault ? <><input type="hidden" name="trang_thai" value="hoat_dong" /><BizField name="tt_fake" f={{ label: 'Trạng thái', value: 'Hoạt động (chi nhánh mặc định không ngừng được)' }} /></> : (
              <div className="mb-4"><label htmlFor="b-st" className={lab}>Trạng thái</label><select id="b-st" name="trang_thai" defaultValue={x.status} className={select}><option value="hoat_dong">Hoạt động</option><option value="ngung">Ngừng</option></select></div>
            )}
          </ActionForm>
          <div className="mt-3"><LinkButton href={adminUrl('chi-nhanh')}>Hủy</LinkButton></div>
        </Card>
      </>
    );
  }

  const active = d.rows.filter((x) => x.status === 'hoat_dong').length;
  return (
    <>
      <PageHeader me={me} slug="chi-nhanh" title="Chi nhánh" pending={shell.pending} actions={<LinkButton primary href={adminUrl('chi-nhanh', { action: 'them' })}>+ Thêm chi nhánh</LinkButton>} />
      {d.warnings.map((w) => <Alert key={w}>{w}</Alert>)}
      <p className="mb-3 mt-0 text-sm text-slate-500">{d.rows.length} chi nhánh, {active} đang hoạt động</p>
      <DataTable head={['Mã', 'Chi nhánh', 'Liên hệ', 'Người phụ trách', 'Trạng thái', '']}
        rows={d.rows.map((x) => {
          const off = x.status !== 'hoat_dong';
          return [<Tag key="c">{x.code}</Tag>, <span key="n"><strong>{x.name}</strong>{x.isDefault ? <Tag tone="info" className="ml-1.5">Mặc định</Tag> : null}{x.address ? <small className="block text-slate-500">{x.address}</small> : null}</span>,
            <span key="l">{x.phone || '—'}{x.email ? <small className="block text-slate-500">{x.email}</small> : null}</span>, x.manager || '—', <Tag key="s" tone={off ? 'neutral' : 'ok'}>{off ? 'Ngừng' : 'Hoạt động'}</Tag>,
            <div key="a" className="flex flex-wrap gap-1.5"><LinkButton href={adminUrl('chi-nhanh', { action: 'sua', id: x.id })}>Sửa</LinkButton>
              {x.isDefault ? null : <RowMenu><ConfirmForm action={toggleBranchAction} fields={{ id: x.id }} label={off ? 'Mở lại' : 'Ngừng'} variant="secondary" /><ConfirmForm action={deleteBranchAction} fields={{ id: x.id }} label="Xóa" variant="danger" confirm={`Xóa chi nhánh ${x.name}? Chỉ xóa được chi nhánh chưa có dữ liệu.`} /></RowMenu>}</div>];
        })} />
    </>
  );
}
