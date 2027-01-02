'use client';

import { useMemo, useState } from 'react';
import { useFormState, useFormStatus } from 'react-dom';
import { bulkOwnerAction } from '@/app/admin/(shell)/hoc-vien/actions';
import { Tag } from '@/components/ui/Badge';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import Link from 'next/link';
import { LinkButton } from '@/components/ui/Panel';
import { dmyHmVN, numberFormat } from '@/lib/format';
import { adminUrl } from '@/lib/urls';
import { ZALO_MAU, ZALO_NHAN, zaloOaCau } from '@/lib/zalo-oa';
import type { FormState } from '@/types/auth';
import type { StudentItem } from '@/types/student';
import { RowActionMenu } from '@/components/ui/RowActionMenu';

const zaloTag = (z: StudentItem['zaloOa']) => { const t = z?.trang_thai ?? 'chua'; return <span title={zaloOaCau(z)}><Tag tone={ZALO_MAU[t]}>{ZALO_NHAN[t]}</Tag></span>; };
const thieuTruong = (s: StudentItem) => (s.thieuTruong ? <div className="text-xs font-semibold text-amber-700" title="Khóa và hồ sơ đều chưa chọn trường nên chưa gửi link học online">Chưa chọn trường</div> : null);
const examTag = (s: StudentItem) => (s.exam ? <Tag tone={s.exam.ready ? 'ok' : 'neutral'}>{s.exam.ready ? 'Đủ điều kiện' : `Chưa đủ (${s.exam.missing})`}</Tag> : <span className="text-slate-400">—</span>);
const tone = (s: string) => (s === 'Đang học' ? 'info' : ['Đã thi đạt', 'Đã cấp GPLX'].includes(s) ? 'ok' : 'neutral') as 'info' | 'ok' | 'neutral';

function Submit({ label, value }: { label: string; value: string }) {
  const { pending } = useFormStatus();
  return <Button type="submit" name="bulk_action" value={value} variant="secondary" disabled={pending}>{pending ? 'Đang xử lý…' : label}</Button>;
}

/** Danh sách học viên: bảng trên máy tính, thẻ trên điện thoại; quản trị viên tick để gán người phụ trách hàng loạt. */
export function StudentTable({ items, canEdit, admin, showFees, showExam, selectable, bulk }: { items: StudentItem[]; canEdit: boolean; admin?: boolean; showFees: boolean; showExam?: boolean; /** quản lý: tick chọn nhiều hồ sơ (đánh dấu đủ giấy tờ hàng loạt) */ selectable?: boolean; bulk?: { id: number; fullName: string }[] }) {
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [state, action] = useFormState<FormState, FormData>(bulkOwnerAction, {});
  const allOn = useMemo(() => items.length > 0 && items.every((s) => picked.has(s.id)), [items, picked]);
  const toggle = (id: number) => setPicked((p) => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const toggleAll = () => setPicked(allOn ? new Set() : new Set(items.map((s) => s.id)));
  const danger = (s: StudentItem) => admin && s.status !== 'Lưu trữ' ? (
    <RowActionMenu items={[{ href: adminUrl('hoc-vien', { action: 'xoa', id: s.id }), label: 'Lưu trữ' }, { href: adminUrl('hoc-vien', { action: 'xoa-han', id: s.id }), label: 'Xóa học viên', tone: 'danger' }]} />
  ) : null;
  const view = (s: StudentItem) => adminUrl('hoc-vien', { action: 'xem', id: s.id }), edit = (s: StudentItem) => adminUrl('hoc-vien', { action: 'sua', id: s.id });
  const picking = !!(bulk || selectable), showZalo = items.some((s) => s.zaloOa);   // API chỉ trả cho người quản lý
  const box = (s: StudentItem) => picking ? <input type="checkbox" name="bulk_ids" value={s.id} form="bulk-owner" checked={picked.has(s.id)} onChange={() => toggle(s.id)} aria-label={`Chọn ${s.fullName}`} className="h-4 w-4 accent-brand" /> : null;

  return (
    <div>
      {picking ? (
        <form id="bulk-owner" action={action} className="mb-3 flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm">
          <strong aria-live="polite">Đã chọn {picked.size} học viên</strong>
          {bulk ? <><label className="flex items-center gap-2">Gán cho
            <select name="bulk_owner" defaultValue="0" className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm">
              <option value="0">— Bỏ người phụ trách —</option>
              {bulk.map((b) => <option key={b.id} value={b.id}>{b.fullName}</option>)}
            </select>
          </label>
          <Submit label="Gán" value="owner" /></> : null}
          {selectable ? <span className="flex flex-wrap items-center gap-2 border-slate-200 sm:border-l sm:pl-3"><span>Giấy tờ:</span><Submit label="✓ Đủ giấy tờ" value="docs-on" /><Submit label="Bỏ đánh dấu" value="docs-off" /></span> : null}
        </form>
      ) : null}
      {state?.error ? <Alert>{state?.error}</Alert> : state?.ok ? <Alert tone="success">{state?.ok}</Alert> : null}

      {!items.length ? <p className="rounded-xl border border-slate-200 bg-white p-8 text-center text-slate-500">Không có học viên nào phù hợp.</p> : (
        <>
          <div className="hidden overflow-x-auto rounded-xl border border-slate-200 bg-white md:block">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="bg-slate-50 text-xs font-bold uppercase tracking-wide text-slate-500">
                <tr>
                  {picking ? <th className="w-10 px-3 py-2.5"><input type="checkbox" checked={allOn} onChange={toggleAll} aria-label="Chọn tất cả trên trang" className="h-4 w-4 accent-brand" /></th> : null}
                  <th className="px-3 py-2.5">Mã hồ sơ / Họ tên</th><th className="px-3 py-2.5">Hạng</th><th className="whitespace-nowrap px-3 py-2.5">Ngày nhập hồ sơ</th><th className="px-3 py-2.5">SĐT</th><th className="px-3 py-2.5">Ghi chú</th><th className="px-3 py-2.5">Trạng thái</th>{showZalo ? <th className="whitespace-nowrap px-3 py-2.5">Zalo trung tâm</th> : null}{showExam ? <th className="px-3 py-2.5">Điều kiện thi</th> : null}<th className="px-3 py-2.5">Phụ trách</th>
                  {showFees ? <th className="px-3 py-2.5">Học phí</th> : null}<th className="px-3 py-2.5"><span className="sr-only">Thao tác</span></th>
                </tr>
              </thead>
              <tbody>
                {items.map((s) => (
                  <tr key={s.id} className="border-t border-slate-100 align-middle hover:bg-slate-50">
                    {picking ? <td className="px-3 py-2.5">{box(s)}</td> : null}
                    <td className="min-w-[170px] px-3 py-2.5"><Link href={view(s)} className="font-semibold text-brand hover:underline">{s.fullName}</Link><div className="text-xs text-slate-500">{s.profileCode || '—'}</div>{thieuTruong(s)}</td>
                    <td className="px-3 py-2.5">{s.licenseClass}</td><td className="whitespace-nowrap px-3 py-2.5 tabular-nums">{dmyHmVN(s.createdAt) || <span className="text-slate-400">—</span>}</td><td className="whitespace-nowrap px-3 py-2.5">{s.phone}</td><td className="max-w-[260px] px-3 py-2.5 text-slate-600">{s.note ? <span className="line-clamp-2 break-words" title={s.note}>{s.note}</span> : <span className="text-slate-400">—</span>}</td>
                    <td className="px-3 py-2.5"><Tag tone={tone(s.status || 'Đang học')}>{s.status || 'Đang học'}</Tag></td>
                    {showZalo ? <td className="whitespace-nowrap px-3 py-2.5">{zaloTag(s.zaloOa)}</td> : null}
                    {showExam ? <td className="whitespace-nowrap px-3 py-2.5">{examTag(s)}</td> : null}
                    <td className="px-3 py-2.5">{s.owner?.name ?? '—'}</td>
                    {showFees ? <td className="whitespace-nowrap px-3 py-2.5 tabular-nums">{numberFormat(s.paid ?? 0)} / {numberFormat(s.tuitionTotal ?? 0)}</td> : null}
                    <td className="whitespace-nowrap px-3 py-2.5"><div className="flex items-center justify-end gap-1.5"><LinkButton href={view(s)}>Xem</LinkButton>{canEdit ? <LinkButton href={edit(s)}>Sửa</LinkButton> : null}{danger(s)}</div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="m-0 grid list-none gap-3 p-0 md:hidden">
            {items.map((s) => (
              <li key={s.id} className="rounded-xl border border-slate-200 bg-white p-3.5">
                <div className="flex items-start gap-3">
                  {picking ? <div className="pt-1">{box(s)}</div> : null}
                  <div className="min-w-0 flex-1">
                    <Link href={view(s)} className="font-semibold text-brand">{s.fullName}</Link>
                    <div className="text-xs text-slate-500">{s.profileCode || '—'}{s.licenseClass ? ` · Hạng ${s.licenseClass}` : ''}{s.phone ? ` · ${s.phone}` : ''}</div>{thieuTruong(s)}
                  </div>
                  <Tag tone={tone(s.status || 'Đang học')}>{s.status || 'Đang học'}</Tag>
                </div>
                <dl className="mb-0 mt-2.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[13px]">
                  {[['Ngày nhập hồ sơ', dmyHmVN(s.createdAt)], ['Chi nhánh', s.branch], ...(showZalo ? [['Zalo trung tâm', zaloOaCau(s.zaloOa)]] : []), ...(showExam && s.exam ? [['Điều kiện thi', s.exam.ready ? 'Đủ điều kiện' : `Chưa đủ (${s.exam.missing} mục)`]] : []), ['Phụ trách', s.owner?.name], ['Ghi chú', s.note], ...(showFees ? [['Học phí', `${numberFormat(s.paid ?? 0)} / ${numberFormat(s.tuitionTotal ?? 0)}`]] : [])].filter(([, v]) => v).map(([k, v]) => <div key={k} className="contents"><dt className="text-slate-500">{k}</dt><dd className="m-0 break-words text-slate-800">{v}</dd></div>)}
                </dl>
                <div className="mt-3 flex items-center gap-2"><LinkButton href={view(s)}>Xem</LinkButton>{canEdit ? <LinkButton href={edit(s)}>Sửa</LinkButton> : null}{danger(s)}</div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
