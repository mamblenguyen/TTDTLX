'use client';

import { AppLink } from '@/components/ui/AppLink';
import { usePathname } from 'next/navigation';
import { CountBadge } from '@/components/ui/Badge';
import { cn } from '@/components/ui/cn';
import type { TabBarItem } from '@/lib/nav';
import { slugOf } from '@/lib/urls';
import type { Pending } from '@/types/shell';

const ICONS: Record<TabBarItem['icon'] | 'more', string> = {
  dashboard: 'M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  calendar: 'M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM8 3v4M16 3v4M3 10h18',
  card: 'M2 7a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2zM2 10h20M6 15h4',
  bell: 'M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10 20a2 2 0 0 0 4 0',
  check: 'M6 3h12a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM8 12l3 3 5-6',
  people: 'M9 11a3.2 3.2 0 1 0 0-6.4A3.2 3.2 0 0 0 9 11zM3 20c0-3.5 2.7-6 6-6s6 2.5 6 6M16 5.2a3 3 0 0 1 0 5.6M18 14.3c1.9.8 3 2.8 3 5.7',
  inbox: 'M3 13l3-8h12l3 8v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1zM3 13h5l1 3h6l1-3h5',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
};
const Icon = ({ k }: { k: keyof typeof ICONS }) => <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={ICONS[k]} /></svg>;

/** Thanh điều hướng dưới cùng trên điện thoại: tối đa 4 mục theo vai trò và nút "Thêm" mở menu đầy đủ. */
export function MobileTabBar({ items, pending, onMore }: { items: TabBarItem[]; pending: Pending; onMore: () => void }) {
  const slug = slugOf(usePathname()), known = items.some((t) => t.slug === slug);
  const item = 'relative flex min-h-[56px] min-w-0 flex-1 flex-col items-center justify-center gap-0.5 border-t-[3px] border-transparent px-0.5 text-center text-[11px] font-semibold leading-tight text-slate-500';
  return (
    <nav aria-label="Điều hướng chính" className="fixed inset-x-0 bottom-0 z-30 flex border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_14px_rgba(15,23,42,.08)] xl:hidden print:hidden">
      {items.map((t) => (
        <AppLink key={t.slug} href={t.href} aria-current={t.slug === slug ? 'page' : undefined} className={cn(item, t.slug === slug && 'border-brand text-brand')}>
          <span className="relative"><Icon k={t.icon} /><CountBadge n={t.badge ? pending.total : 0} className="absolute -right-3 -top-1.5 ml-0" /></span>{t.label}
        </AppLink>
      ))}
      <button type="button" onClick={onMore} aria-haspopup="dialog" className={cn(item, 'cursor-pointer', !known && 'border-brand text-brand')}><Icon k="more" />Thêm</button>
    </nav>
  );
}
