'use client';

import { DatRideBox, PickupBox } from '@/components/schedule/PickupBox';
import { useEffect, useMemo, useRef, useState } from 'react';
import { calendarWriteAction, theoryRosterAction, type CalResult } from '@/app/admin/(shell)/lich-ca-nhan/actions';
import { Button } from '@/components/ui/Button';
import { Tag } from '@/components/ui/Badge';
import { cn } from '@/components/ui/cn';
import { display, type CalConfig, type CalEvent } from '@/lib/calendar';
import { clock, mins } from '@/lib/schedule';
import { askConfirm } from '@/components/ui/dialog';
import { splitParticipants } from '@/lib/participants';

const TYPES = ['Lý thuyết', 'Thực hành', 'Mô phỏng', 'Thi'];
const PROG: Record<string, string> = { san_tho: 'sân thô', duong_truong: 'DAT', ban_dem: 'đêm', xe_tu_dong: 'xe tự động', xe_tai: 'xe tải', sa_hinh: 'sa hình', thi_thu: 'thi thử' };
const KEYS: Record<string, string[]> = { duong_truong: ['duong_truong', 'ban_dem', 'xe_tu_dong', 'xe_tai'], san_tho: ['san_tho'], sa_hinh: ['sa_hinh'], thi_thu: ['thi_thu'] };
const fmt = (n: number) => String(Math.round(Number(n) * 100) / 100).replace('.', ',');
const inp = 'block min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm disabled:bg-slate-100';
const lab = 'mb-1 block text-[13px] font-bold text-slate-700';

export interface FormVals {
  id: string; revision: string; lop_id: string; loai: string; ngay: string; gio_bat_dau: string; gio_ket_thuc: string; lap_tuan: string; giao_vien_id: string; xe_id: string; noi_dung: string;
  hang_muc: string; phong: string; grp_mode: 'all' | 'pick'; picked: string[]; san_tap: string; so_km: string; adjust_reason: string; sync_hours: boolean; diem_den: string;
}
type Send = (action: string, data: Record<string, string>) => Promise<CalResult>;

/** Hộp thoại xếp / sửa / xem một buổi học: lớp, loại, ngày giờ, giáo viên (gợi ý rảnh/bận), xe, học viên tham gia, lặp hằng tuần, điều chỉnh buổi đã điểm danh, tab học viên cho buổi lý thuyết chung. */
export function EventDialog({ cfg, event, seed, onClose, send, busy, onDelete, canMove, onMove, refresh }: { canMove: (e: CalEvent) => boolean; onMove: (e: CalEvent) => void; refresh: () => void; cfg: CalConfig; event: CalEvent | null; seed: { day: string; time: string; type: string; cls: string; teacher: string; vehicle: string }; onClose: () => void; send: Send; busy: boolean; onDelete: (e: CalEvent) => void }) {
  const dlg = useRef<HTMLDialogElement>(null), theory = !!(event?.theory && !cfg.student);
  const editable = event ? !!event.editable : !cfg.student;
  const initial = (): FormVals => ({
    id: event ? String(event.id) : '', revision: event?.revision ?? '', lop_id: String(event ? event.class_id ?? '' : seed.cls), loai: event ? event.type : seed.type || 'Lý thuyết',
    ngay: event ? event.date : seed.day, gio_bat_dau: event ? event.start : seed.time, gio_ket_thuc: event ? event.end : clock(Math.min(mins(seed.time) + 60, 1439)), lap_tuan: '1',
    giao_vien_id: String(event ? event.teacher_id ?? '' : seed.teacher), xe_id: String(event ? event.vehicle_id ?? '' : seed.vehicle), noi_dung: event?.content ?? '', hang_muc: event && event.type === 'Thực hành' ? event.category ?? '' : '',
    phong: event && event.type !== 'Thực hành' ? event.room ?? '' : '', grp_mode: event ? (event.participants?.length || event.type === 'Thực hành' ? 'pick' : 'all') : 'all', picked: (event?.participants ?? []).map(String),
    san_tap: event?.location ?? '', so_km: String(event?.distance ?? 0), adjust_reason: '', sync_hours: false, diem_den: event?.destination_auto ? '' : event?.destination ?? '',
  });
  const [f, setF] = useState<FormVals>(initial), [adjusting, setAdjusting] = useState(false), [err, setErr] = useState(''), [tab, setTab] = useState<'info' | 'students'>('info');
  const [free, setFree] = useState<Record<string, { free: boolean; reason?: string }>>({}), [find, setFind] = useState('');
  // Sửa buổi: chỉ hiện học viên đang trong buổi; bấm "Thêm học viên" mới hiện danh sách để chọn thêm. Buổi chưa có ai thì mở sẵn.
  const [adding, setAdding] = useState(() => !(event?.participants?.length));
  const set = (p: Partial<FormVals>) => setF((x) => ({ ...x, ...p }));
  const locked = !!event?.attendance_locked, canEdit = (editable && !locked) || adjusting, practice = f.loai === 'Thực hành';
  const cls = cfg.classes.find((c) => String(c.id) === f.lop_id);
  // Buổi thực hành luôn chọn học viên cụ thể; lớp là tùy chọn (không chọn lớp thì chọn trong mọi học viên đang học).
  useEffect(() => { if (practice && f.grp_mode !== 'pick') setF((x) => ({ ...x, grp_mode: 'pick' })); }, [practice]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { dlg.current?.showModal(); }, []);
  // Mặc định khi chọn lớp (thêm mới): giáo viên và sân tập theo lớp
  const pickClass = (id: string) => {
    const c = cfg.classes.find((x) => String(x.id) === id), p: Partial<FormVals> = { lop_id: id, picked: [] };
    if (!event && c) { p.san_tap = c.location ?? ''; const t = cfg.admin ? (f.loai === 'Thực hành' ? c.practice_teacher : c.theory_teacher) : cfg.teachers[0]?.id; p.giao_vien_id = String(t || ''); }
    set(p);
  };
  // Giáo viên: nếu lớp đã khai danh sách giáo viên thì chỉ hiện những người đó (giữ người đang chọn)
  const teachers = useMemo(() => {
    let list = cfg.teachers;
    const pref = (cls ? (practice ? cls.teachers_th : cls.teachers_lt) : [])?.map(Number) ?? [];
    if (pref.length) list = list.filter((t) => pref.includes(t.id) || String(t.id) === f.giao_vien_id);
    if (theory) list = list.filter((t) => String(t.id) === f.giao_vien_id || t.type !== 'Thực hành');
    return list;
  }, [cfg.teachers, cls, practice, theory, f.giao_vien_id]);
  const fallbackT = event?.teacher_id && !teachers.some((t) => t.id === event.teacher_id) ? { id: event.teacher_id, name: event.teacher_name || 'Đang lưu trong buổi học' } : null;

  // Gợi ý giáo viên rảnh/bận đúng khung giờ (chỉ quản trị viên)
  useEffect(() => {
    if (!cfg.admin || !f.ngay || !f.gio_bat_dau || !f.gio_ket_thuc || f.gio_bat_dau >= f.gio_ket_thuc) return;
    const t = setTimeout(async () => {
      const r = await send('free_teachers', { ngay: f.ngay, gio_bat_dau: f.gio_bat_dau, gio_ket_thuc: f.gio_ket_thuc, id: f.id, lop_id: f.lop_id, loai: f.loai });
      if (r.ok) setFree(Object.fromEntries(((r.data.teachers ?? []) as { id: number; free: boolean; reason?: string }[]).map((x) => [String(x.id), x])));
    }, 350);
    return () => clearTimeout(t);
  }, [f.ngay, f.gio_bat_dau, f.gio_ket_thuc, f.lop_id, f.loai, f.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const roster = cls ? cfg.students.filter((s) => s.class_id === cls.id) : practice ? cfg.students : [];
  const { selected, others } = splitParticipants(cfg.students, roster, f.picked, find);
  const prog = (s: (typeof roster)[number]) => {
    if (!practice) return `đã học ${s.done?.[f.loai] ?? 0} buổi`;
    const parts = (KEYS[f.hang_muc] ?? ['duong_truong', 'sa_hinh']).filter((k) => s.prog?.[k]).map((k) => { const p = s.prog![k]; return `${PROG[k]} ${fmt(p.have)}/${fmt(p.need)} ${p.unit}${p.have >= p.need ? ' ✓' : ''}`; });
    return parts.length ? parts.join(' · ') : 'chưa có yêu cầu thực hành';
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr('');
    if (!canEdit || !(e.currentTarget as HTMLFormElement).reportValidity()) return;
    if (!theory && f.grp_mode === 'pick' && !f.picked.length) return setErr('Chọn ít nhất một học viên hoặc chọn Cả lớp.');
    const data: Record<string, string> = { id: f.id, revision: f.revision, lop_id: f.lop_id, loai: f.loai, ngay: f.ngay, gio_bat_dau: f.gio_bat_dau, gio_ket_thuc: f.gio_ket_thuc, lap_tuan: f.lap_tuan, giao_vien_id: f.giao_vien_id, xe_id: f.xe_id, noi_dung: f.noi_dung, hang_muc: practice ? f.hang_muc : '', phong: practice ? '' : f.phong, grp_mode: practice ? 'pick' : f.grp_mode, participants_csv: f.grp_mode === 'pick' || practice ? f.picked.join(',') : '', san_tap: f.san_tap, so_km: f.so_km };
    if (practice && f.hang_muc === 'duong_truong') data.diem_den = f.diem_den;   // điểm đến (tỉnh) chỉ cho buổi DAT
    if (theory) { data.lop_id = ''; }
    if (adjusting) { data.adjust_reason = f.adjust_reason; if (f.sync_hours) data.sync_hours = '1'; }
    const r = await send(adjusting ? 'adjust' : 'save', data);
    if (r.ok) dlg.current?.close(); else setErr(r.message);
  };
  const note = locked && !adjusting ? 'Buổi đã điểm danh. Ngày, giờ và phân công được giữ nguyên để bảo toàn tiến độ.' : !editable ? 'Bạn đang xem lịch; không có quyền thay đổi buổi này.' : adjusting ? 'Điều chỉnh ngày/giờ của buổi đã điểm danh: chỉ đổi thời gian, cần ghi lý do. Giáo viên, xe và học viên giữ nguyên.' : theory ? 'Buổi lý thuyết chung (không thuộc lớp nào): sửa ngày, giờ, giáo viên, link/địa điểm tại đây; học viên trong buổi sẽ được báo. Thêm hoặc bỏ học viên ở tab Học viên.' : 'Thay đổi được lưu ngay và học viên liên quan được báo.';

  return (
    <dialog ref={dlg} onClose={onClose} aria-labelledby="ev-title" className="w-[min(720px,calc(100vw-16px))] max-h-[94vh] overflow-auto rounded-xl border-0 p-0 shadow-2xl backdrop:bg-slate-900/50">
      <form onSubmit={submit} className="p-4">
        <div className="mb-2 flex items-center justify-between"><h2 id="ev-title" className="m-0 text-lg font-bold text-slate-800">{event ? (canEdit ? 'Chỉnh sửa buổi học' : 'Chi tiết buổi học') : 'Xếp lịch mới'}</h2><button type="button" onClick={() => dlg.current?.close()} aria-label="Đóng" className="text-2xl leading-none text-slate-500">×</button></div>
        {event?.changed ? <p className="mb-2 mt-0 rounded-lg bg-amber-50 px-3 py-2 text-[13px] font-semibold text-amber-900">✱ LỊCH VỪA ĐỔI ({event.changed.at}{event.changed.by ? ` · bởi ${event.changed.by}` : ''}): {event.changed.parts.join('; ')}.</p> : null}
        <p className="mb-3 mt-0 text-[13px] text-slate-500">{note}</p>
        <PickupBox pickups={event?.pickups} source={event?.pickup_source} student={cfg.student} />
        <DatRideBox rides={event?.dat_rides} student={cfg.student} />
        {err ? <div role="alert" className="mb-3 rounded-lg bg-danger-soft px-3.5 py-2.5 text-[13px] text-danger">{err}</div> : null}
        {theory ? <div className="mb-3 flex gap-1 border-b border-slate-200">{([['info', 'Thông tin buổi'], ['students', 'Học viên']] as const).map(([k, l]) => <button key={k} type="button" onClick={() => setTab(k)} className={cn('-mb-px border-b-2 px-3 py-2 text-sm font-semibold', tab === k ? 'border-brand text-brand' : 'border-transparent text-slate-500')}>{l}</button>)}</div> : null}
        {theory && tab === 'students' ? <TheoryStudents id={event!.id} /> : (
          <fieldset disabled={!canEdit && !adjusting ? true : false} className="m-0 grid min-w-0 gap-3 border-0 p-0">
            {!theory ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <div><label htmlFor="ev-lop" className={lab}>{practice ? 'Lớp (tùy chọn)' : 'Lớp *'}</label><select id="ev-lop" required={!practice} value={f.lop_id} disabled={!canEdit || adjusting} onChange={(e) => pickClass(e.target.value)} className={inp}><option value="">{practice ? '— Không chọn lớp —' : '— Chọn lớp —'}</option>{cfg.classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}{event && event.class_id && !cfg.classes.some((c) => c.id === event.class_id) ? <option value={event.class_id}>{event.class_name}</option> : null}</select></div>
                <div><label htmlFor="ev-loai" className={lab}>Loại *</label><select id="ev-loai" required value={f.loai} disabled={!canEdit || adjusting} onChange={(e) => set({ loai: e.target.value, picked: [], ...(e.target.value === 'Thực hành' ? { grp_mode: 'pick' as const } : {}) })} className={inp}>{TYPES.map((t) => <option key={t}>{t}</option>)}</select></div>
              </div>
            ) : null}
            <div className="grid gap-3 sm:grid-cols-3">
              <div><label htmlFor="ev-ngay" className={lab}>Ngày *</label><input id="ev-ngay" type="date" required value={f.ngay} disabled={!canEdit && !adjusting} onChange={(e) => set({ ngay: e.target.value })} className={inp} /></div>
              <div><label htmlFor="ev-bd" className={lab}>Giờ bắt đầu *</label><input id="ev-bd" type="time" required value={f.gio_bat_dau} disabled={!canEdit && !adjusting} onChange={(e) => set({ gio_bat_dau: e.target.value })} className={inp} /></div>
              <div><label htmlFor="ev-kt" className={lab}>Giờ kết thúc *</label><input id="ev-kt" type="time" required value={f.gio_ket_thuc} disabled={!canEdit && !adjusting} onChange={(e) => set({ gio_ket_thuc: e.target.value })} className={inp} /></div>
            </div>
            {!event && !cfg.student ? <div><label htmlFor="ev-lap" className={lab}>Lặp lại hằng tuần (cùng thứ, cùng giờ)</label><select id="ev-lap" value={f.lap_tuan} onChange={(e) => set({ lap_tuan: e.target.value })} className={inp}><option value="1">Không lặp — chỉ 1 buổi</option>{Array.from({ length: 11 }, (_, i) => <option key={i} value={i + 2}>Lặp trong {i + 2} tuần ({i + 2} buổi)</option>)}</select><small className="text-xs text-slate-500">Buổi trùng giáo viên/xe/lớp sẽ được bỏ qua và báo lại. Học viên chỉ nhận một thông báo.</small></div> : null}
            {adjusting ? (
              <>
                <label className={lab}>Lý do điều chỉnh *<input required maxLength={300} value={f.adjust_reason} onChange={(e) => set({ adjust_reason: e.target.value })} placeholder="VD: Nhập nhầm giờ" className={cn(inp, 'font-normal')} /></label>
                <label className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-sm"><input type="checkbox" checked={f.sync_hours} onChange={(e) => set({ sync_hours: e.target.checked })} className="mt-0.5 size-4 accent-brand" />Cập nhật luôn số giờ đã điểm danh của học viên theo giờ mới (tiến độ tăng/giảm tương ứng)</label>
              </>
            ) : null}
            <div className="grid gap-3 sm:grid-cols-2">
              <div><label htmlFor="ev-gv" className={lab}>Giáo viên *</label>
                <select id="ev-gv" required value={f.giao_vien_id} disabled={!canEdit || adjusting} onChange={(e) => set({ giao_vien_id: e.target.value })} className={inp}><option value="">— Chọn giáo viên —</option>
                  {fallbackT ? <option value={fallbackT.id}>{fallbackT.name}</option> : null}
                  {teachers.map((t) => { const x = free[String(t.id)], busyT = x && !x.free; return <option key={t.id} value={t.id} disabled={busyT && String(t.id) !== f.giao_vien_id}>{t.name}{busyT ? ` — bận (${x.reason})` : x ? ' — rảnh' : ''}</option>; })}</select></div>
              {!theory ? <div><label htmlFor="ev-xe" className={lab}>Xe tập lái{practice ? ' *' : ''}</label><select id="ev-xe" required={practice} value={f.xe_id} disabled={!canEdit || adjusting} onChange={(e) => set({ xe_id: e.target.value })} className={inp}><option value="">— Không áp dụng —</option>{cfg.vehicles.filter((v) => !v.off || String(v.id) === f.xe_id).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}{event?.vehicle_id && !cfg.vehicles.some((v) => v.id === event.vehicle_id) ? <option value={event.vehicle_id}>{event.vehicle_name}</option> : null}</select></div> : null}
            </div>
            <label className={lab}>Nội dung<input maxLength={1000} value={f.noi_dung} disabled={!canEdit || adjusting} onChange={(e) => set({ noi_dung: e.target.value })} className={cn(inp, 'font-normal')} /></label>
            {practice ? <div><label htmlFor="ev-hm" className={lab}>Hạng mục thực hành</label><select id="ev-hm" value={f.hang_muc} disabled={!canEdit || adjusting} onChange={(e) => set({ hang_muc: e.target.value })} className={inp}><option value="">— Chọn hạng mục —</option>{Object.entries(cfg.practice_categories).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
              : <label className={lab}>Phòng học / link<input maxLength={100} value={f.phong} disabled={!canEdit || adjusting} onChange={(e) => set({ phong: e.target.value })} placeholder="VD: Phòng 1" className={cn(inp, 'font-normal')} /></label>}
            <div className="grid gap-3 sm:grid-cols-2"><label className={lab}>Sân tập / địa điểm<input value={f.san_tap} disabled={!canEdit || adjusting} onChange={(e) => set({ san_tap: e.target.value })} className={cn(inp, 'font-normal')} /></label>
              {practice && f.hang_muc === 'duong_truong' ? <label className={lab}>Điểm đến (tỉnh)<select value={f.diem_den} disabled={!canEdit || adjusting} onChange={(e) => set({ diem_den: e.target.value })} className={cn(inp, 'font-normal')}><option value="">Tự động theo tỉnh nơi ở{event?.destination_auto ? ` (đang: ${event.destination || cfg.destination_default || 'Cần Thơ'})` : ''}</option>{[...(cfg.destinations ?? []), ...(f.diem_den && !(cfg.destinations ?? []).includes(f.diem_den) ? [f.diem_den] : [])].map((t) => <option key={t} value={t}>{t}</option>)}</select>{event?.can_chon_diem_den ? <span className="text-xs font-bold text-red-700">Cần nhân viên chọn điểm đến</span> : event?.lech_diem_den ? <span className="text-xs font-bold text-amber-800">Lệch điểm đến: buổi ghép có học viên tỉnh khác</span> : null}</label> : null}
              {practice ? <label className={lab}>Số km<input type="number" min={0} step="any" value={f.so_km} disabled={!canEdit || adjusting} onChange={(e) => set({ so_km: e.target.value })} className={cn(inp, 'font-normal')} /></label> : null}</div>
            {!theory && (cls || practice) ? (
              <fieldset disabled={!canEdit || adjusting} className="m-0 rounded-lg border border-slate-200 px-3 pb-2"><legend className="px-1 text-[13px] font-bold text-slate-700">Học viên tham gia</legend>
                <div className="mb-1 flex gap-4 text-sm">{!practice ? <label className="flex items-center gap-1.5"><input type="radio" name="grp" checked={f.grp_mode === 'all'} onChange={() => set({ grp_mode: 'all' })} className="accent-brand" />Cả lớp</label> : null}<label className="flex items-center gap-1.5"><input type="radio" name="grp" checked={f.grp_mode === 'pick'} onChange={() => set({ grp_mode: 'pick' })} className="accent-brand" />Chọn học viên</label></div>
                {f.grp_mode === 'pick' ? (
                  <div>
                    <div className="text-[13px] font-semibold text-slate-600">Đang trong buổi ({selected.length})</div>
                    <div className="mt-1 max-h-[200px] overflow-auto text-sm">{selected.length ? selected.map((s) => <label key={s.id} className="flex items-start gap-2 py-0.5"><input type="checkbox" checked onChange={() => set({ picked: f.picked.filter((x) => x !== String(s.id)) })} aria-label={`Bỏ ${s.name} khỏi buổi`} className="mt-0.5 size-4 accent-brand" /><span>{s.name} · <span className="text-slate-500">{'missing' in s ? 'không còn trong danh sách đang học' : prog(s)}</span></span></label>) : <p className="m-0 py-0.5 text-slate-500">Chưa có học viên nào trong buổi.</p>}</div>
                    {canEdit && !adjusting ? <div className="mt-2"><Button size="sm" variant="secondary" aria-expanded={adding} onClick={() => setAdding(!adding)}>{adding ? 'Ẩn danh sách thêm' : '+ Thêm học viên'}</Button></div> : null}
                    {adding && canEdit && !adjusting ? (
                      <div className="mt-2 rounded-lg border border-dashed border-slate-300 p-2">
                        {practice && !cls ? <input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Tìm học viên theo tên…" aria-label="Tìm học viên để thêm" className={cn(inp, 'mb-2 font-normal')} /> : null}
                        {others.length ? <Button size="sm" variant="secondary" onClick={() => set({ picked: [...f.picked, ...others.map((s) => String(s.id))] })}>Chọn tất cả ({others.length})</Button> : null}
                        <div className="mt-2 max-h-[200px] overflow-auto text-sm">{others.length ? others.map((s) => <label key={s.id} className="flex items-start gap-2 py-0.5"><input type="checkbox" checked={false} onChange={() => set({ picked: [...f.picked, String(s.id)] })} aria-label={`Thêm ${s.name} vào buổi`} className="mt-0.5 size-4 accent-brand" /><span>{s.name} · <span className="text-slate-500">{prog(s)}</span></span></label>) : (cls && !roster.length ? 'Lớp chưa có học viên.' : find.trim() ? 'Không tìm thấy học viên phù hợp.' : 'Không còn học viên nào để thêm.')}</div>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </fieldset>
            ) : null}
          </fieldset>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          {event?.attendance_url ? <a href={event.attendance_url} className="inline-flex min-h-[42px] items-center rounded-lg border border-slate-400 bg-white px-4 text-sm font-semibold text-slate-800 hover:border-brand">Điểm danh</a> : null}
          {cfg.student && event && canMove(event) ? <Button variant="secondary" onClick={() => onMove(event)}>Đổi giờ học</Button> : null}
          {cfg.student && event?.theory && event.confirm?.state === 'open' && !event.confirm.done ? <Button onClick={async () => { const r = await theoryRosterAction('confirm', event.id); if (r.ok) { dlg.current?.close(); refresh(); } else setErr(r.message); }}>Xác nhận tham gia</Button> : null}
          {cfg.admin && event && locked && event.adjust_revision && !adjusting ? <Button variant="secondary" onClick={() => { setAdjusting(true); set({ revision: event.adjust_revision ?? '' }); }}>Điều chỉnh giờ (có lý do)</Button> : null}
          {(canEdit) && !(theory && tab === 'students') ? <Button type="submit" disabled={busy}>{adjusting ? 'Lưu điều chỉnh' : 'Lưu lịch'}</Button> : null}
          {event && editable && !locked ? <Button variant="danger" disabled={busy} onClick={() => { dlg.current?.close(); onDelete(event); }}>Hủy buổi</Button> : null}
          <Button variant="secondary" onClick={() => dlg.current?.close()}>Đóng</Button>
        </div>
      </form>
    </dialog>
  );
}

interface Roster { canManage: boolean; students: { id: number; name: string; confirmed: boolean }[] }
function TheoryStudents({ id }: { id: number }) {
  const [d, setD] = useState<Roster | null>(null), [msg, setMsg] = useState('Đang tải…'), [q, setQ] = useState(''), [res, setRes] = useState<{ id: number; name: string; license: string; phone?: string; hasPlan?: boolean }[]>([]), [only, setOnly] = useState(false);
  const load = async () => { const r = await theoryRosterAction('roster', id); if (r.ok) { setD(r.data); setMsg(''); } else setMsg(r.message); };
  useEffect(() => { load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!q.trim()) { setRes([]); return; } const t = setTimeout(async () => { const r = await theoryRosterAction('candidates', id, { q }); if (r.ok) setRes(r.data); else setMsg(r.message); }, 250); return () => clearTimeout(t); }, [q, id]);
  const act = async (op: 'add' | 'staff_confirm' | 'remove', p: Parameters<typeof theoryRosterAction>[2], ok: string) => { setMsg('Đang xử lý…'); const r = await theoryRosterAction(op, id, p); if (r.ok) { setMsg(ok); setD(r.data); if (op === 'add') setQ((x) => x + ''); } else setMsg(r.message); };
  return (
    <div className="grid gap-2">
      <p role="status" className="m-0 min-h-[20px] text-sm text-slate-600">{msg}</p>
      <ul className="m-0 list-none p-0">{d?.students.map((s) => (
        <li key={s.id} className="flex flex-wrap items-center gap-2 border-t border-slate-100 py-1.5 text-sm"><span className="flex-1 font-semibold">{s.name}</span><Tag tone={s.confirmed ? 'ok' : 'neutral'}>{s.confirmed ? 'Đã xác nhận' : 'Chưa xác nhận'}</Tag>
          {d.canManage ? <><Button size="sm" variant="secondary" onClick={() => act('staff_confirm', { studentId: s.id, on: !s.confirmed }, 'Đã cập nhật xác nhận tham gia.')}>{s.confirmed ? 'Bỏ xác nhận' : 'Xác nhận hộ'}</Button><Button size="sm" variant="danger" onClick={async () => { if (await askConfirm('Bỏ học viên này khỏi buổi học?')) act('remove', { studentId: s.id }, 'Đã bỏ học viên khỏi buổi.'); }}>Bỏ</Button></> : null}</li>
      ))}{d && !d.students.length ? <li className="py-2 text-sm text-slate-500">Chưa có học viên nào trong buổi này.</li> : null}</ul>
      {d?.canManage ? (
        <div className="mt-2"><label className={lab}>Thêm học viên (tìm theo tên, số điện thoại hoặc mã hồ sơ)<input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Gõ để tìm…" autoComplete="off" className={cn(inp, 'font-normal')} /></label>
          <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} className="size-4 accent-brand" />Chỉ thêm vào buổi này (học bù), không xếp các buổi còn lại</label>
          <ul className="m-0 mt-1 list-none p-0">{res.map((s) => <li key={s.id} className="flex items-center gap-2 border-t border-slate-100 py-1.5 text-sm"><span className="flex-1">{s.name} · {s.license}{s.phone ? ` · ${s.phone}` : ''}{s.hasPlan ? ' · đã có lịch lý thuyết' : ''}</span><Button size="sm" onClick={() => act('add', { studentId: s.id, only }, 'Đã thêm học viên.')}>Thêm</Button></li>)}{q.trim() && !res.length ? <li className="py-1.5 text-sm text-slate-500">Không có học viên phù hợp (đúng hạng, đang học, chưa có trong buổi).</li> : null}</ul>
          <small className="text-xs text-slate-500">Mặc định học viên mới được xếp từ buổi này đủ số buổi hằng tuần và nhận thông báo kèm link học / địa chỉ.</small></div>
      ) : null}
    </div>
  );
}
