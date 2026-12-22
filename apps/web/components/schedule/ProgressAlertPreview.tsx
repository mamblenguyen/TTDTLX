'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';

interface Item { id: number; name: string; code: string; owner: string; issues: string[]; thieu?: string[]; daBao: boolean }
interface Preview { today: string; enabled: boolean; chiHoSo?: string; total: number; items: Item[] }

/** Xem trước (chỉ đọc, không gửi gì): học viên đang chậm tiến độ theo các ngưỡng ĐÃ LƯU. Dùng trước khi bật cảnh báo. */
export function ProgressAlertPreview({ chiHoSo = '' }: { chiHoSo?: string }) {
  const [data, setData] = useState<Preview | null>(null), [busy, setBusy] = useState(false), [err, setErr] = useState(''), [ask, setAsk] = useState(false), [sent, setSent] = useState<string[]>([]);
  const locked = !chiHoSo.trim();
  async function sendTest() {
    setBusy(true); setErr(''); setSent([]); setAsk(false);
    const r = await fetch('/api/notify-schedule/progress-test', { method: 'POST' }), j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setErr(j.message || 'Chưa gửi thử được.'); return; }
    setSent((j.ket_qua as { hv_id: string; hoc_vien: string; nguoi_phu_trach: string }[]).map((x) => `Hồ sơ ${x.hv_id}: học viên ${x.hoc_vien}; người phụ trách ${x.nguoi_phu_trach}`).concat(`Mã nguồn: ${j.ma_nguon}`));
  }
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
      <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-slate-200 pt-2">
        {ask ? <><span className="text-[13px]">Gửi thử THẬT cho hồ sơ <strong>{chiHoSo}</strong> (học viên và người phụ trách sẽ nhận tin)?</span><Button type="button" size="sm" onClick={sendTest} disabled={busy}>Xác nhận gửi thử</Button><Button type="button" size="sm" variant="secondary" onClick={() => setAsk(false)}>Hủy</Button></>
          : <Button type="button" size="sm" variant="secondary" onClick={() => setAsk(true)} disabled={busy || locked}>Gửi thử cảnh báo tiến độ</Button>}
        <span className="text-xs text-slate-500">{locked ? 'Cần điền và lưu "Chỉ áp cho hồ sơ" mới gửi thử được (không bao giờ gửi thử cho mọi học viên). ' : ''}Tạo ngay một tin thử cho đúng các hồ sơ đã lưu ở ô đó (tối đa 3), bỏ qua tiêu chí; không ảnh hưởng chống báo trùng.</span>
      </div>
      {sent.length ? <ul role="status" className="mb-0 mt-2 list-none space-y-0.5 rounded border border-emerald-200 bg-emerald-50 p-2 text-[13px] text-emerald-900">{sent.map((x) => <li key={x}>{x}</li>)}</ul> : null}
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
