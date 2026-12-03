import type { Metadata, Viewport } from 'next';
import { Quicksand } from 'next/font/google';
import type { ReactNode } from 'react';
import './globals.css';

const quicksand = Quicksand({ subsets: ['latin', 'latin-ext', 'vietnamese'], variable: '--font-quicksand', display: 'swap' });

export const metadata: Metadata = {
  title: { default: 'Quản lý đào tạo', template: '%s — Quản lý đào tạo' },
  description: 'Hệ thống quản lý trung tâm dạy lái xe',
  robots: { index: false, follow: false },
  manifest: '/admin/manifest.webmanifest',
  // Biểu tượng ứng dụng: iPhone/iPad dùng apple-touch-icon (không đọc manifest); thiếu thì iOS tự vẽ chữ cái đầu tên làm biểu tượng.
  icons: {
    icon: [{ url: '/assets/icons/icon-192.png?v=2', sizes: '192x192', type: 'image/png' }, { url: '/assets/icons/icon-512.png?v=2', sizes: '512x512', type: 'image/png' }],
    apple: [{ url: '/assets/icons/apple-touch-icon.png?v=2', sizes: '180x180', type: 'image/png' }],
  },
  appleWebApp: { capable: true, title: 'QL đào tạo', statusBarStyle: 'default' },
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#0d2b6b' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="vi" className={quicksand.variable}>
      <body className="font-sans">{children}</body>
    </html>
  );
}
