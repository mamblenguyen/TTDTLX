'use client';

import { AppLink } from '@/components/ui/AppLink';
import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { CountBadge } from '@/components/ui/Badge';
import { cn } from '@/components/ui/cn';
import { useOutsideClick } from '@/hooks/useOutsideClick';
import type { NavGroupView, NavLink } from '@/lib/nav';
import { slugOf } from '@/lib/urls';
import type { Pending } from '@/types/shell';

/** Số đơn hiển thị trên một mục/nhóm menu. */
export function countOf(link: NavLink, pending: Pending): number {
  if (link.hub === 'lich') return pending.total + (pending['bao-zalo'] ?? 0);
  return link.slugs.reduce((n, s) => n + (s === 'giao-vien-nghiep-vu' ? pending[s] ?? 0 : 0), 0);
}
export const groupCount = (g: NavGroupView, pending: Pending): number => g.items.reduce((n, l) => n + countOf(l, pending), 0);

/** Menu ngang trên máy tính: mục đơn và nhóm xổ xuống (một nhóm mở một lúc; Esc hoặc bấm ra ngoài để đóng). */
export function NavMenu({ groups, pending }: { groups: NavGroupView[]; pending: Pending }) {
  const slug = slugOf(usePathname()), [openId, setOpenId] = useState<string | null>(null), ref = useRef<HTMLDivElement>(null);
  useOutsideClick(ref, openId !== null, () => setOpenId(null));
  useEffect(() => setOpenId(null), [slug]);
  const link = 'relative flex h-[60px] items-center whitespace-nowrap border-b-[3px] border-transparent px-2.5 text-[14px] font-semibold text-white/85 xl:px-3 xl:text-[15px] transition-colors hover:bg-white/10 hover:text-white';
  return (
    <nav aria-label="Danh mục quản lý" ref={ref} className="hidden min-w-0 flex-1 items-stretch xl:flex">
      {groups.map((g, gi) => {
        if (!g.id) return g.items.map((l) => <AppLink key={l.href} href={l.href} aria-current={l.slugs.includes(slug) ? 'page' : undefined} className={cn(link, l.slugs.includes(slug) && 'border-accent text-white')}>{l.label}<CountBadge n={countOf(l, pending)} /></AppLink>);
        const active = g.items.some((l) => l.slugs.includes(slug)), open = openId === g.id, panel = `nav-panel-${g.id}`;
        return (
          <div key={g.id ?? gi} className="static">
            <button type="button" aria-expanded={open} aria-controls={panel} onClick={() => setOpenId(open ? null : g.id!)} className={cn(link, 'cursor-pointer', active && 'border-accent text-white', open && 'bg-white/10 text-white')}>
              {g.label}<CountBadge n={groupCount(g, pending)} />
              <svg viewBox="0 0 12 12" width="10" height="10" className={cn('ml-1.5 transition-transform', open && 'rotate-180')} aria-hidden="true"><path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </button>
            {open ? (
              <div id={panel} className="absolute inset-x-0 top-full z-40 max-h-[calc(100vh-90px)] overflow-y-auto border-t-[3px] border-accent bg-white px-8 pb-7 pt-6 text-slate-900 shadow-[0_18px_40px_rgba(4,16,44,.22)]">
                <div className="grid max-w-[1320px] grid-cols-[minmax(170px,250px)_minmax(0,1fr)] gap-7">
                  <div className="border-r border-slate-200 pr-6">
                    <strong className="mb-2 block text-[19px] text-brand">{g.label}</strong>
                    <p className="m-0 text-[13px] leading-relaxed text-slate-500">{g.desc}</p>
                  </div>
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(210px,1fr))] content-start gap-x-3 gap-y-2">
                    {g.items.map((l) => (
                      <AppLink key={l.href} href={l.href} aria-current={l.slugs.includes(slug) ? 'page' : undefined} className={cn('block rounded-lg border border-transparent px-3.5 py-3 hover:border-blue-200 hover:bg-blue-50', l.slugs.includes(slug) && 'border-accent bg-amber-50')}>
                        <span className="text-sm font-bold text-brand">{l.label}<CountBadge n={countOf(l, pending)} /></span>
                        <span className="mt-0.5 block text-[12.5px] leading-snug text-slate-500">{l.desc}</span>
                      </AppLink>
                    ))}
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        );
      })}
    </nav>
  );
}
