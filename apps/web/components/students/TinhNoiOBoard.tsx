'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Tag } from '@/components/ui/Badge';
import { adminUrl } from '@/lib/urls';

interface Row { id: number; ma_ho_so: string; ho_ten: string; sdt: string; hang: string; dia_chi: string; noi_dang_ky: string; khong_ruoc: boolean; goi_y: string }
interface Data { tinh: string[]; mac_dinh: string; items: Row[] }

/** Danh sách hồ sơ chưa xác nhận tỉnh nơi ở: mỗi dòng có tỉnh gợi ý, bấm Xác nhận (hoặc chọn tỉnh khác rồi xác nhận). */
export function TinhNoiOBoard() {
  const [d, setD] = useState<Data | null>(null), [pick, setPick] = useState<Record<number, string>>({}), [busy, setBusy] = useState(0), [msg, setMsg] = useState<{ t: string; bad?: boolean } | null>(null);
  useEffect(() => { void fetch('/api/diem-den/chua-xac-nhan', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : Promise.reject())).then(setD).catch(() => setMsg({ t: 'Chưa tải được danh sách. Tải lại trang để thử lại.', bad: true })); }, []);
  async function ok(x: Row) {
    const tinh = pick[x.id] ?? x.goi_y; if (!tinh) { setMsg({ t: `Chọn tỉnh nơi ở của ${x.ho_ten} trước khi xác nhận.`, bad: true }); return; }
    setBusy(x.id);
    try {
      const r = await fetch('/api/diem-den/xac-nhan', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: x.id, tinh }) }), j = await r.json().catch(() => ({}));
      if (!r.ok) { setMsg({ t: String(j?.message || 'Chưa lưu được, thử lại nhé.'), bad: true }); return; }
      setD((v) => (v ? { ...v, items: v.items.filter((i) => i.id !== x.id) } : v)); setMsg({ t: `${x.ho_ten}: đã xác nhận ${tinh}.${j.buoi_doi ? ` ${j.buoi_doi} buổi DAT sắp tới đổi điểm đến theo.` : ''}` });
    } catch { setMsg({ t: 'Mất kết nối, vui lòng thử lại.', bad: true }); } finally { setBusy(0); }
  }
  return (
    <div>
      <p className="mb-3 mt-0 rounded-lg bg-blue-50 px-3.5 py-2.5 text-sm">Tỉnh nơi ở quyết định <b>điểm đến buổi DAT</b> của học viên đăng ký Cần Thơ có rước. Khi chưa xác nhận, hệ thống tạm dùng tỉnh gợi ý từ địa chỉ; không gợi ý được thì buổi chạy về {d?.mac_dinh ?? 'Cần Thơ'}. Sửa bảng từ khóa ở <a className="font-semibold text-brand hover:underline" href={adminUrl('ghep-ruoc-dat')}>Ghép rước DAT → Cài đặt</a>.</p>
      <div role="status" aria-live="polite">{msg ? <p className={`mb-3 mt-0 rounded-lg px-3 py-2 text-sm ${msg.bad ? 'bg-red-50 text-red-800' : 'bg-emerald-50 text-emerald-900'}`}>{msg.t}</p> : null}</div>
      {!d ? (msg?.bad ? null : <Card>Đang tải…</Card>) : !d.items.length ? <Card>Mọi học viên đang học đều đã xác nhận tỉnh nơi ở.</Card> : (
        <Card>
          <p className="mb-3 mt-0 text-sm text-slate-600">Còn <b>{d.items.length}</b> học viên đang học.</p>
          <ul className="m-0 list-none divide-y divide-slate-200 p-0">{d.items.map((x) => (
            <li key={x.id} className="flex flex-wrap items-center gap-3 py-3">
              <div className="min-w-0 flex-1 basis-64 text-sm"><a className="font-semibold text-brand hover:underline" href={adminUrl('hoc-vien', { action: 'xem', id: x.id })}>{x.ho_ten}</a> <span className="text-slate-500">{[x.ma_ho_so, x.sdt, x.hang].filter(Boolean).join(' · ')}</span>
                <span className="block break-words text-slate-700">{x.dia_chi || 'Chưa có địa chỉ'}</span>
                {x.noi_dang_ky ? <Tag tone="info">Văn phòng {x.noi_dang_ky}</Tag> : null} {x.khong_ruoc ? <Tag>Không rước</Tag> : null} {!x.goi_y ? <Tag tone="warn">Không gợi ý được</Tag> : null}</div>
              <select aria-label={`Tỉnh nơi ở của ${x.ho_ten}`} value={pick[x.id] ?? x.goi_y} onChange={(e) => setPick({ ...pick, [x.id]: e.target.value })} className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-sm"><option value="">— Chọn tỉnh —</option>{d.tinh.map((t) => <option key={t} value={t}>{t}{t === x.goi_y ? ' (gợi ý)' : ''}</option>)}</select>
              <Button size="sm" disabled={busy === x.id} onClick={() => void ok(x)}>{busy === x.id ? 'Đang lưu…' : 'Xác nhận'}</Button>
            </li>))}</ul>
        </Card>)}
    </div>
  );
}
