import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/PageHeader';
import { ZaloTask, UnlinkedContacts, type Unlinked, type ZaloItem } from '@/components/zalo/ZaloTask';
import { Alert } from '@/components/ui/Alert';
import { ConfirmForm } from '@/components/ui/ConfirmForm';
import { zaloDoneAllAction } from './actions';
import { cn } from '@/components/ui/cn';
import { requirePage } from '@/lib/guard';
import { api } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';

export const metadata: Metadata = { title: 'Báo khách qua Zalo' };

const STATUS: [string, string][] = [['pending', 'Đang chờ'], ['done', 'Đã báo'], ['skipped', 'Đã bỏ qua']];
const chip = 'rounded-full border px-3.5 py-1.5 text-[13px] font-semibold';

/** Báo khách qua Zalo: hàng đợi tin người sắp lịch phải báo tay cho học viên không dùng app, và gắn người nhắn OA với hồ sơ. */
export default async function ZaloPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  const { me, shell } = await requirePage('bao-zalo');
  if (me.role === 'giao_vien') redirect('/admin');
  const status = ['pending', 'done', 'skipped'].includes(searchParams.status ?? '') ? searchParams.status! : 'pending', mine = searchParams.mine === '1';
  const [r, oa] = await Promise.all([api<{ items: ZaloItem[]; summary: { pending: number; doneToday: number; skippedToday: number; overdue: number } }>(`/zalo-tasks?${new URLSearchParams({ status, ...(mine && { mine: '1' }) })}`), api<{ unlinked: Unlinked[]; windowHours: number }>('/zalo-oa/contacts')]);
  const items = r.data?.items ?? [], sum = r.data?.summary ?? { pending: 0, doneToday: 0, skippedToday: 0, overdue: 0 }, un = oa.data?.unlinked ?? [];
  return (
    <>
      <PageHeader me={me} slug="bao-zalo" title="Báo khách qua Zalo" pending={shell.pending} />
      <Alert tone="success">Danh sách học viên cần <strong>báo tay qua Zalo</strong>: khách chọn nhận qua Zalo, chưa cài app, lâu không mở app, hoặc tin Zalo tự động gửi lỗi. Bấm <em>Mở Zalo</em>, dán nội dung đã soạn sẵn rồi bấm <em>Đã báo</em>.</Alert>
      <p className="mb-3 mt-0 text-sm"><strong>Hôm nay:</strong> {sum.pending} đang chờ{sum.overdue ? <> (<span className="font-semibold text-danger">{sum.overdue} quá 2 giờ</span>)</> : null} · {sum.doneToday} đã báo · {sum.skippedToday} bỏ qua</p>
      <nav aria-label="Trạng thái" className="mb-4 flex flex-wrap gap-2">
        {STATUS.map(([k, l]) => <Link key={k} href={adminUrl('bao-zalo', { status: k, mine: mine ? 1 : undefined })} aria-current={k === status ? 'page' : undefined} className={cn(chip, k === status ? 'border-brand bg-brand text-white' : 'border-slate-300 bg-white text-slate-700 hover:border-brand')}>{l}</Link>)}
        {me.role === 'sap_lich' ? <Link href={adminUrl('bao-zalo', { status, mine: mine ? undefined : 1 })} className={cn(chip, mine ? 'border-brand bg-brand-soft text-brand' : 'border-slate-300 bg-white text-slate-700 hover:border-brand')}>{mine ? '✓ ' : ''}Chỉ việc của tôi</Link> : null}
      </nav>
      {un.length ? <UnlinkedContacts list={un} windowHours={oa.data.windowHours} /> : null}
      {!items.length ? <p className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">{status === 'pending' ? 'Không có học viên nào cần báo Zalo.' : 'Chưa có mục nào.'}</p> : null}
      {status === 'pending' && items.length > 1 ? <div className="mb-3"><ConfirmForm action={zaloDoneAllAction} fields={{ ids: JSON.stringify(items.map((t) => t.id)) }} confirm={`Chỉ bấm khi bạn đã gửi Zalo cho cả ${items.length} học viên trong danh sách. Ghi nhận tất cả là đã báo?`} label={`Đã báo tất cả (${items.length})`} variant="secondary" /></div> : null}
      {items.map((t) => <ZaloTask key={t.id} t={t} />)}
    </>
  );
}
