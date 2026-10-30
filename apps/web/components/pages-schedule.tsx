'use client';
import { useState } from 'react';
import { api, addDays, today, vnDate, weekStart } from '@/lib/api';
import { useMe } from '@/lib/me';
import { Badge, Card, Dialog, Field, Flash, Table, useLoad } from './ui';
import Time24 from './Time24';

const TYPES = ['Lý thuyết', 'Thực hành', 'Mô phỏng', 'Thi'];
const DOW = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

/** Lịch tuần: giáo viên/nhân viên xem & xếp buổi; học viên xem lịch của mình. */
export function WeekCalendar() {
  const me = useMe(); const [d, setD] = useState(weekStart(today())); const [edit, setEdit] = useState<any | null>(null); const [err, setErr] = useState(''); const [msg, setMsg] = useState('');
  const { data, error, reload } = useLoad<any[]>(() => api('/sessions', { query: { from: d, to: addDays(d, 6) } }), [d]);
  const classes = useLoad<any[]>(() => (me.isStudent ? Promise.resolve([]) : api('/classes')), []);
  const staff = useLoad<any[]>(() => (me.isStudent ? Promise.resolve([]) : api('/staff')), []);
  const vehicles = useLoad<any[]>(() => (me.isStudent ? Promise.resolve([]) : api('/vehicles')), []);
  const canEdit = me.role === 'admin' || me.role === 'sap_lich';
  async function save(e: React.FormEvent) {
    e.preventDefault(); setErr('');
    try { await api(edit.id ? `/sessions/${edit.id}` : '/sessions', { method: edit.id ? 'PATCH' : 'POST', body: edit }); setEdit(null); setMsg('Đã lưu buổi học.'); reload(); } catch (x: any) { setErr(x.message); }
  }
  async function remove() { if (!confirm('Xóa buổi học này?')) return; try { await api(`/sessions/${edit.id}`, { method: 'DELETE' }); setEdit(null); reload(); } catch (x: any) { setErr(x.message); } }
  const days = Array.from({ length: 7 }, (_, i) => addDays(d, i));
  const set = (k: string, v: any) => setEdit({ ...edit, [k]: v });
  return (
    <>
      <h2 className="dtlx-qldt-page-title">{me.isStudent ? 'Lịch học của tôi' : 'Lịch tuần'}</h2>
      <Flash type="ok">{msg}</Flash><Flash type="error">{error}</Flash>
      <div className="dtlx-qldt-toolbar">
        <button className="dtlx-qldt-btn" onClick={() => setD(addDays(d, -7))}>‹ Tuần trước</button>
        <button className="dtlx-qldt-btn" onClick={() => setD(weekStart(today()))}>Tuần này</button>
        <button className="dtlx-qldt-btn" onClick={() => setD(addDays(d, 7))}>Tuần sau ›</button>
        <b>{vnDate(d)} – {vnDate(addDays(d, 6))}</b>
        {canEdit && <button className="dtlx-qldt-btn dtlx-qldt-btn-primary" onClick={() => { setErr(''); setEdit({ date: today(), startTime: '08:00', endTime: '09:00', type: 'Thực hành' }); }}>+ Thêm buổi</button>}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: 8 }}>
        {days.map((day, i) => (
          <div key={day} className="dtlx-qldt-card"><b>{DOW[i]} {vnDate(day).slice(0, 5)}</b>
            {(data ?? []).filter((s) => s.date === day).map((s) => (
              <div key={s.id} onClick={() => canEdit && (setErr(''), setEdit({ ...s, startTime: s.start, endTime: s.end }))} style={{ borderLeft: '3px solid #1b6ec2', padding: '4px 6px', margin: '6px 0', cursor: canEdit ? 'pointer' : 'default', background: 'rgba(0,0,0,.03)' }}>
                <b>{s.start}–{s.end}</b> <small>{s.type}</small><br />{s.content || s.category}<br /><small>{s.teacherName} {s.vehicleName && `· ${s.vehicleName}`} {s.className && `· ${s.className}`}</small>
              </div>
            ))}
          </div>
        ))}
      </div>
      {edit && (
        <Dialog title={edit.id ? 'Sửa buổi học' : 'Thêm buổi học'} onClose={() => setEdit(null)}>
          <form className="dtlx-qldt-form" onSubmit={save}>
            <Flash type="error">{err}</Flash>
            <Field label="Loại"><select value={edit.type} onChange={(e) => set('type', e.target.value)}>{TYPES.map((t) => <option key={t}>{t}</option>)}</select></Field>
            <Field label="Ngày"><input type="date" value={edit.date} onChange={(e) => set('date', e.target.value)} required /></Field>
            <Field label="Từ"><Time24 value={edit.startTime} onChange={(v) => set('startTime', v)} /></Field>
            <Field label="Đến"><Time24 value={edit.endTime} onChange={(v) => set('endTime', v)} /></Field>
            <Field label="Lớp"><select value={edit.classId ?? ''} onChange={(e) => set('classId', e.target.value ? Number(e.target.value) : null)}><option value="">—</option>{(classes.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
            <Field label="Giáo viên"><select value={edit.teacherId ?? ''} onChange={(e) => set('teacherId', e.target.value ? Number(e.target.value) : null)}><option value="">—</option>{(staff.data ?? []).filter((s) => s.role === 'giao_vien').map((s) => <option key={s.id} value={s.id}>{s.fullName}</option>)}</select></Field>
            <Field label="Xe"><select value={edit.vehicleId ?? ''} onChange={(e) => set('vehicleId', e.target.value ? Number(e.target.value) : null)}><option value="">—</option>{(vehicles.data ?? []).map((v) => <option key={v.id} value={v.id}>{v.plateNumber}</option>)}</select></Field>
            <Field label="Nội dung"><input value={edit.content ?? ''} onChange={(e) => set('content', e.target.value)} /></Field>
            <div className="dtlx-qldt-form-actions"><button className="dtlx-qldt-btn dtlx-qldt-btn-primary">Lưu</button> {edit.id && <button type="button" className="dtlx-qldt-btn dtlx-qldt-btn-danger" onClick={remove}>Xóa</button>} <button type="button" className="dtlx-qldt-btn" onClick={() => setEdit(null)}>Đóng</button></div>
          </form>
        </Dialog>
      )}
      {me.isStudent && <SelfBooking />}
    </>
  );
}

/** Lịch tổng: bảng giáo viên × giờ trong ngày (cột giáo viên) + xuất Excel. */
export function Board() {
  const [date, setDate] = useState(today()); const [open, setOpen] = useState<any | null>(null); const [to, setTo] = useState(addDays(today(), 6));
  const { data, error } = useLoad<any>(() => api('/board', { query: { date } }), [date]);
  const START = 6 * 60, END = 21 * 60, PX = 1.1;
  const hours = Array.from({ length: (END - START) / 60 + 1 }, (_, i) => START / 60 + i);
  return (
    <>
      <h2 className="dtlx-qldt-page-title">Lịch tổng</h2>
      <Flash type="error">{error}</Flash>
      <div className="dtlx-qldt-toolbar">
        <button className="dtlx-qldt-btn" onClick={() => setDate(addDays(date, -1))}>‹</button>
        <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
        <button className="dtlx-qldt-btn" onClick={() => setDate(addDays(date, 1))}>›</button>
        <button className="dtlx-qldt-btn" onClick={() => setDate(today())}>Hôm nay</button>
        <span style={{ marginLeft: 'auto' }}>Xuất Excel đến <input type="date" value={to} onChange={(e) => setTo(e.target.value)} /> <a className="dtlx-qldt-btn dtlx-qldt-btn-primary" href={`/api/board/export.xlsx?from=${date}&to=${to}`}>Tải Excel</a></span>
      </div>
      {data && (
        <div className="dtlx-qldt-table-wrap" style={{ overflow: 'auto' }}>
          <div style={{ display: 'grid', gridTemplateColumns: `60px repeat(${data.teachers.length},minmax(140px,1fr))`, minWidth: 60 + data.teachers.length * 140 }}>
            <div />{data.teachers.map((t: any) => <div key={t.id} style={{ textAlign: 'center', fontWeight: 600, padding: 6 }}>{t.name ?? t.fullName}</div>)}
            <div style={{ position: 'relative', height: (END - START) * PX }}>{hours.map((h) => <small key={h} style={{ position: 'absolute', top: (h * 60 - START) * PX - 6 }}>{String(h).padStart(2, '0')}:00</small>)}</div>
            {data.teachers.map((t: any) => (
              <div key={t.id} style={{ position: 'relative', height: (END - START) * PX, borderLeft: '1px solid #ddd', background: `repeating-linear-gradient(#fff 0 ${60 * PX - 1}px,#eee ${60 * PX - 1}px ${60 * PX}px)` }}>
                {(data.blocks ?? []).filter((b: any) => b.teacher === t.id).map((b: any, i: number) => <div key={i} title={b.label} style={{ position: 'absolute', left: 0, right: 0, top: (b.a - START) * PX, height: Math.max(8, (b.b - b.a) * PX), background: 'repeating-linear-gradient(45deg,#f3d4d4,#f3d4d4 6px,#fff 6px,#fff 12px)', fontSize: 11 }}>{b.label}</div>)}
                {data.sessions.filter((s: any) => s.teacher === t.id).map((s: any) => (
                  <div key={s.id} onClick={() => setOpen(s)} style={{ position: 'absolute', left: 2, right: 2, top: (s.a - START) * PX, height: Math.max(20, (s.b - s.a) * PX - 1), background: '#dff0ff', border: '1px solid #1b6ec2', borderRadius: 4, fontSize: 11, padding: 2, overflow: 'hidden', cursor: 'pointer' }}>
                    <b>{s.start}–{s.end}</b> {s.who}<br />{s.type}{s.vehicle_name && ` · ${s.vehicle_name}`}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
      {open && <Dialog title={`${open.type}: ${open.start}–${open.end}`} onClose={() => setOpen(null)}><p><b>Đối tượng:</b> {open.who}</p><p><b>Xe:</b> {open.vehicle_name || '—'}</p><p><b>Nội dung:</b> {open.content || '—'}</p>{open.locked && <Badge tone="green">Đã điểm danh</Badge>}</Dialog>}
    </>
  );
}

/** Học viên tự đặt giờ thực hành (v4): chọn hạng mục → ngày → thời lượng → khung giờ. */
export function SelfBooking() {
  const [item, setItem] = useState(''); const [date, setDate] = useState(addDays(today(), 1)); const [dur, setDur] = useState(60); const [msg, setMsg] = useState(''); const [err, setErr] = useState('');
  const items = useLoad<any>(() => api('/booking/items'), []); const mine = useLoad<any[]>(() => api('/booking/mine'), []);
  const slots = useLoad<any>(() => api('/booking/slots', { query: { date, duration: dur } }), [date, dur]);
  async function book(s: any) {
    setErr(''); setMsg('');
    try { await api('/booking/book', { body: { hangMuc: item, slot: [s.teacher, s.vehicle, s.date, s.start, s.end].join('|') } }); setMsg('Đã gửi yêu cầu đặt giờ.'); mine.reload(); slots.reload(); items.reload(); } catch (x: any) { setErr(x.message); }
  }
  const open = Object.entries(items.data?.items ?? {}).filter(([, v]: any) => v.status === 'open');
  return (
    <Card title="Đặt giờ học thực hành">
      <Flash type="ok">{msg}</Flash><Flash type="error">{err || items.data?.error}</Flash>
      <div className="dtlx-qldt-toolbar">
        <select value={item} onChange={(e) => setItem(e.target.value)}><option value="">Chọn hạng mục</option>{open.map(([k, v]: any) => <option key={k} value={k}>{v.label}{v.name !== v.label ? ` – ${v.name}` : ''}</option>)}</select>
        <input type="date" value={date} min={addDays(today(), 0)} onChange={(e) => setDate(e.target.value)} />
        <select value={dur} onChange={(e) => setDur(Number(e.target.value))}>{[30, 60, 90, 120].map((m) => <option key={m} value={m}>{m} phút</option>)}</select>
      </div>
      {slots.data?.message && <p>{slots.data.message}</p>}
      {item && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>{(slots.data?.slots ?? []).map((s: any, i: number) => <button key={i} className="dtlx-qldt-btn dtlx-qldt-btn-sm" onClick={() => book(s)}>{s.start}–{s.end} · {s.teacher_name}{s.night ? ' 🌙' : ''}</button>)}</div>}
      <h4>Yêu cầu của tôi</h4>
      <Table rows={mine.data ?? []} cols={[{ key: 'kind', label: 'Loại', render: (r) => (r.kind === 'book' ? 'Đặt giờ' : 'Đổi giờ') }, { key: 'to', label: 'Giờ', render: (r) => `${vnDate(r.to?.ngay)} ${r.to?.gio_bat_dau}–${r.to?.gio_ket_thuc}` }, { key: 'statusLabel', label: 'Trạng thái' }, { key: 'x', label: '', render: (r) => r.status === 'pending' && <button className="dtlx-qldt-btn dtlx-qldt-btn-sm" onClick={async () => { await api(`/booking/${r.id}/withdraw`, { method: 'POST', body: {} }); mine.reload(); }}>Rút lại</button> }]} />
    </Card>
  );
}

/** Duyệt đăng ký/đổi lịch (một bước bởi người phụ trách học viên, hoặc nhiều bước). */
export function BookingReview() {
  const [note, setNote] = useState(''); const [err, setErr] = useState('');
  const { data, error, reload } = useLoad<any[]>(() => api('/booking/waiting'), []);
  async function act(r: any, approve: boolean) { setErr(''); try { await api(`/booking/${r.id}/review`, { body: { approve, stage: r.stage, note } }); setNote(''); reload(); } catch (x: any) { setErr(x.message); } }
  return (
    <>
      <h2 className="dtlx-qldt-page-title">Duyệt đăng ký lịch học</h2>
      <Flash type="error">{error || err}</Flash>
      <div className="dtlx-qldt-toolbar"><input placeholder="Ghi chú khi duyệt/từ chối" value={note} onChange={(e) => setNote(e.target.value)} style={{ minWidth: 280 }} /></div>
      <Table rows={data ?? []} empty="Không có đơn nào chờ bạn duyệt." cols={[{ key: 'studentName', label: 'Học viên' }, { key: 'kind', label: 'Loại', render: (r) => (r.kind === 'book' ? 'Đặt giờ' : 'Đổi giờ') }, { key: 'from', label: 'Từ', render: (r) => (r.from ? `${vnDate(r.from.ngay)} ${r.from.gio_bat_dau}` : '—') }, { key: 'to', label: 'Sang', render: (r) => `${vnDate(r.to?.ngay)} ${r.to?.gio_bat_dau}–${r.to?.gio_ket_thuc}` }, { key: 'statusLabel', label: 'Trạng thái' }, { key: 'a', label: '', render: (r) => <><button className="dtlx-qldt-btn dtlx-qldt-btn-sm dtlx-qldt-btn-primary" onClick={() => act(r, true)}>Duyệt</button> <button className="dtlx-qldt-btn dtlx-qldt-btn-sm dtlx-qldt-btn-danger" onClick={() => act(r, false)}>Từ chối</button></> }]} />
    </>
  );
}

/** Giáo viên xin nghỉ dạy; sắp lịch xử lý buổi bị ảnh hưởng (thay giáo viên hoặc dời giờ). */
export function Leave() {
  const me = useMe(); const [edit, setEdit] = useState<any | null>(null); const [det, setDet] = useState<any | null>(null); const [acts, setActs] = useState<Record<string, any>>({}); const [err, setErr] = useState(''); const [msg, setMsg] = useState('');
  const { data, error, reload } = useLoad<any[]>(() => api('/teacher-slots', { query: { type: 'unavailable' } }), []);
  const teachers = useLoad<any[]>(() => (me.role === 'giao_vien' ? Promise.resolve([]) : api('/staff')), []);
  async function save(e: React.FormEvent) { e.preventDefault(); setErr(''); try { await api('/teacher-slots', { body: { ...edit, slotType: 'unavailable' } }); setEdit(null); setMsg('Đã gửi đơn xin nghỉ.'); reload(); } catch (x: any) { setErr(x.message); } }
  async function act(id: number, what: string, body: any = {}) { setErr(''); try { await api(`/teacher-slots/${id}/${what}`, { body }); setDet(null); reload(); } catch (x: any) { setErr(x.message); } }
  return (
    <>
      <h2 className="dtlx-qldt-page-title">Xin nghỉ dạy</h2>
      <Flash type="ok">{msg}</Flash><Flash type="error">{error || (!edit ? err : '')}</Flash>
      <div className="dtlx-qldt-toolbar"><button className="dtlx-qldt-btn dtlx-qldt-btn-primary" onClick={() => { setErr(''); setEdit({ dateFrom: today(), dateTo: today(), timeFrom: '08:00', timeTo: '17:00' }); }}>+ Xin nghỉ</button></div>
      <Table rows={data ?? []} onRow={async (r) => { setActs({}); setDet(await api(`/teacher-slots/${r.id}`)); }} cols={[{ key: 'teacherName', label: 'Giáo viên' }, { key: 'dateFrom', label: 'Từ ngày', render: (r) => vnDate(r.dateFrom) }, { key: 'dateTo', label: 'Đến ngày', render: (r) => vnDate(r.dateTo) }, { key: 'timeFrom', label: 'Giờ', render: (r) => `${r.timeFrom}–${r.timeTo}` }, { key: 'status', label: 'Trạng thái', render: (r) => <Badge tone={r.status === 'approved' ? 'green' : r.status === 'rejected' ? 'red' : 'gray'}>{r.status}</Badge> }]} />
      {edit && <Dialog title="Xin nghỉ dạy" onClose={() => setEdit(null)}><form className="dtlx-qldt-form" onSubmit={save}><Flash type="error">{err}</Flash>
        {me.role !== 'giao_vien' && <Field label="Giáo viên"><select required value={edit.teacherId ?? ''} onChange={(e) => setEdit({ ...edit, teacherId: Number(e.target.value) })}><option value="">—</option>{(teachers.data ?? []).filter((s) => s.role === 'giao_vien').map((s) => <option key={s.id} value={s.id}>{s.fullName}</option>)}</select></Field>}
        <Field label="Từ ngày"><input type="date" value={edit.dateFrom} onChange={(e) => setEdit({ ...edit, dateFrom: e.target.value })} /></Field>
        <Field label="Đến ngày"><input type="date" value={edit.dateTo} onChange={(e) => setEdit({ ...edit, dateTo: e.target.value })} /></Field>
        <Field label="Từ giờ"><Time24 value={edit.timeFrom} onChange={(v) => setEdit({ ...edit, timeFrom: v })} /></Field>
        <Field label="Đến giờ"><Time24 value={edit.timeTo} onChange={(v) => setEdit({ ...edit, timeTo: v })} /></Field>
        <Field label="Lý do"><input value={edit.reason ?? ''} onChange={(e) => setEdit({ ...edit, reason: e.target.value })} /></Field>
        <div className="dtlx-qldt-form-actions"><button className="dtlx-qldt-btn dtlx-qldt-btn-primary">Gửi</button></div></form></Dialog>}
      {det && <Dialog title={`Đơn nghỉ #${det.id}`} onClose={() => setDet(null)}>
        <Flash type="error">{err}</Flash>
        <p>Các buổi bị ảnh hưởng: {(det.conflicts ?? []).length}</p>
        <Table rows={det.conflicts ?? []} cols={[{ key: 'date', label: 'Ngày', render: (r) => vnDate(r.date) }, { key: 'start', label: 'Giờ', render: (r) => `${r.start}–${r.end}` }, { key: 'className', label: 'Lớp' }, { key: 'act', label: 'Xử lý', render: (r) => <select value={acts[r.id]?.teacherId ?? ''} onChange={(e) => setActs({ ...acts, [r.id]: { act: 'sub', teacherId: Number(e.target.value) } })}><option value="">Chọn giáo viên thay…</option>{(r.substitutes ?? []).map((t: any) => <option key={t.id} value={t.id}>{t.name ?? t.fullName}</option>)}</select> }]} empty="Không có buổi nào bị ảnh hưởng." />
        <div className="dtlx-qldt-form-actions">
          {(me.role === 'admin' || me.role === 'sap_lich') && <><button className="dtlx-qldt-btn dtlx-qldt-btn-primary" onClick={() => act(det.id, 'resolve', { acts })}>Duyệt nghỉ &amp; xử lý buổi</button> <button className="dtlx-qldt-btn dtlx-qldt-btn-danger" onClick={() => act(det.id, 'reject')}>Từ chối</button></>}
          <button className="dtlx-qldt-btn" onClick={() => act(det.id, 'cancel')}>Hủy đơn</button>
        </div></Dialog>}
    </>
  );
}

/** Điểm danh một buổi. */
export function Attendance() {
  const [date, setDate] = useState(today()); const [sel, setSel] = useState<any | null>(null); const [rows, setRows] = useState<any[]>([]); const [msg, setMsg] = useState(''); const [err, setErr] = useState('');
  const { data, error } = useLoad<any[]>(() => api('/sessions', { query: { from: date, to: date } }), [date]);
  async function open(s: any) { setErr(''); setSel(s); const r: any = await api(`/sessions/${s.id}/attendance`); setRows((Array.isArray(r) ? r : []).map((x: any) => ({ studentId: x.studentId, name: x.name, status: x.attendance?.status ?? 'present', km: x.attendance?.km ?? 0 }))); }
  async function save() { try { await api(`/sessions/${sel.id}/attendance`, { body: { entries: rows } }); setMsg('Đã lưu điểm danh.'); setSel(null); } catch (x: any) { setErr(x.message); } }
  return (
    <>
      <h2 className="dtlx-qldt-page-title">Điểm danh</h2>
      <Flash type="ok">{msg}</Flash><Flash type="error">{error || err}</Flash>
      <div className="dtlx-qldt-toolbar"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
      <Table rows={data ?? []} onRow={open} cols={[{ key: 'start', label: 'Giờ', render: (r) => `${r.start}–${r.end}` }, { key: 'type', label: 'Loại' }, { key: 'content', label: 'Nội dung' }, { key: 'className', label: 'Lớp' }, { key: 'teacherName', label: 'Giáo viên' }]} empty="Không có buổi học trong ngày." />
      {sel && <Dialog title={`Điểm danh ${sel.start}–${sel.end}`} onClose={() => setSel(null)}>
        <Table rows={rows} cols={[{ key: 'name', label: 'Học viên' }, { key: 'status', label: 'Trạng thái', render: (r) => <select value={r.status} onChange={(e) => setRows(rows.map((x) => (x === r ? { ...x, status: e.target.value } : x)))}><option value="present">Có mặt</option><option value="absent">Vắng</option><option value="late">Đi muộn</option></select> }, { key: 'km', label: 'Km', render: (r) => <input type="number" min={0} style={{ width: 80 }} value={r.km ?? ''} onChange={(e) => setRows(rows.map((x) => (x === r ? { ...x, km: Number(e.target.value) } : x)))} /> }]} />
        <div className="dtlx-qldt-form-actions"><button className="dtlx-qldt-btn dtlx-qldt-btn-primary" onClick={save}>Lưu</button></div></Dialog>}
    </>
  );
}
