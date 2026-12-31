'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Tag } from '@/components/ui/Badge';
import { askConfirm } from '@/components/ui/dialog';

export interface OChinh { ma: string; nhan: string; don_vi: string; kieu: 'so' | 'ngay'; min?: number; max?: number; gia_tri: number | string; giai_thich: string; sua: boolean }
export interface TheTin { ma: string; ten: string; bat: boolean; khi_nao: string; dieu_kien: string[]; o: string[]; kenh: string; ghi_chu?: string; bat_tat: boolean }
export interface DieuKienData { duoc_sua: boolean; la_quan_tri: boolean; chung: { cau: string[]; o: string[] }; nhom: { ten: string; tin: TheTin[] }[]; o: Record<string, OChinh>; lich_su?: { luc: string; nguoi: string; gi: string }[] }
type Luu = (body: { o?: Record<string, string>; bat?: Record<string, boolean> }) => Promise<Record<string, string> | null>;

const dmy = (d: string) => d.split('-').reverse().join('/');

/** Các ô của một loại tin: xem số đang dùng, bấm "Thay đổi" mới hiện ô nhập, lỗi hiện ngay dưới ô. */
function NhomO({ ds, luu, ten }: { ds: OChinh[]; luu: Luu; ten: string }) {
  const suaDuoc = ds.filter((o) => o.sua), [mo, setMo] = useState(false), [v, setV] = useState<Record<string, string>>({}), [loi, setLoi] = useState<Record<string, string>>({}), [busy, setBusy] = useState(false);
  if (!suaDuoc.length) return null;
  const bat = () => { setV(Object.fromEntries(suaDuoc.map((o) => [o.ma, String(o.gia_tri)]))); setLoi({}); setMo(true); };
  async function gui(e: React.FormEvent) {
    e.preventDefault();
    const doi = suaDuoc.filter((o) => (v[o.ma] ?? '').trim() !== String(o.gia_tri));
    if (!doi.length) { setMo(false); return; }
    setBusy(true);
    try { const r = await luu({ o: Object.fromEntries(doi.map((o) => [o.ma, (v[o.ma] ?? '').trim()])) }); if (r === null) setMo(false); else setLoi(r); } finally { setBusy(false); }
  }
  if (!mo) return <div className="mt-3"><Button size="sm" variant="secondary" onClick={bat} aria-label={`Thay đổi: ${ten}`}>Thay đổi</Button></div>;
  return (
    <form onSubmit={gui} noValidate className="mt-3 rounded-lg border border-brand/40 bg-brand/5 p-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {suaDuoc.map((o) => { const id = `o-${ten}-${o.ma}`.replace(/\s+/g, '-'), e = loi[o.ma]; return (
          <div key={o.ma} className="min-w-0">
            <label htmlFor={id} className="block text-sm font-bold text-slate-800">{o.nhan}</label>
            <div className="mt-1 flex items-center gap-2"><input id={id} type={o.kieu === 'ngay' ? 'date' : 'text'} inputMode={o.kieu === 'ngay' ? undefined : 'numeric'} value={v[o.ma] ?? ''} onChange={(x) => { setV({ ...v, [o.ma]: x.target.value }); if (e) { const { [o.ma]: _, ...con } = loi; setLoi(con); } }} aria-invalid={!!e} aria-describedby={`${id}-gt`}
              className={`min-h-[42px] rounded-lg border bg-white px-3 text-base ${o.kieu === 'ngay' ? 'w-44' : 'w-24'} ${e ? 'border-red-500' : 'border-slate-300'}`} /><span className="text-sm text-slate-700">{o.don_vi}</span></div>
            {e ? <p role="alert" className="mb-0 mt-1 text-[13px] font-semibold text-danger">{e}</p> : null}
            <p id={`${id}-gt`} className="mb-0 mt-1 text-[13px] text-slate-600">{o.giai_thich}</p>
          </div>
        ); })}
      </div>
      <div className="mt-3 flex flex-wrap gap-2"><Button type="submit" size="sm" disabled={busy}>{busy ? 'Đang lưu…' : 'Lưu'}</Button><Button size="sm" variant="secondary" disabled={busy} onClick={() => setMo(false)}>Hủy</Button></div>
    </form>
  );
}
const Cau = ({ ds }: { ds: string[] }) => <ul className="m-0 list-disc space-y-1 pl-5 text-sm text-slate-700">{ds.map((c) => <li key={c}>{c}</li>)}</ul>;

/** Trang "Khi nào gửi tin": điều kiện từng loại tin, bật tắt và đổi số ngay tại chỗ. */
export function DieuKienTin({ d0 }: { d0: DieuKienData }) {
  const [d, setD] = useState(d0), [msg, setMsg] = useState<{ t: string; bad?: boolean } | null>(null);
  /** Trả null khi lưu xong; trả lỗi theo ô khi nhập sai (hoặc {} khi người dùng hủy / lỗi chung). */
  const luu: Luu = async (body) => {
    setMsg(null);
    if (body.o && 'chiGuiTuNgay' in body.o) {
      const t = await fetch('/api/tin-zalo/tac-dong', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ngay: body.o.chiGuiTuNgay }) }), j = await t.json().catch(() => ({}));
      if (!t.ok) { if (!j.loi) setMsg({ t: j.message || 'Chưa lưu được. Hãy thử lại.', bad: true }); return j.loi ?? {}; }
      if (!(await askConfirm(`${body.o.chiGuiTuNgay ? `Chỉ gửi tin cho hồ sơ tạo từ ngày ${dmy(body.o.chiGuiTuNgay)}?` : 'Bỏ trống ngày: gửi tin cho MỌI học viên?'}\n\nHiện có ${j.hien_tai} học viên trong diện nhận tin. Sau khi đổi là ${j.sau_khi_doi} học viên.${j.sau_khi_doi > j.hien_tai ? '\nCác học viên thêm vào có thể nhận tin ngay từ sáng mai.' : ''}`))) return {};
    }
    const r = await fetch('/api/tin-zalo/dieu-kien', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null), j = r ? await r.json().catch(() => ({})) : {};
    if (!r || !r.ok) { if (!j.loi) setMsg({ t: j.message || 'Chưa lưu được. Kiểm tra mạng rồi thử lại.', bad: true }); return j.loi ?? {}; }
    setD({ ...j, lich_su: d.lich_su }); setMsg({ t: j.message });
    void fetch('/api/tin-zalo/dieu-kien', { cache: 'no-store' }).then((x) => (x.ok ? x.json() : null)).then((x) => { if (x) setD(x); }).catch(() => undefined);
    return null;
  };
  async function batTat(t: TheTin) {
    if (await askConfirm(t.bat ? `Tắt tin "${t.ten}"?\n\nTừ lượt gửi tới, học viên không nhận tin này nữa. Bật lại lúc nào cũng được.` : `Bật tin "${t.ten}"?\n\nTừ lượt gửi tới, học viên đủ điều kiện sẽ nhận tin này. Tin cũ không gửi bù.${t.ghi_chu ? `\n\nLưu ý: ${t.ghi_chu}` : ''}`)) await luu({ bat: { [t.ma]: !t.bat } });
  }
  const oCua = (ds: string[]) => ds.map((k) => d.o[k]).filter(Boolean);
  return (
    <>
      <p className="mb-4 mt-0 max-w-3xl text-[15px] text-slate-700">Trang này cho biết hệ thống tự gửi tin Zalo gì, khi nào và cho ai. {d.duoc_sua ? 'Bấm "Thay đổi" để sửa số ngày, hoặc bấm "Tắt" và "Bật" cho từng loại tin.' : 'Bạn đang xem. Cần chỉnh thì nhờ quản trị viên cấp quyền "Chỉnh điều kiện gửi tin Zalo" ở trang Nhân viên.'} Muốn biết một học viên cụ thể vì sao chưa nhận tin, mở hồ sơ học viên và xem khung <b>Tin Zalo</b>.</p>
      {msg ? <div role={msg.bad ? 'alert' : 'status'} className={`sticky top-2 z-20 mb-4 rounded-lg border p-3 text-sm font-semibold shadow ${msg.bad ? 'border-red-200 bg-red-50 text-red-800' : 'border-emerald-200 bg-emerald-50 text-emerald-900'}`}>{msg.t}</div> : null}
      <Card className="mb-5">
        <h2 className="mb-2 mt-0 text-base font-bold text-slate-800">Áp dụng cho mọi tin</h2>
        <Cau ds={d.chung.cau} />
        <NhomO ds={oCua(d.chung.o)} luu={luu} ten="chung" />
      </Card>
      {d.nhom.map((g) => (
        <section key={g.ten} className="mb-5">
          <h2 className="mb-2 mt-0 text-base font-bold text-slate-800">{g.ten}</h2>
          <div className="grid items-start gap-3 lg:grid-cols-2">
            {g.tin.map((t) => (
              <Card key={t.ma} className={t.bat ? '' : 'bg-slate-50'}>
                <div className="mb-1 flex flex-wrap items-center gap-2"><h3 className="m-0 text-[15px] font-bold text-slate-800">{t.ten}</h3><Tag tone={t.bat ? 'ok' : 'neutral'}>{t.bat ? 'Đang gửi' : 'Đang tắt'}</Tag>
                  {t.bat_tat ? <span className="ml-auto"><Button size="sm" variant="secondary" onClick={() => batTat(t)} aria-label={`${t.bat ? 'Tắt' : 'Bật'} tin ${t.ten}`}>{t.bat ? 'Tắt' : 'Bật'}</Button></span> : null}</div>
                <p className="mb-2 mt-0 text-sm text-slate-600"><b>Gửi lúc:</b> {t.khi_nao}</p>
                <Cau ds={t.dieu_kien} />
                {t.kenh ? <p className="mb-0 mt-2 text-[13px] text-slate-500">{t.kenh}</p> : null}
                {t.ghi_chu ? <p className="mb-0 mt-2 text-[13px] text-amber-800">{t.ghi_chu}</p> : null}
                {t.o.some((k) => !d.chung.o.includes(k)) ? <NhomO ds={oCua(t.o.filter((k) => !d.chung.o.includes(k)))} luu={luu} ten={t.ma} /> : null}
              </Card>
            ))}
          </div>
        </section>
      ))}
      {d.lich_su?.length ? (
        <Card><h2 className="mb-2 mt-0 text-base font-bold text-slate-800">Các lần thay đổi gần đây</h2>
          <ul className="m-0 list-none space-y-1 p-0 text-sm">{d.lich_su.map((x, i) => <li key={i}><span className="text-slate-500">{x.luc}</span> · <b>{x.nguoi}</b>: {x.gi}</li>)}</ul></Card>
      ) : null}
      {d.la_quan_tri ? <p className="mt-4 text-[13px] text-slate-500">Ngày trong tuần gửi tin mời, số buổi mỗi tuần, cách gửi có phí: <a href="/admin/cai-dat-san-tho" className="font-semibold text-brand hover:underline">Cài đặt → Xếp lịch và tích hợp</a>. Ngày nhắc học phí: <a href="/admin/cai-dat" className="font-semibold text-brand hover:underline">Cài đặt → Thông báo</a>.</p> : null}
    </>
  );
}
