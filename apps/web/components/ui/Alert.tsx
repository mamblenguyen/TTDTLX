import type { ReactNode } from 'react';
import { cn } from './cn';

/** Thông báo ngắn: lỗi (đỏ) hoặc thành công (xanh). */
export function Alert({ tone = 'error', children }: { tone?: 'error' | 'success'; children: ReactNode }) {
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={cn('mb-4 rounded-lg px-3.5 py-2.5 text-[13px]', tone === 'error' ? 'bg-danger-soft text-danger' : 'bg-success-soft text-success')}>
      {children}
    </div>
  );
}
