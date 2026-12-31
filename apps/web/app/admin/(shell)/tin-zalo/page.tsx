import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/PageHeader';
import { DieuKienTin, type DieuKienData } from '@/components/zalo/DieuKienTin';
import { DangTamDung, VaoHocList, type TamDungItem, type VaoHocItem } from '@/components/zalo/TinZaloLists';
import { Alert } from '@/components/ui/Alert';
import { cn } from '@/components/ui/cn';
import { requirePage } from '@/lib/guard';
import { isOffice } from '@/lib/permissions';
import { api } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';

export const metadata: Metadata = { title: 'Tin Zalo tự động' };

/** Tin Zalo tự động: khi nào hệ thống gửi tin gì (câu thường ngày), học viên cần chuyển Đang học, học viên đang tạm dừng tin. */
export default async function TinZaloPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  const { me, shell } = await requirePage('tin-zalo');
  if (!isOffice(me)) redirect('/admin');
  const tab = ['vao-hoc', 'tam-dung'].includes(searchParams.tab ?? '') ? searchParams.tab! : 'dieu-kien';
  const [dk, vh, td] = await Promise.all([tab === 'dieu-kien' ? api<DieuKienData>('/tin-zalo/dieu-kien') : null, api<{ items: VaoHocItem[] }>('/students/can-vao-hoc'), api<{ items: TamDungItem[] }>('/tin-zalo/dang-tam-dung')]);
  const vao = vh.data?.items ?? [], dung = td.data?.items ?? [];
  const TABS: [string, string][] = [['dieu-kien', 'Khi nào gửi tin'], ['vao-hoc', `Cần chuyển "Đang học" (${vao.length})`], ['tam-dung', `Đang tạm dừng tin (${dung.length})`]];
  return (
    <>
      <PageHeader me={me} slug="tin-zalo" title="Tin Zalo tự động" pending={shell.pending} />
      <nav aria-label="Mục" className="mb-4 flex flex-wrap gap-2">
        {TABS.map(([k, l]) => <Link key={k} href={adminUrl('tin-zalo', { tab: k === 'dieu-kien' ? undefined : k })} aria-current={k === tab ? 'page' : undefined} className={cn('min-h-[42px] content-center rounded-lg border px-4 text-sm font-semibold', k === tab ? 'border-brand bg-brand text-white' : 'border-slate-300 bg-white text-slate-700 hover:border-brand')}>{l}</Link>)}
      </nav>
      {tab === 'dieu-kien' ? (dk && dk.status === 200 ? <DieuKienTin d0={dk.data} /> : <Alert>{(dk?.data as any)?.message || 'Chưa tải được. Hãy tải lại trang.'}</Alert>) : tab === 'vao-hoc' ? <VaoHocList items={vao} /> : <DangTamDung items={dung} />}
    </>
  );
}
