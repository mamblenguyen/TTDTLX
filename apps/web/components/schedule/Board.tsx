'use client';

import { useMemo, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { saveBoardSessionAction } from '@/app/admin/(shell)/lich-tong/actions';
import { Button } from '@/components/ui/Button';
import { cn } from '@/components/ui/cn';
import { dmy } from '@/lib/format';
import { cellState, clock, mins, type BoardData } from '@/lib/schedule';
import { adminUrl } from '@/lib/urls';
import { LICENSES } from '@/lib/constants';
import { HangFilter } from '@/components/ui/HangFilter';

export interface BoardStudent { id: number; name: string; active: boolean; class_id: number; prog?: Record<string, { have: number; need: number; unit: string }> }
export interface BoardConfig { students: BoardStudent[]; class_hang: Record<number, string>; class_loc: Record<number, string>; categories: Record<string, string>; token: string }
const STEP = 30, PX = 26, STEPS = ['sa_hinh', 'duong_truong', 'thi_thu'], PROG_NAMES: Record<string, string> = { sa_hinh: 'Sa hình', duong_truong: 'DAT', thi_thu: 'Thi thử' };
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');
const field = 'block min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm';
const lab = 'mb-1 block text-[13px] font-bold text-slate-700';

/** Lịch tổng: mỗi giáo viên một cột, mỗi dòng 30 phút. Ô trống bấm để xếp buổi thực hành; buổi có sẵn mở trang Lịch. */
export function Board({ data, cfg, date, lo, hi }: { data: BoardData; cfg: BoardConfig; date: string; lo: number; hi: number }) {
  const router = useRouter(), dlg = useRef<HTMLDialogElement>(null), [pending, run] = useTransition();
  const [teacher, setTeacher] = useState(0), [time, setTime] = useState(''), [dur, setDur] = useState(60), [q, setQ] = useState(''), [hangSel, setHangSel] = useState<string[]>([]);
  const [sid, setSid] = useState(''), [cat, setCat] = useState(''), [auto, setAuto] = useState(true), [veh, setVeh] = useState(''), [status, setStatus] = useState<{ t: string; k: '' | 'ok' | 'error' }>({ t: '', k: '' });
  const [token, setToken] = useState(cfg.token);
  const rows = Math.floor((hi - lo) / STEP), student = cfg.students.find((s) => String(s.id) === sid);
  const hangOf = (s: BoardStudent) => cfg.class_hang[s.class_id] ?? '';
  const hangOptions = useMemo(() => LICENSES.filter((h) => cfg.students.some((s) => (cfg.class_hang[s.class_id] ?? '') === h)), [cfg.students, cfg.class_hang]);
  const list = useMemo(() => cfg.students.filter((s) => (!q || norm(s.name).includes(norm(q))) && (!hangSel.length || hangSel.includes(cfg.class_hang[s.class_id] ?? ''))).slice(0, 200), [cfg.students, cfg.class_hang, q, hangSel]);
  const hang = student ? cfg.class_hang[student.class_id] ?? '' : '', a = mins(time), b = a < 0 ? -1 : a + dur;
  const vehicles = data.vehicles.filter((v) => !(v.hang?.length && hang && !v.hang.includes(hang)) && !(a >= 0 && data.sessions.some((x) => x.vehicle === v.id && a < x.b && b > x.a)));
  const vehKey = vehicles.some((v) => String(v.id) === veh) ? veh : vehicles[0] ? String(vehicles[0].id) : '';
  const want = student?.prog ? STEPS.find((k) => student.prog![k] && student.prog![k].have < student.prog![k].need) ?? '' : '';
  const catKey = cat && !auto ? cat : want || cat || Object.keys(cfg.categories)[0] || '';
  const progParts = student?.prog ? STEPS.filter((k) => student.prog![k]).map((k) => `${PROG_NAMES[k]} ${student.prog![k].have}/${student.prog![k].need} ${student.prog![k].unit}`) : [];
  const progText = progParts.length ? `Tiến độ: ${progParts.join(' · ')}` : '';

  const open = (tid: number, t: string) => { setTeacher(tid); setTime(t); setQ(''); setSid(''); setCat(''); setAuto(true); setDur(60); setStatus({ t: '', k: '' }); dlg.current?.showModal(); };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!student) return setStatus({ t: 'Chọn học viên.', k: 'error' });
    if (a < 0) return setStatus({ t: 'Nhập giờ bắt đầu hợp lệ.', k: 'error' });
    if (b > 23 * 60 + 59) return setStatus({ t: 'Buổi học phải kết thúc trong ngày.', k: 'error' });
    if (!vehKey) return setStatus({ t: 'Chưa có xe phù hợp vào giờ này. Chọn giờ hoặc thời lượng khác.', k: 'error' });
    setStatus({ t: 'Đang lưu lịch...', k: '' });
    run(async () => {
      const r = await saveBoardSessionAction({ operation_token: token, lop_id: student.class_id, ngay: date, gio_bat_dau: clock(a), gio_ket_thuc: clock(b), giao_vien_id: teacher, xe_id: vehKey, noi_dung: cfg.categories[catKey] ?? '', hang_muc: catKey, hoc_vien_id: student.id, san_tap: cfg.class_loc[student.class_id] ?? '' });
      if (r.ok) { if (r.token) setToken(r.token); setStatus({ t: 'Đã xếp lịch.', k: 'ok' }); setTimeout(() => { dlg.current?.close(); router.refresh(); }, 500); } else setStatus({ t: r.message, k: 'error' });
    });
  };

  return (
    <>
      <div id="dtlx-bd" className="hidden overflow-x-auto rounded-xl border border-slate-200 bg-white md:block">
        <div className="grid min-w-max" style={{ gridTemplateColumns: `64px repeat(${data.teachers.length}, minmax(150px, 1fr))` }}>
          <div className="sticky left-0 z-10 border-b border-r border-slate-200 bg-slate-50 px-2 py-2 text-xs font-bold text-slate-500">Giờ</div>
          {data.teachers.map((t) => <div key={t.id} title={t.name} className="truncate border-b border-r border-slate-200 bg-slate-50 px-2 py-2 text-center text-[13px] font-bold text-slate-700">{t.name}</div>)}
          <div className="sticky left-0 z-10 border-r border-slate-200 bg-white">{Array.from({ length: rows }, (_, i) => <div key={i} className="pr-2 text-right text-[11px] text-slate-500" style={{ height: PX }}>{(lo + i * STEP) % 60 === 0 ? clock(lo + i * STEP) : ''}</div>)}</div>
          {data.teachers.map((tc) => (
            <div key={tc.id} className="relative border-r border-slate-200" style={{ height: rows * PX }}>
              {Array.from({ length: rows }, (_, i) => {
                const m = lo + i * STEP;
                if (data.sessions.some((s) => s.teacher === tc.id && m < s.b && m + STEP > s.a)) return <div key={i} style={{ height: PX }} />;
                const st = cellState(data, tc.id, m, m + STEP, date);
                return st === '' ? <button key={i} type="button" onClick={() => open(tc.id, clock(m))} aria-label={`Xếp lịch ${tc.name} lúc ${clock(m)}`} className="block w-full border-0 border-t border-dashed border-slate-100 bg-white hover:bg-emerald-50" style={{ height: PX }} />
                  : <div key={i} title={st === 'leave' ? 'Giáo viên nghỉ' : st === 'off' ? 'Ngoài giờ nhận dạy' : 'Đã qua'} className="border-t border-dashed border-slate-100 bg-slate-100/70" style={{ height: PX }} />;
              })}
              {data.sessions.filter((s) => s.teacher === tc.id).map((s) => (
                <a key={s.id} href={adminUrl('lich-ca-nhan', { event: s.id, ngay: date })} title={`${s.start}–${s.end} · ${s.who} · ${s.content}`}
                  className={cn('absolute inset-x-0.5 overflow-hidden rounded-md border px-1.5 py-0.5 text-[11px] leading-tight', s.type === 'Thực hành' ? 'border-blue-300 bg-blue-100 text-blue-950' : s.type === 'Lý thuyết' ? 'border-emerald-300 bg-emerald-100 text-emerald-950' : 'border-amber-300 bg-amber-100 text-amber-950')}
                  style={{ top: ((s.a - lo) / STEP) * PX, height: Math.max(PX - 2, ((s.b - s.a) / STEP) * PX - 2) }}>
                  <b>{s.start}–{s.end}</b> <strong>{s.who}</strong><small className="block truncate">{(s.content || s.type) + (s.vehicle_name ? ` · ${s.vehicle_name}` : '')}</small>
                </a>
              ))}
              {data.blocks.filter((x) => x.teacher === tc.id).map((blk, i) => { const x = Math.max(lo, blk.a), y = Math.min(hi, blk.b); return y <= x ? null : <div key={i} title={`Nghỉ: ${blk.reason}`} className="absolute inset-x-0 grid place-items-center bg-slate-300/70 text-[11px] text-slate-600" style={{ top: ((x - lo) / STEP) * PX, height: ((y - x) / STEP) * PX }}>Nghỉ</div>; })}
            </div>
          ))}
        </div>
      </div>

      <dialog ref={dlg} aria-labelledby="bd-title" className="w-[min(560px,calc(100vw-24px))] rounded-xl border-0 p-0 shadow-2xl backdrop:bg-slate-900/50" onClick={(e) => { if (e.target === dlg.current) dlg.current?.close(); }}>
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3"><h2 id="bd-title" className="m-0 text-base font-bold text-slate-800">Xếp buổi thực hành</h2><button type="button" onClick={() => dlg.current?.close()} aria-label="Đóng" className="text-2xl leading-none text-slate-500">×</button></div>
        <form onSubmit={submit} className="grid gap-3 p-4">
          <p className="m-0 text-sm text-slate-600">Ngày {dmy(date)}</p>
          <div><label htmlFor="bd-search" className={lab}>Học viên</label><input id="bd-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Gõ tên học viên để tìm" autoComplete="off" className={field} />
            <HangFilter value={hangSel} onChange={setHangSel} options={hangOptions} className="mt-1.5" />
            <select size={6} aria-label="Danh sách học viên" required value={sid} onChange={(e) => setSid(e.target.value)} className={`${field} mt-1.5`}>{list.map((s) => <option key={s.id} value={s.id}>{s.name}{hangOf(s) ? ` · ${hangOf(s)}` : ''}{s.active ? '' : ' (chưa duyệt hồ sơ)'}</option>)}</select>
            <p className="mb-0 mt-1 text-xs text-slate-500" aria-live="polite">{progText}</p></div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><label htmlFor="bd-cat" className={lab}>Hạng mục</label><select id="bd-cat" value={catKey} onChange={(e) => { setCat(e.target.value); setAuto(false); }} className={field}>{Object.entries(cfg.categories).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
            <div><label htmlFor="bd-dur" className={lab}>Thời lượng</label><select id="bd-dur" value={dur} onChange={(e) => setDur(+e.target.value)} className={field}>{Array.from({ length: 16 }, (_, i) => (i + 1) * 30).map((m) => <option key={m} value={m}>{m >= 60 ? `${Math.floor(m / 60)} giờ${m % 60 ? ` ${m % 60} phút` : ''}` : `${m} phút`}</option>)}</select></div>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div><label htmlFor="bd-teacher" className={lab}>Giáo viên</label><select id="bd-teacher" value={teacher} onChange={(e) => setTeacher(+e.target.value)} className={field}>{data.teachers.map((t) => <option key={t.id} value={t.id}>GV {t.name}</option>)}</select></div>
            <div><label htmlFor="bd-time" className={lab}>Giờ bắt đầu</label><input id="bd-time" type="time" step={1800} required value={time} onChange={(e) => setTime(e.target.value)} className={field} /></div>
            <div><label htmlFor="bd-veh" className={lab}>Xe tập lái</label><select id="bd-veh" value={vehKey} onChange={(e) => setVeh(e.target.value)} className={field}>{vehicles.length ? vehicles.map((v) => <option key={v.id} value={v.id}>{v.name}</option>) : <option value="">— Không còn xe phù hợp —</option>}</select></div>
          </div>
          <p role="status" aria-live="polite" className={cn('m-0 min-h-[20px] text-sm', status.k === 'error' && 'text-danger', status.k === 'ok' && 'text-emerald-700')}>{status.t}</p>
          <div className="flex gap-2"><Button type="submit" disabled={pending}>Xếp lịch</Button><Button variant="secondary" onClick={() => dlg.current?.close()}>Đóng</Button></div>
        </form>
      </dialog>
    </>
  );
}
