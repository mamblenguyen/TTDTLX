'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { adminUrl } from '@/lib/urls';

interface Item { id: number; ngay: string; bat_dau: string; ket_thuc: string; hoc_vien: string; giao_vien: string; tu: string; den: string; can_chon: boolean }

/** Trang Lịch (văn phòng): các buổi DAT đã đặt vừa được gán lại điểm đến theo tỉnh nơi ở khi lên bản mới, để nhân viên kiểm tra. */
export function DiemDenVuaDoi() {
  const [items, setItems] = useState<Item[]>([]);
  useEffect(() => { void fetch('/api/diem-den/vua-doi', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((j) => setItems(j?.items ?? [])).catch(() => undefined); }, []);
  if (!items.length) return null;
  const an = async () => { const r = await fetch('/api/diem-den/an', { method: 'POST' }).catch(() => null); if (r?.ok) setItems([]); };
  return (
    <details className="mb-3 rounded-lg border border-violet-300 bg-violet-50 px-3 py-2 text-sm">
      <summary className="cursor-pointer font-semibold text-violet-950">{items.length} buổi DAT vừa đổi điểm đến theo tỉnh nơi ở của học viên, cần kiểm tra</summary>
      <ul className="m-0 my-2 max-h-72 list-none space-y-1 overflow-y-auto p-0">{items.map((x) => <li key={x.id}><a className="text-brand hover:underline" href={adminUrl('lich-ca-nhan', { event: x.id, ngay: x.ngay })}>{x.ngay.split('-').reverse().join('/')} {x.bat_dau}–{x.ket_thuc}</a> · {x.hoc_vien} · {x.giao_vien}: {x.tu} → <b>{x.den}</b></li>)}</ul>
      <Button size="sm" variant="secondary" onClick={() => void an()}>Đã kiểm tra, ẩn</Button>
    </details>
  );
}
