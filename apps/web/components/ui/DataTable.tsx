import type { ReactNode } from 'react';

export type Cell = ReactNode;
/** Bảng dữ liệu đơn giản: bảng trên máy tính; trên điện thoại mỗi dòng là một thẻ có nhãn cột. Cột có tiêu đề rỗng là cột thao tác. */
/** `hang`: hạng của từng dòng (cùng thứ tự `rows`) để bộ lọc hạng `HangFilter` ẩn/hiện dòng; dùng "*" cho dòng áp dụng mọi hạng. */
export function DataTable({ head, rows, empty = 'Chưa có dữ liệu.', hang }: { head: string[]; rows: Cell[][]; empty?: string; hang?: (string | null | undefined)[] }) {
  if (!rows.length) return <p className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">{empty}</p>;
  return (
    <>
      <div className="hidden overflow-x-auto rounded-xl border border-slate-200 bg-white md:block">
        <table className="w-full border-collapse text-left text-sm">
          <thead className="bg-slate-50 text-xs font-bold uppercase tracking-wide text-slate-500"><tr>{head.map((h, i) => <th key={i} className="px-3 py-2.5">{h}</th>)}</tr></thead>
          <tbody>{rows.map((r, i) => <tr key={i} data-hang={hang ? hang[i] ?? '' : undefined} className="border-t border-slate-100 hover:bg-slate-50">{r.map((c, j) => <td key={j} className="px-3 py-2.5 align-middle">{c}</td>)}</tr>)}</tbody>
        </table>
      </div>
      <ul className="m-0 grid list-none gap-3 p-0 md:hidden">
        {rows.map((r, i) => (
          <li key={i} data-hang={hang ? hang[i] ?? '' : undefined} className="rounded-xl border border-slate-200 bg-white p-3.5">
            <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[13px]">
              {r.map((c, j) => (head[j] ? <div key={j} className="contents"><dt className="text-slate-500">{head[j]}</dt><dd className="m-0 break-words text-slate-800">{c}</dd></div> : <dd key={j} className="col-span-2 m-0 mt-1">{c}</dd>))}
            </dl>
          </li>
        ))}
      </ul>
    </>
  );
}
