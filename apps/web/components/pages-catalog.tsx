'use client';
import { useState } from 'react';
import Link from 'next/link';
import { api, money, vnDate } from '@/lib/api';
import { useMe } from '@/lib/me';
import { LICENSES } from '@/lib/constants';
import { Badge, Card, Dialog, Field, Flash, Table, useLoad } from './ui';

/* ======================= Khóa học ======================= */
const LOAI: Record<string, string> = {
  ly_thuyet: 'Lý thuyết', ly_thuyet_online: 'Lý thuyết online', sa_hinh: 'Thực hành sa hình', duong_truong: 'Thực hành đường trường (DAT)', ban_dem: 'Lái xe ban đêm',
  xe_tu_dong: 'Xe số tự động', xe_tai: 'Xe tải', cam_ung: 'Cảm ứng sa hình (mô phỏng)', cam_ung_duong_truong: 'Cảm ứng đường trường (mô phỏng)', thi_thu: 'Thi thử', thi: 'Thi', khac: 'Khác',
};
const DON_VI: Record<string, string> = { buoi: 'buổi', gio: 'giờ', km: 'km', ngay: 'ngày' };

export function Courses() {
  const me = useMe(); const canEdit = me.role === 'admin';
  const { data, error, reload } = useLoad<any[]>(() => api('/courses'), []);
  const [form, setForm] = useState<any | null>(null); const [err, setErr] = useState(''); const [msg, setMsg] = useState('');
  async function create(e: React.FormEvent) {
    e.preventDefault(); setErr('');
    try { const c = await api('/courses', { body: form }); location.href = `/noi-dung-website/${c.id}`; } catch (x: any) { setErr(x.message); }
  }
  async function del(c: any) { if (!confirm(`Xóa khóa "${c.title}"?`)) return; try { await api(`/courses/${c.id}`, { method: 'DELETE' }); setMsg('Đã xóa khóa học.'); reload(); } catch (x: any) { setErr(x.message); } }
  return (
    <>
      <h2 className="dtlx-qldt-page-title">Khóa học</h2>
      <Flash type="ok">{msg}</Flash><Flash type="error">{error || (!form ? err : '')}</Flash>
      {canEdit && <div className="dtlx-qldt-toolbar"><button className="dtlx-qldt-btn dtlx-qldt-btn-primary" onClick={() => { setErr(''); setForm({ licenseClass: 'B', status: 'draft' }); }}>+ Thêm khóa học</button></div>}
      <Table rows={data ?? []} onRow={(c) => { location.href = `/noi-dung-website/${c.id}`; }} cols={[
        { key: 'title', label: 'Khóa học' }, { key: 'licenseClass', label: 'Hạng' }, { key: 'price', label: 'Học phí', render: (c) => <>{c.salePrice != null ? <><s>{money(c.price)}</s> {money(c.salePrice)}</> : money(c.price)}</> },
        { key: 'hours', label: 'Giờ LT / TH / MP', render: (c) => `${c.hoursTheory} / ${c.hoursPractice} / ${c.hoursSimulation}` },
        { key: 'items', label: 'Nội dung học', render: (c) => `${Array.isArray(c.curriculum) ? c.curriculum.length : 0} mục` },
        { key: 'use', label: 'Lớp / HV', render: (c) => `${c._count?.classes ?? 0} / ${c._count?.students ?? 0}` },
        { key: 'status', label: 'Trạng thái', render: (c) => <Badge tone={c.status === 'publish' ? 'green' : 'gray'}>{c.status === 'publish' ? 'Đang hiển thị' : 'Nháp'}</Badge> },
        ...(canEdit ? [{ key: '_', label: '', render: (c: any) => <button className="dtlx-qldt-btn dtlx-qldt-btn-sm dtlx-qldt-btn-danger" onClick={(e) => { e.stopPropagation(); del(c); }}>Xóa</button> }] : []),
      ]} />
      {form && (
        <Dialog title="Thêm khóa học" onClose={() => setForm(null)}>
          <form className="dtlx-qldt-form" onSubmit={create}>
            <Flash type="error">{err}</Flash>
            <Field label="Tên khóa học *"><input required value={form.title ?? ''} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
            <Field label="Hạng *"><select value={form.licenseClass} onChange={(e) => setForm({ ...form, licenseClass: e.target.value })}>{LICENSES.map((h) => <option key={h}>{h}</option>)}</select></Field>
            <Field label="Học phí (đ)"><input type="number" min={0} value={form.price ?? ''} onChange={(e) => setForm({ ...form, price: e.target.value === '' ? '' : Number(e.target.value) })} /></Field>
            <div className="dtlx-qldt-form-actions"><button className="dtlx-qldt-btn dtlx-qldt-btn-primary">Tạo và nhập chi tiết</button> <button type="button" className="dtlx-qldt-btn" onClick={() => setForm(null)}>Hủy</button></div>
          </form>
        </Dialog>
      )}
    </>
  );
}

export function CourseDetail({ id }: { id: number }) {
  const me = useMe(); const canEdit = me.role === 'admin';
  const { data: course, error, reload } = useLoad<any>(() => api(`/courses/${id}`), [id]);
  const [tab, setTab] = useState<'info' | 'curriculum'>('info');
  const [f, setF] = useState<any | null>(null); const [rows, setRows] = useState<any[] | null>(null);
  const [msg, setMsg] = useState(''); const [err, setErr] = useState('');
  if (error) return <Flash type="error">{error}</Flash>;
  if (!course) return <p>Đang tải…</p>;
  const v = f ?? course; const set = (k: string, val: any) => setF({ ...v, [k]: val });
  const list = rows ?? (Array.isArray(course.curriculum) ? course.curriculum : []);
  async function saveInfo(e: React.FormEvent) {
    e.preventDefault(); setErr(''); setMsg('');
    const body: any = {}; for (const k of ['title', 'licenseClass', 'status']) body[k] = v[k];
    for (const k of ['price', 'salePrice', 'hoursTheory', 'hoursPractice', 'hoursSimulation', 'kmPractice']) body[k] = v[k] === '' || v[k] === undefined ? null : v[k]; body.featured = !!v.featured;
    try { await api(`/courses/${id}`, { method: 'PATCH', body }); setF(null); setMsg('Đã lưu thông tin khóa học.'); reload(); } catch (x: any) { setErr(x.message); }
  }
  async function saveCurriculum() {
    setErr(''); setMsg('');
    try { await api(`/courses/${id}`, { method: 'PATCH', body: { curriculum: list } }); setRows(null); setMsg('Đã lưu nội dung học. Học viên đã chốt lộ trình không bị ảnh hưởng.'); reload(); } catch (x: any) { setErr(x.message); }
  }
  const upd = (i: number, k: string, val: any) => setRows(list.map((r: any, n: number) => (n === i ? { ...r, [k]: val } : r)));
  const move = (i: number, d: number) => { const a = [...list]; const j = i + d; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; setRows(a); };
  const num = (e: React.ChangeEvent<HTMLInputElement>) => (e.target.value === '' ? 0 : Number(e.target.value));
  return (
    <>
      <p><Link href="/noi-dung-website">‹ Danh sách khóa học</Link></p>
      <h2 className="dtlx-qldt-page-title">{course.title} <Badge tone="blue">Hạng {course.licenseClass}</Badge></h2>
      <Flash type="ok">{msg}</Flash><Flash type="error">{err}</Flash>
      <div className="dtlx-qldt-subtabs">{([['info', 'Thông tin'], ['curriculum', 'Nội dung học']] as const).map(([k, l]) => <a key={k} href="#" className={tab === k ? 'is-active' : ''} onClick={(e) => { e.preventDefault(); setTab(k); }}>{l}</a>)}
        <Link href="/cai-dat-giay-to">Giấy tờ yêu cầu</Link></div>

      {tab === 'info' && (
        <form className="dtlx-qldt-form" onSubmit={saveInfo}>
          <div className="dtlx-qldt-business-form">
            <Field label="Tên khóa học *"><input required disabled={!canEdit} value={v.title ?? ''} onChange={(e) => set('title', e.target.value)} /></Field>
            <Field label="Hạng"><select disabled={!canEdit} value={v.licenseClass} onChange={(e) => set('licenseClass', e.target.value)}>{LICENSES.map((h) => <option key={h}>{h}</option>)}</select></Field>
            <Field label="Học phí (đ)"><input type="number" min={0} disabled={!canEdit} value={v.price ?? ''} onChange={(e) => set('price', e.target.value === '' ? '' : Number(e.target.value))} /></Field>
            <Field label="Giá khuyến mãi (đ)"><input type="number" min={0} disabled={!canEdit} value={v.salePrice ?? ''} onChange={(e) => set('salePrice', e.target.value === '' ? null : Number(e.target.value))} /></Field>
            <Field label="Giờ lý thuyết"><input type="number" min={0} step="0.5" disabled={!canEdit} value={v.hoursTheory ?? ''} onChange={(e) => set('hoursTheory', e.target.value === '' ? '' : Number(e.target.value))} /></Field>
            <Field label="Giờ thực hành"><input type="number" min={0} step="0.5" disabled={!canEdit} value={v.hoursPractice ?? ''} onChange={(e) => set('hoursPractice', e.target.value === '' ? '' : Number(e.target.value))} /></Field>
            <Field label="Giờ mô phỏng"><input type="number" min={0} step="0.5" disabled={!canEdit} value={v.hoursSimulation ?? ''} onChange={(e) => set('hoursSimulation', e.target.value === '' ? '' : Number(e.target.value))} /></Field>
            <Field label="Km thực hành"><input type="number" min={0} disabled={!canEdit} value={v.kmPractice ?? ''} onChange={(e) => set('kmPractice', e.target.value === '' ? '' : Number(e.target.value))} /></Field>
            <Field label="Trạng thái"><select disabled={!canEdit} value={v.status} onChange={(e) => set('status', e.target.value)}><option value="publish">Đang hiển thị</option><option value="draft">Nháp</option></select></Field>
            <Field label="Nổi bật"><input type="checkbox" disabled={!canEdit} checked={!!v.featured} onChange={(e) => set('featured', e.target.checked)} /></Field>
          </div>
          {canEdit ? <div className="dtlx-qldt-form-actions"><button className="dtlx-qldt-btn dtlx-qldt-btn-primary" disabled={!f}>Lưu</button>{f && <> <button type="button" className="dtlx-qldt-btn" onClick={() => setF(null)}>Hủy thay đổi</button></>}</div> : <p><small>Chỉ quản trị viên được sửa khóa học.</small></p>}
        </form>
      )}

      {tab === 'curriculum' && (
        <Card title={`Nội dung học (${list.length} mục)`}>
          <p><small>Mỗi mục là một yêu cầu để học viên hoàn thành lộ trình. "Tối thiểu" là mức cần đạt; đơn vị buổi/giờ/km/ngày. Học viên đã được chốt lộ trình sẽ giữ bản cũ; học viên còn theo khóa sẽ áp dụng ngay.</small></p>
          <Table rows={list.map((r: any, i: number) => ({ id: i, ...r }))} empty="Khóa chưa có nội dung học." cols={[
            { key: 'ten', label: 'Tên *', render: (r: any) => <input value={r.ten ?? ''} disabled={!canEdit} onChange={(e) => upd(r.id, 'ten', e.target.value)} style={{ minWidth: 150 }} /> },
            { key: 'loai', label: 'Loại', render: (r: any) => <select value={r.loai} disabled={!canEdit} onChange={(e) => upd(r.id, 'loai', e.target.value)}>{Object.entries(LOAI).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select> },
            { key: 'so_luong', label: 'Tối thiểu', render: (r: any) => <input type="number" min={0} step="0.5" value={r.so_luong ?? 0} disabled={!canEdit} onChange={(e) => upd(r.id, 'so_luong', num(e))} style={{ width: 80 }} /> },
            { key: 'don_vi', label: 'Đơn vị', render: (r: any) => <select value={r.don_vi} disabled={!canEdit} onChange={(e) => upd(r.id, 'don_vi', e.target.value)}>{Object.entries(DON_VI).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select> },
            { key: 'gio_kem', label: 'Giờ kèm', render: (r: any) => <input type="number" min={0} step="0.5" value={r.gio_kem ?? 0} disabled={!canEdit} onChange={(e) => upd(r.id, 'gio_kem', num(e))} style={{ width: 70 }} title="Số giờ tối thiểu đi kèm (vd. km kèm giờ)" /> },
            { key: 'ap_dung_tu', label: 'Áp dụng cho bằng cũ', render: (r: any) => <input value={(r.ap_dung_tu ?? []).join(', ')} placeholder="mọi học viên" disabled={!canEdit} onChange={(e) => upd(r.id, 'ap_dung_tu', e.target.value.split(/[,\s]+/).map((x) => x.toUpperCase()).filter(Boolean))} style={{ width: 120 }} /> },
            { key: 'bat_buoc', label: 'Bắt buộc', render: (r: any) => <input type="checkbox" checked={!!r.bat_buoc} disabled={!canEdit} onChange={(e) => upd(r.id, 'bat_buoc', e.target.checked)} /> },
            ...(canEdit ? [{ key: '_', label: '', render: (r: any) => <><button className="dtlx-qldt-btn dtlx-qldt-btn-sm" title="Lên" onClick={() => move(r.id, -1)}>↑</button> <button className="dtlx-qldt-btn dtlx-qldt-btn-sm" title="Xuống" onClick={() => move(r.id, 1)}>↓</button> <button className="dtlx-qldt-btn dtlx-qldt-btn-sm dtlx-qldt-btn-danger" onClick={() => setRows(list.filter((_: any, n: number) => n !== r.id))}>Xóa</button></> }] : []),
          ]} />
          {canEdit && <div className="dtlx-qldt-form-actions">
            <button className="dtlx-qldt-btn" onClick={() => setRows([...list, { ten: '', loai: 'khac', so_luong: 1, don_vi: 'buoi', bat_buoc: false, ap_dung_tu: [], gio_kem: 0 }])}>+ Thêm mục</button>{' '}
            <button className="dtlx-qldt-btn dtlx-qldt-btn-primary" disabled={!rows} onClick={saveCurriculum}>Lưu nội dung học</button>{rows && <> <button className="dtlx-qldt-btn" onClick={() => setRows(null)}>Hủy thay đổi</button></>}</div>}
        </Card>
      )}
    </>
  );
}

/* ======================= Lớp học ======================= */
const CLASS_STATUS = ['Đang mở', 'Tạm dừng', 'Đã kết thúc'];

export function Classes() {
  const me = useMe(); const admin = me.role === 'admin';
  const [status, setStatus] = useState('');
  const { data, error, reload } = useLoad<any[]>(() => api('/classes', { query: { status } }), [status]);
  const courses = useLoad<any[]>(() => api('/courses'), []);
  const teachers = useLoad<any[]>(() => api('/staff', { query: { role: 'giao_vien', active: '1' } }), []);
  const [edit, setEdit] = useState<any | null>(null); const [members, setMembers] = useState<any[]>([]); const [msg, setMsg] = useState(''); const [err, setErr] = useState('');
  async function open(c: any) {
    setErr(''); setEdit({ ...c }); setMembers([]);
    if (c.id) api('/students', { query: { classId: c.id, status: 'tat-ca', limit: 200 } }).then((r) => setMembers(r.items)).catch(() => {});
  }
  async function save(e: React.FormEvent) {
    e.preventDefault(); setErr('');
    const body: any = admin ? { name: edit.name, licenseClass: edit.licenseClass, courseId: edit.courseId || null, theoryTeacherId: edit.theoryTeacherId || null, practiceTeacherId: edit.practiceTeacherId || null, theoryTeacherIds: edit.theoryTeacherIds ?? [], practiceTeacherIds: edit.practiceTeacherIds ?? [], status: edit.status, capacity: edit.capacity ?? 0, startDate: edit.startDate || null, endDate: edit.endDate || null, location: edit.location ?? '' } : { location: edit.location ?? '', status: edit.status };
    try { await api(edit.id ? `/classes/${edit.id}` : '/classes', { method: edit.id ? 'PATCH' : 'POST', body }); setEdit(null); setMsg('Đã lưu lớp.'); reload(); } catch (x: any) { setErr(x.message); }
  }
  async function del(c: any) { if (!confirm(`Xóa lớp ${c.name}?`)) return; try { await api(`/classes/${c.id}`, { method: 'DELETE' }); setMsg('Đã xóa lớp.'); reload(); } catch (x: any) { setErr(x.message); } }
  const tList = teachers.data ?? [];
  const toggle = (key: 'theoryTeacherIds' | 'practiceTeacherIds', id: number) => { const cur: number[] = edit[key] ?? []; setEdit({ ...edit, [key]: cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id] }); };
  const course = (courses.data ?? []).find((c) => c.id === edit?.courseId);
  return (
    <>
      <h2 className="dtlx-qldt-page-title">Lớp học</h2>
      <Flash type="ok">{msg}</Flash><Flash type="error">{error || (!edit ? err : '')}</Flash>
      <div className="dtlx-qldt-toolbar">
        <select value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Mọi trạng thái</option>{CLASS_STATUS.map((s) => <option key={s}>{s}</option>)}</select>
        {admin && <button className="dtlx-qldt-btn dtlx-qldt-btn-primary" onClick={() => open({ status: 'Đang mở', capacity: 0, licenseClass: 'B' })}>+ Thêm lớp</button>}
      </div>
      <Table rows={data ?? []} onRow={open} cols={[
        { key: 'name', label: 'Lớp' }, { key: 'licenseClass', label: 'Hạng' }, { key: 'course', label: 'Khóa học' },
        { key: 'studentCount', label: 'Sĩ số', render: (c) => `${c.studentCount}/${c.capacity || '∞'}` },
        { key: 'teachers', label: 'GV lý thuyết / thực hành', render: (c) => [c.theoryTeacher, c.practiceTeacher].map((x) => x ?? '—').join(' / ') },
        { key: 'startDate', label: 'Khai giảng', render: (c) => vnDate(c.startDate) },
        { key: 'status', label: 'Trạng thái', render: (c) => <Badge tone={c.status === 'Đang mở' ? 'green' : 'gray'}>{c.status}</Badge> },
        ...(admin ? [{ key: '_', label: '', render: (c: any) => <button className="dtlx-qldt-btn dtlx-qldt-btn-sm dtlx-qldt-btn-danger" onClick={(e) => { e.stopPropagation(); del(c); }}>Xóa</button> }] : []),
      ]} />
      {edit && (
        <Dialog title={edit.id ? `Lớp ${edit.name}` : 'Thêm lớp'} onClose={() => setEdit(null)}>
          <form className="dtlx-qldt-form" onSubmit={save}>
            <Flash type="error">{err}</Flash>
            {!admin && <p><small>Giáo viên chỉ cập nhật được địa điểm và trạng thái lớp.</small></p>}
            <div className="dtlx-qldt-business-form">
              <Field label="Tên lớp *"><input required disabled={!admin} value={edit.name ?? ''} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
              <Field label="Hạng đào tạo"><select disabled={!admin} value={edit.licenseClass ?? ''} onChange={(e) => setEdit({ ...edit, licenseClass: e.target.value })}>{LICENSES.map((h) => <option key={h}>{h}</option>)}</select></Field>
              <Field label="Khóa học"><select disabled={!admin} value={edit.courseId ?? ''} onChange={(e) => setEdit({ ...edit, courseId: e.target.value ? Number(e.target.value) : null })}><option value="">—</option>{(courses.data ?? []).filter((c) => !edit.licenseClass || c.licenseClass === edit.licenseClass).map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}</select></Field>
              <Field label="Trạng thái"><select value={edit.status ?? 'Đang mở'} onChange={(e) => setEdit({ ...edit, status: e.target.value })}>{CLASS_STATUS.map((s) => <option key={s}>{s}</option>)}</select></Field>
              <Field label="Sĩ số tối đa (0 = không giới hạn)"><input type="number" min={0} disabled={!admin} value={edit.capacity ?? 0} onChange={(e) => setEdit({ ...edit, capacity: Number(e.target.value) })} /></Field>
              <Field label="Địa điểm học"><input value={edit.location ?? ''} onChange={(e) => setEdit({ ...edit, location: e.target.value })} /></Field>
              <Field label="Khai giảng"><input type="date" disabled={!admin} value={edit.startDate ?? ''} onChange={(e) => setEdit({ ...edit, startDate: e.target.value })} /></Field>
              <Field label="Bế giảng"><input type="date" disabled={!admin} value={edit.endDate ?? ''} onChange={(e) => setEdit({ ...edit, endDate: e.target.value })} /></Field>
              <Field label="Giáo viên lý thuyết chính"><select disabled={!admin} value={edit.theoryTeacherId ?? ''} onChange={(e) => setEdit({ ...edit, theoryTeacherId: e.target.value ? Number(e.target.value) : null })}><option value="">—</option>{tList.map((t) => <option key={t.id} value={t.id}>{t.fullName}</option>)}</select></Field>
              <Field label="Giáo viên thực hành chính"><select disabled={!admin} value={edit.practiceTeacherId ?? ''} onChange={(e) => setEdit({ ...edit, practiceTeacherId: e.target.value ? Number(e.target.value) : null })}><option value="">—</option>{tList.map((t) => <option key={t.id} value={t.id}>{t.fullName}</option>)}</select></Field>
            </div>
            {course && <p><small>Khóa: {course.title} · {money(course.price)} · {Array.isArray(course.curriculum) ? course.curriculum.length : 0} mục nội dung học</small></p>}
            {admin && <>
              <Field label="Nhóm giáo viên lý thuyết (được dạy/thay lớp này)"><div>{tList.map((t) => <label key={t.id} style={{ marginRight: 12 }}><input type="checkbox" checked={(edit.theoryTeacherIds ?? []).includes(t.id)} onChange={() => toggle('theoryTeacherIds', t.id)} /> {t.fullName}</label>)}</div></Field>
              <Field label="Nhóm giáo viên thực hành"><div>{tList.map((t) => <label key={t.id} style={{ marginRight: 12 }}><input type="checkbox" checked={(edit.practiceTeacherIds ?? []).includes(t.id)} onChange={() => toggle('practiceTeacherIds', t.id)} /> {t.fullName}</label>)}</div></Field></>}
            <div className="dtlx-qldt-form-actions"><button className="dtlx-qldt-btn dtlx-qldt-btn-primary">Lưu</button> <button type="button" className="dtlx-qldt-btn" onClick={() => setEdit(null)}>Đóng</button></div>
          </form>
          {edit.id && <Card title={`Học viên trong lớp (${members.length})`}>
            <Table rows={members} empty="Lớp chưa có học viên." cols={[{ key: 'profileCode', label: 'Mã HS' }, { key: 'fullName', label: 'Họ tên', render: (s) => <Link href={`/hoc-vien/${s.id}`}>{s.fullName}</Link> }, { key: 'status', label: 'Trạng thái' }]} />
          </Card>}
        </Dialog>
      )}
    </>
  );
}

/* ======================= Nhân viên / Giáo viên ======================= */
const ROLE_LABEL: Record<string, string> = { admin: 'Quản trị', giao_vien: 'Giáo viên', sap_lich: 'Sắp lịch' };
const WORK = ['Đang làm việc', 'Tạm ngưng', 'Ngừng công tác'];

export function StaffPage() {
  const me = useMe(); const admin = me.role === 'admin';
  const [role, setRole] = useState(''); const [q, setQ] = useState('');
  const { data, error, reload } = useLoad<any[]>(() => api('/staff', { query: { role } }), [role]);
  const [edit, setEdit] = useState<any | null>(null); const [before, setBefore] = useState<any | null>(null);
  const [mod, setMod] = useState<{ s: any; sel: string[] | null } | null>(null); const [msg, setMsg] = useState(''); const [err, setErr] = useState('');
  const modules = useLoad<{ slug: string; label: string }[]>(() => (me.superAdmin ? api('/staff/modules') : Promise.resolve([])), []);
  const rows = (data ?? []).filter((s) => !q || [s.fullName, s.phone, s.username, s.staffCode].some((x) => String(x ?? '').toLowerCase().includes(q.toLowerCase())));
  const slim = data?.length ? !('username' in data[0]) : false;
  async function save(e: React.FormEvent) {
    e.preventDefault(); setErr('');
    const body: any = {}; for (const k of ['fullName', 'role', 'staffCode', 'phone', 'email', 'teacherType', 'licenseClasses', 'specialty', 'jobTitle', 'department', 'permitNo', 'permitExpiry', 'workStatus', 'employmentStart', 'employmentEnd', 'username', 'reason']) body[k] = edit[k] ?? '';
    if (edit.password) body.password = edit.password;
    if (me.superAdmin && edit.role === 'admin' && 'superAdmin' in edit) body.superAdmin = !!edit.superAdmin;
    try { await api(edit.id ? `/staff/${edit.id}` : '/staff', { method: edit.id ? 'PATCH' : 'POST', body }); setEdit(null); setMsg('Đã lưu nhân sự.'); reload(); } catch (x: any) { setErr(x.message); }
  }
  async function saveModules(sel: string[] | null) {
    setErr('');
    try { await api(`/staff/${mod!.s.id}`, { method: 'PATCH', body: { modulePermissions: sel } }); setMod(null); setMsg(sel === null ? 'Đã đặt về "chưa cấu hình" (toàn quyền).' : 'Đã lưu quyền module.'); reload(); } catch (x: any) { setErr(x.message); }
  }
  const needReason = edit?.id && before && (before.role !== edit.role || before.workStatus !== edit.workStatus);
  return (
    <>
      <h2 className="dtlx-qldt-page-title">Nhân viên / Giáo viên</h2>
      <Flash type="ok">{msg}</Flash><Flash type="error">{error || (!edit && !mod ? err : '')}</Flash>
      <div className="dtlx-qldt-toolbar">
        <input placeholder="Tìm tên, SĐT, tài khoản…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={role} onChange={(e) => setRole(e.target.value)}><option value="">Mọi vai trò</option>{Object.entries(ROLE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        {admin && !slim && <button className="dtlx-qldt-btn dtlx-qldt-btn-primary" onClick={() => { setErr(''); setBefore(null); setEdit({ role: 'giao_vien', workStatus: 'Đang làm việc' }); }}>+ Thêm nhân sự</button>}
      </div>
      <Table rows={rows} cols={[
        { key: 'fullName', label: 'Họ tên', render: (s) => <>{s.fullName}{s.superAdmin && <> <Badge tone="blue">Cấp cao</Badge></>}</> },
        { key: 'role', label: 'Vai trò', render: (s) => ROLE_LABEL[s.role] ?? s.role }, { key: 'teacherType', label: 'Loại GV' }, { key: 'specialty', label: 'Chuyên môn (hạng)' },
        ...(slim ? [] : [{ key: 'phone', label: 'SĐT' }, { key: 'username', label: 'Tài khoản' }, { key: 'permitExpiry', label: 'GP dạy hết hạn', render: (s: any) => vnDate(s.permitExpiry) }]),
        { key: 'workStatus', label: 'Trạng thái', render: (s) => <Badge tone={s.workStatus === 'Đang làm việc' ? 'green' : 'red'}>{s.workStatus}</Badge> },
        ...(admin && !slim ? [{ key: '_', label: '', render: (s: any) => <><button className="dtlx-qldt-btn dtlx-qldt-btn-sm" onClick={() => { setErr(''); setBefore(s); setEdit({ ...s }); }}>Sửa</button>{me.superAdmin && s.role === 'admin' && <> <button className="dtlx-qldt-btn dtlx-qldt-btn-sm" onClick={() => { setErr(''); setMod({ s, sel: Array.isArray(s.modulePermissions) ? s.modulePermissions : null }); }}>Quyền module</button></>}</> }] : []),
      ]} />
      {edit && (
        <Dialog title={edit.id ? `Nhân sự: ${edit.fullName}` : 'Thêm nhân sự'} onClose={() => setEdit(null)}>
          <form className="dtlx-qldt-form" onSubmit={save}>
            <Flash type="error">{err}</Flash>
            <div className="dtlx-qldt-business-form">
              {([['fullName', 'Họ tên *', 'text'], ['staffCode', 'Mã nhân sự', 'text'], ['phone', 'Số điện thoại', 'text'], ['email', 'Email', 'text'], ['jobTitle', 'Chức danh', 'text'], ['department', 'Bộ phận', 'text'],
                ['licenseClasses', 'Hạng GPLX đang có', 'text'], ['specialty', 'Chuyên môn: mã hạng được dạy (vd: B, C1)', 'text'], ['permitNo', 'Số giấy phép dạy lái xe', 'text'], ['permitExpiry', 'Hạn giấy phép dạy', 'date'],
                ['employmentStart', 'Bắt đầu công tác', 'date'], ['employmentEnd', 'Kết thúc công tác', 'date']] as const).map(([k, l, t]) => <Field key={k} label={l}><input type={t} required={k === 'fullName'} value={edit[k] ?? ''} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} /></Field>)}
              <Field label="Vai trò"><select value={edit.role} onChange={(e) => setEdit({ ...edit, role: e.target.value })}>{Object.entries(ROLE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
              <Field label="Loại giáo viên"><select value={edit.teacherType ?? ''} onChange={(e) => setEdit({ ...edit, teacherType: e.target.value })}><option value="">—</option>{['Lý thuyết', 'Thực hành', 'Cả hai'].map((t) => <option key={t}>{t}</option>)}</select></Field>
              <Field label="Trạng thái công tác"><select value={edit.workStatus} onChange={(e) => setEdit({ ...edit, workStatus: e.target.value })}>{WORK.map((t) => <option key={t}>{t}</option>)}</select></Field>
              <Field label="Tên đăng nhập"><input value={edit.username ?? ''} autoComplete="off" onChange={(e) => setEdit({ ...edit, username: e.target.value })} /></Field>
              <Field label={edit.id ? 'Mật khẩu mới (bỏ trống nếu không đổi)' : 'Mật khẩu (≥ 6 ký tự)'}><input type="password" autoComplete="new-password" value={edit.password ?? ''} onChange={(e) => setEdit({ ...edit, password: e.target.value })} /></Field>
              {needReason && <Field label="Lý do đổi vai trò / trạng thái *"><input required value={edit.reason ?? ''} onChange={(e) => setEdit({ ...edit, reason: e.target.value })} /></Field>}
              {me.superAdmin && edit.role === 'admin' && <Field label="Quản trị viên cấp cao"><input type="checkbox" checked={!!edit.superAdmin} onChange={(e) => setEdit({ ...edit, superAdmin: e.target.checked })} /></Field>}
            </div>
            <div className="dtlx-qldt-form-actions"><button className="dtlx-qldt-btn dtlx-qldt-btn-primary">Lưu</button> <button type="button" className="dtlx-qldt-btn" onClick={() => setEdit(null)}>Hủy</button></div>
          </form>
        </Dialog>
      )}
      {mod && (
        <Dialog title={`Quyền module: ${mod.s.fullName}`} onClose={() => setMod(null)}>
          <Flash type="error">{err}</Flash>
          <p>{mod.sel === null ? <Badge tone="blue">Chưa cấu hình – toàn quyền (như bản cũ)</Badge> : <Badge tone="green">Đã giới hạn {mod.sel.length}/{(modules.data ?? []).length} module</Badge>}</p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(250px,1fr))', gap: 6 }}>
            {(modules.data ?? []).map((m) => <label key={m.slug}><input type="checkbox" checked={!!mod.sel?.includes(m.slug)} onChange={(e) => { const cur = mod.sel ?? []; setMod({ ...mod, sel: e.target.checked ? [...cur, m.slug] : cur.filter((x) => x !== m.slug) }); }} /> {m.label}</label>)}
          </div>
          <div className="dtlx-qldt-form-actions" style={{ marginTop: 14 }}>
            <button className="dtlx-qldt-btn dtlx-qldt-btn-primary" onClick={() => saveModules(mod.sel ?? [])}>Lưu quyền</button>{' '}
            <button className="dtlx-qldt-btn" onClick={() => setMod({ ...mod, sel: (modules.data ?? []).map((m) => m.slug) })}>Chọn tất cả</button>{' '}
            <button className="dtlx-qldt-btn" onClick={() => setMod({ ...mod, sel: [] })}>Bỏ chọn hết</button>{' '}
            <button className="dtlx-qldt-btn" onClick={() => confirm('Đặt về "chưa cấu hình" (toàn quyền)?') && saveModules(null)}>Đặt về chưa cấu hình</button>
          </div>
        </Dialog>
      )}
    </>
  );
}
