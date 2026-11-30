import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { BizForm } from '@/components/forms/BizForm';
import { PageHeader } from '@/components/layout/PageHeader';
import { opts, type Fields, type Options } from '@/lib/biz';
import { numberFormat } from '@/lib/format';
import { requirePage } from '@/lib/guard';
import { api } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import { DataTable } from '@/components/ui/DataTable';
import { ledgerAction } from '../ke-toan-actions';

export const metadata: Metadata = { title: 'Chi phí xe' };
export const dynamic = 'force-dynamic';

const STATUS: Record<string, string> = { posted: 'Đã ghi nhận', pending: 'Chờ duyệt', rejected: 'Từ chối' };
const METHODS: Options = [['Tiền mặt', 'Tiền mặt'], ['Chuyển khoản', 'Chuyển khoản'], ['Thẻ/POS', 'Thẻ/POS']];
interface Ledger { token: string; today: string; admin: boolean; classes: { id: number; name: string }[]; vehicles: { id: number; name: string }[]; rows: { id: number; date: string; category: string; amount: number; status: string; counterparty: string; className: string; note: string; file?: number; voucher?: string }[]; message?: string }

/** Chi phí xe: ghi nhận (chờ duyệt), duyệt chứng từ và điều chỉnh chứng từ ghi sai. */
export default async function VehicleCostPage() {
  const { me, shell } = await requirePage('chi-phi-xe');
  const r = await api<Ledger>('/ledger/view?kind=vehicle');
  if (r.status >= 400) redirect(adminUrl('dashboard', { msg: r.data?.message || 'Bạn không có quyền.', type: 'error' }));
  const d = r.data, hidden = { _page: 'chi-phi-xe', kind: 'vehicle' };
  const create: Fields = {
    vehicle_id: { label: 'Xe', type: 'select', required: true, options: opts(d.vehicles) },
    cost_type: { label: 'Loại chi', type: 'select', required: true, options: ['Nhiên liệu', 'Bảo dưỡng', 'Sửa chữa', 'Kiểm định', 'Bảo hiểm', 'Khác'].map((x): [string, string] => [x, x]) },
    odometer: { label: 'Km đồng hồ', type: 'number' }, quantity: { label: 'Số lít / số lượng', type: 'number' },
    amount: { label: 'Số tiền VNĐ', type: 'number', required: true }, entry_date: { label: 'Ngày', type: 'date', required: true, value: d.today },
    class_id: { label: 'Phân bổ cho lớp (để trống nếu chi chung)', type: 'select', options: opts(d.classes) },
    counterparty: { label: 'Người nộp / nhận', type: 'text', required: true }, method: { label: 'Phương thức', type: 'select', required: true, options: METHODS },
    voucher_no: { label: 'Số chứng từ / mã đối soát', type: 'text', required: true }, attachment: { label: 'Hóa đơn / chứng từ', type: 'file' }, note: { label: 'Nội dung', type: 'textarea' },
  };
  const form = (title: string, act: string, fields: Fields, description?: string, button?: string) => <BizForm title={title} description={description} action={ledgerAction} token={d.token} businessAction={act} fields={fields} hidden={hidden} button={button} />;
  return (
    <>
      <PageHeader me={me} slug="chi-phi-xe" title="Chi phí xe" pending={shell.pending} />
      {form('Ghi nhận chi phí xe', 'create', create, 'Khoản mới ở trạng thái chờ duyệt. Học phí lấy từ phiếu thu; chi xe không nhập lại ở chi chung.')}
      <div className="mb-5"><DataTable empty="Chưa có khoản chi." head={['Mã', 'Ngày', 'Danh mục', 'Số tiền', 'Trạng thái', 'Đối tác', 'Lớp', 'Nội dung', 'Chứng từ']}
        rows={d.rows.map((x) => [x.id, x.date, x.category, numberFormat(x.amount), STATUS[x.status] ?? x.status, x.counterparty || '—', x.className, x.note, x.file ? <a key="f" className="font-semibold text-blue-700 hover:underline" href={`/admin/tep-ho-so?id=${x.file}`} target="_blank" rel="noopener">{x.voucher || 'Xem chứng từ'}</a> : x.voucher || 'Chưa đính kèm'])} /></div>
      {d.admin ? form('Duyệt chứng từ', 'review', { entry_id: { label: 'Mã giao dịch chờ duyệt', type: 'number', required: true }, decision: { label: 'Quyết định', type: 'select', required: true, options: [['approve', 'Duyệt'], ['reject', 'Từ chối']] }, review_note: { label: 'Ý kiến đối soát', type: 'textarea', required: true } }) : null}
      {form('Điều chỉnh chứng từ ghi sai', 'reverse', { original_id: { label: 'Mã giao dịch gốc', type: 'number', required: true }, reverse_date: { label: 'Ngày điều chỉnh', type: 'date', required: true, value: d.today }, reason: { label: 'Lý do', type: 'textarea', required: true } }, 'Giữ bản gốc và lập đề nghị đảo toàn bộ; giao dịch đảo cũng cần duyệt.')}
    </>
  );
}
