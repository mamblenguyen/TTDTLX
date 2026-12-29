'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/Button';

/** Khi chuyển sang chạy thật: bỏ qua mọi việc báo Zalo tạo trước một ngày (hoặc trước bây giờ) để không gửi dồn tin cũ. Chỉ quản trị thấy. */
export function BoQuaTruoc() {
  const router = useRouter(), [ngay, setNgay] = useState(''), [msg, setMsg] = useState(''), [busy, setBusy] = useState(false);
  async function run() {
    const nhan = ngay ? `trước ngày ${ngay.split('-').reverse().join('/')}` : 'trước thời điểm này';
    if (!window.confirm(`Bỏ qua TẤT CẢ việc báo Zalo đang chờ và việc gửi ngay chưa gửi, tạo ${nhan}? Không hoàn tác được.`)) return;
    setBusy(true); setMsg('');
    try {
      const r = await fetch('/api/test-env/bo-qua-truoc', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ truoc: ngay }) }), j = await r.json().catch(() => ({}));
      setMsg(r.ok ? j.message : j.message || 'Chưa thực hiện được.'); if (r.ok) router.refresh();
    } finally { setBusy(false); }
  }
  return (
    <details className="mb-4 rounded-xl border border-slate-200 bg-white p-3 text-[13px]">
      <summary className="cursor-pointer font-bold text-slate-700">Bỏ qua tất cả việc tạo trước một ngày (dùng khi chuyển sang chạy thật)</summary>
      <p className="mb-2 mt-2 text-xs text-slate-600">Tắt môi trường thử thì hệ thống tự bỏ qua mọi việc đang chờ; thêm mã vào danh sách hồ sơ thử thì chỉ bỏ qua việc đang chờ của các mã vừa thêm. Nút này để làm tay khi cần: việc tạo trước mốc chuyển sang &quot;Bỏ qua&quot; và không đưa cho n8n; việc tạo sau mốc không bị ảnh hưởng.</p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-xs font-bold text-slate-700">Trước ngày (để trống = ngay bây giờ)<input type="date" value={ngay} onChange={(e) => setNgay(e.target.value)} className="mt-1 block min-h-[38px] rounded-lg border border-slate-300 px-2 text-sm font-normal" /></label>
        <Button size="sm" variant="danger" disabled={busy} onClick={run}>Bỏ qua các việc này</Button>
      </div>
      {msg ? <p role="status" className="mb-0 mt-1 text-xs text-slate-600">{msg}</p> : null}
    </details>
  );
}
