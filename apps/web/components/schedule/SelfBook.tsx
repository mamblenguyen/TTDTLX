'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { selfBookAction } from '@/app/admin/(shell)/lich-ca-nhan/actions';
import { Button } from '@/components/ui/Button';
import { Tag } from '@/components/ui/Badge';
import { cn } from '@/components/ui/cn';

export interface Panel {
  today: string; until: string; error?: string; lead_hours: number; default_duration: number; durations: number[]; busy: Record<string, string[]>;
  items: Record<string, { label: string; name: string; note: string; status: 'open' | 'full' | 'done' | 'locked'; stats?: { need: string; done: string; queued: string; left: string; unit: string; min?: string } }>; moves: Record<string, { label: string; date: string }>;
  mine: { id: number; kind: string; status: string; statusLabel: string; content?: string; adminNote?: string; to: { ngay: string; gio_bat_dau: string; gio_ket_thuc: string }; toTeacher: string; toVehicle: string; from?: { ngay: string; gio_bat_dau: string } }[];
}
interface Slot { teacher: number; teacher_name: string; vehicle: number; vehicle_name: string; date: string; start: string; end: string }
interface SlotData { teachers: { id: number; name: string }[]; rows: { start: string; end: string; cells: Record<string, { ok: boolean; vehicle?: number; vehicle_name?: string; night?: boolean; group?: boolean; seats?: number; reason?: string }> }[]; slots?: unknown[]; message?: string }
const OFF: Record<string, string> = { full: 'đã xếp đủ', done: 'đã học đủ', locked: 'chưa đến lượt' };
const fmt = (d: string) => d.split('-').reverse().join('/');
const dur = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} giờ${m % 60 ? ` ${m % 60} phút` : ''}` : `${m} phút`);
const inp = 'min-h-[40px] rounded-lg border border-slate-300 bg-white px-2.5 text-sm';
const toM = (t: string) => { const m = /^(\d{2}):(\d{2})$/.exec(t || ''); return m ? +m[1] * 60 + +m[2] : -1; };

/** Màu ô không chọn được: vàng = không dạy, đỏ = nghỉ, xám = bận/khác. Lý do đầy đủ hiện khi rê chuột. */
const isOff = (r?: string) => /^(Nghỉ|Tạm ngưng)/.test(r ?? '');
const isNoTeach = (r?: string) => /^(Không dạy|Hết hạn|Ngoài)/.test(r ?? '');
const reasonTone = (r?: string) => (isOff(r) ? 'bg-red-100 text-red-700' : isNoTeach(r) ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-500');
const reasonShort = (r?: string) => (isOff(r) ? 'Nghỉ' : isNoTeach(r) ? 'Không dạy' : r === 'Bạn đã có lịch' ? 'Bạn bận' : r === 'GV có lịch dạy' ? 'Có lịch' : r || '—');
/** Bảng giờ trống theo giáo viên (dùng cho cả đăng ký và đổi giờ). */
function SlotTable({ data, day, hint, busy, picked, onPick }: { data: SlotData; day: string; hint?: string; busy: string[] | undefined; picked: Slot | null; onPick: (s: Slot) => void }) {
  const want = hint ? toM(hint) : -1;
  return (
    <div aria-live="polite">
      <h4 className="mb-1 mt-3 text-sm font-bold">Giờ còn trống ngày {fmt(day)}</h4>
      {busy?.length ? <p className="my-1 text-[13px] text-amber-800">Bạn đã có: {busy.join('; ')}</p> : null}
      {!data.teachers?.length || !data.rows?.length ? <p className="text-sm text-slate-500">{data.message || 'Không còn khung giờ trống.'}</p> : (
        <div className="max-h-[420px] overflow-y-auto rounded-lg border border-slate-200">
          <table className="w-full table-fixed border-collapse text-sm">
            <thead className="sticky top-0 bg-slate-50 text-xs"><tr><th className="w-24 px-2 py-2 text-left">Giờ</th>{data.teachers.map((t) => <th key={t.id} className="break-words px-1 py-2 font-semibold leading-tight">{t.name}</th>)}</tr></thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.start} className={cn('border-t border-slate-100', want >= 0 && toM(r.start) <= want && want < toM(r.end) && 'bg-amber-50')}>
                  <td className="whitespace-nowrap px-2 py-1.5 font-semibold">{r.start}–{r.end}</td>
                  {data.teachers.map((t) => {
                    const c = r.cells?.[t.id] ?? { ok: false, reason: '' }, s: Slot | null = c.ok ? { teacher: t.id, teacher_name: t.name, vehicle: c.vehicle!, vehicle_name: c.vehicle_name!, date: day, start: r.start, end: r.end } : null;
                    return <td key={t.id} title={!c.ok && c.reason ? c.reason : undefined} className={cn('px-1 py-1 text-center', !c.ok && 'text-[11px] font-semibold', !c.ok && reasonTone(c.reason))}>{s ? <button type="button" onClick={() => onPick(s)} aria-label={`Chọn ${r.start} đến ${r.end}, giáo viên ${t.name}`} className={cn('min-h-[34px] w-full rounded-md border px-2 text-xs font-semibold', picked && picked.teacher === s.teacher && picked.start === s.start ? 'border-brand bg-brand text-white' : c.group ? 'border-blue-300 bg-blue-50 text-blue-900' : 'border-emerald-300 bg-emerald-50 text-emerald-900')}>{c.group ? `Ghép nhóm · còn ${c.seats} chỗ` : c.night ? 'Trống · tối' : 'Trống'}</button> : reasonShort(c.reason)}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
const slotStr = (s: Slot) => [s.teacher, s.vehicle, s.date, s.start, s.end].join('|');

/** Tiến độ một nội dung: Cần (sân thô: bắt buộc / tối đa) / Đã học / Đã xếp và ô nổi bật "còn đăng ký thêm được". */
function Stats({ s, off }: { s: { need: string; done: string; queued: string; left: string; unit: string; min?: string }; off: boolean }) {
  const chip = (k: string, v: string, tone: string) => <span className={cn('inline-flex items-baseline gap-1 rounded-lg border px-2 py-1 text-[13px]', tone)}>{k}<b className="text-[15px] tabular-nums">{v}</b></span>;
  const none = Number(s.left.replace(',', '.')) <= 0;
  return (
    <span className={cn('mt-1.5 flex flex-wrap items-center gap-1.5', off && 'opacity-80')}>
      {chip(s.min ? 'Bắt buộc' : 'Cần', `${s.min || s.need} ${s.unit}`, 'border-slate-200 bg-slate-50 text-slate-700')}
      {chip('Đã học', s.done, 'border-emerald-200 bg-emerald-50 text-emerald-800')}
      {chip('Đã xếp', s.queued, 'border-blue-200 bg-blue-50 text-blue-800')}
      <span className={cn('inline-flex items-baseline gap-1.5 rounded-lg px-2.5 py-1 text-[13px] font-semibold', none ? 'bg-slate-200 text-slate-600' : 'bg-brand text-white')}>{none ? 'Đã đủ, không đăng ký thêm' : 'Còn đăng ký thêm được'}{none ? null : <b className="text-[17px] tabular-nums">{s.left} {s.unit}</b>}</span>
      {s.min ? <small className="text-slate-500">(học được tối đa {s.need} {s.unit})</small> : null}
    </span>
  );
}

/** Đặt giờ học thực hành: chọn nội dung, ngày, thời lượng → bảng giờ trống → gửi đề nghị (giáo viên rồi quản lý duyệt). */
export function BookDialog({ p, init, onClose }: { p: Panel; init: { day: string; time: string }; onClose: () => void }) {
  const router = useRouter(), ref = useRef<HTMLDialogElement>(null), open = Object.entries(p.items).filter(([, i]) => i.status === 'open');
  const [cat, setCat] = useState(open[0]?.[0] ?? ''), [day, setDay] = useState(init.day), [d, setD] = useState(p.default_duration), [data, setData] = useState<SlotData | null>(null), [picked, setPicked] = useState<Slot | null>(null), [reason, setReason] = useState(''), [msg, setMsg] = useState<{ t: string; k?: 'ok' | 'error' }>({ t: '' }), [busy, setBusy] = useState(false);
  const days = Math.round((Date.parse(p.until) - Date.parse(p.today)) / 86400000), ok = !!day && day >= p.today && day <= p.until;
  useEffect(() => { ref.current?.showModal(); }, []);
  useEffect(() => {
    setPicked(null); setData(null);
    if (!cat || !day) return;
    if (!ok) return setMsg({ t: `Chỉ đặt được từ ${fmt(p.today)} đến ${fmt(p.until)}.`, k: 'error' });
    let live = true; setMsg({ t: 'Đang tìm khung giờ trống...' });
    selfBookAction('slots', { date: day, duration: d, cat }).then((r) => { if (!live) return; if (r.ok) { setMsg({ t: '' }); setData(r.data); } else setMsg({ t: r.message, k: 'error' }); });
    return () => { live = false; };
  }, [cat, day, d]); // eslint-disable-line react-hooks/exhaustive-deps
  const send = async (e: React.FormEvent) => {
    e.preventDefault(); if (!picked || busy) return; setBusy(true); setMsg({ t: 'Đang gửi đề nghị...' });
    const r = await selfBookAction('book', { cat, slot: slotStr(picked), reason });
    setBusy(false);
    if (r.ok) { setMsg({ t: 'Đã gửi đề nghị. Giáo viên rồi quản lý sẽ duyệt, bạn sẽ nhận thông báo.', k: 'ok' }); setTimeout(() => { ref.current?.close(); router.refresh(); }, 1200); } else { setMsg({ t: r.message, k: 'error' }); setPicked(null); }
  };
  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="sb-title" className="w-[min(1500px,calc(100vw-16px))] max-h-[94vh] overflow-auto rounded-xl border-0 p-0 shadow-2xl backdrop:bg-slate-900/50">
      <div className="p-4">
        <div className="mb-2 flex items-center justify-between"><h2 id="sb-title" className="m-0 text-lg font-bold">Đăng ký giờ học thực hành</h2><button type="button" onClick={() => ref.current?.close()} aria-label="Đóng" className="text-2xl leading-none text-slate-500">×</button></div>
        {p.error ? <p role="status" className="text-sm">{p.error}</p> : !Object.keys(p.items).length ? <p role="status" className="text-sm">Chương trình học của bạn không có nội dung thực hành tự đặt giờ.</p> : (
          <>
            <p className="mb-3 mt-0 text-[13px] text-slate-500">Chọn nội dung cần học và giờ còn trống. Đề nghị sẽ được giáo viên rồi quản lý duyệt; lịch chính thức chỉ có sau khi quản lý duyệt.</p>
            <fieldset className="m-0 mb-3 rounded-lg border border-slate-200 px-3 pb-2"><legend className="px-1 text-[13px] font-bold text-slate-700">Nội dung muốn học</legend>
              {Object.entries(p.items).map(([k, i]) => <label key={k} className="flex items-start gap-2 py-1 text-sm"><input type="radio" name="sb-cat" disabled={i.status !== 'open'} checked={cat === k} onChange={() => setCat(k)} className="mt-1 accent-brand" /><span className="min-w-0 flex-1"><strong className="text-[15px]">{i.label}</strong>{i.stats ? <Stats s={i.stats} off={i.status !== 'open'} /> : <small className="block text-slate-500">{i.note}</small>}{i.status === 'open' ? null : <small className="mt-1 block rounded-md bg-amber-50 px-2 py-1 text-[12.5px] text-amber-900">{i.stats ? i.note.split(' — Tiến độ:')[0] : OFF[i.status]}</small>}</span></label>)}
            </fieldset>
            {open.length ? (
              <>
                <div className="flex flex-wrap gap-4"><label className="text-sm font-bold text-slate-700">Ngày<input type="date" min={p.today} max={p.until} value={day} onChange={(e) => setDay(e.target.value)} className={cn(inp, 'mt-1 block font-normal')} /></label>
                  <label className="text-sm font-bold text-slate-700">Thời lượng<select value={d} onChange={(e) => setD(+e.target.value)} className={cn(inp, 'mt-1 block font-normal')}>{p.durations.map((m) => <option key={m} value={m}>{dur(m)}</option>)}</select></label></div>
                <p className="mb-0 mt-2 text-xs text-slate-500">Đặt trước giờ học ít nhất {p.lead_hours} giờ, trong {days} ngày tới.</p>
                {data && ok ? <SlotTable data={data} day={day} hint={init.time} busy={p.busy[day]} picked={picked} onPick={setPicked} /> : null}
                {picked ? (
                  <form onSubmit={send} className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <p className="mt-0 text-sm font-semibold">{p.items[cat]?.name} · {fmt(picked.date)} · {picked.start}–{picked.end} · GV {picked.teacher_name} · Xe {picked.vehicle_name}</p>
                    <label className="text-[13px] font-bold text-slate-700">Ghi chú cho giáo viên (không bắt buộc)<textarea rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal" /></label>
                    <div className="mt-2 flex gap-2"><Button type="submit" disabled={busy}>Gửi đề nghị</Button><Button variant="secondary" onClick={() => setPicked(null)}>Chọn lại</Button></div>
                  </form>
                ) : null}
              </>
            ) : null}
          </>
        )}
        <p role="status" aria-live="polite" className={cn('mb-0 mt-3 min-h-[20px] text-sm', msg.k === 'error' && 'text-danger', msg.k === 'ok' && 'text-emerald-700')}>{msg.t}</p>
      </div>
    </dialog>
  );
}

/** Đổi giờ một buổi thực hành sắp tới (giữ nguyên thời lượng); lịch cũ giữ cho đến khi giáo viên và quản lý duyệt. */
export function MoveDialog({ p, id, day: d0, onClose }: { p: Panel; id: number; day: string; onClose: () => void }) {
  const router = useRouter(), ref = useRef<HTMLDialogElement>(null), m = p.moves[String(id)];
  const [day, setDay] = useState(d0 || (m && m.date >= p.today ? m.date : p.today)), [data, setData] = useState<SlotData | null>(null), [picked, setPicked] = useState<Slot | null>(null), [reason, setReason] = useState(''), [msg, setMsg] = useState<{ t: string; k?: 'ok' | 'error' }>({ t: '' }), [busy, setBusy] = useState(false);
  useEffect(() => { ref.current?.showModal(); }, []);
  useEffect(() => {
    setPicked(null); setData(null); if (!day) return;
    if (day < p.today || day > p.until) return setMsg({ t: `Chỉ đổi được từ ${fmt(p.today)} đến ${fmt(p.until)}.`, k: 'error' });
    let live = true; setMsg({ t: 'Đang tìm khung giờ trống...' });
    selfBookAction('move_slots', { date: day, source: id }).then((r) => { if (!live) return; if (r.ok) { setMsg({ t: '' }); setData(r.data); } else setMsg({ t: r.message, k: 'error' }); });
    return () => { live = false; };
  }, [day, id]); // eslint-disable-line react-hooks/exhaustive-deps
  const send = async (e: React.FormEvent) => {
    e.preventDefault(); if (!picked || busy) return; setBusy(true); setMsg({ t: 'Đang gửi đề nghị...' });
    const r = await selfBookAction('move', { source: id, slot: slotStr(picked), reason }); setBusy(false);
    if (r.ok) { setMsg({ t: 'Đã gửi đề nghị đổi giờ. Giáo viên rồi quản lý sẽ duyệt, lịch cũ được giữ cho đến khi duyệt xong.', k: 'ok' }); setTimeout(() => { ref.current?.close(); router.refresh(); }, 1400); } else { setMsg({ t: r.message, k: 'error' }); setPicked(null); }
  };
  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="sbm-title" className="w-[min(1500px,calc(100vw-16px))] max-h-[94vh] overflow-auto rounded-xl border-0 p-0 shadow-2xl backdrop:bg-slate-900/50">
      <div className="p-4">
        <div className="mb-2 flex items-center justify-between"><h2 id="sbm-title" className="m-0 text-lg font-bold">Đổi giờ học</h2><button type="button" onClick={() => ref.current?.close()} aria-label="Đóng" className="text-2xl leading-none text-slate-500">×</button></div>
        <p className="my-1 text-sm">Buổi hiện tại: <strong>{m?.label}</strong></p>
        <p className="mb-3 mt-0 text-[13px] text-slate-500">Chọn ngày và giờ mới còn trống (giữ nguyên thời lượng buổi). Lịch cũ được giữ cho đến khi giáo viên rồi quản lý duyệt.</p>
        <label className="text-sm font-bold text-slate-700">Ngày mới<input type="date" min={p.today} max={p.until} value={day} onChange={(e) => setDay(e.target.value)} className={cn(inp, 'mt-1 block font-normal')} /></label>
        {data ? <SlotTable data={data} day={day} busy={p.busy[day]} picked={picked} onPick={setPicked} /> : null}
        {picked ? (
          <form onSubmit={send} className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
            <p className="mt-0 text-sm font-semibold">Đổi sang {fmt(picked.date)} · {picked.start}–{picked.end} · GV {picked.teacher_name} · Xe {picked.vehicle_name}</p>
            <label className="text-[13px] font-bold text-slate-700">Lý do đổi (không bắt buộc)<textarea rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal" /></label>
            <div className="mt-2 flex gap-2"><Button type="submit" disabled={busy}>Gửi đề nghị đổi giờ</Button><Button variant="secondary" onClick={() => setPicked(null)}>Chọn lại</Button></div>
          </form>
        ) : null}
        <p role="status" aria-live="polite" className={cn('mb-0 mt-3 min-h-[20px] text-sm', msg.k === 'error' && 'text-danger', msg.k === 'ok' && 'text-emerald-700')}>{msg.t}</p>
      </div>
    </dialog>
  );
}

/** Danh sách đề nghị đặt giờ / đổi giờ của tôi, có nút rút đề nghị đang chờ. */
export function MyRequests({ p }: { p: Panel }) {
  const router = useRouter(), [msg, setMsg] = useState(''), [busy, setBusy] = useState(false), open = Object.values(p.items).some((i) => i.status === 'open'), hasMoves = Object.keys(p.moves).length > 0;
  const withdraw = async (id: number) => { if (busy) return; setBusy(true); const r = await selfBookAction('withdraw', { id }); setBusy(false); setMsg(r.ok ? 'Đã rút đề nghị.' : r.message); if (r.ok) router.refresh(); };
  return (
    <details open={p.mine.length > 0} className="mt-5 rounded-xl border border-slate-200 bg-white">
      <summary className="cursor-pointer px-4 py-3 font-bold text-slate-800">Đề nghị đặt giờ và đổi giờ của tôi{p.mine.length ? ` (${p.mine.length})` : ''}</summary>
      <div className="px-4 pb-4 text-sm">
        <p className="mt-0 text-[13px] text-slate-500">{open ? 'Bấm vào ngày trên lịch (chế độ Tháng) hoặc ô giờ (chế độ Tuần/Ngày) để đăng ký giờ học thực hành. Bấm vào buổi thực hành sắp tới rồi chọn Đổi giờ học để đổi giờ.' : `Hiện chưa có nội dung thực hành nào đặt giờ được.${hasMoves ? ' Bấm vào buổi thực hành sắp tới trên lịch rồi chọn Đổi giờ học để đổi giờ.' : ''}`}</p>
        <ul className="m-0 list-none p-0">
          {p.mine.map((m) => {
            const to = `${fmt(m.to.ngay)} · ${m.to.gio_bat_dau}–${m.to.gio_ket_thuc} · GV ${m.toTeacher} · Xe ${m.toVehicle}`;
            return (
              <li key={m.id} className="flex flex-wrap items-center gap-2 border-t border-slate-100 py-2"><span>#{m.id} · {m.kind === 'move' ? `Đổi giờ: ${m.from?.ngay} ${m.from?.gio_bat_dau} → ${to}` : `${m.content} · ${to}`}</span>
                <Tag tone={m.status === 'approved' ? 'ok' : m.status === 'pending' ? 'neutral' : 'bad'}>{m.statusLabel}</Tag>
                {m.status === 'infeasible' ? <small className="text-slate-500">Khung giờ không còn khả dụng, hãy chọn lại.</small> : null}{m.status === 'rejected' && m.adminNote ? <small className="text-slate-500">Lý do: {m.adminNote}</small> : null}
                {m.status === 'pending' ? <Button size="sm" variant="secondary" disabled={busy} onClick={() => withdraw(m.id)}>Rút đề nghị</Button> : null}</li>
            );
          })}
        </ul>
        <p role="status" aria-live="polite" className="mb-0 mt-2 min-h-[18px] text-slate-600">{msg}</p>
      </div>
    </details>
  );
}
