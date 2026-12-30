'use client';

import { useCallback, useEffect, useState } from 'react';
import { Card } from '@/components/ui/Card';
import { adminUrl } from '@/lib/urls';

interface Data { tong_hoc_vien: number; ho_so_thu_bo_ra: number; da_nhan_tin: number; da_quan_tam: number; da_bo_quan_tam: number; chua_quan_tam: number; ty_le: number | null; moi_theo_ngay: { ngay: string; so: number }[] }
const dmy = (d: string) => d.split('-').reverse().join('/');
const dauThang = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 8) + '01';
const input = 'min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal';

/** Cài đặt → n8n → Tình trạng: bao nhiêu học viên đã quan tâm Zalo OA, lọc theo ngày nhập hồ sơ. */
export function ZaloOaStatsCard() {
  const [tu, setTu] = useState(dauThang()), [den, setDen] = useState(''), [d, setD] = useState<Data | null>(null), [err, setErr] = useState('');
  const load = useCallback(async (a: string, b: string) => {
    setErr('');
    const r = await fetch(`/api/zalo-oa/thong-ke?tu=${encodeURIComponent(a)}&den=${encodeURIComponent(b)}`, { cache: 'no-store' }).catch(() => null), j = await r?.json().catch(() => ({}));
    if (!r?.ok) { setD(null); setErr(j?.message || 'Chưa tải được thống kê. Thử lại nhé.'); return; }
    setD(j);
  }, []);
  useEffect(() => { void load(tu, den); }, [load, tu, den]);
  const so = (k: string, v: string | number, hint: string, loc?: string) => (
    <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-3"><small className="block text-[12.5px] text-slate-500">{k}</small><b className="block text-lg tabular-nums text-slate-800">{v}</b><span className="text-xs text-slate-500">{hint}</span>{loc ? <a className="block text-xs font-semibold text-brand hover:underline" href={adminUrl('hoc-vien', { zalo: loc })}>Xem danh sách (mọi ngày nhập)</a> : null}</div>);
  return (
    <Card className="mt-4">
      <h2 className="mb-1 mt-0 text-[17px] font-bold text-slate-800">Quan tâm Zalo OA</h2>
      <p className="mb-3 mt-0 text-[13px] text-slate-500">Tính theo học viên nhập hồ sơ trong khoảng ngày dưới đây. Không tính hạng A, A1, hồ sơ lưu trữ và hồ sơ đánh dấu thử. n8n cập nhật trạng thái khoảng 5 phút một lần, từ 6h đến 22h.</p>
      <div className="mb-3 flex flex-wrap items-center gap-3 text-[13px] font-bold text-slate-700">
        <label className="flex items-center gap-2">Nhập hồ sơ từ ngày<input type="date" value={tu} max={den || undefined} onChange={(e) => setTu(e.target.value)} className={input} /></label>
        <label className="flex items-center gap-2">đến ngày<input type="date" value={den} min={tu || undefined} onChange={(e) => setDen(e.target.value)} className={input} /></label>
      </div>
      {err ? <div role="alert" className="mb-3 rounded-lg border border-red-200 bg-red-50 p-2.5 text-sm text-red-800">{err}</div> : null}
      {d ? (<>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,160px),1fr))] gap-3">
          {so('Học viên trong khoảng', d.tong_hoc_vien, d.ho_so_thu_bo_ra ? `đã bỏ ra ${d.ho_so_thu_bo_ra} hồ sơ thử` : '')}
          {so('Đã nhận tin', d.da_nhan_tin, 'n8n gửi được ít nhất một tin')}
          {so('Đã quan tâm OA', d.da_quan_tam, '', 'quan_tam')}
          {so('Đã bỏ quan tâm', d.da_bo_quan_tam, '', 'bo')}
          {so('Chưa quan tâm', d.chua_quan_tam, 'hoặc chưa gắn Zalo', 'chua')}
          {so('Tỷ lệ quan tâm', d.ty_le === null ? '—' : `${d.ty_le.toLocaleString('vi-VN')}%`, 'đã quan tâm / đã nhận tin')}
        </div>
        <h3 className="mb-1 mt-4 text-sm font-bold text-slate-800">Quan tâm mới theo ngày</h3>
        {d.moi_theo_ngay.length ? (
          <table className="border-collapse text-left text-[13px]"><thead><tr className="border-b border-slate-200 text-slate-600"><th className="py-1.5 pr-6">Ngày</th><th className="py-1.5 text-right">Số học viên</th></tr></thead>
            <tbody>{d.moi_theo_ngay.map((x) => <tr key={x.ngay} className="border-b border-slate-100"><td className="py-1.5 pr-6 tabular-nums">{dmy(x.ngay)}</td><td className="py-1.5 text-right font-semibold tabular-nums">{x.so}</td></tr>)}</tbody></table>
        ) : <p className="m-0 text-[13px] text-slate-500">Chưa có lượt quan tâm nào được ghi giờ trong nhóm này.</p>}
      </>) : null}
    </Card>
  );
}
