import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/PageHeader';
import { TinhNoiOBoard } from '@/components/students/TinhNoiOBoard';
import { requirePage } from '@/lib/guard';
import { isOffice } from '@/lib/permissions';
import { adminUrl } from '@/lib/urls';

export const metadata: Metadata = { title: 'Học viên chưa xác nhận tỉnh nơi ở' };

/** Hồ sơ Đang học chưa xác nhận tỉnh nơi ở: tỉnh gợi ý từ địa chỉ, nhân viên bấm Xác nhận hoặc chọn tỉnh khác. */
export default async function TinhNoiOPage() {
  const { me, shell } = await requirePage('tinh-noi-o');
  if (!isOffice(me)) redirect(adminUrl('dashboard', { msg: 'Bạn không có quyền truy cập mục này.', type: 'error' }));
  return (<><PageHeader me={me} slug="tinh-noi-o" title="Học viên chưa xác nhận tỉnh nơi ở" pending={shell.pending} /><TinhNoiOBoard /></>);
}
