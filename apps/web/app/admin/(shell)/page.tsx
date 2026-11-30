import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { AdminDashboard } from '@/components/dashboard/AdminDashboard';
import { PageHeader } from '@/components/layout/PageHeader';
import { Alert } from '@/components/ui/Alert';
import { api, getMe, getShellData } from '@/lib/server-api';
import type { Extras, Overview } from '@/types/dashboard';

export const metadata: Metadata = { title: 'Tổng quan' };

/**
 * Tổng quan (/admin). Quản trị viên dùng trang Next.js này; các vai trò khác tạm dùng bản cũ ở /admin/dashboard
 * cho đến khi Tổng quan của họ được chuyển sang.
 */
export default async function DashboardPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  const me = await getMe();
  if (!me) redirect('/admin/dang-nhap');
  if (me.role !== 'admin') redirect('/admin/dashboard');
  const q = new URLSearchParams(); for (const k of ['dt', 'dt_from', 'dt_to']) if (searchParams[k]) q.set(k, searchParams[k]!);
  const [ov, ex, shell] = await Promise.all([api<Overview>(`/dashboard/overview${q.size ? `?${q}` : ''}`), api<Extras>('/dashboard/extras'), getShellData(me)]);
  return (
    <>
      <PageHeader me={me} slug="dashboard" title="Tổng quan" pending={shell.pending} />
      {ov.status !== 200 || ex.status !== 200 ? <Alert>{(ov.data as any)?.message || 'Không tải được số liệu Tổng quan.'}</Alert> : <AdminDashboard me={me} ov={ov.data} ex={ex.data} />}
    </>
  );
}
