import { PickupBox, type PickupItem } from '@/components/schedule/PickupBox';
import { Calendar } from '@/components/schedule/Calendar';
import type { Panel } from '@/components/schedule/SelfBook';
import { Tag } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { DataTable } from '@/components/ui/DataTable';
import { LinkButton, Panel as Box } from '@/components/ui/Panel';
import type { CalConfig } from '@/lib/calendar';
import { dmy, numberFormat, weekdayOf } from '@/lib/format';
import { adminUrl } from '@/lib/urls';
import type { Me } from '@/types/auth';
import type { Fees } from '@/components/students/StudentDetail';
import { EXTRA_FEE_TYPES } from '@/lib/fees';
import { TodayBanner } from './TodayBanner';
import { KpiGrid } from './KpiGrid';
import { selectEnrollmentAction } from '@/app/admin/(shell)/enrollment-actions';

export interface Portal {
  name: string; code?: string; license?: string; status?: string; debt: number; className?: string; gks?: string; pending: number; selected: number; enrollments: { id: number; label: string }[];
  upcoming: { id: number; date: string; start: string; end: string; content: string; teacher: string; location: string; pickup?: PickupItem }[]; feedback: { date: string; status: string; content: string }[];
  progress: { name: string; pct: number | null; text: string; remain?: string; required?: boolean }[]; fees: Fees; results: { attempt: number; cells: string[] }[];
}
export interface TheoryMe { enabled: boolean; eligible: boolean; mode?: string; modeLabel?: string; pendingMode?: string; pendingLabel?: string; total: number; confirmedCount: number; sessions?: { date: string; start: string; confirmed?: boolean; absent?: boolean; canConfirm?: boolean }[] }
export interface PracticeMe { available?: boolean; want?: string; text: string; next?: string }
const vnd = (n: number) => `${numberFormat(n)} đ`;

/** Tổng quan của học viên (cổng thông tin): hôm nay, liên hệ, lịch (đặt/đổi giờ), hồ sơ, tiến độ, học phí, nhận xét, kết quả sát hạch. */
export function StudentDashboard({ me, d, cfg, panel, theory, practice, contact }: { me: Me; d: Portal; cfg: CalConfig; panel: Panel | null; theory: TheoryMe | null; practice: PracticeMe | null; contact: { phone?: string; zalo?: string } }) {
  const today = cfg.today, evs = [...cfg.events].sort((a, b) => (a.date + (a.start || '')).localeCompare(b.date + (b.start || '')));
  const mine = evs.filter((e) => e.date === today), nxt = evs.find((e) => e.date > today), where = (mine[0] ?? nxt)?.location;
  const mv = panel?.moves ?? {}, nextMovable = evs.find((e) => e.date >= today && mv[String(e.id)]);
  const tracked = d.progress.filter((p) => p.pct !== null && p.required !== false), avg = tracked.length ? Math.round(tracked.reduce((a, p) => a + (p.pct ?? 0), 0) / tracked.length) : null;
  const nextTheory = theory?.sessions?.find((s) => s.canConfirm) ?? theory?.sessions?.find((s) => !s.confirmed && !s.absent);
  const f = d.fees, overdue = f.schedule.reduce((a, r) => a + (r.overdue ? r.remaining : 0), 0);
  const act = 'inline-flex min-h-[42px] items-center rounded-lg border border-slate-400 bg-white px-4 text-sm font-semibold text-slate-800 hover:border-brand hover:text-brand';
  return (
    <div>
      <div className="mb-3.5 flex flex-wrap items-baseline gap-x-3 gap-y-1"><h2 className="m-0 text-xl font-bold text-slate-800">Xin chào, {me.name}</h2><span className="text-sm text-slate-500">{weekdayOf(today)}, {dmy(today)} · Học viên</span></div>
      <TodayBanner role="student" today={today} items={mine.map((e) => ({ id: e.id, date: e.date, start: e.start, end: e.end, type: e.type, className: e.class_name, teacher: e.teacher_name ?? '', vehicle: e.vehicle_name ?? '', place: e.location ?? '' }))} next={nxt ? { id: nxt.id, date: nxt.date, start: nxt.start, end: nxt.end, type: nxt.type, className: nxt.class_name, teacher: nxt.teacher_name ?? '', vehicle: nxt.vehicle_name ?? '', place: nxt.location ?? '' } : null} />
      <div className="mb-3.5 flex flex-wrap gap-2.5">
        {where ? <a className={act} target="_blank" rel="noopener noreferrer" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(where)}`}>📍 Xem đường đi</a> : null}
        {contact.phone ? <a className={act} href={`tel:${contact.phone.replace(/[^0-9+]/g, '')}`}>📞 Gọi trung tâm</a> : null}
        {contact.zalo && /^https:\/\//.test(contact.zalo) ? <a className={act} target="_blank" rel="noopener noreferrer" href={contact.zalo}>💬 Nhắn Zalo</a> : null}
        <a className={act} href={nextMovable ? adminUrl('lich-ca-nhan', { event: nextMovable.id }) : '#lich-sap-toi'}>{nextMovable ? '🔁 Xin đổi giờ buổi gần nhất' : '🔁 Xem lịch để xin đổi giờ'}</a>
      </div>
      <Calendar cfg={cfg} pendingList={[]} panel={panel} />

      {d.enrollments.length > 1 ? (
        <Card className="mt-5"><h2 className="mb-2 mt-0 text-[17px] font-bold text-slate-800">Chọn lần ghi danh</h2>
          <form action={selectEnrollmentAction} className="flex flex-wrap items-center gap-2"><select name="enrollment_id" defaultValue={d.selected} aria-label="Lần ghi danh" className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm">{d.enrollments.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}</select><Button type="submit">Xem hồ sơ</Button></form></Card>
      ) : null}
      <div className="mt-5"><KpiGrid items={[{ label: 'Mã hồ sơ', value: d.code || '—' }, { label: 'Hạng đăng ký', value: d.license || '—' }, { label: 'Trạng thái hồ sơ', value: d.status || '—' }, { label: 'Công nợ (VNĐ)', value: numberFormat(d.debt), tone: d.debt > 0 ? 'warn' : 'ok' }]} /></div>

      <div className="grid items-start gap-4 md:grid-cols-2">
        {d.pending > 0 ? <Box title="Việc cần làm"><p className="m-0 text-sm"><strong>{d.pending} yêu cầu đang chờ xử lý</strong></p><div className="mt-2"><LinkButton href={adminUrl('yeu-cau')}>Theo dõi yêu cầu</LinkButton></div></Box> : null}
        <Box title="Thông tin khóa học"><p className="my-1 text-sm"><strong>Học viên:</strong> {d.name}</p><p className="my-1 text-sm"><strong>Lớp:</strong> {d.className}</p><p className="my-1 text-sm"><strong>Giấy khám sức khỏe:</strong> {d.gks}</p></Box>
        {theory?.enabled && theory.eligible ? (
          <Box title="Lịch học lý thuyết">
            {theory.mode ? <p className="mt-0 text-sm">{theory.modeLabel} · đã xác nhận {theory.confirmedCount}/{theory.total} buổi{nextTheory ? <><br />Buổi tiếp theo: <strong>{weekdayOf(nextTheory.date)} {dmy(nextTheory.date)} lúc {nextTheory.start}</strong></> : null}</p>
              : theory.pendingMode ? <p className="mt-0 text-sm">Bạn đã chọn <strong>{theory.pendingLabel}</strong>, đang chờ trung tâm duyệt và xếp lịch.</p> : <p className="mt-0 text-sm">Bạn chưa chọn hình thức học lý thuyết (online / trực tiếp).</p>}
            <LinkButton href={adminUrl('ly-thuyet')}>{nextTheory?.canConfirm ? 'Xác nhận tham gia' : theory.mode ? 'Xem lịch lý thuyết' : theory.pendingMode ? 'Xem lựa chọn' : 'Chọn hình thức học'}</LinkButton>
          </Box>
        ) : null}
        {practice?.available ? <Box title="Sân thô (tự chọn)"><p className="mt-0 text-sm">{practice.want === 'yes' ? `Bạn đã đăng ký học sân thô · ${practice.text.replace('Sân thô (tự chọn): ', '')}${practice.next ? ` — buổi tiếp theo ${dmy(practice.next.slice(0, 10))} lúc ${practice.next.slice(11)}` : ''}` : practice.want === 'no' ? 'Bạn đã chọn không học sân thô.' : 'Học thêm sân thô (tự chọn) để làm quen xe trước khi học sa hình và đường trường.'}</p><LinkButton href={adminUrl('san-tho')}>{practice.want === 'yes' ? 'Xem / đặt giờ sân thô' : 'Xem chi tiết'}</LinkButton></Box> : null}
      </div>

      <Card className="mt-5">
        <h2 className="mb-2 mt-0 text-[17px] font-bold text-slate-800">Tiến độ học</h2>
        {avg !== null ? <div className="mb-3 flex items-baseline gap-2.5"><b className="text-[34px] text-brand">{avg}%</b><span className="text-sm text-slate-600">hoàn thành chung của khóa học</span></div> : null}
        {d.progress.length ? d.progress.map((p) => (
          <div key={p.name} className="mb-3"><div className="flex justify-between text-sm font-semibold"><span>{p.name}</span><span>{p.pct === null ? '—' : `${p.pct}%`}</span></div>
            {p.pct === null ? null : <div role="progressbar" aria-valuenow={p.pct} aria-valuemin={0} aria-valuemax={100} aria-label={p.name} className="mt-1 h-2 overflow-hidden rounded-full bg-slate-200"><i className="block h-full rounded-full bg-brand" style={{ width: `${p.pct}%` }} /></div>}
            <div className="mt-0.5 flex justify-between text-xs text-slate-500"><span>Đã học: {p.text}</span>{p.remain ? <span className="font-semibold text-amber-800">{p.remain}</span> : null}</div></div>
        )) : <p className="m-0 text-sm text-slate-500">Khóa học chưa cấu hình lộ trình.</p>}
      </Card>

      <Card className="mt-5"><h2 id="lich-sap-toi" className="mb-3 mt-0 text-[17px] font-bold text-slate-800">Lịch học sắp tới</h2>
        <DataTable empty="Chưa có lịch học sắp tới." head={['Ngày', 'Giờ', 'Nội dung', 'Giáo viên', 'Địa điểm', 'Thao tác']} rows={d.upcoming.map((s) => [s.date, `${s.start} - ${s.end}`, <div key={`c${s.id}`}>{s.content}{s.pickup ? <PickupBox source={[s.pickup]} student /> : null}</div>, s.teacher, s.location, mv[String(s.id)] ? <LinkButton key="m" href={adminUrl('lich-ca-nhan', { event: s.id })}>Xin đổi giờ</LinkButton> : '—'])} /></Card>

      <Card className="mt-5">
        <h2 className="mb-2 mt-0 text-[17px] font-bold text-slate-800">Học phí và các lần thanh toán</h2>
        <p className="mb-2 mt-0 text-sm">Tổng học phí: <strong>{vnd(f.total)}</strong> · Đã đóng ròng: <strong>{vnd(f.paid)}</strong> · Còn phải đóng: <strong>{vnd(Math.max(0, f.total - f.paid))}</strong></p>
        {overdue > 0 ? <div role="alert" className="mb-3 rounded-lg bg-danger-soft px-3.5 py-2.5 text-[13px] text-danger">Học phí đã quá hạn: <strong>{vnd(overdue)}</strong>. Vui lòng thanh toán hoặc liên hệ trung tâm để đối soát.</div> : null}
        {f.schedule.length ? <DataTable head={['Đợt', 'Hạn đóng', 'Phải đóng', 'Đã phân bổ', 'Còn lại', 'Trạng thái']} rows={f.schedule.map((r, i) => [`Đợt ${i + 1}`, r.date || 'Chưa định ngày', vnd(r.amount), vnd(r.paid), vnd(r.remaining), r.overdue ? 'Quá hạn' : r.remaining > 0 ? (r.date ? 'Chưa đến hạn' : 'Chưa định ngày') : 'Đã đóng đủ'])} /> : <p className="text-sm text-slate-500">Chưa thiết lập các đợt đóng học phí.</p>}
        {f.extra.length ? <><h3 className="mb-1 mt-4 text-sm font-bold">Khoản phí khác</h3><p className="mb-2 mt-0 text-[13px] text-slate-500">Để thanh toán khoản phí khác, vui lòng liên hệ trung tâm đối soát riêng.</p><DataTable head={['Khoản phí', 'Hạn đóng', 'Số tiền', 'Đã thu', 'Còn lại', 'Trạng thái', 'Ghi chú']} rows={f.extra.map((r) => [EXTRA_FEE_TYPES[r.type] ?? 'Khoản khác', r.due, vnd(r.amount), vnd(r.settled), vnd(r.remaining), r.status, r.note])} /></> : null}
        <h3 className="mb-2 mt-4 text-sm font-bold">Lịch sử phiếu thu</h3><DataTable empty="Chưa có phiếu thu." head={['Phiếu thu', 'Ngày thu', 'Số tiền', 'Phương thức', 'Ghi chú', 'Phân bổ khi thu']} rows={f.receipts.map((r) => [r.code, r.date, vnd(r.amount), r.method, r.note, r.allocation])} />
        <div className="mt-3"><LinkButton primary href={adminUrl('thanh-toan')}>Đóng học phí</LinkButton></div>
      </Card>

      <Card className="mt-5"><h2 className="mb-2 mt-0 text-[17px] font-bold text-slate-800">Nhận xét từ giáo viên</h2>
        {d.feedback.length ? d.feedback.map((x, i) => <p key={i} className="my-2 text-sm"><strong>{x.date} · {x.status}</strong><br />{x.content}</p>) : <p className="m-0 text-sm text-slate-500">Chưa có nhận xét mới.</p>}</Card>

      <Card className="mt-5"><h2 className="mb-3 mt-0 text-[17px] font-bold text-slate-800">Kết quả sát hạch</h2>
        <DataTable empty="Chưa có kết quả." head={['Lần thi', 'Lý thuyết', 'Mô phỏng', 'Sa hình', 'Đường trường', 'Chung cuộc']} rows={d.results.map((x) => [x.attempt, ...x.cells.map((c, i) => <Tag key={i} tone={/đạt|dat/i.test(c) && !/không|khong/i.test(c) ? 'ok' : 'neutral'}>{c}</Tag>)])} /></Card>
    </div>
  );
}
