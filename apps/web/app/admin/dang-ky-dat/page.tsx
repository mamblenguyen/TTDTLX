import type { Metadata } from 'next';
import { LinkRegisterPage } from '@/components/schedule/LinkRegisterPage';

export const metadata: Metadata = { title: 'Đăng ký giờ học DAT', referrer: 'no-referrer' };
export const dynamic = 'force-dynamic';

/** Lịch + đăng ký giờ DAT (đường trường) bằng link riêng, không cần đăng nhập. */
export default function DatPublicPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  return <LinkRegisterPage cat="duong_truong" searchParams={searchParams} />;
}
