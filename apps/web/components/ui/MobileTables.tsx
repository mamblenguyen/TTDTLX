'use client';
import { useEffect } from 'react';

/** Gắn nhãn cột (data-label) cho các ô của bảng `table.rtable` để CSS hiển thị mỗi dòng thành một thẻ trên điện thoại. Theo dõi cả khi nội dung đổi. */
function label(root: ParentNode) {
  root.querySelectorAll<HTMLTableElement>('table.rtable').forEach((t) => {
    const heads = Array.from(t.querySelectorAll<HTMLElement>('thead th')).map((h) => (h.textContent ?? '').trim());
    t.querySelectorAll<HTMLTableRowElement>('tbody tr').forEach((r) => {
      const cells = Array.from(r.children).filter((c): c is HTMLElement => c instanceof HTMLElement);
      const ok = heads.length > 0 && cells.length === heads.length && !cells.some((c) => c.hasAttribute('colspan'));
      cells.forEach((c, i) => {
        const v = ok ? heads[i] : '';
        if (c.dataset.label !== v) c.dataset.label = v;
        c.classList.toggle('rt-full', !ok);
      });
    });
  });
}

export function MobileTables() {
  useEffect(() => {
    label(document);
    let timer = 0;
    const mo = new MutationObserver(() => { window.clearTimeout(timer); timer = window.setTimeout(() => label(document), 60); });
    mo.observe(document.body, { childList: true, subtree: true });
    return () => { mo.disconnect(); window.clearTimeout(timer); };
  }, []);
  return null;
}
