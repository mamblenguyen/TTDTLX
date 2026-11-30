import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { PageHeader } from '@/components/layout/PageHeader';
import { DatePicker } from '@/components/schedule/DatePicker';
import { cn } from '@/components/ui/cn';
import { Card } from '@/components/ui/Card';
import { LinkButton } from '@/components/ui/Panel';
import { dmy } from '@/lib/format';
import { requirePage } from '@/lib/guard';
import { addDay, mins } from '@/lib/schedule';
import { api } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';

export const metadata: Metadata = { title: 'Giờ dạy giáo viên' };

const DOW = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const dm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const dowOf = (d: string) => (new Date(Date.parse(`${d}T12:00:00Z`).valueOf()).getUTCDay() + 6) % 7;
const num = (v: number) => { const r = Math.round(v * 100) / 100; return r.toLocaleString('vi-VN', { maximumFractionDigits: 2 }); };
const hh = (n: number) => `${String(n).padStart(2, '0')}:00`;
const TYPE: Record<string, string> = { 'Lý thuyết': 'bg-emerald-100 text-emerald-950 border-emerald-300', 'Thực hành': 'bg-blue-100 text-blue-950 border-blue-300', 'Mô phỏng': 'bg-violet-100 text-violet-950 border-violet-300', Thi: 'bg-rose-100 text-rose-950 border-rose-300' };
const pill = 'inline-flex min-h-[36px] items-center rounded-lg border border-slate-400 bg-white px-3 text-sm font-semibold text-slate-800 hover:border-brand hover:bg-brand-soft hover:text-brand';

interface Sess { id: number; start: string; end: string; class: string; type: string }
interface Cell { state: 'busy' | 'off' | 'free'; text?: string; session?: number }
interface Col { h: number; span: number; cell: Cell }
interface Data {
  mode: string; date: string; from: string; to: string; prev: string; next: string; today: string; gv: number; monday: string; admin: boolean; hourStart: number; hourEnd: number;
  teachers: { id: number; name: string }[]; range: Record<number, Record<string, Sess[]>>; off: Record<number, string[]>; dayCols: Record<number, Col[]>;
  week?: { days: string[]; cols: Record<string, Col[]>; range: Record<string, Sess[]>; off: string[] };
}

const Legend = () => <p className="my-2 flex flex-wrap gap-2 text-xs"><span className="rounded border border-slate-300 bg-white px-2 py-0.5">Trống</span><span className={cn('rounded border px-2 py-0.5', TYPE['Lý thuyết'])}>Lý thuyết</span><span className={cn('rounded border px-2 py-0.5', TYPE['Thực hành'])}>Thực hành</span><span className={cn('rounded border px-2 py-0.5', TYPE['Mô phỏng'])}>Mô phỏng</span><span className={cn('rounded border px-2 py-0.5', TYPE.Thi)}>Thi</span><span className="rounded bg-slate-200 px-2 py-0.5">Nghỉ / ngoài giờ nhận dạy</span></p>;

/** Danh sách theo giáo viên cho điện thoại. */
function Agenda({ d, ids, from, to, all }: { d: Data; ids: number[]; from: string; to: string; all: boolean }) {
  return (
    <div className="grid gap-3 md:hidden">
      {ids.map((tid) => {
        let count = 0, m = 0; const days: ReactNode[] = [];
        for (let x = from; x <= to; x = addDay(x, 1)) {
          const list = d.range[tid]?.[x] ?? [], off = (d.off[tid] ?? []).includes(x);
          if (!list.length && !off && !all) continue;
          list.forEach((s) => { count++; m += Math.max(0, mins(s.end) - mins(s.start)); });
          days.push(<div key={x} className="flex gap-3 border-t border-slate-100 py-1.5"><span className="w-14 shrink-0 text-xs font-bold text-slate-600">{DOW[dowOf(x)]} {dm(x)}</span>
            <div className="flex min-w-0 flex-1 flex-col gap-1">{off ? <span className="text-xs text-slate-500">Nghỉ</span> : null}
              {list.map((s) => <a key={s.id} href={adminUrl('lich-ca-nhan', { ngay: x, event: s.id, che_do: 'week' })} className={cn('rounded-md border px-2 py-1 text-[13px]', TYPE[s.type])}><strong>{s.start}–{s.end}</strong> {s.class} · {s.type}</a>)}
              {!list.length && !off ? <span className="text-xs text-slate-400">Trống</span> : null}</div></div>);
        }
        return <section key={tid} className="rounded-xl border border-slate-200 bg-white p-3"><h4 className="m-0 text-sm font-bold text-slate-800">{d.teachers.find((t) => t.id === tid)?.name} <small className="font-normal text-slate-500">{count} buổi · {num(m / 60)} giờ</small></h4>{days.length ? days : <p className="m-0 text-xs text-slate-500">Chưa có lịch trong kỳ.</p>}</section>;
      })}
    </div>
  );
}

const CellTd = ({ c, day, span }: { c: Cell; day: string; span: number }) => (
  <td rowSpan={span} className={cn('border border-slate-100 px-1.5 py-1 align-top text-xs', c.state === 'busy' && 'bg-blue-50', c.state === 'off' && 'bg-slate-200 text-slate-500')}>
    {c.state === 'busy' ? <a className="font-semibold text-blue-900 hover:underline" href={adminUrl('lich-ca-nhan', { ngay: day, event: c.session, che_do: 'week' })}>{c.text}</a> : c.state === 'off' ? 'Nghỉ' : ''}
  </td>
);
const Th = ({ children }: { children: ReactNode }) => <th className="sticky top-0 whitespace-nowrap border-b border-slate-200 bg-slate-50 px-2 py-2 text-xs font-bold text-slate-600">{children}</th>;

/** Giờ dạy giáo viên: tất cả giáo viên theo ngày / tuần / tháng và lịch tuần của một giáo viên (chỉ đọc). */
export default async function LoadPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  const { me, shell } = await requirePage('gio-day');
  const q = new URLSearchParams(); for (const k of ['che_do', 'ngay', 'gv', 'tuan']) if (searchParams[k]) q.set(k, searchParams[k]!);
  const r = await api<Data>(`/gio-day${q.size ? `?${q}` : ''}`);
  if (r.status >= 400) redirect('/admin');
  const d = r.data, ids = d.teachers.map((t) => t.id);
  const link = (o: Record<string, string | number> = {}) => adminUrl('gio-day', { che_do: d.mode, ngay: d.date, gv: d.gv, tuan: d.monday, ...o });
  const gvLink = (tid: number) => `${link({ gv: tid, tuan: addDay(d.date, -dowOf(d.date)) })}#luoi-tuan`;
  const days: string[] = []; if (d.mode !== 'ngay') for (let x = d.from; x <= d.to; x = addDay(x, 1)) days.push(x);
  return (
    <>
      <PageHeader me={me} slug="gio-day" title="Giờ dạy giáo viên" pending={shell.pending} />
      {me.role === 'giao_vien' ? <nav className="mb-4 flex flex-wrap gap-2" aria-label="Việc của giáo viên"><LinkButton href={adminUrl('lich-ca-nhan')}>📅 Lịch dạy của tôi</LinkButton><LinkButton href={adminUrl('xin-nghi')}>🌴 Xin nghỉ dạy & lịch nghỉ</LinkButton><LinkButton primary href={adminUrl('gio-day')}>⏱ Giờ dạy đã tích lũy</LinkButton></nav> : null}
      <Card className="mb-5">
        <h2 id="tat-ca" className="mb-3 mt-0 text-[17px] font-bold text-slate-800">Tất cả giáo viên</h2>
        <form method="get" className="mb-3 flex flex-wrap items-end gap-3"><input type="hidden" name="gv" value={d.gv} /><input type="hidden" name="tuan" value={d.monday} />
          <label className="grid gap-1 text-[13px] font-bold text-slate-700">Xem<select name="che_do" defaultValue={d.mode} className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-2 text-sm font-normal">{[['ngay', 'Theo ngày'], ['tuan', 'Theo tuần'], ['thang', 'Theo tháng']].map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label className="grid gap-1 text-[13px] font-bold text-slate-700">{d.mode === 'thang' ? 'Chọn ngày trong tháng' : d.mode === 'tuan' ? 'Chọn ngày trong tuần' : 'Ngày'}<input type="date" name="ngay" defaultValue={d.date} className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-2 text-sm font-normal" /></label>
          <button type="submit" className={pill}>Xem</button></form>
        <p className="my-2 flex flex-wrap items-center gap-3 text-sm"><Link className={pill} href={`${link({ ngay: d.prev })}#tat-ca`}>← Trước</Link><strong>{d.mode === 'ngay' ? dmy(d.from) : `${dmy(d.from)} – ${dmy(d.to)}`}</strong><Link className={pill} href={`${link({ ngay: d.next })}#tat-ca`}>Sau →</Link><Link className={pill} href={`${link({ ngay: d.today })}#tat-ca`}>Hôm nay</Link></p>
        <Legend />
        {!ids.length ? <p className="text-sm text-slate-500">Chưa có giáo viên.</p> : d.mode === 'ngay' ? (
          <>
            <Agenda d={d} ids={ids} from={d.from} to={d.to} all />
            <div className="hidden overflow-x-auto rounded-xl border border-slate-200 md:block"><table className="w-full border-collapse"><thead><tr><Th>Giờ</Th>{d.teachers.map((t) => <Th key={t.id}><Link className="text-brand hover:underline" href={gvLink(t.id)}>{t.name}</Link></Th>)}</tr></thead>
              <tbody>
                {Array.from({ length: d.hourEnd - d.hourStart }, (_, i) => d.hourStart + i).map((hr) => (
                  <tr key={hr}><th scope="row" className="w-16 border border-slate-100 bg-slate-50 px-2 text-right text-xs font-semibold text-slate-500">{hh(hr)}</th>
                    {d.teachers.map((t) => { const e = d.dayCols[t.id]?.find((x) => x.h === hr); return e ? <CellTd key={t.id} c={e.cell} day={d.date} span={e.span} /> : null; })}</tr>
                ))}
                <tr><th scope="row" className="border border-slate-100 bg-slate-50 px-2 text-right text-xs font-semibold text-slate-500">{hh(d.hourEnd)}</th><td colSpan={ids.length} aria-hidden="true" /></tr>
              </tbody></table></div>
          </>
        ) : (
          <>
            <Agenda d={d} ids={ids} from={d.from} to={d.to} all={false} />
            <div className="hidden overflow-x-auto rounded-xl border border-slate-200 md:block"><table className="w-full border-collapse"><thead><tr><Th>Giáo viên</Th>{days.map((x) => <Th key={x}><Link className="text-brand hover:underline" href={`${link({ che_do: 'ngay', ngay: x })}#tat-ca`}>{DOW[dowOf(x)]} {dm(x)}</Link></Th>)}{d.mode === 'thang' ? <Th>Tổng giờ</Th> : null}</tr></thead>
              <tbody>
                {d.teachers.map((t) => {
                  let total = 0;
                  const cells = days.map((x) => {
                    const list = d.range[t.id]?.[x] ?? [], off = (d.off[t.id] ?? []).includes(x);
                    list.forEach((s) => { total += Math.max(0, mins(s.end) - mins(s.start)); });
                    return <td key={x} className={cn('min-w-[90px] border border-slate-100 px-1 py-1 align-top text-xs', off && 'bg-slate-200 text-slate-500')}>{off ? 'Nghỉ' : null}
                      {list.map((s) => <a key={s.id} title={`${s.start}–${s.end} · ${s.class} · ${s.type}`} href={adminUrl('lich-ca-nhan', { ngay: x, event: s.id, che_do: 'week' })} className={cn('mb-0.5 block rounded border px-1 py-0.5', TYPE[s.type])}>{d.mode === 'thang' ? s.start : <><strong>{s.start}–{s.end}</strong><br />{s.class} · {s.type}</>}</a>)}</td>;
                  });
                  return <tr key={t.id}><th className="whitespace-nowrap border border-slate-100 bg-slate-50 px-2 py-1 text-left text-xs"><Link className="text-brand hover:underline" href={gvLink(t.id)}>{t.name}</Link></th>{cells}{d.mode === 'thang' ? <td className="border border-slate-100 px-2 text-xs"><strong>{num(total / 60)}</strong></td> : null}</tr>;
                })}
              </tbody></table></div>
          </>
        )}
      </Card>

      {d.gv && d.week ? (() => {
        const w = d.week, gname = d.teachers.find((t) => t.id === d.gv)?.name ?? '';
        return (
          <Card>
            <h2 id="luoi-tuan" className="mb-3 mt-0 text-[17px] font-bold text-slate-800">Lịch tuần của giáo viên</h2>
            <form method="get" className="mb-3 flex flex-wrap items-end gap-3"><input type="hidden" name="che_do" value={d.mode} /><input type="hidden" name="ngay" value={d.date} />
              {d.admin ? <label className="grid gap-1 text-[13px] font-bold text-slate-700">Giáo viên<select name="gv" defaultValue={d.gv} className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-2 text-sm font-normal">{d.teachers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label> : <input type="hidden" name="gv" value={d.gv} />}
              <label className="grid gap-1 text-[13px] font-bold text-slate-700">Chọn ngày trong tuần<input type="date" name="tuan" defaultValue={d.monday} className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-2 text-sm font-normal" /></label><button type="submit" className={pill}>Xem</button></form>
            <p className="my-2 flex flex-wrap items-center gap-3 text-sm"><Link className={pill} href={`${link({ tuan: addDay(d.monday, -7) })}#luoi-tuan`}>← Tuần trước</Link><strong>{gname} · {dm(d.monday)} – {dmy(w.days[6])}</strong><Link className={pill} href={`${link({ tuan: addDay(d.monday, 7) })}#luoi-tuan`}>Tuần sau →</Link><Link className={pill} href={`${link({ tuan: addDay(d.today, -dowOf(d.today)) })}#luoi-tuan`}>Tuần này</Link></p>
            <Legend />
            <Agenda d={{ ...d, range: { [d.gv]: w.range }, off: { [d.gv]: w.off } }} ids={[d.gv]} from={w.days[0]} to={w.days[6]} all />
            <div className="hidden overflow-x-auto rounded-xl border border-slate-200 md:block"><table className="w-full border-collapse"><thead><tr><Th>Giờ</Th>{w.days.map((x, i) => <Th key={x}>{DOW[i]} {dm(x)}</Th>)}</tr></thead>
              <tbody>
                {Array.from({ length: d.hourEnd - d.hourStart }, (_, i) => d.hourStart + i).map((hr) => (
                  <tr key={hr}><th scope="row" className="w-16 border border-slate-100 bg-slate-50 px-2 text-right text-xs font-semibold text-slate-500">{hh(hr)}</th>
                    {w.days.map((x) => { const e = w.cols[x]?.find((y) => y.h === hr); return e ? <CellTd key={x} c={e.cell} day={x} span={e.span} /> : null; })}</tr>
                ))}
                <tr><th scope="row" className="border border-slate-100 bg-slate-50 px-2 text-right text-xs font-semibold text-slate-500">{hh(d.hourEnd)}</th><td colSpan={7} aria-hidden="true" /></tr>
              </tbody></table></div>
          </Card>
        );
      })() : null}
    </>
  );
}
