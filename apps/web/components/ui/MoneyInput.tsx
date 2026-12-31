'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { chamTien, docTien, soTien } from '@/lib/tien';

const useIso = typeof window === 'undefined' ? useEffect : useLayoutEffect;
const base = 'block min-h-[45px] w-full rounded-lg border border-slate-300 bg-white px-3 text-[15px] tabular-nums read-only:bg-slate-100';

/** Ô nhập tiền: vừa gõ vừa hiện dấu chấm (15.000.000). Biểu mẫu vẫn nhận chữ số trần qua ô ẩn cùng tên. */
export function MoneyInput({ name, id, value, defaultValue, onValue, required, min, max, readOnly, placeholder, className, error, hint = true }: { name: string; id?: string; value?: string; defaultValue?: unknown; onValue?: (raw: string) => void; required?: boolean; min?: number; max?: number; readOnly?: boolean; placeholder?: string; className?: string; /** Lỗi do biểu mẫu tính (chặn gửi). */ error?: string; hint?: boolean }) {
  const [own, setOwn] = useState(soTien(defaultValue)), raw = value !== undefined ? soTien(value) : own, ref = useRef<HTMLInputElement>(null), after = useRef<number | null>(null);
  const n = Number(raw), bad = error || (raw && min !== undefined && n < min ? `Số tiền phải từ ${chamTien(String(min))} đồng.` : raw && max !== undefined && n > max ? `Số tiền không được quá ${chamTien(String(max))} đồng.` : '');
  useEffect(() => { ref.current?.setCustomValidity(bad); }, [bad]);
  // Giữ con trỏ đúng chỗ khi thêm/bớt dấu chấm: đếm số chữ số đứng sau con trỏ.
  useIso(() => {
    const el = ref.current; if (!el || after.current === null) return;
    let p = el.value.length, left = after.current; while (p > 0 && left > 0) { p--; if (/\d/.test(el.value[p])) left--; }
    after.current = null; if (document.activeElement === el) el.setSelectionRange(p, p);
  });
  const change = (e: React.ChangeEvent<HTMLInputElement>) => {
    const el = e.target; after.current = el.value.slice(el.selectionStart ?? el.value.length).replace(/\D/g, '').length;
    const r = soTien(el.value.replace(/\D+/g, '')); setOwn(r); onValue?.(r);
  };
  return (
    <>
      <input ref={ref} id={id} type="text" inputMode="numeric" autoComplete="off" data-ten={name} required={required} readOnly={readOnly} placeholder={placeholder} value={chamTien(raw)} onChange={change} className={className ?? base} />
      <input type="hidden" name={name} value={raw} />
      {hint && raw && n >= 1000 ? <span className="mt-1 block text-xs font-normal text-slate-500">{docTien(raw)}</span> : null}
    </>
  );
}
