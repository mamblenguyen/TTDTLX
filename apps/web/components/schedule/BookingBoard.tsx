'use client';

import { useEffect, useRef, useState } from 'react';
import { useFormStatus } from 'react-dom';
import { bulkReviewBookingAction, reviewBookingOneAction } from '@/app/admin/(shell)/dang-ky-lich/actions';
import { Tag } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { cn } from '@/components/ui/cn';
import { dmy } from '@/lib/format';
import { clock, mins } from '@/lib/schedule';

export interface BEntry {
  id: number; kind: 'move' | 'book'; studentName: string; content?: string; reason?: string; stage: string; status: string; statusLabel: string; canReview: boolean; infeasible?: string[];
  to: { ngay: string; gio_bat_dau: string; gio_ket_thuc: string }; from?: { ngay?: string; gio_bat_dau?: string; gio_ket_thuc?: string } | null; toTeacher: string; toVehicle: string; history?: { at: string; event: string; note?: string }[];
}
const STAGES: Record<string, string> = { scheduler: 'người sắp lịch', teacher_source: 'giáo viên phụ trách', teacher_target: 'giáo viên nhận lịch mới', manager: 'quản lý' };
const STAGE_HELP: Record<string, string> = { scheduler: 'Đang chờ người sắp lịch duyệt.', teacher: 'Đang chờ giáo viên duyệt.', teacher_source: 'Đang chờ giáo viên đang dạy buổi này duyệt.', teacher_target: 'Đang chờ giáo viên nhận lịch mới duyệt.', manager: 'Đang chờ quản lý duyệt (bước cuối).' };
const WD = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'], NAMES = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const dayLabel = (d: string) => (/^\d{4}-\d{2}-\d{2}$/.test(d ?? '') ? `${WD[new Date(`${d}T12:00:00Z`).getUTCDay()]}, ${dmy(d)}` : String(d ?? ''));
const vnTime = (iso: string) => { const t = Date.parse(iso); if (!Number.isFinite(t)) return iso; const x = new Date(t + 7 * 3600e3).toISOString(); return `${dmy(x.slice(0, 10))} ${x.slice(11, 16)}`; };
const PX = 46;
const tone = (e: BEntry) => (e.status === 'approved' ? 'border-emerald-400 bg-emerald-50' : ['rejected', 'infeasible'].includes(e.status) ? 'border-red-300 bg-red-50 text-slate-500' : e.stage === 'manager' ? 'border-violet-400 bg-violet-50' : 'border-amber-400 bg-amber-50') + (e.canReview ? ' ring-2 ring-amber-500' : '');

function Decide({ value, children, danger }: { value: string; children: string; danger?: boolean }) { const { pending } = useFormStatus(); return <Button type="submit" name="decision" value={value} variant={danger ? 'danger' : 'primary'} disabled={pending}>{children}</Button>; }

interface PickOpt { id: number; name: string; ok: boolean; why: string }
/** Người sắp lịch / quản trị đổi giáo viên và xe trước khi duyệt: chỉ cho chọn người/xe không trùng lịch (ô không hợp lệ bị mờ, kèm lý do). Giáo viên duyệt thì không có ô này (API trả lỗi → ẩn). */
function ChangePick({ id }: { id: number }) {
  const [o, setO] = useState<{ current: { teacher: number; vehicle: number } | null; teachers: PickOpt[]; vehicles: PickOpt[] } | null>(null);
  useEffect(() => { let off = false; fetch(`/api/booking/${id}/options`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((j) => { if (!off) setO(j); }).catch(() => undefined); return () => { off = true; }; }, [id]);
  if (!o?.current) return null;
  const sel = 'mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm font-normal';
  const opts = (l: PickOpt[], cur: number) => l.map((x) => <option key={x.id} value={x.id} disabled={!x.ok && x.id !== cur} title={x.why}>{x.name}{x.id === cur ? ' (hệ thống đã xếp)' : x.ok ? '' : ' — trùng/không đủ điều kiện'}</option>);
  return (
    <div className="grid gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-2">
      <label className="text-[13px] font-bold text-slate-700">Giáo viên<select name="teacher_id" defaultValue={o.current.teacher} className={sel}>{opts(o.teachers, o.current.teacher)}</select></label>
      <label className="text-[13px] font-bold text-slate-700">Xe<select name="vehicle_id" defaultValue={o.current.vehicle} className={sel}>{opts(o.vehicles, o.current.vehicle)}</select></label>
      <p className="m-0 text-xs text-slate-500 sm:col-span-2">Hệ thống đã tự xếp giáo viên và xe không trùng lịch. Cần đổi thì chọn lại, rồi bấm Đồng ý.</p>
    </div>
  );
}

function Detail({ e, admin, back }: { e: BEntry; admin: boolean; back?: string }) {
  const move = e.kind === 'move', f = e.from ?? {}, t = e.to, last = ['manager', 'scheduler'].includes(e.stage);
  const approve = move ? (last ? 'Đồng ý — đổi lịch cho học viên' : 'Đồng ý — chuyển bước duyệt tiếp theo') : last ? 'Đồng ý — tạo buổi học' : admin ? 'Đồng ý thay giáo viên — chuyển quản lý' : 'Đồng ý — chuyển quản lý duyệt';
  const Info = ({ k, children }: { k: string; children: React.ReactNode }) => <div className="mb-2"><span className="block text-xs font-bold uppercase text-slate-500">{k}</span><strong className="font-semibold text-slate-800">{children}</strong></div>;
  return (
    <div className="grid gap-1 text-sm">
      <h3 className="m-0 text-base font-bold text-slate-800">{move ? 'Đề nghị đổi giờ học thực hành' : 'Đề nghị đăng ký giờ học'}</h3>
      <p className="my-1 text-slate-600">Học viên: <strong>{e.studentName}</strong> · Mã đề nghị #{e.id}</p>
      {move ? (
        <><div className="rounded-lg border border-slate-200 p-3"><small className="text-xs font-bold text-slate-500">LỊCH HIỆN TẠI (sẽ được thay thế)</small><div>{e.from ? `${dayLabel(f.ngay ?? '')} · ${f.gio_bat_dau}–${f.gio_ket_thuc}` : '—'}</div></div>
          <div className="text-center text-slate-400">▼</div>
          <div className="rounded-lg border border-blue-200 bg-blue-50 p-3"><small className="text-xs font-bold text-slate-500">HỌC VIÊN MUỐN ĐỔI SANG</small><div><mark className={(f.ngay ?? '') !== t.ngay ? 'bg-amber-200' : 'bg-transparent'}>{dayLabel(t.ngay)}</mark> · <mark className={(f.gio_bat_dau ?? '') !== t.gio_bat_dau || (f.gio_ket_thuc ?? '') !== t.gio_ket_thuc ? 'bg-amber-200' : 'bg-transparent'}>{t.gio_bat_dau}–{t.gio_ket_thuc}</mark></div><div>Giáo viên: <strong>{e.toTeacher}</strong> · Xe: <strong>{e.toVehicle}</strong></div></div>
          <Info k="Lý do của học viên">{e.reason || '—'}</Info></>
      ) : (<><Info k="Nội dung học">{e.content || '—'}</Info><Info k="Khung giờ học viên chọn">{dayLabel(t.ngay)} · {t.gio_bat_dau}–{t.gio_ket_thuc}<br /><span className="font-normal text-slate-600">Giáo viên: {e.toTeacher} · Xe: {e.toVehicle}</span></Info><Info k="Ghi chú của học viên">{e.reason || '—'}</Info></>)}
      {e.canReview ? <div role="alert" className="rounded-lg bg-amber-100 px-3 py-2 font-semibold text-amber-900">👉 Đến lượt bạn duyệt đề nghị này</div> : null}
      <p role="status" className="my-1"><Tag tone={e.status === 'approved' ? 'ok' : ['rejected', 'infeasible'].includes(e.status) ? 'bad' : 'warn'}>{e.statusLabel}</Tag></p>
      <p className="my-1 text-slate-600">{STAGE_HELP[e.stage] ?? ''}{move ? ' Lịch cũ của học viên được giữ nguyên cho tới khi duyệt xong.' : ''}{e.infeasible?.length ? <strong className="text-danger"> Không thực hiện được: {e.infeasible.join(' ')}</strong> : null}</p>
      {e.history?.length ? <><h4 className="mb-1 mt-2 text-sm font-bold">Quá trình xử lý</h4><ul className="m-0 pl-5 text-[13px] text-slate-600">{e.history.map((x, i) => <li key={i}><span className="text-slate-500">{vnTime(x.at)}</span> — {Object.entries(STAGES).reduce((s, [k, v]) => s.split(k).join(v), x.event)}{x.note ? ` (${x.note})` : ''}</li>)}</ul></> : null}
      {e.canReview ? (
        <form action={reviewBookingOneAction} className="mt-3 grid gap-2">
          {back ? <input type="hidden" name="back" value={back} /> : null}<input type="hidden" name="request_id" value={e.id} /><input type="hidden" name="approval_stage" value={e.stage} />
          {!move ? <ChangePick id={e.id} /> : null}
          <label className="text-[13px] font-bold text-slate-700">Ý kiến (bắt buộc khi từ chối)<textarea name="admin_note" rows={2} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal" /></label>
          <div className="flex flex-wrap gap-2"><Decide value="approve">{approve}</Decide><Decide value="reject" danger>Từ chối</Decide></div>
        </form>
      ) : null}
    </div>
  );
}

/** Lịch tuần các đề nghị đăng ký / đổi giờ của học viên: khung chồng giờ chia làn, bấm một khung mở chi tiết và duyệt. Điện thoại: danh sách theo ngày. */
export function BookingWeek({ entries, days, admin }: { entries: BEntry[]; days: string[]; admin: boolean }) {
  const dlg = useRef<HTMLDialogElement>(null), [cur, setCur] = useState<BEntry | null>(null);
  const open = (e: BEntry) => { setCur(e); setTimeout(() => dlg.current?.showModal(), 0); };
  const by: Record<string, { a: number; b: number; e: BEntry; lane: number; cols: number; g: number }[]> = Object.fromEntries(days.map((d) => [d, []]));
  for (const e of entries) { const a = mins(e.to.gio_bat_dau), b = mins(e.to.gio_ket_thuc); if (a < 0 || b <= a || !by[e.to.ngay]) continue; by[e.to.ngay].push({ a, b, e, lane: 0, cols: 1, g: 0 }); }
  let lo = 360, hi = 1260; for (const l of Object.values(by)) for (const x of l) { lo = Math.min(lo, Math.floor(x.a / 60) * 60); hi = Math.max(hi, Math.ceil(x.b / 60) * 60); }
  for (const l of Object.values(by)) {
    l.sort((x, y) => x.a - y.a || x.b - y.b); let ends: number[] = [], g = -1, gend = -1; const groups: number[] = [];
    for (const x of l) { if (x.a >= gend) { g++; ends = []; groups[g] = 1; } let lane = 0; while (ends[lane] !== undefined && ends[lane] > x.a) lane++; ends[lane] = x.b; gend = Math.max(gend, x.b); x.lane = lane; x.g = g; groups[g] = Math.max(groups[g], lane + 1); }
    for (const x of l) x.cols = groups[x.g];
  }
  const hours = Math.ceil((hi - lo) / 60), label = (e: BEntry) => `${e.kind === 'move' ? '⇄ ' : ''}${e.studentName}`, sub = (e: BEntry) => `${e.kind === 'move' ? 'Đổi lịch' : e.content ?? ''} · GV ${e.toTeacher}`;
  return (
    <>
      <div className="hidden overflow-x-auto rounded-xl border border-slate-200 bg-white md:block" role="group" aria-label="Lịch đăng ký và đổi lịch học tuần">
        <div className="grid min-w-[760px]" style={{ gridTemplateColumns: '56px repeat(7, 1fr)' }}>
          <div className="border-b border-slate-200 bg-slate-50" />{days.map((d, i) => <div key={d} className="border-b border-l border-slate-200 bg-slate-50 py-2 text-center text-xs"><strong>{NAMES[i]}</strong> {d.slice(8, 10)}/{d.slice(5, 7)}</div>)}
          <div>{Array.from({ length: hours }, (_, i) => <div key={i} className="pr-1 text-right text-[11px] text-slate-500" style={{ height: PX }}>{clock(lo + i * 60)}</div>)}</div>
          {days.map((d) => (
            <div key={d} className="relative border-l border-slate-200" style={{ height: hours * PX, backgroundImage: `repeating-linear-gradient(to bottom, transparent 0, transparent ${PX - 1}px, #eef1f6 ${PX - 1}px, #eef1f6 ${PX}px)` }}>
              {by[d].map((x) => <button key={x.e.id} type="button" onClick={() => open(x.e)} title={`${x.e.to.gio_bat_dau}–${x.e.to.gio_ket_thuc} · ${label(x.e)} · ${x.e.statusLabel}`} id={`dk-${x.e.id}`}
                className={cn('absolute overflow-hidden rounded-md border px-1.5 py-0.5 text-left text-[11px] leading-tight', tone(x.e))} style={{ top: ((x.a - lo) / 60) * PX, height: Math.max(24, ((x.b - x.a) / 60) * PX - 2), left: `${(x.lane / x.cols) * 100}%`, width: `calc(${100 / x.cols}% - 2px)` }}>
                <b>{x.e.to.gio_bat_dau}–{x.e.to.gio_ket_thuc}</b> <strong>{label(x.e)}</strong><small className="block truncate">{sub(x.e)}</small></button>)}
            </div>
          ))}
        </div>
      </div>
      <div className="grid gap-3 md:hidden" aria-label="Danh sách đăng ký và đổi lịch trong tuần">
        {days.map((d, i) => (
          <section key={d} className="rounded-xl border border-slate-200 bg-white p-3"><h3 className="m-0 text-sm font-bold text-slate-800">{NAMES[i]} · {dmy(d)}</h3>
            {by[d].length ? by[d].map((x) => <button key={x.e.id} type="button" onClick={() => open(x.e)} className={cn('mt-2 block w-full rounded-lg border px-2.5 py-1.5 text-left text-sm', tone(x.e))}><b>{x.e.to.gio_bat_dau}–{x.e.to.gio_ket_thuc}</b> <strong>{label(x.e)}</strong><small className="block text-slate-600">{sub(x.e)}</small><em className="text-xs not-italic text-slate-500">{x.e.statusLabel}</em></button>) : <p className="m-0 mt-1 text-xs text-slate-500">Không có đăng ký hoặc đề nghị</p>}</section>
        ))}
      </div>
      <dialog ref={dlg} className="w-[min(620px,calc(100vw-24px))] rounded-xl border-0 p-0 shadow-2xl backdrop:bg-slate-900/50" onClick={(ev) => { if (ev.target === dlg.current) dlg.current?.close(); }}>
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3"><h2 className="m-0 text-base font-bold">{cur?.kind === 'move' ? 'Đề nghị đổi lịch' : 'Đăng ký lịch học'}</h2><button type="button" onClick={() => dlg.current?.close()} aria-label="Đóng" className="text-2xl leading-none text-slate-500">×</button></div>
        <div className="p-4">{cur ? <Detail e={cur} admin={admin} /> : null}</div>
      </dialog>
    </>
  );
}

/** Hàng chờ duyệt: chọn nhiều đề nghị rồi duyệt / từ chối một lượt. */
export function WaitingQueue({ rows, inWeek, wd }: { rows: BEntry[]; inWeek: number[]; wd: Record<number, string> }) {
  const [sel, setSel] = useState<Set<number>>(new Set()), all = rows.length > 0 && rows.every((r) => sel.has(r.id)), n = sel.size;
  const toggle = (id: number) => setSel((s) => { const x = new Set(s); x.has(id) ? x.delete(id) : x.add(id); return x; });
  return (
    <form action={bulkReviewBookingAction}>
      <div className="mb-3 overflow-x-auto rounded-xl border border-slate-200 bg-white"><table className="rtable w-full border-collapse text-left text-sm">
        <thead className="bg-slate-50 text-xs font-bold uppercase tracking-wide text-slate-500"><tr><th className="px-3 py-2.5"><input type="checkbox" checked={all} onChange={() => setSel(all ? new Set() : new Set(rows.map((r) => r.id)))} aria-label="Chọn tất cả" className="size-4 accent-brand" /></th><th className="px-3 py-2.5">Mã</th><th className="px-3 py-2.5">Học viên</th><th className="px-3 py-2.5">Loại</th><th className="px-3 py-2.5">Khung giờ</th><th className="px-3 py-2.5">Lý do</th><th className="px-3 py-2.5">Xem</th></tr></thead>
        <tbody>
          {rows.map((e) => <tr key={e.id} className="border-t border-slate-100"><td className="px-3 py-2"><input type="checkbox" name="ids" value={e.id} checked={sel.has(e.id)} onChange={() => toggle(e.id)} aria-label={`Chọn #${e.id}`} className="size-4 accent-brand" /></td><td className="px-3 py-2">#{e.id}</td><td className="px-3 py-2">{e.studentName}</td><td className="px-3 py-2">{e.kind === 'move' ? 'Đổi lịch' : 'Đăng ký'}</td><td className="px-3 py-2">{wd[e.id]} {dmy(e.to.ngay)} · {e.to.gio_bat_dau}–{e.to.gio_ket_thuc}</td><td className="px-3 py-2">{String(e.reason ?? '').slice(0, 80)}</td>
            <td className="px-3 py-2">{inWeek.includes(e.id) ? <a className="font-semibold text-brand hover:underline" href={`#dk-${e.id}`}>Xem</a> : <a className="font-semibold text-brand hover:underline" href={`?tuan=${e.to.ngay}#dk-${e.id}`}>Xem tuần {e.to.ngay.slice(8, 10)}/{e.to.ngay.slice(5, 7)}</a>}</td></tr>)}
          {!rows.length ? <tr><td colSpan={7} className="p-5 text-center text-slate-500">Không có đề nghị nào ở nhóm này.</td></tr> : null}
        </tbody></table></div>
      <div className="flex flex-wrap items-center gap-2"><span role="status" className="text-sm text-slate-600">{n ? `Đã chọn ${n} đề nghị` : 'Chưa chọn đề nghị nào'}</span>
        <input name="admin_note" placeholder="Ý kiến (bắt buộc khi từ chối)" maxLength={300} aria-label="Ý kiến" className="min-h-[38px] min-w-[220px] flex-1 rounded-lg border border-slate-300 px-3 text-sm" />
        <Button type="submit" name="decision" value="approve" disabled={!n}>✔ Duyệt đã chọn</Button><Button type="submit" name="decision" value="reject" variant="danger" disabled={!n}>✖ Từ chối đã chọn</Button></div>
    </form>
  );
}
