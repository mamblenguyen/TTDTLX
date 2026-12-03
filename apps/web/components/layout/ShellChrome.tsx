'use client';

import Image from 'next/image';
import type { ReactNode } from 'react';
import { useDisclosure } from '@/hooks/useDisclosure';
import type { NavGroupView, TabBarItem } from '@/lib/nav';
import type { Me } from '@/types/auth';
import type { BranchFilterData, Pending } from '@/types/shell';
import { BranchFilter } from './BranchFilter';
import { MobileDrawer } from './MobileDrawer';
import { MobileTabBar } from './MobileTabBar';
import { NavMenu } from './NavMenu';
import { adminUrl } from '@/lib/urls';
import { UserBlock } from './UserBlock';

export interface ShellProps { me: Me; siteName: string; groups: NavGroupView[]; tabBar: TabBarItem[]; pending: Pending; branch?: BranchFilterData; unread?: number; children: ReactNode }

/** Chuông thông báo: số chưa đọc, bấm vào trang Thông báo. */
export function Bell({ unread }: { unread: number }) {
  return (
    <a href={adminUrl('thong-bao')} aria-label={unread ? `Thông báo, ${unread} chưa đọc` : 'Thông báo'} className="relative grid size-9 shrink-0 place-items-center rounded-full hover:bg-white/10">
      <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.7 21a2 2 0 0 1-3.4 0" /></svg>
      {unread > 0 ? <span className="absolute -right-0.5 -top-0.5 min-w-[18px] rounded-full bg-red-600 px-1 text-center text-[10px] font-bold leading-[18px] text-white">{unread > 99 ? '99+' : unread}</span> : null}
    </a>
  );
}

/** Tìm nhanh học viên theo tên / số điện thoại (nhân viên). */
function QuickSearch() {
  return (
    <form action={adminUrl('hoc-vien')} method="get" role="search" className="hidden min-[1250px]:block">
      <input name="s" type="search" placeholder="Tìm học viên…" aria-label="Tìm học viên theo tên hoặc số điện thoại" className="h-9 w-40 rounded-full border-0 bg-white/15 px-3.5 text-[13px] text-white placeholder:text-white/60 focus:bg-white/25 focus:outline-none" />
    </form>
  );
}

/** Khung trang: thanh trên (menu ngang trên máy tính, nút Danh mục trên điện thoại), ngăn kéo, thanh tab dưới và vùng nội dung. */
export function ShellChrome({ me, siteName, groups, tabBar, pending, branch, unread = 0, children }: ShellProps) {
  const drawer = useDisclosure();
  return (
    <div className="min-h-screen bg-slate-100">
      <a href="#noi-dung" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-[60] focus:rounded focus:bg-white focus:px-3 focus:py-2">Bỏ qua, đến nội dung chính</a>
      <header className="sticky top-0 z-40 flex h-[58px] items-stretch bg-brand text-white shadow-md xl:h-[60px] print:hidden">
        <button type="button" onClick={drawer.show} aria-haspopup="dialog" aria-expanded={drawer.open} className="flex cursor-pointer items-center gap-2 px-4 text-sm font-bold xl:hidden">
          <span className="grid gap-[4px]" aria-hidden="true"><i className="block h-0.5 w-5 bg-white" /><i className="block h-0.5 w-5 bg-white" /><i className="block h-0.5 w-5 bg-white" /></span>Danh mục
        </button>
        <a href="/admin" className="flex items-center gap-2.5 px-4 xl:border-r xl:border-white/15 xl:pr-5">
          <Image src="/assets/icons/icon-192.png" alt="" width={38} height={38} unoptimized className="size-[38px] rounded-[9px] bg-white object-contain" />
          <span className="hidden min-w-0 text-[13px] font-bold leading-tight sm:block xl:hidden min-[1500px]:block"><span className="block truncate">{siteName}</span><span className="block text-[11px] font-normal opacity-70">Quản lý đào tạo</span></span>
        </a>
        <NavMenu groups={groups} pending={pending} />
        <div className="ml-auto flex items-center pr-2 xl:hidden"><Bell unread={unread} /></div>
        <div className="hidden shrink-0 items-center gap-3 pr-4 xl:flex">
          {me.isStudent ? null : <QuickSearch />}
          {branch?.show ? <BranchFilter data={branch} /> : null}
          <Bell unread={unread} />
          <UserBlock me={me} className="border-l border-white/15 pl-4" />
        </div>
      </header>
      <MobileDrawer open={drawer.open} onClose={drawer.hide} groups={groups} pending={pending} me={me} branch={branch} />
      <main id="noi-dung" tabIndex={-1} className="mx-auto w-full max-w-[1480px] px-5 pb-24 pt-6 outline-none xl:px-8 xl:pb-10">{children}</main>
      <MobileTabBar items={tabBar} pending={pending} onMore={drawer.show} />
    </div>
  );
}
