'use client';
import { useEffect, useMemo, useRef, useState } from 'react';

export interface PickStudent { id: number; name: string; phone?: string; cccd?: string; code?: string; hang?: string }
const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');
const digits = (s: string) => s.replace(/\D/g, '');
const initials = (n: string) => n.trim().split(/\s+/).slice(-2).map((w) => w[0]?.toUpperCase() ?? '').join('');

/** Ô chọn học viên có tìm kiếm: gõ tên, số điện thoại, số CCCD hoặc mã hồ sơ; danh sách gợi ý có SĐT, hạng. */
export function StudentPicker({ students, value, onChange, className = '', placeholder = 'Tìm theo tên, SĐT hoặc số CCCD' }: { students: PickStudent[]; value: number | null; onChange: (id: number | null) => void; className?: string; placeholder?: string }) {
  const [q, setQ] = useState(''), [open, setOpen] = useState(false), [hi, setHi] = useState(0), box = useRef<HTMLDivElement>(null), list = useRef<HTMLUListElement>(null);
  const picked = useMemo(() => students.find((s) => s.id === value) ?? null, [students, value]);
  const idx = useMemo(() => students.map((s) => ({ s, n: fold(s.name), p: digits(s.phone ?? ''), c: digits(s.cccd ?? ''), k: fold(s.code ?? '') })), [students]);
  const found = useMemo(() => {
    const t = fold(q.trim()), d = digits(q);
    if (!t) return idx.slice(0, 30).map((x) => x.s);
    return idx.filter((x) => x.n.includes(t) || x.k.includes(t) || (d.length >= 3 && (x.p.includes(d) || x.c.includes(d)))).slice(0, 30).map((x) => x.s);
  }, [idx, q]);
  useEffect(() => { setHi(0); }, [q]);
  useEffect(() => { const h = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); }; document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h); }, []);
  useEffect(() => { list.current?.children[hi]?.scrollIntoView({ block: 'nearest' }); }, [hi]);
  const pick = (s: PickStudent) => { onChange(s.id); setQ(''); setOpen(false); };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setHi((h) => Math.min(found.length - 1, h + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(0, h - 1)); }
    else if (e.key === 'Enter') { if (open && found[hi]) { e.preventDefault(); pick(found[hi]); } }
    else if (e.key === 'Escape') setOpen(false);
  };
  if (picked) return (
    <div className={`flex min-h-[42px] items-center gap-2.5 rounded-xl border border-brand/40 bg-brand/5 py-1 pl-1.5 pr-2 ${className}`}>
      <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full bg-brand text-xs font-bold text-white">{initials(picked.name)}</span>
      <span className="min-w-0 leading-tight"><strong className="block truncate text-sm text-slate-800">{picked.name}</strong><small className="block truncate text-xs text-slate-500">{[picked.phone, picked.hang ? `Hạng ${picked.hang}` : '', picked.code].filter(Boolean).join(' · ') || `#${picked.id}`}</small></span>
      <button type="button" onClick={() => { onChange(null); setQ(''); }} aria-label="Bỏ chọn học viên" className="ml-auto grid size-8 shrink-0 place-items-center rounded-lg text-lg text-slate-500 hover:bg-white hover:text-danger">×</button>
    </div>
  );
  return (
    <div ref={box} className={`relative ${className}`}>
      <div className="flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/20">
        <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4 shrink-0 text-slate-400" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="9" cy="9" r="6" /><path d="m14 14 4 4" strokeLinecap="round" /></svg>
        <input type="search" role="combobox" aria-expanded={open} aria-controls="stu-pick-list" aria-label="Tìm học viên" value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onKeyDown={onKey} placeholder={placeholder} autoComplete="off" className="min-h-[40px] w-full border-0 bg-transparent text-sm outline-none" />
      </div>
      {open ? (
        <ul id="stu-pick-list" ref={list} role="listbox" className="absolute left-0 right-0 z-30 mt-1.5 max-h-[320px] list-none overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl">
          {found.length ? found.map((s, i) => (
            <li key={s.id} role="option" aria-selected={i === hi} onMouseEnter={() => setHi(i)} onMouseDown={(e) => { e.preventDefault(); pick(s); }} className={`flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-2 ${i === hi ? 'bg-brand/10' : ''}`}>
              <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-full bg-slate-100 text-xs font-bold text-slate-600">{initials(s.name)}</span>
              <span className="min-w-0 flex-1 leading-tight"><strong className="block truncate text-sm text-slate-800">{s.name}</strong>
                <small className="block truncate text-xs text-slate-500">{[s.phone ? `SĐT ${s.phone}` : 'Chưa có SĐT', s.cccd ? `CCCD ${s.cccd}` : ''].filter(Boolean).join(' · ')}</small></span>
              {s.hang ? <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600">{s.hang}</span> : null}
            </li>
          )) : <li className="px-3 py-4 text-center text-sm text-slate-500">Không tìm thấy học viên phù hợp.</li>}
          {!q.trim() && students.length > 30 ? <li className="px-3 py-2 text-center text-xs text-slate-400">Gõ tên, SĐT hoặc CCCD để thu hẹp ({students.length} học viên)</li> : null}
        </ul>
      ) : null}
    </div>
  );
}
