import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { PayConfirmForm } from '@/components/fees/PayConfirmForm';
import type { PayOption } from '@/components/fees/CollectForm';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card } from '@/components/ui/Card';
import { DataTable } from '@/components/ui/DataTable';
import { numberFormat } from '@/lib/format';
import { requirePage } from '@/lib/guard';
import { api } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';

export const metadata: Metadata = { title: 'Đóng học phí' };

interface Data {
  code: string; name: string; total: number; paid: number; debt: number; bank?: string; account?: string; holder?: string; token: string; selected: number;
  schedule: { date?: string; overdue?: boolean; amount: number; paid: number; remaining: number }[]; options: [string, PayOption][];
}
const slug = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Đóng học phí (học viên): công nợ, lịch đóng, thông tin chuyển khoản / VietQR và xác nhận đã thanh toán. */
export default async function PayPage() {
  const { me, shell } = await requirePage('thanh-toan', { allowStudent: true });
  if (me.role !== 'hoc_vien') redirect(adminUrl('hoc-phi'));
  const r = await api<Data>('/pay-page');
  if (r.status >= 400) redirect(adminUrl('dashboard', { msg: (r.data as any)?.message || 'Không thể tải.', type: 'error' }));
  const d = r.data, note = `HP ${d.code} ${slug(d.name)}`, qr = [d.bank, d.account, d.holder, note].join('|').trim();
  return (
    <>
      <PageHeader me={me} slug="thanh-toan" title="Đóng học phí" pending={shell.pending} />
      <div className="mb-5 grid grid-cols-[repeat(auto-fit,minmax(min(100%,180px),1fr))] gap-3">
        {([['Tổng học phí', d.total], ['Đã đóng', d.paid], ['Còn phải đóng (VNĐ)', d.debt]] as const).map(([l, v]) => <div key={l} className="rounded-xl border border-slate-200 bg-white px-3.5 py-3"><b className="block text-xl tabular-nums text-slate-800">{numberFormat(v)}</b><small className="text-[12.5px] text-slate-500">{l}</small></div>)}
      </div>
      {d.schedule.length ? <Card className="mb-5"><h2 className="mb-3 mt-0 text-[17px] font-bold text-slate-800">Lịch đóng học phí</h2>
        <DataTable head={['Hạn đóng', 'Số tiền', 'Đã phân bổ', 'Còn thiếu']} rows={d.schedule.map((f) => [`${f.date || 'Chưa định ngày'}${f.overdue ? ' · Quá hạn' : ''}`, numberFormat(f.amount), numberFormat(f.paid), numberFormat(f.remaining)])} /></Card> : null}
      {d.options.length ? (
        <>
          <Card className="mb-5">
            <h2 className="mb-3 mt-0 text-[17px] font-bold text-slate-800">Chuyển khoản / VietQR</h2>
            {d.bank && d.account ? (
              <div className="flex flex-wrap items-start gap-5"><p className="m-0 text-sm leading-relaxed"><strong>Ngân hàng:</strong> {d.bank}<br /><strong>Số tài khoản:</strong> {d.account}<br /><strong>Chủ tài khoản:</strong> {d.holder}<br /><strong>Nội dung:</strong> {note}</p>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img width={220} height={220} alt="Mã QR chuyển khoản" src={`https://quickchart.io/qr?size=220&text=${encodeURIComponent(qr)}`} /></div>
            ) : <p className="m-0 text-sm">Trung tâm chưa cấu hình thông tin VietQR. Vui lòng liên hệ trung tâm để được hướng dẫn thanh toán.</p>}
          </Card>
          <PayConfirmForm token={d.token} options={d.options} selected={d.selected} />
        </>
      ) : <Card><h2 className="mb-2 mt-0 text-[17px] font-bold text-slate-800">Học phí đã hoàn tất</h2><p className="m-0 text-sm">Bạn hiện không còn công nợ học phí.</p></Card>}
    </>
  );
}
