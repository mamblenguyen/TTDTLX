import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/PageHeader';
import { Alert } from '@/components/ui/Alert';
import { Tag } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { PickupCalendar, type PickupCand } from '@/components/schedule/PickupCalendar';
import { ConfirmForm } from '@/components/ui/ConfirmForm';
import { DataTable } from '@/components/ui/DataTable';
import { FAIL_MSG } from '@/lib/biz';
import { dmy } from '@/lib/format';
import { requirePage } from '@/lib/guard';
import { isOffice } from '@/lib/permissions';
import { wdOf } from '@/lib/schedule';
import { api } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import { assignAllPickupAction, assignPickupAction, cancelPickupAction, clearPickupAction, flagPickupAction, newDatPickupAction } from './actions';

export const metadata: Metadata = { title: 'Chờ xếp rước' };

interface Proposal { sessionId: number; date: string; sameDay: boolean; daysBefore: number; start: string; end: string; newEnd: string; extra: number; pickupAt: string; arriveAt: string; dropAt: string; learnAt: string; teacherName: string; plate: string; students: string[]; mode: 'a' | 'b' | null; destination: string; night: boolean; kmShort: boolean }
interface Item {
  id: number; code: string; name: string; phone: string; province: string; kindLabel: string; label: string; date: string; daysLeft: number; planned: boolean; extraMinutes: number; noDat: boolean; noVehicleDat?: number; broken: boolean; address: string; chieu: 'di' | 've';
  dat: { sessionId: number; start: string; end: string; teacherName: string; plate: string; destination: string } | null; proposal?: Proposal | null;
  teacherOff: boolean; invalidOwn: boolean; tuLo: boolean; veHomSau: boolean; daNhan: string; xinDoi: { loai: 'diem_don' | 'gio'; noiDung: string } | null; canGhepLai: string; hoiVeSau: string; hocHomSau?: string;
}
interface NewDat { studentId: number; studentName: string; license: string; kmLeft: number; nightLeft: number; teacherId: number; teacherName: string; vehicleId: number; plate: string; date: string; start: string; end: string; busyUntil: string; night: boolean }

const inp = 'min-h-[38px] rounded-lg border border-slate-300 bg-white px-2 text-sm';
const day = (d: string) => `${wdOf(d)} ${dmy(d)}`;
const leg = (c: 'di' | 've') => (c === 've' ? 'Chở về' : 'Rước đi');

/** Ô "Đề xuất": buổi DAT tốt nhất (cùng ngày học trước; đúng tuyến trước tuyến mở) và nút ghép một lần bấm. */
function ProposalCell({ i }: { i: Item }) {
  if (i.planned || i.tuLo) return <span className="text-slate-400">—</span>;
  const p = i.proposal;
  if (!p) return (
    <span className="text-[13px] text-slate-500">
      {i.noVehicleDat ? <Tag tone="warn">Có {i.noVehicleDat} buổi DAT thiếu xe – bổ sung xe để ghép</Tag> : 'Ngày này chưa có xe rước'}
      <br /><Link className="font-semibold text-brand hover:underline" href={adminUrl('xep-ruoc', { id: i.id })}>Xếp DAT mới kèm {i.chieu === 've' ? 'chở về' : 'rước'} →</Link>
    </span>
  );
  return (
    <div className="text-[13px] leading-snug">
      <div><strong>{day(p.date)}</strong> · DAT {p.start}–{p.newEnd || p.end}
        {i.chieu === 've' ? (p.night ? <Tag tone="ok" className="ml-1">DAT tối</Tag> : null) : p.sameDay ? <Tag tone="ok" className="ml-1">Cùng ngày học</Tag> : <Tag tone="warn" className="ml-1">Đón trước {p.daysBefore} ngày</Tag>}
        {p.mode === 'b' ? <Tag tone="info" className="ml-1">Tuyến mở</Tag> : null}</div>
      <div className="text-slate-600">{p.teacherName} · Xe {p.plate || '—'}{p.students.length ? ` · HV DAT: ${p.students.join(', ')}` : ''}</div>
      <div className="text-slate-600">{i.chieu === 've' ? `Xuất phát khoảng ${p.pickupAt || '—'}, tới nơi ${p.dropAt || '—'}` : `Đón khoảng ${p.pickupAt || '—'}, về trung tâm ${p.arriveAt || '—'}${p.learnAt ? `, học ${p.learnAt}` : ''}`} (+{p.extra} phút)</div>
      {p.kmShort ? <div className="text-xs text-amber-800">Học viên DAT gần đủ km – cân nhắc trước khi đặt tuyến.</div> : null}
      {i.address ? (
        <form action={assignPickupAction} className="mt-1.5"><input type="hidden" name="id" value={i.id} /><input type="hidden" name="datSessionId" value={p.sessionId} /><input type="hidden" name="extraMinutes" value={p.extra} /><input type="hidden" name="address" value={i.address} />
          <Button type="submit" size="sm">{p.mode === 'b' ? `Đặt tuyến ${i.province} + Ghép` : 'Ghép theo đề xuất'}</Button></form>
      ) : <p className="mb-0 mt-1 text-xs text-amber-800">Chưa có {i.chieu === 've' ? 'điểm trả' : 'điểm đón'}: bấm "Ghép vào DAT" để nhập rồi ghép.</p>}
    </div>
  );
}

/** Các cờ của một chặng (thầy nghỉ, chuyến bị hủy, học viên xin đổi / đã nhận / tự lo / về hôm sau). */
function Flags({ i }: { i: Item }) {
  return (
    <span className="mt-1 flex flex-wrap gap-1">
      {i.teacherOff ? <Tag tone="bad">Thầy của chuyến rước nghỉ</Tag> : null}
      {i.invalidOwn ? <Tag tone="bad">Ghép sai: học viên chạy DAT chính buổi này</Tag> : null}
      {i.canGhepLai && !i.planned ? <Tag tone="bad">{i.canGhepLai}</Tag> : null}
      {i.xinDoi ? <Tag tone="warn">Xin đổi {i.xinDoi.loai === 'gio' ? 'giờ' : 'điểm'} đón{i.xinDoi.noiDung ? `: ${i.xinDoi.noiDung}` : ''}</Tag> : null}
      {i.daNhan ? <Tag tone="ok">Học viên đã nhận</Tag> : null}
      {i.tuLo ? <Tag>{i.chieu === 've' ? 'Học viên tự về' : 'Học viên tự đi'}</Tag> : null}
      {i.veHomSau ? <Tag tone="info">Về hôm sau</Tag> : null}
      {i.hocHomSau && !i.veHomSau ? <Tag tone="info">Hôm sau còn học: {i.hocHomSau} – nên về hôm sau</Tag> : null}
      {i.hoiVeSau && !i.planned && !i.tuLo && !i.veHomSau ? <Tag tone="info">Đã hỏi học viên về hôm sau</Tag> : null}
    </span>
  );
}

/** Chờ xếp rước: học viên ở tỉnh tập sân thô / cảm ứng / thi – chặng đi và chặng về, ghép vào buổi DAT theo tuyến. */
export default async function PickupPage({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  const { me, shell } = await requirePage('xep-ruoc');
  if (!isOffice(me)) redirect(adminUrl('dashboard', { msg: 'Bạn không có quyền truy cập mục này.', type: 'error' }));
  const one = (k: string) => { const v = searchParams[k]; return Array.isArray(v) ? v[0] : v; };
  const head = (t = 'Chờ xếp rước') => <PageHeader me={me} slug="xep-ruoc" title={t} pending={shell.pending} />;
  const id = Number(one('id')) || 0;

  // ---- Chọn buổi DAT để ghép cho một chặng ----
  if (id) {
    const extra = one('extra') || '';
    const r = await api<{ request: { code: string; name: string; phone: string; province: string; kindLabel: string; label: string; date: string; address: string; planned: boolean; chieu: 'di' | 've'; learnStart: string; learnEnd: string; veHomSau: boolean; returnDate: string }; extra: number | null; items: PickupCand[]; from: string }>(`/pickup/${id}/candidates${extra ? `?extra=${encodeURIComponent(extra)}` : ''}`);
    if (r.status >= 400) redirect(adminUrl('xep-ruoc', { msg: (r.data as any)?.message || FAIL_MSG, type: 'error' }));
    const d = r.data, q = d.request, okItems = d.items.filter((c) => c.ok), ve = q.chieu === 've', until = ve ? q.returnDate : q.date;
    const opt = !q.planned && !okItems.length ? await api<{ newDat: NewDat[]; nearby: { date: string; cach: 'a' | 'b' }[] }>(`/pickup-route/${id}/options`) : null;
    return (
      <>
        {head(ve ? 'Ghép chở về vào buổi DAT' : 'Ghép rước vào buổi DAT')}
        <Card className="mb-5">
          <h2 className="mb-2 mt-0 text-[17px] font-bold text-slate-800">{q.name} — {leg(q.chieu).toLowerCase()} · {q.kindLabel.toLowerCase()} {day(q.date)} <span className="text-sm font-normal text-slate-500">({q.code})</span></h2>
          <p className="mb-3 mt-0 text-sm"><Link className="font-semibold text-brand hover:underline" href={adminUrl('xep-ruoc')}>← Danh sách chờ xếp rước</Link></p>
          <p className="my-1 text-sm"><strong>Tỉnh:</strong> {q.province || '—'}{q.phone ? <> · <strong>SĐT:</strong> {q.phone}</> : null}{q.learnStart ? <> · <strong>Giờ học:</strong> {q.learnStart}–{q.learnEnd}</> : null}{ve && q.veHomSau ? <> · <Tag tone="info">Về hôm sau ({day(q.returnDate)})</Tag></> : null}</p>
          <p className="mb-3 mt-1 text-[13px] text-slate-500">{ve
            ? <>Chặng về: chọn buổi DAT <strong>{q.veHomSau ? 'ngày hôm sau' : 'trong ngày học'}</strong> mà xe xuất phát <strong>sau khi học viên học xong</strong>. Ưu tiên buổi đã đúng tuyến {q.province}, rồi buổi tuyến mở; ưu tiên DAT tối cho học viên DAT còn thiếu giờ đêm. Chỉ báo học viên, không cần xác nhận.</>
            : <>Lịch bên dưới là các buổi DAT <strong>đã có sẵn</strong> từ hôm nay đến <strong>ngày học {dmy(q.date)}</strong>: ưu tiên buổi cùng ngày học, rồi buổi trước ngày học (học viên được đón lên trước). Buổi <strong>đúng tuyến {q.province}</strong> trước, buổi <strong>tuyến mở</strong> (chưa ghi điểm đến) sau: ghép vào tuyến mở sẽ đặt tuyến {q.province} và báo thầy, học viên DAT (giờ học của họ không đổi). Buổi đã chốt tuyến tỉnh khác thì không ghép được.</>}
            {' '}Mỗi buổi DAT chở <strong>tối đa 2 học viên cùng tỉnh</strong>, không chở vào buổi DAT của chính học viên; buổi chưa gắn xe hiện nhãn <strong>Thiếu xe</strong>. Thời gian đi rước cộng vào cuối buổi DAT để khóa thầy và xe; học viên DAT vẫn thấy giờ học thật.</p>
          {q.planned ? <Alert>Chặng này đã được ghép. Hãy gỡ ở danh sách trước khi ghép lại.</Alert> : null}
          <form method="get" className="flex flex-wrap items-center gap-2 text-sm"><input type="hidden" name="id" value={id} />
            <label className="flex items-center gap-1.5">Thời gian đi rước (phút) <input name="extra" type="number" min={10} max={360} step={5} defaultValue={d.extra ?? ''} placeholder="Tự tính" className={`${inp} w-24`} /></label><span className="text-xs text-slate-500">Để trống: hệ thống tự tính theo quãng đường tới {q.province || 'tỉnh'} (đi và về).</span>
            <Button type="submit" variant="secondary">Kiểm tra lại</Button></form>
        </Card>
        {d.items.length && d.items.every((c) => c.noVehicle) ? <Alert>Chỉ có buổi DAT <strong>chưa gắn xe</strong>. Mở buổi đó ở <Link className="font-semibold underline" href={adminUrl('lich-tong')}>Lịch tổng</Link>, chọn xe, rồi quay lại ghép.</Alert> : null}
        {opt && opt.status < 400 ? (
          <Card className="mb-5">
            <h3 className="mb-2 mt-0 text-[15px] font-bold text-slate-800">Chưa có buổi DAT ghép được – xếp DAT mới kèm {ve ? 'chở về' : 'rước'}</h3>
            {opt.data.newDat.length ? (
              <>
                <p className="mb-2 mt-0 text-[13px] text-slate-500">Học viên đang chờ DAT (đúng hạng thầy dạy, còn thiếu km cho tuyến {q.province}). Bấm một lần: xếp buổi DAT (điểm đến {q.province}), báo học viên DAT, rồi ghép {ve ? 'chở về' : 'rước'} {q.name}.</p>
                <div className="grid gap-2">
                  {opt.data.newDat.map((o, k) => (
                    <form key={k} action={newDatPickupAction} className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 p-2 text-[13px]">
                      {Object.entries({ id, studentId: o.studentId, teacherId: o.teacherId, vehicleId: o.vehicleId, date: o.date, start: o.start, address: q.address }).map(([n, v]) => <input key={n} type="hidden" name={n} value={String(v)} />)}
                      <span><strong>{o.studentName}</strong> ({o.license}{o.kmLeft >= 0 ? `, còn ${o.kmLeft} km` : ''}{o.nightLeft > 0 ? `, thiếu ${o.nightLeft} giờ đêm` : ''}) · {day(o.date)} {o.start}–{o.end} (thầy bận tới {o.busyUntil}) · {o.teacherName} · Xe {o.plate}{o.night ? ' · DAT tối' : ''}</span>
                      <Button type="submit" size="sm" disabled={!q.address}>Xếp DAT + Ghép</Button>
                    </form>
                  ))}
                </div>
                {!q.address ? <p className="mb-0 mt-2 text-xs text-amber-800">Học viên chưa có {ve ? 'điểm trả' : 'điểm đón'} trong hồ sơ: nhập ở hồ sơ học viên trước.</p> : null}
              </>
            ) : <p className="my-0 text-[13px] text-slate-600">Không có học viên chờ DAT phù hợp hoặc không còn thầy, xe trống trong ngày.</p>}
            {opt.data.nearby.length ? <p className="mb-0 mt-3 text-[13px] text-slate-600">Ngày gần nhất có xe: {opt.data.nearby.map((n) => `${day(n.date)}${n.cach === 'b' ? ' (tuyến mở)' : ''}`).join(', ')}. Học viên vẫn giữ ngày đã chọn; nếu học viên đồng ý đổi thì đổi buổi học trước.</p> : null}
          </Card>
        ) : null}
        <Card>
          <form action={assignPickupAction}><input type="hidden" name="id" value={id} /><input type="hidden" name="extraMinutes" value={d.extra ?? ''} />
            <label className="mb-3 block text-sm font-semibold text-slate-700">{ve ? 'Điểm trả' : 'Điểm đón'} (báo cho thầy)
              <input name="address" defaultValue={q.address} required placeholder="Số nhà, đường, xã/phường, huyện" className={`${inp} mt-1 block w-full`} /></label>
            {d.items.length ? <PickupCalendar items={d.items} from={d.from} learnDate={until} learnLabel={day(until)} disabled={q.planned} chieu={q.chieu} province={q.province} /> : <p className="text-[13px] text-slate-500">Không có buổi DAT nào trong khoảng này.</p>}
            <div className="mt-4"><Button type="submit" disabled={!okItems.length || q.planned}>Ghép và báo thầy, học viên</Button></div>
          </form>
        </Card>
      </>
    );
  }

  // ---- Danh sách ----
  const mine = one('mine') === '1', only = one('chieu') === 've' ? 've' : one('chieu') === 'di' ? 'di' : '';
  const r = await api<{ items: Item[]; pending: number; pendingReturn: number; noDat: number; broken: number; teacherOff: number; invalidOwn: number; regroup: number; xinDoi: number }>(`/pickup/queue${mine ? '?mine=1' : ''}`);
  if (r.status >= 400) redirect(adminUrl('dashboard', { msg: (r.data as any)?.message || FAIL_MSG, type: 'error' }));
  const d = r.data, items = only ? d.items.filter((i) => i.chieu === only) : d.items;
  const chip = (on: boolean) => `inline-flex min-h-[36px] items-center rounded-full border px-3.5 text-[13px] font-semibold ${on ? 'border-brand bg-brand text-white' : 'border-slate-300 bg-white text-slate-700'}`;
  const args = (o: Record<string, string | number>) => ({ ...(mine ? { mine: 1 } : {}), ...(only ? { chieu: only } : {}), ...o });
  return (
    <>
      {head()}
      <Card className="mb-5">
        <h2 className="mb-2 mt-0 text-[17px] font-bold text-slate-800">Học viên tỉnh cần rước ({d.items.filter((i) => i.chieu === 'di').length} buổi)</h2>
        <details className="mb-3 text-[13px] text-slate-500"><summary className="cursor-pointer font-semibold text-brand">Cách hoạt động</summary>
          <p className="mb-0 mt-1.5">Mỗi buổi sân thô, cảm ứng của học viên có chọn <strong>Tỉnh</strong> có 2 chặng: <strong>rước đi</strong> (đón lên trung tâm) và <strong>chở về</strong> (sau buổi học, chỉ báo); buổi thi chỉ có rước đi. Sa hình, lý thuyết, DAT không rước.
          Học viên giữ ngày đã chọn; trung tâm ghép vào buổi DAT <strong>đúng tuyến</strong> tỉnh đó, hoặc buổi <strong>tuyến mở</strong> (đặt tuyến khi ghép), hoặc <strong>xếp DAT mới</strong> cho học viên đang chờ DAT. Buổi DAT bị hủy / dời, buổi học bị hủy / đổi: hệ thống tự gỡ ghép, báo học viên và thầy, gắn cờ để ghép lại. Chặng về không có chuyến thì hệ thống hỏi học viên về hôm sau hay tự về.</p></details>
        <p className="mb-3 mt-0 flex flex-wrap gap-2">
          <Link href={adminUrl('xep-ruoc', mine ? { ...(only ? { chieu: only } : {}) } : args({ mine: 1 }))} aria-pressed={mine} className={chip(mine)}>Chỉ học viên của tôi</Link>
          <Link href={adminUrl('xep-ruoc', { ...(mine ? { mine: 1 } : {}) })} className={chip(!only)}>Cả 2 chặng</Link>
          <Link href={adminUrl('xep-ruoc', { ...(mine ? { mine: 1 } : {}), chieu: 'di' })} className={chip(only === 'di')}>Rước đi ({d.pending} chờ)</Link>
          <Link href={adminUrl('xep-ruoc', { ...(mine ? { mine: 1 } : {}), chieu: 've' })} className={chip(only === 've')}>Chở về ({d.pendingReturn} chờ)</Link>
        </p>
        {d.pending - d.noDat > 0 ? <div className="mb-3"><ConfirmForm action={assignAllPickupAction} fields={{}} confirm="Ghép RƯỚC ĐI tự động cho các yêu cầu đã có điểm đón và có buổi DAT ghép được (cùng ngày học trước; buổi tuyến mở sẽ được đặt tuyến, báo thầy và học viên DAT)? Chặng về ghép tay từng dòng." label="Ghép rước đi tự động" variant="primary" /><p className="mb-0 mt-1.5 text-[13px] text-slate-500">Chỉ ghép chặng đi đã có điểm đón và có buổi DAT ghép được (bỏ qua buổi tuyến mở khi học viên DAT gần đủ km). Chặng về và xếp DAT mới làm ở từng dòng.</p></div> : null}
        {d.teacherOff ? <Alert><strong>{d.teacherOff}</strong> chuyến rước có <strong>thầy nghỉ</strong> (lịch nghỉ mới). Hệ thống không tự gỡ: đổi thầy cho buổi DAT hoặc gỡ rồi ghép lại.</Alert> : null}
        {d.regroup ? <Alert><strong>{d.regroup}</strong> chặng có chuyến bị hủy hoặc dời, <strong>cần ghép lại</strong> (học viên đã được báo hủy xe).</Alert> : null}
        {d.xinDoi ? <Alert><strong>{d.xinDoi}</strong> học viên xin đổi giờ hoặc điểm đón. Liên hệ học viên, sửa rồi bấm "Đã xử lý".</Alert> : null}
        {d.invalidOwn ? <Alert><strong>{d.invalidOwn}</strong> chuyến ghép sai (học viên được rước chạy DAT chính buổi đó). Hãy gỡ rồi ghép lại.</Alert> : null}
        {d.noDat ? <Alert><strong>{d.noDat}</strong> chặng đi chưa có xe rước. Mở từng dòng để xếp DAT mới kèm rước.</Alert> : null}
        <DataTable empty="Chưa có học viên nào cần rước. Học viên ở xa: chọn 'Nơi đăng ký' là văn phòng tỉnh trong hồ sơ, hệ thống sẽ tự tạo yêu cầu."
          head={['Học viên', 'Chặng', 'Hạng mục', 'Ngày', 'Trạng thái', 'Đề xuất', '']}
          rows={items.map((i) => [
            <span key="n"><strong>{i.name}</strong>{i.phone ? <><br /><span className="text-xs text-slate-500">{i.phone}</span></> : null}<br /><span className="text-xs text-slate-500">{i.province} · {i.code}</span></span>,
            <Tag key="c" tone={i.chieu === 've' ? 'info' : 'neutral'}>{leg(i.chieu)}</Tag>,
            i.label,
            <span key="d">{day(i.date)}{!i.planned && !i.tuLo && i.daysLeft <= 3 ? <Tag tone="warn" className="ml-1.5">còn {Math.max(0, i.daysLeft)} ngày</Tag> : null}</span>,
            <span key="s">{i.planned && i.dat ? <><Tag tone={i.broken ? 'warn' : 'ok'}>{i.broken ? 'Buổi DAT bị dời sau ngày học' : 'Đã ghép'}</Tag><br /><span className="text-xs text-slate-600">{i.dat.teacherName} · {i.dat.plate} · {i.dat.start}–{i.dat.end} (+{i.extraMinutes} phút){i.dat.destination ? ` · tuyến ${i.dat.destination}` : ''}</span></>
              : i.tuLo ? null : i.noDat ? <Tag tone="warn">{i.noVehicleDat ? 'Buổi DAT thiếu xe' : 'Ngày này chưa có xe rước'}</Tag> : <Tag>Chờ xếp</Tag>}<Flags i={i} /></span>,
            <ProposalCell key="p" i={i} />,
            <span key="a" className="flex flex-col items-start gap-1">
              {i.planned ? <ConfirmForm action={cancelPickupAction} fields={{ id: i.id }} label="Gỡ ghép" variant="secondary" />
                : !i.tuLo ? <Link className="font-semibold text-brand hover:underline" href={adminUrl('xep-ruoc', { id: i.id })}>Ghép vào DAT</Link> : null}
              {!i.planned ? <form action={flagPickupAction}><input type="hidden" name="id" value={i.id} /><input type="hidden" name="key" value="tuLo" /><input type="hidden" name="on" value={i.tuLo ? '0' : '1'} /><button type="submit" className="text-xs font-semibold text-slate-600 hover:underline">{i.tuLo ? 'Bỏ "tự lo"' : i.chieu === 've' ? 'Học viên tự về' : 'Học viên tự đi'}</button></form> : null}
              {i.chieu === 've' && !i.planned && !i.tuLo ? <form action={flagPickupAction}><input type="hidden" name="id" value={i.id} /><input type="hidden" name="key" value="veHomSau" /><input type="hidden" name="on" value={i.veHomSau ? '0' : '1'} /><button type="submit" className="text-xs font-semibold text-slate-600 hover:underline">{i.veHomSau ? 'Về trong ngày' : 'Về hôm sau'}</button></form> : null}
              {i.xinDoi || (i.canGhepLai && !i.planned) ? <form action={clearPickupAction}><input type="hidden" name="id" value={i.id} /><button type="submit" className="text-xs font-semibold text-slate-600 hover:underline">Đã xử lý</button></form> : null}
            </span>,
          ])} />
      </Card>
    </>
  );
}
