import type { ReactNode } from 'react';
import { cn } from './cn';

/** Khối gập: chỉ hiện tiêu đề, bấm để mở (dùng cho phần ít khi cần). Mở sẵn khi `open`. */
export function FoldCard({ title, open, className, children }: { title: ReactNode; open?: boolean; className?: string; children: ReactNode }) {
  return (
    <details open={open} className={cn('rounded-xl border border-slate-200 bg-white px-5 shadow-sm', className)}>
      <summary className="cursor-pointer py-4 text-[17px] font-bold text-slate-800">{title}</summary>
      <div className="pb-5">{children}</div>
    </details>
  );
}
