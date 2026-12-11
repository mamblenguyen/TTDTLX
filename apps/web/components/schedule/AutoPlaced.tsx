'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { dmy } from '@/lib/format';

interface Item { id: number; studentName: string; cancelled: boolean; date: string; start: string; end: string; teacherId: number | null; teacherName: string; vehicleId: number | null; vehicle: string; members: number; locked: boolean }
interface Opt { id: number; name: string; ok: boolean; why: string }
interface Opts { current: { teacher: number | null; vehicle: number | null }; teachers: Opt[]; vehicles: Opt[] }
const WD = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const sel = 'mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm font-normal';

/** "Vừa tự xếp": các buổi sân thô hệ thống đã tự xếp cho học viên qua link (công tắc "tự xếp luôn"); người sắp lịch / quản trị xem lại, đổi thầy-xe hoặc hủy. */
export function AutoPlaced() {
  const [items, setItems] = useState<Item[] | null>(null), [open, setOpen] = useState(0), [opts, setOpts] = useState<Opts | null>(null), [pick, setPick] = useState<{ t: number; v: number }>({ t: 0, v: 0 });
  const [msg, setMsg] = useState<{ t: string; bad?: boolean } | null>(null), [busy, setBusy] = useState(false), [confirm, setConfirm] = useState(0);

  const load = useCallback(async () => {
    try { const r = await fetch('/api/booking/auto', { cache: 'no-store' }); setItems(r.ok ? await r.json() : []); } catch { setItems([]); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function edit(it: Item) {
    if (open === it.id) { setOpen(0); return; }
    setOpen(it.id); setOpts(null); setConfirm(0);
    const r = await fetch(`/api/booking/auto/${it.id}/options`, { cache: 'no-store' }), j = await r.json().catch(() => ({}));
    if (r.ok) { setOpts(j); setPick({ t: j.current.teacher ?? 0, v: j.current.vehicle ?? 0 }); } else { setOpen(0); setMsg({ t: j.message || 'Không tải được danh sách.', bad: true }); }
  }
  async function call(path: string, body?: object) {
    setBusy(true); setMsg(null);
    const r = await fetch(`/api/booking/auto/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) }), j = await r.json().catch(() => ({}));
    setBusy(false);
    setMsg({ t: r.ok ? 'Đã lưu và báo học viên.' : j.message || 'Chưa thực hiện được.', bad: !r.ok });
    if (r.ok) { setOpen(0); setConfirm(0); await load(); }
  }

  if (!items?.length) return null;
  const opt = (l: Opt[], cur: number | null) => l.map((x) => <option key={x.id} value={x.id} disabled={!x.ok && x.id !== cur} title={x.why}>{x.name}{x.id === cur ? ' (hiện tại)' : x.ok ? '' : ' — trùng/không đủ điều kiện'}</option>);
  return (
    <Card className="mb-5">
      <h2 className="mb-1 mt-0 text-[17px] font-bold text-slate-800">Vừa tự xếp ({items.length}) <span className="text-xs font-normal text-slate-500">buổi sân thô hệ thống đã xếp cho học viên qua link</span></h2>
      <p className="mb-3 mt-0 text-[13px] text-slate-500">Các buổi này đã là lịch chính thức. Thấy chưa hợp lý thì đổi thầy / xe hoặc hủy; học viên và thầy được báo lại.</p>
      {msg ? <div role="status" className={`mb-3 rounded-lg border p-2.5 text-sm ${msg.bad ? 'border-red-200 bg-red-50 text-red-800' : 'border-emerald-200 bg-emerald-50 text-emerald-900'}`}>{msg.t}</div> : null}
      <ul className="m-0 list-none space-y-2 p-0">
        {items.map((it) => (
          <li key={it.id} className={`rounded-lg border p-3 text-sm ${it.cancelled ? 'border-slate-200 bg-slate-50 text-slate-400' : 'border-slate-200 bg-white'}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div><strong>{it.studentName}</strong> · {WD[new Date(`${it.date}T12:00:00Z`).getUTCDay()]} {dmy(it.date).slice(0, 5)} · {it.start}–{it.end}
                <div className="text-[13px] text-slate-600">{it.cancelled ? 'Buổi đã hủy' : `Thầy ${it.teacherName.replace(/^Thầy\s+/i, '')} · Xe ${it.vehicle}${it.members > 1 ? ` · buổi ghép ${it.members} học viên` : ''}`}</div></div>
              {!it.cancelled && !it.locked ? <div className="flex gap-2"><Button size="sm" variant="secondary" onClick={() => void edit(it)}>{open === it.id ? 'Đóng' : 'Đổi thầy / xe'}</Button>
                {confirm === it.id ? <Button size="sm" variant="danger" disabled={busy} onClick={() => void call(`${it.id}/cancel`)}>Xác nhận hủy buổi</Button> : <Button size="sm" variant="danger" onClick={() => { setConfirm(it.id); setOpen(0); }}>Hủy buổi</Button>}</div> : it.locked && !it.cancelled ? <span className="text-xs text-slate-500">Đã diễn ra</span> : null}
            </div>
            {open === it.id ? (
              <div className="mt-3 grid gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-2">
                {opts ? (<>
                  <label className="text-[13px] font-bold text-slate-700">Giáo viên<select value={pick.t} onChange={(e) => setPick({ ...pick, t: +e.target.value })} className={sel}>{opt(opts.teachers, opts.current.teacher)}</select></label>
                  <label className="text-[13px] font-bold text-slate-700">Xe<select value={pick.v} onChange={(e) => setPick({ ...pick, v: +e.target.value })} className={sel}>{opt(opts.vehicles, opts.current.vehicle)}</select></label>
                  <div className="flex gap-2 sm:col-span-2"><Button size="sm" disabled={busy} onClick={() => void call(`${it.id}/change`, { teacherId: pick.t, vehicleId: pick.v })}>{busy ? 'Đang lưu…' : 'Lưu thay đổi'}</Button></div>
                </>) : <p className="m-0 text-slate-500 sm:col-span-2">Đang tải…</p>}
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </Card>
  );
}
