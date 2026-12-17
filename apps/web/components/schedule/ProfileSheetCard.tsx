'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';

interface Edit { row: number; student: string; field: string; old: string; value: string }
interface View { revision: string; matched: number; edits: Edit[]; issues: string[]; written?: number }
const input = 'min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm';

/** Cài đặt → Sân thô: ghi một chiều sang sheet "DANH SÁCH HỒ SƠ" (xem trước rồi mới ghi; không chạy tự động). */
export function ProfileSheetCard() {
  const [id, setId] = useState<string | null>(null), [busy, setBusy] = useState(''), [view, setView] = useState<View | null>(null), [msg, setMsg] = useState<{ t: string; bad?: boolean } | null>(null);
  const load = useCallback(async () => { const r = await fetch('/api/profile-sheet', { cache: 'no-store' }); if (r.ok) setId((await r.json()).spreadsheetId ?? ''); }, []);
  useEffect(() => { void load(); }, [load]);
  async function call(what: string, path: string, method: string, body: unknown, done: (j: any) => void) {
    setBusy(what); setMsg(null);
    const r = await fetch(path, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) }), j = await r.json().catch(() => ({}));
    setBusy('');
    if (!r.ok) { setMsg({ t: j.message || 'Không thực hiện được.', bad: true }); return; }
    done(j);
  }
  if (id === null) return null;
  return (
    <Card className="mt-4">
      <h2 className="mb-1 mt-0 text-[17px] font-bold text-slate-800">Ghi sang sheet Danh sách hồ sơ</h2>
      <p className="mb-3 mt-0 text-[13px] text-slate-500">Điền ngày lý thuyết, sân thô, các phiên DAT, giờ DAT và tab ĐỦ DAT cho học viên đã có dòng trên sheet (khớp mã HV, hoặc họ tên và số điện thoại). Chỉ điền ô trống và sửa ô do hệ thống từng ghi; không đụng ô người hoặc n8n đã nhập, không thêm học viên vào danh sách.</p>
      <label className="block text-[13px] font-bold text-slate-700">Đường dẫn hoặc ID Google Sheet
        <input value={id} onChange={(e) => { setId(e.target.value); setView(null); }} className={`${input} mt-1 font-normal`} />
      </label>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => call('save', '/api/profile-sheet', 'PUT', { spreadsheetId: id }, (j) => { setId(j.spreadsheetId); setMsg({ t: 'Đã lưu.' }); })}>Lưu</Button>
        <Button size="sm" disabled={!!busy || !id} onClick={() => call('preview', '/api/profile-sheet/preview', 'POST', {}, setView)}>{busy === 'preview' ? 'Đang đọc…' : 'Xem trước'}</Button>
        {view?.edits.length ? <Button size="sm" disabled={!!busy} onClick={() => call('write', '/api/profile-sheet/write', 'POST', { revision: view.revision }, (j) => { setView(null); setMsg({ t: `Đã ghi ${j.written} ô.` }); })}>{busy === 'write' ? 'Đang ghi…' : `Ghi ${view.edits.length} ô`}</Button> : null}
      </div>
      {msg ? <div role="status" className={`mt-3 rounded-lg border p-2.5 text-sm ${msg.bad ? 'border-red-200 bg-red-50 text-red-800' : 'border-emerald-200 bg-emerald-50 text-emerald-900'}`}>{msg.t}</div> : null}
      {view ? (
        <div className="mt-3 text-sm">
          <p className="m-0 mb-1 font-semibold">Khớp {view.matched} học viên · {view.edits.length ? `sẽ ghi ${view.edits.length} ô` : 'không có gì cần ghi'}</p>
          {view.edits.length ? <ul className="m-0 max-h-64 list-none overflow-auto rounded-lg border border-slate-200 p-2">{view.edits.map((e, i) => <li key={i}>Dòng {e.row} · {e.student} · {e.field}: {e.old ? `${e.old} → ` : ''}<strong>{e.value || '(xoá)'}</strong></li>)}</ul> : null}
          {view.issues.length ? <><p className="mb-1 mt-3 font-semibold text-amber-800">Cần xem lại ({view.issues.length})</p><ul className="m-0 max-h-48 list-disc overflow-auto pl-5 text-amber-900">{view.issues.map((t, i) => <li key={i}>{t}</li>)}</ul></> : null}
        </div>
      ) : null}
    </Card>
  );
}
