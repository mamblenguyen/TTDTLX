'use client';

import { AppLink } from '@/components/ui/AppLink';
import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { CountBadge } from '@/components/ui/Badge';
import { cn } from '@/components/ui/cn';
import type { NavGroupView } from '@/lib/nav';
import { slugOf } from '@/lib/urls';
import type { Me } from '@/types/auth';
import type { BranchFilterData, Pending } from '@/types/shell';
import { BranchFilter } from './BranchFilter';
import { countOf, groupCount } from './NavMenu';
import { UserBlock } from './UserBlock';

/** Ngăn kéo menu trên điện thoại: toàn bộ nhóm mục, bộ lọc chi nhánh và người dùng. Đóng bằng nút, Esc hoặc bấm nền tối. */
export function MobileDrawer({ open, onClose, groups, pending, me, branch }: { open: boolean; onClose: () => void; groups: NavGroupView[]; pending: Pending; me: Me; branch?: BranchFilterData }) {
  const slug = slugOf(usePathname()), panel = useRef<HTMLElement>(null);
  useEffect(() => { onClose(); }, [slug]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', key); document.body.style.overflow = 'hidden'; panel.current?.focus();
    return () => { document.removeEventListener('keydown', key); document.body.style.overflow = ''; };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 xl:hidden" role="dialog" aria-modal="true" aria-label="Danh mục quản lý">
      <div className="absolute inset-0 bg-slate-900/50" onClick={onClose} aria-hidden="true" />
      <aside ref={panel} tabIndex={-1} className="absolute inset-y-0 left-0 flex w-[min(86vw,320px)] flex-col overflow-y-auto bg-brand text-white shadow-2xl outline-none">
        <div className="flex items-center justify-between border-b border-white/15 px-4 py-3"><strong className="text-base">Danh mục</strong><button type="button" onClick={onClose} aria-label="Đóng" className="cursor-pointer rounded-md px-2 py-1 text-xl leading-none hover:bg-white/10">×</button></div>
        <nav className="flex-1 px-2 py-2">
          {groups.map((g, gi) => (
            <div key={g.id ?? gi} className="mb-1">
              {g.id ? <div className="px-3 pb-1 pt-3 text-xs font-bold uppercase tracking-wide text-white/60">{g.label}<CountBadge n={groupCount(g, pending)} /></div> : null}
              {g.items.map((l) => (
                <AppLink key={l.href} href={l.href} aria-current={l.slugs.includes(slug) ? 'page' : undefined} className={cn('block rounded-lg px-3 py-2.5 text-[15px] font-semibold text-white/90 hover:bg-white/10', l.slugs.includes(slug) && 'bg-white/15 text-white')}>{l.label}<CountBadge n={countOf(l, pending)} /></AppLink>
              ))}
            </div>
          ))}
        </nav>
        <div className="space-y-3 border-t border-white/15 p-4">
          {branch?.show ? <BranchFilter data={branch} className="[&>form]:left-0 [&>form]:right-auto" /> : null}
          <UserBlock me={me} />
        </div>
      </aside>
    </div>
  );
}
