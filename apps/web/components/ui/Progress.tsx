import { cn } from './cn';

/** Thanh tiến độ phần trăm; null = chưa có dữ liệu. */
export function Progress({ percent, caption }: { percent: number | null | undefined; caption?: string }) {
  if (percent === null || percent === undefined) return <span className="text-slate-400">—</span>;
  const p = Math.max(0, Math.min(100, Math.trunc(percent)));
  return (
    <div className="min-w-[120px]">
      <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={p} className="h-2 overflow-hidden rounded-full bg-slate-200">
        <span className={cn('block h-full rounded-full', p === 100 ? 'bg-emerald-600' : p >= 50 ? 'bg-amber-500' : 'bg-brand')} style={{ width: `${p}%` }} />
      </div>
      <small className="mt-0.5 block text-xs text-slate-500">{caption ? `${caption} · ` : ''}{p}%</small>
    </div>
  );
}
