'use client';

import { useRouter } from 'next/navigation';

/** Ô chọn ngày: chọn xong chuyển tới trang đó với ?ngay=… (không cần nút "Xem"). */
export function DatePicker({ value, basePath, label = 'Chọn ngày' }: { value: string; basePath: string; label?: string }) {
  const router = useRouter();
  return (
    <label className="flex items-center gap-1.5 text-sm text-slate-600">{label}
      <input type="date" value={value} onChange={(e) => e.target.value && router.push(`${basePath}?ngay=${e.target.value}`)} className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-800" />
    </label>
  );
}
