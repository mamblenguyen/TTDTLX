'use client';

import { useEffect } from 'react';
import type { RefObject } from 'react';

/** Gọi `onOutside` khi bấm ra ngoài phần tử hoặc nhấn Escape (chỉ lắng nghe khi `active`). */
export function useOutsideClick(ref: RefObject<HTMLElement>, active: boolean, onOutside: () => void) {
  useEffect(() => {
    if (!active) return;
    const click = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onOutside(); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onOutside(); };
    document.addEventListener('mousedown', click); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', click); document.removeEventListener('keydown', key); };
  }, [ref, active, onOutside]);
}
