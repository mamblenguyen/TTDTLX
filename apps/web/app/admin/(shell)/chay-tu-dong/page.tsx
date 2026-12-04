import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/PageHeader';
import { AutoRunPanel, type AutoOverview } from '@/components/practice/AutoRunPanel';
import { SanThoProposals, loadProposals } from '@/components/practice/SanThoProposals';
import { Alert } from '@/components/ui/Alert';
import { FAIL_MSG } from '@/lib/biz';
import { requirePage } from '@/lib/guard';
import { isOffice } from '@/lib/permissions';
import { api } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';

export const metadata: Metadata = { title: 'Chạy tự động toàn bộ' };

/** Chạy tự động toàn bộ: duyệt lý thuyết → xếp gói thực hành → ghép rước trong một lần bấm, kèm báo cáo việc còn lại. */
export default async function AutoRunPage() {
  const { me, shell } = await requirePage('chay-tu-dong');
  if (!isOffice(me)) redirect(adminUrl('dashboard', { msg: 'Bạn không có quyền truy cập mục này.', type: 'error' }));
  const [r, cfg, proposals] = await Promise.all([api<AutoOverview>('/auto-run/overview'), api<{ teachers: { id: number; name: string; type?: string }[] }>('/calendar/config'), loadProposals()]);
  const teachers = (cfg.data?.teachers ?? []).filter((t) => !/lý thuyết/i.test(t.type ?? '')).map((t) => ({ id: t.id, name: t.name }));
  const head = <PageHeader me={me} slug="chay-tu-dong" title="Chạy tự động toàn bộ" pending={shell.pending} />;
  if (r.status >= 400) return <>{head}<Alert>{(r.data as any)?.message || FAIL_MSG}</Alert></>;
  return <>{head}<SanThoProposals proposals={proposals} back="chay-tu-dong" /><AutoRunPanel o={r.data} teachers={teachers} /></>;
}
