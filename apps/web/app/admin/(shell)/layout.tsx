import { redirect } from 'next/navigation';
import Script from 'next/script';
import type { ReactNode } from 'react';
import { PwaBoot } from '@/components/pwa/PwaBoot';
import { MobileTables } from '@/components/ui/MobileTables';
import { ShellChrome } from '@/components/layout/ShellChrome';
import { buildNav, buildTabBar } from '@/lib/nav';
import { api, getMe, getShellData } from '@/lib/server-api';

export const dynamic = 'force-dynamic';

/** Khung chung của mọi trang quản lý đã chuyển sang Next.js: cần đăng nhập, menu theo vai trò, số đơn chờ, bộ lọc chi nhánh. */
export default async function ShellLayout({ children }: { children: ReactNode }) {
  const me = await getMe();
  if (!me) redirect('/admin/dang-nhap');
  const { pending, branch, unread } = await getShellData(me);
  const te = await api<{ enabled: boolean; hoSo: string }>('/test-env/status').catch(() => null);   // nhân sự mới có; học viên nhận 403 nên không hiện
  const thu = te && te.status === 200 && te.data?.enabled ? te.data : null;
  return (
    <ShellChrome me={me} siteName={process.env.SITE_NAME || 'Trung tâm đào tạo lái xe'} groups={buildNav(me)} tabBar={buildTabBar(me)} pending={pending} branch={branch} unread={unread}>
      {thu ? <div role="status" className="mb-3 rounded-lg border border-amber-400 bg-amber-50 px-3 py-2 text-[13px] font-semibold text-amber-900">ĐANG Ở MÔI TRƯỜNG THỬ: tin Zalo, email, SMS chỉ gửi cho hồ sơ thử ({thu.hoSo}). Tắt ở Cài đặt → Lịch gửi thông báo khi muốn gửi cho học viên khác.</div> : null}
      {children}
      <PwaBoot />
      <MobileTables />
      {/* Hàng đợi gửi khi mất mạng (điểm danh ngoài sân tập): mã hóa trên máy, tự gửi lại khi có mạng, xóa khi đăng xuất */}
      <Script src="/assets/offline-queue.js" strategy="afterInteractive" />
    </ShellChrome>
  );
}
