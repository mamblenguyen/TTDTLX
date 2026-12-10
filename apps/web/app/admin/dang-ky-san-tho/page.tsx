import type { Metadata } from 'next';
import { AuthShell } from '@/components/auth/AuthShell';
import { Alert } from '@/components/ui/Alert';
import { PublicCalendar, type PublicInfo } from '@/components/schedule/PublicCalendar';
import { api } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Đăng ký giờ học sân thô', referrer: 'no-referrer' };
export const dynamic = 'force-dynamic';

interface Info extends PublicInfo { state: 'open' | 'closed'; message?: string }

/** Lịch + đăng ký giờ SÂN THÔ bằng link riêng (?t=mã, tùy chọn &d=ngày mở sẵn), không cần đăng nhập; mã trong link quyết định học viên nào. */
export default async function SanThoPublicPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  const t = String(searchParams.t ?? '').slice(0, 60), title = process.env.SITE_NAME || 'Trung tâm đào tạo lái xe';
  const r = await api<Info>(`/san-tho-public/${encodeURIComponent(t)}`);
  if (r.status >= 400) return <AuthShell title={title}><Alert>{(r.data as any)?.message || 'Liên kết không hợp lệ hoặc đã hết hạn.'}</Alert><p className="text-center text-sm text-slate-600">Vui lòng liên hệ trung tâm để nhận liên kết mới.</p></AuthShell>;
  const d = r.data;
  if (d.state === 'closed') return <AuthShell title={title} lead="Đăng ký giờ học sân thô"><p className="mt-0 text-sm">Xin chào <strong>{d.name}</strong></p><Alert><span className="whitespace-pre-line">{d.message}</span></Alert></AuthShell>;
  return (
    <main className="min-h-screen bg-brand px-3 py-6">
      <div className="mx-auto w-full max-w-[640px] rounded-[14px] bg-white px-4 py-6 shadow-[0_20px_60px_rgba(0,0,0,.25)] sm:px-6">
        <h1 className="mb-0.5 text-center text-lg font-semibold text-brand">{title}</h1>
        <p className="mb-4 mt-0 text-center text-[13px] text-slate-500">Lịch học và đăng ký giờ sân thô</p>
        <PublicCalendar token={t} info={d} initialDate={searchParams.d} />
      </div>
    </main>
  );
}
