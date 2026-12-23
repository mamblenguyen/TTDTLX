import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/PageHeader';
import { ThuTinZaloPanel } from '@/components/schedule/ThuTinZaloPanel';
import { requirePage } from '@/lib/guard';
import { isSuperAdmin } from '@/lib/permissions';
import { adminUrl } from '@/lib/urls';

export const metadata: Metadata = { title: 'Thử tin Zalo' };

/** Trang thử tin Zalo qua n8n: chỉ quản trị cấp cao, chỉ hồ sơ thử. */
export default async function ThuTinZaloPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  const { me, shell } = await requirePage('cai-dat-san-tho');
  if (!isSuperAdmin(me)) redirect(adminUrl('cai-dat-san-tho', { tab: 'n8n', msg: 'Chỉ quản trị cấp cao được dùng trang thử tin.', type: 'error' }));
  return (
    <>
      <PageHeader me={me} slug="cai-dat-san-tho" title="Thử tin Zalo" pending={shell.pending} />
      <ThuTinZaloPanel initialHv={String(searchParams.hv ?? '')} />
    </>
  );
}
