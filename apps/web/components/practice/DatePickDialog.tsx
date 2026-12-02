'use client';

import { useEffect, useMemo, useState, useTransition } from 'react';
import { teacherBusyAction, type BusyData } from '@/app/admin/(shell)/xep-thuc-hanh/picker-actions';
import { Button } from '@/components/ui/Button';
import { cn } from '@/components/ui/cn';

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const parse = (s: string) => new Date(`${s}T00:00:00Z`);
const addDays = (s: string, n: number) => { const d = parse(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const dmy = (s: string) => s.split('-').reverse().join('/');
const WD = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
/** 1 = T2 … 7 = CN, cùng quy ước với lịch rảnh/nghỉ của giáo viên. */
const weekday = (s: string) => ((parse(s).getUTCDay() + 6) % 7) + 1;

interface Props {
  teacherId: number; teacherName: string; current: string; today: string; title: string;
  /** Kiểm tra ngày mới; trả danh sách lý do không được (rỗng = được). */
  validate: (date: string) => Promise<string[]>;
  onPick: (date: string) => void; onClose: () => void;
}

/** Cửa sổ lịch chọn ngày khác cho một buổi: hiện thầy, các ngày thầy đang bận/nghỉ, kiểm tra trùng trước khi đổi. */
export function DatePickDialog({ teacherId, teacherName, current, today, title, validate, onPick, onClose }: Props) {
  const [month, setMonth] = useState(current.slice(0, 7)), [sel, setSel] = useState(current), [busy, setBusy] = useState<BusyData | null>(null), [err, setErr] = useState('');
  const [problems, setProblems] = useState<string[] | null>(null), [checking, startCheck] = useTransition(), [loading, startLoad] = useTransition();

  const days = useMemo(() => {
    const first = `${month}-01`, lead = weekday(first) - 1, cells: string[] = [];
    for (let i = -lead; i < 42 - lead; i++) cells.push(addDays(first, i));
    return cells;
  }, [month]);

  useEffect(() => {
    setErr('');
    startLoad(async () => { const r = await teacherBusyAction(teacherId, days[0], days[days.length - 1]); if (r.ok) setBusy(r.data); else setErr(r.message); });
  }, [teacherId, days]);

  const sessionsOf = (d: string) => (busy?.sessions ?? []).filter((s) => s.date === d && s.date !== '');
  const offOf = (d: string) => (busy?.off ?? []).filter((o) => o.dateFrom <= d && o.dateTo >= d && (!o.weekdays || o.weekdays.split(',').map(Number).includes(weekday(d))));

  const choose = (d: string) => {
    setSel(d); setProblems(null);
    if (d === current) return;
    startCheck(async () => setProblems(await validate(d)));
  };
  const shiftMonth = (n: number) => { const d = parse(`${month}-01`); d.setUTCMonth(d.getUTCMonth() + n); setMonth(iso(d).slice(0, 7)); };
  const selSessions = sessionsOf(sel), selOff = offOf(sel);

  return (
    <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="max-h-[92vh] w-full max-w-[560px] overflow-y-auto rounded-2xl bg-white p-5 shadow-xl">
        <div className="mb-1 flex items-start justify-between gap-3">
          <div><h2 className="m-0 text-[17px] font-bold text-slate-800">{title}</h2><p className="m-0 mt-0.5 text-sm text-slate-600">Thầy dạy: <strong>{teacherName}</strong> · đang chọn {dmy(current)}</p></div>
          <button type="button" onClick={onClose} aria-label="Đóng" className="rounded-lg px-2 py-1 text-lg leading-none text-slate-500 hover:bg-slate-100">×</button>
        </div>
        <div className="mb-2 mt-3 flex items-center justify-between">
          <button type="button" onClick={() => shiftMonth(-1)} aria-label="Tháng trước" className="min-h-[36px] rounded-lg border border-slate-300 px-3">‹</button>
          <strong className="text-sm">Tháng {month.slice(5)}/{month.slice(0, 4)} {loading ? <span className="font-normal text-slate-500">· đang tải lịch thầy…</span> : null}</strong>
          <button type="button" onClick={() => shiftMonth(1)} aria-label="Tháng sau" className="min-h-[36px] rounded-lg border border-slate-300 px-3">›</button>
        </div>
        {err ? <p className="my-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p> : null}
        <div className="grid grid-cols-7 gap-1 text-center text-xs">
          {WD.map((w) => <div key={w} className="py-1 font-bold text-slate-500">{w}</div>)}
          {days.map((d) => {
            const inMonth = d.slice(0, 7) === month, past = d < today, ss = sessionsOf(d), off = offOf(d).length > 0;
            return (
              <button key={d} type="button" disabled={past} onClick={() => choose(d)} aria-label={`${dmy(d)}${ss.length ? `, thầy có ${ss.length} buổi` : ''}${off ? ', thầy nghỉ' : ''}`} title={ss.map((s) => `${s.start}–${s.end} ${s.label}`).join('\n')}
                className={cn('relative min-h-[42px] rounded-lg border text-sm', inMonth ? 'bg-white' : 'bg-slate-50 text-slate-400', past && 'cursor-not-allowed opacity-40',
                  off ? 'border-red-300 bg-red-50 text-red-800' : ss.length ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-slate-200', d === current && 'ring-2 ring-slate-400', d === sel && '!border-brand !bg-brand !text-white')}>
                {Number(d.slice(8))}{ss.length ? <span className="absolute right-1 top-0.5 text-[10px] font-bold">{ss.length}</span> : null}
              </button>
            );
          })}
        </div>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
          <span><i className="mr-1 inline-block size-2.5 rounded-sm border border-amber-300 bg-amber-100" />thầy có buổi (số buổi)</span>
          <span><i className="mr-1 inline-block size-2.5 rounded-sm border border-red-300 bg-red-100" />thầy nghỉ</span>
          <span><i className="mr-1 inline-block size-2.5 rounded-sm bg-brand" />ngày đang chọn</span>
        </div>
        <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm">
          <strong>{dmy(sel)}</strong>{sel === current ? ' (ngày hiện tại)' : ''}
          {selOff.length ? <p className="m-0 mt-1 text-red-700">Thầy nghỉ: {selOff.map((o) => `${o.timeFrom}–${o.timeTo}${o.reason ? ' (' + o.reason + ')' : ''}`).join('; ')}</p> : null}
          {selSessions.length ? <ul className="m-0 mt-1 list-disc pl-5 text-slate-700">{selSessions.map((s) => <li key={s.id}>{s.start}–{s.end} {s.label}</li>)}</ul> : <p className="m-0 mt-1 text-slate-600">Thầy chưa có buổi nào ngày này.</p>}
          {sel !== current ? (checking || problems === null ? <p className="m-0 mt-2 text-slate-500">Đang kiểm tra trùng lịch…</p>
            : problems.length ? <ul className="m-0 mt-2 list-disc pl-5 text-red-700">{problems.map((p, i) => <li key={i}>{p}</li>)}</ul> : <p className="m-0 mt-2 font-semibold text-emerald-700">✓ Đổi được: không trùng thầy, xe, học viên.</p>) : null}
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Đóng</Button>
          <Button disabled={sel === current || checking || problems === null || problems.length > 0} onClick={() => onPick(sel)}>Dùng ngày này</Button>
        </div>
      </div>
    </div>
  );
}
