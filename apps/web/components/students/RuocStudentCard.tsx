'use client';

import { useEffect, useState } from 'react';
import { Card } from '@/components/ui/Card';
import { Tag } from '@/components/ui/Badge';
import { adminUrl } from '@/lib/urls';

const dmy = (d?: string | null) => (d ? d.split('-').reverse().join('/') : '');
const TONE: Record<string, 'ok' | 'warn' | 'neutral'> = { da_xep: 'ok', cho: 'warn' };

/** Trang chi tiết học viên (văn phòng): luồng rước theo nơi đăng ký, các chuyến ghép rước DAT và các lượt rước sân thô / cảm ứng / thi. */
export function RuocStudentCard({ id }: { id: number }) {
  const [d, setD] = useState<any | null>(null);
  useEffect(() => { void fetch(`/api/ghep-ruoc-dat/student/${id}`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then(setD).catch(() => undefined); }, [id]);
  if (!d) return null;
  return (
    <Card className="mb-4">
      <h2 className="mb-1 mt-0 text-base font-bold">Rước</h2>
      <p className="mb-3 mt-0 text-sm">Nơi đăng ký: <b>{d.noi_dang_ky}</b> · {d.ruoc === 'khong' ? <Tag>Không rước</Tag> : <Tag tone="info">Có rước</Tag>}<span className="block text-slate-600">{d.luong}</span></p>
      {d.ghep_ruoc_dat.length ? (
        <>
          <h3 className="mb-1 mt-0 text-sm font-bold">Ghép rước khi học DAT <a className="ml-1 text-xs font-normal text-brand hover:underline" href={adminUrl('ghep-ruoc-dat')}>Mở trang Ghép rước DAT</a></h3>
          <ul className="m-0 mb-3 list-none space-y-1 p-0 text-sm">{d.ghep_ruoc_dat.map((r: any) => (
            <li key={r.ma_ghep}><Tag tone={TONE[r.trang_thai] ?? 'neutral'}>{r.trang_thai_ten}</Tag> <span className="text-xs text-slate-500">{r.ma_ghep}</span> {r.buoi ? <>Buổi DAT {dmy(r.buoi.ngay)} {r.buoi.bat_dau}–{r.buoi.ket_thuc} · {r.buoi.giao_vien} {r.buoi.sdt_giao_vien} · Xe {r.buoi.xe}</> : <>{r.ngay ? `Muốn học ${dmy(r.ngay)}` : 'Chưa chọn ngày'}{r.vi_tri ? ` · ${r.vi_tri}` : ''}</>}{r.gio_don ? <> · <b>Đón {r.gio_don}</b>{r.diem_don ? ` tại ${r.diem_don.ten}` : ''}</> : null}{r.tra_loi ? <span className="text-slate-500"> · Học viên: {r.tra_loi === 'dong_y' ? 'đồng ý' : r.tra_loi === 'khong_di' ? 'không đi' : 'xin đổi điểm đón'}</span> : null}</li>
          ))}</ul>
        </>
      ) : null}
      {d.ruoc_tinh.length ? (
        <>
          <h3 className="mb-1 mt-0 text-sm font-bold">Rước khi học sân thô / cảm ứng / thi <a className="ml-1 text-xs font-normal text-brand hover:underline" href={adminUrl('xep-ruoc')}>Mở trang Chờ xếp rước</a></h3>
          <ul className="m-0 list-none space-y-1 p-0 text-sm">{d.ruoc_tinh.map((p: any, i: number) => (
            <li key={i}>{p.loai} {dmy(p.ngay)} · {p.noi_dung} · {p.buoi_dat ? <><Tag tone="ok">Đã ghép</Tag> buổi DAT {dmy(p.buoi_dat.ngay)} {p.buoi_dat.bat_dau}–{p.buoi_dat.ket_thuc} · {p.buoi_dat.giao_vien} {p.buoi_dat.sdt_giao_vien}{p.dia_chi_don ? ` · đón tại ${p.dia_chi_don}` : ''}</> : <Tag tone="warn">Chờ xếp rước</Tag>}</li>
          ))}</ul>
        </>
      ) : null}
      {!d.ghep_ruoc_dat.length && !d.ruoc_tinh.length ? <p className="m-0 text-sm text-slate-500">Chưa có lượt rước nào.</p> : null}
    </Card>
  );
}
