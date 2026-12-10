'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '@/components/ui/cn';
import { addDays, addMonths, KIND_LIST, kindOf, monthRange, parseDate, weekStart } from '@/lib/calendar';
import { dmy, weekdayOf } from '@/lib/format';

type View = 'month' | 'week' | 'day';
interface Ev { id: number; date: string; start: string; end: string; type: string; category: string; theory: boolean; content: string; teacher_name: string; vehicle_name: string; class_name: string; location: string; pending: boolean }
interface Opt { slot: string; teacher: string; group: boolean }
interface Slot { start: string; end: string; night: boolean; options: Opt[] }
export interface PublicInfo { name: string; note: string; today: string; until: string; duration: number }

const PARTS = [
  { key: 'sang', label: 'Buổi sáng', test: (t: string) => t < '12:00' },
  { key: 'chieu', label: 'Buổi chiều', test: (t: string) => t >= '12:00' && t < '17:00' },
  { key: 'toi', label: 'Buổi tối', test: (t: string) => t >= '17:00' },
];
const NAMES = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const btn = 'rounded-lg border px-3 py-1.5 text-sm';
const on = 'border-brand bg-brand text-white', off = 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50';

/** Lịch (tháng / tuần / ngày) của học viên trên trang công khai: xem buổi đã xếp và chỉ đăng ký thêm SÂN THÔ. Giờ và giáo viên do hệ thống chọn. */
export function PublicCalendar({ token, info, initialDate }: { token: string; info: PublicInfo; initialDate?: string }) {
  const start = /^\d{4}-\d{2}-\d{2}$/.test(initialDate ?? '') ? initialDate! : info.today;
  const [view, setView] = useState<View>('month'), [anchor, setAnchor] = useState(start), [sel, setSel] = useState(start);
  const [events, setEvents] = useState<Ev[]>([]), [loading, setLoading] = useState(false), [msg, setMsg] = useState<{ t: string; bad?: boolean } | null>(null);
  const [book, setBook] = useState(false), [slots, setSlots] = useState<Slot[] | null>(null), [slotMsg, setSlotMsg] = useState(''), [ask, setAsk] = useState(''), [teacher, setTeacher] = useState(''), [busy, setBusy] = useState(false);
  const api = `/api/san-tho-public/${encodeURIComponent(token)}`;

  const range = useMemo((): [string, string] => {
    if (view === 'day') return [anchor, anchor];
    if (view === 'week') { const s = weekStart(anchor); return [s, addDays(s, 6)]; }
    const [a, b] = monthRange(anchor); return [weekStart(a), addDays(weekStart(b), 6)];
  }, [view, anchor]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fetch(`${api}/calendar?from=${range[0]}&to=${range[1]}`, { cache: 'no-store' }), j = await r.json().catch(() => ({}));
      if (r.ok) setEvents(j.events ?? []); else setMsg({ t: j.message || 'Không tải được lịch.', bad: true });
    } catch { setMsg({ t: 'Không kết nối được. Vui lòng thử lại.', bad: true }); }
    setLoading(false);
  }, [api, range]);
  useEffect(() => { void load(); }, [load]);

  const inWindow = (d: string) => d >= info.today && d <= info.until;
  const list = (d: string) => events.filter((e) => e.date === d).sort((a, b) => a.start.localeCompare(b.start));
  const pick = (d: string) => { setSel(d); setBook(false); setSlots(null); setAsk(''); if (view === 'day') setAnchor(d); };
  const go = (n: number) => { const a = view === 'month' ? addMonths(anchor, n) : addDays(anchor, view === 'week' ? 7 * n : n); setAnchor(a); setSel(a); setBook(false); setSlots(null); };
  const [pickOpen, setPickOpen] = useState(false), [pickYear, setPickYear] = useState(+start.slice(0, 4)), pickRef = useRef<HTMLDivElement>(null);
  const thisYear = +info.today.slice(0, 4);
  const goMonth = (y: number, m: number) => { const day = Math.min(+anchor.slice(8, 10), new Date(y, m, 0).getDate()), a = `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`; setAnchor(a); setSel(a); setBook(false); setSlots(null); setAsk(''); setPickOpen(false); };
  useEffect(() => {
    if (!pickOpen) return;
    const h = (e: MouseEvent) => { if (pickRef.current && !pickRef.current.contains(e.target as Node)) setPickOpen(false); };
    document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h);
  }, [pickOpen]);

  async function openBook() {
    setBook(true); setSlots(null); setSlotMsg(''); setAsk(''); setMsg(null);
    if (!inWindow(sel)) { setSlots([]); setSlotMsg(`Chỉ đăng ký được từ ${dmy(info.today)} đến ${dmy(info.until)}.`); return; }
    const r = await fetch(`${api}/slots?date=${sel}`, { cache: 'no-store' }), j = await r.json().catch(() => ({}));
    if (r.ok) { setSlots(j.items ?? []); setSlotMsg(j.message || ''); } else { setSlots([]); setSlotMsg(j.message || 'Không tải được giờ trống.'); }
  }
  async function send(slot: string) {
    setBusy(true); setMsg(null);
    const r = await fetch(`${api}/book`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ cat: 'san_tho', slot }) }), j = await r.json().catch(() => ({}));
    setBusy(false); setAsk('');
    setMsg({ t: j.message || (r.ok ? 'Đã gửi đề nghị.' : 'Chưa gửi được đề nghị.'), bad: !r.ok });
    await load(); if (r.ok) setBook(false); else await openBook();
  }

  const teachers = useMemo(() => {
    const m = new Map<string, { id: string; name: string; n: number }>();
    for (const w of slots ?? []) for (const o of w.options) { const id = o.slot.split('|')[0], cur = m.get(id); if (cur) cur.n += 1; else m.set(id, { id, name: o.teacher, n: 1 }); }
    return [...m.values()];
  }, [slots]);
  const teacherId = teachers.some((t) => t.id === teacher) ? teacher : (teachers[0]?.id ?? '');
  const mine = useMemo(() => (slots ?? []).map((w) => ({ w, o: w.options.find((x) => x.slot.split('|')[0] === teacherId) })).filter((x): x is { w: Slot; o: Opt } => !!x.o), [slots, teacherId]);

  const days = useMemo(() => { const out: string[] = []; for (let d = range[0]; d <= range[1]; d = addDays(d, 1)) out.push(d); return out; }, [range]);
  const month = anchor.slice(0, 7), today = info.today;
  const chip = (e: Ev) => <div key={e.id} className={cn('truncate rounded border px-1 text-[11px] leading-5', kindOf(e).cls, e.pending && 'border-dashed')}>{e.start} {e.pending ? 'Chờ duyệt' : kindOf(e).label}</div>;
  const row = (e: Ev) => (
    <li key={e.id} className={cn('rounded-lg border p-2 text-sm', kindOf(e).cls, e.pending && 'border-dashed')}>
      <strong>{e.start}–{e.end}</strong> · {e.pending ? 'Đề nghị sân thô đang chờ duyệt' : kindOf(e).label}
      {!e.pending && (e.teacher_name || e.vehicle_name) ? <div className="text-xs opacity-80">{[e.teacher_name && `GV ${e.teacher_name}`, e.vehicle_name && `Xe ${e.vehicle_name}`].filter(Boolean).join(' · ')}</div> : null}
      {!e.pending && e.location ? <div className="text-xs opacity-80">{e.location}</div> : null}
    </li>
  );

  return (
    <div className="text-sm">
      <p className="mt-0">Xin chào <strong>{info.name}</strong>. Bạn chỉ đăng ký được <strong>sân thô</strong> ở trang này.</p>
      {info.note ? <p className="text-[13px] text-slate-600">{info.note}</p> : null}
      {msg ? <div className={cn('mb-3 rounded-lg border p-2.5', msg.bad ? 'border-red-200 bg-red-50 text-red-800' : 'border-emerald-200 bg-emerald-50 text-emerald-900')}>{msg.t}</div> : null}

      <div className="mb-3 flex flex-wrap items-center gap-2">
        {(['month', 'week', 'day'] as View[]).map((v) => <button key={v} type="button" className={cn(btn, view === v ? on : off)} onClick={() => { setView(v); setBook(false); setSlots(null); }}>{v === 'month' ? 'Tháng' : v === 'week' ? 'Tuần' : 'Ngày'}</button>)}
      </div>
      <ul className="mb-3 flex list-none flex-wrap gap-x-3 gap-y-1 p-0 text-xs">{KIND_LIST.filter((k) => k.key !== 'khac').map((k) => <li key={k.key} className="flex items-center gap-1"><span className={cn('inline-block size-2.5 rounded-sm', k.dot)} />{k.label}</li>)}</ul>

      <div className="relative mb-2 flex items-center justify-between gap-2" ref={pickRef}>
        <button type="button" aria-expanded={pickOpen} onClick={() => { setPickYear(+anchor.slice(0, 4)); setPickOpen((o) => !o); }} className="flex items-center gap-1 rounded-lg px-1 py-1 text-left font-semibold hover:bg-slate-100">
          {view === 'month' ? `Tháng ${month.slice(5)}/${month.slice(0, 4)}` : view === 'week' ? `Tuần ${dmy(range[0]).slice(0, 5)} – ${dmy(range[1]).slice(0, 5)}` : `${weekdayOf(anchor)} ${dmy(anchor)}`} <span className="text-xs text-slate-500">▾</span>{loading ? <span className="ml-1 text-xs font-normal text-slate-500">đang tải…</span> : null}
        </button>
        <span className="flex items-center gap-1"><button type="button" aria-label="Trước" className={cn(btn, off)} onClick={() => go(-1)}>‹</button><button type="button" aria-label="Sau" className={cn(btn, off)} onClick={() => go(1)}>›</button></span>
        {pickOpen ? (
          <div className="absolute left-0 top-full z-20 mt-1 w-[272px] max-w-full rounded-xl border border-slate-200 bg-white p-3 shadow-lg">
            <div className="mb-2 flex items-center justify-between">
              <button type="button" aria-label="Năm trước" className={cn(btn, off, 'py-1')} onClick={() => setPickYear((y) => Math.max(thisYear - 3, y - 1))}>‹</button>
              <strong>Năm {pickYear}</strong>
              <button type="button" aria-label="Năm sau" className={cn(btn, off, 'py-1')} onClick={() => setPickYear((y) => Math.min(thisYear + 3, y + 1))}>›</button>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => <button key={m} type="button" onClick={() => goMonth(pickYear, m)} className={cn('rounded-lg border px-1 py-2 text-[13px]', pickYear === +anchor.slice(0, 4) && m === +anchor.slice(5, 7) ? 'border-brand bg-brand text-white' : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50')}>Th {m}</button>)}
            </div>
          </div>
        ) : null}
      </div>

      {view === 'month' ? (
        <div className="mb-4 grid grid-cols-7 gap-1">
          {NAMES.map((n) => <div key={n} className="py-1 text-center text-xs font-semibold text-slate-500">{n}</div>)}
          {days.map((d) => { const evs = list(d), out = d.slice(0, 7) !== month; return (
            <button key={d} type="button" onClick={() => pick(d)} className={cn('min-h-[64px] rounded-lg border p-1 text-left align-top', d === sel ? 'border-brand bg-blue-50' : 'border-slate-200 bg-white', out && 'opacity-45')}>
              <span className={cn('block text-center text-[13px]', d === today && 'font-bold text-brand')}>{parseDate(d).getDate()}</span>
              <span className="mt-0.5 block space-y-0.5">{evs.slice(0, 2).map(chip)}{evs.length > 2 ? <span className="block text-[10px] text-slate-500">+{evs.length - 2}</span> : null}</span>
            </button>
          ); })}
        </div>
      ) : view === 'week' ? (
        <div className="mb-4 space-y-1.5">
          {days.map((d) => { const evs = list(d); return (
            <button key={d} type="button" onClick={() => pick(d)} className={cn('block w-full rounded-lg border p-2 text-left', d === sel ? 'border-brand bg-blue-50' : 'border-slate-200 bg-white')}>
              <strong className={d === today ? 'text-brand' : ''}>{weekdayOf(d)} {dmy(d).slice(0, 5)}</strong>
              {evs.length ? <span className="mt-1 block space-y-0.5">{evs.map(chip)}</span> : <span className="ml-2 text-xs text-slate-400">Không có lịch</span>}
            </button>
          ); })}
        </div>
      ) : null}

      <div className="rounded-xl border border-slate-200 p-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <strong>{weekdayOf(sel)}, {dmy(sel).slice(0, 5)}</strong>
          <button type="button" className={cn(btn, off)} onClick={() => (book ? setBook(false) : void openBook())}>{book ? 'Đóng' : '+ Đăng ký giờ'}</button>
        </div>
        {list(sel).length ? <ul className="m-0 list-none space-y-1.5 p-0">{list(sel).map(row)}</ul> : <p className="m-0 text-slate-400">Không có lịch</p>}
        {book ? (
          <div className="mt-3 border-t border-slate-200 pt-3">
            <p className="mb-2 mt-0 font-semibold">Giờ sân thô còn trống ngày {dmy(sel)} <span className="font-normal text-slate-500">(khoảng {info.duration} phút/buổi)</span></p>
            {slots === null ? <p className="m-0 text-slate-500">Đang tải…</p> : slots.length ? (
              <>
                <label className="mb-2 flex flex-wrap items-center gap-2">Giáo viên
                  <select value={teacherId} onChange={(e) => { setTeacher(e.target.value); setAsk(''); }} className="min-h-[38px] min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2">
                    {teachers.map((t, i) => <option key={t.id} value={t.id}>{t.name} ({t.n} khung giờ){i === 0 ? ' · gợi ý' : ''}</option>)}
                  </select>
                </label>
                {(() => {
                  const chosen = mine.find((x) => x.o.slot === ask);
                  return chosen ? (
                    <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-brand bg-blue-50 p-2.5">
                      <span className="min-w-0 flex-1">Đăng ký <strong>{chosen.w.start}–{chosen.w.end}</strong> ngày {dmy(sel)} với <strong>{teachers.find((t) => t.id === teacherId)?.name}</strong>?</span>
                      <button type="button" disabled={busy} className={cn(btn, on)} onClick={() => void send(chosen.o.slot)}>{busy ? 'Đang gửi…' : 'Xác nhận'}</button>
                      <button type="button" className={cn(btn, off)} onClick={() => setAsk('')}>Hủy</button>
                    </div>
                  ) : null;
                })()}
                {PARTS.map((part) => {
                  const items = mine.filter((x) => part.test(x.w.start));
                  return items.length ? (
                    <div key={part.key} className="mb-3">
                      <p className="mb-1.5 mt-0 text-[13px] font-semibold text-slate-700">{part.label} <span className="font-normal text-slate-500">({items.length} khung)</span></p>
                      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                        {items.map(({ w, o }) => (
                          <button key={`${w.start}-${w.end}`} type="button" onClick={() => setAsk(o.slot)} className={cn('rounded-lg border px-2 py-2 text-center text-[13px] leading-tight', ask === o.slot ? 'border-brand bg-brand text-white' : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50')}>
                            {w.start}–{w.end}{o.group ? <span className="block text-[10px] opacity-80">ghép nhóm</span> : null}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : null;
                })}
              </>
            ) : <p className="m-0 text-slate-600">{slotMsg || 'Ngày này không còn giờ trống, bạn chọn ngày khác nhé.'}</p>}
            <p className="mb-0 mt-3 text-xs text-slate-500">Chọn giáo viên rồi chọn khung giờ phù hợp (hệ thống tự chọn xe). Đăng ký xong, trung tâm sẽ duyệt và báo kết quả cho bạn.</p>
          </div>
        ) : null}
      </div>
    </div>
  );
}
