'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';

interface Lech { dong: number; hv_id: string; ho_ten: string; truong: string; ten_truong: string; sheet: string; he_thong: string; ap_dung_duoc: boolean; gia_tri: string }
interface Kq { khop: number; thieu_cot: Record<string, boolean>; ghi_chu: string; lech: Lech[]; canh_bao: string[] }

/** Cài đặt → Sân thô: so sánh sheet danh sách hồ sơ với hệ thống (chiều ngược, chỉ đọc); nhân viên bấm cập nhật từng chỗ lệch. Chỉ quản trị. */
export function SoSanhSheetCard() {
  const [kq, setKq] = useState<Kq | null>(null), [busy, setBusy] = useState(''), [msg, setMsg] = useState<{ t: string; bad?: boolean } | null>(null);
  async function chay() {
    setBusy('so'); setMsg(null);
    try {
      const r = await fetch('/api/profile-sheet/so-sanh', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: '{}' }), j = await r.json().catch(() => ({}));
      if (r.ok) setKq(j); else { setKq(null); setMsg({ t: j.message || 'Chưa so sánh được.', bad: true }); }
    } finally { setBusy(''); }
  }
  async function apDung(x: Lech) {
    setBusy(x.hv_id + x.truong); setMsg(null);
    try {
      const r = await fetch('/api/profile-sheet/so-sanh/ap-dung', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ hv_id: x.hv_id, truong: x.truong, gia_tri: x.gia_tri }) }), j = await r.json().catch(() => ({}));
      setMsg({ t: r.ok ? j.message : j.message || 'Chưa cập nhật được.', bad: !r.ok });
      if (r.ok) setKq((k) => (k ? { ...k, lech: k.lech.filter((y) => !(y.hv_id === x.hv_id && y.truong === x.truong)) } : k));
    } finally { setBusy(''); }
  }
  return (
    <Card className="mb-5">
      <h2 className="mb-1 mt-0 text-[17px] font-bold text-slate-800">So sánh sheet hồ sơ với hệ thống</h2>
      <p className="mb-3 mt-0 text-[13px] text-slate-500">Đọc sheet DANH SÁCH HỒ SƠ (nhân viên cập nhật hằng ngày) và liệt kê chỗ lệch: nơi đăng ký, số điện thoại, ngày bắt đầu học treo giờ (cột 120H › NGÀY HỌC), hình thức lý thuyết. Chỉ đọc; bấm &quot;Cập nhật vào hệ thống&quot; từng dòng khi sheet đúng. Cột hình thức để trống thì đọc theo màu ô LT B1 (xanh dương = Online, trắng = Trực tiếp).</p>
      <Button size="sm" disabled={!!busy} onClick={chay}>{busy === 'so' ? 'Đang đọc sheet…' : 'So sánh với sheet'}</Button>
      {msg ? <div role="status" className={`mt-3 rounded-lg border p-2.5 text-sm ${msg.bad ? 'border-red-200 bg-red-50 text-red-800' : 'border-emerald-200 bg-emerald-50 text-emerald-900'}`}>{msg.t}</div> : null}
      {kq ? (
        <div className="mt-3 text-sm">
          <p className="m-0 mb-1 font-semibold">Khớp {kq.khop} học viên · {kq.lech.length ? `${kq.lech.length} chỗ lệch` : 'không có chỗ lệch'}</p>
          {Object.entries(kq.thieu_cot).filter(([, v]) => v).length ? <p className="my-1 text-xs text-amber-800">Sheet chưa có cột: {Object.entries(kq.thieu_cot).filter(([, v]) => v).map(([k]) => ({ dia_diem: 'ĐỊA ĐIỂM', treo_gio: '120H › NGÀY HỌC', hinh_thuc: 'HÌNH THỨC LT' }[k] ?? k)).join(', ')} nên chưa so sánh phần đó.</p> : null}
          <p className="my-1 text-xs text-slate-500">{kq.ghi_chu}</p>
          {kq.lech.length ? (
            <div className="max-h-[360px] overflow-auto rounded-lg border border-slate-200">
              <table className="w-full text-left text-[13px]"><thead className="sticky top-0 bg-slate-100"><tr><th className="px-2 py-1">Dòng</th><th className="px-2 py-1">Học viên</th><th className="px-2 py-1">Mục</th><th className="px-2 py-1">Sheet</th><th className="px-2 py-1">Hệ thống</th><th className="px-2 py-1" /></tr></thead>
                <tbody>{kq.lech.map((x, i) => <tr key={i} className="border-t border-slate-100"><td className="px-2 py-1">{x.dong}</td><td className="px-2 py-1">{x.ho_ten}</td><td className="px-2 py-1">{x.ten_truong}</td><td className="px-2 py-1">{x.sheet}</td><td className="px-2 py-1">{x.he_thong || '—'}</td><td className="px-2 py-1">{x.ap_dung_duoc ? <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => apDung(x)}>Cập nhật vào hệ thống</Button> : <span className="text-xs text-slate-500">Sửa ở trang Lý thuyết</span>}</td></tr>)}</tbody></table>
            </div>
          ) : null}
          {kq.canh_bao.length ? <><p className="mb-1 mt-3 font-semibold text-amber-800">Cần xem lại ({kq.canh_bao.length})</p><ul className="m-0 max-h-40 list-disc overflow-auto pl-5 text-amber-900">{kq.canh_bao.map((t, i) => <li key={i}>{t}</li>)}</ul></> : null}
        </div>
      ) : null}
    </Card>
  );
}
