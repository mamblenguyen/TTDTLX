'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';

interface Item { id: number; name: string; code: string; owner: string; issues: string[]; thieu?: string[]; daBao: boolean }
interface Preview { today: string; enabled: boolean; chiHoSo?: string; total: number; items: Item[] }

/** Xem trước (chỉ đọc, không gửi gì): học viên đang chậm tiến độ theo các ngưỡng ĐÃ LƯU. Dùng trước khi bật cảnh báo. */
export function ProgressAlertPreview() {
  const [data, setData] = useState<Preview | null>(null), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  async function load() {
    setBusy(true); setErr('');
    const r = await fetch('/api/notify-schedule/progress-preview', { cache: 'no-store' });
    setBusy(false);
    if (!r.ok) { setErr('Chưa xem trước được. Hãy lưu lịch gửi rồi thử lại.'); return; }
    setData(await r.json());
  }
  return (
    <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="secondary" onClick={load} disabled={busy}>{busy ? 'Đang kiểm tra…' : 'Xem trước học viên đang chậm tiến độ'}</Button>
        <span className="text-xs text-slate-500">Chỉ xem, không gửi tin. Tính theo các ngưỡng đã lưu (bấm "Lưu lịch gửi" trước nếu vừa đổi).</span>
      </div>
      {err ? <p role="alert" className="mb-0 mt-2 text-red-700">{err}</p> : null}
      {data ? (
        <div className="mt-2">
          <p className="my-1 font-semibold">{data.total} học viên đang chậm tiến độ (ngày {data.today.split('-').reverse().join('/')}){data.enabled ? '' : ' · cảnh báo đang TẮT, chưa gửi tin nào'}{data.chiHoSo ? ` · chỉ áp cho hồ sơ: ${data.chiHoSo}` : ''}</p>
          {data.items.length ? <ul className="m-0 max-h-72 list-none space-y-1 overflow-auto p-0">{data.items.map((x) => (
            <li key={x.id} className="rounded border border-slate-200 bg-white px-2 py-1.5"><strong>{x.name}</strong>{x.code ? <span className="text-slate-500"> ({x.code})</span> : null}{x.daBao ? <span className="ml-1 rounded bg-emerald-100 px-1.5 text-xs text-emerald-800">đã báo trong đợt này</span> : null}
              <div className="text-[13px] text-slate-700">{x.issues.join('; ')}</div>{x.thieu?.length ? <div className="text-xs text-slate-600">Còn thiếu: {x.thieu.slice(0, 6).join('; ')}</div> : null}<div className="text-xs text-slate-500">Phụ trách: {x.owner || 'chưa có (báo quản trị)'}</div></li>))}</ul> : null}
        </div>
      ) : null}
    </div>
  );
}
