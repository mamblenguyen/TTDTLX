import { redirect } from 'next/navigation';
import { adminUrl } from '@/lib/urls';
import type { Metadata } from 'next';
import { AdminDashboard } from '@/components/dashboard/AdminDashboard';
import { StaffDashboard } from '@/components/dashboard/StaffDashboard';
import { StudentDashboard, type Portal, type PracticeMe, type TheoryMe } from '@/components/dashboard/StudentDashboard';
import type { Panel } from '@/components/schedule/SelfBook';
import { Calendar } from '@/components/schedule/Calendar';
import type { CalConfig } from '@/lib/calendar';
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
  if (me.role === 'sap_lich') redirect(adminUrl('viec-hom-nay', { ...(searchParams.msg ? { msg: searchParams.msg, type: searchParams.type } : {}) }));   // Sắp lịch dùng Việc hôm nay (có cả lịch tháng) thay cho Tổng quan
  if (me.role === 'giao_vien') return <StaffHome me={me} />;
  if (me.role === 'hoc_vien') return <StudentHome me={me} />;
  if (me.role !== 'admin') redirect('/admin/dashboard');
  const q = new URLSearchParams(); for (const k of ['dt', 'dt_from', 'dt_to']) if (searchParams[k]) q.set(k, searchParams[k]!);
  const [ov, ex, shell] = await Promise.all([api<Overview>(`/dashboard/overview${q.size ? `?${q}` : ''}`), api<Extras>('/dashboard/extras'), getShellData(me)]);
  return (
    <>
      <PageHeader me={me} slug="dashboard" title="Tổng quan" pending={shell.pending} />
      {ov.status !== 200 || ex.status !== 200 ? <Alert>{(ov.data as any)?.message || 'Không tải được số liệu Tổng quan.'}</Alert> : <AdminDashboard me={me} ov={ov.data} ex={ex.data} chartsOpen={q.size > 0} />}
    </>
  );
}

/** Tổng quan của Giáo viên và Sắp lịch. */
async function StaffHome({ me }: { me: Me }) {
  const [mine, inbox, shell, cal] = await Promise.all([api<Mine>('/dashboard/mine'), me.role === 'sap_lich' ? api<Inbox>('/inbox') : Promise.resolve(null), getShellData(me), api<CalConfig>('/calendar/config?che_do=month')]);
  return (
    <>
      <PageHeader me={me} slug="dashboard" title="Tổng quan" pending={shell.pending} />
      {mine.status !== 200 ? <Alert>{(mine.data as any)?.message || 'Không tải được Tổng quan.'}</Alert> : <StaffDashboard me={me} d={mine.data} inbox={inbox && inbox.status === 200 ? inbox.data : null} />}
      {cal.status === 200 ? <section className="mt-5"><h2 className="mb-3 mt-0 text-[17px] font-bold text-slate-800">Lịch tháng</h2><Calendar cfg={cal.data} pendingList={[]} panel={null} /></section> : null}
    </>
  );
}

/** Tổng quan của học viên (cổng thông tin). */
async function StudentHome({ me }: { me: Me }) {
  const [pr, cal, pn, th, pm, ct] = await Promise.all([api<Portal>('/portal'), api<CalConfig>('/calendar/config'), api<Panel>('/booking/panel'), api<TheoryMe>('/theory/me'), api<PracticeMe>('/practice-me'), api<{ phone?: string; zalo?: string }>('/contact')]);
  if (pr.status >= 400 || cal.status >= 400) redirect(adminUrl('dang-nhap', { msg: (pr.data as any)?.message || 'Không tải được hồ sơ.', type: 'error' }));
  return (
    <>
      <PageHeader me={me} slug="dashboard" title="Cổng thông tin học viên" pending={{ total: 0 }} />
      <StudentDashboard me={me} d={pr.data} cfg={cal.data} panel={pn.status < 400 ? pn.data : null} theory={th.status < 400 ? th.data : null} practice={pm.status < 400 ? pm.data : null} contact={ct.status < 400 ? ct.data : {}} />
    </>
  );
}
