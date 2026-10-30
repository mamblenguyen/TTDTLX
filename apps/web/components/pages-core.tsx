'use client';
import { useState } from 'react';
import Link from 'next/link';
import { api, money, vnDate } from '@/lib/api';
import { useMe } from '@/lib/me';
import { Badge, Card, Dialog, Field, Flash, Table, useLoad } from './ui';
import Resource from './Resource';

const HANG = ['A1', 'A', 'B1', 'B', 'C1', 'C', 'D', 'D2', 'E'];
// Giữ khớp STUDENT_STATUSES của apps/api/src/common/constants.ts
const STUDENT_STATUS = ['Mới tiếp nhận', 'Chờ bổ sung', 'Đã duyệt hồ sơ', 'Đang học', 'Bảo lưu', 'Chờ thi', 'Đã thi đạt', 'Đã cấp GPLX', 'Nghỉ', 'Lưu trữ'];

export function Dashboard() {
  const me = useMe();
  const { data, error } = useLoad<any>(() => api('/dashboard'), []);
  if (error) return <Flash type="error">{error}</Flash>;
  if (!data) return <p>Đang tải…</p>;
  if (data.kind === 'student') return (
    <>
      <h2 className="dtlx-qldt-page-title">Xin chào, {me.name}</h2>
      <Card title="Buổi học sắp tới"><Table rows={data.next} cols={[{ key: 'date', label: 'Ngày', render: (r) => vnDate(r.date) }, { key: 'start', label: 'Giờ', render: (r) => `${r.start}–${r.end}` }, { key: 'type', label: 'Loại' }, { key: 'content', label: 'Nội dung' }, { key: 'teacher', label: 'Giáo viên' }]} empty="Chưa có buổi học sắp tới." /></Card>
      <p><Link className="dtlx-qldt-btn dtlx-qldt-btn-primary" href="/lich-ca-nhan">Đặt / đổi giờ học</Link></p>
    </>
  );
  const c = data.counts;
  return (
    <>
      <h2 className="dtlx-qldt-page-title">Tổng quan</h2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: 12 }}>
        {[['Học viên đang học', c.students], ['Lớp', c.classes], ['Giáo viên', c.teachers], ['Xe', c.vehicles], ['Buổi hôm nay', c.todaySessions], ['Thông báo chưa đọc', c.unread]].map(([l, v]) => <div key={l as string} className="dtlx-qldt-card"><small>{l}</small><h2>{v}</h2></div>)}
      </div>
      <Card title={`Đơn chờ duyệt (${data.waiting})`}>
        <Table rows={data.waitingItems} cols={[{ key: 'studentName', label: 'Học viên' }, { key: 'kind', label: 'Loại', render: (r) => (r.kind === 'book' ? 'Đặt giờ' : 'Đổi giờ') }, { key: 'to', label: 'Giờ mới', render: (r) => `${vnDate(r.to?.ngay)} ${r.to?.gio_bat_dau ?? ''}` }, { key: 'statusLabel', label: 'Trạng thái' }]} empty="Không có đơn chờ duyệt." />
        {data.waiting > 0 && <Link href="/dang-ky-lich" className="dtlx-qldt-btn dtlx-qldt-btn-sm">Xem tất cả</Link>}
      </Card>
      {Array.isArray(data.todo) && data.todo.length > 0 && <Card title="Việc cần làm"><ul>{data.todo.map((t: any, i: number) => <li key={i}>{t.label ?? t.title ?? JSON.stringify(t)}</li>)}</ul></Card>}
    </>
  );
}

export function Students() {
  const me = useMe();
  const [q, setQ] = useState({ search: '', status: '', classId: '', owner: '' }); const [page, setPage] = useState(1);
  const [sel, setSel] = useState<number[]>([]); const [edit, setEdit] = useState<any | null>(null); const [msg, setMsg] = useState(''); const [err, setErr] = useState('');
  const { data, error, reload } = useLoad<any>(() => api('/students', { query: { ...q, q: q.search, page } }), [JSON.stringify(q), page]);
  const owners = useLoad<any[]>(() => (me.role === 'admin' ? api('/staff', { query: { role: 'sap_lich', active: '1' } }) : Promise.resolve([])), []);
  const classes = useLoad<any[]>(() => api('/classes'), []);
  const office = me.role === 'admin' || me.role === 'sap_lich';
  async function save(e: React.FormEvent) {
    e.preventDefault(); setErr('');
    try { await api(edit.id ? `/students/${edit.id}` : '/students', { method: edit.id ? 'PATCH' : 'POST', body: edit }); setEdit(null); setMsg('Đã lưu hồ sơ.'); reload(); } catch (x: any) { setErr(x.message); }
  }
  async function open(id: number) { setErr(''); setEdit(await api(`/students/${id}`)); }
  async function bulk(ownerId: string) { try { await api('/students/bulk-owner', { body: { ids: sel, ownerId: ownerId ? Number(ownerId) : null } }); setSel([]); setMsg('Đã phân công người phụ trách.'); reload(); } catch (x: any) { setErr(x.message); } }
  const staff: any[] = owners.data ?? [];
  return (
    <>
      <h2 className="dtlx-qldt-page-title">Học viên</h2>
      <Flash type="ok">{msg}</Flash><Flash type="error">{error || (!edit ? err : '')}</Flash>
      <div className="dtlx-qldt-toolbar">
        <input placeholder="Tìm tên, SĐT, mã hồ sơ…" value={q.search} onChange={(e) => { setPage(1); setQ({ ...q, search: e.target.value }); }} />
        <select value={q.status} onChange={(e) => setQ({ ...q, status: e.target.value })}><option value="">Mọi trạng thái</option>{STUDENT_STATUS.map((s) => <option key={s}>{s}</option>)}</select>
        <select value={q.classId} onChange={(e) => setQ({ ...q, classId: e.target.value })}><option value="">Mọi lớp</option>{(classes.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        {office && <label><input type="checkbox" checked={q.owner === 'me'} onChange={(e) => setQ({ ...q, owner: e.target.checked ? 'me' : '' })} /> Học viên của tôi</label>}
        {office && <button className="dtlx-qldt-btn dtlx-qldt-btn-primary" onClick={() => { setErr(''); setEdit({ status: 'Mới tiếp nhận' }); }}>+ Thêm học viên</button>}
        {me.role === 'admin' && sel.length > 0 && <select onChange={(e) => e.target.value !== '__' && bulk(e.target.value)} defaultValue="__"><option value="__">Phân công {sel.length} HV cho…</option><option value="">(Bỏ phụ trách)</option>{staff.map((s: any) => <option key={s.id} value={s.id}>{s.fullName ?? s.name}</option>)}</select>}
      </div>
      <Table rows={data?.items ?? []} onRow={(r) => open(r.id)} cols={[
        ...(me.role === 'admin' ? [{ key: 'sel', label: '', render: (r: any) => <input type="checkbox" checked={sel.includes(r.id)} onClick={(e) => e.stopPropagation()} onChange={(e) => setSel(e.target.checked ? [...sel, r.id] : sel.filter((x) => x !== r.id))} /> }] : []),
        { key: 'profileCode', label: 'Mã HS' }, { key: 'fullName', label: 'Họ tên' }, { key: 'licenseClass', label: 'Hạng' }, { key: 'phone', label: 'SĐT' }, { key: 'class', label: 'Lớp', render: (r) => r.class?.name ?? '' },
        { key: 'owner', label: 'Phụ trách', render: (r) => r.owner?.name ?? '' }, { key: 'status', label: 'Trạng thái', render: (r) => <Badge tone={r.status === 'Đang học' ? 'green' : r.status === 'Nghỉ' ? 'red' : 'gray'}>{r.status}</Badge> },
        ...(data?.items?.[0] && 'tuitionTotal' in data.items[0] ? [{ key: 'fee', label: 'Học phí (đã thu/tổng)', render: (r: any) => `${money(r.paid)} / ${money(r.tuitionTotal)}` }] : []),
      ]} />
      {data && data.total > data.limit && <div className="dtlx-qldt-toolbar"><button className="dtlx-qldt-btn dtlx-qldt-btn-sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>‹ Trước</button> Trang {page}/{Math.ceil(data.total / data.limit)} <button className="dtlx-qldt-btn dtlx-qldt-btn-sm" disabled={page * data.limit >= data.total} onClick={() => setPage(page + 1)}>Sau ›</button></div>}
      {edit && (
        <Dialog title={edit.id ? `Hồ sơ: ${edit.fullName}` : 'Thêm học viên'} onClose={() => setEdit(null)}>
          {edit.progress?.rows?.length > 0 && <Card title={`Tiến độ học: ${edit.progress.percent ?? 0}%`}><ul>{edit.progress.rows.map((r: any) => <li key={r.id}>{r.ok ? '✅' : '⬜'} {r.ten}: {Math.round(r.value * 10) / 10}/{r.so_luong} {r.don_vi}</li>)}</ul></Card>}
          <form className="dtlx-qldt-form" onSubmit={save}>
            <Flash type="error">{err}</Flash>
            {([['fullName', 'Họ tên *'], ['phone', 'Số điện thoại'], ['email', 'Email'], ['cccd', 'CCCD'], ['address', 'Địa chỉ']] as const).map(([k, l]) => <Field key={k} label={l}><input value={edit[k] ?? ''} required={k === 'fullName'} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} /></Field>)}
            <Field label="Ngày sinh"><input type="date" value={edit.dob ?? ''} onChange={(e) => setEdit({ ...edit, dob: e.target.value })} /></Field>
            <Field label="Hạng"><select value={edit.licenseClass ?? ''} onChange={(e) => setEdit({ ...edit, licenseClass: e.target.value })}><option value="">—</option>{HANG.map((h) => <option key={h}>{h}</option>)}</select></Field>
            <Field label="Lớp"><select value={edit.classId ?? ''} onChange={(e) => setEdit({ ...edit, classId: e.target.value ? Number(e.target.value) : null })}><option value="">Chưa xếp lớp</option>{(classes.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name} ({c.licenseClass})</option>)}</select></Field>
            <Field label="Trạng thái"><select value={edit.status ?? ''} onChange={(e) => setEdit({ ...edit, status: e.target.value })}>{STUDENT_STATUS.map((s) => <option key={s}>{s}</option>)}</select></Field>
            {'tuitionTotal' in edit || !edit.id ? <Field label="Học phí (đ)"><input type="number" min={0} value={edit.tuitionTotal ?? ''} onChange={(e) => setEdit({ ...edit, tuitionTotal: e.target.value === '' ? '' : Number(e.target.value) })} /></Field> : null}
            <div className="dtlx-qldt-form-actions"><button className="dtlx-qldt-btn dtlx-qldt-btn-primary">Lưu</button> <button type="button" className="dtlx-qldt-btn" onClick={() => setEdit(null)}>Đóng</button></div>
          </form>
        </Dialog>
      )}
    </>
  );
}

export const Classes = () => { const me = useMe(); return <Resource title="Lớp học" path="/classes" canEdit={me.role !== 'giao_vien'} canDelete={me.role === 'admin'} cols={[{ key: 'name', label: 'Lớp' }, { key: 'licenseClass', label: 'Hạng' }, { key: 'course', label: 'Khóa' }, { key: 'studentCount', label: 'Sĩ số', render: (r) => `${r.studentCount}/${r.capacity ?? '—'}` }, { key: 'startDate', label: 'Khai giảng', render: (r) => vnDate(r.startDate) }, { key: 'status', label: 'Trạng thái' }]} fields={[{ key: 'name', label: 'Tên lớp', required: true }, { key: 'licenseClass', label: 'Hạng', type: 'select', options: HANG }, { key: 'capacity', label: 'Sĩ số tối đa', type: 'number' }, { key: 'startDate', label: 'Khai giảng', type: 'date' }, { key: 'endDate', label: 'Bế giảng', type: 'date' }, { key: 'location', label: 'Địa điểm' }, { key: 'status', label: 'Trạng thái', type: 'select', options: ['Đang tuyển sinh', 'Đang học', 'Đã kết thúc'] }]} />; };
export const Courses = () => <Resource title="Khóa học" path="/courses" canDelete cols={[{ key: 'title', label: 'Khóa học' }, { key: 'licenseClass', label: 'Hạng' }, { key: 'tuition', label: 'Học phí', render: (r) => money(r.tuition) }]} fields={[{ key: 'title', label: 'Tên khóa', required: true }, { key: 'licenseClass', label: 'Hạng', type: 'select', options: HANG }, { key: 'tuition', label: 'Học phí', type: 'number' }, { key: 'description', label: 'Mô tả', type: 'textarea' }]} />;
export const Vehicles = () => { const me = useMe(); return <Resource title="Xe tập lái" path="/vehicles" canEdit={me.role === 'admin'} canDelete cols={[{ key: 'plateNumber', label: 'Biển số' }, { key: 'name', label: 'Xe' }, { key: 'licenseClass', label: 'Hạng' }, { key: 'inspectionExpiry', label: 'Kiểm định', render: (r) => vnDate(r.inspectionExpiry) }, { key: 'insuranceExpiry', label: 'Bảo hiểm', render: (r) => vnDate(r.insuranceExpiry) }, { key: 'permitExpiry', label: 'GP tập lái', render: (r) => vnDate(r.permitExpiry) }]} fields={[{ key: 'plateNumber', label: 'Biển số', required: true }, { key: 'name', label: 'Tên xe' }, { key: 'vehicleType', label: 'Loại xe' }, { key: 'licenseClass', label: 'Hạng (vd: B, C1)' }, { key: 'inspectionExpiry', label: 'Hạn kiểm định', type: 'date' }, { key: 'insuranceExpiry', label: 'Hạn bảo hiểm', type: 'date' }, { key: 'permitExpiry', label: 'Hạn GP tập lái', type: 'date' }]} />; };
export const StaffPage = () => <Resource title="Nhân viên / Giáo viên" path="/staff" cols={[{ key: 'fullName', label: 'Họ tên' }, { key: 'role', label: 'Vai trò', render: (r) => ({ admin: 'Quản trị', giao_vien: 'Giáo viên', sap_lich: 'Sắp lịch' } as any)[r.role] ?? r.role }, { key: 'teacherType', label: 'Loại GV' }, { key: 'phone', label: 'SĐT' }, { key: 'username', label: 'Tài khoản' }, { key: 'workStatus', label: 'Trạng thái' }]} fields={[{ key: 'fullName', label: 'Họ tên', required: true }, { key: 'role', label: 'Vai trò', type: 'select', options: [{ value: 'giao_vien', label: 'Giáo viên' }, { value: 'sap_lich', label: 'Sắp lịch' }, { value: 'admin', label: 'Quản trị' }] }, { key: 'teacherType', label: 'Loại giáo viên', type: 'select', options: ['Lý thuyết', 'Thực hành', 'Cả hai'] }, { key: 'phone', label: 'SĐT' }, { key: 'email', label: 'Email' }, { key: 'specialty', label: 'Chuyên môn (hạng)' }, { key: 'permitExpiry', label: 'Hạn giấy phép dạy', type: 'date' }, { key: 'workStatus', label: 'Trạng thái', type: 'select', options: ['Đang làm việc', 'Tạm ngưng', 'Nghỉ việc'] }, { key: 'username', label: 'Tên đăng nhập (tạo tài khoản)' }, { key: 'password', label: 'Mật khẩu (để trống nếu giữ nguyên)' }]} />;
