import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/PageHeader';
import { GhepRuocDatBoard } from '@/components/schedule/GhepRuocDatBoard';
import { requirePage } from '@/lib/guard';
import { isOffice } from '@/lib/permissions';
import { adminUrl } from '@/lib/urls';

export const metadata: Metadata = { title: 'Ghép rước DAT' };

/** Ghép rước khi học DAT (học viên đăng ký ở Cần Thơ): yêu cầu chờ, gợi ý buổi DAT ghép kèm kịp giờ, xếp và báo học viên; danh mục điểm đón; cài đặt. */
export default async function GhepRuocDatPage() {
  const { me, shell } = await requirePage('ghep-ruoc-dat');
  if (!isOffice(me)) redirect(adminUrl('dashboard', { msg: 'Bạn không có quyền truy cập mục này.', type: 'error' }));
  return (
    <>
      <PageHeader me={me} slug="ghep-ruoc-dat" title="Ghép rước DAT" pending={shell.pending} />
      <GhepRuocDatBoard />
    </>
  );
}
