'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Tag } from '@/components/ui/Badge';
import { askConfirm } from '@/components/ui/dialog';
import { CAU_VAO_HOC, goi } from '@/components/zalo/TinZaloLists';
import { adminUrl } from '@/lib/urls';

interface Tin { ten: string; luc: string }
export interface TinZaloData {
  id: number; ten: string; trang_thai: string; gui_duoc: boolean; ly_do_chung: string; tam_dung: { den: string; ly_do: string; nguoi: string; luc: string } | null; luu_y: string; cho_nhan_vien: number; cho_vao_hoc: boolean;
  sap_gui: (Tin & { ghi_chu: string })[]; loai: { ma: string; ten: string; tt: string; ly_do: string }[]; da_gui: (Tin & { kq: string; cau: string })[];
}
const dmy = (d: string) => d.split('-').reverse().join('/');
const congNgay = (n: number) => new Date(Date.now() + 7 * 3600e3 + n * 86400e3).toISOString().slice(0, 10);
const NHAN: Record<string, [string, 'ok' | 'warn' | 'bad' | 'info' | 'neutral']> = { se_gui: ['Sắp gửi', 'ok'], du: ['Chờ lượt', 'info'], cho: ['Chưa gửi', 'neutral'], can_nguoi: ['Cần gọi', 'bad'], xong: ['Không cần', 'neutral'], tat: ['Đang tắt', 'neutral'] };
const KQ: Record<string, 'ok' | 'warn' | 'bad'> = { da_gui: 'ok', gui_tay: 'warn', khong_gui: 'bad', loi: 'bad' };
const h = 'mb-1.5 mt-4 text-sm font-bold text-slate-800';

/** Hồ sơ học viên → "Tin Zalo": sắp gửi gì, vì sao chưa gửi, đã gửi gì; tạm dừng hoặc bật lại tin của riêng học viên này. */
export function TinZaloCard({ id }: { id: number }) {
  const router = useRouter(), [d, setD] = useState<TinZaloData | null>(null), [loi, setLoi] = useState(false), [mo, setMo] = useState(false), [kieu, setKieu] = useState('7'), [ngay, setNgay] = useState(''), [lyDo, setLyDo] = useState(''), [loiNgay, setLoiNgay] = useState(''), [busy, setBusy] = useState(false), [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const tai = useCallback(async () => { const r = await fetch(`/api/tin-zalo/hoc-vien/${id}`, { cache: 'no-store' }).catch(() => null); if (!r?.ok) { setLoi(true); return; } setLoi(false); setD(await r.json()); }, [id]);
  useEffect(() => { void tai(); }, [tai]);
  async function lam(url: string, body: unknown = {}) { setBusy(true); const r = await goi(url, body); setBusy(false); setLoiNgay(r.loi?.den ?? ''); if (!r.loi) setMsg(r); if (r.ok) { setMo(false); await tai(); } return r.ok; }
  async function dung(e: React.FormEvent) {
    e.preventDefault();
    if (kieu === 'ngay' && !ngay) { setLoiNgay('Chọn ngày hết tạm dừng.'); return; }
    await lam(`/api/tin-zalo/hoc-vien/${id}/tam-dung`, { den: kieu === 'mai' ? '' : kieu === 'ngay' ? ngay : congNgay(Number(kieu)), lyDo });
  }
  return (
    <Card className="mb-4 scroll-mt-20" id="tin-zalo">
      <div className="flex flex-wrap items-center gap-2"><h2 className="m-0 text-base font-bold">Tin Zalo</h2>
        {d ? <Tag tone={d.gui_duoc ? 'ok' : 'warn'}>{d.gui_duoc ? 'Đang tự gửi' : d.tam_dung && !d.ly_do_chung ? 'Đang tạm dừng' : 'Không tự gửi'}</Tag> : null}
        {d && !mo ? <span className="ml-auto">{d.tam_dung ? <Button size="sm" disabled={busy} onClick={() => lam(`/api/tin-zalo/hoc-vien/${id}/tam-dung`, { bat: true })}>Bật lại tin</Button> : !d.ly_do_chung ? <Button size="sm" variant="secondary" onClick={() => { setMsg(null); setLoiNgay(''); setMo(true); }}>Tạm dừng tin</Button> : null}</span> : null}</div>
      {!d ? <p className="mb-0 mt-2 text-sm text-slate-500">{loi ? 'Chưa tải được thông tin tin Zalo. Hãy tải lại trang.' : 'Đang xem các tin của học viên…'}</p> : (
        <>
          {msg ? <p role={msg.ok ? 'status' : 'alert'} className={`mb-0 mt-3 rounded-lg p-2.5 text-sm font-semibold ${msg.ok ? 'bg-emerald-50 text-emerald-900' : 'bg-red-50 text-red-800'}`}>{msg.t}</p> : null}
          {mo ? (
            <form onSubmit={dung} noValidate className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm">
              <p className="mb-2 mt-0 text-slate-800">Khi tạm dừng, hệ thống <b>không tự gửi tin Zalo nào</b> cho học viên này, kể cả nhắc buổi học. Nhân viên tự báo lịch cho học viên.</p>
              <fieldset className="m-0 border-0 p-0"><legend className="mb-1 p-0 font-bold text-slate-800">Dừng đến khi nào?</legend>
                <div className="flex flex-wrap gap-x-4 gap-y-2">{[['7', '1 tuần'], ['30', '1 tháng'], ['ngay', 'Chọn ngày'], ['mai', 'Đến khi bật lại']].map(([k, l]) => <label key={k} className="flex min-h-[34px] items-center gap-1.5"><input type="radio" name="tz-kieu" checked={kieu === k} onChange={() => { setKieu(k); setLoiNgay(''); }} className="size-4 accent-brand" />{l}</label>)}</div></fieldset>
              {kieu === 'ngay' ? <label className="mt-2 block font-bold text-slate-800">Dừng đến hết ngày<input type="date" min={congNgay(0)} value={ngay} onChange={(e) => { setNgay(e.target.value); setLoiNgay(''); }} aria-invalid={!!loiNgay} className={`mt-1 block min-h-[42px] rounded-lg border bg-white px-3 text-base font-normal ${loiNgay ? 'border-red-500' : 'border-slate-300'}`} /></label> : null}
              {loiNgay ? <p role="alert" className="mb-0 mt-1 text-[13px] font-semibold text-danger">{loiNgay}</p> : null}
              <label className="mt-2 block font-bold text-slate-800">Lý do (không bắt buộc)<input value={lyDo} onChange={(e) => setLyDo(e.target.value)} maxLength={200} placeholder="Ví dụ: học viên đi công tác" className="mt-1 block min-h-[42px] w-full max-w-md rounded-lg border border-slate-300 bg-white px-3 text-base font-normal" /></label>
              <div className="mt-3 flex flex-wrap gap-2"><Button type="submit" size="sm" disabled={busy}>{busy ? 'Đang lưu…' : 'Tạm dừng'}</Button><Button size="sm" variant="secondary" disabled={busy} onClick={() => setMo(false)}>Hủy</Button></div>
            </form>
          ) : null}
          {d.ly_do_chung ? <p className="mb-0 mt-3 rounded-lg bg-amber-50 p-2.5 text-sm text-amber-900">{d.ly_do_chung}</p> : null}
          {d.tam_dung ? <p className="mb-0 mt-3 rounded-lg bg-amber-50 p-2.5 text-sm text-amber-900">Đang tạm dừng {d.tam_dung.den ? `đến hết ngày ${dmy(d.tam_dung.den)}` : 'cho đến khi bật lại'}{d.tam_dung.ly_do ? `. Lý do: ${d.tam_dung.ly_do}` : ''}. {d.tam_dung.nguoi} dừng lúc {d.tam_dung.luc}. Nhân viên tự báo lịch học cho học viên.</p> : null}
          {d.luu_y ? <p className="mb-0 mt-3 rounded-lg bg-amber-50 p-2.5 text-sm text-amber-900">{d.luu_y}</p> : null}
          {d.cho_vao_hoc ? <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg bg-blue-50 p-2.5 text-sm text-blue-900"><span className="min-w-0 flex-1 basis-60">Hồ sơ đang ở &quot;{d.trang_thai}&quot;. Học viên chỉ nhận đủ tin sau khi chuyển sang &quot;Đang học&quot;.</span><Button size="sm" disabled={busy} onClick={async () => { if (await askConfirm(CAU_VAO_HOC(d.ten))) { if (await lam(`/api/students/${id}/vao-hoc`)) router.refresh(); } }}>Chuyển sang Đang học</Button></div> : null}
          {d.cho_nhan_vien ? <p className="mb-0 mt-3 text-sm">Có tin đang chờ nhân viên xem ở <a className="font-semibold text-brand hover:underline" href={adminUrl('bao-zalo', { tim: d.ten })}>Cần báo Zalo</a>.</p> : null}
          {d.gui_duoc ? (
            <>
              <h3 className={h}>Sắp gửi</h3>
              {d.sap_gui.length ? <ul className="m-0 list-none space-y-1.5 p-0 text-sm">{d.sap_gui.map((x, i) => <li key={i}><b>{x.ten}</b> · {x.luc}{x.ghi_chu ? ` · ${x.ghi_chu}` : ''}</li>)}</ul> : <p className="m-0 text-sm text-slate-600">Lượt tới không có tin nào.</p>}
              {d.loai.length ? <details className="mt-4" open><summary className="cursor-pointer text-sm font-bold text-slate-800">Vì sao gửi hoặc chưa gửi từng loại tin</summary>
                <ul className="m-0 mt-2 list-none p-0 text-sm">{d.loai.map((x) => { const [l, t] = NHAN[x.tt] ?? ['', 'neutral']; return <li key={x.ma} className="flex flex-wrap items-start gap-x-3 gap-y-0.5 border-t border-slate-100 py-1.5"><span className="w-24 shrink-0"><Tag tone={t}>{l}</Tag></span><span className="min-w-0 flex-1 basis-56"><b className="font-semibold text-slate-800">{x.ten}.</b> <span className="text-slate-600">{x.ly_do}</span></span></li>; })}</ul></details> : null}
            </>
          ) : null}
          <h3 className={h}>Các tin gần đây</h3>
          {d.da_gui.length ? <ul className="m-0 list-none space-y-1.5 p-0 text-sm">{d.da_gui.map((x, i) => <li key={i} className="flex flex-wrap items-center gap-x-2 gap-y-0.5"><span className="tabular-nums text-slate-500">{x.luc}</span><b className="font-semibold">{x.ten}</b><Tag tone={KQ[x.kq] ?? 'warn'} className="!whitespace-normal">{x.cau}</Tag></li>)}</ul> : <p className="m-0 text-sm text-slate-600">Chưa gửi tin tự động nào.</p>}
          <p className="mb-0 mt-3 text-[13px] text-slate-500">Xem điều kiện gửi của từng loại tin ở <a className="font-semibold text-brand hover:underline" href={adminUrl('tin-zalo')}>Tin Zalo tự động</a>.</p>
        </>
      )}
    </Card>
  );
}
