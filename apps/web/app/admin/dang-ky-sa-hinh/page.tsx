import type { Metadata } from 'next';
import { LinkRegisterPage } from '@/components/schedule/LinkRegisterPage';

export const metadata: Metadata = { title: 'Đăng ký giờ học sa hình', referrer: 'no-referrer' };
export const dynamic = 'force-dynamic';

/** Lịch + đăng ký giờ SA HÌNH (cảm ứng) bằng link riêng, không cần đăng nhập; học một kèm một. */
export default function SaHinhPublicPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  return <LinkRegisterPage cat="sa_hinh" searchParams={searchParams} />;
}
