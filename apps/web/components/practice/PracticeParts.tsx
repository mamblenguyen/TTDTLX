'use client';

import { useRef, useState } from 'react';
import { remindPracticeAction, wantSanThoAction } from '@/app/admin/(shell)/xep-thuc-hanh/actions';
import { Tag } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ConfirmForm } from '@/components/ui/ConfirmForm';
import { dmy } from '@/lib/format';
import { wdOf } from '@/lib/schedule';
import { adminUrl } from '@/lib/urls';

const WANT: [string, string][] = [['', 'Chưa hỏi'], ['yes', 'Có học'], ['no', 'Không học']];
const when = (s?: string) => (s ? `${wdOf(s.slice(0, 10))} ${dmy(s.slice(0, 10))} ${s.slice(11)}` : '');
const CATS: [string, string][] = [['sa_hinh', 'Gợi ý sa hình'], ['duong_truong', 'Gợi ý đường trường']];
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
  id: number; name: string; code?: string; license: string; owner?: string; theoryEnd?: string; early?: boolean; classId?: number; className?: string; needs: { text: string }[]; upcoming?: number; next?: string;
  sanTho?: { done: number; min: number; max: number; upcoming?: number; want: string; complete: boolean; open?: boolean } | null;
}
const Needs = ({ n }: { n: { text: string }[] }) => (n.length ? <span className="flex flex-wrap gap-1">{n.map((x, i) => <Tag key={i} tone="warn">{x.text}</Tag>)}</span> : <Tag tone="ok">Đủ</Tag>);

/** Bảng học viên chờ xếp thực hành: tick chọn nhiều người rồi "Xếp trọn gói" (xem trước cả gói); gợi ý từng người; nhắc học viên. */
export function QueueTable({ items }: { items: QueueItem[] }) {
  const pickable = items.map((s) => s.id), [sel, setSel] = useState<Set<number>>(new Set()), [days, setDays] = useState('14');
  const toggle = (id: number) => setSel((s) => { const x = new Set(s); if (x.has(id)) x.delete(id); else x.add(id); return x; });
  const href = adminUrl('xep-thuc-hanh', { plan: 1, days }) + [...sel].map((i) => `&ids=${i}`).join('');
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-3 text-sm">
        <label className="flex items-center gap-1.5">Xếp trong <select value={days} onChange={(e) => setDays(e.target.value)} className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-2">{[7, 14, 21, 30].map((n) => <option key={n} value={n}>{n} ngày tới</option>)}</select></label>
        <a href={href} aria-disabled={!sel.size} onClick={(e) => { if (!sel.size) e.preventDefault(); }} className={`inline-flex min-h-[36px] items-center rounded-lg border px-3 font-semibold ${sel.size ? 'border-brand bg-brand text-white' : 'pointer-events-none border-slate-300 bg-slate-100 text-slate-400'}`}>Xếp trọn gói cho học viên đã chọn ({sel.size})</a>
        <small className="text-slate-500">Tích chọn ở cột đầu tiên. Hệ thống đề xuất cả gói, bạn xem lại rồi mới lưu.</small>
      </div>
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full border-collapse text-left text-sm">
          <thead className="bg-slate-50 text-xs font-bold uppercase tracking-wide text-slate-500"><tr>
            <th className="px-3 py-2.5"><input type="checkbox" checked={pickable.length > 0 && sel.size === pickable.length} onChange={() => setSel(sel.size === pickable.length ? new Set() : new Set(pickable))} aria-label="Chọn tất cả học viên" className="size-4 accent-brand" /></th>
            <th className="px-3 py-2.5">Học viên</th><th className="px-3 py-2.5">Lớp</th><th className="px-3 py-2.5">Còn thiếu (bắt buộc)</th><th className="px-3 py-2.5">Sân thô (tự chọn)</th><th className="px-3 py-2.5">Đã xếp sắp tới</th><th className="px-3 py-2.5">Thao tác</th></tr></thead>
          <tbody>
            {items.map((s) => (
              <tr key={s.id} className="border-t border-slate-100 align-top">
                <td className="px-3 py-2.5"><input type="checkbox" checked={sel.has(s.id)} onChange={() => toggle(s.id)} aria-label={`Chọn ${s.name}`} className="size-4 accent-brand" /></td>
                <td className="px-3 py-2.5"><a className="font-semibold text-brand hover:underline" href={adminUrl('hoc-vien', { action: 'xem', id: s.id })}>{s.name}</a>{s.early ? <Tag tone="info" className="ml-1.5">Học sớm · lý thuyết đến {s.theoryEnd ? dmy(s.theoryEnd) : '—'}</Tag> : null}<small className="block text-slate-500">{[s.code, `Hạng ${s.license}`, s.owner].filter(Boolean).join(' · ')}</small>{s.early ? null : <small className="block text-slate-500">Xong lý thuyết {s.theoryEnd ? dmy(s.theoryEnd) : ''}</small>}</td>
                <td className="px-3 py-2.5">{s.classId ? s.className : <span className="text-slate-400">—</span>}</td>
                <td className="px-3 py-2.5"><Needs n={s.needs} /></td>
                <td className="px-3 py-2.5">{s.sanTho ? (
                  <>
                    <Tag tone={s.sanTho.complete ? 'ok' : s.sanTho.want === 'no' ? 'neutral' : 'info'}>{s.sanTho.done}/{s.sanTho.min}{s.sanTho.max > s.sanTho.min ? `–${s.sanTho.max}` : ''} buổi</Tag>{s.sanTho.upcoming ? <small className="ml-1">đã xếp {s.sanTho.upcoming}</small> : null}
                    <div className="mt-1"><WantSelect studentId={s.id} value={s.sanTho.want} /></div>
                    {s.sanTho.open && s.sanTho.want === 'yes' ? <a className="text-xs font-semibold text-brand hover:underline" href={adminUrl('xep-thuc-hanh', { id: s.id, loai: 'san_tho' })}>Gợi ý sân thô</a> : null}
                  </>) : <small>—</small>}</td>
                <td className="px-3 py-2.5">{s.upcoming ? <><strong>{s.upcoming}</strong> buổi<small className="block text-slate-500">{when(s.next)}</small></> : <span className="text-slate-400">Chưa có</span>}</td>
                <td className="px-3 py-2.5"><div className="flex flex-wrap items-center gap-1.5">
                  {CATS.filter(([k]) => !(s.early && k === 'duong_truong')).map(([k, l]) => <a key={k} href={adminUrl('xep-thuc-hanh', { id: s.id, loai: k })} className={linkBtn}>{l}</a>)}
                  <ConfirmForm action={remindPracticeAction} fields={{ studentId: s.id }} label="Nhắc học viên" variant="secondary" confirm={`Gửi nhắc phần thực hành còn thiếu cho ${s.name}?`} /></div></td>
              </tr>
            ))}
            {!items.length ? <tr><td colSpan={7} className="p-6 text-center text-slate-500">Không có học viên nào đang chờ xếp thực hành.</td></tr> : null}
          </tbody>
        </table>
      </div>
    </>
  );
}

export interface PlanRow { key: string; studentId: number; studentName: string; label: string; date: string; start: string; end: string; night?: boolean; teacherName: string; plate: string; category: string; joinSessionId?: number; seats: number; group?: string }

/** Danh sách các buổi đề xuất của xếp trọn gói: tick/bỏ tick; bỏ người mở buổi nhóm thì người ghép cũng bỏ theo. */
export function PlanPicker({ rows, max }: { rows: PlanRow[]; max: number }) {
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
      <label className="mb-3 flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={on.size === rows.length} onChange={(e) => setOn(e.target.checked ? new Set(rows.map((r) => r.key)) : new Set())} className="size-4 accent-brand" />Chọn hoặc bỏ chọn tất cả</label>
      {sids.map((sid) => {
        const mine = rows.filter((r) => r.studentId === sid);
        return (
          <section key={sid} className="mb-4 rounded-xl border border-slate-200 bg-white p-3.5"><h3 className="mb-2 mt-0 text-[15px] font-bold">{mine[0].studentName} <small className="font-normal text-slate-500">{mine.length} buổi</small></h3>
            {mine.map((r) => (
              <label key={r.key} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-slate-100 py-2 text-sm first:border-t-0">
                <input type="checkbox" name="pick" value={r.key} checked={on.has(r.key)} onChange={() => toggle(r)} className="size-4 accent-brand" />
                <span className="min-w-[120px] font-semibold">{r.label}</span><span>{wdOf(r.date)} {dmy(r.date)} · {r.start}–{r.end}{r.night ? <Tag tone="info" className="ml-1.5">buổi tối</Tag> : null}</span><span className="text-slate-600">{r.teacherName} · {r.plate}</span>
                <span className="text-xs text-slate-500">{r.category === 'san_tho' ? (r.joinSessionId ? `Ghép vào buổi đã có · ${r.seats}/${max} học viên` : r.group ? groupText(r) : '') : ''}</span>
              </label>
            ))}
          </section>
        );
      })}
      <p className="text-[13px] text-slate-500">Bỏ chọn người mở buổi sân thô nhóm thì những người ghép vào buổi đó cũng được bỏ chọn theo.</p>
      <Button type="submit" onClick={(e) => { if (!window.confirm('Xếp các buổi đã chọn và báo học viên một lượt?')) e.preventDefault(); }}>Xếp và báo học viên</Button>
    </div>
  );
}
