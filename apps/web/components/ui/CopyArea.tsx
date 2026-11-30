'use client';

import { useRef, useState } from 'react';
import { Button } from './Button';

/** Ô văn bản chỉ đọc kèm nút "Sao chép" (dùng cho tin Zalo soạn sẵn). `children` đặt cạnh nút (vd. nút Mở Zalo). */
export function CopyArea({ id, text, rows = 3, label = 'Sao chép', children }: { id: string; text: string; rows?: number; label?: string; children?: React.ReactNode }) {
  const ref = useRef<HTMLTextAreaElement>(null), [done, setDone] = useState(false);
  const copy = async () => { const el = ref.current; if (!el) return; el.select(); try { await navigator.clipboard.writeText(el.value); } catch { document.execCommand('copy'); } setDone(true); setTimeout(() => setDone(false), 1500); };
  return (
    <div className="mt-2">
      <textarea id={id} ref={ref} rows={rows} readOnly defaultValue={text} aria-label="Nội dung tin" className="block w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm" />
      <div className="mt-1.5 flex flex-wrap items-center gap-2"><Button size="sm" variant="secondary" onClick={copy}>{done ? 'Đã sao chép' : label}</Button>{children}</div>
    </div>
  );
}
