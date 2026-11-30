import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/PageHeader';
import { ImportWizard } from '@/components/students/ImportWizard';
import { requirePage } from '@/lib/guard';
import { isOffice } from '@/lib/permissions';

export const metadata: Metadata = { title: 'Nhập nhiều học viên' };

/** Nhập nhiều học viên từ Excel / Google Sheet và link biểu mẫu cho học viên tự đăng ký. */
export default async function ImportPage() {
  const { me, shell } = await requirePage('nhap-hoc-vien');
  if (!isOffice(me)) redirect('/admin');
  return (<><PageHeader me={me} slug="nhap-hoc-vien" title="Nhập nhiều học viên" pending={shell.pending} /><ImportWizard /></>);
}
