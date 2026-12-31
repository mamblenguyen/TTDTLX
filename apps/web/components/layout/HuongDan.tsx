'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import type { HuongDanTrang } from '@/lib/huong-dan';

/** Nút "Hướng dẫn" cạnh tiêu đề: mở 3–4 bước làm việc của trang đang xem. */
export function HuongDan({ h, title }: { h: HuongDanTrang; title: string }) {
  const [mo, setMo] = useState(false), box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!mo) return; box.current?.focus(); const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setMo(false); }; document.addEventListener('keydown', k); return () => document.removeEventListener('keydown', k); }, [mo]);
  return (
    <>
      <button type="button" onClick={() => setMo(true)} className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full border border-slate-300 bg-white px-3 text-[13px] font-semibold text-slate-700 hover:border-brand hover:text-brand"><span aria-hidden="true" className="grid size-4 place-items-center rounded-full bg-brand text-[11px] font-bold text-white">?</span>Hướng dẫn</button>
      {mo ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" onClick={(e) => { if (e.target === e.currentTarget) setMo(false); }}>
          <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={`Hướng dẫn: ${title}`} className="max-h-[90vh] w-full max-w-[520px] overflow-y-auto rounded-2xl bg-white p-5 shadow-xl outline-none">
            <h2 className="mb-1 mt-0 text-[17px] font-bold text-slate-800">Hướng dẫn: {title}</h2>
            <p className="mb-3 mt-0 text-[15px] text-slate-600">{h.de}</p>
            <ol className="m-0 grid list-none gap-2.5 p-0">{h.buoc.map((b, i) => <li key={i} className="flex gap-3 text-[15px] text-slate-800"><span className="grid size-7 shrink-0 place-items-center rounded-full bg-brand-soft text-sm font-bold text-brand">{i + 1}</span><span className="pt-0.5">{b}</span></li>)}</ol>
            {h.luuY ? <p className="mb-0 mt-4 rounded-lg bg-amber-50 p-2.5 text-sm text-amber-900"><strong>Lưu ý:</strong> {h.luuY}</p> : null}
            <div className="mt-4 flex justify-end"><Button onClick={() => setMo(false)}>Đã hiểu</Button></div>
          </div>
        </div>
      ) : null}
    </>
  );
}
