'use client';

import { useState } from 'react';
import { cn } from '@/components/ui/cn';
import { dmy } from '@/lib/format';
import { VeZaloOa } from '@/components/ui/VeZaloOa';

interface Req { id: number; kind: string; kindLabel: string; label: string; date: string; address: string; extra: number; dat: { sessionId: number; date: string; start: string; end: string; teacher: string; plate: string } | null }
export interface GhepRuocInfo { /** Link Zalo OA để tự quay về khi mọi buổi đã có xe; null = không chuyển. */ zalo_oa_ve?: string | null; name: string; address: string; province?: string; requests: Req[] }
interface Cand { sessionId: number; date: string; sameDay: boolean; start: string; end: string; newEnd: string; teacher: string; plate: string; pickupAt: string; arriveAt: string; learnAt: string; students: number; ok: boolean; reasons: string[] }
const btn = 'rounded-lg border px-3 py-1.5 text-sm', off = 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50', on = 'border-brand bg-brand text-white';

/** Trang ghép rước: học viên ở tỉnh chọn buổi DAT có sẵn để đi cùng; chọn xong hệ thống ghép luôn và báo thầy. */
export function GhepRuocPicker({ token, info }: { token: string; info: GhepRuocInfo }) {
  const api = `/api/ghep-ruoc-public/${encodeURIComponent(token)}`;
  const [reqs, setReqs] = useState(info.requests), [open, setOpen] = useState(0), [cands, setCands] = useState<Cand[]>([]), [loading, setLoading] = useState(false);
  const [addr, setAddr] = useState(info.address), [msg, setMsg] = useState<{ t: string; bad?: boolean } | null>(null), [busy, setBusy] = useState(0), [xong, setXong] = useState(false);

  async function reload() { const r = await fetch(api, { cache: 'no-store' }), j = await r.json().catch(() => null); if (r.ok && j?.requests) setReqs(j.requests); }
  async function show(id: number) {
    if (open === id) { setOpen(0); return; }
    setOpen(id); setCands([]); setMsg(null); setLoading(true);
    const r = await fetch(`${api}/${id}/candidates`, { cache: 'no-store' }), j = await r.json().catch(() => ({}));
    setLoading(false);
    if (!r.ok) { setMsg({ t: j.message || 'Chưa lấy được danh sách buổi DAT.', bad: true }); return; }
    setCands(j.items ?? []);
  }
  async function choose(req: Req, c: Cand) {
    if (!addr.trim()) { setMsg({ t: 'Bạn cần nhập điểm đón (địa chỉ) để thầy biết đón ở đâu.', bad: true }); return; }
    setBusy(c.sessionId); setMsg(null);
    const r = await fetch(`${api}/chon`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ requestId: req.id, datSessionId: c.sessionId, address: addr.trim() }) }), j = await r.json().catch(() => ({}));
    setBusy(0);
    if (!r.ok) { setMsg({ t: j.message || 'Chưa ghép được. Bạn chọn buổi khác nhé.', bad: true }); return; }
    setMsg({ t: j.message }); setOpen(0); setXong(reqs.every((x) => x.id === req.id || x.dat));   // còn buổi chưa ghép thì ở lại để chọn tiếp
    await reload();
  }

  return (
    <div className="text-sm">
      <p className="mt-0">Xin chào <strong>{info.name}</strong>. Bạn ở {info.province || 'tỉnh'}, trung tâm sẽ rước bạn đi học. Chọn một buổi DAT để đi cùng; chọn xong hệ thống ghép luôn và báo thầy.</p>
      <label className="mb-3 block text-[13px] font-bold text-slate-700">Điểm đón (địa chỉ để thầy đón)
        <input value={addr} onChange={(e) => setAddr(e.target.value)} placeholder="Số nhà, đường, phường/xã, huyện" className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal" />
      </label>
      {msg ? <div className={cn('mb-3 rounded-lg border p-2.5', msg.bad ? 'border-red-200 bg-red-50 text-red-800' : 'border-emerald-200 bg-emerald-50 text-emerald-900')}>{msg.t}{xong && !msg.bad && info.zalo_oa_ve ? <VeZaloOa url={info.zalo_oa_ve} /> : null}</div> : null}
      <ul className="m-0 list-none space-y-3 p-0">
        {reqs.map((r) => (
          <li key={r.id} className="rounded-xl border border-slate-200 p-3">
            <p className="m-0 font-semibold">{r.kindLabel} · {dmy(r.date)} <span className="font-normal text-slate-600">({r.label})</span></p>
            {r.dat ? (
              <p className="mb-0 mt-1 text-emerald-800">✓ Đã ghép: buổi DAT ngày {dmy(r.dat.date)} {r.dat.start}–{r.dat.end} · {r.dat.teacher}{r.dat.plate ? ` · Xe ${r.dat.plate}` : ''}{r.address ? ` · điểm đón: ${r.address}` : ''}</p>
            ) : (
              <>
                <p className="mb-2 mt-1 text-slate-600">Chưa ghép. Bấm để chọn buổi DAT đi cùng.</p>
                <button type="button" className={cn(btn, open === r.id ? on : off)} onClick={() => void show(r.id)}>{open === r.id ? 'Đóng danh sách' : 'Chọn buổi DAT'}</button>
                {open === r.id ? (
                  <div className="mt-2">
                    {loading ? <p className="m-0 text-slate-500">Đang tìm buổi DAT phù hợp…</p> : null}
                    {!loading && !cands.length ? <p className="m-0 text-amber-800">Hiện chưa có chuyến phù hợp. Trung tâm sẽ sắp xe và báo bạn qua Zalo.</p> : null}
                    <ul className="m-0 list-none space-y-2 p-0">
                      {cands.map((c) => (
                        <li key={c.sessionId} className={cn('rounded-lg border p-2.5', c.ok ? 'border-slate-200' : 'border-slate-100 bg-slate-50 text-slate-500')}>
                          <p className="m-0"><strong>{dmy(c.date)} {c.start}–{c.newEnd || c.end}</strong> · {c.teacher}{c.plate ? ` · Xe ${c.plate}` : ''}{c.students ? ` · ${c.students} học viên` : ''}</p>
                          {c.ok ? <p className="mb-1 mt-0.5 text-xs text-slate-600">{c.pickupAt ? `Thầy đón khoảng ${c.pickupAt}` : ''}{c.arriveAt ? ` · về tới trung tâm khoảng ${c.arriveAt}` : ''}{c.learnAt ? ` · giờ học ${c.learnAt}` : ''}</p> : <p className="mb-0 mt-0.5 text-xs">{c.reasons.join(' ')}</p>}
                          {c.ok ? <button type="button" className={cn(btn, on, 'mt-1')} disabled={busy === c.sessionId} onClick={() => void choose(r, c)}>{busy === c.sessionId ? 'Đang ghép…' : 'Ghép tôi vào buổi này'}</button> : null}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
