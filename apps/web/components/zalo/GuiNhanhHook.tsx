'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/Button';

/** Ô nhập địa chỉ webhook n8n cho nút "Gửi ngay" (chỉ quản trị thấy). Khóa x-schedule-key không nhập ở đây. */
export function GuiNhanhHook({ daNhap }: { daNhap: boolean }) {
  const router = useRouter(), [hook, setHook] = useState(''), [msg, setMsg] = useState('');
  useEffect(() => { void fetch('/api/n8n-rules', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((j) => j && setHook(j.guiNhanhWebhook ?? '')).catch(() => undefined); }, []);
  async function save() {
    setMsg('');
    const r = await fetch('/api/n8n-rules', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ guiNhanhWebhook: hook }) }), j = await r.json().catch(() => ({}));
    setMsg(r.ok ? (hook ? 'Đã lưu. Nút "Gửi ngay" đã dùng được.' : 'Đã xóa địa chỉ. Nút "Gửi ngay" tạm ẩn.') : j.message || 'Chưa lưu được.'); if (r.ok) router.refresh();
  }
  return (
    <details className="mb-4 rounded-xl border border-slate-200 bg-white p-3 text-[13px]">
      <summary className="cursor-pointer font-bold text-slate-700">Webhook n8n cho nút &quot;Gửi ngay&quot; {daNhap ? '(đã nhập)' : '(chưa nhập: nút Gửi ngay đang ẩn)'}</summary>
      <p className="mb-2 mt-2 text-xs text-slate-600">Bấm &quot;Gửi ngay&quot; trên thẻ sẽ gọi địa chỉ này (kèm khóa n8n như các API khác); n8n gửi tin qua OA hoặc ZBS rồi trả kết quả. Để trống nếu chưa dựng workflow.</p>
      <div className="flex flex-wrap items-end gap-2"><input type="url" value={hook} onChange={(e) => setHook(e.target.value)} placeholder="https://…/webhook/bao-zalo-gui-nhanh" className="min-h-[38px] min-w-[320px] flex-1 rounded-lg border border-slate-300 px-3 text-sm" /><Button size="sm" onClick={save}>Lưu</Button></div>
      {msg ? <p className="mb-0 mt-1 text-xs text-slate-600">{msg}</p> : null}
    </details>
  );
}
