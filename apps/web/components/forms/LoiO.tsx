'use client';

import { createContext, useCallback, useContext, useEffect, useState } from 'react';

/** Lỗi của từng ô (tên ô → câu báo) trong biểu mẫu đang mở; biểu mẫu không dùng thì rỗng. */
export const LoiCtx = createContext<Record<string, string>>({});
export function Loi({ ten }: { ten: string }) {
  const t = useContext(LoiCtx)[ten];
  return t ? <p role="alert" className="mb-0 mt-1 text-[13px] font-semibold text-red-700">{t}</p> : null;
}

type O = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
const tenO = (el: Element) => (el as HTMLElement).dataset.ten || (el as O).name || '';
const cacO = (form: HTMLFormElement) => [...form.querySelectorAll<O>('input,select,textarea')].filter((el) => el.type !== 'hidden' && tenO(el));
/** Mọi ô chưa đúng theo quy tắc của trình duyệt, báo bằng tiếng Việt, mỗi tên một câu. */
export function loiTrongForm(form: HTMLFormElement): Record<string, string> {
  const out: Record<string, string> = {};
  for (const el of cacO(form)) {
    if (el.disabled || el.validity.valid || out[tenO(el)]) continue;
    const v = el.validity, chon = el instanceof HTMLSelectElement || el.type === 'radio';
    out[tenO(el)] = v.customError ? el.validationMessage : v.valueMissing ? (chon ? 'Chưa chọn mục này.' : 'Chưa nhập ô này.') : v.badInput && el.type === 'date' ? 'Ngày chưa đúng.' : v.tooShort ? `Cần ít nhất ${(el as HTMLInputElement).minLength} ký tự.` : el.title || 'Thông tin chưa đúng.';
  }
  return out;
}

/** Gom lỗi để hiện dưới từng ô: tô đỏ, sửa ô nào thì xóa lỗi ô đó, nhảy tới ô lỗi (mở đúng thẻ và phần thu gọn). */
export function useLoiO(getForm: () => HTMLFormElement | null, tuMay?: Record<string, string>, moThe?: (el: HTMLElement) => void) {
  const [loi, setLoi] = useState<Record<string, string>>({});
  const toi = useCallback((ten: string) => {
    const form = getForm(), el = form && cacO(form).find((x) => tenO(x) === ten); if (!el) return;
    moThe?.(el); let d = el.closest('details'); while (d) { d.open = true; d = d.parentElement?.closest('details') ?? null; }
    setTimeout(() => { el.focus({ preventScroll: true }); el.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, 30);
  }, [getForm, moThe]);
  const dat = useCallback((l: Record<string, string>) => {
    setLoi(l); const form = getForm(); if (!form) return;
    const dau = cacO(form).map(tenO).find((t) => l[t]); if (dau) toi(dau);
  }, [getForm, toi]);
  useEffect(() => { if (tuMay && Object.keys(tuMay).length) dat(tuMay); }, [tuMay]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const form = getForm(); if (form) for (const el of cacO(form)) { if (loi[tenO(el)]) el.setAttribute('aria-invalid', 'true'); else el.removeAttribute('aria-invalid'); } });
  const sua = useCallback((e: React.SyntheticEvent) => { const t = tenO(e.target as Element); setLoi((l) => { if (!l[t]) return l; const { [t]: _bo, ...con } = l; return con; }); }, []);
  return { loi, dat, toi, sua };
}

/** Dòng tổng kết ở đầu biểu mẫu: bấm để tới đúng ô. */
export function BangLoi({ loi, nhan, toi }: { loi: Record<string, string>; nhan: Record<string, string>; toi: (ten: string) => void }) {
  const ds = Object.entries(loi); if (!ds.length) return null;
  return (
    <div role="alert" className="mb-4 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900">
      <strong>Chưa lưu được. Có {ds.length} chỗ cần sửa (bấm để tới ô đó):</strong>
      <ul className="mb-0 mt-1.5 list-disc pl-5">{ds.map(([k, t]) => <li key={k}><button type="button" onClick={() => toi(k)} className="text-left font-semibold text-red-800 underline">{nhan[k] ? `${nhan[k]}: ` : ''}{t}</button></li>)}</ul>
    </div>
  );
}
