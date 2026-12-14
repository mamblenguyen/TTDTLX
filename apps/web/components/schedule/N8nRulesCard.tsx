'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';

interface Rules { remindEveryDays: number; sanThoAfterTheoryDays: number; treoGioAfterSanThoDays: number; maxReminders: number; docWarnDays: number }
const FIELDS: { k: keyof Rules; label: string; hint: string; min: number; max: number }[] = [
  { k: 'sanThoAfterTheoryDays', label: 'Mời sân thô sau buổi lý thuyết đầu (ngày)', hint: 'Nên bằng số ngày "Tự mở học sân thô" ở Lịch lý thuyết, nếu không link còn đóng thì chưa có việc mời.', min: 0, max: 120 },
  { k: 'remindEveryDays', label: 'Nhắc lại sau (ngày)', hint: 'Tính từ lần gửi thành công gần nhất.', min: 1, max: 60 },
  { k: 'maxReminders', label: 'Số lần nhắc tối đa mỗi loại tin', hint: 'Đủ số lần thì dừng nhắc loại tin đó cho học viên.', min: 1, max: 20 },
  { k: 'treoGioAfterSanThoDays', label: 'Hỏi treo giờ sau khi đủ sân thô (ngày)', hint: '', min: 0, max: 120 },
  { k: 'docWarnDays', label: 'Báo giấy tờ sắp hết hạn trước (ngày)', hint: 'Báo nhóm quản lý một lần cho mỗi giấy tờ.', min: 1, max: 180 },
];
const input = 'min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm';

/** Cài đặt → Sân thô: các mốc ngày hệ thống dùng khi tạo danh sách việc nhắn cho n8n (API viec-can-nhan). Chỉ quản trị. */
export function N8nRulesCard() {
  const [v, setV] = useState<Record<string, string> | null>(null), [busy, setBusy] = useState(false), [msg, setMsg] = useState<{ t: string; bad?: boolean } | null>(null);
  const load = useCallback(async () => { const r = await fetch('/api/n8n-rules', { cache: 'no-store' }); if (!r.ok) return; const j: Rules = await r.json(); setV(Object.fromEntries(FIELDS.map((f) => [f.k, String(j[f.k])]))); }, []);
  useEffect(() => { void load(); }, [load]);
  async function save() {
    setBusy(true); setMsg(null);
    const r = await fetch('/api/n8n-rules', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(Object.fromEntries(FIELDS.map((f) => [f.k, v?.[f.k] ?? '']))) }), j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setMsg({ t: j.message || 'Chưa lưu được.', bad: true }); return; }
    setV(Object.fromEntries(FIELDS.map((f) => [f.k, String(j[f.k])]))); setMsg({ t: 'Đã lưu. Giá trị ngoài khoảng cho phép được đưa về mặc định.' });
  }
  if (!v) return null;
  return (
    <Card className="mt-4">
      <h2 className="mb-1 mt-0 text-[17px] font-bold text-slate-800">Mốc nhắc việc cho n8n</h2>
      <p className="mb-3 mt-0 text-[13px] text-slate-500">n8n mỗi sáng hỏi hệ thống danh sách tin cần nhắn học viên (mời lý thuyết, mời sân thô, hỏi treo giờ) và nhóm quản lý (giấy tờ sắp hết hạn). Các mốc dưới đây quyết định khi nào một tin được đưa vào danh sách.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {FIELDS.map((f) => (
          <label key={f.k} className="block text-[13px] font-bold text-slate-700">{f.label}
            <input type="number" inputMode="numeric" min={f.min} max={f.max} value={v[f.k]} onChange={(e) => setV({ ...v, [f.k]: e.target.value })} className={`${input} mt-1 font-normal`} />
            {f.hint ? <span className="mt-0.5 block text-xs font-normal text-slate-500">{f.hint}</span> : null}
          </label>
        ))}
      </div>
      <div className="mt-3"><Button size="sm" onClick={save} disabled={busy}>{busy ? 'Đang lưu…' : 'Lưu'}</Button></div>
      {msg ? <div role="status" className={`mt-3 rounded-lg border p-2.5 text-sm ${msg.bad ? 'border-red-200 bg-red-50 text-red-800' : 'border-emerald-200 bg-emerald-50 text-emerald-900'}`}>{msg.t}</div> : null}
    </Card>
  );
}
