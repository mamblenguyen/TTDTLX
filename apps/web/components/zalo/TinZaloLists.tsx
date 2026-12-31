'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Tag } from '@/components/ui/Badge';
import { askConfirm } from '@/components/ui/dialog';
import { adminUrl } from '@/lib/urls';

export interface VaoHocItem { id: number; ten: string; ma: string; sdt: string; hang: string; trang_thai: string; buoi_dau: string; da_bat_dau: boolean; so_buoi: number; thieu: string[] }
export interface TamDungItem { id: number; ten: string; ma: string; sdt: string; trang_thai: string; den: string; ly_do: string; nguoi: string; luc: string }
const dmy = (d: string) => d.split('-').reverse().join('/');
const nut = 'inline-flex min-h-[34px] items-center rounded-lg border border-slate-400 bg-white px-3 text-xs font-semibold text-slate-800 hover:border-brand hover:text-brand';

/** Gọi một nút bấm, trả lời bằng câu của máy chủ. */
export async function goi(url: string, body: unknown = {}): Promise<{ ok: boolean; t: string; loi?: Record<string, string> }> {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null), j = r ? await r.json().catch(() => ({})) : {};
  return { ok: !!r?.ok, t: j.message || (r?.ok ? 'Đã xong.' : 'Chưa thực hiện được. Kiểm tra mạng rồi thử lại.'), loi: j.loi };
}
export const CAU_VAO_HOC = (ten: string) => `Chuyển ${ten} sang "Đang học"?\n\nXác nhận trung tâm đã nhận đủ hồ sơ của học viên. Từ đó học viên nhận đủ các tin nhắc lịch, mời học tiếp và học phí.`;
const Msg = ({ m }: { m: { ok: boolean; t: string } | null }) => (m ? <div role={m.ok ? 'status' : 'alert'} className={`mb-3 rounded-lg border p-3 text-sm font-semibold ${m.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-red-200 bg-red-50 text-red-800'}`}>{m.t}</div> : null);

/** Học viên đã có lịch học nhưng hồ sơ chưa chuyển "Đang học". */
export function VaoHocList({ items }: { items: VaoHocItem[] }) {
  const router = useRouter(), [m, setM] = useState<{ ok: boolean; t: string } | null>(null), [busy, setBusy] = useState(0);
  async function chuyen(x: VaoHocItem) { if (!(await askConfirm(CAU_VAO_HOC(x.ten)))) return; setBusy(x.id); const r = await goi(`/api/students/${x.id}/vao-hoc`); setBusy(0); setM(r); if (r.ok) router.refresh(); }
  return (
    <>
      <p className="mb-3 mt-0 max-w-3xl text-[15px] text-slate-700">Các học viên này đã có lịch học, nhưng hồ sơ chưa chuyển sang &quot;Đang học&quot;. Khi chưa chuyển, học viên không nhận tin mời học tiếp và tin học phí.</p>
      <Msg m={m} />
      {!items.length ? <Card><p className="m-0 text-sm text-slate-600">Không còn học viên nào cần chuyển.</p></Card> : (
        <Card><ul className="m-0 list-none p-0">{items.map((x) => (
          <li key={x.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-slate-100 py-3 first:border-t-0 first:pt-0 last:pb-0">
            <div className="min-w-0 flex-1 basis-60"><strong className="text-[15px] text-slate-800">{x.ten}</strong> <Tag tone={x.da_bat_dau ? 'warn' : 'neutral'}>{x.da_bat_dau ? `Đã học từ ${dmy(x.buoi_dau)}` : `Học từ ${dmy(x.buoi_dau)}`}</Tag>
              <span className="mt-0.5 block text-[13px] text-slate-600">{[x.ma, x.sdt, x.hang ? `Hạng ${x.hang}` : '', `Đang ở "${x.trang_thai}"`, `${x.so_buoi} buổi`].filter(Boolean).join(' · ')}</span>
              {x.thieu.length ? <span className="mt-0.5 block text-[13px] font-semibold text-danger">Hồ sơ còn thiếu {x.thieu.join(', ')}. Bổ sung rồi mới chuyển được.</span> : null}</div>
            <div className="flex flex-wrap gap-2">
              {x.thieu.length ? <a className={nut} href={adminUrl('hoc-vien', { action: 'sua', id: x.id })}>Bổ sung hồ sơ</a> : <Button size="sm" disabled={!!busy} onClick={() => chuyen(x)} aria-label={`Chuyển ${x.ten} sang Đang học`}>{busy === x.id ? 'Đang chuyển…' : 'Chuyển sang Đang học'}</Button>}
              <a className={nut} href={adminUrl('hoc-vien', { action: 'xem', id: x.id })}>Xem hồ sơ</a>
            </div>
          </li>
        ))}</ul></Card>
      )}
    </>
  );
}

/** Học viên đang được tạm dừng tin, để không quên bật lại. */
export function DangTamDung({ items }: { items: TamDungItem[] }) {
  const router = useRouter(), [m, setM] = useState<{ ok: boolean; t: string } | null>(null), [busy, setBusy] = useState(0);
  async function bat(x: TamDungItem) { setBusy(x.id); const r = await goi(`/api/tin-zalo/hoc-vien/${x.id}/tam-dung`, { bat: true }); setBusy(0); setM(r); if (r.ok) router.refresh(); }
  return (
    <>
      <p className="mb-3 mt-0 max-w-3xl text-[15px] text-slate-700">Hệ thống không tự gửi tin Zalo cho các học viên này. Nhân viên tự báo lịch học. Muốn tạm dừng một học viên, mở hồ sơ học viên và bấm &quot;Tạm dừng tin&quot; ở khung Tin Zalo.</p>
      <Msg m={m} />
      {!items.length ? <Card><p className="m-0 text-sm text-slate-600">Không có học viên nào đang tạm dừng tin.</p></Card> : (
        <Card><ul className="m-0 list-none p-0">{items.map((x) => (
          <li key={x.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-slate-100 py-3 first:border-t-0 first:pt-0 last:pb-0">
            <div className="min-w-0 flex-1 basis-60"><strong className="text-[15px] text-slate-800">{x.ten}</strong> <Tag tone="warn">{x.den ? `Dừng đến hết ${dmy(x.den)}` : 'Dừng đến khi bật lại'}</Tag>
              <span className="mt-0.5 block text-[13px] text-slate-600">{[x.ma, x.sdt, x.ly_do ? `Lý do: ${x.ly_do}` : '', `${x.nguoi} dừng lúc ${x.luc}`].filter(Boolean).join(' · ')}</span></div>
            <div className="flex flex-wrap gap-2"><Button size="sm" disabled={!!busy} onClick={() => bat(x)} aria-label={`Bật lại tin cho ${x.ten}`}>{busy === x.id ? 'Đang bật…' : 'Bật lại tin'}</Button><a className={nut} href={adminUrl('hoc-vien', { action: 'xem', id: x.id })}>Xem hồ sơ</a></div>
          </li>
        ))}</ul></Card>
      )}
    </>
  );
}
