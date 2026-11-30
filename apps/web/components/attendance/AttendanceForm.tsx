'use client';

import { useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/Button';
import { cn } from '@/components/ui/cn';
import { adminUrl } from '@/lib/urls';

export interface AtMember { id: number; name: string; status?: string; hours?: number | string; km?: number | string; night?: number | string; result?: string; note?: string; photos: { id: number }[] }
export interface AtData {
  type: string; duration: number; maxHours: number; dat: boolean; individual: boolean; has: boolean; editable: boolean; maxPhotos: number; token: string; rosterRevision: string; revision: string;
  resultOptions: [string, string][]; members: AtMember[];
}
interface Offline { enqueue: (url: string, fd: FormData) => Promise<unknown> }
const offline = (): Offline | undefined => (window as unknown as { dtlxOffline?: Offline }).dtlxOffline;
const round = (v: number) => Math.round(v * 100) / 100, fmt = (v: number) => String(round(v)).replace('.', ',');
const box = 'min-h-[40px] rounded-lg border border-slate-300 bg-white px-2.5 text-sm';

function Step({ name, label, unit, value, onChange, disabled, max, step }: { name: string; label: string; unit: string; value: string; onChange: (v: string) => void; disabled: boolean; max?: number; step: number }) {
  const bump = (d: number) => { if (disabled) return; const v = Math.max(0, round((parseFloat(value) || 0) + d * step)); onChange(String(max && max > 0 ? Math.min(v, max) : v)); };
  return (
    <div>
      <span className="mb-1 block text-xs font-bold text-slate-500">{label}</span>
      <div className="flex items-center gap-1.5">
        <button type="button" disabled={disabled} onClick={() => bump(-1)} aria-label={`Giảm ${unit}`} className="size-10 rounded-lg border border-slate-300 bg-white text-lg font-bold disabled:opacity-40">−</button>
        <input type="number" inputMode="decimal" min={0} step="any" max={max && max > 0 ? max : undefined} name={name} value={value} readOnly={disabled} onChange={(e) => onChange(e.target.value)} aria-label={label} className={cn(box, 'w-20 text-center')} />
        <button type="button" disabled={disabled} onClick={() => bump(1)} aria-label={`Tăng ${unit}`} className="size-10 rounded-lg border border-slate-300 bg-white text-lg font-bold disabled:opacity-40">+</button>
        <span className="text-sm text-slate-500">{unit}</span>
      </div>
    </div>
  );
}

/** Điểm danh một buổi: Có mặt/Vắng, giờ & km (nút +/−), kết quả, báo cáo DAT kèm ảnh. Mất mạng thì lưu tạm mã hóa trên máy (qldt-offline.js) và tự gửi lại khi có mạng. */
export function AttendanceForm({ sid, d, practice }: { sid: number; d: AtData; practice: boolean }) {
  const router = useRouter(), ref = useRef<HTMLFormElement>(null), planned = d.duration || 0, limit = d.dat ? d.maxHours : d.duration;
  const init = (m: AtMember) => ({ vang: m.status === 'vang', hours: String(m.hours ?? ''), km: String(m.km ?? ''), night: String(m.night ?? ''), result: m.result ?? '', note: m.note ?? '' });
  const [st, setSt] = useState(() => Object.fromEntries(d.members.map((m) => [m.id, init(m)])));
  const [reason, setReason] = useState(''), [busy, setBusy] = useState(false), [note, setNote] = useState('');
  const set = (id: number, p: Partial<ReturnType<typeof init>>) => setSt((s) => ({ ...s, [id]: { ...s[id], ...p } }));
  const setAbsent = (id: number, vang: boolean) => set(id, vang ? { vang, hours: '', km: '', night: '', result: '' } : { vang, hours: d.members.length === 1 && planned > 0 ? String(planned) : st[id].hours });
  const tot = useMemo(() => {
    let present = 0, absent = 0, h = 0, km = 0, bad = false;
    for (const m of d.members) { const s = st[m.id]; if (s.vang) { absent++; continue; } present++; const hv = parseFloat(s.hours) || 0; h += hv; km += parseFloat(s.km) || 0; if (limit > 0 && hv > limit + 0.001) bad = true; }
    if (practice && limit > 0 && h > limit + 0.001) bad = true;
    return { present, absent, h, km, bad };
  }, [st, d.members, limit, practice]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const form = ref.current!; if (!form.reportValidity()) return;
    const fd = new FormData(form), url = `/admin/lich-nghiep-vu?session_id=${sid}`;
    const queue = async () => {
      try { await offline()!.enqueue(url, fd); setNote('Chưa có mạng: điểm danh đã được lưu tạm trên máy và sẽ tự gửi khi có mạng trở lại. Bạn có thể rời trang.'); } catch { window.alert('Không lưu tạm được. Hãy thử lại khi có mạng.'); }
      setBusy(false);
    };
    setBusy(true);
    if (!navigator.onLine && offline()) return queue();
    try {
      const r = await fetch(url, { method: 'POST', body: fd, credentials: 'same-origin', redirect: 'follow' });
      const u = new URL(r.url);
      router.push(adminUrl('lich-nghiep-vu', { session_id: sid, msg: u.searchParams.get('msg') ?? 'Đã lưu.', type: u.searchParams.get('type') ?? 'success' }));
      router.refresh();
    } catch { if (offline()) await queue(); else { setBusy(false); window.alert('Không kết nối được máy chủ. Hãy kiểm tra mạng rồi thử lại.'); } }
  };
  const dis = !d.editable;
  return (
    <form ref={ref} onSubmit={submit} encType="multipart/form-data" className="pb-24">
      {note ? <div role="status" className="mb-3 rounded-lg bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900">{note}</div> : null}
      {d.dat ? <input type="hidden" name="is_dat" value="1" /> : null}
      <input type="hidden" name="operation_token" value={d.token} /><input type="hidden" name="business_action" value="attendance" />
      <input type="hidden" name="session_id" value={sid} /><input type="hidden" name="roster_revision" value={d.rosterRevision} /><input type="hidden" name="revision" value={d.revision} />
      <fieldset disabled={dis} className="m-0 min-w-0 border-0 p-0">
        {d.editable && d.members.length > 1 ? <div className="mb-3"><Button variant="secondary" size="sm" onClick={() => d.members.forEach((m) => { if (st[m.id].vang) setAbsent(m.id, false); })}>Đặt tất cả có mặt</Button></div> : null}
        <div className="grid gap-3" role="table" aria-label="Danh sách học viên">
          {d.members.map((m) => {
            const s = st[m.id], has = m.photos.length > 0;
            return (
              <div key={m.id} role="row" className={cn('rounded-xl border bg-white p-3.5', s.vang ? 'border-red-200 bg-red-50/40' : 'border-slate-200')}>
                <div className="mb-3 flex items-center gap-2.5"><span aria-hidden="true" className="grid size-9 place-items-center rounded-full bg-brand-soft font-bold text-brand">{([...(m.name.trim().split(/\s+/).pop() ?? '')][0] ?? '?').toUpperCase()}</span><span className="font-semibold text-slate-800">{m.name}</span></div>
                <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
                  <div role="radiogroup" aria-label={`Điểm danh ${m.name}`} className="flex gap-2">
                    {([['co_mat', 'Có mặt', false], ['vang', 'Vắng', true]] as const).map(([v, l, vg]) => (
                      <label key={v} className={cn('flex min-h-[44px] min-w-[84px] cursor-pointer items-center justify-center rounded-lg border px-3 text-sm font-semibold', s.vang === vg ? (vg ? 'border-red-500 bg-red-100 text-red-900' : 'border-emerald-600 bg-emerald-100 text-emerald-900') : 'border-slate-300 bg-white text-slate-600')}>
                        <input type="radio" className="sr-only" name={`attendance[${m.id}]`} value={v} checked={s.vang === vg} onChange={() => setAbsent(m.id, vg)} /><span>{l}</span>
                      </label>
                    ))}
                  </div>
                  <Step name={`hours[${m.id}]`} label="Giờ thực học" unit="giờ" value={s.hours} onChange={(v) => set(m.id, { hours: v })} disabled={s.vang} max={limit} step={0.5} />
                  {practice ? <Step name={`kms[${m.id}]`} label="Km thực hành" unit="km" value={s.km} onChange={(v) => set(m.id, { km: v })} disabled={s.vang} step={1} /> : null}
                </div>
                {d.individual ? (
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <label className="text-xs font-bold text-slate-500">Kết quả thực hành <b aria-hidden="true">*</b>
                      <select name={`ket_qua[${m.id}]`} value={s.result} required={!s.vang} disabled={s.vang} onChange={(e) => set(m.id, { result: e.target.value })} className={cn(box, 'mt-1 block w-full font-normal')}><option value="">— Chọn kết quả —</option>{d.resultOptions.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                    </label>
                    <label className="text-xs font-bold text-slate-500">Nhận xét<input name={`nhan_xet[${m.id}]`} maxLength={300} value={s.note} disabled={s.vang} onChange={(e) => set(m.id, { note: e.target.value })} placeholder="Nhận xét ngắn (không bắt buộc)" className={cn(box, 'mt-1 block w-full font-normal')} /></label>
                  </div>
                ) : null}
                {d.dat ? (
                  <div className="mt-3 grid gap-3 border-t border-slate-100 pt-3">
                    <label className="text-xs font-bold text-slate-500">Giờ chạy tối<input type="number" inputMode="decimal" min={0} step="any" name={`night[${m.id}]`} value={s.night} disabled={s.vang} onChange={(e) => set(m.id, { night: e.target.value })} placeholder="0" aria-label={`Giờ chạy tối của ${m.name}`} className={cn(box, 'mt-1 block w-32 font-normal')} /></label>
                    <div>
                      <span className="block text-xs font-bold text-slate-500">Ảnh phiên chạy DAT <b aria-hidden="true">*</b></span>
                      {has ? (
                        <div className="my-1.5 flex flex-wrap gap-2">
                          {m.photos.map((p, i) => (
                            <a key={p.id} href={adminUrl('tep-ho-so', { id: p.id })} target="_blank" rel="noopener noreferrer">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={adminUrl('tep-ho-so', { id: p.id, inline: 1 })} alt={`Ảnh phiên chạy ${i + 1} của ${m.name}`} loading="lazy" className="size-16 rounded-lg border border-slate-200 object-cover" />
                            </a>
                          ))}
                        </div>
                      ) : null}
                      {d.editable ? (
                        <>
                          <input type="file" name={`photos[${m.id}]`} accept="image/jpeg,image/png,image/webp" multiple required={!s.vang && !has} disabled={s.vang} aria-label={`Ảnh phiên chạy DAT của ${m.name}`} className="mt-1 block w-full text-sm" />
                          <small className="text-xs text-slate-500">Chụp màn hình thiết bị giám sát (thời gian phiên, quãng đường phiên). Chọn được nhiều ảnh, tối đa {d.maxPhotos}.</small>
                        </>
                      ) : !has ? <small className="text-xs text-slate-500">Chưa có ảnh.</small> : null}
                    </div>
                    <p className="m-0 text-xs text-slate-500">Giờ thực học theo phiên chạy thực tế, tối đa 8 giờ; dạy lố giờ đã xếp vẫn lưu được. Nếu phần lố đè lên buổi khác, người sắp lịch sẽ được báo.</p>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
        <label className="mt-4 block text-[13px] font-bold text-slate-700">{d.has ? 'Lý do điều chỉnh *' : 'Ghi chú (không bắt buộc)'}
          <textarea name="reason" rows={3} required={d.has} value={reason} onChange={(e) => setReason(e.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-[15px] font-normal" />
        </label>
      </fieldset>
      {d.editable ? (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white px-4 py-3 shadow-[0_-4px_16px_rgba(0,0,0,.08)] max-xl:bottom-[58px]">
          <div className="mx-auto flex max-w-[1100px] flex-wrap items-center justify-between gap-3">
            <div aria-live="polite" className={cn('text-sm', tot.bad && 'font-semibold text-danger')}>
              Có mặt <b>{tot.present}/{d.members.length}</b>
              {practice ? <> · Tổng giờ <b>{fmt(tot.h)}{planned > 0 ? (d.dat ? ` (đã xếp ${fmt(planned)})` : ` / ${fmt(planned)}`) : ''}</b> giờ · Tổng km <b>{fmt(tot.km)}</b></> : null}
              {tot.bad ? <> · <b>Giờ vượt thời lượng buổi</b></> : null}
            </div>
            <Button type="submit" disabled={busy}>{busy ? 'Đang lưu…' : d.has ? 'Lưu điều chỉnh có lý do' : 'Lưu điểm danh'}</Button>
          </div>
        </div>
      ) : null}
    </form>
  );
}
