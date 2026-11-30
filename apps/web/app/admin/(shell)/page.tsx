import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { AdminDashboard } from '@/components/dashboard/AdminDashboard';
import { StaffDashboard } from '@/components/dashboard/StaffDashboard';
import { PageHeader } from '@/components/layout/PageHeader';
import { Alert } from '@/components/ui/Alert';
import { api, getMe, getShellData } from '@/lib/server-api';
import type { Me } from '@/types/auth';
import type { Extras, Inbox, Mine, Overview } from '@/types/dashboard';

export const metadata: Metadata = { title: 'Tổng quan' };

/**
 * Tổng quan (/admin). Quản trị viên dùng trang Next.js này; các vai trò khác tạm dùng bản cũ ở /admin/dashboard
 * cho đến khi Tổng quan của họ được chuyển sang.
 */
export default async function DashboardPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  const me = await getMe();
  if (!me) redirect('/admin/dang-nhap');
  if (me.role === 'giao_vien' || me.role === 'sap_lich') return <StaffHome me={me} />;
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

/** Tổng quan của Giáo viên và Sắp lịch. */
async function StaffHome({ me }: { me: Me }) {
  const [mine, inbox, shell] = await Promise.all([api<Mine>('/dashboard/mine'), me.role === 'sap_lich' ? api<Inbox>('/inbox') : Promise.resolve(null), getShellData(me)]);
  return (
    <>
      <PageHeader me={me} slug="dashboard" title="Tổng quan" pending={shell.pending} />
      {mine.status !== 200 ? <Alert>{(mine.data as any)?.message || 'Không tải được Tổng quan.'}</Alert> : <StaffDashboard me={me} d={mine.data} inbox={inbox && inbox.status === 200 ? inbox.data : null} />}
    </>
  );
}
