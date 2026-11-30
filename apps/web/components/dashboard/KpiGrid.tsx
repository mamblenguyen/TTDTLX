import { cn } from '@/components/ui/cn';

export interface Kpi { label: string; value: string; tone?: 'warn' | 'ok' }

/** Lưới ô số liệu: số lớn, nhãn nhỏ; sắc thái đỏ (cần chú ý) hoặc xanh (ổn). */
export function KpiGrid({ items }: { items: Kpi[] }) {
  return (
    <div className="mb-4 grid grid-cols-[repeat(auto-fit,minmax(min(100%,150px),1fr))] gap-3">
      {items.map((k) => (
        <div key={k.label} className="min-w-0 rounded-xl border border-slate-200 bg-white px-3.5 py-3">
          <b className={cn('block break-words text-2xl font-bold leading-tight tabular-nums text-slate-800 max-sm:text-[21px]', k.tone === 'warn' && 'text-danger', k.tone === 'ok' && 'text-success')}>{k.value}</b>
          <small className="mt-0.5 block text-[12.5px] leading-snug text-slate-500">{k.label}</small>
        </div>
      ))}
    </div>
  );
}

/** Tiêu đề nhỏ phân tách các nhóm thẻ ("Cần xử lý", "Theo dõi"…). */
export const GroupTitle = ({ children }: { children: string }) => (
  <h2 className="mb-2.5 mt-6 flex items-center gap-2.5 text-xs font-bold uppercase tracking-[.06em] text-slate-500 after:h-px after:flex-1 after:bg-slate-200">{children}</h2>
);
