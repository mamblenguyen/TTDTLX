'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';

type Loai = { ma: string; ten: string; so_viec: number; so_hoc_vien: number; kenh_gui: string; uoc_tinh_zbs_toi_da: number };
type Pv = { ngay: string; che_do_thu_dang_bat: boolean; tong_viec: number; tong_hoc_vien: number; uoc_tinh_zbs_toi_da: number; loai_tat: string[]; loai: Loai[]; dang_giu?: number; giu_toi_da_ngay?: number; chi_tiet?: { hv_id: string; ho_ten: string; ten_loai: string; ma_viec: string; trang_thai: string; ghi_chu: string }[] };
const KENH: Record<string, string> = { oa_zbs: 'OA + ZBS', chi_oa: 'Chỉ OA', chi_oa_bo_qua: 'Chỉ OA, bỏ qua', '': 'Nhóm nhân viên' };

/** Cài đặt → n8n → Tình trạng: xem trước số việc nếu tắt môi trường thử ngay hôm nay. Chỉ đọc, không gửi và không ghi gì. */
export function N8nPreviewCard() {
  const [pv, setPv] = useState<Pv | null>(null), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  async function run() {
    setBusy(true); setErr('');
    const r = await fetch('/api/n8n-tinh-trang/xem-truoc', { cache: 'no-store' }), j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setErr(j.message || 'Chưa xem trước được.'); return; }
    setPv(j);
  }
  return (
    <Card className="mt-4">
      <h2 className="mb-1 mt-0 text-[17px] font-bold text-slate-800">Xem trước khi chạy thật</h2>
      <p className="mb-3 mt-0 text-[13px] text-slate-500">Đếm số việc n8n sẽ nhận hôm nay nếu tắt Môi trường thử, theo công tắc và kênh đang lưu. Chỉ xem số lượng: không gửi tin, không ghi dữ liệu. Tiền ZBS là mức tối đa (giả sử mọi việc đặt "OA + ZBS" đều không gửi được qua OA).</p>
      <Button size="sm" onClick={run} disabled={busy}>{busy ? 'Đang đếm…' : 'Xem trước hôm nay'}</Button>
      {err ? <div role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 p-2.5 text-sm text-red-800">{err}</div> : null}
      {pv ? (
        <div className="mt-3">
          <p className="mb-2 mt-0 text-sm font-semibold text-slate-700">Ngày {pv.ngay}: {pv.tong_viec} việc cho {pv.tong_hoc_vien} học viên · ZBS tối đa {pv.uoc_tinh_zbs_toi_da.toLocaleString('vi-VN')} đ{pv.che_do_thu_dang_bat ? ' · Môi trường thử đang bật (chưa gửi cho học viên thật)' : ''}</p>
          <div className="overflow-x-auto"><table className="w-full border-collapse text-left text-[13px]">
            <thead><tr className="border-b border-slate-200 text-slate-600"><th className="py-1.5 pr-3">Loại tin</th><th className="px-2 text-center">Số việc</th><th className="px-2 text-center">Số học viên</th><th className="px-2">Kênh gửi</th><th className="px-2 text-right">ZBS tối đa</th></tr></thead>
            <tbody>{pv.loai.map((l) => <tr key={l.ma} className="border-b border-slate-100"><td className="py-1.5 pr-3 font-semibold text-slate-800">{l.ten}</td><td className="px-2 text-center">{l.so_viec}</td><td className="px-2 text-center">{l.so_hoc_vien}</td><td className="px-2">{KENH[l.kenh_gui] ?? l.kenh_gui}</td><td className="px-2 text-right">{l.uoc_tinh_zbs_toi_da ? l.uoc_tinh_zbs_toi_da.toLocaleString('vi-VN') + ' đ' : '—'}</td></tr>)}</tbody>
          </table></div>
          {pv.dang_giu ? (
            <details className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[13px]"><summary className="cursor-pointer font-semibold text-amber-900">{pv.dang_giu} việc đang giữ chờ tin chào (chưa tính ở trên, giữ tối đa {pv.giu_toi_da_ngay} ngày)</summary>
              <ul className="mb-0 mt-2 max-h-60 list-disc overflow-auto pl-5">{(pv.chi_tiet ?? []).filter((x) => x.trang_thai === 'dang_giu_cho_tin_chao').map((x) => <li key={x.ma_viec}>{x.ho_ten}: {x.ten_loai} · {x.ghi_chu}</li>)}</ul></details>
          ) : null}
          {pv.loai_tat.length ? <p className="mb-0 mt-2 text-xs text-slate-500">Đang tắt (không có việc): {pv.loai_tat.join(', ')}</p> : null}
        </div>
      ) : null}
    </Card>
  );
}
