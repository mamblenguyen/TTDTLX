'use client';
import { useMemo, useState } from 'react';
import { Tag } from '@/components/ui/Badge';
import { dmy } from '@/lib/format';
import { wdOf } from '@/lib/schedule';

export interface PickupCand {
  sessionId: number; date: string; sameDay: boolean; daysBefore: number; start: string; end: string; newEnd: string; extra: number; pickupAt: string; arriveAt: string; learnAt: string;
  teacherName: string; plate: string; xe?: string; students: string[]; pickups: number; sameProvince: boolean; ok: boolean; reasons: string[]; noVehicle?: boolean;
  /** a = buổi đã đúng tuyến tỉnh; b = tuyến mở (ghép thì đặt tuyến); null = tuyến tỉnh khác. */ mode?: 'a' | 'b' | null; destination?: string; dropAt?: string; night?: boolean; nightFit?: boolean; kmShort?: boolean; warnings?: string[];
}

const addDays = (d: string, n: number) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
/** Thứ Hai của tuần chứa ngày d. */
const monday = (d: string) => addDays(d, -((new Date(d + 'T12:00:00Z').getUTCDay() + 6) % 7));
const HEAD = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const lastOfMonth = (m: string) => { const x = new Date(`${m}-01T12:00:00Z`); x.setUTCMonth(x.getUTCMonth() + 1, 0); return x.toISOString().slice(0, 10); };
const nextMonth = (m: string) => { const x = new Date(`${m}-01T12:00:00Z`); x.setUTCMonth(x.getUTCMonth() + 1, 1); return x.toISOString().slice(0, 7); };

/**
 * Lịch THÁNG đầy đủ (lưới 7 cột, cả điện thoại lẫn máy tính) các buổi DAT còn rước được, đến hết ngày học của học viên.
 * Bấm một buổi để chọn (ô chọn `datSessionId` của biểu mẫu); chi tiết buổi đang chọn hiện ngay bên dưới lịch.
 */
export function PickupCalendar({ items, from, learnDate, learnLabel, disabled, chieu = 'di', province = '' }: { items: PickupCand[]; from: string; learnDate: string; learnLabel: string; disabled: boolean; chieu?: 'di' | 've'; province?: string }) {
  const first = items.find((c) => c.ok) ?? null;
  const [sel, setSel] = useState<number | null>(first?.sessionId ?? null);
  const by = useMemo(() => { const m = new Map<string, PickupCand[]>(); for (const c of items) m.set(c.date, [...(m.get(c.date) ?? []), c]); return m; }, [items]);
  const months = useMemo(() => { const out: string[] = []; for (let m = (from < learnDate ? from : learnDate).slice(0, 7); m <= learnDate.slice(0, 7); m = nextMonth(m)) out.push(m); return out; }, [from, learnDate]);
  const cur = items.find((c) => c.sessionId === sel) ?? null;

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
        <span><i className="mr-1 inline-block size-2.5 rounded-sm border border-emerald-500 bg-emerald-50 align-middle" />Ghép được</span>
        <span><i className="mr-1 inline-block size-2.5 rounded-sm border border-amber-500 bg-amber-50 align-middle" />Chưa ghép được</span>
        <span><i className="mr-1 inline-block size-2.5 rounded-sm bg-brand align-middle" />Ngày học: {learnLabel}</span>
        <span className="text-slate-500">Bấm vào buổi DAT để chọn và xem chi tiết bên dưới lịch.</span>
      </div>
      {months.map((m) => {
        const days: string[] = [];
        for (let d = monday(`${m}-01`), end = addDays(monday(lastOfMonth(m)), 6); d <= end; d = addDays(d, 1)) days.push(d);
        return (
          <div key={m} className="mb-4" data-month={m}>
            <div className="mb-1.5 text-sm font-bold text-slate-700">Tháng {Number(m.slice(5, 7))}/{m.slice(0, 4)}</div>
            <div className="mb-1 grid grid-cols-7 gap-1 text-center text-[11px] font-bold text-slate-500 sm:gap-1.5 sm:text-xs">{HEAD.map((h) => <div key={h}>{h}</div>)}</div>
            <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
              {days.map((d) => {
                if (d.slice(0, 7) !== m) return <div key={d} aria-hidden="true" />;
                const list = by.get(d) ?? [], isLearn = d === learnDate, out = d > learnDate || d < from;
                return (
                  <div key={d} className={`min-h-[60px] rounded-lg border p-1 sm:min-h-[84px] sm:p-1.5 ${isLearn ? 'border-brand bg-brand/5' : out ? 'border-slate-100 bg-slate-50/60 opacity-60' : 'border-slate-200 bg-white'}`}>
                    <div className="mb-0.5 flex items-center justify-between text-[11px] font-bold text-slate-500">
                      <span>{Number(d.slice(8))}</span>
                      {isLearn ? <span className="rounded bg-brand px-1 text-[9px] leading-4 text-white sm:px-1.5 sm:text-[10px]"><span className="sm:hidden">Học</span><span className="hidden sm:inline">Ngày học</span></span> : null}
                    </div>
                    <div className="grid gap-0.5 sm:gap-1">
                      {list.map((c) => (
                        <label key={c.sessionId} className="block">
                          <input type="radio" name="datSessionId" value={c.sessionId} disabled={!c.ok || disabled} checked={sel === c.sessionId && c.ok && !disabled} onChange={() => setSel(c.sessionId)} className="peer sr-only" aria-label={`Buổi DAT ${dmy(c.date)} ${c.start}`} />
                          <span className={`block cursor-pointer rounded-md border px-1 py-0.5 text-[10px] leading-tight peer-checked:ring-2 peer-checked:ring-brand peer-focus-visible:ring-2 peer-focus-visible:ring-brand peer-disabled:cursor-not-allowed sm:px-1.5 sm:py-1 sm:text-[12px] ${c.ok ? 'border-emerald-500 bg-emerald-50 text-emerald-900' : 'border-amber-500 bg-amber-50 text-amber-900'}`}
                            onClick={() => { if (!c.ok || disabled) setSel(c.sessionId); }}>
                            <strong>{c.start}</strong><span className="hidden sm:inline">–{c.newEnd || c.end}</span><span className="hidden truncate sm:block">{c.teacherName}</span>{c.noVehicle ? <span className="block font-bold text-amber-800">Thiếu xe</span> : c.mode === 'b' ? <span className="hidden font-semibold text-sky-800 sm:block">Tuyến mở</span> : c.destination ? <span className="hidden truncate sm:block">→ {c.destination}</span> : null}
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
      {cur ? (
        <div role="status" className="mt-1 rounded-xl border border-slate-300 bg-slate-50 p-3 text-sm leading-snug text-slate-700" data-pickup-detail>
          <strong className="block text-[14px] text-slate-900">{wdOf(cur.date)} {dmy(cur.date)} · DAT {cur.start}–{cur.end}</strong>
          <span className="block">{chieu === 've' ? 'Chở về sau buổi học' : cur.sameDay ? 'Cùng ngày học' : <strong className="text-amber-800">Đón trước {cur.daysBefore} ngày (học viên lên trung tâm trước ngày học)</strong>}</span>
          <span className="block">Tuyến: {cur.mode === 'a' ? <strong>{cur.destination || province} (đúng tỉnh)</strong> : cur.mode === 'b' ? <strong className="text-sky-800">chưa chốt – ghép sẽ đặt tuyến {province}, báo thầy và học viên DAT (giờ học của họ không đổi)</strong> : <strong className="text-amber-800">{cur.destination} (tỉnh khác)</strong>}</span>
          <span className="block">Giáo viên: <strong>{cur.teacherName}</strong> · Xe: {cur.xe || cur.plate || '—'}</span>
          <span className="block">Học viên DAT: {cur.students.join(', ') || '—'}</span>
          <span className="block">Thời gian rước: <strong>{cur.extra} phút</strong> → kết thúc {cur.newEnd || '—'}</span>
          <span className="block">{chieu === 've' ? <>Chở về: xuất phát ở trung tâm khoảng {cur.pickupAt || '—'}, tới nơi khoảng {cur.dropAt || '—'}</> : <>Đón học viên khoảng {cur.pickupAt || '—'}, về trung tâm {cur.arriveAt || '—'}{cur.learnAt ? `, học ${cur.learnAt}` : ''}</>}</span>
          <span className="mt-1.5 flex flex-wrap gap-1">
            {cur.ok ? <Tag tone="ok">Ghép được</Tag> : cur.reasons.map((x, i) => <Tag key={i} tone="warn">{x}</Tag>)}
            {cur.pickups ? <Tag tone="info">Đã rước {cur.pickups} người</Tag> : null}{cur.sameProvince ? <Tag tone="info">Cùng tỉnh</Tag> : null}
            {cur.nightFit ? <Tag tone="ok">DAT tối – học viên DAT còn thiếu giờ đêm</Tag> : null}{(cur.warnings ?? []).map((x, i) => <Tag key={'w' + i} tone="warn">{x}</Tag>)}
          </span>
        </div>
      ) : <p className="mt-1 text-[13px] text-slate-500">Chưa chọn buổi DAT nào. Bấm vào một buổi trên lịch.</p>}
    </div>
  );
}
