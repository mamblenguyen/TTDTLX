import { AppLink } from '@/components/ui/AppLink';
import type { ReactNode } from 'react';
import { Tag } from './Badge';
import { Card } from './Card';
import { cn } from './cn';

/** Thẻ có tiêu đề, số lượng (đỏ/vàng khi cần chú ý), mô tả ngắn và liên kết "xem tất cả". */
export function Panel({ title, count, tone, sub, more, full, children }: { title: string; count?: number | string; tone?: 'bad' | 'warn'; sub?: string; more?: { href: string; label: string }; full?: boolean; children: ReactNode }) {
  return (
    <Card className={cn('min-w-0 p-4 sm:px-[18px]', full && 'md:col-span-2')}>
      <div className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <h2 className="m-0 text-[15px] font-bold text-slate-800">{title}</h2>
        {count !== undefined && count !== '' ? <Tag tone={tone ?? 'neutral'}>{count}</Tag> : null}
        {more ? <AppLink href={more.href} className="ml-auto whitespace-nowrap text-[13px] font-semibold text-blue-700 hover:underline">{more.label}</AppLink> : null}
      </div>
      {sub ? <p className="mb-2 mt-0 text-[13px] leading-normal text-slate-500">{sub}</p> : null}
      {children}
    </Card>
  );
}

/** Một hàng trong danh sách: [nội dung + dòng phụ] [thao tác]. */
export function Row({ title, meta, tags, actions, when, extra }: { title: string; meta?: (string | undefined)[]; tags?: ReactNode; actions?: ReactNode; when?: (string | undefined)[]; extra?: ReactNode }) {
  return (
    <li className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 border-t border-slate-100 py-2.5 first:border-t-0">
      <div className="min-w-0 flex-1 basis-60 leading-snug">
        {when?.some(Boolean) ? <span className="mr-2 whitespace-nowrap text-[13px] font-semibold tabular-nums text-brand">{when.filter(Boolean).join(' ')}</span> : null}
        <strong className="text-sm font-semibold text-slate-800">{title}</strong> {tags}
        {(meta ?? []).filter(Boolean).map((m, i) => <span key={i} className="mt-0.5 block text-[12.5px] leading-snug text-slate-500">{m}</span>)}
        {extra}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-1.5">{actions}</div> : null}
    </li>
  );
}
export const List = ({ children }: { children: ReactNode }) => <ul className="m-0 list-none p-0">{children}</ul>;
export const Empty = ({ children }: { children: ReactNode }) => <p className="mb-0 mt-1 text-sm text-slate-500">{children}</p>;

/** Liên kết trông như nút nhỏ (đi tới trang khác). */
export function LinkButton({ href, children, primary }: { href: string; children: ReactNode; primary?: boolean }) {
  return <AppLink href={href} className={cn('inline-flex min-h-[34px] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors', primary ? 'border-brand bg-brand text-white hover:border-brand-hover hover:bg-brand-hover' : 'border-slate-400 bg-white text-slate-800 hover:border-brand hover:bg-brand-soft hover:text-brand')}>{children}</AppLink>;
}
