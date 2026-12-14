'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';

interface Conflict { id: number; time: string; what: string }
interface Item { teacher: string; teacherId: number | null; date: string; from: string; to: string; state: 'moi' | 'da_co' | 'khong_khop'; conflicts: Conflict[] }
interface Report { items: Item[]; unmatched: string[]; summary: { moi: number; da_co: number; khong_khop: number; trung_buoi: number; tao_moi?: number }; created?: number }

const vn = (d: string) => d.split('-').reverse().join('/');
const STATE: Record<Item['state'], { t: string; cls: string }> = {
  moi: { t: 'Mới', cls: 'bg-amber-100 text-amber-900' },
  da_co: { t: 'Đã có trong hệ thống', cls: 'bg-emerald-100 text-emerald-900' },
  khong_khop: { t: 'Không khớp thầy nào', cls: 'bg-red-100 text-red-800' },
};

/** Đọc chữ NGHỈ trên Google Sheet LLV và tạo lịch nghỉ trong hệ thống (để không xếp thầy vào ngày nghỉ). Không thông báo, không tự đổi buổi đã xếp. */
export function SheetLeaveBox({ disabled }: { disabled: boolean }) {
  const [rep, setRep] = useState<Report | null>(null), [busyKey, setBusy] = useState(''), [msg, setMsg] = useState<{ t: string; bad?: boolean } | null>(null);

  async function call(key: string, path: string) {
    setBusy(key); setMsg(null);
    const r = await fetch(`/api/sheet-sync${path}`, { method: 'POST' }), j = await r.json().catch(() => ({}));
    setBusy('');
    if (!r.ok) { setMsg({ t: j.message || 'Chưa thực hiện được.', bad: true }); return null; }
    return j as Report;
  }
  const preview = async () => { const j = await call('pv', '/leaves/preview'); if (j) { setRep(j); setMsg(j.items.length ? null : { t: 'Không thấy ô NGHỈ nào trên Sheet trong 60 ngày tới.' }); } };
  const create = async () => {
    const n = rep?.summary.moi ?? 0, c = rep?.summary.trung_buoi ?? 0;
    if (!window.confirm(`Tạo ${n} lịch nghỉ trong hệ thống?\n\nKhông gửi thông báo cho ai.${c ? `\nCó ${c} buổi đã xếp trùng lịch nghỉ: hệ thống KHÔNG tự đổi hay hủy, bạn tự liên hệ và chỉnh.` : ''}`)) return;
    const j = await call('im', '/leaves/import'); if (j) { setRep(j); setMsg({ t: `Đã tạo ${j.created ?? 0} lịch nghỉ.${j.summary.trung_buoi ? ` Có ${j.summary.trung_buoi} buổi đã xếp trùng, xem danh sách bên dưới để liên hệ và chỉnh.` : ''}` }); }
  };

  const [busy, setBusy2] = useState<{ teacher: string; date: string; from: string; to: string; text: string }[] | null>(null);
  async function showBusy() { setBusy('bz'); const r = await fetch('/api/sheet-sync/busy', { cache: 'no-store' }), j = await r.json().catch(() => ({})); setBusy(''); if (r.ok) setBusy2((j.items ?? []).slice().sort((a: any, b: any) => a.date.localeCompare(b.date) || a.teacher.localeCompare(b.teacher))); }
  const withConf = rep?.items.filter((i) => i.conflicts.length) ?? [];
  return (
    <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3 text-[13px]">
      <p className="m-0 font-bold text-slate-700">Nhập lịch nghỉ của thầy từ chữ "NGHỈ" trên Sheet</p>
      <p className="mb-2 mt-1 text-slate-600">Đọc các ô ghi <strong>NGHỈ</strong> trên Sheet (từ hôm nay tới 60 ngày sau) và tạo lịch nghỉ trong hệ thống, để hệ thống không xếp thầy vào những buổi đó nữa. <strong>Không gửi thông báo</strong> cho ai và <strong>không tự đổi hay hủy</strong> buổi đã xếp: các buổi đã xếp trùng chỉ được liệt kê để bạn tự liên hệ và chỉnh. Chỉ tính chữ NGHỈ; ô DAT hoặc ghi chú khác không tính.</p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={preview} disabled={disabled || !!busyKey}>{busyKey === 'pv' ? 'Đang đọc Sheet…' : 'Xem trước các ô NGHỈ'}</Button>
        <Button size="sm" variant="secondary" onClick={showBusy} disabled={disabled || !!busyKey}>{busyKey === 'bz' ? 'Đang tải…' : 'Xem thầy đang bận theo Sheet'}</Button>
        <Button size="sm" onClick={create} disabled={disabled || !!busyKey || !rep || !rep.summary.moi || rep.created !== undefined}>{busyKey === 'im' ? 'Đang tạo…' : `Tạo ${rep?.summary.moi ?? 0} lịch nghỉ mới`}</Button>
      </div>
      {busy ? (
        <div className="mt-3"><p className="m-0 text-slate-700">Thầy đang <strong>bận</strong> theo Sheet (lần quét gần nhất, hệ thống tránh xếp sân thô trùng): <strong>{busy.length}</strong> mục.</p>
          {busy.length ? <div className="mt-1 max-h-60 overflow-auto rounded-lg border border-slate-200 bg-white"><table className="w-full border-collapse text-left text-xs"><thead className="sticky top-0 bg-slate-100 text-slate-600"><tr><th className="px-2 py-1.5">Thầy</th><th className="px-2 py-1.5">Ngày</th><th className="px-2 py-1.5">Giờ bận</th><th className="px-2 py-1.5">Nội dung trên Sheet</th></tr></thead><tbody>{busy.map((b, k) => <tr key={k} className="border-t border-slate-100"><td className="px-2 py-1.5 font-semibold text-slate-800">{b.teacher}</td><td className="whitespace-nowrap px-2 py-1.5">{vn(b.date)}</td><td className="whitespace-nowrap px-2 py-1.5">{b.from}–{b.to}</td><td className="px-2 py-1.5 text-slate-600">{b.text}</td></tr>)}</tbody></table></div> : null}</div>
      ) : null}
      {disabled ? <p className="mb-0 mt-2 text-xs text-slate-500">Cần cấu hình cách ghi Google Sheet và ID sheet ở trên trước.</p> : null}
      {msg ? <div role="status" className={`mt-2 rounded-lg border p-2 ${msg.bad ? 'border-red-200 bg-red-50 text-red-800' : 'border-emerald-200 bg-emerald-50 text-emerald-900'}`}>{msg.t}</div> : null}

      {rep && rep.items.length ? (
        <div className="mt-3">
          <p className="m-0 text-slate-700">Tìm thấy <strong>{rep.items.length}</strong> khung nghỉ: <strong>{rep.summary.moi}</strong> mới, <strong>{rep.summary.da_co}</strong> đã có{rep.summary.khong_khop ? <>, <strong className="text-red-700">{rep.summary.khong_khop}</strong> không khớp thầy</> : null}.</p>
          <div className="mt-2 max-h-72 overflow-auto rounded-lg border border-slate-200 bg-white">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 bg-slate-100 text-slate-600"><tr><th className="px-2 py-1.5">Thầy (theo Sheet)</th><th className="px-2 py-1.5">Ngày</th><th className="px-2 py-1.5">Khung giờ nghỉ</th><th className="px-2 py-1.5">Trạng thái</th></tr></thead>
              <tbody>{rep.items.map((i, k) => (
                <tr key={k} className="border-t border-slate-100"><td className="px-2 py-1.5 font-semibold text-slate-800">{i.teacher}</td><td className="whitespace-nowrap px-2 py-1.5">{vn(i.date)}</td><td className="whitespace-nowrap px-2 py-1.5">{i.from === '00:00' && i.to === '23:59' ? 'Cả ngày' : `${i.from}–${i.to}`}</td><td className="px-2 py-1.5"><span className={`inline-block rounded px-1.5 py-0.5 font-semibold ${STATE[i.state].cls}`}>{STATE[i.state].t}</span></td></tr>
              ))}</tbody>
            </table>
          </div>
          {rep.unmatched.length ? <p className="mb-0 mt-2 rounded-lg border border-red-200 bg-red-50 p-2 text-red-800">Tên trên Sheet không khớp thầy nào trong hệ thống: <strong>{rep.unmatched.join(', ')}</strong>. Kiểm tra tên cột (không phân biệt dấu, hoa thường, bỏ chữ "Thầy").</p> : null}
          {withConf.length ? (
            <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-amber-900">
              <strong>Buổi đã xếp trùng lịch nghỉ ({withConf.reduce((n, i) => n + i.conflicts.length, 0)}), cần liên hệ và chỉnh:</strong>
              <ul className="m-0 mt-1 list-disc space-y-0.5 pl-5">{withConf.flatMap((i) => i.conflicts.map((c) => <li key={`${i.teacher}${i.date}${c.id}`}>{i.teacher} · {vn(i.date)} {c.time} · {c.what} <span className="text-amber-700">(buổi #{c.id})</span></li>))}</ul>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
