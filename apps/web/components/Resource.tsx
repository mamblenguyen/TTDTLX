'use client';
import { useState } from 'react';
import { api, money } from '@/lib/api';
import { Dialog, Field, Flash, Table, useLoad } from './ui';

export interface Col { key: string; label: string; render?: (r: any) => React.ReactNode }
export interface FieldDef { key: string; label: string; type?: 'text' | 'date' | 'number' | 'select' | 'textarea' | 'checkbox'; options?: (string | { value: any; label: string })[]; required?: boolean }

/** Danh sách + hộp thoại thêm/sửa dùng chung cho Lớp, Khóa, Nhân sự, Xe… */
export default function Resource({ title, path, cols, fields, canEdit = true, canDelete = false, unwrap }: { title: string; path: string; cols: Col[]; fields: FieldDef[]; canEdit?: boolean; canDelete?: boolean; unwrap?: (d: any) => any[] }) {
  const { data, error, reload } = useLoad<any>(() => api(path), [path]);
  const [edit, setEdit] = useState<any | null>(null); const [msg, setMsg] = useState(''); const [err, setErr] = useState('');
  const rows = data ? (unwrap ? unwrap(data) : Array.isArray(data) ? data : data.items ?? []) : [];
  async function save(e: React.FormEvent) {
    e.preventDefault(); setErr('');
    try { await api(edit.id ? `${path}/${edit.id}` : path, { method: edit.id ? 'PATCH' : 'POST', body: edit }); setEdit(null); setMsg('Đã lưu.'); reload(); } catch (x: any) { setErr(x.message); }
  }
  async function del(r: any) { if (!confirm('Xóa mục này?')) return; try { await api(`${path}/${r.id}`, { method: 'DELETE' }); setMsg('Đã xóa.'); reload(); } catch (x: any) { setMsg(''); setErr(x.message); } }
  return (
    <>
      <h2 className="dtlx-qldt-page-title">{title}</h2>
      <Flash type="ok">{msg}</Flash><Flash type="error">{error || (!edit ? err : '')}</Flash>
      {canEdit && <div className="dtlx-qldt-toolbar"><button className="dtlx-qldt-btn dtlx-qldt-btn-primary" onClick={() => { setErr(''); setEdit({}); }}>+ Thêm mới</button></div>}
      <Table rows={rows} cols={[...cols, ...(canEdit ? [{ key: '_', label: '', render: (r: any) => <><button className="dtlx-qldt-btn dtlx-qldt-btn-sm" onClick={() => { setErr(''); setEdit(r); }}>Sửa</button> {canDelete && <button className="dtlx-qldt-btn dtlx-qldt-btn-sm dtlx-qldt-btn-danger" onClick={() => del(r)}>Xóa</button>}</> }] : [])]} />
      {edit && (
        <Dialog title={edit.id ? 'Cập nhật' : 'Thêm mới'} onClose={() => setEdit(null)}>
          <form className="dtlx-qldt-form" onSubmit={save}>
            <Flash type="error">{err}</Flash>
            {fields.map((f) => (
              <Field key={f.key} label={f.label + (f.required ? ' *' : '')}>
                {f.type === 'select' ? <select value={edit[f.key] ?? ''} onChange={(e) => setEdit({ ...edit, [f.key]: e.target.value })}><option value="">—</option>{f.options!.map((o) => typeof o === 'string' ? <option key={o}>{o}</option> : <option key={o.value} value={o.value}>{o.label}</option>)}</select>
                  : f.type === 'textarea' ? <textarea value={edit[f.key] ?? ''} onChange={(e) => setEdit({ ...edit, [f.key]: e.target.value })} />
                  : f.type === 'checkbox' ? <input type="checkbox" checked={!!edit[f.key]} onChange={(e) => setEdit({ ...edit, [f.key]: e.target.checked })} />
                  : <input type={f.type || 'text'} required={f.required} value={edit[f.key] ?? ''} onChange={(e) => setEdit({ ...edit, [f.key]: f.type === 'number' ? (e.target.value === '' ? '' : Number(e.target.value)) : e.target.value })} />}
              </Field>
            ))}
            <div className="dtlx-qldt-form-actions"><button className="dtlx-qldt-btn dtlx-qldt-btn-primary">Lưu</button> <button type="button" className="dtlx-qldt-btn" onClick={() => setEdit(null)}>Hủy</button></div>
          </form>
        </Dialog>
      )}
    </>
  );
}
export { money };
