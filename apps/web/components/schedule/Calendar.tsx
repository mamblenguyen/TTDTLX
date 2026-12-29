'use client';

import { datRideLine, hasPickup } from '@/components/schedule/PickupBox';
import { useEffect, useMemo, useRef, useState } from 'react';
import { DiemDenVuaDoi } from './DiemDenVuaDoi';
import { useRouter } from 'next/navigation';
import { calendarWriteAction, type CalResult } from '@/app/admin/(shell)/lich-ca-nhan/actions';
import { Button } from '@/components/ui/Button';
import { cn } from '@/components/ui/cn';
import { addDays, addMonths, display, monthRange, parseDate, shift, typeCls, kindOf, KIND_LIST, weekStart, type CalConfig, type CalEvent } from '@/lib/calendar';
import { clock, mins } from '@/lib/schedule';
import { LICENSES } from '@/lib/constants';
import { HangFilter } from '@/components/ui/HangFilter';
import { StudentPicker } from '@/components/ui/StudentPicker';
import { adminUrl } from '@/lib/urls';
import { EventDialog } from './EventDialog';
import { BookDialog, MoveDialog, MyRequests, type Panel } from './SelfBook';

type View = 'month' | 'week' | 'day';
type Suggest = Extract<CalResult, { ok: false }>['suggest'];
const NAMES = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'], PX = 0.8, selectCls = 'min-h-[38px] min-w-0 max-w-full rounded-lg border border-slate-300 bg-white px-2 text-sm';
const isPast = (day: string, start: string) => { const n = new Date(), t = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`; return day < t || (day === t && start < `${String(n.getHours()).padStart(2, '0')}:${String(n.getMinutes()).padStart(2, '0')}`); };

/** Chia làn cho các buổi chồng giờ để không che nhau. */
function lanes(items: CalEvent[]) {
  const out: { e: CalEvent; lane: number; cols: number }[] = []; let ends: number[] = [], group: typeof out = [], gEnd = -1, gLanes = 0;
  const flush = () => { group.forEach((p) => { p.cols = gLanes; }); group = []; ends = []; gLanes = 0; };
  for (const e of items) {
    const s = mins(e.start), en = mins(e.end); if (s < 0 || en <= s) continue;
    if (s >= gEnd) flush();
    let lane = ends.findIndex((v) => v <= s); if (lane < 0) lane = ends.length;
    ends[lane] = en; gLanes = Math.max(gLanes, lane + 1); gEnd = Math.max(gEnd, en);
    const p = { e, lane, cols: 1 }; group.push(p); out.push(p);
  }
  flush(); return out;
}

/** Lịch tuần / tháng / ngày (nhân viên, giáo viên): xếp lịch bằng cách bấm ô, kéo-thả để đổi ngày giờ, kéo mép dưới để đổi giờ kết thúc, hộp thoại chi tiết, gợi ý khi trùng lịch. Điện thoại: lưới thu gọn + danh sách ngày. */
export function Calendar({ cfg, pendingList, panel }: { cfg: CalConfig; pendingList: CalEvent[]; panel?: Panel | null }) {
  const router = useRouter();
  const [view, setView] = useState<View>(cfg.initial_view), [date, setDate] = useState(cfg.date), [events, setEvents] = useState<CalEvent[]>(cfg.events), [token, setToken] = useState(cfg.token);
  const [filters, setFilters] = useState({ class_id: String(cfg.class_filter || ''), teacher_id: String(cfg.teacher_filter || ''), vehicle_id: String(cfg.vehicle_filter || ''), type: cfg.type_filter || '' });
  const [hangSel, setHangSel] = useState<string[]>([]), [stuId, setStuId] = useState<number | null>(null);
  // lọc theo học viên (văn phòng): tìm theo tên, SĐT hoặc CCCD
  const stuSel = cfg.student || stuId === null ? null : { id: stuId };
  const hangOptions = useMemo(() => LICENSES.filter((h) => events.some((e) => e.hang?.includes(h))), [events]);
  const [dialog, setDialog] = useState<{ event: CalEvent | null; day: string; time: string } | null>(null), [busy, setBusy] = useState(false), [status, setStatus] = useState<{ t: string; bad?: boolean }>({ t: '' });
  const [notice, setNotice] = useState<{ text: string; suggest?: Suggest; retry?: (patch: Record<string, string>) => void } | null>(null), [confirm, setConfirm] = useState<{ parts: (string | { hl: string })[]; yes: () => void; yesLabel?: string; alt?: { label: string; run: () => void }; quiet?: { label: string; run: () => void } } | null>(null);
  const [mobile, setMobile] = useState(false), [selDay, setSelDay] = useState(cfg.today), drag = useRef<CalEvent | null>(null), resizing = useRef(false), opened = useRef(false);
  const [book, setBook] = useState<{ day: string; time: string } | null>(null), [move, setMove] = useState<{ id: number; day: string } | null>(null);
  const inRange = (d: string) => !!panel && d >= panel.today && d <= panel.until, canMove = (e: CalEvent) => !!panel?.moves[String(e.id)];
  const noticeRef = useRef<HTMLDialogElement>(null), confirmRef = useRef<HTMLDialogElement>(null);
  useEffect(() => { setEvents(cfg.events); setToken(cfg.token); setDate(cfg.date); }, [cfg]);
  useEffect(() => { const mq = window.matchMedia('(max-width: 768px)'), h = () => setMobile(mq.matches); h(); mq.addEventListener('change', h); return () => mq.removeEventListener('change', h); }, []);
  useEffect(() => { noticeRef.current?.[notice ? 'showModal' : 'close'](); }, [notice]);
  useEffect(() => { if (confirm) confirmRef.current?.showModal(); }, [confirm]);
  useEffect(() => { if (opened.current) return; opened.current = true; const ev = cfg.events.find((e) => e.id === cfg.initial_event); if (ev) setDialog({ event: ev, day: ev.date, time: '' }); }, [cfg]);

  const all = useMemo(() => events.concat(pendingList), [events, pendingList]);
  const matches = (e: CalEvent) => (!filters.class_id || String(e.class_id) === filters.class_id) && (!filters.teacher_id || String(e.teacher_id) === filters.teacher_id) && (!filters.vehicle_id || String(e.vehicle_id) === filters.vehicle_id) && (!filters.type || e.type === filters.type) && (!hangSel.length || !(e.hang?.length) || e.hang.some((h) => hangSel.includes(h))) && (!stuSel || e.participants?.includes(stuSel.id) || e.student_id === stuSel.id);   // buổi chưa gắn hạng nào (lý thuyết chung...) luôn hiện
  const list = (d: string) => all.filter((e) => e.date === d && matches(e)).sort((a, b) => (a.start || '').localeCompare(b.start || '') || a.id - b.id);
  const [first, last] = view === 'month' ? monthRange(date) : view === 'week' ? [weekStart(date), addDays(weekStart(date), 6)] : [date, date];
  const title = view === 'month' ? `Tháng ${String(parseDate(date).getMonth() + 1).padStart(2, '0')}/${parseDate(date).getFullYear()}` : view === 'week' ? `${display(first)} – ${display(last)}` : display(date);

  const say = (t: string, bad?: boolean) => setStatus({ t, bad });
  const send = async (action: string, data: Record<string, string>): Promise<CalResult> => {
    if (action === 'free_teachers') return calendarWriteAction(action, data, token);
    if (busy) return { ok: false, message: 'Lịch đang được lưu.' };
    setBusy(true);
    try {
      const r = await calendarWriteAction(action, data, token);
      if (!r.ok) { say(r.message, true); setNotice({ text: r.message, suggest: r.suggest, retry: (patch) => { void send(action, { ...data, ...patch }); } }); return r; }
      setToken(r.data.operation_token ?? token);
      setEvents((es) => { const rest = es.filter((e) => e.id !== r.data.id); return r.data.event ? [...rest, r.data.event] : rest; });
      say(action === 'delete' ? 'Đã hủy buổi và cập nhật lịch.' : 'Đã lưu lịch và cập nhật phân công.');
      const rp = r.data.repeat as { created: number; skipped: string[] } | undefined;
      if (rp?.skipped?.length) { setNotice({ text: `Đã tạo ${rp.created + 1} buổi. Bỏ qua ${rp.skipped.length} buổi do trùng lịch:\n• ${rp.skipped.slice(0, 5).join('\n• ')}` }); router.refresh(); }
      return r;
    } catch { const m = 'Mất kết nối. Hãy tải lại lịch và đối chiếu trước khi thử lại.'; say(m, true); return { ok: false, message: m }; } finally { setBusy(false); }
  };
  const goto = (next: string, v: View = view) => {
    const [f, l] = v === 'month' ? monthRange(next) : v === 'week' ? [weekStart(next), addDays(weekStart(next), 6)] : [next, next];
    setView(v);
    if (f < cfg.from || l > cfg.to) { router.push(adminUrl('lich-ca-nhan', { ngay: next, che_do: v, giao_vien: filters.teacher_id || undefined, xe: filters.vehicle_id || undefined, loai: filters.type || undefined, lop: filters.class_id || undefined })); return; }
    setDate(next);
  };
  const change = (ev: CalEvent, data: ReturnType<typeof shift>) => {
    if (busy || !ev.editable) return;
    if (!data) return say('Không thể chuyển buổi qua nửa đêm hoặc buổi chưa có giờ hợp lệ. Hãy mở chi tiết để nhập giờ.', true);
    if (data.ngay === ev.date && data.gio_bat_dau === ev.start && data.gio_ket_thuc === ev.end) return;
    if (isPast(ev.date, ev.start)) return setNotice({ text: 'Buổi học đã diễn ra, không thể đổi ngày giờ.' });
    if (isPast(data.ngay, data.gio_bat_dau)) return setNotice({ text: 'Không thể đổi lịch sang thời điểm đã qua. Hãy chọn ngày giờ từ hiện tại trở đi.' });
    const ns = mins(data.gio_bat_dau), ne = mins(data.gio_ket_thuc);
    const clash = events.find((o) => o.id !== ev.id && o.date === data.ngay && ns < mins(o.end) && ne > mins(o.start) && ((ev.teacher_id && o.teacher_id === ev.teacher_id) || (ev.vehicle_id && o.vehicle_id === ev.vehicle_id)));
    if (clash) return setNotice({ text: `Trùng lịch: ${ev.teacher_id && clash.teacher_id === ev.teacher_id ? `giáo viên ${clash.teacher_name ?? ''}` : `xe ${clash.vehicle_name ?? ''}`} đã có buổi ${clash.start}–${clash.end} (${clash.class_name}) ngày ${display(data.ngay)}.` });
    const n = ev.participants?.length ?? 0;
    if (stuSel && ev.type === 'Thực hành' && n > 1) {   // buổi nhiều học viên: hỏi đổi cả buổi hay chỉ học viên đang lọc
      const nm = cfg.students.find((x) => x.id === stuSel.id)?.name ?? 'học viên này';
      return setConfirm({ parts: [`Buổi ${ev.class_name} ${display(ev.date)} ${ev.start}–${ev.end} có ${n} học viên. Đổi sang `, { hl: `${display(data.ngay)} ${data.gio_bat_dau}–${data.gio_ket_thuc}` }, ' cho cả buổi hay chỉ riêng ', { hl: nm }, '?'], yesLabel: `Đổi cả buổi (${n} học viên)`, yes: () => { void send('move', { id: String(ev.id), revision: ev.revision ?? '', ...data }); },
        alt: { label: `Chỉ đổi ${nm}`, run: () => { void send('move_student', { id: String(ev.id), revision: ev.revision ?? '', student_id: String(stuSel.id), ...data }).then((x) => { if (x.ok) router.refresh(); }); } } });
    }
    setConfirm({ parts: [`Đổi buổi ${ev.class_name} từ `, { hl: `${display(ev.date)} ${ev.start}–${ev.end}` }, ' sang ', { hl: `${display(data.ngay)} ${data.gio_bat_dau}–${data.gio_ket_thuc}` }, '?'], yes: () => { void send('move', { id: String(ev.id), revision: ev.revision ?? '', ...data }); } });
  };
  const openNew = (day: string, time = '08:00') => { if (busy) return; if (cfg.student) { if (inRange(day)) setBook({ day, time }); return; } setDialog({ event: null, day, time }); };
  const drop = (e: React.DragEvent, day: string, timeline: boolean) => {
    e.preventDefault(); const ev = drag.current; drag.current = null; if (!ev) return;
    if (cfg.student) { if (canMove(ev)) setMove({ id: ev.id, day }); return; }
    const t = timeline ? clock(Math.min(1410, Math.max(0, Math.floor((e.clientY - e.currentTarget.getBoundingClientRect().top) / 24) * 30))) : null;
    change(ev, shift(ev, day, t));
  };

  const names = new Map(cfg.students.map((s) => [s.id, s.name]));
  /** Dòng phụ trên ô lịch: giáo viên và học viên (tối đa 2 tên, còn lại ghi +n). */
  const who = (e: CalEvent) => {
    const st = (e.participants ?? []).map((id) => names.get(id)).filter(Boolean) as string[], sn = st.length ? st : e.student_name ? [e.student_name] : [];
    return [e.teacher_name ? e.teacher_name.replace(/^(Thầy|Cô)s+/i, '') : '', sn.length ? sn.slice(0, 2).join(', ') + (sn.length > 2 ? ` +${sn.length - 2}` : '') : ''].filter(Boolean).join(' · ');
  };
  const chip = (e: CalEvent, tl: boolean) => (
    <button key={e.id} type="button" draggable={(!!e.editable || (cfg.student && canMove(e))) && !e.pending} title={[e.type, e.content, e.teacher_name, e.vehicle_name, e.location, e.destination ? `Điểm đến: ${e.destination}` : ''].filter(Boolean).join(' · ')}
      onClick={() => { if (e.pending) { router.push(adminUrl('dang-ky-lich', { tuan: e.date }) + '#dk-' + e.request_id); return; } if (!resizing.current && !busy) setDialog({ event: e, day: e.date, time: '' }); }} onDragStart={(ev) => { if (busy || !(e.editable || (cfg.student && canMove(e))) || resizing.current) { ev.preventDefault(); return; } drag.current = e; ev.dataTransfer.setData('text/plain', String(e.id)); }} onDragEnd={() => { drag.current = null; }}
      className={cn('relative block w-full overflow-hidden rounded-md border px-1.5 py-0.5 text-left text-[11px] leading-tight', e.pending ? 'border-amber-500 bg-[repeating-linear-gradient(135deg,#fff3c4,#fff3c4_4px,#fff_4px,#fff_7px)] text-amber-950' : kindOf(e).cls, e.changed && 'ring-2 ring-amber-500', tl && 'h-full')}>
      {e.pending ? <b>CHỜ BẠN DUYỆT · </b> : null}<b>{e.start || 'Chưa có giờ'}{e.end ? `–${e.end}` : ''}</b> · <b>{kindOf(e).label}</b>{hasPickup(e) ? <span title="Buổi này có rước học viên" aria-label="Có rước"> 🚗</span> : null}{e.destination ? ` → ${e.destination}` : ''}{e.can_chon_diem_den ? <span className="block font-bold text-red-800">Cần nhân viên chọn điểm đến</span> : e.lech_diem_den ? <span className="block font-bold text-amber-800">Lệch điểm đến</span> : null}{e.class_name && e.class_name !== kindOf(e).label && e.class_name !== e.content ? ` · ${e.class_name}` : ''}{who(e) ? <span className="block truncate opacity-80">{who(e)}</span> : null}{e.attendance_locked ? <span className="text-slate-500"> · Đã điểm danh</span> : null}{e.changed ? <span className="font-bold text-amber-800"> ✱ Vừa đổi</span> : null}
      {tl && e.editable ? <span aria-hidden="true" title="Kéo để đổi giờ kết thúc" className="absolute inset-x-0 bottom-0 h-2 cursor-ns-resize bg-black/10"
        onClick={(ev) => ev.stopPropagation()} onPointerDown={(ev) => {
          if (busy) return; ev.preventDefault(); ev.stopPropagation(); resizing.current = true;
          const y = ev.clientY, end = mins(e.end), btn = ev.currentTarget.parentElement as HTMLElement, h0 = btn.style.height; let target = end; const h = ev.currentTarget; h.setPointerCapture(ev.pointerId);
          const mv = (p: PointerEvent) => { target = Math.min(1439, Math.max(mins(e.start) + 30, end + Math.round((p.clientY - y) / 24) * 30)); btn.style.height = `${Math.max(26, (target - mins(e.start)) * PX)}px`; };
          const up = () => { h.removeEventListener('pointermove', mv); h.removeEventListener('pointerup', up); btn.style.height = h0; setTimeout(() => { resizing.current = false; }, 0); if (target !== end) change(e, { ngay: e.date, gio_bat_dau: e.start, gio_ket_thuc: clock(target) }); };
          h.addEventListener('pointermove', mv); h.addEventListener('pointerup', up);
        }} /> : null}
    </button>
  );

  const monthGrid = () => {
    const start = weekStart(first), end = addDays(weekStart(last), 6), days: string[] = []; for (let d = start; d <= end; d = addDays(d, 1)) days.push(d);
    return (
      <div className="grid grid-cols-7 overflow-hidden rounded-xl border border-slate-200 bg-white">
        {NAMES.map((n) => <div key={n} className="border-b border-slate-200 bg-slate-50 py-1.5 text-center text-xs font-bold text-slate-600">{n}</div>)}
        {days.map((d) => (
          <div key={d} onDragOver={(e) => { if (drag.current) e.preventDefault(); }} onDrop={(e) => drop(e, d, false)} onClick={(e) => { if (!cfg.student && e.target === e.currentTarget) openNew(d); }}
            className={cn('min-h-[110px] border-b border-l border-slate-100 p-1', parseDate(d).getMonth() !== parseDate(date).getMonth() && 'bg-slate-50 text-slate-400', d === cfg.today && 'bg-blue-50')}>
            <div className="mb-1 flex items-center justify-between"><button type="button" title={`Xem ngày ${display(d)}`} onClick={() => goto(d, 'day')} className="rounded px-1 text-xs font-bold hover:bg-slate-200">{parseDate(d).getDate()}</button>
              {!cfg.student || inRange(d) ? <button type="button" aria-label={`${cfg.student ? 'Đăng ký giờ học ngày' : 'Xếp lịch ngày'} ${display(d)}`} onClick={() => openNew(d)} className="rounded px-1.5 text-sm text-slate-400 hover:bg-slate-200 hover:text-brand">+</button> : null}</div>
            <div className="grid gap-0.5">{list(d).map((e) => chip(e, false))}</div>
          </div>
        ))}
      </div>
    );
  };
  const timeline = () => {
    const start = view === 'day' ? date : weekStart(date), count = view === 'day' ? 1 : 7;
    return (
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <div className="grid min-w-[640px]" style={{ gridTemplateColumns: `52px repeat(${count}, 1fr)` }}>
          <div className="border-b border-slate-200 bg-slate-50 py-2 text-center text-xs font-bold text-slate-500">Giờ</div>
          {Array.from({ length: count }, (_, i) => addDays(start, i)).map((d) => <button key={d} type="button" onClick={() => goto(d, 'day')} className="border-b border-l border-slate-200 bg-slate-50 py-2 text-xs font-bold text-slate-700 hover:text-brand">{parseDate(d).toLocaleDateString('vi-VN', { weekday: 'short', day: '2-digit', month: '2-digit' })}</button>)}
          <div>{Array.from({ length: 48 }, (_, i) => <div key={i} className="pr-1 text-right text-[10px] text-slate-500" style={{ height: 24 }}>{i % 2 === 0 ? clock(i * 30) : ''}</div>)}</div>
          {Array.from({ length: count }, (_, i) => addDays(start, i)).map((d) => (
            <div key={d} className={cn('relative border-l border-slate-200', d === cfg.today && 'bg-blue-50/40')} style={{ height: 48 * 24 }} onDragOver={(e) => { if (drag.current) e.preventDefault(); }} onDrop={(e) => drop(e, d, true)}>
              {Array.from({ length: 48 }, (_, t) => <button key={t} type="button" disabled={cfg.student && !inRange(d)} aria-label={`Xếp lịch ${display(d)} ${clock(t * 30)}`} onClick={() => openNew(d, clock(t * 30))} className="block w-full border-0 border-t border-dashed border-slate-100 bg-transparent hover:bg-emerald-50" style={{ height: 24 }} />)}
              {lanes(list(d)).map((p) => <div key={p.e.id} className="absolute" style={{ top: mins(p.e.start) * PX, height: Math.max(26, (mins(p.e.end) - mins(p.e.start)) * PX), left: `${(p.lane * 100) / p.cols}%`, width: `${100 / p.cols}%` }}>{chip(p.e, true)}</div>)}
            </div>
          ))}
        </div>
      </div>
    );
  };
  const agendaItem = (e: CalEvent) => (
    <button key={e.id} type="button" onClick={() => { if (e.pending) { router.push(adminUrl('dang-ky-lich', { tuan: e.date }) + '#dk-' + e.request_id); return; } if (!busy) setDialog({ event: e, day: e.date, time: '' }); }} className={cn('mt-2 flex w-full min-w-0 gap-3 overflow-hidden break-words rounded-lg border px-3 py-2 text-left text-sm', kindOf(e).cls, e.changed && 'ring-2 ring-amber-500')}>
      <b className="w-20 shrink-0 sm:w-24">{e.start || '--'}{e.end ? `–${e.end}` : ''}</b>
      <span className="min-w-0"><strong>{e.thu ? <span className="mr-1 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-bold text-amber-900">THỬ</span> : null}{kindOf(e).label}{e.class_name && e.class_name !== kindOf(e).label ? ` · ${e.class_name}` : ''}</strong><span className="block text-xs">{[e.content !== kindOf(e).label ? e.content : ''].filter(Boolean).join(' · ')}</span>
        <span className="block text-xs">{[e.teacher_name ? `GV: ${e.teacher_name}` : '', e.vehicle_name ? `Xe: ${e.vehicle_name}` : '', e.participants?.length ? `${e.participants.length} học viên` : e.student_name, e.room ? `Phòng ${e.room}` : '', e.location, e.destination ? `Điểm đến: ${e.destination}` : '', datRideLine(e)].filter(Boolean).join(' · ')}</span>
        {e.can_chon_diem_den ? <span className="block text-xs font-bold text-red-800">Cần nhân viên chọn điểm đến</span> : e.lech_diem_den ? <span className="block text-xs font-bold text-amber-800">Lệch điểm đến</span> : null}
        {e.attendance_locked ? <span className="block text-xs text-slate-500">Đã điểm danh</span> : null}{e.changed ? <span className="block text-xs font-semibold text-amber-800">✱ Vừa đổi ({e.changed.at}): {e.changed.parts.join('; ')}</span> : null}</span>
    </button>
  );
  const agendaDay = (d: string) => <section key={d} className="mb-2 rounded-xl border border-slate-200 bg-white p-3"><div className="flex items-center justify-between"><strong className="text-sm">{parseDate(d).toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit' })}</strong>{!cfg.student || inRange(d) ? <Button size="sm" variant="secondary" onClick={() => openNew(d)}>{cfg.student ? '+ Đăng ký giờ' : '+ Xếp lịch'}</Button> : null}</div>{list(d).length ? list(d).map(agendaItem) : <p className="m-0 mt-1 text-xs text-slate-500">Không có lịch</p>}</section>;
  const mobileCal = () => {
    const d0 = parseDate(date), start = view === 'month' ? weekStart(first) : first, end = view === 'month' ? addDays(weekStart(last), 6) : last, days: string[] = []; for (let d = start; d <= end; d = addDays(d, 1)) days.push(d);
    const sel = selDay >= start && selDay <= end ? selDay : cfg.today >= first && cfg.today <= last ? cfg.today : first;
    return (
      <>
        <div className="grid grid-cols-7 gap-1">{NAMES.map((n) => <div key={n} className="text-center text-xs font-bold text-slate-500">{n}</div>)}
          {days.map((d) => { const it = list(d); return <button key={d} type="button" aria-label={`${display(d)}: ${it.length} buổi`} onClick={() => setSelDay(d)} className={cn('flex min-h-[48px] flex-col items-center rounded-lg border py-1 text-xs', d === sel ? 'border-brand bg-brand-soft' : 'border-slate-200 bg-white', view === 'month' && parseDate(d).getMonth() !== d0.getMonth() && 'text-slate-400', d === cfg.today && 'font-bold')}><span>{parseDate(d).getDate()}</span><span className="flex gap-0.5">{it.slice(0, 3).map((e) => <i key={e.id} className={cn('block size-1.5 rounded-full', kindOf(e).dot)} />)}{it.length > 3 ? <b>+{it.length - 3}</b> : null}</span></button>; })}</div>
        <div className="mt-3">{agendaDay(sel)}</div>
      </>
    );
  };
  const period = events.filter((e) => e.date >= first && e.date <= last && matches(e));
  const stat = (l: string, v: number) => <div key={l} className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5"><b className="block text-xl tabular-nums text-slate-800">{v}</b><small className="text-[12.5px] text-slate-500">{l}</small></div>;
  const flt = (k: keyof typeof filters, label: string, opts: { id: number | string; name: string }[]) => <label className="flex max-w-full items-center gap-1.5 text-sm text-slate-600">{label}<select value={filters[k]} onChange={(e) => setFilters({ ...filters, [k]: e.target.value })} className={selectCls}><option value="">Tất cả</option>{opts.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>;
  const seed = { day: dialog?.day ?? date, time: dialog?.time || '08:00', type: filters.type, cls: filters.class_id, teacher: filters.teacher_id, vehicle: filters.vehicle_id };
  return (
    <section id="dtlx-calendar" aria-busy={busy}>
      {cfg.admin && !cfg.student ? <DiemDenVuaDoi /> : null}
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm text-slate-500"><p className="m-0 basis-full sm:flex-1 sm:basis-0">{cfg.student ? 'Bấm buổi học để xem giờ, giáo viên và địa điểm.' : 'Bấm ngày hoặc khung giờ để xếp lịch; bấm buổi để xem chi tiết và bấm Điểm danh. Kéo buổi sang ngày/giờ khác để đổi lịch.'}</p>
        {cfg.student ? null : <><a href={adminUrl('lich-hoc', { bang: 1 })} className="inline-flex min-h-[38px] items-center rounded-lg border border-slate-400 bg-white px-3 font-semibold text-slate-800 hover:border-brand">Danh sách / Sửa lịch</a><Button onClick={() => openNew(date)}>+ Xếp lịch</Button></>}</div>
      <div role="status" aria-live="polite" className={cn('mb-2 min-h-[20px] text-sm', status.bad ? 'text-danger' : 'text-emerald-700')}>{status.t}</div>
      <div className="mb-3 grid grid-cols-2 gap-3 md:grid-cols-4">{stat('Buổi hôm nay (trong kỳ)', period.filter((e) => e.date === cfg.today).length)}{stat('Buổi trong kỳ', period.length)}{stat('Giáo viên trong kỳ', new Set(period.map((e) => e.teacher_id).filter(Boolean)).size)}{stat('Xe trong kỳ', new Set(period.map((e) => e.vehicle_id).filter(Boolean)).size)}</div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="flex gap-1"><button type="button" aria-label="Kỳ trước" onClick={() => goto(view === 'month' ? addMonths(date, -1) : addDays(date, view === 'week' ? -7 : -1))} className={selectCls}>‹</button><button type="button" aria-label="Kỳ sau" onClick={() => goto(view === 'month' ? addMonths(date, 1) : addDays(date, view === 'week' ? 7 : 1))} className={selectCls}>›</button><button type="button" onClick={() => goto(cfg.today)} className={cn(selectCls, 'font-semibold')}>Hôm nay</button></div>
        <h2 className="m-0 flex-1 text-base font-bold text-slate-800">{title}</h2>
        <div role="group" aria-label="Chế độ xem" className="flex gap-1">{cfg.admin && !cfg.student ? <a href={adminUrl('lich-tong')} className={cn(selectCls, 'font-semibold')} title="Bảng một ngày: mỗi giáo viên một cột">Theo thầy</a> : null}{([['month', 'Tháng'], ['week', 'Tuần'], ['day', 'Ngày']] as const).map(([k, l]) => <button key={k} type="button" aria-pressed={view === k} onClick={() => goto(date, k)} className={cn(selectCls, 'font-semibold', view === k && '!border-brand !bg-brand !text-white')}>{l}</button>)}</div>
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <label className="flex max-w-full items-center gap-1.5 text-sm text-slate-600">Đến ngày<input type="date" value={date} onChange={(e) => e.target.value && goto(e.target.value)} className={selectCls} /></label>
        {cfg.admin ? <>{flt('class_id', 'Lớp', cfg.classes)}{flt('teacher_id', 'Giáo viên', cfg.teachers)}</> : null}{cfg.student ? null : flt('vehicle_id', 'Xe', cfg.vehicles)}
        <label className="flex max-w-full items-center gap-1.5 text-sm text-slate-600">Loại<select value={filters.type} onChange={(e) => setFilters({ ...filters, type: e.target.value })} className={selectCls}><option value="">Tất cả</option>{['Lý thuyết', 'Thực hành', 'Mô phỏng', 'Thi'].map((t) => <option key={t}>{t}</option>)}</select></label>
        <button type="button" onClick={() => { setFilters({ class_id: '', teacher_id: '', vehicle_id: '', type: '' }); setHangSel([]); setStuId(null); }} className={selectCls}>Xóa lọc</button>
      </div>
      {cfg.admin ? <div className="mb-3 grid gap-2 sm:flex sm:flex-wrap sm:items-center"><span className="text-[13px] font-semibold text-slate-600">Học viên:</span><StudentPicker students={cfg.students} value={stuId} onChange={setStuId} className="w-full sm:w-[380px]" />{stuSel ? <span className="text-sm text-slate-600">{period.length} buổi trong kỳ. Kéo một buổi sang ngày giờ khác để đổi lịch.</span> : null}</div> : null}
      {cfg.student ? null : <HangFilter value={hangSel} onChange={setHangSel} options={hangOptions} className="mb-3" />}
      <div aria-label="Chú thích màu" className="mb-3 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-600">{KIND_LIST.slice(0, -1).map((k) => <span key={k.key} className="flex items-center gap-1.5"><i className={cn('block size-2.5 rounded-sm', k.dot)} />{k.label}</span>)}</div>
      {mobile ? (view === 'day' ? agendaDay(date) : mobileCal()) : view === 'month' ? monthGrid() : timeline()}
      <p className="mb-0 mt-3 text-xs text-slate-500">Lịch đã điểm danh được khóa đổi/hủy. Trên điện thoại, bấm buổi rồi sửa ngày/giờ thay cho kéo thả.</p>

      {dialog ? <EventDialog canMove={canMove} onMove={(e) => { setDialog(null); setMove({ id: e.id, day: '' }); }} refresh={() => router.refresh()} key={dialog.event?.id ?? `new-${dialog.day}-${dialog.time}`} cfg={cfg} event={dialog.event} seed={seed} busy={busy} send={send} onClose={() => setDialog(null)}
        onDelete={(e) => setConfirm({ parts: [`Hủy buổi ${e.class_name} ngày `, { hl: `${display(e.date)} ${e.start}–${e.end}` }, '? Học viên sẽ nhận thông báo hủy (app và Zalo nếu đang bật).'], yesLabel: 'Hủy và báo học viên', yes: () => { void send('delete', { id: String(e.id), revision: e.revision ?? '' }); }, quiet: { label: 'Hủy, không báo học viên', run: () => { void send('delete', { id: String(e.id), revision: e.revision ?? '', khong_bao: '1' }); } } })} /> : null}
      {book && panel ? <BookDialog key={`b-${book.day}-${book.time}`} p={panel} init={book} onClose={() => setBook(null)} /> : null}
      {move && panel ? <MoveDialog key={`m-${move.id}-${move.day}`} p={panel} id={move.id} day={move.day} onClose={() => setMove(null)} /> : null}
      {cfg.student && panel ? <MyRequests p={panel} /> : null}
      <dialog ref={confirmRef} onClose={() => setConfirm(null)} className="w-[min(460px,calc(100vw-24px))] rounded-xl border-0 p-5 shadow-2xl backdrop:bg-slate-900/50">
        <h2 className="mb-2 mt-0 text-base font-bold">Xác nhận thay đổi lịch</h2>
        <p className="mb-4 mt-0 text-sm">{confirm?.parts.map((p, i) => (typeof p === 'string' ? p : <mark key={i} className="rounded bg-amber-200 px-1 font-semibold">{p.hl}</mark>))}</p>
        <div className="flex flex-wrap gap-2">{confirm?.alt ? <Button onClick={() => { const y = confirm?.alt?.run; confirmRef.current?.close(); y?.(); }}>{confirm.alt.label}</Button> : null}<Button variant={confirm?.alt ? 'secondary' : 'primary'} onClick={() => { const y = confirm?.yes; confirmRef.current?.close(); y?.(); }}>{confirm?.yesLabel ?? 'Đồng ý'}</Button>{confirm?.quiet ? <Button variant="secondary" onClick={() => { const y = confirm?.quiet?.run; confirmRef.current?.close(); y?.(); }}>{confirm.quiet.label}</Button> : null}<Button variant="secondary" onClick={() => confirmRef.current?.close()}>Không</Button></div>
      </dialog>
      <dialog ref={noticeRef} onClose={() => setNotice(null)} role="alertdialog" className="w-[min(480px,calc(100vw-24px))] rounded-xl border-0 p-5 shadow-2xl backdrop:bg-slate-900/50">
        <h2 className="mb-2 mt-0 text-base font-bold">Không thể thực hiện</h2><p className="mb-3 mt-0 whitespace-pre-line text-sm">{notice?.text}</p>
        {notice?.suggest?.slots?.length ? <div className="mb-3"><h3 className="mb-1 mt-0 text-sm font-bold">Khung giờ gần nhất còn trống ({notice.suggest.date ? display(notice.suggest.date) : ''}):</h3><div className="flex flex-wrap gap-2">{notice.suggest.slots.map((s) => <Button key={s.start} size="sm" variant="secondary" onClick={() => { const r = notice.retry; noticeRef.current?.close(); r?.({ gio_bat_dau: s.start, gio_ket_thuc: s.end }); }}>Dùng {s.start}–{s.end}</Button>)}</div></div> : null}
        {notice?.suggest?.teachers?.length ? <div className="mb-3"><h3 className="mb-1 mt-0 text-sm font-bold">Giáo viên rảnh đúng giờ này:</h3><div className="flex flex-wrap gap-2">{notice.suggest.teachers.map((t) => <Button key={t.id} size="sm" variant="secondary" onClick={() => { const r = notice.retry; noticeRef.current?.close(); r?.({ giao_vien_id: String(t.id) }); }}>Đổi sang {t.name}</Button>)}</div></div> : null}
        <Button onClick={() => noticeRef.current?.close()}>Đã hiểu</Button>
      </dialog>
    </section>
  );
}
