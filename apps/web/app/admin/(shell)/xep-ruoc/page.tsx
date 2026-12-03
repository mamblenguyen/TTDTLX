import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/PageHeader';
import { Alert } from '@/components/ui/Alert';
import { Tag } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ConfirmForm } from '@/components/ui/ConfirmForm';
import { DataTable } from '@/components/ui/DataTable';
import { FAIL_MSG } from '@/lib/biz';
import { dmy } from '@/lib/format';
import { requirePage } from '@/lib/guard';
import { isOffice } from '@/lib/permissions';
import { wdOf } from '@/lib/schedule';
import { api } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import { assignAllPickupAction, assignPickupAction, cancelPickupAction } from './actions';

export const metadata: Metadata = { title: 'Chờ xếp rước' };

interface Item { id: number; name: string; phone: string; province: string; kindLabel: string; label: string; date: string; daysLeft: number; planned: boolean; extraMinutes: number; noDat: boolean; broken: boolean; address: string;
  dat: { sessionId: number; start: string; end: string; teacherName: string; plate: string } | null }
interface Cand { extra: number; pickupAt: string; arriveAt: string; learnAt: string; oneWay: number; sessionId: number; start: string; end: string; newEnd: string; teacherName: string; plate: string; students: string[]; pickups: number; sameProvince: boolean; ok: boolean; reasons: string[] }

const inp = 'min-h-[38px] rounded-lg border border-slate-300 bg-white px-2 text-sm';
const day = (d: string) => `${wdOf(d)} ${dmy(d)}`;

/** Chờ xếp rước: học viên ở tỉnh tập sân thô / cảm ứng / thi. Ghép vào buổi DAT CÓ SẴN cùng ngày; thầy tự sắp tuyến. */
export default async function PickupPage({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  const { me, shell } = await requirePage('xep-ruoc');
  if (!isOffice(me)) redirect(adminUrl('dashboard', { msg: 'Bạn không có quyền truy cập mục này.', type: 'error' }));
  const one = (k: string) => { const v = searchParams[k]; return Array.isArray(v) ? v[0] : v; };
  const head = (t = 'Chờ xếp rước') => <PageHeader me={me} slug="xep-ruoc" title={t} pending={shell.pending} />;
  const id = Number(one('id')) || 0;

  // ---- Chọn buổi DAT để ghép cho một yêu cầu ----
  if (id) {
    const extra = one('extra') || '';
    const r = await api<{ request: { name: string; phone: string; province: string; kindLabel: string; label: string; date: string; address: string; planned: boolean }; extra: number | null; items: Cand[] }>(`/pickup/${id}/candidates${extra ? `?extra=${encodeURIComponent(extra)}` : ''}`);
    if (r.status >= 400) redirect(adminUrl('xep-ruoc', { msg: (r.data as any)?.message || FAIL_MSG, type: 'error' }));
    const d = r.data, q = d.request, okItems = d.items.filter((c) => c.ok);
    return (
      <>
        {head('Ghép rước vào buổi DAT')}
        <Card className="mb-5">
          <h2 className="mb-2 mt-0 text-[17px] font-bold text-slate-800">{q.name} — {q.kindLabel.toLowerCase()} {day(q.date)}</h2>
          <p className="mb-3 mt-0 text-sm"><Link className="font-semibold text-brand hover:underline" href={adminUrl('xep-ruoc')}>← Danh sách chờ xếp rước</Link></p>
          <p className="my-1 text-sm"><strong>Tỉnh:</strong> {q.province || '—'}{q.phone ? <> · <strong>SĐT:</strong> {q.phone}</> : null}</p>
          <p className="mb-3 mt-1 text-[13px] text-slate-500">Chỉ ghép được vào buổi DAT <strong>đã có sẵn</strong> trong ngày (đã có thầy và xe). Thời gian đi rước được cộng vào cuối buổi DAT để khóa thầy và xe trong lúc đi đón; thầy tự sắp tuyến. Hệ thống tự tính theo quãng đường tới tỉnh (đi và về), đón học viên để <strong>về tới trung tâm trước giờ học</strong> ít nhất 15 phút; buổi DAT nào đón không kịp sẽ không cho ghép. Hệ thống không tự dời buổi DAT đã báo học viên.</p>
          {q.planned ? <Alert>Yêu cầu này đã được ghép. Hãy gỡ ở danh sách trước khi ghép lại.</Alert> : null}
          <form method="get" className="flex flex-wrap items-center gap-2 text-sm"><input type="hidden" name="id" value={id} />
            <label className="flex items-center gap-1.5">Thời gian đi rước (phút) <input name="extra" type="number" min={10} max={360} step={5} defaultValue={d.extra ?? ''} placeholder="Tự tính" className={`${inp} w-24`} /></label><span className="text-xs text-slate-500">Để trống: hệ thống tự tính (đi và về, khoảng {d.items[0]?.oneWay ?? 90} phút mỗi chiều tới {q.province || 'tỉnh'}).</span>
            <Button type="submit" variant="secondary">Kiểm tra lại</Button></form>
        </Card>
        {!d.items.length ? <Alert>Ngày {day(q.date)} chưa có buổi DAT nào (đủ thầy và xe) để ghép. Hãy xếp thêm một buổi DAT cho ngày này ở Lịch tổng, rồi quay lại ghép rước.</Alert> : (
          <Card>
            <form action={assignPickupAction}><input type="hidden" name="id" value={id} /><input type="hidden" name="extraMinutes" value={d.extra ?? ''} />
              <label className="mb-3 block text-sm font-semibold text-slate-700">Điểm đón (báo cho thầy)
                <input name="address" defaultValue={q.address} required placeholder="Số nhà, đường, xã/phường, huyện" className={`${inp} mt-1 block w-full`} /></label>
              <DataTable empty="" head={['Chọn', 'Giờ DAT', 'Giáo viên', 'Xe', 'Học viên DAT', 'Thời gian rước', 'Đón học viên lúc', 'Về tới trung tâm', 'Giờ học của học viên', 'Ghi chú']}
                rows={d.items.map((c) => [
                  <input key="r" type="radio" name="datSessionId" value={c.sessionId} disabled={!c.ok || q.planned} defaultChecked={c.ok && c === okItems[0]} aria-label={`Chọn buổi ${c.start}`} />,
                  `${c.start}–${c.end}`, c.teacherName, c.plate, c.students.join(', ') || '—', `${c.extra} phút`, c.pickupAt ? `~${c.pickupAt}` : '—', c.arriveAt || '—', c.learnAt || '—',
                  <span key="n" className="flex flex-wrap gap-1">{c.ok ? <Tag tone="ok">Ghép được</Tag> : c.reasons.map((x, i) => <Tag key={i} tone="warn">{x}</Tag>)}{c.pickups ? <Tag tone="info">Đã rước {c.pickups} người</Tag> : null}{c.sameProvince ? <Tag tone="info">Cùng tỉnh</Tag> : null}</span>,
                ])} />
              <div className="mt-4"><Button type="submit" disabled={!okItems.length || q.planned}>Ghép và báo thầy, học viên</Button></div>
            </form>
          </Card>
        )}
      </>
    );
  }

  // ---- Danh sách ----
  const mine = one('mine') === '1';
  const r = await api<{ items: Item[]; pending: number; noDat: number; broken: number }>(`/pickup/queue${mine ? '?mine=1' : ''}`);
  if (r.status >= 400) redirect(adminUrl('dashboard', { msg: (r.data as any)?.message || FAIL_MSG, type: 'error' }));
  const d = r.data;
  return (
    <>
      {head()}
      <Card className="mb-5">
        <h2 className="mb-2 mt-0 text-[17px] font-bold text-slate-800">Học viên tỉnh cần rước ({d.items.length})</h2>
        <details className="mb-3 text-[13px] text-slate-500"><summary className="cursor-pointer font-semibold text-brand">Cách hoạt động</summary><p className="mb-0 mt-1.5">Mỗi buổi sân thô, cảm ứng hoặc thi của học viên có chọn <strong>Tỉnh</strong> sẽ tự vào danh sách này (lý thuyết thì không cần rước). Ghép vào buổi DAT có sẵn trong đúng ngày; thầy tự sắp tuyến, thời gian đi rước tính vào giờ và km DAT.</p></details>
        <p className="mb-3 mt-0"><Link href={adminUrl('xep-ruoc', mine ? {} : { mine: 1 })} aria-pressed={mine} className={`inline-flex min-h-[36px] items-center rounded-full border px-3.5 text-[13px] font-semibold ${mine ? 'border-brand bg-brand text-white' : 'border-slate-300 bg-white text-slate-700'}`}>Chỉ học viên của tôi</Link></p>
        {d.pending - d.noDat > 0 ? <div className="mb-3"><ConfirmForm action={assignAllPickupAction} fields={{}} confirm="Ghép rước tự động cho các yêu cầu đã có điểm đón và có buổi DAT cùng ngày? Học viên và thầy sẽ được báo." label="Ghép rước tự động cho tất cả" variant="primary" /><p className="mb-0 mt-1.5 text-[13px] text-slate-500">Chỉ ghép những yêu cầu đã có điểm đón và có buổi DAT cùng ngày ghép được (thầy, xe không trùng); còn lại ghép tay ở từng dòng.</p></div> : null}
        {d.noDat ? <Alert><strong>{d.noDat}</strong> yêu cầu ở ngày chưa có buổi DAT nào. Hãy xếp thêm một buổi DAT cho ngày đó ở Lịch tổng rồi ghép rước.</Alert> : null}
        {d.broken ? <Alert><strong>{d.broken}</strong> yêu cầu đã ghép nhưng buổi DAT bị đổi sang ngày khác. Hãy gỡ rồi ghép lại.</Alert> : null}
        <DataTable empty="Chưa có học viên nào cần rước. Chọn Tỉnh ở hồ sơ học viên ở xa để hệ thống tự tạo yêu cầu."
          head={['Học viên', 'Tỉnh', 'Hạng mục', 'Ngày', 'Trạng thái', '']}
          rows={d.items.map((i) => [
            <span key="n"><strong>{i.name}</strong>{i.phone ? <><br /><span className="text-xs text-slate-500">{i.phone}</span></> : null}</span>, i.province, i.label, <span key="d">{day(i.date)}{!i.planned && i.daysLeft <= 3 ? <Tag tone="warn" className="ml-1.5">còn {Math.max(0, i.daysLeft)} ngày</Tag> : null}</span>,
            i.planned && i.dat ? <span key="s"><Tag tone={i.broken ? 'warn' : 'ok'}>{i.broken ? 'Buổi DAT đã đổi ngày' : 'Đã ghép'}</Tag><br /><span className="text-xs text-slate-600">{i.dat.teacherName} · {i.dat.plate} · {i.dat.start}–{i.dat.end} (+{i.extraMinutes} phút)</span></span>
              : i.noDat ? <Tag key="s" tone="warn">Chưa có buổi DAT trong ngày</Tag> : <Tag key="s">Chờ xếp</Tag>,
            i.planned ? <ConfirmForm key="a" action={cancelPickupAction} fields={{ id: i.id }} label="Gỡ ghép" variant="secondary" />
              : <Link key="a" className="font-semibold text-brand hover:underline" href={adminUrl('xep-ruoc', { id: i.id })}>Ghép vào DAT</Link>,
          ])} />
      </Card>
    </>
  );
}
