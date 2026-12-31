'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '@/components/ui/cn';
import { addDays, addMonths, kindOf, monthRange, parseDate, weekStart } from '@/lib/calendar';
import { dmy, weekdayOf } from '@/lib/format';
import { dangKyXongHet } from '@/lib/zalo-oa';
import { VeZaloOa } from '@/components/ui/VeZaloOa';

interface Ev { id: number; date: string; start: string; end: string; type: string; category: string; theory: boolean; content: string; teacher_name: string; vehicle_name: string; class_name: string; location: string; pending: boolean }
interface Opt { slot: string; teacher: string; group: boolean; /** buổi DAT: tỉnh xe chạy về */ diem_den?: string; lech_diem_den?: boolean }
interface Slot { start: string; end: string; night: boolean; options: Opt[]; /** học viên tỉnh: khung có xe đưa đón cả 2 chiều */ co_xe_dua_don?: boolean }
interface FreeDay { date: string; items: Slot[] }
interface Res { key: string; ok: boolean; message: string; members?: number; official?: boolean; start?: string; end?: string; teacher?: string; vehicle?: string }
export interface PublicInfo { /** Link Zalo OA để tự quay về sau khi đăng ký xong; null = không chuyển. */ zalo_oa_ve?: string | null; name: string; note: string; today: string; until: string; duration: number; maxPick?: number; maxReason?: string; auto?: boolean; /** Ngày đầu được chọn (chọn theo tuần: Thứ 2 tuần sau); không có = hôm nay. */ from?: string; /** Chọn theo tuần: mỗi tuần tối đa so_buoi buổi, trong khoảng tu → den. */ tuan?: { so_buoi: number; tu: string; den: string; mot_ngay?: boolean; ngay_moi?: string; /** Số buổi còn chọn được của từng tuần (khóa = Thứ 2). */ con?: Record<string, number> } | null }

const PARTS = [
  { key: 'sang', label: 'Buổi sáng', time: '7h30–11h', from: '07:30', to: '11:00', test: (t: string) => t < '12:00' },
  { key: 'chieu', label: 'Buổi chiều', time: '13h–17h', from: '13:00', to: '17:00', test: (t: string) => t >= '12:00' && t < '17:00' },
  { key: 'toi', label: 'Buổi tối', time: '17h30–20h30', from: '17:30', to: '20:30', test: (t: string) => t >= '17:00' },
];
const MAX_PICK = 10;
const NAMES = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const btn = 'rounded-lg border px-3 py-1.5 text-sm';
const on = 'border-brand bg-brand text-white', off = 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50';

/** Lịch (tháng / tuần / ngày) của học viên trên trang công khai: xem buổi đã xếp và chỉ đăng ký thêm SÂN THÔ. Giờ và giáo viên do hệ thống chọn. */
export type LinkCat = 'san_tho' | 'sa_hinh' | 'duong_truong';
const CAT_TEXT: Record<LinkCat, { name: string; Name: string }> = { san_tho: { name: 'sân thô', Name: 'Sân thô' }, sa_hinh: { name: 'sa hình (cảm ứng)', Name: 'Sa hình (cảm ứng)' }, duong_truong: { name: 'DAT', Name: 'DAT' } };

export function PublicCalendar({ token, info, initialDate, cat = 'san_tho' }: { token: string; info: PublicInfo; initialDate?: string; cat?: LinkCat }) {
  const T = CAT_TEXT[cat];
  const first = info.from && info.from > info.today ? info.from : info.today;   // ngày đầu được chọn
  const start = /^\d{4}-\d{2}-\d{2}$/.test(initialDate ?? '') && initialDate! >= first ? initialDate! : first;
  const [anchor, setAnchor] = useState(start), [sel, setSel] = useState(start);
  const [events, setEvents] = useState<Ev[]>([]), [loading, setLoading] = useState(false), [msg, setMsg] = useState<{ t: string; bad?: boolean } | null>(null);
  const [free, setFree] = useState<Record<string, Slot[]>>({}), [dayErr, setDayErr] = useState(''), [loadingFree, setLoadingFree] = useState(false);
  const [cap, setCap] = useState(Math.min(MAX_PICK, info.maxPick ?? MAX_PICK)), [capWhy, setCapWhy] = useState(info.maxReason ?? ''), [picked, setPicked] = useState<string[]>([]), [busy, setBusy] = useState(false), [results, setResults] = useState<Res[] | null>(null);
  const api = `/api/san-tho-public/${encodeURIComponent(token)}`, q = `cat=${cat}`;

  const range = useMemo((): [string, string] => {
    const [a, b] = monthRange(anchor); return [weekStart(a), addDays(weekStart(b), 6)];
  }, [anchor]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fetch(`${api}/calendar?from=${range[0]}&to=${range[1]}`, { cache: 'no-store' }), j = await r.json().catch(() => ({}));
      if (r.ok) setEvents(j.events ?? []); else setMsg({ t: j.message || 'Không tải được lịch.', bad: true });
    } catch { setMsg({ t: 'Không kết nối được. Vui lòng thử lại.', bad: true }); }
    setLoading(false);
  }, [api, range]);
  useEffect(() => { void load(); }, [load]);

  const inWindow = (d: string) => d >= first && d <= info.until;
  const list = (d: string) => events.filter((e) => e.date === d).sort((a, b) => a.start.localeCompare(b.start));
  const pick = (d: string) => setSel(d);
  const go = (n: number) => { const a = addMonths(anchor, n); setAnchor(a); setSel(a); };
  const [pickOpen, setPickOpen] = useState(false), [pickYear, setPickYear] = useState(+start.slice(0, 4)), pickRef = useRef<HTMLDivElement>(null);
  const thisYear = +info.today.slice(0, 4);
  const goMonth = (y: number, m: number) => { const day = Math.min(+anchor.slice(8, 10), new Date(y, m, 0).getDate()), a = `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`; setAnchor(a); setSel(a); setPickOpen(false); };
  useEffect(() => {
    if (!pickOpen) return;
    const h = (e: MouseEvent) => { if (pickRef.current && !pickRef.current.contains(e.target as Node)) setPickOpen(false); };
    document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h);
  }, [pickOpen]);

  /** Giờ trống của các ngày đang hiện trên lịch (trong hạn đăng ký): gọi một lần cho cả khoảng. */
  const loadFree = useCallback(async () => {
    const from = range[0] > first ? range[0] : first, to = range[1] < info.until ? range[1] : info.until;
    if (from > to) return;
    setLoadingFree(true); setDayErr('');
    try {
      const r = await fetch(`${api}/days?${q}&from=${from}&to=${to}`, { cache: 'no-store' }), j = await r.json().catch(() => ({}));
      if (r.ok) setFree((old) => { const m = { ...old }; for (let d = from; d <= to; d = addDays(d, 1)) m[d] = []; for (const x of j.days ?? []) m[x.date] = x.items; return m; });
      else setDayErr(j.message || 'Không tải được giờ trống.');
    } catch { setDayErr('Không kết nối được. Vui lòng thử lại.'); }
    setLoadingFree(false);
  }, [api, range, first, info.until]);
  useEffect(() => { void loadFree(); }, [loadFree]);

  /** Khung giờ còn trống của một ngày; giáo viên do hệ thống tự chọn (buổi ghép nhóm trước, rồi thầy ít buổi hơn). */
  /** Các buổi (sáng/chiều/tối) còn giờ trống của một ngày. */
  const partsOf = (d: string) => PARTS.filter((pt) => (free[d] ?? []).some((w) => pt.test(w.start)));
  /** Vì sao một buổi không chọn được: đã đăng ký (kể cả đang chờ duyệt) / đã có lịch khác chồng giờ / hết thầy hoặc xe. */
  const whyNo = (pt: { from: string; to: string }) => {
    const busy = list(sel).filter((e) => e.start < pt.to && pt.from < (e.end || pt.to));
    return busy.some((e) => e.pending || e.category === 'san_tho') ? 'đã đăng ký' : busy.length ? 'đã có lịch' : 'hết chỗ';
  };
  const label = (key: string) => { const [d, k] = key.split('|'); return `${weekdayOf(d)} ${dmy(d).slice(0, 5)} · ${PARTS.find((x) => x.key === k)?.label ?? ''}`; };
  const pickedSorted = useMemo(() => [...picked].sort((x, y) => x.localeCompare(y)), [picked]);
  const pickedOn = (d: string) => picked.filter((p) => p.split('|')[0] === d).length;
  // Mỗi ngày tối đa 1 buổi (chọn theo tuần): chọn buổi khác cùng ngày thì thay buổi đã chọn của ngày đó
  const toggle = (slot: string) => { setResults(null); setPicked((p) => { if (p.includes(slot)) return p.filter((x) => x !== slot); const day = slot.split('|')[0], rest = info.tuan?.mot_ngay ? p.filter((x) => x.split('|')[0] !== day) : p; return rest.length >= cap ? rest : [...rest, slot]; }); };

  async function save() {
    setBusy(true); setMsg(null);
    const r = await fetch(`${api}/book-parts`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ cat, parts: pickedSorted }) }), j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setMsg({ t: j.message || 'Chưa gửi được đề nghị.', bad: true }); return; }
    setResults(j.results ?? []); setPicked([]);
    await Promise.all([load(), loadFree(), fetch(`${api}?${q}`, { cache: 'no-store' }).then((x) => x.json()).then((x) => { setCap(x.state === 'closed' ? 0 : Math.min(MAX_PICK, x.maxPick ?? MAX_PICK)); setCapWhy(x.state === 'closed' ? 'full' : x.maxReason ?? ''); }).catch(() => undefined)]);
  }

  const days = useMemo(() => { const out: string[] = []; for (let d = range[0]; d <= range[1]; d = addDays(d, 1)) out.push(d); return out; }, [range]);
  const month = anchor.slice(0, 7), today = info.today;
  const chip = (e: Ev) => <div key={e.id} className={cn('truncate rounded border px-1 text-[11px] leading-5', kindOf(e).cls, e.pending && 'border-dashed')}>{e.start} {e.pending ? 'Chờ duyệt' : kindOf(e).label}</div>;
  const row = (e: Ev) => (
    <li key={e.id} className={cn('rounded-lg border p-2 text-sm', kindOf(e).cls, e.pending && 'border-dashed')}>
      <strong>{e.start}–{e.end}</strong> · {e.pending ? `Đề nghị ${T.name} đang chờ duyệt` : kindOf(e).label}
      {!e.pending && (e.teacher_name || e.vehicle_name) ? <div className="text-xs opacity-80">{[e.teacher_name && (/^(Thầy|Cô)\s/i.test(e.teacher_name) ? e.teacher_name : `Thầy ${e.teacher_name}`), e.vehicle_name && `Xe ${e.vehicle_name}`].filter(Boolean).join(' · ')}</div> : null}
      {!e.pending && e.location ? <div className="text-xs opacity-80">{e.location}</div> : null}
    </li>
  );

  return (
    <div className="text-sm">
      <p className="mt-0">Xin chào <strong>{info.name}</strong>. Bạn chỉ đăng ký được <strong>{T.name}</strong> ở trang này.</p>
      {info.note ? <p className="text-[13px] text-slate-600">{info.note}</p> : null}
      {msg ? <div className={cn('mb-3 rounded-lg border p-2.5', msg.bad ? 'border-red-200 bg-red-50 text-red-800' : 'border-emerald-200 bg-emerald-50 text-emerald-900')}>{msg.t}</div> : null}

      {info.tuan ? <p className="mb-1 mt-0 rounded-lg border border-sky-200 bg-sky-50 p-2 text-[13px] text-sky-900">Chọn lịch cho <b>{dmy(info.tuan.tu)} – {dmy(info.tuan.den)}</b>: mỗi tuần tối đa <b>{info.tuan.so_buoi} buổi</b>{info.tuan.mot_ngay ? ', mỗi ngày 1 buổi' : ''}.</p> : null}
      {cap <= 0 ? <p className="mb-2 mt-0 text-[13px] text-amber-800">{capWhy === 'pending' ? 'Bạn đang có 10 đề nghị chờ duyệt (tối đa 10 cùng lúc). Chờ trung tâm duyệt xong mới đăng ký thêm được.' : capWhy === 'tuan' && info.tuan ? `Tuần ${dmy(info.tuan.tu)} – ${dmy(info.tuan.den)} bạn đã có đủ ${info.tuan.so_buoi} buổi ${T.name}. Trung tâm sẽ mời bạn chọn lịch cho tuần tiếp theo${info.tuan.ngay_moi ? ` vào ${info.tuan.ngay_moi}` : ''}.` : `Bạn đã xếp đủ số buổi ${T.name} nên chưa đăng ký thêm được.`}</p> : <p className="mb-1 mt-0 text-[13px] font-medium">Bạn chọn thêm được tối đa {cap} buổi.</p>}
      <p className="mb-2 mt-0 text-xs text-slate-500">Bấm từng ngày trên lịch rồi chọn buổi Sáng, Chiều hoặc Tối (mỗi buổi là cả khối giờ: Sáng 7h30–11h, Chiều 13h–17h, Tối 17h30–20h30{cat === 'san_tho' ? '; có thể học cùng tối đa 3 bạn, thầy sắp xếp học luân phiên trong buổi' : cat === 'sa_hinh' ? '; học một kèm một với thầy' : cat === 'duong_truong' ? '; có thể học ghép với một bạn cùng hạng, hai người chia giờ trong buổi' : ''}). Chọn dồn qua nhiều ngày, xong bấm <strong>Lưu đăng ký</strong> để gửi một lần. {info.auto ? 'Hệ thống tự xếp giáo viên và xe không trùng lịch, rồi báo ngay buổi nào đã xếp được, buổi nào chưa để bạn chọn lại.' : 'Hệ thống tự xếp giáo viên và xe, sau đó trung tâm duyệt và báo kết quả cho bạn.'}</p>
      {Object.values(free).some((ws) => ws.some((w) => w.co_xe_dua_don !== undefined)) ? <p className="mb-2 mt-0 rounded-lg border border-emerald-200 bg-emerald-50 p-2 text-[13px] text-emerald-900">Buổi có chữ <b>Có xe đưa đón</b>: trung tâm đã có xe đón bạn lên học và chở về. Buổi khác bạn vẫn chọn được, trung tâm sẽ sắp xe và báo bạn qua Zalo.</p> : null}
      {dayErr ? <p className="mb-2 mt-0 text-xs text-red-700">{dayErr}</p> : null}
      {results ? (
        <div className="mb-3 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
          <p className="m-0 mb-1 font-semibold">Kết quả gửi đăng ký</p>
          <ul className="m-0 list-none space-y-1 p-0">{results.map((r, i) => <li key={i} className={r.ok ? 'text-emerald-800' : 'text-red-700'}>{r.ok ? '✓' : '✗'} <strong>{label(r.key)}</strong>{r.ok ? (r.official ? ` — đã xếp: ${r.start}–${r.end} · ${r.teacher}${r.vehicle ? ` · Xe ${r.vehicle}` : ''}${(r.members ?? 0) > 1 ? ` · học cùng ${(r.members ?? 1) - 1} bạn` : ''}` : ` (${r.start}–${r.end}) — đã gửi, chờ duyệt`) : ` — ${r.message}`}</li>)}</ul>
          {info.zalo_oa_ve && dangKyXongHet(results) ? <VeZaloOa url={info.zalo_oa_ve} /> : null}
          <button type="button" className={cn(btn, off, 'mt-2')} onClick={() => setResults(null)}>Đóng</button>
        </div>
      ) : null}

      <div className="relative mb-2 flex items-center justify-between gap-2" ref={pickRef}>
        <button type="button" aria-expanded={pickOpen} onClick={() => { setPickYear(+anchor.slice(0, 4)); setPickOpen((o) => !o); }} className="flex items-center gap-1 rounded-lg px-1 py-1 text-left font-semibold hover:bg-slate-100">
          {`Tháng ${month.slice(5)}/${month.slice(0, 4)}`} <span className="text-xs text-slate-500">▾</span>{loading || loadingFree ? <span className="ml-1 text-xs font-normal text-slate-500">đang tải…</span> : null}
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

      <div className="mb-4 grid grid-cols-7 gap-1">
          {NAMES.map((n) => <div key={n} className="py-1 text-center text-xs font-semibold text-slate-500">{n}</div>)}
          {days.map((d) => { const evs = list(d), out = d.slice(0, 7) !== month; return (
            <button key={d} type="button" onClick={() => pick(d)} className={cn('min-h-[64px] rounded-lg border p-1 text-left align-top', d === sel ? 'border-brand bg-blue-50' : 'border-slate-200 bg-white', partsOf(d).length > 0 && d !== sel && 'border-emerald-400 bg-emerald-50', out && 'opacity-45')}>
              <span className={cn('block text-center text-[13px]', d === today && 'font-bold text-brand')}>{parseDate(d).getDate()}</span>
              {pickedOn(d) ? <span className="mt-0.5 block rounded bg-brand px-1 text-center text-[10px] font-semibold text-white">✓ {pickedOn(d)}</span> : null}
              <span className="mt-0.5 block space-y-0.5">{evs.slice(0, 2).map(chip)}{evs.length > 2 ? <span className="block text-[10px] text-slate-500">+{evs.length - 2}</span> : null}</span>
            </button>
          ); })}
        </div>

      <div className="rounded-xl border border-slate-200 p-3">
        <strong className="mb-2 block">{weekdayOf(sel)}, {dmy(sel).slice(0, 5)}</strong>
        {list(sel).length ? <ul className="m-0 mb-3 list-none space-y-1.5 p-0">{list(sel).map(row)}</ul> : null}
        {(() => {
          if (!inWindow(sel)) return <p className="m-0 text-slate-500">{list(sel).length ? '' : 'Không có lịch. '}Chỉ đăng ký được từ {dmy(first)} đến {dmy(info.until)}.</p>;
          if (free[sel] === undefined) return <p className="m-0 text-slate-500">Đang tải giờ trống…</p>;
          const avail = partsOf(sel), ws = weekStart(sel), conTuan = info.tuan?.con?.[ws];
          /* Tuần đã đủ buổi (kể cả các buổi vừa tích trong tuần đó): ẩn ô Sáng/Chiều/Tối */
          if (conTuan !== undefined && !picked.some((x) => x.split('|')[0] === sel) && picked.filter((x) => weekStart(x.split('|')[0]) === ws).length >= conTuan) return <p className="m-0 text-slate-500">Tuần {dmy(ws).slice(0, 5)} – {dmy(addDays(ws, 6)).slice(0, 5)} bạn đã {conTuan ? 'chọn' : 'có'} đủ {info.tuan!.so_buoi} buổi {T.name} (mỗi tuần tối đa {info.tuan!.so_buoi} buổi){conTuan ? '' : ', bạn chọn tuần khác nhé'}.</p>;
          if (!avail.length) return <p className="m-0 text-slate-500">{list(sel).length ? '' : 'Không có lịch. '}Ngày này không còn giờ trống, bạn chọn ngày khác (ô viền xanh) nhé.</p>;
          return (
            <>
              <p className="mb-2 mt-0 font-semibold">Chọn buổi {T.name} <span className="font-normal text-slate-500">(hệ thống tự xếp giáo viên và xe)</span></p>
              <div className="grid grid-cols-3 gap-1.5">
                {PARTS.map((pt) => { const key = `${sel}|${pt.key}`, ok = avail.some((x) => x.key === pt.key), on_ = picked.includes(key); return (
                  <button key={pt.key} type="button" disabled={!ok || (!on_ && picked.length >= cap)} onClick={() => toggle(key)} className={cn('rounded-lg border px-2 py-3 text-center text-[13px] leading-tight', on_ ? 'border-brand bg-brand text-white' : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50', !ok && 'cursor-not-allowed opacity-40')}>
                    {on_ ? '✓ ' : ''}{pt.label.replace('Buổi ', '')}<span className="block text-[10px] opacity-80">{ok ? pt.time : whyNo(pt)}</span>{ok && (free[sel] ?? []).some((w) => pt.test(w.start) && w.co_xe_dua_don) ? <span className="block text-[10px] font-bold text-emerald-700">Có xe đưa đón</span> : null}{ok ? (() => { const o = (free[sel] ?? []).find((w) => pt.test(w.start))?.options[0]; return o?.diem_den ? <span className={cn('block text-[10px] font-bold', !on_ && 'text-violet-800')}>Chạy về {o.diem_den}{o.lech_diem_den ? ' (lệch điểm đến)' : ''}</span> : null; })() : null}
                  </button>
                ); })}
              </div>
            </>
          );
        })()}
      </div>

      {picked.length ? (
        <div className="sticky bottom-2 z-10 mt-3 rounded-xl border border-brand bg-white p-3 shadow-lg">
          <p className="m-0 mb-1 font-semibold">Đã chọn {picked.length} buổi</p>
          <ul className="m-0 mb-2 list-none space-y-0.5 p-0 text-[13px]">{pickedSorted.map((x) => <li key={x} className="flex items-center justify-between gap-2"><span>{label(x)}</span><button type="button" aria-label="Bỏ buổi này" className="px-1 text-slate-500" onClick={() => toggle(x)}>✕</button></li>)}</ul>
          <div className="flex gap-2"><button type="button" disabled={busy} className={cn(btn, on, 'flex-1')} onClick={() => void save()}>{busy ? 'Đang lưu…' : 'Lưu đăng ký'}</button><button type="button" disabled={busy} className={cn(btn, off)} onClick={() => setPicked([])}>Bỏ chọn</button></div>
          {picked.length >= cap ? <p className="mb-0 mt-1 text-xs text-slate-500">Bạn chỉ còn đăng ký thêm được {cap} buổi, đã chọn đủ.</p> : null}
        </div>
      ) : null}
    </div>
  );
}
