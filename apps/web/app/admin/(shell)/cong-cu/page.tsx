import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card } from '@/components/ui/Card';
import { ConfirmForm } from '@/components/ui/ConfirmForm';
import { DataTable } from '@/components/ui/DataTable';
import { requirePage } from '@/lib/guard';
import { api } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import { backupAction, restoreAction } from './actions';
import { RestoreForm } from './RestoreForm';

export const metadata: Metadata = { title: 'Xuất dữ liệu / Sao lưu' };
export const dynamic = 'force-dynamic';

const dmyHms = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)} ${s.slice(11, 19)}`;
const btn = 'inline-flex min-h-[42px] items-center justify-center rounded-lg border px-4 text-sm font-semibold';
const FILES: [string, string][] = [['students', 'Học viên CSV/Excel'], ['payments', 'Học phí CSV/Excel'], ['results', 'Kết quả thi CSV/Excel']];
interface Tools { backups: { id: number; name: string; at: string; size: string; checksum: string }[]; versions: { at: string; module: string; id: number; action: string; account: number }[] }

/** Xuất dữ liệu, sao lưu / phục hồi và lịch sử phiên bản dữ liệu. */
export default async function ToolsPage() {
  const { me, shell } = await requirePage('cong-cu');
  const r = await api<Tools & { message?: string }>('/tools');
  if (r.status >= 400) redirect(adminUrl('dashboard', { msg: r.data?.message || 'Bạn không có quyền.', type: 'error' }));
  const d = r.data, admin = me.role === 'admin';
  return (
    <>
      <PageHeader me={me} slug="cong-cu" title="Xuất dữ liệu / Sao lưu / Phiên bản" pending={shell.pending} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <h2 className="mb-3 mt-0 text-base font-bold">Xuất báo cáo</h2>
          <div className="flex flex-wrap gap-2.5">
            {FILES.map(([k, l]) => <a key={k} className={`${btn} border-slate-400 bg-white text-slate-800 hover:border-brand`} href={`/admin/cong-cu/file?kind=csv&type=${k}`}>{l}</a>)}
            <a target="_blank" rel="noopener" className={`${btn} border-brand bg-brand text-white`} href="/admin/cong-cu/file?kind=pdf">Báo cáo PDF</a>
          </div>
        </Card>
        <Card>
          <h2 className="mb-2 mt-0 text-base font-bold">Sao lưu ngay</h2>
          <p className="mt-0 text-sm text-slate-600">Bản sao gồm hồ sơ, tài khoản, dữ liệu nghiệp vụ và bản scan mã hóa, kể cả hồ sơ trong thùng rác.</p>
          <ConfirmForm action={backupAction} fields={{}} label="Tạo bản sao lưu" size="md" />
        </Card>
      </div>
      <Card className="mt-4">
        <h2 className="mb-2 mt-0 text-base font-bold">Phục hồi</h2>
        <p className="mt-0 text-sm text-slate-600">Hệ thống tạo bản sao dữ liệu hiện tại trước khi phục hồi. Hồ sơ phát sinh sau bản sao được chuyển vào thùng rác; bản sao trước phục hồi giữ lại thông tin để đối chiếu. File thiếu dữ liệu, sai ID hoặc hỏng bản scan sẽ không được phục hồi.</p>
        <RestoreForm action={restoreAction} />
      </Card>
      <h2 className="mb-2 mt-6 text-base font-bold">Các bản sao lưu</h2>
      <DataTable empty="Chưa có bản sao lưu." head={['File', 'Thời gian', 'Dung lượng', 'Checksum', '']}
        rows={d.backups.map((b) => [b.name, dmyHms(b.at), b.size, <code key="c">{b.checksum}…</code>, admin ? <a key="d" className="font-semibold text-blue-700 hover:underline" href={`/admin/cong-cu/file?kind=backup&id=${b.id}`}>Tải về</a> : ''])} />
      <h2 className="mb-2 mt-6 text-base font-bold">Lịch sử phiên bản dữ liệu</h2>
      <DataTable empty="Chưa có phiên bản." head={['Thời gian', 'Module', 'ID', 'Hành động', 'Tài khoản']}
        rows={d.versions.map((v) => [dmyHms(v.at), v.module, v.id, v.action, `#${v.account}`])} />
    </>
  );
}
