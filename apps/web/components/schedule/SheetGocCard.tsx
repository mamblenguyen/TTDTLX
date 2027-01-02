'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';

interface Report { at: string; busy: number; leave: number; cars: number; missingTabs: string[]; unreadDays: string[]; unknownTeachers: string[]; teachersNotOnSheet: string[]; unknownCars: string[]; clashes: string[]; sample: string[] }
interface Status { enabled: boolean; spreadsheetId: string; error: string; readAt: string; last: Report | null }

/** Đối chiếu lịch làm việc chung trên Google Sheet trước khi mời học viên chọn giờ. Chỉ đọc, không ghi sheet. */
export function SheetGocCard() {
  const [st, setSt] = useState<Status | null>(null), [id, setId] = useState(''), [rep, setRep] = useState<Report | null>(null), [busy, setBusy] = useState(''), [msg, setMsg] = useState<{ t: string; bad?: boolean } | null>(null);
  const load = useCallback(async () => { const r = await fetch('/api/sheet-goc', { cache: 'no-store' }); if (!r.ok) return; const j: Status = await r.json(); setSt(j); setId(j.spreadsheetId); setRep(j.last); }, []);
  useEffect(() => { void load(); }, [load]);
  async function call(key: string, path: string, method: string, body: object) {
    setBusy(key); setMsg(null);
    const r = await fetch(`/api/sheet-goc${path}`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), j = await r.json().catch(() => ({}));
    setBusy(''); if (!r.ok) { setMsg({ t: j.message || 'Chưa thực hiện được.', bad: true }); return null; } return j;
  }
  const preview = async () => { const j = await call('xem', '/xem-thu', 'POST', { spreadsheetId: id }); if (j) { setRep(j); setMsg({ t: 'Đọc được. Xem kết quả bên dưới rồi hãy bật.' }); } };
  const toggle = async (enabled: boolean) => { const j = await call('luu', '', 'PUT', { enabled, spreadsheetId: id }); if (j) { setSt(j); setRep(j.last); setMsg({ t: enabled ? 'Đã bật. Học viên chỉ thấy giờ mà thầy và xe còn trống trên cả hai lịch.' : 'Đã tắt.' }); } };
  if (!st) return null;
  const list = (title: string, xs: string[], note: string) => xs.length ? <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-amber-900"><strong>{title} ({xs.length})</strong><p className="m-0">{note}</p><p className="m-0 mt-1 break-words">{xs.slice(0, 40).join(' · ')}</p></div> : null;
  return (
    <Card className="mt-4">
      <h2 className="mb-1 mt-0 text-[17px] font-bold text-slate-800">Tránh trùng với lịch làm việc chung <span className={`ml-1 rounded-full px-2 py-0.5 text-xs ${st.enabled ? 'bg-emerald-100 text-emerald-900' : 'bg-slate-100 text-slate-600'}`}>{st.enabled ? 'Đang bật' : 'Đang tắt'}</span></h2>
      <p className="mb-3 mt-0 text-[13px] text-slate-600">Trước khi cho học viên chọn giờ, hệ thống xem thầy và xe đã có lịch trên Google Sheet chưa. Giờ đã có lịch thì học viên không thấy. Phần này <strong>chỉ đọc</strong>, không ghi hay sửa gì trên sheet.</p>
      <label className="mb-3 block text-[13px] font-bold text-slate-700">Đường dẫn Google Sheet lịch làm việc chung<input value={id} onChange={(e) => setId(e.target.value)} disabled={st.enabled} placeholder="https://docs.google.com/spreadsheets/d/…" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal disabled:bg-slate-100" /></label>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={preview} disabled={!!busy || !id.trim()}>{busy === 'xem' ? 'Đang đọc…' : 'Đọc thử'}</Button>
        <Button size="sm" variant={st.enabled ? 'secondary' : undefined} onClick={() => toggle(!st.enabled)} disabled={!!busy || !id.trim()}>{busy === 'luu' ? 'Đang lưu…' : st.enabled ? 'Tắt' : 'Bật'}</Button>
      </div>
      {st.error ? <div role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 p-2.5 text-sm text-red-800">Lần đọc gần nhất bị lỗi: {st.error}. Nếu quá 10 phút không đọc được, học viên tạm thời chưa chọn được giờ.</div> : null}
      {msg ? <div role="status" className={`mt-3 rounded-lg border p-2.5 text-sm ${msg.bad ? 'border-red-200 bg-red-50 text-red-800' : 'border-emerald-200 bg-emerald-50 text-emerald-900'}`}>{msg.t}</div> : null}
      {rep ? <div className="mt-3 text-[13px] text-slate-700">
        <p className="m-0">Đọc lúc {new Date(rep.at).toLocaleString('vi-VN')}: <strong>{rep.busy}</strong> khung thầy bận, <strong>{rep.leave}</strong> khung nghỉ, <strong>{rep.cars}</strong> ô ghi xe.</p>
        {list('Buổi trong hệ thống trùng với sheet', rep.clashes, 'Cần người sắp lịch xem và chỉnh lại. Hệ thống không tự đổi.')}
        {list('Ngày chưa đọc được', rep.unreadDays, 'Học viên không chọn được những ngày này.')}
        {list('Tháng chưa có trên sheet', rep.missingTabs, 'Hệ thống coi như tháng đó sheet chưa xếp gì.')}
        {list('Thầy trên sheet không có trong hệ thống', rep.unknownTeachers, 'Tên cột cần giống họ tên thầy trong hệ thống.')}
        {list('Thầy trong hệ thống không có cột trên sheet', rep.teachersNotOnSheet, 'Các thầy này chỉ được kiểm tra theo lịch trong hệ thống.')}
        {list('Chữ ghi xe chưa nhận ra', rep.unknownCars, 'Những xe này không kiểm tra trùng được.')}
      </div> : null}
    </Card>
  );
}
