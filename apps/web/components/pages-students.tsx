'use client';
import { useState } from 'react';
import Link from 'next/link';
import { api, apiForm, money, vnDate } from '@/lib/api';
import { useMe } from '@/lib/me';
import { DOC_STATUS_LABEL, DOC_TYPES, LICENSES, STUDENT_STATUS } from '@/lib/constants';
import { Badge, Card, Dialog, Field, Flash, Table, useLoad } from './ui';

type FieldDef = [key: string, label: string, kind: 'text' | 'date' | 'select', options?: string[]];
const PROFILE_FIELDS: FieldDef[] = [
  ['fullName', 'Họ tên *', 'text'], ['gender', 'Giới tính', 'select', ['Nam', 'Nữ']], ['dob', 'Ngày sinh', 'date'], ['phone', 'Số điện thoại', 'text'],
  ['email', 'Email', 'text'], ['address', 'Địa chỉ', 'text'], ['cccd', 'CCCD (9–12 số)', 'text'], ['cccdIssuedAt', 'Ngày cấp CCCD', 'date'], ['cccdIssuedPlace', 'Nơi cấp CCCD', 'text'],
  ['emergencyName', 'Người liên hệ khẩn cấp', 'text'], ['emergencyPhone', 'SĐT liên hệ khẩn cấp', 'text'], ['currentLicense', 'Giấy phép lái xe hiện có (hạng)', 'select', LICENSES],
  ['licenseClass', 'Hạng đăng ký học', 'select', LICENSES], ['intakeDate', 'Ngày tiếp nhận', 'date'],
];
const toneOf = (s: string) => (DOC_STATUS_LABEL[s]?.[1] ?? 'gray');
const labelOf = (s: string) => (DOC_STATUS_LABEL[s]?.[0] ?? s);

function FieldInput({ def, value, onChange }: { def: FieldDef; value: any; onChange: (v: string) => void }) {
  const [k, label, kind, opts] = def;
  return (
    <Field label={label}>
      {kind === 'select'
        ? <select value={value ?? ''} onChange={(e) => onChange(e.target.value)}><option value="">—</option>{opts!.map((o) => <option key={o}>{o}</option>)}</select>
        : <input type={kind} value={value ?? ''} required={k === 'fullName'} onChange={(e) => onChange(e.target.value)} />}
    </Field>
  );
}

/** Trang chi tiết học viên: hồ sơ, tiến độ, giấy tờ, ghi danh. */
export function StudentDetail({ id }: { id: number }) {
  const me = useMe();
  const [tab, setTab] = useState<'ho-so' | 'tien-do' | 'giay-to' | 'ghi-danh'>('ho-so');
  const { data: st, error, reload } = useLoad<any>(() => api(`/students/${id}`), [id]);
  const courses = useLoad<any[]>(() => api('/courses'), []);
  const owners = useLoad<any[]>(() => (me.role === 'admin' ? api('/staff', { query: { role: 'sap_lich', active: '1' } }) : Promise.resolve([])), []);
  const [form, setForm] = useState<any | null>(null); const [msg, setMsg] = useState(''); const [err, setErr] = useState('');
  const admin = me.role === 'admin';
  if (error) return <Flash type="error">{error}</Flash>;
  if (!st) return <p>Đang tải…</p>;
  const f = form ?? st;
  const set = (k: string, v: any) => setForm({ ...f, [k]: v });
  const hasFees = 'tuitionTotal' in st;

  async function save(e: React.FormEvent) {
    e.preventDefault(); setErr(''); setMsg('');
    const body: any = { status: f.status, courseId: f.courseId || null, safeDrivingYears: f.safeDrivingYears ?? null };
    for (const [k] of PROFILE_FIELDS) body[k] = f[k] ?? '';
    if (admin) body.ownerId = f.owner?.id ?? f.ownerId ?? null;
    if (hasFees) { body.tuitionTotal = Number(f.tuitionTotal) || 0; body.onlineHours = Number(f.onlineHours) || 0; }
    try { await api(`/students/${id}`, { method: 'PATCH', body }); setForm(null); setMsg('Đã lưu hồ sơ.'); reload(); } catch (x: any) { setErr(x.message); }
  }
  async function archive() {
    if (!confirm(`Lưu trữ hồ sơ ${st.fullName}? Hồ sơ sẽ ẩn khỏi danh sách mặc định.`)) return;
    try { await api(`/students/${id}`, { method: 'DELETE' }); setMsg('Đã lưu trữ hồ sơ.'); reload(); } catch (x: any) { setErr(x.message); }
  }
  const tabs: [typeof tab, string][] = [['ho-so', 'Hồ sơ'], ['tien-do', 'Tiến độ'], ['giay-to', 'Giấy tờ'], ['ghi-danh', 'Ghi danh / Lớp']];
  return (
    <>
      <p><Link href="/hoc-vien">‹ Danh sách học viên</Link></p>
      <h2 className="dtlx-qldt-page-title">{st.fullName} <small>{st.profileCode}</small> <Badge tone={st.status === 'Đang học' ? 'green' : st.status === 'Lưu trữ' || st.status === 'Nghỉ' ? 'red' : 'gray'}>{st.status}</Badge></h2>
      <Flash type="ok">{msg}</Flash><Flash type="error">{err}</Flash>
      <div className="dtlx-qldt-subtabs">{tabs.map(([k, l]) => <a key={k} href="#" className={tab === k ? 'is-active' : ''} onClick={(e) => { e.preventDefault(); setTab(k); }}>{l}</a>)}</div>

      {tab === 'ho-so' && (
        <form className="dtlx-qldt-form" onSubmit={save}>
          <div className="dtlx-qldt-business-form">
            {PROFILE_FIELDS.map((d) => <FieldInput key={d[0]} def={d} value={f[d[0]]} onChange={(v) => set(d[0], v)} />)}
            <Field label="Thời gian lái xe an toàn (năm, khi học nâng hạng)"><input type="number" min={0} max={80} step="0.5" value={f.safeDrivingYears ?? ''} onChange={(e) => set('safeDrivingYears', e.target.value === '' ? null : Number(e.target.value))} /></Field>
            <Field label="Khóa học"><select value={f.courseId ?? ''} onChange={(e) => set('courseId', e.target.value ? Number(e.target.value) : null)}><option value="">—</option>{(courses.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.title} ({c.licenseClass})</option>)}</select></Field>
            <Field label="Lớp hiện tại"><input value={st.class?.name ?? 'Chưa xếp lớp'} disabled /></Field>
            <Field label="Trạng thái"><select value={f.status} onChange={(e) => set('status', e.target.value)}>{STUDENT_STATUS.map((s) => <option key={s}>{s}</option>)}</select></Field>
            {admin && <Field label="Người phụ trách (Sắp lịch)"><select value={f.owner?.id ?? f.ownerId ?? ''} onChange={(e) => setForm({ ...f, owner: null, ownerId: e.target.value ? Number(e.target.value) : null })}><option value="">—</option>{(owners.data ?? []).map((o) => <option key={o.id} value={o.id}>{o.fullName}</option>)}</select></Field>}
            {hasFees && <Field label="Tổng học phí (đ)"><input type="number" min={0} value={f.tuitionTotal ?? ''} onChange={(e) => set('tuitionTotal', e.target.value)} /></Field>}
            {hasFees && <Field label="Giờ lý thuyết online"><input type="number" min={0} step="0.5" value={f.onlineHours ?? ''} onChange={(e) => set('onlineHours', e.target.value)} /></Field>}
          </div>
          {hasFees && <p>Đã thu {money(st.paid)} / {money(st.tuitionTotal)} · còn lại {money(Math.max(0, st.tuitionTotal - st.paid))}</p>}
          <div className="dtlx-qldt-form-actions">
            <button className="dtlx-qldt-btn dtlx-qldt-btn-primary" disabled={!form}>Lưu hồ sơ</button>{' '}
            {form && <button type="button" className="dtlx-qldt-btn" onClick={() => setForm(null)}>Hủy thay đổi</button>}{' '}
            {admin && st.status !== 'Lưu trữ' && <button type="button" className="dtlx-qldt-btn" onClick={archive}>Lưu trữ hồ sơ</button>}
          </div>
        </form>
      )}

      {tab === 'tien-do' && <Progress st={st} admin={admin} reload={reload} setErr={setErr} setMsg={setMsg} />}
      {tab === 'giay-to' && <Documents id={id} admin={admin} />}
      {tab === 'ghi-danh' && <EnrollTab st={st} admin={admin} reload={reload} setErr={setErr} setMsg={setMsg} />}
    </>
  );
}

function Progress({ st, admin, reload, setErr, setMsg }: any) {
  const p = st.progress;
  async function snap(clear: boolean) {
    setErr(''); try { await api(`/students/${st.id}/snapshot`, { body: { clear } }); setMsg(clear ? 'Đã bỏ chốt: tiến độ theo khóa học hiện tại.' : 'Đã chốt lộ trình học theo khóa hiện tại.'); reload(); } catch (x: any) { setErr(x.message); }
  }
  if (!p?.items?.length) return <Card title="Tiến độ học"><p>Chưa có nội dung học: học viên chưa thuộc khóa/lớp có cấu hình lộ trình (tab "Nội dung học" của Khóa học).</p></Card>;
  return (
    <Card title={`Tiến độ học: ${p.percent ?? 0}%`}>
      <p>{st.hasSnapshot ? <Badge tone="blue">Đã chốt lộ trình (không đổi theo khóa học)</Badge> : <Badge>Theo khóa học hiện tại</Badge>}{' '}
        {admin && <button className="dtlx-qldt-btn dtlx-qldt-btn-sm" onClick={() => snap(false)}>{st.hasSnapshot ? 'Chốt lại' : 'Chốt lộ trình'}</button>}{' '}
        {admin && st.hasSnapshot && <button className="dtlx-qldt-btn dtlx-qldt-btn-sm" onClick={() => snap(true)}>Bỏ chốt</button>}</p>
      <Table rows={p.items.map((i: any, n: number) => ({ id: n, ...i }))} cols={[
        { key: 'ten', label: 'Nội dung', render: (r: any) => <>{r.row.ten}{r.row.bat_buoc && <small> · bắt buộc</small>}</> },
        { key: 'value', label: 'Đã học', render: (r: any) => `${Math.round(r.value * 10) / 10} / ${r.row.so_luong} ${{ buoi: 'buổi', gio: 'giờ', km: 'km', ngay: 'ngày' }[r.row.don_vi as string] ?? ''}` },
        { key: 'ok', label: 'Kết quả', render: (r: any) => <Badge tone={r.ok ? 'green' : 'gray'}>{r.ok ? 'Đạt' : 'Chưa đủ'}</Badge> },
      ]} />
    </Card>
  );
}

function EnrollTab({ st, admin, reload, setErr, setMsg }: any) {
  const classes = useLoad<any[]>(() => (admin ? api('/classes', { query: { status: 'Đang mở' } }) : Promise.resolve([])), []);
  const [to, setTo] = useState(''); const [reason, setReason] = useState(''); const [re, setRe] = useState(false);
  const options = (classes.data ?? []).filter((c) => c.id !== st.classId && (!st.licenseClass || c.licenseClass === st.licenseClass));
  async function go(e: React.FormEvent) {
    e.preventDefault(); setErr(''); setMsg('');
    try { await api(`/students/${st.id}/enroll`, { body: { classId: to ? Number(to) : null, reason, resnapshot: re } }); setMsg(to ? 'Đã cập nhật lớp.' : 'Đã rút khỏi lớp.'); setTo(''); setReason(''); reload(); } catch (x: any) { setErr(x.message); }
  }
  return (
    <>
      <Card title="Lớp hiện tại"><p>{st.class ? <b>{st.class.name}</b> : 'Chưa xếp lớp'}{st.classJoinedAt && <> · vào lớp {vnDate(st.classJoinedAt)}</>}</p></Card>
      {admin ? (
        <Card title={st.classId ? 'Chuyển lớp / rút khỏi lớp' : 'Ghi danh vào lớp'}>
          {!st.licenseClass && <p><Badge tone="red">Chưa có hạng đăng ký</Badge> Hãy nhập hạng ở tab Hồ sơ trước khi ghi danh.</p>}
          <form className="dtlx-qldt-form" onSubmit={go}>
            <Field label="Lớp mới (cùng hạng, đang mở)"><select value={to} onChange={(e) => setTo(e.target.value)}><option value="">{st.classId ? '— Rút khỏi lớp —' : '— Chọn lớp —'}</option>{options.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.studentCount}/{c.capacity || '∞'})</option>)}</select></Field>
            <Field label={st.classId ? 'Lý do (bắt buộc)' : 'Ghi chú'}><input value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
            {to && st.classId && <label><input type="checkbox" checked={re} onChange={(e) => setRe(e.target.checked)} /> Chốt lại lộ trình theo khóa của lớp mới</label>}
            <div className="dtlx-qldt-form-actions"><button className="dtlx-qldt-btn dtlx-qldt-btn-primary" disabled={!to && !st.classId}>{to ? (st.classId ? 'Chuyển lớp' : 'Ghi danh') : 'Rút khỏi lớp'}</button></div>
          </form>
        </Card>
      ) : <p><small>Chỉ quản trị viên được ghi danh / chuyển lớp.</small></p>}
      <Card title="Lịch sử ghi danh"><Table rows={[...(st.enrollments ?? [])].reverse().map((h: any, i: number) => ({ id: i, ...h }))} empty="Chưa có lịch sử." cols={[
        { key: 'at', label: 'Thời điểm', render: (r: any) => vnDate(r.at) }, { key: 'from', label: 'Từ lớp', render: (r: any) => r.from ?? '—' }, { key: 'to', label: 'Đến lớp', render: (r: any) => r.to ?? 'Rút khỏi lớp' }, { key: 'reason', label: 'Lý do' },
      ]} /></Card>
    </>
  );
}

function Documents({ id, admin }: { id: number; admin: boolean }) {
  const { data, error, reload } = useLoad<any>(() => api(`/students/${id}/documents`), [id]);
  const [f, setF] = useState<any>({ type: 'gksk' }); const [file, setFile] = useState<File | null>(null);
  const [msg, setMsg] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  if (error) return <Flash type="error">{error}</Flash>;
  if (!data) return <p>Đang tải…</p>;
  const types = Array.from(new Set([...Object.keys(DOC_TYPES), ...data.checklist.map((c: any) => c.type)]));
  const labelFor = (t: string) => data.checklist.find((c: any) => c.type === t)?.label ?? DOC_TYPES[t] ?? t;
  async function upload(e: React.FormEvent) {
    e.preventDefault(); setErr(''); setMsg('');
    if (!file) return setErr('Chọn tệp giấy tờ.');
    const fd = new FormData(); fd.append('type', f.type);
    for (const k of ['documentNo', 'issueDate', 'expiryDate', 'issuer', 'note']) if (f[k]) fd.append(k, f[k]);
    fd.append('file', file); setBusy(true);
    try { await apiForm(`/students/${id}/documents`, fd); setMsg('Đã tải giấy tờ lên.'); setFile(null); setF({ type: f.type }); (document.getElementById('doc-file') as HTMLInputElement | null)?.value && ((document.getElementById('doc-file') as HTMLInputElement).value = ''); reload(); } catch (x: any) { setErr(x.message); } finally { setBusy(false); }
  }
  async function act(fn: () => Promise<any>, ok: string) { setErr(''); setMsg(''); try { await fn(); setMsg(ok); reload(); } catch (x: any) { setErr(x.message); } }
  return (
    <>
      <Flash type="ok">{msg}</Flash><Flash type="error">{err}</Flash>
      {data.warnings.length > 0 && <Card title="Cảnh báo hồ sơ"><ul>{data.warnings.map((w: any, i: number) => <li key={i}><Badge tone={w.level === 'error' ? 'red' : 'blue'}>{w.level === 'error' ? 'Cần xử lý' : 'Lưu ý'}</Badge> {w.message}</li>)}</ul></Card>}
      {data.rules.configured && <p><small>Quy tắc pháp lý: {data.rules.status ?? 'đã cấu hình'}</small></p>}
      {!data.rules.configured && <p><small>Quy tắc pháp lý (tuổi tối thiểu, giấy tờ theo luật…) chưa được cấu hình trong <code>docs/legal-rules.json</code> nên chưa có cảnh báo theo luật.</small></p>}
      <Card title="Danh sách giấy tờ yêu cầu">
        <Table rows={data.checklist.map((c: any) => ({ id: c.type, ...c }))} empty="Khóa học chưa yêu cầu giấy tờ nào." cols={[
          { key: 'label', label: 'Giấy tờ', render: (r: any) => <>{r.label}{!r.required && <small> · không bắt buộc</small>}</> },
          { key: 'status', label: 'Tình trạng', render: (r: any) => <Badge tone={toneOf(r.status)}>{labelOf(r.status)}</Badge> },
          { key: 'expiryDate', label: 'Hết hạn', render: (r: any) => vnDate(r.expiryDate) },
        ]} />
      </Card>
      <Card title="Tải giấy tờ lên">
        <form className="dtlx-qldt-form" onSubmit={upload}>
          <div className="dtlx-qldt-business-form">
            <Field label="Loại giấy tờ"><select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>{types.map((t) => <option key={t} value={t}>{labelFor(t)}</option>)}</select></Field>
            <Field label="Số giấy tờ"><input value={f.documentNo ?? ''} onChange={(e) => setF({ ...f, documentNo: e.target.value })} /></Field>
            <Field label="Ngày cấp"><input type="date" value={f.issueDate ?? ''} onChange={(e) => setF({ ...f, issueDate: e.target.value })} /></Field>
            <Field label="Ngày hết hạn"><input type="date" value={f.expiryDate ?? ''} onChange={(e) => setF({ ...f, expiryDate: e.target.value })} /></Field>
            <Field label="Nơi cấp"><input value={f.issuer ?? ''} onChange={(e) => setF({ ...f, issuer: e.target.value })} /></Field>
            <Field label="Tệp (PDF/JPG/PNG, tối đa 8 MB)"><input id="doc-file" type="file" accept="application/pdf,image/jpeg,image/png" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field>
          </div>
          <div className="dtlx-qldt-form-actions"><button className="dtlx-qldt-btn dtlx-qldt-btn-primary" disabled={busy}>{busy ? 'Đang tải…' : 'Tải lên'}</button></div>
          {!admin && <small>Giấy tờ do Sắp lịch nộp ở trạng thái "Chờ duyệt" cho đến khi quản trị viên duyệt.</small>}
        </form>
      </Card>
      <Card title="Giấy tờ đã nộp">
        <Table rows={data.documents} empty="Chưa có giấy tờ." cols={[
          { key: 'label', label: 'Loại' }, { key: 'documentNo', label: 'Số' }, { key: 'issueDate', label: 'Cấp', render: (r: any) => vnDate(r.issueDate) }, { key: 'expiryDate', label: 'Hết hạn', render: (r: any) => vnDate(r.expiryDate) },
          { key: 'status', label: 'Trạng thái', render: (r: any) => <><Badge tone={toneOf(r.status)}>{labelOf(r.status)}</Badge>{r.reviewNote && <small> {r.reviewNote}</small>}</> },
          { key: 'act', label: '', render: (r: any) => <>
            {r.hasFile && <a className="dtlx-qldt-btn dtlx-qldt-btn-sm" href={`/api/documents/${r.id}/file`} target="_blank" rel="noreferrer">Xem</a>}{' '}
            {admin && r.status === 'pending' && <><button className="dtlx-qldt-btn dtlx-qldt-btn-sm" onClick={() => act(() => api(`/documents/${r.id}`, { method: 'PATCH', body: { status: 'valid' } }), 'Đã duyệt giấy tờ.')}>Duyệt</button>{' '}
              <button className="dtlx-qldt-btn dtlx-qldt-btn-sm" onClick={() => { const note = prompt('Lý do từ chối:'); if (note) act(() => api(`/documents/${r.id}`, { method: 'PATCH', body: { status: 'rejected', note } }), 'Đã từ chối giấy tờ.'); }}>Từ chối</button>{' '}</>}
            {admin && r.status !== 'superseded' && <button className="dtlx-qldt-btn dtlx-qldt-btn-sm" onClick={() => confirm('Gỡ giấy tờ này?') && act(() => api(`/documents/${r.id}`, { method: 'DELETE' }), 'Đã gỡ giấy tờ.')}>Gỡ</button>}</> },
        ]} />
      </Card>
    </>
  );
}

/** Trang "Ghi danh / chuyển lớp" (chỉ quản trị): tìm học viên → mở tab ghi danh. */
export function Enrollment() {
  const me = useMe();
  const [q, setQ] = useState(''); const [cls, setCls] = useState('none');
  const classes = useLoad<any[]>(() => api('/classes'), []);
  const { data, error } = useLoad<any>(() => api('/students', { query: { q, classId: cls, limit: 100 } }), [q, cls]);
  if (me.role !== 'admin') return <Flash type="error">Chỉ quản trị viên được ghi danh hoặc chuyển lớp.</Flash>;
  return (
    <>
      <h2 className="dtlx-qldt-page-title">Ghi danh / chuyển lớp</h2>
      <Flash type="error">{error}</Flash>
      <div className="dtlx-qldt-toolbar">
        <input placeholder="Tìm tên, SĐT, mã hồ sơ…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={cls} onChange={(e) => setCls(e.target.value)}><option value="none">Chưa xếp lớp</option><option value="">Tất cả học viên</option>{(classes.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
      </div>
      <Table rows={data?.items ?? []} onRow={(r) => { location.href = `/hoc-vien/${r.id}`; }} empty="Không có học viên phù hợp." cols={[
        { key: 'profileCode', label: 'Mã HS' }, { key: 'fullName', label: 'Họ tên' }, { key: 'licenseClass', label: 'Hạng' }, { key: 'class', label: 'Lớp', render: (r) => r.class?.name ?? 'Chưa xếp lớp' }, { key: 'status', label: 'Trạng thái' },
      ]} />
      <p><small>Chọn một học viên để ghi danh, chuyển lớp hoặc rút khỏi lớp (tab "Ghi danh / Lớp").</small></p>
    </>
  );
}

/** Cài đặt giấy tờ theo khóa/hạng: danh sách giấy tờ yêu cầu của từng khóa học. */
export function DocSettings() {
  const me = useMe();
  const courses = useLoad<any[]>(() => api('/courses'), []);
  const [cid, setCid] = useState<number | null>(null); const [rows, setRows] = useState<any[] | null>(null);
  const [msg, setMsg] = useState(''); const [err, setErr] = useState('');
  function pick(id: number) {
    setCid(id); setMsg(''); setErr('');
    const c = (courses.data ?? []).find((x) => x.id === id);
    setRows(Array.isArray(c?.documentRequirements) ? c.documentRequirements.map((r: any) => ({ ...r })) : null);
  }
  async function save(body: any, ok: string) {
    setErr(''); setMsg('');
    try { await api(`/courses/${cid}`, { method: 'PATCH', body: { documentRequirements: body } }); setMsg(ok); courses.reload(); if (body === null) setRows(null); } catch (x: any) { setErr(x.message); }
  }
  const upd = (i: number, k: string, v: any) => setRows(rows!.map((r, n) => (n === i ? { ...r, [k]: v } : r)));
  const can = me.role === 'admin';
  return (
    <>
      <h2 className="dtlx-qldt-page-title">Cài đặt giấy tờ theo khóa / hạng</h2>
      <Flash type="ok">{msg}</Flash><Flash type="error">{err || courses.error}</Flash>
      <div className="dtlx-qldt-toolbar"><select value={cid ?? ''} onChange={(e) => e.target.value && pick(Number(e.target.value))}><option value="">— Chọn khóa học —</option>{(courses.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.title} (hạng {c.licenseClass})</option>)}</select></div>
      {cid && (
        <Card title={rows ? 'Giấy tờ yêu cầu của khóa này' : 'Khóa này đang dùng danh sách mặc định (CCCD, Ảnh thẻ, Giấy khám sức khỏe)'}>
          {rows ? (
            <>
              <Table rows={rows.map((r, i) => ({ id: i, ...r }))} empty="Không yêu cầu giấy tờ nào." cols={[
                { key: 'type', label: 'Mã loại', render: (r: any) => <input value={r.type} disabled={!can} onChange={(e) => upd(r.id, 'type', e.target.value)} style={{ width: 130 }} /> },
                { key: 'label', label: 'Tên hiển thị', render: (r: any) => <input value={r.label ?? ''} placeholder={DOC_TYPES[r.type] ?? ''} disabled={!can} onChange={(e) => upd(r.id, 'label', e.target.value)} /> },
                { key: 'required', label: 'Bắt buộc', render: (r: any) => <input type="checkbox" checked={r.required !== false} disabled={!can} onChange={(e) => upd(r.id, 'required', e.target.checked)} /> },
                { key: 'maxAgeMonths', label: 'Giá trị tối đa (tháng kể từ ngày cấp)', render: (r: any) => <input type="number" min={0} value={r.maxAgeMonths ?? ''} disabled={!can} onChange={(e) => upd(r.id, 'maxAgeMonths', e.target.value ? Number(e.target.value) : null)} style={{ width: 90 }} /> },
                { key: 'x', label: '', render: (r: any) => can && <button className="dtlx-qldt-btn dtlx-qldt-btn-sm" onClick={() => setRows(rows.filter((_, n) => n !== r.id))}>Xóa</button> },
              ]} />
              {can && <div className="dtlx-qldt-form-actions">
                <button className="dtlx-qldt-btn" onClick={() => setRows([...rows, { type: '', label: '', required: true }])}>+ Thêm giấy tờ</button>{' '}
                <button className="dtlx-qldt-btn dtlx-qldt-btn-primary" onClick={() => save(rows, 'Đã lưu cấu hình giấy tờ.')}>Lưu</button>{' '}
                <button className="dtlx-qldt-btn" onClick={() => confirm('Quay về danh sách mặc định?') && save(null, 'Đã quay về danh sách mặc định.')}>Dùng mặc định</button></div>}
            </>
          ) : can && <button className="dtlx-qldt-btn dtlx-qldt-btn-primary" onClick={() => setRows([{ type: 'cccd', label: 'CCCD/CMND', required: true }, { type: 'anh', label: 'Ảnh thẻ', required: true }, { type: 'gksk', label: 'Giấy khám sức khỏe', required: true }])}>Tạo cấu hình riêng cho khóa</button>}
          <p><small>Quy tắc theo luật (tuổi tối thiểu, giấy tờ bắt buộc theo hạng…) được cấu hình riêng trong <code>docs/legal-rules.json</code> và tự cộng thêm vào danh sách này.</small></p>
        </Card>
      )}
    </>
  );
}
