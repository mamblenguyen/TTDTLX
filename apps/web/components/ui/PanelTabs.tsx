'use client';

import { useEffect, useState, type ReactNode } from 'react';

export interface PanelTab { id: string; label: ReactNode }

/**
 * Thanh tab cho trang dài. Nội dung các tab đều dựng sẵn ở máy chủ và gắn `data-panel="id1 id2"`;
 * bấm tab chỉ ẩn/hiện, nên các ô nhập ở tab đang ẩn vẫn nằm trong cùng biểu mẫu và được lưu chung. Nhớ tab qua #hash.
 */
export function PanelTabs({ tabs, initial }: { tabs: PanelTab[]; initial: string }) {
  const [cur, setCur] = useState(initial);
  const show = (id: string) => {
    setCur(id);
    document.querySelectorAll<HTMLElement>('[data-panel]').forEach((el) => { el.hidden = !(el.dataset.panel ?? '').split(/\s+/).includes(id); });
  };
  useEffect(() => {
    const h = window.location.hash.slice(1);
    if (h && h !== initial && tabs.some((t) => t.id === h)) show(h);
    const onHash = () => { const x = window.location.hash.slice(1); if (tabs.some((t) => t.id === x)) show(x); };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div role="tablist" className="mb-4 flex gap-1 overflow-x-auto border-b border-slate-200">
      {tabs.map((t) => (
        <button key={t.id} type="button" role="tab" aria-selected={cur === t.id} onClick={() => { show(t.id); history.replaceState(null, '', '#' + t.id); }}
          className={`-mb-px shrink-0 whitespace-nowrap border-b-2 px-3.5 py-2.5 text-sm font-bold ${cur === t.id ? 'border-brand text-brand' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>{t.label}</button>
      ))}
    </div>
  );
}
