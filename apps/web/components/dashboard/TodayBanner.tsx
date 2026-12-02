import { PickupBox } from '@/components/schedule/PickupBox';
import { cn } from '@/components/ui/cn';
import { dmy, weekdayOf } from '@/lib/format';
import { adminUrl } from '@/lib/urls';
import type { MineSession } from '@/types/dashboard';

const range = (s: { start: string; end: string }) => `${s.start || '—'}${s.end ? `–${s.end}` : ''}`;

/** Biểu ngữ "Hôm nay": vào là biết hôm nay có buổi hay không, buổi tiếp theo là khi nào. */
export function TodayBanner({ role, today, items, next }: { role: 'teacher' | 'scheduler' | 'student'; today: string; items: MineSession[]; next: MineSession | null }) {
  const teacher = role === 'teacher', student = role === 'student', noun = teacher ? 'buổi dạy' : 'buổi học', n = items.length;
  const title = (s: MineSession) => s.className || s.type;
  const detail = (s: MineSession) => [s.type, !teacher && !student && s.teacher ? `GV ${s.teacher}` : '', s.vehicle ? `Xe ${s.vehicle}` : '', s.place].filter(Boolean).join(' · ');
  return (
    <section aria-label="Lịch hôm nay" className={cn('mb-3.5 flex flex-wrap items-center gap-x-5 gap-y-2.5 rounded-xl border px-[18px] py-3.5', n ? 'border-emerald-200 bg-emerald-50' : 'border-slate-200 bg-slate-50')}>
      <div className="text-[26px] leading-none" aria-hidden="true">{n ? '📅' : '😌'}</div>
      <div className="min-w-[240px] flex-1">
        <h3 className="m-0 text-xs font-bold uppercase tracking-[.06em] text-slate-500">Hôm nay · {weekdayOf(today)}, {dmy(today)}</h3>
        <div className="mb-2 mt-0.5 text-[19px] font-bold leading-tight text-slate-800">
          {n ? `Hôm nay ${teacher || student ? 'bạn CÓ' : 'có'} ${n} ${noun}${teacher || student ? '' : ' trong lịch'}` : `Hôm nay ${teacher || student ? 'bạn KHÔNG có' : 'không có'} ${noun}${teacher || student ? '' : ' nào trong lịch'}`}
        </div>
        {n ? (
          <div className="flex flex-wrap gap-2">
            {items.map((s) => <div key={s.id} className="rounded-[10px] border border-emerald-200 bg-white px-3 py-1.5 text-[13.5px]"><b className="text-sm">{range(s)}</b> · {title(s)}{detail(s) ? ` · ${detail(s)}` : ''}</div>)}
          </div>
        ) : next ? (
          <div className="text-sm text-slate-600">{noun[0].toUpperCase() + noun.slice(1)} tiếp theo: <b>{weekdayOf(next.date)}, {dmy(next.date)} · {range(next)}</b> · {title(next)}</div>
        ) : <div className="text-sm text-slate-600">Chưa có {noun} nào sắp tới.</div>}
      </div>
    </section>
  );
}

/** Thẻ lớn cho từng buổi dạy hôm nay của giáo viên, kèm nút điểm danh một chạm. */
export function TodayCards({ items }: { items: MineSession[] }) {
  if (!items.length) return null;
  return (
    <section aria-label="Việc hôm nay" className="mb-3.5 grid grid-cols-[repeat(auto-fit,minmax(min(100%,320px),1fr))] gap-3">
      {items.map((s) => {
        const done = !!s.attended, ready = !!s.ended, href = adminUrl('lich-nghiep-vu', { session_id: s.id });
        const chips = [s.students ? `${s.students} học viên` : '', s.vehicle ? `Xe ${s.vehicle}` : '', s.place, s.type].filter(Boolean);
        return (
          <article key={s.id} className={cn('flex flex-col gap-2 rounded-xl border border-l-4 border-slate-200 bg-white p-4', done ? 'border-l-emerald-600' : ready ? 'border-l-red-600' : 'border-l-slate-300')}>
            <div className="text-[22px] font-bold leading-none tabular-nums text-slate-800">{range(s)}</div>
            <div className="text-base font-semibold text-slate-800">{s.className || s.type}</div>
            <div className="flex flex-wrap gap-1.5">{chips.map((c) => <span key={c} className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[13px] text-slate-700">{c}</span>)}</div>
            <PickupBox pickups={s.pickups} source={s.pickupSource} />
            <a href={href} className={cn('flex min-h-[46px] items-center justify-center rounded-[10px] px-3.5 text-center text-[15px] font-bold', done ? 'bg-emerald-50 text-emerald-800' : 'bg-brand text-white hover:bg-brand-hover')}>
              {done ? '✓ Đã điểm danh — xem lại' : ready ? 'Điểm danh ngay' : 'Xem danh sách học viên'}
            </a>
            {!done && !ready ? <span className="text-[13px] text-slate-500">Điểm danh được sau {s.end || 'giờ kết thúc'}.</span> : null}
          </article>
        );
      })}
    </section>
  );
}
