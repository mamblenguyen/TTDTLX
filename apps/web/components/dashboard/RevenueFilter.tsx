'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';

/** Chọn khoảng thời gian cho biểu đồ doanh thu: chọn sẵn thì tự lọc; "Tùy chọn" hiện thêm ô ngày. */
export function RevenueFilter({ presets, preset, from, to }: { presets: Record<string, string>; preset: string; from: string; to: string }) {
  const [custom, setCustom] = useState(preset === 'tuychon');
  return (
    <form method="get" className="mt-3 flex flex-wrap items-end gap-3">
      <div className="mb-4">
        <label htmlFor="dt" className="mb-1.5 block text-[13px] font-bold text-slate-700">Khoảng thời gian</label>
        <select id="dt" name="dt" defaultValue={preset} onChange={(e) => (e.target.value === 'tuychon' ? setCustom(true) : e.target.form?.requestSubmit())} className="block rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-[15px] focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand-ring/60">
          {Object.entries(presets).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </select>
      </div>
      {custom ? (<><Field type="date" name="dt_from" label="Từ ngày" defaultValue={from} /><Field type="date" name="dt_to" label="Đến ngày" defaultValue={to} /><div className="mb-4"><Button type="submit">Xem</Button></div></>) : null}
    </form>
  );
}
