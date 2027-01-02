'use client';

import { deleteClassAction } from '@/app/admin/(shell)/lop-hoc/actions';
import { Tag } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { LinkButton } from '@/components/ui/Panel';
import { dmy } from '@/lib/format';
import { adminUrl } from '@/lib/urls';
import type { ClassRow } from '@/types/class';
import { confirmSubmit } from '@/components/ui/dialog';

function DeleteButton({ row }: { row: ClassRow }) {
  return (
    <form action={deleteClassAction.bind(null, row.id)} onSubmit={confirmSubmit(`Xóa lớp "${row.name}"? Thao tác này không hoàn tác được.`)}>
      <Button type="submit" variant="danger" size="sm">Xóa</Button>
    </form>
  );
}

/** Danh sách lớp: bảng trên máy tính, thẻ trên điện thoại. */
export function ClassTable({ rows, isAdmin }: { rows: ClassRow[]; isAdmin: boolean }) {
  if (!rows.length) return <p className="rounded-xl border border-slate-200 bg-white p-8 text-center text-slate-500">Chưa có lớp học nào.</p>;
  const act = (k: ClassRow) => k.canEdit ? <div className="flex gap-1.5"><LinkButton href={adminUrl('lop-hoc', { action: 'sua', id: k.id })}>Sửa</LinkButton>{isAdmin ? <DeleteButton row={k} /> : null}</div> : null;
  const tag = (k: ClassRow) => <Tag tone={k.status === 'Đang mở' ? 'info' : 'neutral'}>{k.status}</Tag>;
  const truong = (k: ClassRow) => k.thieuTruong ? <small className="block font-semibold text-amber-700">{k.truong ? `${k.truong}: chưa có link học online` : 'Chưa chọn trường: chưa gửi link học online'}</small> : k.truong ? <small className="block font-normal text-slate-500">{k.truong}</small> : null;
  return (
    <>
      <div className="hidden overflow-x-auto rounded-xl border border-slate-200 bg-white md:block">
        <table className="w-full border-collapse text-left text-sm">
          <thead className="bg-slate-50 text-xs font-bold uppercase tracking-wide text-slate-500"><tr>{['Tên lớp', 'Hạng', 'Giáo viên', 'Sĩ số', 'Khai giảng', 'Trạng thái'].map((h) => <th key={h} className="px-3 py-2.5">{h}</th>)}<th className="px-3 py-2.5"><span className="sr-only">Thao tác</span></th></tr></thead>
          <tbody>
            {rows.map((k) => (
              <tr key={k.id} className="border-t border-slate-100 hover:bg-slate-50">
                <td className="px-3 py-2.5 font-semibold text-slate-800">{k.name}{truong(k)}</td><td className="px-3 py-2.5">{k.license}</td><td className="px-3 py-2.5">{k.teachers || '—'}</td>
                <td className="px-3 py-2.5 tabular-nums">{k.students} / {k.capacity}</td><td className="whitespace-nowrap px-3 py-2.5">{k.start ? dmy(k.start) : '—'}</td><td className="px-3 py-2.5">{tag(k)}</td><td className="px-3 py-2.5">{act(k)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="m-0 grid list-none gap-3 p-0 md:hidden">
        {rows.map((k) => (
          <li key={k.id} className="rounded-xl border border-slate-200 bg-white p-3.5">
            <div className="flex items-start justify-between gap-2"><div className="font-semibold text-slate-800">{k.name}{truong(k)}</div>{tag(k)}</div>
            <div className="mt-1 text-[13px] text-slate-500">Hạng {k.license} · {k.students} / {k.capacity} học viên{k.start ? ` · Khai giảng ${dmy(k.start)}` : ''}</div>
            {k.teachers ? <div className="mt-0.5 text-[13px] text-slate-500">GV: {k.teachers}</div> : null}
            <div className="mt-3">{act(k)}</div>
          </li>
        ))}
      </ul>
    </>
  );
}
