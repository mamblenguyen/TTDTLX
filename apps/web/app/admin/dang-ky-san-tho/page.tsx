import type { Metadata } from 'next';
import { LinkRegisterPage } from '@/components/schedule/LinkRegisterPage';

export const metadata: Metadata = { title: 'Đăng ký giờ học sân thô', referrer: 'no-referrer' };
export const dynamic = 'force-dynamic';

/** Lịch + đăng ký giờ SÂN THÔ bằng link riêng, không cần đăng nhập. */
export default function SanThoPublicPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  return <LinkRegisterPage cat="san_tho" searchParams={searchParams} />;
}
