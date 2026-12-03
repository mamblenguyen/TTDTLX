'use client';

import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { cn } from '@/components/ui/cn';

/** Thông báo sau thao tác (?msg=…&type=error|success): hiện dạng thẻ nổi góc trên, thành công tự tắt sau vài giây, lỗi ở lại đến khi bấm đóng. */
export function Flash() {
  const q = useSearchParams(), msg = q.get('msg')?.trim(), error = q.get('type') === 'error';
  const [shown, setShown] = useState<string | null>(null);
  useEffect(() => {
    setShown(msg || null);
    if (!msg || error) return;
    const t = setTimeout(() => setShown(null), 6000);
    return () => clearTimeout(t);
  }, [msg, error]);
  if (!msg || shown !== msg) return null;
  return (
    <div role={error ? 'alert' : 'status'} className={cn('fixed right-4 top-[72px] z-50 flex max-w-[min(420px,calc(100vw-2rem))] items-start gap-3 rounded-lg px-4 py-3 text-[13px] shadow-lg print:hidden', error ? 'bg-danger-soft text-danger' : 'bg-success-soft text-success')}>
      <span className="min-w-0 flex-1">{msg}</span>
      <button type="button" onClick={() => setShown(null)} aria-label="Đóng thông báo" className="shrink-0 cursor-pointer border-0 bg-transparent px-1 text-lg leading-none text-inherit">×</button>
    </div>
  );
}
