import Link from 'next/link';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { AccountNote } from '@/components/students/AccountMessage';
import { decodeAccountNote } from '@/lib/account-message';
import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/PageHeader';
import { StudentDetail, type StudentDetailData } from '@/components/students/StudentDetail';
import { DaTaoXong } from '@/components/students/DaTaoXong';
import { StudentTable } from '@/components/students/StudentTable';
import type { TheoryData } from '@/components/students/TheoryOfficeCard';
import { StudentForm, type StudentFormData } from '@/components/students/StudentForm';
import { archiveStudentAction, deleteStudentAction, kiemTrungAction, saveStudentAction, studentDocsAction } from './actions';
import { ArchiveStudent, DeleteStudent, type DeletePreview } from '@/components/students/ArchiveViews';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { LinkButton } from '@/components/ui/Panel';
import { STUDENT_STATUS } from '@/lib/constants';
import { isHiddenPage } from '@/lib/menu-data.ts';
import { numberFormat } from '@/lib/format';
import { canAccessModule, isAdmin, isOffice, isScheduler, isStudent, needsModule } from '@/lib/permissions';
import { api, getMe, getShellData } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import { ZALO_LOC } from '@/lib/zalo-oa';
import { HangFilter } from '@/components/ui/HangFilter';
import { parseHang } from '@/lib/hang';
import type { StudentList } from '@/types/student';

const SITE = process.env.SITE_NAME || 'Trung tâm đào tạo lái xe';
export const metadata: Metadata = { title: 'Học viên' };

const STEP = 10, MAX = 200;
const control = 'min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 outline-none focus:border-brand focus:ring-2 focus:ring-brand-ring/30';

/** Danh sách học viên (chỉ phần "danh sách"; xem/sửa/thêm/xóa vẫn dùng trang cũ qua middleware). */
export default async function StudentsPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  const me = await getMe();
  if (!me) redirect('/admin/dang-nhap');
  if (isStudent(me) || isHiddenPage('hoc-vien')) redirect('/admin');
  if (needsModule('hoc-vien') && !canAccessModule(me, 'hoc-vien')) redirect(adminUrl('dashboard', { msg: 'Bạn không có quyền truy cập mục này. Vui lòng liên hệ Quản trị viên cấp cao để được cấp quyền.', type: 'error' }));

  if ((searchParams.action === 'them' || searchParams.action === 'sua') && isOffice(me)) {
    const act = searchParams.action as 'them' | 'sua', sid = Math.max(0, parseInt(searchParams.id ?? '0', 10) || 0);
    if (act === 'them' && sid) redirect(adminUrl('hoc-vien', { msg: 'Thêm hồ sơ không được sử dụng ID của hồ sơ cũ.', type: 'error' }));
    const NF = 'Không tìm thấy học viên hoặc bạn không có quyền thao tác hồ sơ này.';
    const [fr, classes, courses, owners, th, bo, gr, tok, shell, sc] = await Promise.all([
      act === 'sua' ? api<any>(`/students/${sid}/form`) : api<any>('/students/doc-form'), api<any[]>('/classes'), api<any[]>('/courses'),
      isAdmin(me) ? api<any[]>('/staff?role=sap_lich') : Promise.resolve(null), api<any>('/theory/config'), api<any>('/branches/options'), api<any>('/ghep-ruoc-dat/config'),
      act === 'them' ? api<{ token: string }>('/students/operation-token', { body: {} }) : Promise.resolve(null), getShellData(me), api<{ items: { id: number; name: string; link: string }[] }>('/schools')]);
    if (fr.status !== 200) redirect(adminUrl('dashboard', { msg: NF, type: 'error' }));
    const d = fr.data, docForm = act === 'sua' ? d.docForm : d, cfg = th.data?.config, bd = bo.data ?? { branches: [], current: 0 };
    const sd: StudentFormData = { action: act, id: sid, revision: act === 'sua' ? d.revision : '', token: tok?.data?.token ?? '', paid: act === 'sua' ? d.paid : 0, values: act === 'sua' ? d.values : {}, docForm,
      classes: Array.isArray(classes.data) ? classes.data : [], courses: Array.isArray(courses.data) ? courses.data : [], owners: owners && Array.isArray(owners.data) ? owners.data : [], isAdmin: isAdmin(me), theory: cfg ? { online: cfg.online, offline: cfg.offline } : undefined,
      siteName: SITE, tinhNoiO: [...(Array.isArray(gr.data?.tinhDiemDen) ? gr.data.tinhDiemDen : []), 'Tỉnh khác (ngoài vùng)'], vanPhong: Array.isArray(gr.data?.vanPhong) ? gr.data.vanPhong : [], schools: sc.status === 200 && Array.isArray(sc.data?.items) ? sc.data.items : [], branches: bd.branches ?? [], currentBranch: bd.current ?? 0, today: new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10) };
    return (<><PageHeader me={me} slug="hoc-vien" title="Học viên" pending={shell.pending} /><StudentForm key={`${act}-${sid}`} data={sd} action={saveStudentAction.bind(null, act === 'sua' ? sid : 0)} kiemTrung={kiemTrungAction} /></>);
  }
  if ((searchParams.action === 'xoa' || searchParams.action === 'xoa-han') && isAdmin(me)) {
    const id = Math.max(0, parseInt(searchParams.id ?? '0', 10) || 0), hard = searchParams.action === 'xoa-han';
    const head = <PageHeader me={me} slug="hoc-vien" title={hard ? 'Xóa hồ sơ học viên' : 'Lưu trữ hồ sơ học viên'} pending={(await getShellData(me)).pending} />;
    if (!hard) {
      const r = await api<{ fullName: string; revision: string }>(`/students/${id}`);
      if (r.status !== 200) redirect(adminUrl('dashboard', { msg: 'Không tìm thấy học viên hoặc bạn không có quyền thao tác hồ sơ này.', type: 'error' }));
      return <>{head}<ArchiveStudent id={id} name={r.data.fullName} revision={r.data.revision} action={archiveStudentAction.bind(null, id)} /></>;
    }
    const r = await api<DeletePreview & { message?: string }>(`/students/${id}/delete-preview`);
    if (r.status >= 400) redirect(adminUrl('hoc-vien', { msg: r.data?.message || 'Không tìm thấy học viên hoặc bạn không có quyền thao tác hồ sơ này.', type: 'error' }));
    return <>{head}<DeleteStudent id={id} d={r.data} action={deleteStudentAction.bind(null, id)} /></>;
  }
  if (searchParams.action === 'xem') {
    const id = Math.max(0, parseInt(searchParams.id ?? '0', 10) || 0);
    const [dr, th, shell] = await Promise.all([api<StudentDetailData>(`/students/${id}/detail`), isOffice(me) ? api<TheoryData>(`/theory/students/${id}`) : Promise.resolve(null), getShellData(me)]);
    if (dr.status !== 200) redirect(adminUrl('dashboard', { msg: 'Không tìm thấy học viên hoặc bạn không có quyền thao tác hồ sơ này.', type: 'error' }));
    const theory = th && th.status === 200 && th.data.enabled && th.data.eligible ? th.data : null;
    return (
      <><PageHeader me={me} slug="hoc-vien" title="Học viên" pending={shell.pending} />
        <StudentDetail d={dr.data} office={isOffice(me)} scheduler={isScheduler(me)} theory={theory} docsAction={studentDocsAction.bind(null, id)} links={{ progress: !needsModule('tien-do') || canAccessModule(me, 'tien-do'), fees: !needsModule('hoc-phi') || canAccessModule(me, 'hoc-phi'), audit: !needsModule('nhat-ky') || canAccessModule(me, 'nhat-ky'), exams: !needsModule('sat-hach') || canAccessModule(me, 'sat-hach') }} /></>
    );
  }
  if (searchParams.action === 'da-tao' && isOffice(me)) {   // ngay sau khi thêm học viên: tài khoản (hiện một lần) và việc cần làm tiếp
    const id = Math.max(0, parseInt(searchParams.id ?? '0', 10) || 0);
    const [dr, shell, note] = await Promise.all([api<StudentDetailData>(`/students/${id}/detail`), getShellData(me), api<{ text?: string }>('/drafts/note-take', { body: {} }).catch(() => null)]);
    if (dr.status !== 200) redirect(adminUrl('hoc-vien'));
    const acct = note?.data?.text ? decodeAccountNote(note.data.text) : null, h = headers(), origin = `${h.get('x-forwarded-proto') ?? 'http'}://${h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost'}`;
    return (<><PageHeader me={me} slug="hoc-vien" title="Đã thêm học viên" pending={shell.pending} />
      <DaTaoXong id={id} ten={dr.data.name} ma={dr.data.code} sdt={dr.data.meta.sdt ?? ''} trangThai={dr.data.status} buoc={dr.data.buoc ?? null} phieu={Math.max(0, parseInt(searchParams.pt ?? '0', 10) || 0)} fees={!needsModule('hoc-phi') || canAccessModule(me, 'hoc-phi')} exams={false}
        taiKhoan={acct ? <AccountNote site={SITE} origin={origin} info={acct} /> : null} /></>);
  }

  const s = (searchParams.s ?? '').trim(), license = parseHang(searchParams.license).join(',');
  let status = (searchParams.status ?? '').trim(); if (status && status !== 'tat-ca' && !STUDENT_STATUS.includes(status)) status = '';
  const classId = Math.max(0, parseInt(searchParams.class_id ?? '0', 10) || 0), ownerMe = isOffice(me) && searchParams.owner === 'me', dk = isOffice(me) && (searchParams.dk === 'du' || searchParams.dk === 'chua') ? searchParams.dk : '';
  const zalo = isOffice(me) && ZALO_LOC.some(([k]) => k === searchParams.zalo) ? searchParams.zalo! : '', truong = isOffice(me) && searchParams.truong === 'chua' ? 'chua' : '';
  const n = Math.min(MAX, Math.max(STEP, parseInt(searchParams.n ?? String(STEP), 10) || STEP));
  const q = new URLSearchParams({ page: '1', limit: String(n) });
  if (s) q.set('q', s); if (status) q.set('status', status); if (classId) q.set('classId', String(classId)); if (license) q.set('license', license); if (ownerMe) q.set('owner', 'me'); if (dk) q.set('dk', dk); if (zalo) q.set('zalo', zalo); if (truong) q.set('truong', truong);

  const [list, classes, sched, shell, note] = await Promise.all([
    api<StudentList>(`/students?${q}`), api<{ id: number; name: string }[]>('/classes'),
    isAdmin(me) ? api<{ id: number; fullName: string }[]>('/staff?role=sap_lich') : Promise.resolve(null), getShellData(me),
    // Mật khẩu tài khoản vừa tạo (hiện đúng một lần sau khi thêm học viên)
    api<{ text?: string }>('/drafts/note-take', { body: {} }).catch(() => null),
  ]);
  const total = list.data.total ?? 0, items = list.data.items ?? [], hasFilter = !!(s || status || classId || license || ownerMe || dk || zalo || truong);
  const owners = sched && Array.isArray(sched.data) ? sched.data : [];
  const more = new URLSearchParams(); for (const [k, v] of Object.entries({ s, status, class_id: classId || '', license, owner: ownerMe ? 'me' : '', dk, zalo, truong, n: Math.min(MAX, n + STEP) })) if (v !== '' && v !== undefined) more.set(k, String(v));

  const acct = note?.data?.text ? decodeAccountNote(note.data.text) : null, h = headers(), origin = `${h.get('x-forwarded-proto') ?? 'http'}://${h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost'}`;
  return (
    <>
      <PageHeader me={me} slug="hoc-vien" title="Học viên" pending={shell.pending}
        actions={isOffice(me) ? <LinkButton primary href={adminUrl('hoc-vien', { action: 'them' })}>+ Thêm học viên</LinkButton> : undefined} />
      {acct ? <AccountNote site={SITE} origin={origin} info={acct} /> : note?.data?.text ? <Alert tone="success">{note.data.text}</Alert> : null}
      {list.status !== 200 ? <Alert>{(list.data as any)?.message || 'Không tải được danh sách học viên.'}</Alert> : null}

      <form method="get" className="mb-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-center">
        <input type="search" name="s" defaultValue={s} placeholder="Tìm theo tên, mã hồ sơ, SĐT, CCCD..." aria-label="Tìm học viên" className={`${control} sm:col-span-2 lg:w-[300px]`} />
        <select name="status" defaultValue={status} aria-label="Trạng thái" className={control}>
          <option value="">Hồ sơ đang quản lý</option><option value="tat-ca">Tất cả, gồm lưu trữ</option>
          {STUDENT_STATUS.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <details open={!!(classId || license || ownerMe || dk || zalo || truong)} className="sm:col-span-2 lg:order-last lg:w-full">
          <summary className="inline-flex min-h-[42px] cursor-pointer list-none items-center rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-700 hover:border-brand">Lọc thêm</summary>
          <div className="mt-2 grid grid-cols-1 gap-2.5 sm:grid-cols-3 lg:flex lg:flex-wrap">
            <select name="class_id" defaultValue={classId ? String(classId) : ''} aria-label="Lớp" className={control}>
              <option value="">Tất cả lớp</option>{(Array.isArray(classes.data) ? classes.data : []).map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
            </select>
            {isOffice(me) ? <select name="owner" defaultValue={ownerMe ? 'me' : ''} aria-label="Người phụ trách" className={control}><option value="">Tất cả học viên</option><option value="me">Học viên của tôi</option></select> : null}
            {isOffice(me) ? <select name="dk" defaultValue={dk} aria-label="Điều kiện dự thi" className={control}><option value="">Mọi điều kiện dự thi</option><option value="du">Đủ điều kiện dự thi</option><option value="chua">Chưa đủ điều kiện dự thi</option></select> : null}
            {isOffice(me) ? <select name="zalo" defaultValue={zalo} aria-label="Zalo trung tâm" className={control}><option value="">Zalo trung tâm: tất cả</option>{ZALO_LOC.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select> : null}
            {isOffice(me) ? <select name="truong" defaultValue={truong} aria-label="Trường đào tạo" className={control}><option value="">Trường đào tạo: tất cả</option><option value="chua">Chưa chọn trường</option></select> : null}
          </div>
        </details>
        <Button type="submit" variant="secondary">Lọc</Button>
        {hasFilter ? <LinkButton href={adminUrl('hoc-vien')}>Xóa lọc</LinkButton> : null}
        <span className="text-sm text-slate-500 sm:col-span-2 lg:ml-auto">{numberFormat(total)} học viên</span>
        {license ? <input type="hidden" name="license" value={license} /> : null}
      </form>
      <HangFilter url param="license" resetParams={['n']} className="mb-4" />

      <StudentTable items={items} canEdit={isOffice(me)} admin={isAdmin(me)} showFees={!isScheduler(me)} showExam={isOffice(me)} selectable={isOffice(me)} bulk={isAdmin(me) && owners.length ? owners : undefined} />

      {items.length ? (
        <div className="mt-4 flex flex-col items-center gap-2 print:hidden">
          <span className="text-[13px] text-slate-500">Đang hiện {items.length} / {numberFormat(total)} học viên</span>
          {items.length < total && n < MAX ? <Link href={`/admin/hoc-vien?${more}`} scroll={false} className="inline-flex min-h-[42px] items-center rounded-lg border border-slate-400 bg-white px-5 text-sm font-semibold text-slate-800 hover:border-brand hover:bg-brand-soft hover:text-brand">Tải thêm</Link> : null}
          {items.length < total && n >= MAX ? <span className="text-[13px] text-slate-500">Đã hiện tối đa {MAX} học viên. Hãy dùng ô tìm kiếm hoặc bộ lọc để thu hẹp.</span> : null}
        </div>
      ) : null}
    </>
  );
}
