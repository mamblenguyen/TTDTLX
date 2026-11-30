'use client';

import { useRef, useState } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/Button';
import { useOutsideClick } from '@/hooks/useOutsideClick';
import type { BranchFilterData } from '@/types/shell';

/** Bộ lọc chi nhánh: chỉ hiện khi người dùng có từ 2 chi nhánh. Gửi lựa chọn tới trang Chi nhánh (đặt cookie lọc) rồi quay lại trang đang xem. */
export function BranchFilter({ data, csrf, className }: { data: BranchFilterData; csrf: string; className?: string }) {
  const [open, setOpen] = useState(false), ref = useRef<HTMLDivElement>(null), search = useSearchParams().toString(), path = usePathname();
  useOutsideClick(ref, open, () => setOpen(false));
  const sel = data.selected.filter((id) => data.branches.some((b) => b.id === id));
  const label = !sel.length || sel.length === data.branches.length ? 'Tất cả chi nhánh' : sel.length === 1 ? data.branches.find((b) => b.id === sel[0])!.name : `${sel.length} chi nhánh`;
  const setAll = (form: HTMLFormElement, on: boolean) => form.querySelectorAll<HTMLInputElement>('input[name="chi_nhanh[]"]').forEach((i) => { i.checked = on; });
  return (
    <div ref={ref} className={`relative ${className ?? ''}`}>
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="cursor-pointer rounded-full border border-white/30 bg-white/15 px-3.5 py-1.5 text-[13px] leading-snug text-white hover:bg-white/25">{label}</button>
      {open ? (
        <form method="post" action="/admin/chi-nhanh?action=loc" className="absolute right-0 top-full z-50 mt-1.5 w-60 rounded-[10px] bg-white p-3 text-slate-900 shadow-[0_8px_28px_rgba(0,0,0,.25)]">
          <input type="hidden" name="dtlx_qldt_csrf" value={csrf} />
          <input type="hidden" name="back" value={path + (search ? `?${search}` : '')} />
          <h4 className="mb-1.5 text-sm font-bold">Lọc theo chi nhánh</h4>
          <div className="mb-1.5 text-xs">
            <button type="button" className="mr-2 cursor-pointer text-[#1c4f9c] hover:underline" onClick={(e) => setAll(e.currentTarget.form!, true)}>Chọn tất cả</button>
            <button type="button" className="cursor-pointer text-[#1c4f9c] hover:underline" onClick={(e) => setAll(e.currentTarget.form!, false)}>Bỏ chọn</button>
          </div>
          {data.branches.map((b) => <label key={b.id} className="my-1 flex items-center gap-2 text-[13px]"><input type="checkbox" name="chi_nhanh[]" value={b.id} defaultChecked={sel.includes(b.id)} className="size-4 accent-brand" />{b.name}</label>)}
          <Button type="submit" block className="mt-2">Áp dụng</Button>
        </form>
      ) : null}
    </div>
  );
}
