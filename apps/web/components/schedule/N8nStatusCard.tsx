'use client';

import { useCallback, useEffect, useState } from 'react';
import { Card } from '@/components/ui/Card';

type Row = { ten: string; ma_ho_so: string; sdt: string; ghi_chu: string };
type Loai = { ma: string; ten: string; tat: boolean; dem: Record<string, number>; ds: Record<string, Row[]> };
const COLS: [string, string][] = [['da_oa', 'Đã gửi OA'], ['da_zbs', 'Đã gửi ZBS (tính phí)'], ['gui_tay', 'Gửi tay / nhóm'], ['bo_qua', 'Bỏ qua'], ['loi', 'Lỗi'], ['cho_gui', 'Đang chờ n8n']];
const today = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);

/** Cài đặt → n8n: tình trạng tin theo ngày. Bấm một con số để xem học viên (nhân viên gửi tay khi cần). */
export function N8nStatusCard() {
  const [ngay, setNgay] = useState(today()), [data, setData] = useState<{ tu_huy_doi?: { huy: number; doi: number }; tong_zbs: number; don_gia_zbs: number; tong_tien_zbs: number; loai: Loai[] } | null>(null), [pick, setPick] = useState<{ ma: string; tt: string } | null>(null), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const load = useCallback(async (d: string) => {
    setBusy(true); setErr(''); setPick(null);
    const r = await fetch(`/api/n8n-tinh-trang?ngay=${encodeURIComponent(d)}`, { cache: 'no-store' }), j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setErr(j.message || 'Chưa xem được tình trạng.'); return; }
    setData(j);
  }, []);
  useEffect(() => { void load(ngay); }, [load, ngay]);
  const sel = pick && data ? data.loai.find((l) => l.ma === pick.ma) : null, rows = sel && pick ? sel.ds[pick.tt] ?? [] : [];
  return (
    <Card className="mt-4">
      <h2 className="mb-1 mt-0 text-[17px] font-bold text-slate-800">Tình trạng tin theo ngày</h2>
      <p className="mb-3 mt-0 text-[13px] text-slate-500">Mỗi loại tin: số việc theo trạng thái. Bấm vào con số để xem học viên. "Đang chờ n8n" là việc hệ thống đã tạo mà n8n chưa báo kết quả (kể cả học viên chưa nhận được tin). "Lỗi" là lần n8n báo gửi không được, bấm vào để xem lý do; n8n sẽ thử lại ở lượt sau. Loại đang tắt hiện nhãn "Đang tắt".</p>
      <label className="mb-3 flex w-fit items-center gap-2 text-[13px] font-bold text-slate-700">Ngày
        <input type="date" value={ngay} onChange={(e) => e.target.value && setNgay(e.target.value)} className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal" /></label>
      {err ? <div role="alert" className="mb-3 rounded-lg border border-red-200 bg-red-50 p-2.5 text-sm text-red-800">{err}</div> : null}
      {data ? (
        <>
          <p className="mb-2 mt-0 text-sm font-semibold text-slate-700">Tin ZBS tốn phí trong ngày: {data.tong_zbs} (ước tính {data.tong_tien_zbs.toLocaleString('vi-VN')} đ, đơn giá {data.don_gia_zbs} đ/tin){busy ? ' (đang tải…)' : ''}</p>
          {data.tu_huy_doi ? <p className="mb-2 mt-0 text-sm text-slate-700">Học viên tự hủy / tự đổi buổi qua Zalo trong ngày: <strong>{data.tu_huy_doi.huy}</strong> hủy, <strong>{data.tu_huy_doi.doi}</strong> đổi.</p> : null}
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-[13px]">
              <thead><tr className="border-b border-slate-200 text-slate-600"><th className="py-1.5 pr-3">Loại tin</th>{COLS.map(([k, l]) => <th key={k} className="px-2 py-1.5 text-center">{l}</th>)}</tr></thead>
              <tbody>{data.loai.map((l) => (
                <tr key={l.ma} className="border-b border-slate-100">
                  <td className="py-1.5 pr-3 font-semibold text-slate-800">{l.ten}{l.tat ? <span className="ml-2 rounded bg-slate-200 px-1.5 py-0.5 text-[11px] font-bold text-slate-700">Đang tắt</span> : null}</td>
                  {COLS.map(([k]) => <td key={k} className="px-2 py-1.5 text-center">{l.dem[k] ? <button type="button" onClick={() => setPick({ ma: l.ma, tt: k })} className={`min-w-[32px] rounded-md border px-2 py-0.5 font-bold ${pick?.ma === l.ma && pick.tt === k ? 'border-brand bg-brand/10 text-brand' : 'border-slate-300 bg-white text-slate-800'}`}>{l.dem[k]}</button> : <span className="text-slate-400">0</span>}</td>)}
                </tr>
              ))}</tbody>
            </table>
          </div>
          {sel && pick ? (
            <div className="mt-3 rounded-lg border border-slate-200 p-3">
              <div className="mb-2 text-[13px] font-bold text-slate-700">{sel.ten} · {COLS.find(([k]) => k === pick.tt)?.[1]} ({rows.length}{(sel.dem[pick.tt] ?? 0) > rows.length ? ` / ${sel.dem[pick.tt]}` : ''})</div>
              <ul className="m-0 grid list-none gap-1 p-0 text-sm sm:grid-cols-2">{rows.map((r, i) => <li key={i} className="flex flex-wrap gap-x-2"><span className="font-semibold text-slate-800">{r.ten || '(nhóm)'}</span><span className="text-slate-500">{r.ma_ho_so}</span><span className="text-slate-500">{r.sdt}</span>{r.ghi_chu ? <span className="text-amber-700">{r.ghi_chu}</span> : null}</li>)}</ul>
            </div>
          ) : null}
        </>
      ) : null}
    </Card>
  );
}
