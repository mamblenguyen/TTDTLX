import { AppLink } from '@/components/ui/AppLink';
import { Suspense } from 'react';
import { CountBadge } from '@/components/ui/Badge';
import { cn } from '@/components/ui/cn';
import { SCHEDULE_STEPS } from '@/lib/menu-data';
import { tabGroupOf, tabsOf } from '@/lib/nav';
import { adminUrl } from '@/lib/urls';
import type { Me } from '@/types/auth';
import type { Pending } from '@/types/shell';
import { HUONG_DAN } from '@/lib/huong-dan';
import { Flash } from './Flash';
import { HuongDan } from './HuongDan';

/** Tiêu đề trang, thanh tab của nhóm trang (nếu có), thanh tab con và thông báo sau thao tác. */
export function PageHeader({ me, slug, title, pending, actions }: { me: Me; slug: string; title: string; pending: Pending; actions?: React.ReactNode }) {
  const gid = tabGroupOf(slug), tabs = gid ? tabsOf(me, gid) : [], showTabs = tabs.length >= 2 || (tabs.length === 1 && tabs[0].pages.length >= 2);
  const current = tabs.find((t) => t.pages.some((p) => p.slug === slug));
  const count = (slugs: string[]) => slugs.reduce((n, s) => n + (pending[s] ?? 0), 0);
  return (
    <>
      {showTabs ? (
        <nav aria-label="Chuyển trang" className="mb-5 flex flex-wrap gap-1 border-b border-slate-200 print:hidden">
          {tabs.map((t) => {
            const on = t === current, first = t.pages[0];
            return <AppLink key={t.label} href={adminUrl(first.slug, first.args)} aria-current={on ? 'page' : undefined} className={cn('-mb-px rounded-t-lg border border-transparent px-4 py-2.5 text-sm font-semibold text-slate-500 hover:text-brand', on && 'border-slate-200 border-b-white bg-white text-brand')}>{t.label}<CountBadge n={count(t.pages.map((p) => p.slug))} /></AppLink>;
          })}
        </nav>
      ) : null}
      {current && current.pages.filter((p) => !p.hidden).length > 1 ? (
        <nav aria-label="Trang con" className="mb-4 flex flex-wrap gap-2 print:hidden">
          {current.pages.filter((p) => !p.hidden).map((p) => <AppLink key={p.slug} href={adminUrl(p.slug, p.args)} aria-current={p.slug === slug ? 'page' : undefined} className={cn('rounded-full border px-3.5 py-1.5 text-[13px] font-semibold', p.slug === slug ? 'border-brand bg-brand text-white' : 'border-slate-300 bg-white text-slate-600 hover:border-brand')}>{p.label}<CountBadge n={pending[p.slug] ?? 0} /></AppLink>)}
        </nav>
      ) : null}
      {slug === 'chay-tu-dong' || SCHEDULE_STEPS.some((x) => x.slug === slug) ? (
        <nav aria-label="Các bước xếp lịch" className="mb-4 flex flex-wrap items-center gap-1.5 print:hidden">
          <span className="mr-1 text-[12px] font-semibold uppercase tracking-wide text-slate-400">Từng bước</span>
          {SCHEDULE_STEPS.map((x, i) => {
            const n = pending[x.slug] ?? 0, on = x.slug === slug;
            return <AppLink key={x.slug} href={adminUrl(x.slug)} aria-current={on ? 'page' : undefined} className={cn('inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[13px] font-semibold', on ? 'border-brand bg-brand text-white' : 'border-slate-200 bg-white text-slate-600 hover:border-brand hover:text-brand')}><span className="grid size-5 place-items-center rounded-full bg-black/10 text-[11px]">{i + 1}</span>{x.label}{n > 0 ? <CountBadge n={n} /> : null}</AppLink>;
          })}
        </nav>
      ) : null}
      <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-2 print:hidden">
        <h1 className="m-0 text-[22px] font-semibold text-brand max-sm:text-xl">{title}</h1>
        {HUONG_DAN[slug] && (me.role === 'admin' || me.role === 'sap_lich') ? <HuongDan h={HUONG_DAN[slug]} title={title} /> : null}
        {actions ? <div className="ml-auto flex flex-wrap gap-2.5">{actions}</div> : null}
      </div>
      <Suspense fallback={null}><Flash /></Suspense>
    </>
  );
}
