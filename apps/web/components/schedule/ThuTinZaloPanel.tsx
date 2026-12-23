'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';

type TinhHuong = { ma: string; nhom: 'viec' | 'buoi_hoc' | 'xac_nhan' | 'nut' | 'tin'; ten: string; khi_nao: string; doi_du_lieu: boolean; chon_buoi?: boolean; tin_mau?: string };
type Buoi = { ma_buoi: string; loai: string; ten_loai: string; ngay: string; bat_dau: string; ket_thuc: string };
type Card_ = { hoc_vien: { hv_id: string; ho_ten: string; sdt: string; hang: string; trang_thai: string; da_gan_zalo: boolean; quan_tam_oa: boolean; ho_so_thu: boolean; giai_doan: string; buoi_sap_toi: Buoi[] }; tinh_huong: TinhHuong[]; nhat_ky: { luc: string; nguoi: string; ket_qua: string }[]; webhook_da_nhap: boolean };
type KetQua = { ok: boolean; http: number; loi: string; phan_hoi: any; du_lieu_gui: any };
const NHOM: [string, string][] = [['viec', 'A. Tin 8h05 (việc của API 1)'], ['buoi_hoc', 'B. Tin nhắc 19h (buổi của API 6)'], ['xac_nhan', 'C. Tin xác nhận gửi ngay'], ['nut', 'D. Giả lập học viên bấm nút'], ['tin', 'E. Giả lập học viên nhắn chat']];
const input = 'min-h-[38px] rounded-lg border border-slate-300 bg-white px-2 text-sm';
const dmy = (d: string) => d.split('-').reverse().join('/');

/** Trang "Thử tin Zalo": nhập hv_id của hồ sơ thử → xem trước / gửi thử từng tình huống qua n8n. Chỉ quản trị cấp cao. */
export function ThuTinZaloPanel({ initialHv }: { initialHv: string }) {
  const [hv, setHv] = useState(initialHv), [data, setData] = useState<Card_ | null>(null), [err, setErr] = useState(''), [busy, setBusy] = useState(''), [kq, setKq] = useState<Record<string, KetQua>>({});
  const [kenh, setKenh] = useState<Record<string, string>>({}), [buoi, setBuoi] = useState<Record<string, string>>({}), [tin, setTin] = useState<Record<string, string>>({}), [cho, setCho] = useState(''), [hook, setHook] = useState(''), [hookMsg, setHookMsg] = useState('');
  const load = useCallback(async (code: string) => {
    if (!code.trim()) return;
    setErr(''); setBusy('tai');
    const r = await fetch(`/api/n8n-gui-thu?hv_id=${encodeURIComponent(code.trim())}`, { cache: 'no-store' }), j = await r.json().catch(() => ({}));
    setBusy('');
    if (!r.ok) { setData(null); setErr(j.message || 'Chưa tải được hồ sơ.'); return; }
    setData(j); setTin(Object.fromEntries((j.tinh_huong as TinhHuong[]).filter((t) => t.nhom === 'tin').map((t) => [t.ma, t.tin_mau ?? ''])));
  }, []);
  useEffect(() => { if (initialHv) void load(initialHv); void fetch('/api/n8n-rules', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((j) => j && setHook(j.guiThuWebhook ?? '')).catch(() => undefined); }, [initialHv, load]);
  async function saveHook() {
    setHookMsg('');
    const r = await fetch('/api/n8n-rules', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ guiThuWebhook: hook }) }), j = await r.json().catch(() => ({}));
    setHookMsg(r.ok ? 'Đã lưu địa chỉ webhook.' : j.message || 'Chưa lưu được.'); if (r.ok && data) void load(data.hoc_vien.hv_id);
  }
  async function send(t: TinhHuong, xemTruoc: boolean) {
    if (!data) return;
    if (t.doi_du_lieu && !xemTruoc && cho !== t.ma) { setCho(t.ma); return; }   // lần bấm đầu: hiện nút xác nhận
    setCho(''); setBusy(t.ma + (xemTruoc ? '-xt' : '-gui'));
    const body = { hv_id: data.hoc_vien.hv_id, ma: t.ma, xem_truoc: xemTruoc, kenh_ep: kenh[t.ma] ?? '', ma_buoi: buoi[t.ma] ?? '', tin: tin[t.ma] ?? '', xac_nhan_doi_du_lieu: t.doi_du_lieu && !xemTruoc };
    const r = await fetch('/api/n8n-gui-thu', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), j = await r.json().catch(() => ({}));
    setBusy('');
    setKq({ ...kq, [t.ma]: r.ok ? j : { ok: false, http: r.status, loi: j.message || 'Lỗi', phan_hoi: null, du_lieu_gui: null } });
    void load(data.hoc_vien.hv_id);
  }
  const h = data?.hoc_vien;
  return (
    <>
      <Card className="mb-4">
        <h2 className="mb-1 mt-0 text-[17px] font-bold text-slate-800">Thử tin Zalo</h2>
        <p className="mb-3 mt-0 text-[13px] text-slate-500">Nhập mã hồ sơ thử (hv_id) để xem trước hoặc gửi thử từng tình huống. Dữ liệu dựng từ hồ sơ thật, bỏ qua mốc ngày và công tắc loại tin; n8n soạn và gửi bằng đúng code chạy thật. Trang thử không đánh dấu "đã gửi" và không đổi bộ đếm nhắc lại. Chỉ hồ sơ đã "Đánh dấu hồ sơ thử".</p>
        <form onSubmit={(e) => { e.preventDefault(); void load(hv); }} className="flex flex-wrap items-end gap-2">
          <label className="grid gap-1 text-[13px] font-bold text-slate-700">Mã hồ sơ (hv_id)<input value={hv} onChange={(e) => setHv(e.target.value)} placeholder="vd 4t3i" className={input} /></label>
          <Button type="submit" size="sm" disabled={busy === 'tai'}>{busy === 'tai' ? 'Đang tải…' : 'Tải'}</Button>
        </form>
        {err ? <div role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 p-2.5 text-sm text-red-800">{err}</div> : null}
        <details className="mt-3 text-[13px]"><summary className="cursor-pointer font-bold text-slate-700">Địa chỉ webhook n8n của trang thử {data ? (data.webhook_da_nhap ? '(đã nhập)' : '(chưa nhập)') : ''}</summary>
          <div className="mt-2 flex flex-wrap items-end gap-2"><input type="url" value={hook} onChange={(e) => setHook(e.target.value)} placeholder="https://…/webhook/lich-hoc-gui-thu" className={`${input} min-w-[320px] flex-1`} /><Button size="sm" onClick={saveHook}>Lưu</Button></div>
          {hookMsg ? <p className="mb-0 mt-1 text-xs text-slate-600">{hookMsg}</p> : null}
        </details>
      </Card>
      {h ? (
        <>
          <Card className="mb-4">
            <div className="grid gap-1 text-sm text-slate-700 sm:grid-cols-2">
              <div><strong>{h.ho_ten}</strong> · {h.hv_id} · Hạng {h.hang} · {h.sdt}</div>
              <div>Trạng thái: {h.trang_thai} · {h.giai_doan}</div>
              <div>Zalo: {h.da_gan_zalo ? 'đã gắn' : 'chưa gắn'} · Quan tâm OA: {h.quan_tam_oa ? 'có' : 'không'} · Hồ sơ thử: {h.ho_so_thu ? 'có' : 'không'}</div>
              <div>Buổi sắp tới: {h.buoi_sap_toi.length ? h.buoi_sap_toi.slice(0, 4).map((b) => `${b.ten_loai} ${dmy(b.ngay)} ${b.bat_dau}`).join(' · ') : 'chưa có'}</div>
            </div>
          </Card>
          {NHOM.map(([g, title]) => (
            <Card key={g} className="mb-4">
              <h3 className="mb-2 mt-0 text-[15px] font-bold text-slate-800">{title}</h3>
              <div className="grid gap-3">
                {data!.tinh_huong.filter((t) => t.nhom === g).map((t) => {
                  const r = kq[t.ma];
                  return (
                    <div key={t.ma} className="rounded-lg border border-slate-200 p-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0"><div className="text-sm font-bold text-slate-800">{t.ma} · {t.ten} <span className={`ml-1 rounded px-1.5 py-0.5 text-[11px] font-bold ${t.doi_du_lieu ? 'bg-red-100 text-red-800' : 'bg-slate-100 text-slate-700'}`}>{t.doi_du_lieu ? 'Đổi dữ liệu thật' : 'Chỉ gửi tin'}</span></div><div className="text-xs text-slate-500">Khi nào: {t.khi_nao}</div></div>
                        <div className="flex flex-wrap items-center gap-2">
                          <select aria-label={`Kênh ${t.ma}`} value={kenh[t.ma] ?? ''} onChange={(e) => setKenh({ ...kenh, [t.ma]: e.target.value })} className={input}><option value="">Theo cài đặt</option><option value="chi_oa">Chỉ OA</option><option value="nhom">Ép gửi nhóm nhân viên</option></select>
                          <Button size="sm" variant="secondary" onClick={() => send(t, true)} disabled={!!busy}>{busy === t.ma + '-xt' ? 'Đang soạn…' : 'Xem trước'}</Button>
                          <Button size="sm" onClick={() => send(t, false)} disabled={!!busy}>{busy === t.ma + '-gui' ? 'Đang gửi…' : cho === t.ma ? 'Xác nhận gửi (đổi dữ liệu thật)' : 'Gửi thử'}</Button>
                        </div>
                      </div>
                      {t.chon_buoi ? <label className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-600">Buổi:<select value={buoi[t.ma] ?? ''} onChange={(e) => setBuoi({ ...buoi, [t.ma]: e.target.value })} className={input}><option value="">— Chọn buổi thật —</option>{h.buoi_sap_toi.map((b) => <option key={b.ma_buoi} value={b.ma_buoi}>{b.ten_loai} {dmy(b.ngay)} {b.bat_dau}–{b.ket_thuc} ({b.ma_buoi})</option>)}</select></label> : null}
                      {t.nhom === 'tin' ? <textarea value={tin[t.ma] ?? ''} onChange={(e) => setTin({ ...tin, [t.ma]: e.target.value })} rows={2} placeholder="Nội dung học viên nhắn" className="mt-2 w-full rounded-lg border border-slate-300 p-2 text-sm" /> : null}
                      {r ? (
                        <div className={`mt-2 rounded-lg border p-2 text-[13px] ${r.ok ? 'border-emerald-200 bg-emerald-50' : 'border-red-200 bg-red-50'}`}>
                          <div className="font-bold">{r.ok ? 'OK' : 'Lỗi'}{r.phan_hoi?.kenh ? ` · kênh ${r.phan_hoi.kenh}` : ''}{r.phan_hoi?.da_gui !== undefined ? ` · ${r.phan_hoi.da_gui ? 'đã gửi' : 'chưa gửi (xem trước)'}` : ''}{r.loi ? ` · ${r.loi}` : ''}</div>
                          {Array.isArray(r.phan_hoi?.tin) ? r.phan_hoi.tin.map((x: any, i: number) => <div key={i} className="mt-1 whitespace-pre-line rounded bg-white p-2"><div className="text-[11px] font-bold uppercase text-slate-500">Đến: {x.den}</div>{x.text}{Array.isArray(x.nut) && x.nut.length ? <div className="mt-1 text-xs text-slate-600">Nút: {x.nut.join(' · ')}</div> : null}</div>) : null}
                          {r.du_lieu_gui ? <details className="mt-1"><summary className="cursor-pointer text-xs text-slate-600">Dữ liệu đã gửi n8n</summary><pre className="mt-1 max-h-64 overflow-auto rounded bg-white p-2 text-[11px]">{JSON.stringify(r.du_lieu_gui, null, 2)}</pre></details> : null}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </Card>
          ))}
          <Card className="mb-4">
            <h3 className="mb-2 mt-0 text-[15px] font-bold text-slate-800">Nhật ký gửi thử (20 lần gần nhất)</h3>
            {data!.nhat_ky.length ? <ul className="m-0 list-none space-y-1 p-0 text-[13px] text-slate-700">{data!.nhat_ky.map((l, i) => <li key={i}><span className="text-slate-500">{new Date(l.luc).toLocaleString('vi-VN')}</span> · {l.nguoi} · {l.ket_qua}</li>)}</ul> : <p className="m-0 text-sm text-slate-500">Chưa có lần gửi thử nào.</p>}
          </Card>
        </>
      ) : null}
    </>
  );
}
