import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/Button';
import { AuditTable, type AuditRow } from '@/components/audit/AuditTable';
import { numberFormat } from '@/lib/format';
import { requirePage } from '@/lib/guard';
import { api } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';

export const metadata: Metadata = { title: 'Nhật ký hệ thống' };

const PER = 20;
interface Audit { total: number; page: number; module: string; actor: string; action: string; q: string; modules: string[]; rows: AuditRow[] }
const ACTIONS: [string, string][] = [['create', 'Thêm mới'], ['update', 'Cập nhật'], ['delete', 'Xóa']];
const pager = 'inline-flex min-h-[40px] items-center rounded-lg border border-slate-400 bg-white px-4 text-sm font-semibold text-slate-800 hover:border-brand hover:bg-brand-soft hover:text-brand';

/** Nhật ký hoạt động hệ thống, lọc theo phân hệ, phân trang. */
export default async function AuditPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  const { me, shell } = await requirePage('nhat-ky');
  const module = searchParams.module ?? '', entity = module ? Math.max(0, parseInt(searchParams.entity ?? '0', 10) || 0) : 0, paged = Math.max(1, parseInt(searchParams.paged ?? '1', 10) || 1);
  const actor = (searchParams.actor ?? '').trim(), action = searchParams.action ?? '', text = (searchParams.q ?? '').trim();
  const r = await api<Audit>(`/audit-page?${new URLSearchParams({ ...(module && { module }), ...(entity && { entity: String(entity) }), ...(actor && { actor }), ...(action && { action }), ...(text && { q: text }), limit: String(PER), paged: String(paged) })}`);
  if (r.status >= 400) redirect(adminUrl('dashboard', { msg: (r.data as any)?.message || 'Bạn không có quyền.', type: 'error' }));
  const d = r.data, pages = Math.max(1, Math.ceil(d.total / PER));
  return (
    <>
      <PageHeader me={me} slug="nhat-ky" title="Nhật ký hệ thống" pending={shell.pending} />
      <form method="get" className="mb-4 flex flex-wrap items-center gap-2.5">
        {entity ? <input type="hidden" name="entity" value={entity} /> : null}
        {entity ? <span className="text-sm text-slate-600">Chỉ hiện hoạt động của mã #{entity} · <Link className="font-semibold text-brand hover:underline" href={adminUrl('nhat-ky', { module })}>Xem tất cả</Link></span> : null}
        <select name="module" defaultValue={d.module} aria-label="Phân hệ" className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm"><option value="">Tất cả phân hệ</option>{d.modules.map((m) => <option key={m}>{m}</option>)}</select>
        <select name="action" defaultValue={d.action} aria-label="Hành động" className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm"><option value="">Mọi hành động</option>{ACTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <input name="actor" defaultValue={d.actor} placeholder="Người thực hiện" aria-label="Người thực hiện" className="min-h-[42px] w-40 rounded-lg border border-slate-300 bg-white px-3 text-sm" />
        <input name="q" defaultValue={d.q} placeholder="Tìm theo đối tượng (tên, mã…)" aria-label="Tìm theo đối tượng" className="min-h-[42px] w-56 rounded-lg border border-slate-300 bg-white px-3 text-sm" />
        <Button type="submit" variant="secondary">Lọc</Button><span className="text-sm text-slate-500 sm:ml-auto">{numberFormat(d.total)} hoạt động</span>
      </form>
      <AuditTable rows={d.rows} />
      {pages > 1 ? (
        <nav aria-label="Phân trang" className="mt-4 flex items-center justify-center gap-3 text-sm">
          {paged > 1 ? <Link className={pager} href={adminUrl('nhat-ky', { module, entity: entity || undefined, actor: actor || undefined, action: action || undefined, q: text || undefined, paged: paged - 1 })}>← Mới hơn</Link> : null}
          <span className="text-slate-500">Trang {paged} / {pages}</span>
          {paged < pages ? <Link className={pager} href={adminUrl('nhat-ky', { module, entity: entity || undefined, actor: actor || undefined, action: action || undefined, q: text || undefined, paged: paged + 1 })}>Cũ hơn →</Link> : null}
        </nav>
      ) : null}
    </>
  );
}
