import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/PageHeader';
import { RangeSummary, type Totals } from '@/components/reports/RangeSummary';
import { Card } from '@/components/ui/Card';
import { DataTable } from '@/components/ui/DataTable';
import { requirePage } from '@/lib/guard';
import { api } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';

export const metadata: Metadata = { title: 'Báo cáo / Thống kê' };
export const dynamic = 'force-dynamic';

interface Report { from: string; to: string; totals: Totals; revenue: string[][]; alerts: string[][]; passRows: (string | number)[][]; hours: (string | number)[][]; message?: string }

/** Thu chi theo kỳ, doanh thu theo tháng, cảnh báo giấy tờ, tỷ lệ đậu và số giờ dạy. */
export default async function ReportPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  const { me, shell } = await requirePage('bao-cao');
  const q = new URLSearchParams(); for (const k of ['from', 'to']) if (searchParams[k]) q.set(k, searchParams[k]!);
  const r = await api<Report>(`/stats-report${q.size ? `?${q}` : ''}`);
  if (r.status >= 400) redirect(adminUrl(r.data?.message === 'Khoảng ngày không hợp lệ.' ? 'bao-cao' : 'dashboard', { msg: r.data?.message || 'Bạn không có quyền.', type: 'error' }));
  const d = r.data;
  return (
    <>
      <PageHeader me={me} slug="bao-cao" title="Báo cáo / Thống kê" pending={shell.pending} />
      <RangeSummary from={d.from} to={d.to} totals={d.totals} />
      <div className="mb-5 grid gap-4 lg:grid-cols-2">
        <Card><h2 className="mb-3 mt-0 text-base font-bold">Doanh thu theo tháng</h2><DataTable empty="Chưa có dữ liệu." head={['Tháng', 'Doanh thu']} rows={d.revenue} /></Card>
        <Card>
          <h2 className="mb-3 mt-0 text-base font-bold">Cảnh báo giấy tờ</h2>
          {d.alerts.length ? <ul className="m-0 grid list-none gap-1.5 p-0 text-sm">{d.alerts.map(([n, l, x], i) => <li key={i}><strong>{n}</strong> — {l}: {x}</li>)}</ul> : <p className="m-0 text-sm text-slate-500">Không có giấy tờ hết hạn trong 30 ngày tới.</p>}
        </Card>
      </div>
      <h2 className="mb-2 text-base font-bold">Tỷ lệ đậu theo lớp / khóa</h2>
      <DataTable empty="Chưa có dữ liệu." head={['Lớp', 'Hạng', 'Sĩ số', 'Đã có kết quả', 'Đạt', 'Tỷ lệ']} rows={d.passRows} />
      <h2 className="mb-2 mt-6 text-base font-bold">Số giờ dạy của giáo viên</h2>
      <DataTable empty="Chưa có dữ liệu." head={['Giáo viên', 'Phân loại', 'Số buổi', 'Tổng giờ']} rows={d.hours} />
    </>
  );
}
