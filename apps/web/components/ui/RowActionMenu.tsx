'use client';

import { useEffect, useRef, useState } from 'react';
import { AppLink } from '@/components/ui/AppLink';
import { cn } from '@/components/ui/cn';

export interface RowAction { href: string; label: string; tone?: 'danger' }
const WIDTH = 176, ITEM_H = 38;

/**
 * Menu "⋯" thả nổi cho thao tác ít dùng trên mỗi dòng (lưu trữ, xóa…). Khác RowMenu: hộp menu nằm đè lên bảng (vị trí cố định theo nút),
 * không làm dòng cao lên, không bị khung cuộn của bảng cắt, tự mở lên phía trên nếu sát đáy màn hình; đóng khi bấm ra ngoài, cuộn, đổi cỡ cửa sổ hoặc nhấn Esc.
 */
export function RowActionMenu({ items, label = 'Thao tác khác' }: { items: RowAction[]; label?: string }) {
  const [open, setOpen] = useState(false), [pos, setPos] = useState({ top: 0, left: 0 }), btn = useRef<HTMLButtonElement>(null), panel = useRef<HTMLDivElement>(null);

  const toggle = () => {
    if (!open && btn.current) {
      const r = btn.current.getBoundingClientRect(), h = items.length * ITEM_H + 14;
      setPos({ left: Math.max(8, Math.min(r.right - WIDTH, window.innerWidth - WIDTH - 8)), top: r.bottom + 6 + h > window.innerHeight ? Math.max(8, r.top - 6 - h) : r.bottom + 6 });
    }
    setOpen(!open);
  };

  useEffect(() => {
    if (!open) return;
    const outside = (e: MouseEvent) => { if (!panel.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setOpen(false); };
    const close = () => setOpen(false), key = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); btn.current?.focus(); } };
    document.addEventListener('mousedown', outside); document.addEventListener('keydown', key); window.addEventListener('scroll', close, true); window.addEventListener('resize', close);
    return () => { document.removeEventListener('mousedown', outside); document.removeEventListener('keydown', key); window.removeEventListener('scroll', close, true); window.removeEventListener('resize', close); };
  }, [open]);

  if (!items.length) return null;
  return (
    <>
      <button ref={btn} type="button" aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={toggle}
        className={cn('inline-flex size-[34px] items-center justify-center rounded-lg border bg-white text-slate-600 transition-colors hover:border-brand hover:bg-brand-soft hover:text-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand', open ? 'border-brand bg-brand-soft text-brand' : 'border-slate-300')}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="3" cy="8" r="1.5" /><circle cx="8" cy="8" r="1.5" /><circle cx="13" cy="8" r="1.5" /></svg>
      </button>
      {open ? (
        <div ref={panel} role="menu" style={{ position: 'fixed', top: pos.top, left: pos.left, width: WIDTH }} className="z-50 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg">
          {items.map((it, i) => (
            <div key={it.href}>
              {it.tone === 'danger' && i > 0 ? <div className="my-1 h-px bg-slate-100" /> : null}
              <AppLink href={it.href} role="menuitem" onClick={() => setOpen(false)} className={cn('flex min-h-[34px] items-center rounded-lg px-3 py-1.5 text-sm font-medium no-underline transition-colors', it.tone === 'danger' ? 'text-red-600 hover:bg-red-50' : 'text-slate-700 hover:bg-brand-soft hover:text-brand')}>{it.label}</AppLink>
            </div>
          ))}
        </div>
      ) : null}
    </>
  );
}
