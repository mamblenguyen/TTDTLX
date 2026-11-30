import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/PageHeader';
import { Tag } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { DataTable } from '@/components/ui/DataTable';
import { numberFormat } from '@/lib/format';
import { requirePage } from '@/lib/guard';
import { api } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';

export const metadata: Metadata = { title: 'Nhật ký hệ thống' };

const PER = 20;
const dmyHms = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)} ${s.slice(11, 19)}`;
interface Audit { total: number; page: number; module: string; modules: string[]; rows: { id: number; logId: number; at: string; actor: string; action: string; module: string; title: string; ip: string }[] }
const pager = 'inline-flex min-h-[40px] items-center rounded-lg border border-slate-400 bg-white px-4 text-sm font-semibold text-slate-800 hover:border-brand hover:bg-brand-soft hover:text-brand';

/** Nhật ký hoạt động hệ thống, lọc theo phân hệ, phân trang. */
export default async function AuditPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  const { me, shell } = await requirePage('nhat-ky');
  const module = searchParams.module ?? '', entity = module ? Math.max(0, parseInt(searchParams.entity ?? '0', 10) || 0) : 0, paged = Math.max(1, parseInt(searchParams.paged ?? '1', 10) || 1);
  const r = await api<Audit>(`/audit-page?${new URLSearchParams({ ...(module && { module }), ...(entity && { entity: String(entity) }), limit: String(PER), paged: String(paged) })}`);
  if (r.status >= 400) redirect(adminUrl('dashboard', { msg: (r.data as any)?.message || 'Bạn không có quyền.', type: 'error' }));
  const d = r.data, pages = Math.max(1, Math.ceil(d.total / PER));
  return (
    <>
      <PageHeader me={me} slug="nhat-ky" title="Nhật ký hệ thống" pending={shell.pending} />
      <form method="get" className="mb-4 flex flex-wrap items-center gap-2.5">
        {entity ? <input type="hidden" name="entity" value={entity} /> : null}
        {entity ? <span className="text-sm text-slate-600">Chỉ hiện hoạt động của mã #{entity} · <Link className="font-semibold text-brand hover:underline" href={adminUrl('nhat-ky', { module })}>Xem tất cả</Link></span> : null}
        <select name="module" defaultValue={d.module} aria-label="Phân hệ" className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm"><option value="">Tất cả phân hệ</option>{d.modules.map((m) => <option key={m}>{m}</option>)}</select>
        <Button type="submit" variant="secondary">Lọc</Button><span className="text-sm text-slate-500 sm:ml-auto">{numberFormat(d.total)} hoạt động</span>
      </form>
      <DataTable empty="Chưa có hoạt động nào." head={['Thời gian', 'Người thực hiện', 'Hành động', 'Module', 'Đối tượng', 'IP']}
        rows={d.rows.map((l) => [l.at ? dmyHms(l.at) : '—', l.actor, <Tag key="a">{l.action}</Tag>, l.module, <span key="t">{l.title} <small className="text-slate-500">#{l.id}</small></span>, l.ip])} />
      {pages > 1 ? (
        <nav aria-label="Phân trang" className="mt-4 flex items-center justify-center gap-3 text-sm">
          {paged > 1 ? <Link className={pager} href={adminUrl('nhat-ky', { module, entity: entity || undefined, paged: paged - 1 })}>← Mới hơn</Link> : null}
          <span className="text-slate-500">Trang {paged} / {pages}</span>
          {paged < pages ? <Link className={pager} href={adminUrl('nhat-ky', { module, entity: entity || undefined, paged: paged + 1 })}>Cũ hơn →</Link> : null}
        </nav>
      ) : null}
    </>
  );
}
