'use client';
import { useState } from 'react';
import { api, money, today, vnDate } from '@/lib/api';
import { Badge, Dialog, Field, Flash, Table, useLoad } from './ui';

export function Payments() {
  const [edit, setEdit] = useState<any | null>(null); const [err, setErr] = useState(''); const [msg, setMsg] = useState('');
  const { data, error, reload } = useLoad<any[]>(() => api('/payments'), []);
  const students = useLoad<any>(() => api('/students', { query: { limit: 500 } }), []);
  async function save(e: React.FormEvent) { e.preventDefault(); setErr(''); try { await api('/payments', { body: edit }); setEdit(null); setMsg('Đã lập phiếu thu.'); reload(); } catch (x: any) { setErr(x.message); } }
  return (
    <>
      <h2 className="dtlx-qldt-page-title">Học phí / Công nợ</h2>
      <Flash type="ok">{msg}</Flash><Flash type="error">{error}</Flash>
      <div className="dtlx-qldt-toolbar"><button className="dtlx-qldt-btn dtlx-qldt-btn-primary" onClick={() => { setErr(''); setEdit({ paidDate: today(), method: 'Tiền mặt' }); }}>+ Lập phiếu thu</button></div>
      <Table rows={data ?? []} cols={[{ key: 'receiptCode', label: 'Số phiếu' }, { key: 'studentName', label: 'Học viên' }, { key: 'amount', label: 'Số tiền', render: (r) => money(r.amount) }, { key: 'paidDate', label: 'Ngày thu', render: (r) => vnDate(r.paidDate) }, { key: 'method', label: 'Hình thức' }, { key: 'collector', label: 'Người thu' }]} />
      {edit && <Dialog title="Phiếu thu" onClose={() => setEdit(null)}><form className="dtlx-qldt-form" onSubmit={save}><Flash type="error">{err}</Flash>
        <Field label="Học viên"><select required value={edit.studentId ?? ''} onChange={(e) => setEdit({ ...edit, studentId: Number(e.target.value) })}><option value="">—</option>{(students.data?.items ?? []).map((s: any) => <option key={s.id} value={s.id}>{s.fullName} ({s.profileCode})</option>)}</select></Field>
        <Field label="Số tiền (đ)"><input type="number" min={1} required value={edit.amount ?? ''} onChange={(e) => setEdit({ ...edit, amount: Number(e.target.value) })} /></Field>
        <Field label="Ngày thu"><input type="date" value={edit.paidDate} onChange={(e) => setEdit({ ...edit, paidDate: e.target.value })} /></Field>
        <Field label="Hình thức"><select value={edit.method} onChange={(e) => setEdit({ ...edit, method: e.target.value })}>{['Tiền mặt', 'Chuyển khoản', 'Thẻ'].map((m) => <option key={m}>{m}</option>)}</select></Field>
        <div className="dtlx-qldt-form-actions"><button className="dtlx-qldt-btn dtlx-qldt-btn-primary">Lưu</button></div></form></Dialog>}
    </>
  );
}

export function Exams() {
  const [edit, setEdit] = useState<any | null>(null); const [err, setErr] = useState('');
  const { data, error, reload } = useLoad<any[]>(() => api('/exams'), []);
  const students = useLoad<any>(() => api('/students', { query: { limit: 500, status: 'Đang học' } }), []);
  async function save(e: React.FormEvent) { e.preventDefault(); setErr(''); try { await api('/exams', { body: edit }); setEdit(null); reload(); } catch (x: any) { setErr(x.message); } }
  return (
    <>
      <h2 className="dtlx-qldt-page-title">Sát hạch</h2>
      <Flash type="error">{error}</Flash>
      <div className="dtlx-qldt-toolbar"><button className="dtlx-qldt-btn dtlx-qldt-btn-primary" onClick={() => { setErr(''); setEdit({ examDate: today(), studentIds: [] }); }}>+ Tạo kỳ sát hạch</button></div>
      <Table rows={data ?? []} cols={[{ key: 'examDate', label: 'Ngày thi', render: (r) => vnDate(r.examDate) }, { key: 'location', label: 'Địa điểm' }, { key: 'n', label: 'Số thí sinh', render: (r) => r.data?.studentIds?.length ?? '' }]} />
      {edit && <Dialog title="Kỳ sát hạch" onClose={() => setEdit(null)}><form className="dtlx-qldt-form" onSubmit={save}><Flash type="error">{err}</Flash>
        <Field label="Ngày thi"><input type="date" required value={edit.examDate} onChange={(e) => setEdit({ ...edit, examDate: e.target.value })} /></Field>
        <Field label="Địa điểm"><input value={edit.location ?? ''} onChange={(e) => setEdit({ ...edit, location: e.target.value })} /></Field>
        <Field label="Thí sinh (chỉ học viên đủ điều kiện về tiến độ mới được thêm)"><select multiple size={8} value={(edit.studentIds ?? []).map(String)} onChange={(e) => setEdit({ ...edit, studentIds: Array.from(e.target.selectedOptions).map((o) => Number(o.value)) })}>{(students.data?.items ?? []).map((s: any) => <option key={s.id} value={s.id}>{s.fullName} – {s.licenseClass}</option>)}</select></Field>
        <div className="dtlx-qldt-form-actions"><button className="dtlx-qldt-btn dtlx-qldt-btn-primary">Lưu</button></div></form></Dialog>}
    </>
  );
}

export function Notifications() {
  const { data, error, reload } = useLoad<any>(() => api('/notifications'), []);
  const rows: any[] = Array.isArray(data) ? data : data?.items ?? [];
  return (
    <>
      <h2 className="dtlx-qldt-page-title">Thông báo</h2>
      <Flash type="error">{error}</Flash>
      <Table rows={rows} empty="Chưa có thông báo." cols={[{ key: 'createdAt', label: 'Thời gian', render: (r) => (r.createdAt ?? '').replace('T', ' ').slice(0, 16) }, { key: 'title', label: 'Nội dung', render: (r) => <span style={{ fontWeight: r.isRead ? 400 : 700 }}>{r.title ?? r.message}</span> }, { key: 'isRead', label: '', render: (r) => (r.isRead ? <Badge>Đã đọc</Badge> : <button className="dtlx-qldt-btn dtlx-qldt-btn-sm" onClick={async () => { await api(`/notifications/${r.id}/read`, { method: 'POST', body: {} }); reload(); }}>Đánh dấu đã đọc</button>) }, { key: 'd', label: '', render: (r) => <button className="dtlx-qldt-btn dtlx-qldt-btn-sm" onClick={async () => { await api(`/notifications/${r.id}`, { method: 'DELETE' }); reload(); }}>Xóa</button> }]} />
    </>
  );
}

export function AuditLogs() {
  const { data, error } = useLoad<any[]>(() => api('/audit-logs'), []);
  return (
    <>
      <h2 className="dtlx-qldt-page-title">Nhật ký hệ thống</h2>
      <Flash type="error">{error}</Flash>
      <Table rows={data ?? []} cols={[{ key: 'createdAt', label: 'Thời gian', render: (r) => (r.createdAt ?? '').replace('T', ' ').slice(0, 19) }, { key: 'actorName', label: 'Người thực hiện' }, { key: 'action', label: 'Thao tác' }, { key: 'entityType', label: 'Đối tượng' }, { key: 'entityId', label: 'ID' }]} />
    </>
  );
}

export const NotYet = ({ slug }: { slug: string }) => (
  <>
    <h2 className="dtlx-qldt-page-title">Chưa chuyển sang bản mới</h2>
    <p>Mô-đun <code>{slug}</code> của hệ thống cũ chưa được port. Xem <code>docs/PARITY.md</code> để biết danh sách và thứ tự ưu tiên.</p>
  </>
);
