import { AuthShell } from '@/components/auth/AuthShell';
import { Alert } from '@/components/ui/Alert';
import { PublicCalendar, type LinkCat, type PublicInfo } from '@/components/schedule/PublicCalendar';
import { api } from '@/lib/server-api';
import { linkError } from '@/lib/link-error';
import { ZaloOaBox } from '@/components/ui/ZaloOaBox';

interface Info extends PublicInfo { state: 'open' | 'closed'; message?: string; zalo_oa?: string | null }
const TITLE: Record<LinkCat, { lead: string; sub: string }> = {
  san_tho: { lead: 'Đăng ký giờ học sân thô', sub: 'Lịch học và đăng ký giờ sân thô' },
  sa_hinh: { lead: 'Đăng ký giờ học sa hình (cảm ứng)', sub: 'Lịch học và đăng ký giờ sa hình (cảm ứng)' },
  duong_truong: { lead: 'Đăng ký giờ học DAT', sub: 'Lịch học và đăng ký giờ DAT' },
};

/** Trang đăng ký giờ học bằng link riêng (?t=mã, tùy chọn &d=ngày mở sẵn), không cần đăng nhập; mã trong link quyết định học viên nào. */
export async function LinkRegisterPage({ cat, searchParams }: { cat: LinkCat; searchParams: Record<string, string | undefined> }) {
  const t = String(searchParams.t ?? '').slice(0, 60), title = process.env.SITE_NAME || 'Trung tâm đào tạo lái xe';
  const r = await api<Info>(`/san-tho-public/${encodeURIComponent(t)}?cat=${cat}`);
  if (r.status >= 400) { const m = linkError(r.data); return <AuthShell title={title}><Alert>{m}</Alert>{/liên kết mới/i.test(m) ? null : <p className="text-center text-sm text-slate-600">Bạn nhắn Zalo cho trung tâm (hoặc gọi văn phòng) để nhận liên kết mới.</p>}</AuthShell>; }
  const d = r.data;
  if (d.state === 'closed') return <AuthShell title={title} lead={TITLE[cat].lead}><p className="mt-0 text-sm">Xin chào <strong>{d.name}</strong></p><Alert><span className="whitespace-pre-line">{d.message}</span></Alert><ZaloOaBox url={d.zalo_oa} /></AuthShell>;
  return (
    <main className="min-h-screen bg-brand px-3 py-6">
      <div className="mx-auto w-full max-w-[640px] rounded-[14px] bg-white px-4 py-6 shadow-[0_20px_60px_rgba(0,0,0,.25)] sm:px-6">
        <h1 className="mb-0.5 text-center text-lg font-semibold text-brand">{title}</h1>
        <p className="mb-4 mt-0 text-center text-[13px] text-slate-500">{TITLE[cat].sub}</p>
        <PublicCalendar token={t} info={d} initialDate={searchParams.d} cat={cat} />
        <ZaloOaBox url={d.zalo_oa} />
      </div>
    </main>
  );
}
