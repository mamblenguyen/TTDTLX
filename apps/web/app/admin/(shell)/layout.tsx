import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { ShellChrome } from '@/components/layout/ShellChrome';
import { buildNav, buildTabBar } from '@/lib/nav';
import { getMe, getShellData } from '@/lib/server-api';

export const dynamic = 'force-dynamic';

/** Khung chung của mọi trang quản lý đã chuyển sang Next.js: cần đăng nhập, menu theo vai trò, số đơn chờ, bộ lọc chi nhánh. */
export default async function ShellLayout({ children }: { children: ReactNode }) {
  const me = await getMe();
  if (!me) redirect('/admin/dang-nhap');
  const { pending, branch } = await getShellData(me);
  return (
    <ShellChrome me={me} siteName={process.env.SITE_NAME || 'Trung tâm đào tạo lái xe'} groups={buildNav(me)} tabBar={buildTabBar(me)} pending={pending} branch={branch}>
      {children}
    </ShellChrome>
  );
}
