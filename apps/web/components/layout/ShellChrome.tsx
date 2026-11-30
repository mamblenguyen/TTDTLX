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
import { UserBlock } from './UserBlock';

export interface ShellProps { me: Me; siteName: string; groups: NavGroupView[]; tabBar: TabBarItem[]; pending: Pending; branch?: BranchFilterData; children: ReactNode }

/** Khung trang: thanh trên (menu ngang trên máy tính, nút Danh mục trên điện thoại), ngăn kéo, thanh tab dưới và vùng nội dung. */
export function ShellChrome({ me, siteName, groups, tabBar, pending, branch, children }: ShellProps) {
  const drawer = useDisclosure();
  return (
    <div className="min-h-screen bg-slate-100">
      <a href="#noi-dung" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-[60] focus:rounded focus:bg-white focus:px-3 focus:py-2">Bỏ qua, đến nội dung chính</a>
      <header className="sticky top-0 z-40 flex h-[58px] items-stretch bg-brand text-white shadow-md xl:h-[60px] print:hidden">
        <button type="button" onClick={drawer.show} aria-haspopup="dialog" aria-expanded={drawer.open} className="flex cursor-pointer items-center gap-2 px-4 text-sm font-bold xl:hidden">
          <span className="grid gap-[4px]" aria-hidden="true"><i className="block h-0.5 w-5 bg-white" /><i className="block h-0.5 w-5 bg-white" /><i className="block h-0.5 w-5 bg-white" /></span>Danh mục
        </button>
        <a href="/admin" className="flex items-center gap-2.5 px-4 xl:border-r xl:border-white/15 xl:pr-5">
          <Image src="/legacy/icons/icon-192.png" alt="" width={38} height={38} unoptimized className="size-[38px] rounded-[9px] bg-white object-contain" />
          <span className="hidden min-w-0 text-[13px] font-bold leading-tight sm:block xl:hidden min-[1500px]:block"><span className="block truncate">{siteName}</span><span className="block text-[11px] font-normal opacity-70">Quản lý đào tạo</span></span>
        </a>
        <NavMenu groups={groups} pending={pending} />
        <div className="ml-auto hidden shrink-0 items-center gap-3 pr-4 xl:flex">
          {branch?.show ? <BranchFilter data={branch} /> : null}
          <UserBlock me={me} className="border-l border-white/15 pl-4" />
        </div>
      </header>
      <MobileDrawer open={drawer.open} onClose={drawer.hide} groups={groups} pending={pending} me={me} branch={branch} />
      <main id="noi-dung" tabIndex={-1} className="mx-auto w-full max-w-[1480px] px-5 pb-24 pt-6 outline-none xl:px-8 xl:pb-10">{children}</main>
      <MobileTabBar items={tabBar} pending={pending} onMore={drawer.show} />
    </div>
  );
}
