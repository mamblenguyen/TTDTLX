import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { DocumentForm, type DocForm } from '@/components/documents/DocumentForm';
import { BizForm } from '@/components/forms/BizForm';
import { PageHeader } from '@/components/layout/PageHeader';
import { Alert } from '@/components/ui/Alert';
import { DataTable } from '@/components/ui/DataTable';
import { LinkButton } from '@/components/ui/Panel';
import { bizLabel } from '@/lib/biz';
import { dmy } from '@/lib/format';
import { requirePage } from '@/lib/guard';
import { api } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import { reviewDocumentAction } from './actions';

export const metadata: Metadata = { title: 'Kho hồ sơ số' };

interface Hub {
  token: string; isAdmin: boolean; pending: { id: number; type: string; no: string; status: string }[];
  rows: { id: number; owner: string; status: string; type: string; no: string; expiry?: string; fileId?: number }[];
}

/** Kho hồ sơ số: danh sách tài liệu, thêm/sửa tài liệu, kiểm tra/duyệt. Không xóa lịch sử giấy tờ. */
export default async function DocumentsPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  const { me, shell } = await requirePage('ho-so-so');
  const action = (searchParams.action ?? 'list').toLowerCase(), id = Math.max(0, parseInt(searchParams.id ?? '0', 10) || 0);
  const head = <PageHeader me={me} slug="ho-so-so" title="Kho hồ sơ số" pending={shell.pending} />;
  if (action === 'delete') redirect(adminUrl('ho-so-so', { msg: 'Không xóa lịch sử giấy tờ. Tải phiên bản mới hoặc từ chối tài liệu.', type: 'error' }));

  if (action === 'add' || action === 'edit') {
    const r = await api<DocForm>(id && action === 'edit' ? `/documents-hub/${id}/form` : '/documents-hub/form');
    if (r.status >= 400) redirect(adminUrl('ho-so-so', { msg: r.status === 404 ? 'Không tìm thấy tài liệu.' : (r.data as any)?.message || 'Không mở được tài liệu.', type: 'error' }));
    return <>{head}<DocumentForm key={`${action}-${id}`} id={id} f={r.data} /></>;
  }

  const r = await api<Hub>('/documents-hub');
  if (r.status >= 400) redirect(adminUrl('ho-so-so', { msg: (r.data as any)?.message || 'Không tải được kho hồ sơ.', type: 'error' }));
  const l = r.data, reviewId = searchParams.review_id ?? '';
  return (
    <>
      {head}
      {l.isAdmin ? <BizForm title="Kiểm tra / duyệt tài liệu" action={reviewDocumentAction} token={l.token} businessAction="document_review" fields={{
        document_id: { label: 'Mã tài liệu', type: 'select', required: true, options: [['', '— Chọn —'], ...l.pending.map((p): [string, string] => [String(p.id), [`#${p.id}`, p.type, p.no, bizLabel(p.status)].filter(Boolean).join(' · ')])], value: reviewId },
        decision: { label: 'Quyết định', type: 'select', required: true, options: [['approve', 'Hợp lệ'], ['reject', 'Từ chối']] },
        review_note: { label: 'Kết quả kiểm tra', type: 'textarea', required: true },
      }} /> : null}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3"><span className="text-[13px] text-slate-500">Tài liệu mới lưu mã hóa, chờ kiểm tra; không xóa lịch sử giấy tờ.</span><LinkButton primary href={adminUrl('ho-so-so', { action: 'add' })}>+ Tải tài liệu</LinkButton></div>
      {r.data.rows ? null : <Alert>Không có dữ liệu.</Alert>}
      <DataTable empty="Chưa có tài liệu nào." head={['Chủ hồ sơ', 'Loại', 'Số', 'Hết hạn', 'File', '']}
        rows={l.rows.map((x) => [`#${x.id} ${x.owner} — ${x.status}`, x.type, x.no, x.expiry ? dmy(x.expiry) : '—', x.fileId ? <a key="f" className="font-semibold text-brand hover:underline" target="_blank" rel="noreferrer" href={adminUrl('tep-ho-so', { id: x.fileId })}>Mở file</a> : '', <LinkButton key="e" href={adminUrl('ho-so-so', { action: 'edit', id: x.id })}>Sửa</LinkButton>])} />
    </>
  );
}
