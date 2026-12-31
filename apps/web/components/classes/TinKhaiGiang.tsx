'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Tag } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { CopyArea } from '@/components/ui/CopyArea';
import { askConfirm } from '@/components/ui/dialog';
import { LinkButton } from '@/components/ui/Panel';
import { adminUrl } from '@/lib/urls';
import { cauHoiGui, tomTatTin } from '@/lib/tin-khoa';
import type { TinKhoa, TinKhoaHv } from '@/types/class';

const MAU: Record<TinKhoaHv['tt'], 'ok' | 'bad' | 'warn' | 'info' | 'neutral'> = { da_nhan: 'ok', da_bao_tay: 'ok', can_bao_tay: 'warn', khong_gui: 'neutral', loi: 'bad', dang_gui: 'info', cho_gui: 'info', chua_gui: 'neutral' };
const gio = (iso: string) => new Date(iso).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });

/** Gửi tin khai giảng cho học viên của lớp: xem trước nội dung, ai đã nhận, gửi cho người chưa nhận. */
export function TinKhaiGiang({ classId, chuaLuu }: { classId: number; chuaLuu: boolean }) {
  const [d, setD] = useState<TinKhoa | null>(null), [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null), [busy, setBusy] = useState(false), [mo, setMo] = useState(0);
  const url = `/api/class-form/${classId}/tin-khoa`;
  const tai = useCallback(async () => {
    try { const r = await fetch(url, { cache: 'no-store' }); if (!r.ok) throw new Error('x'); setD(await r.json()); }
    catch { setMsg({ ok: false, t: 'Không tải được tình trạng tin khai giảng. Hãy tải lại trang.' }); }
  }, [url]);
  useEffect(() => { void tai(); }, [tai]);
  const goi = async (duong: string, body: object) => {
    setBusy(true); setMsg(null);
    try {
      const r = await fetch(url + duong, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), j = await r.json().catch(() => ({}));
      setMsg({ ok: r.ok, t: j?.message || (r.ok ? 'Đã xong.' : 'Chưa thực hiện được. Hãy thử lại.') });
      await tai();
    } catch { setMsg({ ok: false, t: 'Không kết nối được máy chủ. Hãy thử lại.' }); } finally { setBusy(false); }
  };
  if (!d) return <Card className="mt-5"><h2 className="m-0 text-lg font-bold text-slate-800">Tin khai giảng</h2>{msg ? <Alert>{msg.t}</Alert> : <p className="mb-0 mt-2 text-sm text-slate-500">Đang tải…</p>}</Card>;
  const gui = async (cho: 'chua_nhan' | 'ca_lop') => { if (await askConfirm(cauHoiGui(d, cho))) await goi('', { cho }); };
  const khoa = busy || chuaLuu || !d.loai_tin_bat || !d.co_moc || !d.dang_mo, coGui = d.chua_nhan > 0;
  return (
    <Card id="tin-khai-giang" className="mt-5 scroll-mt-16">
      <h2 className="mb-1 mt-0 text-lg font-bold text-slate-800">Tin khai giảng</h2>
      <p className="mb-3 mt-0 text-sm text-slate-600">{tomTatTin(d)}{d.dot && d.gui_luc ? ` Lần gửi gần nhất: ${gio(d.gui_luc)}.` : ''}</p>
      {!d.loai_tin_bat ? <p className="mb-3 mt-0 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Loại tin này đang tắt nên chưa gửi được. Quản trị viên bật ở <a className="font-bold underline" href={adminUrl('tin-zalo')}>Tin Zalo tự động</a>. Trong lúc chờ, bấm &quot;Xem tin&quot; để sao chép và tự nhắn cho học viên.</p> : null}
      {chuaLuu ? <p className="mb-3 mt-0 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Bạn vừa sửa thông tin lớp. Hãy bấm &quot;Lưu lớp học&quot; trước khi gửi.</p> : null}
      {!d.co_moc ? <p className="mb-3 mt-0 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Lớp chưa có ngày học hoặc ngày thi. Nhập ở khung phía trên rồi bấm Lưu.</p> : null}
      {d.da_doi ? <p className="mb-3 mt-0 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Thông tin khóa đã sửa sau lần gửi. Người đã nhận vẫn đang giữ tin cũ; muốn báo lại thì bấm &quot;Gửi lại cho cả lớp&quot;.</p> : null}
      {!d.kem_mat_khau ? <p className="mb-3 mt-0 text-xs text-slate-500">Tin không ghi mật khẩu, chỉ báo trung tâm sẽ gửi riêng.</p> : null}
      <div className="mb-3 flex flex-wrap gap-2">
        <Button type="button" disabled={khoa || !coGui} onClick={() => gui('chua_nhan')}>{coGui ? `Gửi cho ${d.chua_nhan} người ${d.dot ? 'chưa nhận' : 'trong lớp'}` : 'Không còn ai cần gửi'}</Button>
        {d.dot ? <Button type="button" variant="secondary" disabled={khoa} onClick={() => gui('ca_lop')}>Gửi lại cho cả lớp</Button> : null}
        <Button type="button" variant="secondary" disabled={busy} onClick={() => { setMsg(null); void tai(); }}>Cập nhật tình trạng</Button>
      </div>
      {msg ? <p role={msg.ok ? 'status' : 'alert'} className={`mb-3 mt-0 text-sm font-semibold ${msg.ok ? 'text-green-700' : 'text-red-700'}`}>{msg.t}</p> : null}
      {d.hoc_vien.length ? (
        <ul className="m-0 list-none rounded-lg border border-slate-200 p-0">
          {d.hoc_vien.map((s) => (
            <li key={s.id} className="border-t border-slate-100 px-3 py-2.5 first:border-t-0">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <span className="min-w-[160px] flex-1"><b className="text-sm text-slate-800">{s.ten}</b>{s.sdt ? <span className="ml-2 text-xs text-slate-500">{s.sdt}</span> : null}
                  {s.thieu.map((t) => <span key={t} className="block text-xs text-amber-800">{t}</span>)}</span>
                <span><Tag tone={MAU[s.tt]} className="!whitespace-normal">{s.nhan}</Tag>{s.luc ? <small className="ml-1.5 text-slate-500">{gio(s.luc)}</small> : null}</span>
                <span className="flex flex-wrap gap-1.5">
                  <Button type="button" size="sm" variant="secondary" aria-expanded={mo === s.id} onClick={() => setMo(mo === s.id ? 0 : s.id)}>{mo === s.id ? 'Đóng' : 'Xem tin'}</Button>
                  {s.tt === 'loi' ? <Button type="button" size="sm" variant="secondary" disabled={khoa} onClick={() => goi('', { cho: 'chua_nhan', hoc_vien: s.id })}>Gửi lại</Button> : null}
                  {s.tt === 'can_bao_tay' ? <LinkButton href={adminUrl('bao-zalo')}>Mở Cần báo Zalo</LinkButton> : null}
                  {d.dot && ['loi', 'khong_gui', 'cho_gui', 'dang_gui'].includes(s.tt) ? <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={async () => { if (await askConfirm(`Bạn đã tự nhắn hoặc gọi báo cho ${s.ten}? Hệ thống sẽ không gửi tin này cho họ nữa.`)) await goi('/da-bao', { hoc_vien: s.id }); }}>Đã báo tay</Button> : null}
                </span>
              </div>
              {mo === s.id ? <div className="mt-2"><CopyArea key={s.tin} id={`tin-khoa-${s.id}`} text={s.tin} rows={9} /></div> : null}
            </li>
          ))}
        </ul>
      ) : <p className="m-0 text-sm text-slate-500">Lớp chưa có học viên. Tick học viên ở khung phía trên rồi bấm Lưu.</p>}
    </Card>
  );
}
