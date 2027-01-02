import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { ActionForm } from '@/components/forms/ActionForm';
import { BizField } from '@/components/forms/BizForm';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card } from '@/components/ui/Card';
import { ConfirmForm } from '@/components/ui/ConfirmForm';
import { DataTable } from '@/components/ui/DataTable';
import { LinkButton } from '@/components/ui/Panel';
import { RowMenu } from '@/components/ui/RowMenu';
import { FAIL_MSG } from '@/lib/biz';
import { requirePage } from '@/lib/guard';
import { canAccessModule, isAdmin } from '@/lib/permissions';
import { api } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import { deleteSchoolAction, saveSchoolAction } from './actions';

export const metadata: Metadata = { title: 'Trường đào tạo' };

interface Row { id: number; name: string; link: string; note: string; students: number; khoa: string[] }

/** Cài đặt → Trường đào tạo: mỗi trường có link học online 120 giờ (treo giờ) riêng; chọn trường trong hồ sơ học viên. */
export default async function SchoolsPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  const { me, shell } = await requirePage('truong-dao-tao');
  if (!isAdmin(me) || !canAccessModule(me, 'cai-dat')) redirect(adminUrl('dashboard', { msg: 'Chỉ quản trị viên có quyền Cài đặt được quản lý trường đào tạo.', type: 'error' }));
  const r = await api<{ items: Row[] }>('/schools');
  if (r.status >= 400) redirect(adminUrl('dashboard', { msg: (r.data as any)?.message || FAIL_MSG, type: 'error' }));
  const rows = r.data.items, action = searchParams.action, id = Math.max(0, parseInt(searchParams.id ?? '0', 10) || 0);

  if (action === 'them' || action === 'sua') {
    const x = (action === 'sua' ? rows.find((y) => y.id === id) : null) ?? { id: 0, name: '', link: '', note: '', students: 0, khoa: [] };
    if (action === 'sua' && !x.id) redirect(adminUrl('truong-dao-tao', { msg: 'Không tìm thấy trường cần sửa.', type: 'error' }));
    return (
      <>
        <PageHeader me={me} slug="truong-dao-tao" title={x.id ? `Sửa trường: ${x.name}` : 'Thêm trường đào tạo'} pending={shell.pending} />
        <Card>
          <ActionForm action={saveSchoolAction} submit="Lưu" className="max-w-[720px]">
            <input type="hidden" name="id" value={x.id} />
            <BizField name="ten" f={{ label: 'Tên trường', required: true, value: x.name }} />
            <BizField name="link" f={{ label: 'Link học online 120 giờ (treo giờ)', required: true, value: x.link }} />
            <p className="-mt-2 mb-3 text-xs text-slate-500">Ví dụ https://shlxcgdbcantho.huelms.com. Tài khoản (số CCCD) và mật khẩu mặc định dùng chung cho mọi trường, đặt ở Cài đặt → Lịch lý thuyết.</p>
            <BizField name="ghi_chu" f={{ label: 'Ghi chú', type: 'textarea', value: x.note }} />
            {x.students || x.khoa.length ? <p className="mb-3 mt-0 rounded-lg bg-amber-50 px-3 py-2 text-[13px] text-amber-900">{[x.students ? `${x.students} học viên` : '', x.khoa.length ? `khóa ${x.khoa.join(', ')}` : ''].filter(Boolean).join(' và ')} đang chọn trường này. Đổi link thì các tin gửi sau sẽ dùng link mới.</p> : null}
          </ActionForm>
          <div className="mt-3"><LinkButton href={adminUrl('truong-dao-tao')}>Hủy</LinkButton></div>
        </Card>
      </>
    );
  }

  return (
    <>
      <PageHeader me={me} slug="truong-dao-tao" title="Trường đào tạo" pending={shell.pending} actions={<LinkButton primary href={adminUrl('truong-dao-tao', { action: 'them' })}>+ Thêm trường</LinkButton>} />
      <p className="mb-3 mt-0 text-sm text-slate-500">Mỗi trường có một link học online 120 giờ riêng. Chọn trường cho cả khóa ở trang Lớp học, hoặc cho từng học viên ở Thêm / Sửa hồ sơ. Học viên nhận link theo trường của khóa; khóa chưa chọn thì theo trường trong hồ sơ. Chưa biết trường thì hệ thống chưa gửi. Link chung chỉ dùng khi nhân viên vẫn bấm gửi bằng tay lúc chưa biết trường.</p>
      <DataTable head={['Trường', 'Link học online 120 giờ', 'Học viên', 'Khóa', '']} empty="Chưa có trường nào. Bấm “+ Thêm trường”."
        rows={rows.map((x) => [
          <span key="n"><strong>{x.name}</strong>{x.note ? <small className="block text-slate-500">{x.note}</small> : null}</span>,
          x.link ? <a key="l" href={x.link} target="_blank" rel="noopener noreferrer" className="break-all font-semibold text-brand hover:underline">{x.link}</a> : <span key="l" className="text-danger">Chưa có link</span>,
          <span key="s" className="tabular-nums">{x.students}</span>,
          <span key="k">{x.khoa.length ? x.khoa.join(', ') : '—'}</span>,
          <div key="a" className="flex flex-wrap gap-1.5"><LinkButton href={adminUrl('truong-dao-tao', { action: 'sua', id: x.id })}>Sửa</LinkButton>
            <RowMenu><ConfirmForm action={deleteSchoolAction} fields={{ id: x.id }} label="Xóa" variant="danger" confirm={`Xóa trường ${x.name}? Chỉ xóa được trường chưa có học viên hoặc khóa nào chọn.`} /></RowMenu></div>,
        ])} />
    </>
  );
}
