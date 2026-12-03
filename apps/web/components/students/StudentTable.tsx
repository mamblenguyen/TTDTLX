'use client';

import { useMemo, useState } from 'react';
import { useFormState, useFormStatus } from 'react-dom';
import { bulkOwnerAction } from '@/app/admin/(shell)/hoc-vien/actions';
import { Tag } from '@/components/ui/Badge';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { LinkButton } from '@/components/ui/Panel';
import { numberFormat } from '@/lib/format';
import { adminUrl } from '@/lib/urls';
import type { FormState } from '@/types/auth';
import type { StudentItem } from '@/types/student';

const tone = (s: string) => (s === 'Đang học' ? 'info' : ['Đã thi đạt', 'Đã cấp GPLX'].includes(s) ? 'ok' : 'neutral') as 'info' | 'ok' | 'neutral';

function Submit() {
  const { pending } = useFormStatus();
  return <Button type="submit" variant="secondary" disabled={pending}>{pending ? 'Đang gán…' : 'Gán'}</Button>;
}

/** Danh sách học viên: bảng trên máy tính, thẻ trên điện thoại; quản trị viên tick để gán người phụ trách hàng loạt. */
export function StudentTable({ items, canEdit, admin, showFees, bulk }: { items: StudentItem[]; canEdit: boolean; admin?: boolean; showFees: boolean; bulk?: { id: number; fullName: string }[] }) {
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [state, action] = useFormState<FormState, FormData>(bulkOwnerAction, {});
  const allOn = useMemo(() => items.length > 0 && items.every((s) => picked.has(s.id)), [items, picked]);
  const toggle = (id: number) => setPicked((p) => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const toggleAll = () => setPicked(allOn ? new Set() : new Set(items.map((s) => s.id)));
  const danger = (s: StudentItem) => admin && s.status !== 'Lưu trữ' ? (
    <details className="relative"><summary aria-label="Thao tác khác" className="inline-flex min-h-[34px] cursor-pointer list-none items-center rounded-lg border border-slate-300 bg-white px-2.5 text-sm font-bold text-slate-600 hover:border-brand">⋯</summary>
      <div className="absolute right-0 z-10 mt-1 flex gap-1.5 rounded-lg border border-slate-200 bg-white p-2 shadow-lg"><LinkButton href={adminUrl('hoc-vien', { action: 'xoa', id: s.id })}>Lưu trữ</LinkButton><LinkButton href={adminUrl('hoc-vien', { action: 'xoa-han', id: s.id })}>Xóa</LinkButton></div></details>
  ) : null;
  const view = (s: StudentItem) => adminUrl('hoc-vien', { action: 'xem', id: s.id }), edit = (s: StudentItem) => adminUrl('hoc-vien', { action: 'sua', id: s.id });
  const box = (s: StudentItem) => bulk ? <input type="checkbox" name="bulk_ids" value={s.id} form="bulk-owner" checked={picked.has(s.id)} onChange={() => toggle(s.id)} aria-label={`Chọn ${s.fullName}`} className="h-4 w-4 accent-brand" /> : null;

  return (
    <div>
      {bulk ? (
        <form id="bulk-owner" action={action} className="mb-3 flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm">
          <strong aria-live="polite">Đã chọn {picked.size} học viên</strong>
          <label className="flex items-center gap-2">Gán cho
            <select name="bulk_owner" defaultValue="0" className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm">
              <option value="0">— Bỏ người phụ trách —</option>
              {bulk.map((b) => <option key={b.id} value={b.id}>{b.fullName}</option>)}
            </select>
          </label>
          <Submit />
        </form>
      ) : null}
      {state?.error ? <Alert>{state?.error}</Alert> : state?.ok ? <Alert tone="success">{state?.ok}</Alert> : null}

      {!items.length ? <p className="rounded-xl border border-slate-200 bg-white p-8 text-center text-slate-500">Không có học viên nào phù hợp.</p> : (
        <>
          <div className="hidden overflow-x-auto rounded-xl border border-slate-200 bg-white md:block">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="bg-slate-50 text-xs font-bold uppercase tracking-wide text-slate-500">
                <tr>
                  {bulk ? <th className="w-10 px-3 py-2.5"><input type="checkbox" checked={allOn} onChange={toggleAll} aria-label="Chọn tất cả trên trang" className="h-4 w-4 accent-brand" /></th> : null}
                  <th className="px-3 py-2.5">Mã hồ sơ / Họ tên</th><th className="px-3 py-2.5">Hạng</th><th className="px-3 py-2.5">SĐT</th><th className="px-3 py-2.5">Lớp</th><th className="px-3 py-2.5">Trạng thái</th><th className="px-3 py-2.5">Phụ trách</th>
                  {showFees ? <th className="px-3 py-2.5">Học phí</th> : null}<th className="px-3 py-2.5"><span className="sr-only">Thao tác</span></th>
                </tr>
              </thead>
              <tbody>
                {items.map((s) => (
                  <tr key={s.id} className="border-t border-slate-100 align-middle hover:bg-slate-50">
                    {bulk ? <td className="px-3 py-2.5">{box(s)}</td> : null}
                    <td className="min-w-[170px] px-3 py-2.5"><div className="font-semibold text-slate-800">{s.fullName}</div><div className="text-xs text-slate-500">{s.profileCode || '—'}</div></td>
                    <td className="px-3 py-2.5">{s.licenseClass}</td><td className="whitespace-nowrap px-3 py-2.5">{s.phone}</td><td className="px-3 py-2.5">{s.class?.name ?? '—'}</td>
                    <td className="px-3 py-2.5"><Tag tone={tone(s.status || 'Đang học')}>{s.status || 'Đang học'}</Tag></td>
                    <td className="px-3 py-2.5">{s.owner?.name ?? '—'}</td>
                    {showFees ? <td className="whitespace-nowrap px-3 py-2.5 tabular-nums">{numberFormat(s.paid ?? 0)} / {numberFormat(s.tuitionTotal ?? 0)}</td> : null}
                    <td className="whitespace-nowrap px-3 py-2.5"><div className="flex gap-1.5"><LinkButton href={view(s)}>Xem</LinkButton>{canEdit ? <LinkButton href={edit(s)}>Sửa</LinkButton> : null}{danger(s)}</div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="m-0 grid list-none gap-3 p-0 md:hidden">
            {items.map((s) => (
              <li key={s.id} className="rounded-xl border border-slate-200 bg-white p-3.5">
                <div className="flex items-start gap-3">
                  {bulk ? <div className="pt-1">{box(s)}</div> : null}
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-slate-800">{s.fullName}</div>
                    <div className="text-xs text-slate-500">{s.profileCode || '—'}{s.licenseClass ? ` · Hạng ${s.licenseClass}` : ''}{s.phone ? ` · ${s.phone}` : ''}</div>
                  </div>
                  <Tag tone={tone(s.status || 'Đang học')}>{s.status || 'Đang học'}</Tag>
                </div>
                <dl className="mb-0 mt-2.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[13px]">
                  {[['Lớp', s.class?.name], ['Chi nhánh', s.branch], ['Phụ trách', s.owner?.name], ['Ghi chú', s.note], ...(showFees ? [['Học phí', `${numberFormat(s.paid ?? 0)} / ${numberFormat(s.tuitionTotal ?? 0)}`]] : [])].filter(([, v]) => v).map(([k, v]) => <div key={k} className="contents"><dt className="text-slate-500">{k}</dt><dd className="m-0 break-words text-slate-800">{v}</dd></div>)}
                </dl>
                <div className="mt-3 flex gap-2"><LinkButton href={view(s)}>Xem</LinkButton>{canEdit ? <LinkButton href={edit(s)}>Sửa</LinkButton> : null}{danger(s)}</div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
