import type { ReactNode } from 'react';

/** Menu "⋯" cho thao tác ít dùng trên mỗi dòng (xóa, lưu trữ, tắt/bật): bấm để hiện các nút, nằm ngay trong dòng nên không bị bảng che. */
export function RowMenu({ children }: { children: ReactNode }) {
  return (
    <details className="inline-block align-top">
      <summary aria-label="Thao tác khác" className="inline-flex min-h-[34px] cursor-pointer list-none items-center rounded-lg border border-slate-300 bg-white px-2.5 text-sm font-bold text-slate-600 hover:border-brand [&::-webkit-details-marker]:hidden">⋯</summary>
      <div className="mt-1.5 flex flex-wrap gap-1.5">{children}</div>
    </details>
  );
}
