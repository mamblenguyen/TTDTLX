'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { askConfirm } from '@/components/ui/dialog';

interface Env { enabled: boolean; hoSo: string; chanPush: boolean; moDat?: string }
const input = 'min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm';

/** Cài đặt → Môi trường thử: bật thì tin ra ngoài (Zalo, email, SMS, hàng đợi báo Zalo, việc cho n8n) chỉ dành cho các hồ sơ thử; tắt thì gửi cho mọi học viên như bình thường. */
export function TestEnvCard() {
  const [v, setV] = useState<Env | null>(null), [busy, setBusy] = useState(false), [msg, setMsg] = useState<{ t: string; bad?: boolean } | null>(null);
  const load = useCallback(async () => { const r = await fetch('/api/test-env', { cache: 'no-store' }); if (r.ok) setV(await r.json()); }, []);
  useEffect(() => { void load(); }, [load]);
  async function save(next: Env) {
    setBusy(true); setMsg(null);
    // Hỏi lại khi việc lưu làm bỏ qua các việc đang chờ (thêm mã hồ sơ thử, hoặc tắt môi trường thử)
    const d = await fetch('/api/test-env/dem-bo-qua', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(next) }), n = await d.json().catch(() => ({}));
    if (!d.ok) { setBusy(false); setMsg({ t: n.message || 'Chưa lưu được.', bad: true }); return; }
    if (n.so_viec > 0 && !(await askConfirm(n.kieu === 'them' ? `Sẽ bỏ qua ${n.so_viec} việc đang chờ của các mã vừa thêm. Tiếp tục?` : `Tắt môi trường thử sẽ bỏ qua ${n.so_viec} việc đang chờ của mọi học viên (tạo khi đang thử). Tiếp tục?`))) { setBusy(false); return; }
    const r = await fetch('/api/test-env', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(next) }), j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setMsg({ t: j.message || 'Chưa lưu được.', bad: true }); return; }
    setV(j); setMsg({ t: j.enabled ? 'Đã BẬT môi trường thử: chỉ hồ sơ trong danh sách nhận tin ra ngoài.' : 'Đã TẮT môi trường thử: tin được gửi cho mọi học viên như bình thường.' });
  }
  if (!v) return null;
  return (
    <Card className={`mb-5 ${v.enabled ? 'border-amber-400 bg-amber-50' : ''}`}>
      <h2 className="mb-1 mt-0 text-[17px] font-bold text-slate-800">Môi trường thử {v.moDat ? <span className="ml-1 rounded bg-sky-600 px-2 py-0.5 text-xs font-bold text-white">Đang mở DAT để thử: {v.moDat}{v.enabled ? '' : ' (vẫn có tác dụng khi tắt)'}</span> : null}{v.enabled ? <span className="ml-1 rounded bg-amber-500 px-2 py-0.5 text-xs font-bold text-white">ĐANG BẬT</span> : <span className="ml-1 rounded bg-emerald-600 px-2 py-0.5 text-xs font-bold text-white">ĐANG TẮT (gửi cho mọi học viên)</span>}</h2>
      <p className="mb-3 mt-0 text-[13px] text-slate-600">Khi <b>bật</b>: học viên ngoài danh sách bên dưới <b>không</b> nhận Zalo, email, SMS, không vào hàng đợi "Cần báo Zalo", và n8n chỉ nhận việc, buổi học của các hồ sơ thử. Thông báo trong ứng dụng vẫn được tạo. Khi <b>tắt</b>: gửi cho mọi học viên như bình thường (n8n vẫn có chế độ thử riêng bên n8n).</p>
      <label className="block text-[13px] font-bold text-slate-700">Hồ sơ thử (mã hv_id, cách nhau dấu phẩy)
        <input value={v.hoSo} onChange={(e) => setV({ ...v, hoSo: e.target.value })} placeholder="vd: 4t3h" className={`${input} mt-1 font-normal`} />
      </label>
      <label className="mt-3 block text-[13px] font-bold text-slate-700">Mở DAT để thử (mã hv_id, cách nhau dấu phẩy)
        <input value={v.moDat ?? ''} onChange={(e) => setV({ ...v, moDat: e.target.value })} placeholder="để trống = không mở" className={`${input} mt-1 font-normal`} />
        <small className="mt-1 block font-normal text-slate-500">Bỏ qua điều kiện mở DAT (xong lý thuyết, xong sân thô, đủ 120 giờ treo giờ) cho các hồ sơ này để thử link chọn lịch DAT và đổi / đặt buổi qua Zalo. Chỉ nhận hồ sơ có trong danh sách hồ sơ thử, có hiệu lực cả khi môi trường thử đang tắt. Thử xong xóa mã khỏi ô rồi bấm Lưu danh sách.</small>
      </label>
      <label className="mt-3 flex items-start gap-2 text-[13px] text-slate-700"><input type="checkbox" checked={v.chanPush} onChange={(e) => setV({ ...v, chanPush: e.target.checked })} className="mt-0.5 size-4" /><span>Chặn cả <b>thông báo đẩy</b> vào ứng dụng của học viên ngoài danh sách (mặc định chỉ chặn Zalo, email, SMS và hàng đợi)</span></label>
      <div className="mt-3 flex flex-wrap gap-2">
        {v.enabled ? <Button size="sm" onClick={() => save({ ...v, enabled: false })} disabled={busy}>{busy ? 'Đang lưu…' : 'Tắt môi trường thử (cho gửi mọi học viên)'}</Button> : <Button size="sm" onClick={() => save({ ...v, enabled: true })} disabled={busy}>{busy ? 'Đang lưu…' : 'Bật môi trường thử'}</Button>}
        <Button size="sm" variant="secondary" onClick={() => save(v)} disabled={busy}>Lưu danh sách</Button>
      </div>
      {msg ? <div role="status" className={`mt-3 rounded-lg border p-2.5 text-sm ${msg.bad ? 'border-red-200 bg-red-50 text-red-800' : 'border-emerald-200 bg-emerald-50 text-emerald-900'}`}>{msg.t}</div> : null}
    </Card>
  );
}
