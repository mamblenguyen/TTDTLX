'use client';

import { useEffect, useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { replanProposalAction, teacherBusyAction, type BusyData, type ReplanItem } from '@/app/admin/(shell)/xep-thuc-hanh/picker-actions';
import { Button } from '@/components/ui/Button';
import { cn } from '@/components/ui/cn';
import { todayVN } from '@/lib/format';

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const parse = (s: string) => new Date(`${s}T00:00:00Z`);
const addDays = (s: string, n: number) => { const d = parse(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const dmy = (s: string) => s.split('-').reverse().join('/');
const WD = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const weekday = (s: string) => ((parse(s).getUTCDay() + 6) % 7) + 1;
const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const hhmm = (m: number) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;

/** Giờ trống trong ngày (07:00–17:00) của thầy sau khi trừ buổi đã xếp và lịch nghỉ. */
function freeWindows(busy: BusyData, d: string): string[] {
  const blocks = [
    ...busy.sessions.filter((s) => s.date === d).map((s) => [mins(s.start), mins(s.end)]),
    ...busy.off.filter((o) => o.dateFrom <= d && o.dateTo >= d && (!o.weekdays || o.weekdays.split(',').map(Number).includes(weekday(d)))).map((o) => [mins(o.timeFrom), mins(o.timeTo)]),
  ].sort((a, b) => a[0] - b[0]);
  const out: string[] = []; let cur = 7 * 60;
  for (const [a, b] of blocks) { if (a > cur) out.push(`${hhmm(cur)}–${hhmm(Math.min(a, 17 * 60))}`); cur = Math.max(cur, b); }
  if (cur < 17 * 60) out.push(`${hhmm(cur)}–17:00`);
  return out.filter((w) => mins(w.slice(6)) - mins(w.slice(0, 5)) >= 60);
}

interface Props { studentId: number; category: string; label: string; name: string; fromDate: string; count: number; countMax: number; teachers: { id: number; name: string }[] }

/** Nút "Chỉnh đề xuất" + cửa sổ: chọn thầy, ngày bắt đầu (xem lịch trống của thầy), số buổi; xem thử rồi lưu. Mặc định vẫn là hệ thống tự chọn. */
export function ProposalEditor({ studentId, category, label, name, fromDate, count, countMax, teachers }: Props) {
  const router = useRouter(), today = todayVN();
  const [open, setOpen] = useState(false), [teacherId, setTeacherId] = useState(0), [date, setDate] = useState(fromDate), [n, setN] = useState(count);
  const [month, setMonth] = useState(fromDate.slice(0, 7)), [busy, setBusy] = useState<BusyData | null>(null), [busyErr, setBusyErr] = useState('');
  const [preview, setPreview] = useState<{ items: ReplanItem[]; message: string } | null>(null), [err, setErr] = useState('');
  const [pending, start] = useTransition(), [loading, startLoad] = useTransition();

  const cells = useMemo(() => {
    const first = `${month}-01`, lead = weekday(first) - 1, out: string[] = [];
    for (let i = -lead; i < 42 - lead; i++) out.push(addDays(first, i));
    return out;
  }, [month]);
  useEffect(() => {
    if (!open || !teacherId) { setBusy(null); setBusyErr(''); return; }
    setBusyErr('');
    startLoad(async () => { const r = await teacherBusyAction(teacherId, cells[0], cells[cells.length - 1]); if (r.ok) setBusy(r.data); else setBusyErr(r.message); });
  }, [open, teacherId, cells]);

  const sessionsOf = (d: string) => (busy?.sessions ?? []).filter((s) => s.date === d);
  const offOf = (d: string) => (busy?.off ?? []).filter((o) => o.dateFrom <= d && o.dateTo >= d && (!o.weekdays || o.weekdays.split(',').map(Number).includes(weekday(d))));
  const shift = (k: number) => { const d = parse(`${month}-01`); d.setUTCMonth(d.getUTCMonth() + k); setMonth(iso(d).slice(0, 7)); };
  const invalidate = () => { setPreview(null); setErr(''); };
  const run = (save: boolean) => start(async () => {
    setErr('');
    const r = await replanProposalAction(studentId, { category, teacherId, fromDate: date, count: n, save });
    if (!r.ok) { setErr(r.message); if (!save) setPreview(null); return; }
    if (save && r.saved) { setOpen(false); router.refresh(); return; }
    setPreview({ items: r.items, message: r.message });
  });
  const teacherName = teachers.find((t) => t.id === teacherId)?.name;
  const free = busy && teacherId ? freeWindows(busy, date) : null, selSessions = sessionsOf(date), selOff = offOf(date);

  return (
    <>
      <Button type="button" variant="secondary" onClick={() => { setDate(fromDate); setN(count); setTeacherId(0); setMonth(fromDate.slice(0, 7)); setPreview(null); setErr(''); setOpen(true); }} data-edit-proposal={studentId} data-cat={category}>Chỉnh thầy / ngày / số buổi</Button>
      {open ? (
        <div role="dialog" aria-modal="true" aria-label={`Chỉnh đề xuất ${label} của ${name}`} className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-3" onClick={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
          <div className="max-h-[94vh] w-full max-w-[560px] overflow-y-auto rounded-2xl bg-white p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div><h2 className="m-0 text-[17px] font-bold text-slate-800">Chỉnh đề xuất {label}</h2><p className="m-0 mt-0.5 text-sm text-slate-600">{name} · để mặc định thì hệ thống tự chọn thầy, ngày, giờ.</p></div>
              <button type="button" onClick={() => setOpen(false)} aria-label="Đóng" className="rounded-lg px-2 py-1 text-lg leading-none text-slate-500 hover:bg-slate-100">×</button>
            </div>

            <label className="mt-3 block text-sm font-semibold text-slate-700">Giáo viên
              <select value={teacherId} onChange={(e) => { setTeacherId(Number(e.target.value)); invalidate(); }} className="mt-1 block min-h-[42px] w-full rounded-lg border border-slate-300 px-3 text-sm font-normal">
                <option value={0}>Hệ thống tự chọn (mặc định)</option>
                {teachers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </label>
            <label className="mt-3 block text-sm font-semibold text-slate-700">Số buổi {label} (tối đa {countMax})
              <select value={n} onChange={(e) => { setN(Number(e.target.value)); invalidate(); }} className="mt-1 block min-h-[42px] w-full rounded-lg border border-slate-300 px-3 text-sm font-normal">
                {Array.from({ length: countMax }, (_, i) => i + 1).map((k) => <option key={k} value={k}>{k} buổi{k === count ? ' (đề xuất hiện tại)' : ''}</option>)}
              </select>
            </label>

            <div className="mb-1 mt-3 text-sm font-semibold text-slate-700">Ngày bắt đầu: {dmy(date)}</div>
            <div className="mb-2 flex items-center justify-between">
              <button type="button" onClick={() => shift(-1)} aria-label="Tháng trước" className="min-h-[36px] rounded-lg border border-slate-300 px-3">‹</button>
              <strong className="text-sm">Tháng {month.slice(5)}/{month.slice(0, 4)} {loading ? <span className="font-normal text-slate-500">· đang tải lịch thầy…</span> : null}</strong>
              <button type="button" onClick={() => shift(1)} aria-label="Tháng sau" className="min-h-[36px] rounded-lg border border-slate-300 px-3">›</button>
            </div>
            {busyErr ? <p className="my-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{busyErr}</p> : null}
            <div className="grid grid-cols-7 gap-1 text-center text-xs">
              {WD.map((w) => <div key={w} className="py-1 font-bold text-slate-500">{w}</div>)}
              {cells.map((d) => {
                const inMonth = d.slice(0, 7) === month, past = d <= today, ss = sessionsOf(d), off = offOf(d).length > 0;
                return (
                  <button key={d} type="button" disabled={past} onClick={() => { setDate(d); invalidate(); }} aria-label={dmy(d)}
                    className={cn('relative min-h-[40px] rounded-lg border text-sm', inMonth ? 'bg-white' : 'bg-slate-50 text-slate-400', past && 'cursor-not-allowed opacity-40',
                      off ? 'border-red-300 bg-red-50 text-red-800' : ss.length ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-slate-200', d === fromDate && 'ring-2 ring-slate-400', d === date && '!border-brand !bg-brand !text-white')}>
                    {Number(d.slice(8))}{ss.length ? <span className="absolute right-1 top-0.5 text-[10px] font-bold">{ss.length}</span> : null}
                  </button>
                );
              })}
            </div>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
              <span><i className="mr-1 inline-block size-2.5 rounded-sm border border-amber-300 bg-amber-100" />thầy có buổi (số buổi)</span>
              <span><i className="mr-1 inline-block size-2.5 rounded-sm border border-red-300 bg-red-100" />thầy nghỉ</span>
              <span><i className="mr-1 inline-block size-2.5 rounded-sm bg-brand" />ngày chọn</span>
            </div>
            <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm" data-day-panel>
              <strong>{dmy(date)}</strong>
              {!teacherId ? <p className="m-0 mt-1 text-slate-600">Chọn một giáo viên ở trên để xem lịch trống của thầy ngày này.</p> : <>
                {selOff.length ? <p className="m-0 mt-1 text-red-700">{teacherName} nghỉ: {selOff.map((o) => `${o.timeFrom}–${o.timeTo}${o.reason ? ' (' + o.reason + ')' : ''}`).join('; ')}</p> : null}
                {selSessions.length ? <ul className="m-0 mt-1 list-disc pl-5 text-slate-700">{selSessions.map((s) => <li key={s.id}>{s.start}–{s.end} {s.label}</li>)}</ul> : null}
                {free ? (free.length ? <p className="m-0 mt-1 font-semibold text-emerald-700">✓ {teacherName} còn trống: {free.join(', ')}</p> : <p className="m-0 mt-1 font-semibold text-red-700">✗ {teacherName} không còn giờ trống ngày này, hệ thống sẽ lấy ngày gần nhất có giờ trống.</p>) : <p className="m-0 mt-1 text-slate-500">Đang tải…</p>}
              </>}
            </div>

            {err ? <p role="alert" className="mb-0 mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p> : null}
            {preview ? (
              <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm" data-preview>
                <p className="m-0 font-semibold text-emerald-800">{preview.message}</p>
                <ul className="m-0 mt-1 list-none p-0 text-slate-800">{preview.items.map((it, i) => <li key={i} className="py-0.5">{dmy(it.date)} · {it.start}–{it.end} · {it.teacherName} · Xe {it.plate}{it.seats && it.seats > 1 ? ` · ghép nhóm ${it.seats} học viên` : ''}</li>)}</ul>
              </div>
            ) : null}
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Đóng</Button>
              <Button type="button" variant="secondary" disabled={pending} onClick={() => run(false)}>{pending && !preview ? 'Đang tìm…' : 'Xem thử'}</Button>
              <Button type="button" disabled={pending || !preview || !preview.items.length} onClick={() => run(true)}>Lưu đề xuất này</Button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
