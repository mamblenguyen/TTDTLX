'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { LICENSES } from '@/lib/constants';
import { parseHang } from '@/lib/hang';

const chip = (on: boolean) => `inline-flex min-h-[32px] items-center rounded-full border px-3 text-[13px] font-semibold transition-colors ${on ? 'border-brand bg-brand text-white' : 'border-slate-300 bg-white text-slate-700 hover:border-brand hover:text-brand'}`;

/**
 * Bộ lọc hạng CHỌN NHIỀU (ví dụ B, C, D cùng lúc). Hai kiểu dùng:
 * - `scope` (bộ chọn CSS): lọc ngay trên trang các phần tử có `data-hang="B"` hoặc `data-hang="B,C1"` trong vùng đó
 *   (data-hang="*" = áp dụng mọi hạng, luôn hiện). Phù hợp danh sách đã tải đủ dữ liệu.
 * - `url`: ghi `?hang=B,C,D` lên địa chỉ để trang/API lọc phía máy chủ (danh sách có phân trang). Tự bỏ tham số trang.
 * Không chọn hạng nào = hiện tất cả.
 */
export function HangFilter({ value, onChange, scope, url = false, param = 'hang', resetParams = ['n', 'paged', 'pg'], options, label = 'Lọc theo hạng', className = '' }: { value?: string[]; onChange?: (v: string[]) => void; scope?: string; url?: boolean; param?: string; resetParams?: string[]; options?: string[]; label?: string; className?: string }) {
  const router = useRouter(), path = usePathname(), sp = useSearchParams();
  const [selState, setSel] = useState<string[]>(() => (url ? parseHang(sp.get(param)) : []));
  const sel = onChange ? value ?? [] : selState;   // `value` + `onChange`: trang cha tự lọc dữ liệu của nó (danh sách chọn trong hộp thoại...)
  const [present, setPresent] = useState<string[]>(options ?? []);
  const [shown, setShown] = useState<number | null>(null);
  const selRef = useRef(sel); selRef.current = sel;

  const apply = useCallback(() => {
    if (url || !scope || onChange) return;
    const root = document.querySelector(scope); if (!root) return;
    const els = Array.from(root.querySelectorAll<HTMLElement>('[data-hang]')), cur = selRef.current, seen = new Set<string>();
    let visible = 0;
    for (const el of els) {
      const raw = el.dataset.hang ?? '', all = raw.trim() === '*', tokens = parseHang(raw);
      tokens.forEach((t) => seen.add(t));
      const ok = !cur.length || all || tokens.some((t) => cur.includes(t));
      const want = ok ? '' : 'none';
      if (el.style.display !== want) el.style.display = want;
      if (!ok) el.querySelectorAll<HTMLInputElement>('input[type=checkbox]:checked').forEach((c) => { c.checked = false; });   // dòng bị ẩn không được nằm trong thao tác hàng loạt
      if (ok && el.getClientRects().length > 0) visible++;
    }
    if (!options) { const list = LICENSES.filter((h) => seen.has(h)); setPresent((p) => (p.join() === list.join() ? p : list)); }
    setShown(visible);
    window.dispatchEvent(new Event('hang-filter'));   // để danh sách có ô tích chọn bỏ chọn các dòng vừa bị ẩn
  }, [scope, url, options, onChange]);

  // Lấy lựa chọn đã lưu ở địa chỉ khi mở trang (kiểu lọc tại chỗ), rồi áp dụng; áp dụng lại khi nội dung trang đổi.
  useEffect(() => { if (!url && !onChange) setSel(parseHang(new URLSearchParams(window.location.search).get(param))); }, [url, param, onChange]);
  useEffect(() => {
    apply();
    if (url || !scope || onChange) return;
    const root = document.querySelector(scope); if (!root) return;
    const mo = new MutationObserver(() => apply());
    mo.observe(root, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, [apply, sel, url, scope, onChange]);

  const commit = (next: string[]) => {
    if (onChange) { onChange(next); return; }
    setSel(next);
    const q = new URLSearchParams(url ? sp.toString() : window.location.search);
    if (next.length) q.set(param, next.join(',')); else q.delete(param);
    if (url) { resetParams.forEach((k) => q.delete(k)); router.replace(`${path}${q.size ? '?' + q : ''}`, { scroll: false }); }
    else window.history.replaceState(null, '', `${window.location.pathname}${q.size ? '?' + q : ''}${window.location.hash}`);
  };
  const toggle = (h: string) => commit(LICENSES.filter((x) => (x === h ? !sel.includes(h) : sel.includes(x))));
  const list = options ?? (url ? [...LICENSES] : present);
  if (!list.length && !sel.length) return null;
  return (
    <div role="group" aria-label={label} className={`flex flex-wrap items-center gap-1.5 ${className}`}>
      <span className="mr-1 text-[13px] font-semibold text-slate-600">{label}:</span>
      <button type="button" aria-pressed={!sel.length} onClick={() => commit([])} className={chip(!sel.length)}>Tất cả</button>
      {[...new Set([...list, ...sel])].sort((a, b) => LICENSES.indexOf(a) - LICENSES.indexOf(b)).map((h) => <button key={h} type="button" aria-pressed={sel.includes(h)} onClick={() => toggle(h)} className={chip(sel.includes(h))}>{h}</button>)}
      {sel.length ? <span className="ml-1 text-xs text-slate-500">{sel.length > 1 ? `Đang lọc ${sel.length} hạng: ${sel.join(', ')}` : `Đang lọc hạng ${sel[0]}`}{shown !== null && !url ? ` · ${shown} mục` : ''}</span> : null}
      {sel.length && shown === 0 && !url ? <span className="basis-full rounded-lg bg-amber-50 px-3 py-2 text-[13px] text-amber-800">Không có mục nào thuộc hạng đã chọn. Bấm "Tất cả" để xem lại.</span> : null}
    </div>
  );
}
