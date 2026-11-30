import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { BizForm } from '@/components/forms/BizForm';
import { PageHeader } from '@/components/layout/PageHeader';
import { DataTable } from '@/components/ui/DataTable';
import { opts, type Fields } from '@/lib/biz';
import { requirePage } from '@/lib/guard';
import { api } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import { ledgerAction } from '../ke-toan-actions';

export const metadata: Metadata = { title: 'Bảo dưỡng xe' };
export const dynamic = 'force-dynamic';

const STATUS: Record<string, string> = { planned: 'Đã lên lịch', completed: 'Hoàn tất' };
interface Maintenance { token: string; today: string; admin: boolean; vehicles: { id: number; name: string }[]; rows: { vehicle: string; type: string; status: string; due: string; km: string | number; note: string }[]; message?: string }

/** Lập lịch bảo dưỡng xe và xác nhận hoàn tất. */
export default async function MaintenancePage() {
  const { me, shell } = await requirePage('bao-duong-xe');
  const r = await api<Maintenance>('/ledger/maintenance');
  if (r.status >= 400) redirect(adminUrl('dashboard', { msg: r.data?.message || 'Bạn không có quyền.', type: 'error' }));
  const d = r.data, hidden = { _page: 'bao-duong-xe' };
  const form = (title: string, act: string, fields: Fields) => <BizForm title={title} action={ledgerAction} token={d.token} businessAction={act} fields={fields} hidden={hidden} button={act === 'maintenance_create' ? 'Lưu lịch' : 'Lưu'} />;
  return (
    <>
      <PageHeader me={me} slug="bao-duong-xe" title="Bảo dưỡng xe" pending={shell.pending} />
      {d.admin ? form('Xác nhận bảo dưỡng hoàn tất', 'maintenance_complete', { maintenance_id: { label: 'Mã lịch bảo dưỡng', type: 'number', required: true }, completed_date: { label: 'Ngày hoàn tất', type: 'date', required: true, value: d.today }, cost_id: { label: 'Mã chứng từ chi xe đã duyệt (nếu có)', type: 'number' }, note: { label: 'Nội dung hoàn tất', type: 'textarea', required: true } }) : null}
      {form('Lập lịch bảo dưỡng', 'maintenance_create', { vehicle_id: { label: 'Xe', type: 'select', required: true, options: opts(d.vehicles) }, maintenance_type: { label: 'Hạng mục', type: 'text', required: true }, due_date: { label: 'Hạn bảo dưỡng', type: 'date' }, due_odometer: { label: 'Mốc km', type: 'number' }, last_date: { label: 'Lần bảo dưỡng gần nhất', type: 'date' }, note: { label: 'Ghi chú', type: 'textarea' } })}
      <h2 className="mb-2 text-base font-bold">Lịch bảo dưỡng</h2>
      <DataTable empty="Chưa có lịch bảo dưỡng." head={['Xe', 'Hạng mục', 'Hạn', 'Mốc km', 'Ghi chú']} rows={d.rows.map((x) => [x.vehicle, `${x.type} — ${STATUS[x.status] ?? x.status}`, x.due, x.km, x.note])} />
    </>
  );
}
