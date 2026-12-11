'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { dmy } from '@/lib/format';

interface Row { from: string; to: string; part: string; reason: string }
interface Affected { id: number; date: string; start: string; end: string; teacher: string; category: string; students: number }
const PARTS: [string, string][] = [['all', 'Cả ngày'], ['sang', 'Buổi sáng'], ['chieu', 'Buổi chiều'], ['toi', 'Buổi tối']];
const field = 'min-h-[38px] rounded-lg border border-slate-300 bg-white px-2 text-sm';

/** Lịch tắt xe theo ngày: xe chỉ không được xếp trong khoảng ngày (cả ngày hoặc một buổi) đã chọn, các ngày khác vẫn xếp bình thường. */
export function VehicleOffCard({ vehicleId }: { vehicleId: number }) {
  const [rows, setRows] = useState<Row[] | null>(null), [today, setToday] = useState(''), [plate, setPlate] = useState(''), [affected, setAffected] = useState<Affected[]>([]), [busy, setBusy] = useState(false), [msg, setMsg] = useState<{ t: string; bad?: boolean } | null>(null);

  const load = useCallback(async () => {
    const r = await fetch(`/api/vehicles/${vehicleId}/off`, { cache: 'no-store' }); if (!r.ok) return;
    const j = await r.json(); setRows(j.ranges); setToday(j.today); setPlate(j.plate); setAffected(j.affected ?? []);
  }, [vehicleId]);
  useEffect(() => { void load(); }, [load]);

  const set = (i: number, k: keyof Row, v: string) => setRows((rs) => (rs ?? []).map((r, j) => (j === i ? { ...r, [k]: v, ...(k === 'from' && r.to < v ? { to: v } : {}) } : r)));
  async function save() {
    setBusy(true); setMsg(null);
    const r = await fetch(`/api/vehicles/${vehicleId}/off`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ranges: rows ?? [] }) }), j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setMsg({ t: j.message || 'Chưa lưu được.', bad: true }); return; }
    setRows(j.ranges); setAffected(j.affected ?? []); setMsg({ t: 'Đã lưu lịch tắt xe.' });
  }
  if (rows === null) return null;
  return (
    <Card className="mt-4">
      <h2 className="mb-1 mt-0 text-[17px] font-bold text-slate-800">Lịch tắt xe {plate}</h2>
      <p className="mb-3 mt-0 text-[13px] text-slate-500">Xe chỉ <strong>không được xếp</strong> trong khoảng ngày bên dưới (cả ngày hoặc một buổi); các ngày khác vẫn xếp bình thường. Áp dụng cho mọi cách xếp: học viên đăng ký qua link, người sắp lịch xếp tay, xếp trọn gói, đổi xe khi duyệt.</p>
      {rows.length ? (
        <div className="grid gap-2">
          {rows.map((r, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2">
              <label className="flex items-center gap-1 text-[13px]">Từ<input type="date" value={r.from} onChange={(e) => set(i, 'from', e.target.value)} className={field} /></label>
              <label className="flex items-center gap-1 text-[13px]">đến<input type="date" value={r.to} min={r.from} onChange={(e) => set(i, 'to', e.target.value)} className={field} /></label>
              <select value={r.part} onChange={(e) => set(i, 'part', e.target.value)} aria-label="Buổi" className={field}>{PARTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
              <input value={r.reason} onChange={(e) => set(i, 'reason', e.target.value)} placeholder="Lý do (xe hỏng, bảo dưỡng, thi…)" maxLength={200} className={`${field} min-w-[180px] flex-1`} />
              <button type="button" aria-label="Xóa dòng" className="px-2 text-slate-500 hover:text-red-700" onClick={() => setRows((rs) => (rs ?? []).filter((_, j) => j !== i))}>✕</button>
            </div>
          ))}
        </div>
      ) : <p className="m-0 text-sm text-slate-500">Chưa có lịch tắt nào.</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={() => setRows((rs) => [...(rs ?? []), { from: today, to: today, part: 'all', reason: '' }])}>+ Thêm lịch tắt</Button>
        <Button size="sm" onClick={save} disabled={busy}>{busy ? 'Đang lưu…' : 'Lưu lịch tắt'}</Button>
      </div>
      {msg ? <div role="status" className={`mt-3 rounded-lg border p-2.5 text-sm ${msg.bad ? 'border-red-200 bg-red-50 text-red-800' : 'border-emerald-200 bg-emerald-50 text-emerald-900'}`}>{msg.t}</div> : null}
      {affected.length ? (
        <div role="alert" className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-sm text-amber-900">
          <strong>{affected.length} buổi đã xếp xe này nằm trong lịch tắt</strong>: hệ thống không tự dời, hãy đổi xe cho các buổi sau (trang Lịch học, hoặc mục "Vừa tự xếp" ở Đăng ký lịch học):
          <ul className="m-0 mt-1 list-disc space-y-0.5 pl-5">{affected.map((a) => <li key={a.id}>{dmy(a.date)} · {a.start}–{a.end}{a.teacher ? ` · ${a.teacher}` : ''}{a.students ? ` · ${a.students} học viên` : ''}</li>)}</ul>
        </div>
      ) : null}
    </Card>
  );
}
