import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { ActionForm } from '@/components/forms/ActionForm';
import { BizField } from '@/components/forms/BizForm';
import { PageHeader } from '@/components/layout/PageHeader';
import { Tag } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { ConfirmForm } from '@/components/ui/ConfirmForm';
import { DataTable } from '@/components/ui/DataTable';
import { LinkButton } from '@/components/ui/Panel';
import { LICENSES } from '@/lib/constants';
import { dmy } from '@/lib/format';
import { requirePage } from '@/lib/guard';
import { api } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import { deleteVehicleAction, saveVehicleAction, toggleVehicleAction } from './actions';
import { RowMenu } from '@/components/ui/RowMenu';
import { HangFilter } from '@/components/ui/HangFilter';
import { VehicleOffCard } from '@/components/schedule/VehicleOffCard';

export const metadata: Metadata = { title: 'Xe tập lái' };

interface Vehicle { offCount?: number; id: number; plateNumber: string; name?: string | null; branch?: string; branchId?: number; vehicleType?: string; licenseClass?: string; inspectionExpiry?: string; insuranceExpiry?: string; permitExpiry?: string; trainingOff?: boolean; note?: string }
const expiring = (d?: string) => !!d && Date.parse(`${d}T00:00:00Z`) <= Date.now() + 7 * 3600e3 + 30 * 864e5;
const select = 'block min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm';
const lab = 'mb-1.5 block text-[13px] font-bold text-slate-700';

/** Xe tập lái: danh sách (cảnh báo giấy tờ ≤ 30 ngày), thêm/sửa, bật/tắt khỏi lịch học, xóa. */
export default async function VehiclesPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  const { me, shell } = await requirePage('xe-tap-lai');
  const action = searchParams.action, id = Math.max(0, parseInt(searchParams.id ?? '0', 10) || 0);
  if (action === 'them' || action === 'sua') {
    const [vr, bo] = await Promise.all([id ? api<Vehicle>(`/vehicles/${id}`) : Promise.resolve(null), api<{ branches: { id: number; name: string }[]; current: number }>('/branches/options')]);
    if (vr && vr.status >= 400) redirect(adminUrl('xe-tap-lai', { msg: 'Không tìm thấy xe.', type: 'error' }));
    const v = (vr?.data ?? {}) as Vehicle, branches = bo.data?.branches ?? [];
    return (
      <>
        <PageHeader me={me} slug="xe-tap-lai" title="Xe tập lái" pending={shell.pending} />
        <Card>
          <h2 className="mb-3 mt-0 text-[17px] font-bold text-slate-800">{id ? 'Cập nhật xe' : 'Thêm xe tập lái'}</h2>
          <ActionForm action={saveVehicleAction.bind(null, action === 'sua' ? id : 0)} submit="Lưu" className="max-w-[900px]">
            {branches.length ? <div className="mb-4"><label htmlFor="v-br" className={lab}>Chi nhánh</label><select id="v-br" name="chi_nhanh" defaultValue={String(Number(v.branchId) || bo.data.current)} className={select}>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></div> : null}
            <div className="grid gap-x-5 sm:grid-cols-2"><BizField name="bien_so" f={{ label: 'Biển số', required: true, value: v.plateNumber }} /><BizField name="ten_goi" f={{ label: 'Tên thường gọi (VD: Vios 37, Xe tải Jac)', value: v.name ?? '' }} /></div>
            <p className="mb-4 mt-0 text-xs text-slate-500">Ghi giống cách gọi xe trên lịch làm việc chung: hệ thống dùng tên này để nhận ra xe khi tránh trùng lịch.</p>
            <div><BizField name="loai_xe" f={{ label: 'Loại xe (Toyota Vios, xe số sàn...)', value: v.vehicleType }} /></div>
            <div className="mb-4"><label htmlFor="v-hang" className={lab}>Hạng xe tương ứng</label><select id="v-hang" name="hang_xe" defaultValue={v.licenseClass ?? ''} className={select}><option value="">— Chọn hạng —</option>{LICENSES.map((x) => <option key={x}>{x}</option>)}</select></div>
            <div className="grid gap-x-5 sm:grid-cols-2"><BizField name="han_kiem_dinh" f={{ label: 'Hạn kiểm định', type: 'date', value: v.inspectionExpiry }} /><BizField name="han_bao_hiem" f={{ label: 'Hạn bảo hiểm', type: 'date', value: v.insuranceExpiry }} /></div>
            <BizField name="han_giay_phep" f={{ label: 'Hạn giấy phép xe tập lái', type: 'date', value: v.permitExpiry }} />
            <label className="mb-1 flex items-center gap-2 text-sm"><input type="checkbox" name="dung_lich_hoc" value="1" defaultChecked={!v.trainingOff} className="size-4 accent-brand" />Dùng cho lịch học (xếp được vào buổi thực hành)</label>
            <p className="mb-4 mt-0 text-xs text-slate-500">Bỏ tick khi xe có thời gian dùng riêng (thi, thuê, sửa chữa…): hệ thống sẽ không cho chọn xe này khi xếp lịch hay khi học viên đặt giờ.</p>
            <BizField name="ghi_chu" f={{ label: 'Ghi chú', type: 'textarea', value: v.note }} />
          </ActionForm>
          <div className="mt-3"><LinkButton href={adminUrl('xe-tap-lai')}>Hủy</LinkButton></div>
        </Card>
        {id && action === 'sua' ? <VehicleOffCard vehicleId={id} /> : null}
      </>
    );
  }
  const r = await api<Vehicle[]>('/vehicles');
  const items = (Array.isArray(r.data) ? r.data : []).slice().sort((a, b) => b.id - a.id);
  const exp = (d?: string) => <Tag key={d} tone={expiring(d) ? 'warn' : 'neutral'}>{d ? dmy(d) : '—'}</Tag>;
  return (
    <>
      <PageHeader me={me} slug="xe-tap-lai" title="Xe tập lái" pending={shell.pending} actions={<LinkButton primary href={adminUrl('xe-tap-lai', { action: 'them' })}>+ Thêm xe</LinkButton>} />
      <p className="mb-3 mt-0 text-[13px] text-slate-500">Giấy tờ còn ≤ 30 ngày được cảnh báo.</p>
      <HangFilter scope="#hang-xe" className="mb-3" />
      <div id="hang-xe">
      <DataTable hang={items.map((x) => x.licenseClass || '*')} empty="Chưa có xe tập lái." head={['Biển số', 'Tên thường gọi', 'Chi nhánh', 'Loại / Hạng', 'Kiểm định', 'Bảo hiểm', 'Giấy phép tập lái', '']}
        rows={items.map((x) => [
          <span key="p"><strong>{x.plateNumber}</strong>{x.trainingOff ? <Tag tone="warn" className="ml-1.5">Tắt khỏi lịch học</Tag> : null}{!x.trainingOff && x.offCount ? <Tag tone="warn" className="ml-1.5">Có {x.offCount} lịch tắt</Tag> : null}</span>, x.name || '—', x.branch || '—', `${x.vehicleType ?? ''} / ${x.licenseClass ?? ''}`,
          exp(x.inspectionExpiry), exp(x.insuranceExpiry), exp(x.permitExpiry),
          <div key="a" className="flex flex-wrap gap-1.5">
                        <LinkButton href={adminUrl('xe-tap-lai', { action: 'sua', id: x.id })}>Sửa</LinkButton>
            <RowMenu><ConfirmForm action={toggleVehicleAction} fields={{ id: x.id, off: x.trainingOff ? 0 : 1 }} label={x.trainingOff ? 'Bật lịch học' : 'Tắt lịch học'} variant="secondary" /><ConfirmForm action={deleteVehicleAction} fields={{ id: x.id }} label="Xóa" variant="danger" confirm={`Xóa xe ${x.plateNumber}?`} /></RowMenu>
          </div>,
        ])} />
      </div>
    </>
  );
}
