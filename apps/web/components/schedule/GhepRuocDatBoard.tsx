'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Tag } from '@/components/ui/Badge';

/** Trang "Ghép rước DAT": yêu cầu chờ / đã xếp / từ chối-hủy, gợi ý buổi DAT ghép, danh mục điểm đón, cài đặt. Gọi thẳng /api/ghep-ruoc-dat. */
type Tab = 'cho' | 'da_xep' | 'khac' | 'diem' | 'cai_dat';
const TABS: [Tab, string][] = [['cho', 'Chờ ghép rước'], ['da_xep', 'Đã xếp'], ['khac', 'Từ chối / Hủy'], ['diem', 'Điểm đón'], ['cai_dat', 'Cài đặt']];
const KHUNG: Record<string, string> = { sang: 'Sáng', chieu: 'Chiều', toi: 'Tối' };
const TRA_LOI: Record<string, string> = { dong_y: 'Đồng ý', doi_diem_don: 'Xin đổi điểm đón', khong_di: 'Không đi' };
const input = 'min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm';
const dmy = (d?: string | null) => (d ? d.split('-').reverse().join('/') : '');
const map = (lat?: number | null, lng?: number | null) => (lat != null && lng != null ? `https://www.google.com/maps?q=${lat},${lng}` : '');

async function call<T = any>(path: string, method = 'GET', body?: unknown): Promise<{ ok: boolean; data: T; message: string }> {
  try {
    const r = await fetch(`/api/ghep-ruoc-dat${path}`, { method, cache: 'no-store', ...(body !== undefined ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}) });
    const j = await r.json().catch(() => ({}));
    return { ok: r.ok, data: j as T, message: r.ok ? '' : String((j as any)?.message || 'Chưa thực hiện được.') };
  } catch { return { ok: false, data: {} as T, message: 'Mất kết nối, vui lòng thử lại.' }; }
}

export function GhepRuocDatBoard() {
  const [tab, setTab] = useState<Tab>('cho'), [msg, setMsg] = useState<{ t: string; bad?: boolean } | null>(null);
  return (
    <div>
      <p className="mb-3 mt-0 rounded-lg bg-blue-50 px-3.5 py-2.5 text-sm">Rước học viên <b>đăng ký ở Cần Thơ</b> khi học DAT: học viên được đón tại điểm đón chung và học ghép với một học viên đang lái. Học viên đăng ký ở văn phòng tỉnh dùng trang <b>Chờ xếp rước</b> (rước khi học sân thô, cảm ứng, thi).</p>
      <div className="mb-4 flex flex-wrap gap-1.5">{TABS.map(([k, l]) => <Button key={k} size="sm" variant={tab === k ? 'primary' : 'secondary'} onClick={() => { setTab(k); setMsg(null); }}>{l}</Button>)}</div>
      {msg ? <div role="status" className={`mb-3 rounded-lg border p-2.5 text-sm ${msg.bad ? 'border-red-200 bg-red-50 text-red-800' : 'border-emerald-200 bg-emerald-50 text-emerald-900'}`}>{msg.t}</div> : null}
      {tab === 'diem' ? <Points say={setMsg} /> : tab === 'cai_dat' ? <Config say={setMsg} /> : <Rides key={tab} tab={tab} say={setMsg} />}
    </div>
  );
}

type Say = (m: { t: string; bad?: boolean } | null) => void;

function Rides({ tab, say }: { tab: Tab; say: Say }) {
  const [rows, setRows] = useState<any[] | null>(null), [open, setOpen] = useState<number | null>(null);
  const load = useCallback(async () => { const r = await call<any[]>(`/rides?tab=${tab}`); if (r.ok) setRows(r.data); else say({ t: r.message, bad: true }); }, [tab, say]);
  useEffect(() => { void load(); }, [load]);
  async function cancel(id: number) {
    if (!window.confirm('Hủy rước cho học viên này? Học viên vẫn giữ buổi DAT; nếu đã báo học viên thì hệ thống gửi tin hủy.')) return;
    const r = await call(`/rides/${id}/cancel`, 'POST', {}); say(r.ok ? { t: 'Đã hủy rước.' } : { t: r.message, bad: true }); if (r.ok) void load();
  }
  if (!rows) return <Card>Đang tải…</Card>;
  if (!rows.length) return <Card>{tab === 'cho' ? 'Không có học viên nào đang chờ ghép rước.' : 'Chưa có dữ liệu.'}</Card>;
  return (
    <div className="space-y-3">
      {rows.map((r) => (
        <Card key={r.id} className="p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0 text-sm">
              <p className="m-0 font-semibold">{r.hoc_vien.ho_ten} <span className="font-normal text-slate-500">· {r.hoc_vien.hang} · {r.hoc_vien.sdt}{r.hoc_vien.ma_ho_so ? ` · ${r.hoc_vien.ma_ho_so}` : ''}</span> <Tag tone={r.trang_thai === 'da_xep' ? 'ok' : r.trang_thai === 'cho' ? 'warn' : 'neutral'}>{r.trang_thai_ten}</Tag> <span className="text-xs text-slate-500">{r.ma_ghep}</span></p>
              <p className="m-0 mt-1 text-slate-700">Vị trí: {r.vi_tri || '—'}{map(r.lat, r.lng) ? <> · <a className="text-brand hover:underline" href={map(r.lat, r.lng)} target="_blank" rel="noopener noreferrer">bản đồ</a></> : null}{r.ngay_muon || r.khung_muon ? ` · Muốn học: ${dmy(r.ngay_muon)} ${KHUNG[r.khung_muon] ?? ''}` : ''}{tab === 'cho' ? ` · Đã chờ ${r.cho_gio} giờ` : ''}</p>
              {r.buoi ? <p className="m-0 mt-1">Buổi DAT {dmy(r.buoi.ngay)} {r.buoi.bat_dau}–{r.buoi.ket_thuc} · đi {r.buoi.diem_den} · {r.buoi.giao_vien} {r.buoi.sdt_giao_vien} · Xe {r.buoi.xe}{r.gio_don ? <> · <b>Đón {r.gio_don}</b> tại {r.diem_don?.ten ?? '—'}</> : null}</p> : null}
              {r.tra_loi ? <p className="m-0 mt-1 text-slate-600">Học viên trả lời: {TRA_LOI[r.tra_loi] ?? r.tra_loi}{r.tra_loi_ghi_chu ? ` (${r.tra_loi_ghi_chu})` : ''}</p> : null}
              {r.ghi_chu ? <p className="m-0 mt-1 text-xs text-slate-500">{r.ghi_chu}</p> : null}
            </div>
            {tab !== 'khac' ? <div className="flex gap-1.5"><Button size="sm" onClick={() => setOpen(open === r.id ? null : r.id)}>{tab === 'cho' ? 'Xếp' : 'Sửa'}</Button><Button size="sm" variant="danger" onClick={() => void cancel(r.id)}>Hủy</Button></div> : null}
          </div>
          {open === r.id ? <Suggest ride={r} say={say} done={() => { setOpen(null); void load(); }} /> : null}
        </Card>
      ))}
    </div>
  );
}

function Suggest({ ride, say, done }: { ride: any; say: Say; done: () => void }) {
  const [flex, setFlex] = useState(false), [items, setItems] = useState<any[] | null>(null), [pick, setPick] = useState<Record<number, { point: number; gio: string }>>({}), [busy, setBusy] = useState(false);
  useEffect(() => { setItems(null); void call<{ items: any[] }>(`/rides/${ride.id}/suggest?linh_hoat=${flex ? 1 : 0}`).then((r) => { if (r.ok) setItems(r.data.items); else say({ t: r.message, bad: true }); }); }, [ride.id, flex, say]);
  async function assign(s: any) {
    const p = pick[s.session_id] ?? { point: s.diem_khac[0]?.point_id, gio: s.gio_don };
    setBusy(true);
    const r = await call(`/rides/${ride.id}/assign`, 'POST', { sessionId: s.session_id, pointId: p.point, gioDon: p.gio });
    setBusy(false);
    say(r.ok ? { t: `Đã xếp ${ride.hoc_vien.ho_ten} vào buổi DAT ${dmy(s.ngay)} ${s.bat_dau}, đón ${p.gio}. Hệ thống đã báo thầy và gửi tin cho học viên (nếu bật loại tin ghép rước).` } : { t: r.message, bad: true });
    if (r.ok) done();
  }
  return (
    <div className="mt-3 border-t border-slate-200 pt-3">
      <label className="mb-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={flex} onChange={(e) => setFlex(e.target.checked)} className="size-4" />Tìm cả ngày trước và sau ngày học viên muốn (± 1 ngày)</label>
      {!items ? <p className="m-0 text-sm text-slate-500">Đang tìm buổi DAT phù hợp…</p> : !items.length ? <p className="m-0 text-sm text-slate-600">Không có buổi DAT ghép nào còn chỗ, cùng hạng và có điểm đón trong bán kính. Hãy xếp buổi DAT mới cho học viên này hoặc thêm điểm đón.</p> : (
        <div className="space-y-2">
          {items.map((s) => { const p = pick[s.session_id] ?? { point: s.diem_khac[0]?.point_id, gio: s.gio_don }; return (
            <div key={s.session_id} className={`rounded-lg border p-2.5 text-sm ${s.kip_gio ? 'border-slate-200' : 'border-amber-300 bg-amber-50'}`}>
              <p className="m-0 font-semibold">{dmy(s.ngay)} {s.bat_dau}–{s.ket_thuc} · Điểm đến {s.diem_den} · {s.giao_vien} {s.sdt_giao_vien} · Xe {s.xe} {s.can_dat_buoi ? <Tag tone="info">Đặt buổi ghép (còn {s.con_cho} chỗ)</Tag> : <Tag>Buổi của học viên</Tag>} {s.kip_gio ? <Tag tone="ok">Kịp giờ</Tag> : <Tag tone="warn">Không kịp</Tag>}</p>
              {s.ly_do ? <p className="m-0 mt-1 text-xs text-amber-900">{s.ly_do}</p> : null}
              <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_110px_auto] sm:items-end">
                <label className="text-xs font-semibold text-slate-700">Điểm đón
                  <select className={input} value={p.point} onChange={(e) => { const o = s.diem_khac.find((x: any) => x.point_id === Number(e.target.value)); setPick({ ...pick, [s.session_id]: { point: Number(e.target.value), gio: o?.gio_don ?? p.gio } }); }}>
                    {s.diem_khac.map((o: any) => <option key={o.point_id} value={o.point_id}>{o.ma} {o.ten} · cách {String(o.khoang_cach_km).replace('.', ',')} km · đón {o.gio_don}{o.kip_gio ? '' : ' · không kịp'}</option>)}
                  </select>
                </label>
                <label className="text-xs font-semibold text-slate-700">Giờ đón<input className={input} value={p.gio} onChange={(e) => setPick({ ...pick, [s.session_id]: { ...p, gio: e.target.value } })} placeholder="HH:MM" /></label>
                <Button size="sm" disabled={busy} onClick={() => void assign(s)}>Xếp và báo học viên</Button>
              </div>
            </div>
          ); })}
        </div>
      )}
    </div>
  );
}

function Points({ say }: { say: Say }) {
  const blank = { id: 0, ten: '', tinh: '', dia_chi: '', khu_vuc: '', toa_do: '', ghi_chu: '', bat: true };
  const [rows, setRows] = useState<any[] | null>(null), [f, setF] = useState<typeof blank | null>(null), [cfg, setCfg] = useState<{ tinhDiemDen: string[]; diemDenMacDinh: string }>({ tinhDiemDen: [], diemDenMacDinh: 'Cần Thơ' });
  useEffect(() => { void call('/config').then((r) => { if (r.ok) setCfg(r.data); }); }, []);
  const load = useCallback(async () => { const r = await call<any[]>('/points'); if (r.ok) setRows(r.data); }, []);
  useEffect(() => { void load(); }, [load]);
  async function save() {
    if (!f) return;
    const r = await call(f.id ? `/points/${f.id}` : '/points', f.id ? 'PUT' : 'POST', f);
    say(r.ok ? { t: 'Đã lưu điểm đón.' } : { t: r.message, bad: true }); if (r.ok) { setF(null); void load(); }
  }
  return (
    <Card>
      <div className="mb-3 flex items-center justify-between gap-2"><h2 className="m-0 text-base font-bold">Danh mục điểm đón</h2><Button size="sm" onClick={() => setF({ ...blank })}>Thêm điểm đón</Button></div>
      {f ? (
        <div className="mb-4 grid gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-2">
          <label className="text-xs font-semibold">Tên điểm<input className={input} value={f.ten} onChange={(e) => setF({ ...f, ten: e.target.value })} /></label>
          <label className="text-xs font-semibold">Địa chỉ<input className={input} value={f.dia_chi} onChange={(e) => setF({ ...f, dia_chi: e.target.value })} /></label>
          <label className="text-xs font-semibold">Tỉnh<select className={input} value={f.tinh} onChange={(e) => setF({ ...f, tinh: e.target.value })}><option value="">Mặc định ({cfg.diemDenMacDinh})</option>{cfg.tinhDiemDen.map((t) => <option key={t} value={t}>{t}</option>)}</select></label>
          <label className="text-xs font-semibold">Huyện / khu vực<input className={input} value={f.khu_vuc} onChange={(e) => setF({ ...f, khu_vuc: e.target.value })} /></label>
          <label className="text-xs font-semibold">Tọa độ (dán link Google Maps hoặc "vĩ độ, kinh độ")<input className={input} value={f.toa_do} onChange={(e) => setF({ ...f, toa_do: e.target.value })} /></label>
          <label className="text-xs font-semibold sm:col-span-2">Ghi chú (ví dụ "trước cổng chợ")<input className={input} value={f.ghi_chu} onChange={(e) => setF({ ...f, ghi_chu: e.target.value })} /></label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4" checked={f.bat} onChange={(e) => setF({ ...f, bat: e.target.checked })} />Đang dùng</label>
          <div className="flex gap-2 sm:justify-end"><Button size="sm" onClick={() => void save()}>Lưu</Button><Button size="sm" variant="secondary" onClick={() => setF(null)}>Bỏ</Button></div>
        </div>
      ) : null}
      {!rows ? 'Đang tải…' : !rows.length ? <p className="m-0 text-sm text-slate-600">Chưa có điểm đón nào.</p> : (
        <ul className="m-0 list-none divide-y divide-slate-100 p-0 text-sm">{rows.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span><b>{p.code}</b> {p.name} {p.active ? null : <Tag>Tắt</Tag>}<span className="block text-xs text-slate-500">{[p.province || `${cfg.diemDenMacDinh} (mặc định)`, p.area, p.address, p.note].filter(Boolean).join(' · ')} · <a className="text-brand hover:underline" href={map(p.lat, p.lng)} target="_blank" rel="noopener noreferrer">{p.lat}, {p.lng}</a></span></span>
            <Button size="sm" variant="secondary" onClick={() => setF({ id: p.id, ten: p.name, tinh: p.province ?? '', dia_chi: p.address, khu_vuc: p.area, toa_do: `${p.lat}, ${p.lng}`, ghi_chu: p.note, bat: p.active })}>Sửa</Button>
          </li>))}</ul>
      )}
    </Card>
  );
}

function Config({ say }: { say: Say }) {
  const [c, setC] = useState<any | null>(null);
  useEffect(() => { void call('/config').then((r) => { if (r.ok) setC({ ...r.data, trung_tam: r.data.trungTamLat != null ? `${r.data.trungTamLat}, ${r.data.trungTamLng}` : '', vanPhong: (r.data.vanPhong ?? []).join('\n'), tinhDiemDen: (r.data.tinhDiemDen ?? []).join('\n'), tuKhoaTinh: (r.data.tuKhoaTinh ?? []).map((x: any) => `${x.tu} = ${x.tinh}`).join('\n') }); }); }, []);
  async function save() { const r = await call('/config', 'PUT', c); say(r.ok ? { t: 'Đã lưu cài đặt ghép rước DAT.' } : { t: r.message, bad: true }); }
  if (!c) return <Card>Đang tải…</Card>;
  const N = (k: string, label: string) => <label className="text-xs font-semibold">{label}<input className={input} inputMode="decimal" value={String(c[k] ?? '')} onChange={(e) => setC({ ...c, [k]: e.target.value })} /></label>;
  return (
    <Card>
      <label className="mb-3 flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5 size-4" checked={!!c.bat} onChange={(e) => setC({ ...c, bat: e.target.checked })} /><span><b>Bật ghép rước DAT qua Zalo</b><small className="block text-slate-500">Tắt thì hệ thống báo học viên "chưa mở đăng ký rước". Tin báo học viên (W1) và việc báo nhóm còn cần bật loại tin "ghép rước" trong Loại tin.</small></span></label>
      <div className="grid gap-2 sm:grid-cols-3">
        {N('banKinhKm', 'Bán kính tối đa tới điểm đón (km)')}{N('phutDuPhong', 'Phút dự phòng')}{N('gioCanhBao', 'Chờ quá bao nhiêu giờ thì báo nhóm')}
        {N('tocDo', 'Tốc độ trung bình (km/h)')}{N('tocDoXa', 'Tốc độ liên tỉnh (km/h)')}{N('nguongXaKm', 'Quãng dài hơn (km) thì tính liên tỉnh')}
        {N('heSoDuong', 'Hệ số đường bộ (× đường chim bay)')}
        <label className="text-xs font-semibold sm:row-span-2">Văn phòng tỉnh (mỗi dòng một tỉnh; hiện ở ô "Nơi đăng ký" trên hồ sơ học viên)<textarea className={`${input} min-h-[90px] py-1.5`} value={c.vanPhong} onChange={(e) => setC({ ...c, vanPhong: e.target.value })} /></label>
        <label className="text-xs font-semibold sm:row-span-2">Tỉnh điểm đến của buổi DAT (mỗi dòng một tỉnh; dùng cho ô "Điểm đến" trên trang Lịch và tỉnh của điểm đón)<textarea className={`${input} min-h-[90px] py-1.5`} value={c.tinhDiemDen} onChange={(e) => setC({ ...c, tinhDiemDen: e.target.value })} /></label>
        <label className="text-xs font-semibold">Tỉnh mặc định (buổi / điểm đón chưa chọn tỉnh)<input className={input} value={c.diemDenMacDinh ?? ''} onChange={(e) => setC({ ...c, diemDenMacDinh: e.target.value })} /></label>
        <label className="text-xs font-semibold sm:col-span-2">Tọa độ trung tâm (nơi xe xuất phát; dán link Google Maps hoặc "vĩ độ, kinh độ")<input className={input} value={c.trung_tam} onChange={(e) => setC({ ...c, trung_tam: e.target.value })} /></label>
        <label className="text-xs font-semibold sm:col-span-3">Từ khóa địa chỉ → tỉnh nơi ở (mỗi dòng "từ khóa = tỉnh"; dùng để gợi ý tỉnh cho hồ sơ chưa xác nhận; tỉnh phải có trong danh sách tỉnh điểm đến, không thì tính là ngoài vùng)<textarea className={`${input} min-h-[160px] py-1.5 font-mono`} value={c.tuKhoaTinh} onChange={(e) => setC({ ...c, tuKhoaTinh: e.target.value })} /></label>
      </div>
      <p className="mb-0 mt-3 text-xs text-slate-500">Giờ đón = giờ bắt đầu buổi + thời gian xe từ trung tâm tới điểm đón (học viên đang lái chạy quãng đi đón; thầy báo km như bình thường, km tính cho người lái). Chưa nhập tọa độ trung tâm thì giờ đón = giờ bắt đầu buổi.</p>
      <div className="mt-3"><Button onClick={() => void save()}>Lưu cài đặt</Button></div>
    </Card>
  );
}
