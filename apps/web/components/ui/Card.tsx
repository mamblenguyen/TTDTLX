import type { HTMLAttributes } from 'react';
import { cn } from './cn';

/** Khối nội dung nền trắng, bo góc, viền mảnh. */
export function Card({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div {...rest} className={cn('rounded-xl border border-slate-200 bg-white p-5 shadow-sm', className)} />;
}
