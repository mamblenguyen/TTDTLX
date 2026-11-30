import { badgeText } from '@/lib/format';
import { cn } from './cn';

/** Huy hiệu số đỏ (số đơn cần xử lý). Ẩn khi bằng 0. */
export function CountBadge({ n, className }: { n: number; className?: string }) {
  if (!(n > 0)) return null;
  return <span aria-label={`${n} đơn cần xử lý`} className={cn('ml-1.5 inline-grid min-w-[18px] place-items-center rounded-full bg-red-600 px-1 text-[11px] font-bold leading-[18px] text-white', className)}>{badgeText(n)}</span>;
}

type Tone = 'neutral' | 'bad' | 'warn' | 'ok' | 'info';
const TONE: Record<Tone, string> = { neutral: 'bg-slate-100 text-slate-700', bad: 'bg-red-50 text-danger', warn: 'bg-amber-50 text-amber-800', ok: 'bg-emerald-50 text-emerald-800', info: 'bg-blue-50 text-blue-800' };

/** Nhãn nhỏ theo sắc thái (trạng thái, số lượng). */
export function Tag({ tone = 'neutral', children, className }: { tone?: Tone; children: React.ReactNode; className?: string }) {
  return <span className={cn('inline-block whitespace-nowrap rounded-full px-2.5 text-xs font-semibold leading-6', TONE[tone], className)}>{children}</span>;
}
