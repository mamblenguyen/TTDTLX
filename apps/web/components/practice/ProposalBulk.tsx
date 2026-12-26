'use client';
import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { confirmSubmit } from '@/components/ui/dialog';

const SCOPE = '#hang-proposals';
const EVT = 'proposal-filter';

/**
 * Bộ lọc "Không nợ học phí": ẩn các đề xuất của học viên còn nợ (thẻ có data-owe="1") bằng class `hidden`
 * (không đụng `style.display` mà bộ lọc hạng đang dùng, nên hai bộ lọc chạy cùng lúc).
 */
export function OweFilter() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    document.querySelectorAll<HTMLElement>(`${SCOPE} [data-owe="1"]`).forEach((el) => el.classList.toggle('hidden', on));
    document.body.dataset.proposalNoDebt = on ? '1' : '';
    window.dispatchEvent(new Event(EVT));
  }, [on]);
  return (
    <label className="inline-flex min-h-[32px] cursor-pointer items-center gap-2 rounded-full border border-slate-300 bg-white px-3 text-[13px] font-semibold text-slate-700">
      <input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} className="size-4 accent-brand" />Không nợ học phí
    </label>
  );
}

/**
 * Nút "Duyệt tất cả đang lọc" của một phần (sân thô / sa hình / DAT): chỉ lấy các đề xuất ĐANG HIỆN trên màn hình
 * (sau bộ lọc hạng và bộ lọc nợ học phí) và không bị "Cần chọn lại".
 */
export function BulkApprove({ category, label, back, action }: { category: string; label: string; back: string; action: (f: FormData) => Promise<void> }) {
  const [ids, setIds] = useState<string[]>([]), [noDebt, setNoDebt] = useState(false);
  const scan = useCallback(() => {
    const els = Array.from(document.querySelectorAll<HTMLElement>(`${SCOPE} [data-proposal-group="${category}"] [data-proposal]`));
    setIds(els.filter((el) => el.getClientRects().length > 0 && el.dataset.replan !== '1').map((el) => String(el.dataset.proposal)));
    setNoDebt(document.body.dataset.proposalNoDebt === '1');
  }, [category]);
  useEffect(() => {
    scan();
    window.addEventListener(EVT, scan); window.addEventListener('hang-filter', scan);
    return () => { window.removeEventListener(EVT, scan); window.removeEventListener('hang-filter', scan); };
  }, [scan]);
  if (ids.length < 2) return null;
  return (
    <form action={action} onSubmit={confirmSubmit(`Duyệt ${ids.length} đề xuất ${label} đang hiện? Hệ thống sẽ lưu lịch và báo học viên, thầy một lượt.${noDebt ? ' Học viên còn nợ học phí sẽ được bỏ qua.' : ''}`)} className="inline">
      <input type="hidden" name="category" value={category} /><input type="hidden" name="ids" value={ids.join(',')} /><input type="hidden" name="back" value={back} /><input type="hidden" name="onlyNoDebt" value={noDebt ? '1' : ''} />
      <Button type="submit" size="sm">Duyệt tất cả đang lọc ({ids.length})</Button>
    </form>
  );
}
