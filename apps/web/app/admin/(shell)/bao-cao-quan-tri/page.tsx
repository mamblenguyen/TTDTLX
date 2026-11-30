import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { BizForm } from '@/components/forms/BizForm';
import { PageHeader } from '@/components/layout/PageHeader';
import { RangeSummary, type Totals } from '@/components/reports/RangeSummary';
import { DataTable } from '@/components/ui/DataTable';
import { opts, type Options } from '@/lib/biz';
import { numberFormat } from '@/lib/format';
import { requirePage } from '@/lib/guard';
import { api } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import { ledgerAction } from '../ke-toan-actions';

export const metadata: Metadata = { title: 'Báo cáo quản trị' };
export const dynamic = 'force-dynamic';

const INDICATORS: [string, string][] = [['Doanh thu dịch vụ đã ghi nhận', 'recognized'], ['Thu nhập khác đã ghi nhận', 'other_revenue'], ['Chi phí trực tiếp', 'direct_cost'], ['Chi phí phát sinh phải trả (không cộng trùng khi thanh toán)', 'accrued_cost'], ['Khấu hao quản trị', 'depreciation'], ['Kết quả quản trị theo các khoản đã ghi nhận', 'profit'], ['Phải thu ngoài học phí chưa thanh toán hiện tại', 'receivable'], ['Phải trả chưa thanh toán hiện tại', 'payable']];
interface Admin {
  from: string; to: string; today: string; token: string; totals: Totals; report: Record<string, number>; students: { id: number; name: string }[]; orders: { id: number; label: string }[];
  sources: (string | number)[][]; studentRows: (string | number)[][]; classRows: { name: string; income: number; cost: number; diff: number }[]; message?: string;
}

/** Báo cáo quản trị: kết quả theo khoản đã ghi nhận, ghi nhận doanh thu, học viên và lớp. */
export default async function ManagementReportPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  const { me, shell } = await requirePage('bao-cao-quan-tri');
  const q = new URLSearchParams(); for (const k of ['from', 'to']) if (searchParams[k]) q.set(k, searchParams[k]!);
  const r = await api<Admin>(`/accounting/report${q.size ? `?${q}` : ''}`);
  if (r.status >= 400) redirect(adminUrl(r.data?.message === 'Khoảng ngày không hợp lệ.' ? 'bao-cao-quan-tri' : 'dashboard', { msg: r.data?.message || 'Bạn không có quyền.', type: 'error' }));
  const d = r.data;
  return (
    <>
      <PageHeader me={me} slug="bao-cao-quan-tri" title="Báo cáo quản trị" pending={shell.pending} />
      <RangeSummary from={d.from} to={d.to} totals={d.totals} />
      <DataTable head={['Chỉ tiêu', 'VNĐ']} rows={INDICATORS.map(([l, k]) => [l, numberFormat(d.report[k] / 100)])} />
      <p className="my-4 text-[13px] text-slate-500">Doanh thu dịch vụ phải được ghi nhận theo phần đào tạo/thuê đã thực hiện. Dữ liệu chưa ghi nhận sẽ chưa có trong kết quả quản trị. Số công nợ là trạng thái hiện tại, không phải số dư phục dựng của một ngày quá khứ.</p>
      {(['tuition', 'rental'] as const).map((source) => {
        const options: Options = source === 'tuition' ? opts(d.students) : [['', '— Chọn đơn thuê —'], ...d.orders.map((o): [string, string] => [String(o.id), o.label])];
        return (
          <BizForm key={source} title={`Ghi nhận / giảm doanh thu: ${source === 'tuition' ? 'Học phí theo lần ghi danh' : 'Đơn thuê đã trả xe'}`} action={ledgerAction} token={d.token} businessAction="revenue" hidden={{ _page: 'bao-cao-quan-tri', kind: source }}
            fields={{ entity_id: { label: source === 'tuition' ? 'Học viên / lần ghi danh' : 'Đơn thuê', type: 'select', required: true, options }, recognition_date: { label: 'Ngày ghi nhận', type: 'date', required: true, value: d.today }, amount: { label: 'Số tiền ghi nhận / giảm', type: 'number', required: true }, adjustment: { label: 'Thao tác', type: 'select', required: true, options: [['increase', 'Ghi nhận thêm'], ['reduce', 'Giảm khoản đã ghi nhận']] }, reason: { label: 'Căn cứ dịch vụ đã thực hiện / lý do', type: 'textarea', required: true } }} />
        );
      })}
      <h2 className="mb-2 text-base font-bold">Nguồn tuyển sinh</h2>
      <DataTable empty="Chưa có dữ liệu." head={['Nguồn tuyển sinh', 'Số hồ sơ tiếp nhận trong kỳ']} rows={d.sources} />
      <h2 className="mb-2 mt-6 text-base font-bold">Học viên</h2>
      <DataTable empty="Chưa có dữ liệu." head={['Mã', 'Học viên', 'Nguồn', 'Trạng thái', 'Còn nợ', 'Dư cần đối soát/hoàn', 'Quá hạn', 'Tiến độ']} rows={d.studentRows.map((s) => [s[0], s[1], s[2], s[3], numberFormat(Number(s[4])), numberFormat(Number(s[5])), numberFormat(Number(s[6])), s[7]])} />
      <h2 className="mb-2 mt-6 text-base font-bold">Lớp</h2>
      <DataTable empty="Chưa có dữ liệu." head={['Lớp', 'Doanh thu ghi nhận', 'Chi phí + khấu hao đã phân bổ', 'Chênh lệch']} rows={d.classRows.map((x) => [x.name, numberFormat(x.income), numberFormat(x.cost), numberFormat(x.diff)])} />
      <p className="mt-4 text-[13px] text-slate-500">Các khoản chưa gắn lớp vẫn nằm trong kết quả toàn trung tâm, chưa được chia vào từng lớp.</p>
    </>
  );
}
