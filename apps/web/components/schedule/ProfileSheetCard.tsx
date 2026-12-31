'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';

interface Edit { row: number; student: string; field: string; old: string; value: string }
interface View { revision: string; matched: number; edits: Edit[]; issues: string[]; written?: number }
const COLUMNS: [string, string][] = [['row', 'Tự thêm dòng học viên mới (trừ hạng A, A1), ghi MÃ HV và điền SĐT còn trống'], ['lt', 'Ngày lý thuyết (LT B1–B6)'], ['san', 'Ngày sân thô (B1–B6)'], ['dat', 'Các phiên DAT (Km, ngày)'], ['gio', 'Giờ DAT (tổng / đêm / số tự động)'], ['done', 'Tab ĐỦ DAT (thêm học viên đã đủ)'], ['hp', 'Học phí (HP L1–L3)'], ['hang', 'HẠNG'], ['mode', 'HÌNH THỨC LT'], ['status', 'TRẠNG THÁI']];
const input = 'min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm';

/** Cài đặt → Sân thô: ghi một chiều sang sheet "DANH SÁCH HỒ SƠ" (xem trước rồi mới ghi; không chạy tự động). */
export function ProfileSheetCard() {
  const [id, setId] = useState<string | null>(null), [busy, setBusy] = useState(''), [view, setView] = useState<View | null>(null), [cols, setCols] = useState<string[]>([]), [auto, setAuto] = useState(false), [cot, setCot] = useState(false), [last, setLast] = useState<{ at: string; ok: boolean; written: number; error: string } | null>(null), [msg, setMsg] = useState<{ t: string; bad?: boolean } | null>(null);
  const load = useCallback(async () => { const r = await fetch('/api/profile-sheet', { cache: 'no-store' }); if (r.ok) { const j = await r.json(); setId(j.spreadsheetId ?? ''); setCols(j.columns ?? []); setAuto(!!j.auto); setCot(!!j.taoCotMa); setLast(j.last ?? null); } }, []);
  useEffect(() => { void load(); }, [load]);
  async function call(what: string, path: string, method: string, body: unknown, done: (j: any) => void) {
    setBusy(what); setMsg(null);
    const r = await fetch(path, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) }), j = await r.json().catch(() => ({}));
    setBusy('');
    if (!r.ok) { setMsg({ t: j.message || 'Không thực hiện được.', bad: true }); return; }
    done(j);
  }
  const save = (then: () => void) => call('save', '/api/profile-sheet', 'PUT', { spreadsheetId: id, columns: cols, auto, taoCotMa: cot }, (j) => { setId(j.spreadsheetId); setCols(j.columns); setAuto(!!j.auto); setCot(!!j.taoCotMa); then(); });
  if (id === null) return null;
  return (
    <Card className="mt-4">
      <h2 className="mb-1 mt-0 text-[17px] font-bold text-slate-800">Ghi sang sheet Danh sách hồ sơ</h2>
      <p className="mb-3 mt-0 text-[13px] text-slate-500">Điền ngày lý thuyết, sân thô, các phiên DAT, giờ DAT và tab ĐỦ DAT cho học viên đã có dòng trên sheet (khớp theo mã HV, số điện thoại, CCCD, hoặc họ tên và năm sinh). Chỉ điền ô trống và sửa ô do hệ thống từng ghi; không đụng ô người hoặc n8n đã nhập. Bật "Tự thêm dòng" thì mọi hồ sơ mới khác hạng A, A1 có dòng trên sheet, kể cả khi chưa có số điện thoại, tính từ mốc "Chỉ gửi cho học viên nhập từ ngày" (để trống mốc thì thêm tất cả); không thêm hồ sơ thử, bảo lưu, nghỉ, lưu trữ.</p>
      <label className="block text-[13px] font-bold text-slate-700">Đường dẫn hoặc ID Google Sheet
        <input value={id} onChange={(e) => { setId(e.target.value); setCot(false); setView(null); }} className={`${input} mt-1 font-normal`} />
      </label>
      <fieldset className="mt-3 border-0 p-0">
        <legend className="mb-1 text-[13px] font-bold text-slate-700">Cột hệ thống được ghi</legend>
        <div className="grid gap-1.5 sm:grid-cols-2">
          {COLUMNS.map(([k, l]) => <label key={k} className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-brand" checked={cols.includes(k)} onChange={(e) => { setCols(e.target.checked ? [...cols, k] : cols.filter((x) => x !== k)); setView(null); }} />{l}</label>)}
        </div>
        <p className="mb-0 mt-1 text-xs text-slate-500">Bỏ tick thì hệ thống không đụng tới cột đó (ô đã ghi trước vẫn giữ nguyên).</p>
      </fieldset>
      <label className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-brand" checked={cot} onChange={(e) => { setCot(e.target.checked); setView(null); }} />Cho phép tạo cột MÃ HV trên sheet này nếu sheet chưa có (không tick thì chỉ báo thiếu cột; đổi sang sheet khác phải tick lại)</label>
      <label className="mt-3 flex items-center gap-2 text-sm font-bold text-slate-700"><input type="checkbox" className="size-4 accent-brand" checked={auto} onChange={(e) => setAuto(e.target.checked)} />Tự ghi, không cần duyệt (khi lịch đổi và mỗi 2 phút) — bấm Lưu để áp dụng</label>
      {last ? <p className={`mb-0 mt-1 text-xs ${last.ok ? 'text-slate-500' : 'text-red-700'}`}>Lần tự ghi gần nhất {new Date(last.at).toLocaleString('vi-VN')}: {last.ok ? `đã ghi ${last.written} ô` : last.error}</p> : null}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => save(() => setMsg({ t: 'Đã lưu.' }))}>Lưu</Button>
        <Button size="sm" disabled={!!busy || !id} onClick={() => save(() => call('preview', '/api/profile-sheet/preview', 'POST', {}, setView))}>{busy === 'preview' ? 'Đang đọc…' : 'Xem trước'}</Button>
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
