import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/PageHeader';
import { HandlePaymentForm, StudentRequestForm } from '@/components/requests/RequestForms';
import { Tag } from '@/components/ui/Badge';
import { DataTable } from '@/components/ui/DataTable';
import { LinkButton } from '@/components/ui/Panel';
import { dmy } from '@/lib/format';
import { requirePage } from '@/lib/guard';
import { api } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';

export const metadata: Metadata = { title: 'Đơn trực tuyến' };

interface Data {
  student: boolean; admin: boolean; token: string; sources: { id: number; label: string }[]; choices: Record<string, { id: number; label: string }[]>; sessionTypes: string[];
  rows: { id: number; kind: string; student: string; type: string; at: string; from?: string; to?: string; reason: string; proof?: number; status: string; statusText: string; note: string }[];
}

/** Đơn trực tuyến: học viên gửi nghỉ / học bù / bảo lưu / đổi lịch; nhân viên xem và xử lý đơn xác nhận thanh toán. */
export default async function RequestsPage() {
  const { me, shell } = await requirePage('yeu-cau', { allowStudent: true });
  const r = await api<Data>('/requests-page');
  if (r.status >= 400) redirect(adminUrl('dashboard', { msg: (r.data as any)?.message || 'Bạn không có quyền.', type: 'error' }));
  const d = r.data;
  return (
    <>
      <PageHeader me={me} slug="yeu-cau" title={d.student ? 'Nghỉ / Học bù / Đổi lịch / Bảo lưu' : 'Quản lý đơn trực tuyến'} pending={shell.pending} />
      {d.student ? <StudentRequestForm token={d.token} sources={d.sources} choices={d.choices} sessionTypes={d.sessionTypes} /> : <p className="mb-4 mt-0 text-[13px] text-slate-500">Duyệt thanh toán tại đây; duyệt lịch/học bù ở mục Duyệt lịch; các xác nhận thanh toán đã duyệt sẽ tự tạo phiếu thu.</p>}
      <DataTable empty="Chưa có đơn nào." head={['Học viên', 'Loại đơn', 'Thời gian', 'Lý do', 'Trạng thái', 'Phản hồi', ...(d.admin ? ['Xử lý'] : [])]}
        rows={d.rows.map((x) => [
          x.student, x.type, x.kind === 'payment' ? `${dmy(x.at.slice(0, 10))} ${x.at.slice(11, 16)}` : `${x.from ? dmy(x.from) : '—'} → ${x.to ? dmy(x.to) : '—'}`,
          <span key="r">{x.reason}{x.proof ? <><br /><a className="font-semibold text-brand hover:underline" target="_blank" rel="noreferrer" href={adminUrl('tep-ho-so', { id: x.proof })}>Xem ảnh xác nhận</a></> : null}</span>,
          <Tag key="s" tone={x.status === 'approved' ? 'ok' : ['rejected', 'infeasible'].includes(x.status) ? 'bad' : 'neutral'}>{x.statusText}</Tag>, x.note,
          ...(d.admin ? [x.status === 'pending' && x.kind !== 'payment' ? <LinkButton key="a" href={adminUrl('lich-nghiep-vu')}>Duyệt / xếp lịch</LinkButton> : x.status === 'pending' ? <HandlePaymentForm key="h" id={x.id} /> : <span key="d" className="text-[13px] text-emerald-700">{x.status === 'approved' && x.kind === 'payment' ? '✓ Phiếu thu đã tạo' : '✓ Đơn đã xử lý'}</span>] : []),
        ])} />
    </>
  );
}
