'use client';

import { useEffect, useRef, useState } from 'react';
import { remindPracticeAction, wantSanThoAction } from '@/app/admin/(shell)/xep-thuc-hanh/actions';
import { checkSlotAction } from '@/app/admin/(shell)/xep-thuc-hanh/picker-actions';
import { DatePickDialog } from '@/components/practice/DatePickDialog';
import { canMove, clashes, groupStudents, moveRows, movingKeys } from '@/lib/plan-edit';
import { Tag } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ConfirmForm } from '@/components/ui/ConfirmForm';
import { dmy } from '@/lib/format';
import { wdOf } from '@/lib/schedule';
import { adminUrl } from '@/lib/urls';
import { confirmClick } from '@/components/ui/dialog';
import { HangFilter } from '@/components/ui/HangFilter';

const WANT: [string, string][] = [['', 'Học theo khóa'], ['yes', 'Có học'], ['no', 'Miễn sân thô']];
const when = (s?: string) => (s ? `${wdOf(s.slice(0, 10))} ${dmy(s.slice(0, 10))} ${s.slice(11)}` : '');
/** Nút gợi ý theo phần học viên còn thiếu (loai của need): hạng A/A1 chỉ còn thi thử thì không hiện sa hình/đường trường. */
const CATS: [string, string, string[]][] = [['sa_hinh', 'Gợi ý sa hình', ['sa_hinh']], ['duong_truong', 'Gợi ý đường trường', ['duong_truong', 'ban_dem']], ['thi_thu', 'Xếp thi thử (chung 1 buổi)', ['thi_thu']]];
const linkBtn = 'inline-flex min-h-[34px] items-center rounded-lg border border-slate-400 bg-white px-3 text-xs font-semibold text-slate-800 hover:border-brand hover:text-brand';

/** Chọn học sân thô của học viên; đổi là lưu ngay. */
export function WantSelect({ studentId, value }: { studentId: number; value: string }) {
  const ref = useRef<HTMLFormElement>(null);
  return (
    <form ref={ref} action={wantSanThoAction}>
      <input type="hidden" name="studentId" value={studentId} />
      <select name="want" defaultValue={value} onChange={() => ref.current?.requestSubmit()} aria-label="Học sân thô" className="min-h-[34px] rounded-lg border border-slate-300 bg-white px-2 text-sm">{WANT.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
    </form>
  );
}

export interface QueueItem {
  id: number; name: string; code?: string; license: string; owner?: string; theoryEnd?: string; early?: boolean; classId?: number; className?: string; needs: { text: string; loai?: string }[]; plan?: { sa_hinh: number; duong_truong: number }; /** Sa hình không bắt buộc: số buổi có thể xếp thêm khi học viên muốn học. */ saHinhThem?: number; upcoming?: number; next?: string;
  sanTho?: { done: number; min: number; max: number; upcoming?: number; want: string; complete: boolean; open?: boolean; /** Được miễn hoặc đã chuyển DAT. */ thoi?: boolean } | null;
}
const Needs = ({ n }: { n: { text: string }[] }) => (n.length ? <span className="flex flex-wrap gap-1">{n.map((x, i) => <Tag key={i} tone="warn">{x.text}</Tag>)}</span> : <Tag tone="ok">Đủ</Tag>);

/** Bảng học viên chờ xếp thực hành: tick chọn nhiều người rồi "Xếp trọn gói" (xem trước cả gói); gợi ý từng người; nhắc học viên. */
export function QueueTable({ items, earlyDat = false }: { items: QueueItem[]; earlyDat?: boolean }) {
  const hasThi = items.some((s) => s.needs.some((n) => n.loai === 'thi_thu')), pickable = items.map((s) => s.id), [sel, setSel] = useState<Set<number>>(new Set()), [days, setDays] = useState('14');
  // đổi bộ lọc hạng: bỏ chọn các học viên đang bị ẩn để không xếp nhầm người ngoài bộ lọc
  useEffect(() => {
    const prune = () => setSel((s) => { const keep = new Set(Array.from(document.querySelectorAll<HTMLElement>('#hang-queue tbody tr[data-id]')).filter((r) => r.style.display !== 'none').map((r) => Number(r.dataset.id))); const n = new Set([...s].filter((i) => keep.has(i))); return n.size === s.size ? s : n; });
    window.addEventListener('hang-filter', prune); return () => window.removeEventListener('hang-filter', prune);
  }, []);
  const toggle = (id: number) => setSel((s) => { const x = new Set(s); if (x.has(id)) x.delete(id); else x.add(id); return x; });
  // số buổi sa hình / DAT chọn riêng từng học viên (không nhập = xếp đủ phần còn thiếu)
  const [cnt, setCnt] = useState<Record<string, string>>({});
  // Sa hình và DAT là hai gói riêng: mỗi nút chỉ xếp một loại (xếp song song, không cần xong sa hình)
  const hrefFor = (c: 'sa_hinh' | 'duong_truong') => adminUrl('xep-thuc-hanh', { plan: 1, days, loai: c }) + [...sel].map((i) => `&ids=${i}`).join('') + ([...sel].some((i) => (cnt[`${i}_${c}`] ?? '') !== '') ? '&cnt_set=1' + [...sel].filter((i) => (cnt[`${i}_${c}`] ?? '') !== '').map((i) => `&n_${i}_${c}=${encodeURIComponent(cnt[`${i}_${c}`])}`).join('') : '');
  const planBtn = (c: 'sa_hinh' | 'duong_truong', label: string) => <a key={c} href={hrefFor(c)} aria-disabled={!sel.size} onClick={(e) => { if (!sel.size) e.preventDefault(); }} className={`inline-flex min-h-[36px] items-center rounded-lg border px-3 font-semibold ${sel.size ? 'border-brand bg-brand text-white' : 'pointer-events-none border-slate-300 bg-slate-100 text-slate-400'}`}>{label}{sel.size ? ` (${sel.size})` : ''}</a>;
  const setN = (id: number, c: string, v: string, max: number) => setCnt((m) => ({ ...m, [`${id}_${c}`]: v === '' ? '' : String(Math.max(0, Math.min(max, Math.trunc(Number(v)) || 0))) }));
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-3 text-sm">
        <label className="flex items-center gap-1.5">Xếp trong <select value={days} onChange={(e) => setDays(e.target.value)} className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-2">{[7, 14, 21, 30].map((n) => <option key={n} value={n}>{n} ngày tới</option>)}</select></label>
        {planBtn('sa_hinh', 'Xếp trọn gói sa hình')}{planBtn('duong_truong', 'Xếp trọn gói DAT')}
        {hasThi ? <><a href={adminUrl('xep-thuc-hanh', { nhom: 'thi_thu' }) + [...sel].map((i) => `&ids=${i}`).join('')} aria-disabled={!sel.size} onClick={(e) => { if (!sel.size) e.preventDefault(); }} className={`inline-flex min-h-[36px] items-center rounded-lg border px-3 font-semibold ${sel.size ? 'border-brand bg-white text-brand' : 'pointer-events-none border-slate-200 bg-slate-100 text-slate-400'}`}>Ghép vào buổi thi thử{sel.size ? ` (${sel.size})` : ''}</a>
        <a href={adminUrl('xep-thuc-hanh', { nhom: 'thi_thu' })} className="inline-flex min-h-[36px] items-center rounded-lg border border-slate-400 bg-white px-3 font-semibold text-slate-800 hover:border-brand hover:text-brand">+ Mở buổi thi thử mới</a></> : null}
        <small className="text-slate-500">Tích chọn ở cột đầu tiên; ô số buổi Sa hình / DAT để trống = xếp đủ phần còn thiếu, hoặc nhập số buổi riêng cho từng người. Hệ thống đề xuất cả gói, bạn xem lại rồi mới lưu.</small>
      </div>
      <HangFilter scope="#hang-queue" className="mb-3" />
      <div id="hang-queue" className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="rtable w-full border-collapse text-left text-sm">
          <thead className="bg-slate-50 text-xs font-bold uppercase tracking-wide text-slate-500"><tr>
            <th className="px-3 py-2.5"><input type="checkbox" checked={pickable.length > 0 && sel.size > 0} onChange={() => setSel(sel.size ? new Set() : new Set(Array.from(document.querySelectorAll<HTMLElement>('#hang-queue tbody tr[data-id]')).filter((r) => r.style.display !== 'none').map((r) => Number(r.dataset.id))))} aria-label="Chọn tất cả học viên" className="size-4 accent-brand" /></th>
            <th className="px-3 py-2.5">Học viên</th><th className="px-3 py-2.5">Lớp</th><th className="px-3 py-2.5">Còn thiếu (bắt buộc)</th><th className="px-3 py-2.5">Đã xếp sắp tới</th><th className="px-3 py-2.5">Thao tác</th></tr></thead>
          <tbody>
            {items.map((s) => (
              <tr key={s.id} data-id={s.id} data-hang={s.license || ''} className="border-t border-slate-100 align-top">
                <td className="px-3 py-2.5"><input type="checkbox" checked={sel.has(s.id)} onChange={() => toggle(s.id)} aria-label={`Chọn ${s.name}`} className="size-4 accent-brand" /></td>
                <td className="px-3 py-2.5"><a className="font-semibold text-brand hover:underline" href={adminUrl('hoc-vien', { action: 'xem', id: s.id })}>{s.name}</a>{s.early ? <Tag tone="info" className="ml-1.5">Học sớm · lý thuyết đến {s.theoryEnd ? dmy(s.theoryEnd) : '—'}</Tag> : null}<small className="block text-slate-500">{[s.code, `Hạng ${s.license}`, s.owner].filter(Boolean).join(' · ')}</small>{s.early ? null : <small className="block text-slate-500">Xong lý thuyết {s.theoryEnd ? dmy(s.theoryEnd) : ''}</small>}</td>
                <td className="px-3 py-2.5">{s.classId ? s.className : <span className="text-slate-400">—</span>}</td>
                <td className="px-3 py-2.5"><Needs n={s.needs} />{s.plan && (s.plan.sa_hinh > 0 || s.plan.duong_truong > 0) ? <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1.5 text-[13px] text-slate-600">{([['sa_hinh', 'Sa hình', s.plan.sa_hinh], ['duong_truong', 'DAT', s.plan.duong_truong]] as const).filter(([, , max]) => max > 0).map(([c, l, max]) => <label key={c} className="flex items-center gap-1.5">{l}<input type="number" min={0} max={max} inputMode="numeric" value={cnt[`${s.id}_${c}`] ?? ''} placeholder={String(max)} onChange={(e) => setN(s.id, c, e.target.value, max)} aria-label={`Số buổi ${l} của ${s.name}`} className="min-h-[32px] w-16 rounded-lg border border-slate-300 bg-white px-2 text-sm" /><small className="text-slate-500">/ {max} buổi</small></label>)}</div> : null}</td>
                <td className="px-3 py-2.5">{s.upcoming ? <><strong>{s.upcoming}</strong> buổi<small className="block text-slate-500">{when(s.next)}</small></> : <span className="text-slate-400">Chưa có</span>}</td>
                <td className="px-3 py-2.5"><div className="flex flex-wrap items-center gap-1.5">
                  {CATS.filter(([k, , need]) => s.needs.some((n) => n.loai && need.includes(n.loai)) && !(s.early && k === 'duong_truong' && !earlyDat)).map(([k, l]) => <a key={k} href={adminUrl('xep-thuc-hanh', { id: s.id, loai: k })} className={linkBtn}>{l}</a>)}
                  {s.saHinhThem ? <a href={adminUrl('xep-thuc-hanh', { id: s.id, loai: 'sa_hinh' })} title="Sa hình không bắt buộc, chỉ xếp khi học viên muốn học" className={linkBtn}>Gợi ý sa hình</a> : null}
                  {s.early && !earlyDat && s.needs.some((n) => n.loai === 'duong_truong') ? <small className="text-slate-500" title="Học sớm chỉ được sân thô và sa hình; đường trường (DAT) mở khi xong lý thuyết">DAT mở sau {s.theoryEnd ? dmy(s.theoryEnd) : 'khi xong lý thuyết'}</small> : null}
                  <ConfirmForm action={remindPracticeAction} fields={{ studentId: s.id }} label="Nhắc học viên" variant="secondary" confirm={`Gửi nhắc phần thực hành còn thiếu cho ${s.name}?`} /></div></td>
              </tr>
            ))}
            {!items.length ? <tr><td colSpan={6} className="p-6 text-center text-slate-500">Không có học viên nào đang chờ xếp thực hành.</td></tr> : null}
          </tbody>
        </table>
      </div>
    </>
  );
}

export interface PlanRow { teacherId?: number; vehicleId?: number; key: string; studentId: number; studentName: string; label: string; date: string; start: string; end: string; night?: boolean; teacherName: string; plate: string; category: string; joinSessionId?: number; seats: number; group?: string }

/** Danh sách các buổi đề xuất của xếp trọn gói: tick/bỏ tick; bỏ người mở buổi nhóm thì người ghép cũng bỏ theo. */
export function PlanPicker({ rows: initial, max }: { rows: PlanRow[]; max: number }) {
  const [rows, setRows] = useState<PlanRow[]>(initial), [edit, setEdit] = useState<PlanRow | null>(null);
  const today = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);   // ngày hôm nay theo giờ Việt Nam
  const asEdit = (r: PlanRow) => ({ key: r.key, studentId: r.studentId, studentName: r.studentName, category: r.category, date: r.date, start: r.start, end: r.end, teacherId: r.teacherId ?? 0, teacherName: r.teacherName, vehicleId: r.vehicleId ?? 0, joinSessionId: r.joinSessionId, group: r.group, seats: r.seats });
  /** Lý do không đổi sang `date` được: trùng với các buổi khác trong bản xem trước, hoặc trùng lịch thật (thầy, xe, học viên, khung dạy) theo máy chủ. */
  const validate = async (r: PlanRow, date: string): Promise<string[]> => {
    const local = clashes(rows.map(asEdit), r.key, date); if (local.length) return local;
    const res = await checkSlotAction({ studentIds: groupStudents(rows.map(asEdit), r.key), teacherId: r.teacherId ?? 0, vehicleId: r.vehicleId ?? 0, category: r.category, date, start: r.start, end: r.end });
    return res.ok ? [] : [res.message];
  };
  const slim = rows.map((i) => ({ key: i.key, studentId: i.studentId, category: i.category, date: i.date, start: i.start, end: i.end, teacherId: i.teacherId, vehicleId: i.vehicleId, joinSessionId: i.joinSessionId, group: i.group, seats: i.seats }));
  const [on, setOn] = useState<Set<string>>(new Set(rows.map((r) => r.key)));
  const lead = (g?: string) => rows.find((r) => r.group === g && r.seats === 1);
  const toggle = (r: PlanRow) => setOn((s) => {
    const x = new Set(s), checked = !x.has(r.key);
    if (checked) x.add(r.key); else x.delete(r.key);
    if (r.group) for (const o of rows) if (o.group === r.group) { if (!checked && r.seats === 1) x.delete(o.key); if (checked && r.seats !== 1) { const l = lead(r.group); if (l) x.add(l.key); } }
    return x;
  });
  const sids = [...new Set(rows.map((r) => r.studentId))];
  /** Buổi sân thô nhóm mới trong gói: ghi rõ những ai học chung (cùng giờ, cùng thầy, cùng xe là MỘT buổi). */
  const groupText = (r: PlanRow) => { const names = [...new Set(rows.filter((o) => o.group === r.group).map((o) => o.studentName))]; return names.length > 1 ? `1 buổi học chung: ${names.join(' + ')} (${names.length}/${max} học viên)` : `Mở buổi nhóm mới (chưa có ai ghép, tối đa ${max})`; };
  return (
    <div>
      <input type="hidden" name="data" value={JSON.stringify(slim)} />
      {edit ? <DatePickDialog teacherId={edit.teacherId ?? 0} teacherName={edit.teacherName} current={edit.date} today={today} title={`Chọn ngày khác: ${edit.label} của ${movingKeys(rows.map(asEdit), edit.key).length > 1 ? 'buổi nhóm' : edit.studentName}`} validate={(d) => validate(edit, d)} onClose={() => setEdit(null)} onPick={(d) => { setRows((cur) => moveRows(cur.map(asEdit), edit.key, d).map((x) => ({ ...cur.find((c) => c.key === x.key)!, date: x.date }))); setEdit(null); }} /> : null}
      <label className="mb-3 flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={on.size === rows.length} onChange={(e) => setOn(e.target.checked ? new Set(rows.map((r) => r.key)) : new Set())} className="size-4 accent-brand" />Chọn hoặc bỏ chọn tất cả</label>
      {sids.map((sid) => {
        const mine = rows.filter((r) => r.studentId === sid);
        return (
          <section key={sid} className="mb-4 rounded-xl border border-slate-200 bg-white p-3.5"><h3 className="mb-2 mt-0 text-[15px] font-bold">{mine[0].studentName} <small className="font-normal text-slate-500">{mine.length} buổi</small></h3>
            {mine.map((r) => (
              <label key={r.key} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-slate-100 py-2 text-sm first:border-t-0">
                <input type="checkbox" name="pick" value={r.key} checked={on.has(r.key)} onChange={() => toggle(r)} className="size-4 accent-brand" />
                <span className="min-w-[120px] font-semibold">{r.label}</span><span>{r.teacherId && canMove(asEdit(r)) ? <button type="button" title="Bấm để chọn ngày khác (xem lịch thầy)" onClick={(e) => { e.preventDefault(); setEdit(r); }} className="rounded-md border border-slate-300 bg-white px-1.5 py-0.5 font-semibold text-brand hover:border-brand">{wdOf(r.date)} {dmy(r.date)} ✎</button> : <>{wdOf(r.date)} {dmy(r.date)}</>} · {r.start}–{r.end}{r.night ? <Tag tone="info" className="ml-1.5">buổi tối</Tag> : null}</span><span className="text-slate-600">{r.teacherName} · {r.plate}</span>
                <span className="text-xs text-slate-500">{r.category === 'san_tho' ? (r.joinSessionId ? `Ghép vào buổi đã có · ${r.seats}/${max} học viên` : r.group ? groupText(r) : '') : ''}</span>
              </label>
            ))}
          </section>
        );
      })}
      <p className="text-[13px] text-slate-500">Bỏ chọn người mở buổi sân thô nhóm thì những người ghép vào buổi đó cũng được bỏ chọn theo.</p>
      <Button type="submit" onClick={confirmClick('Xếp các buổi đã chọn và báo học viên một lượt?')}>Xếp và báo học viên</Button>
    </div>
  );
}
