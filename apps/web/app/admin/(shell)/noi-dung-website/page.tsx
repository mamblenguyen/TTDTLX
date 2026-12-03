import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { CurriculumEditor, type CurRow } from '@/components/courses/CurriculumEditor';
import { ActionForm } from '@/components/forms/ActionForm';
import { BizField } from '@/components/forms/BizForm';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card } from '@/components/ui/Card';
import { cn } from '@/components/ui/cn';
import { ConfirmForm } from '@/components/ui/ConfirmForm';
import { DataTable } from '@/components/ui/DataTable';
import { LinkButton } from '@/components/ui/Panel';
import { FAIL_MSG } from '@/lib/biz';
import { numberFormat } from '@/lib/format';
import { requirePage } from '@/lib/guard';
import { api } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import { deleteCourseAction, saveCourseAction } from './actions';
import { RowMenu } from '@/components/ui/RowMenu';

export const metadata: Metadata = { title: 'Khóa học' };

const select = 'block min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm';
const lab = 'mb-1.5 block text-[13px] font-bold text-slate-700';
interface Course { id: number; title: string; license: string; price: number; schedule: string; enroll: string; published: boolean }
interface CourseForm { v: Record<string, any>; docKinds: string[]; enrollStatus: string[] }
const tab = (on: boolean) => cn('-mb-px rounded-t-lg border border-transparent px-4 py-2.5 text-sm font-semibold', on ? 'border-slate-200 border-b-white bg-white text-brand' : 'text-slate-500 hover:text-brand');

/** Khóa học: danh sách, thông tin (giá, hạng, chương trình, giấy tờ cần kiểm tra) và tab Nội dung học. */
export default async function CoursesPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  const { me, shell } = await requirePage('noi-dung-website');
  const action = (searchParams.action ?? 'list').toLowerCase(), id = Math.max(0, parseInt(searchParams.id ?? '0', 10) || 0), t = (searchParams.tab ?? '').toLowerCase();
  const head = <PageHeader me={me} slug="noi-dung-website" title="Khóa học" pending={shell.pending} />;

  if (action === 'course-add' || action === 'course-edit') {
    const cid = action === 'course-edit' ? id : 0;
    const r = await api<CourseForm>(cid ? `/course-form/${cid}` : '/course-form/new');
    if (r.status === 403) redirect(adminUrl('dashboard', { msg: (r.data as any)?.message || 'Bạn không có quyền.', type: 'error' }));
    if (r.status >= 400) redirect(adminUrl('noi-dung-website', { msg: (r.data as any)?.message || 'Không tìm thấy khóa học.', type: 'error' }));
    const f = r.data, v = f.v;
    const cu = cid ? await api<{ id: number; title: string; license?: string; rows: CurRow[] }>(`/course-form/${cid}/curriculum`) : null;
    const nav = cid ? (
      <nav aria-label="Khóa học" className="mb-4 flex gap-1 border-b border-slate-200">
        <Link href={adminUrl('noi-dung-website', { action: 'course-edit', id: cid })} aria-current={t !== 'noi-dung' ? 'page' : undefined} className={tab(t !== 'noi-dung')}>Thông tin khóa học</Link>
        <Link href={adminUrl('noi-dung-website', { action: 'course-edit', id: cid, tab: 'noi-dung' })} aria-current={t === 'noi-dung' ? 'page' : undefined} className={tab(t === 'noi-dung')}>Nội dung học{cu && cu.status < 400 && cu.data.rows.length ? ` (${cu.data.rows.length})` : ''}</Link>
      </nav>
    ) : null;
    if (cid && t === 'noi-dung' && cu && cu.status < 400) return <>{head}{nav}<CurriculumEditor key={cid} courseId={cid} title={cu.data.title} license={cu.data.license} initial={cu.data.rows} /></>;
    return (
      <>
        {head}{nav}
        <Card>
          <h2 className="mb-1 mt-0 text-[17px] font-bold text-slate-800">{cid ? 'Cập nhật' : 'Tạo'} khóa học</h2><p className="mb-4 mt-0 text-[13px] text-slate-500">Phần này quản lý giá, lịch và hạng của khóa học.</p>
          <ActionForm action={saveCourseAction.bind(null, cid)} submit="Lưu khóa học" className="max-w-[900px]">
            <div className="grid gap-x-5 sm:grid-cols-2"><BizField name="title" f={{ label: 'Tên khóa học', required: true, value: v.title }} /><BizField name="license" f={{ label: 'Hạng đào tạo (A1, A, B, C1...)', value: v.license }} /></div>
            <BizField name="price" f={{ label: 'Học phí niêm yết', type: 'number', value: v.price }} />
            <fieldset className="mb-4 rounded-lg border border-slate-200 px-4 pb-2"><legend className="px-1 text-[13px] font-bold text-slate-700">Chương trình đào tạo (dùng để tự điền hạng đăng ký và hợp đồng cho học viên)</legend>
              <div className="grid gap-x-5 sm:grid-cols-2"><BizField name="gio_lt" f={{ label: 'Số giờ học lý thuyết', type: 'number', value: v.gio_lt }} /><BizField name="gio_th" f={{ label: 'Số giờ học thực hành', type: 'number', value: v.gio_th }} /><BizField name="gio_mp" f={{ label: 'Số giờ học mô phỏng', type: 'number', value: v.gio_mp }} /><BizField name="km_th" f={{ label: 'Quãng đường thực hành (km)', type: 'number', value: v.km_th }} /></div>
            </fieldset>
            <div className="mb-4"><span className={lab}>Giấy tờ cần kiểm tra cho hồ sơ ghi danh mới</span><input type="hidden" name="document_policy_submitted" value="1" />
              <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-sm">{f.docKinds.map((k) => <label key={k} className="flex items-center gap-1.5"><input type="checkbox" name="required_documents[]" value={k} defaultChecked={(v.docs as string[]).includes(k)} className="size-4 accent-brand" />{k}</label>)}</div>
              <p className="mb-0 mt-1 text-xs text-slate-500">Áp dụng khi tạo lần ghi danh mới; không đổi hồi tố checklist hồ sơ đã tiếp nhận.</p></div>
            <div className="grid gap-x-5 sm:grid-cols-2">
              <div className="mb-4"><label htmlFor="c-st" className={lab}>Tuyển sinh</label><select id="c-st" name="status" defaultValue={v.enroll} className={select}>{f.enrollStatus.map((s) => <option key={s}>{s}</option>)}</select></div>
              <div className="mb-4"><label htmlFor="c-ps" className={lab}>Trạng thái khóa học</label><select id="c-ps" name="post_status" defaultValue={v.post_status === 'publish' ? 'publish' : 'draft'} className={select}><option value="publish">Đang mở lớp</option><option value="draft">Tạm đóng (chưa mở lớp)</option></select></div>
            </div>
          </ActionForm>
          <div className="mt-3"><LinkButton href={adminUrl('noi-dung-website')}>Hủy</LinkButton></div>
        </Card>
      </>
    );
  }

  const r = await api<Course[]>('/course-form');
  if (r.status >= 400) redirect(adminUrl('dashboard', { msg: (r.data as any)?.message || FAIL_MSG, type: 'error' }));
  return (
    <>
      <PageHeader me={me} slug="noi-dung-website" title="Khóa học" pending={shell.pending} actions={<LinkButton primary href={adminUrl('noi-dung-website', { action: 'course-add' })}>+ Tạo khóa học</LinkButton>} />
      <p className="mb-3 mt-0 text-[13px] text-slate-500">Chỉ quản lý các bài thuộc loại <strong>Khóa học</strong>.</p>
      <DataTable empty="Chưa có khóa học." head={['Khóa học', 'Hạng', 'Học phí', 'Khai giảng', 'Tuyển sinh', 'Hiển thị', '']}
        rows={r.data.map((k) => [<strong key="t">{k.title}</strong>, k.license, numberFormat(k.price), k.schedule, k.enroll, k.published ? 'Công khai' : 'Bản nháp',
          <div key="a" className="flex flex-wrap gap-1.5"><LinkButton href={adminUrl('noi-dung-website', { action: 'course-edit', id: k.id })}>Sửa</LinkButton><LinkButton href={adminUrl('noi-dung-website', { action: 'course-edit', id: k.id, tab: 'noi-dung' })}>Nội dung học</LinkButton>
            <RowMenu><ConfirmForm action={deleteCourseAction} fields={{ id: k.id }} label="Xóa" variant="danger" confirm="Chuyển khóa học này vào thùng rác?" /></RowMenu></div>])} />
    </>
  );
}
