import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/PageHeader';
import { Tag } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { ConfirmForm } from '@/components/ui/ConfirmForm';
import { DataTable } from '@/components/ui/DataTable';
import { requirePage } from '@/lib/guard';
import { isAdmin, isOffice } from '@/lib/permissions';
import { api } from '@/lib/server-api';
import { deleteNoticeAction, markReadAction } from './actions';

export const metadata: Metadata = { title: 'Thông báo và cảnh báo' };

const TYPES: Record<string, string> = { expiry: 'Giấy tờ sắp hết hạn', absence: 'Vắng học', request: 'Đơn trực tuyến', feedback: 'Nhận xét giáo viên', payment: 'Xác nhận thanh toán', reminder: 'Nhắc lịch học', debt: 'Nhắc học phí', schedule: 'Lịch học', installment: 'Hạn đóng học phí', leave: 'Lịch nghỉ', attendance: 'Điểm danh', theory_approval: 'Duyệt lịch lý thuyết', practice_ready: 'Chờ xếp thực hành' };
const CHANNEL: Record<string, string> = { push: 'Thông báo đẩy', zalo: 'Zalo OA', zalo_manual: 'Báo tay qua Zalo' };
const STATUS: Record<string, [string, 'ok' | 'bad' | 'neutral' | 'info']> = { sent: ['Đã gửi', 'ok'], failed: ['Lỗi', 'bad'], no_subscription: ['Chưa bật app', 'neutral'], queued: ['Chờ báo tay', 'info'] };
const translate = (t: string) => String(t ?? '').replace(/approved/gi, 'đã duyệt').replace(/rejected/gi, 'đã từ chối').replace(/pending/gi, 'đang chờ').replace(/unread/gi, 'chưa đọc').replace(/\bread\b/gi, 'đã đọc');
const dmyHm = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)} ${s.slice(11, 16)}`;
interface Notice { id: number; type: string; title: string; message: string; at: string; read: boolean }
interface Delivery { summary: { channel: string; status: string; count: number }[]; rows: { at: string; name: string; title: string; channel: string; status: string; error?: string; readAt?: string }[] }

/** Thông báo của người dùng; văn phòng còn thấy tình trạng gửi ra thông báo đẩy / Zalo. */
export default async function NoticesPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  const { me, shell } = await requirePage('thong-bao', { allowStudent: true });
  const tt = searchParams.tt ?? '', kenh = searchParams.kenh ?? '', office = isOffice(me) || isAdmin(me);
  const [r, dv] = await Promise.all([api<Notice[]>('/notices'), office ? api<Delivery>(`/notify-deliveries?${new URLSearchParams({ ...(tt && { status: tt }), ...(kenh && { channel: kenh }) })}`) : Promise.resolve(null)]);
  const rows = Array.isArray(r.data) ? r.data : [], d = dv && dv.status < 400 ? dv.data : null;
  const num = (ch: string, st: string) => (d?.summary ?? []).filter((x) => x.channel === ch && x.status === st).reduce((a, x) => a + x.count, 0);
  const chip = (label: string, n: number, tone: 'ok' | 'bad' | 'neutral' | 'info') => <Tag key={label} tone={tone} className="mr-1.5 mt-1">{label}: {n}</Tag>;
  const sel = 'min-h-[38px] rounded-lg border border-slate-300 bg-white px-2 text-sm';
  return (
    <>
      <PageHeader me={me} slug="thong-bao" title="Thông báo và cảnh báo" pending={shell.pending} />
      <p className="mb-3 mt-0 text-sm text-slate-500">Hệ thống quét giấy tờ hết hạn mỗi ngày. Thông báo chưa đọc được ưu tiên ở đầu danh sách.</p>
      <div className="grid gap-3">
        {rows.map((n) => (
          <article key={n.id} className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
            <div className="min-w-0 flex-1 basis-72">
              <Tag tone={['expiry', 'debt', 'absence'].includes(n.type) ? 'bad' : 'info'}>{TYPES[n.type] ?? 'Thông báo hệ thống'}</Tag>
              <h3 className="mb-1 mt-1.5 text-[15px] font-bold text-slate-800">{translate(n.title)}{n.read ? null : <span className="ml-2 align-middle text-xs font-semibold text-danger">● Mới</span>}</h3>
              <p className="my-1 text-sm text-slate-600">{translate(n.message)}</p><small className="text-xs text-slate-500">{dmyHm(n.at)}</small>
            </div>
            <div className="flex gap-2">
              {n.read ? null : <ConfirmForm action={markReadAction} fields={{ id: n.id }} label="Đã đọc" variant="secondary" />}
              <ConfirmForm action={deleteNoticeAction} fields={{ id: n.id }} label="Xóa" variant="danger" confirm="Xóa thông báo này? Thao tác không thể hoàn tác." />
            </div>
          </article>
        ))}
        {!rows.length ? <p className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">Chưa có thông báo.</p> : null}
      </div>
      {d ? (
        <Card className="mt-6">
          <h2 id="tinh-trang-gui" className="mb-1 mt-0 text-[17px] font-bold text-slate-800">Tình trạng gửi thông báo</h2>
          <p className="mb-2 mt-0 text-[13px] text-slate-500">Mỗi lần hệ thống chuyển tin ra thông báo đẩy hoặc Zalo đều được ghi lại, để biết tin nào chưa tới học viên hoặc chưa được mở.</p>
          <div className="mb-3">{chip('Đẩy đã gửi', num('push', 'sent'), 'ok')}{chip('Chưa bật app', num('push', 'no_subscription'), 'neutral')}{chip('Đẩy lỗi', num('push', 'failed'), 'bad')}{chip('Zalo đã gửi', num('zalo', 'sent'), 'ok')}{chip('Zalo lỗi', num('zalo', 'failed'), 'bad')}{chip('Chờ báo tay', num('zalo_manual', 'queued'), 'info')}</div>
          <form method="get" className="mb-3 flex flex-wrap items-center gap-3 text-sm">
            <label className="flex items-center gap-1.5">Kênh <select name="kenh" defaultValue={kenh} className={sel}><option value="">Tất cả</option>{Object.entries(CHANNEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
            <label className="flex items-center gap-1.5">Trạng thái <select name="tt" defaultValue={tt} className={sel}><option value="">Tất cả</option>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v[0]}</option>)}</select></label>
            <button type="submit" className="min-h-[38px] rounded-lg border border-slate-400 bg-white px-4 text-sm font-semibold hover:border-brand hover:text-brand">Lọc</button>
          </form>
          <DataTable empty="Chưa có lần gửi nào." head={['Thời điểm', 'Người nhận', 'Tin', 'Kênh', 'Kết quả', 'Đã mở']}
            rows={d.rows.map((x) => { const st = STATUS[x.status] ?? [x.status, 'neutral' as const]; return [x.at, x.name, x.title, CHANNEL[x.channel] ?? x.channel, <span key="s"><Tag tone={st[1]}>{st[0]}</Tag>{x.error ? <small className="block text-slate-500">{x.error}</small> : null}</span>, x.readAt || '—']; })} />
        </Card>
      ) : null}
    </>
  );
}
