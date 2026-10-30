import type { ReactNode } from 'react';

export const metadata = { title: 'Quản lý đào tạo', description: 'Hệ thống quản lý trung tâm dạy lái xe' };
const CSS = ['qldt', 'qldt-buttons', 'qldt-calendar', 'qldt-board', 'qldt-selfbook', 'qldt-time24', 'dialog'];

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="vi">
      <head>{CSS.map((c) => <link key={c} rel="stylesheet" href={`/legacy/${c}.css`} />)}</head>
      <body style={{ margin: 0, fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif', background: '#f2f4f8', color: '#1a1a1a' }}>{children}</body>
    </html>
  );
}
