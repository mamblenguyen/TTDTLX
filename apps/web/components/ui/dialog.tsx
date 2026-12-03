'use client';

import { useEffect, useRef, useState } from 'react';
import type { FormEvent, MouseEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { Button } from './Button';

interface Req { message: string; kind: 'confirm' | 'alert'; resolve: (ok: boolean) => void }
let push: ((r: Req) => void) | null = null;

/** Hộp thoại thay cho confirm()/alert() của trình duyệt. Tự gắn vào trang ở lần gọi đầu tiên. */
function Host() {
  const [queue, setQueue] = useState<Req[]>([]);
  const okRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { push = (r) => setQueue((q) => [...q, r]); return () => { push = null; }; }, []);
  const cur = queue[0];
  useEffect(() => { if (cur) okRef.current?.focus(); }, [cur]);
  if (!cur) return null;
  const close = (ok: boolean) => { cur.resolve(ok); setQueue((q) => q.slice(1)); };
  const danger = /^xóa|không (thể )?hoàn tác|thay (toàn bộ|dữ liệu)/i.test(cur.message);
  return (
    <div className="fixed inset-0 z-[100] grid place-items-center bg-slate-900/50 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget && cur.kind === 'confirm') close(false); }} onKeyDown={(e) => { if (e.key === 'Escape') close(false); }}>
      <div role="alertdialog" aria-modal="true" aria-label={cur.message} className="w-full max-w-[420px] rounded-xl bg-white p-5 shadow-2xl">
        <p className="m-0 whitespace-pre-line text-[15px] leading-relaxed text-slate-800">{cur.message}</p>
        <div className="mt-5 flex justify-end gap-2.5">
          {cur.kind === 'confirm' ? <Button variant="secondary" onClick={() => close(false)}>Hủy</Button> : null}
          <button ref={okRef} type="button" onClick={() => close(true)} className={`inline-flex min-h-[42px] cursor-pointer items-center rounded-lg border px-4 text-sm font-semibold text-white ${danger ? 'border-red-600 bg-red-600 hover:bg-red-700' : 'border-brand bg-brand hover:bg-brand-hover'}`}>{cur.kind === 'confirm' ? (danger ? 'Đồng ý' : 'Xác nhận') : 'Đã hiểu'}</button>
        </div>
      </div>
    </div>
  );
}

let mounted = false;
function ask(message: string, kind: Req['kind']): Promise<boolean> {
  if (typeof document === 'undefined') return Promise.resolve(false);
  if (!mounted) { mounted = true; createRoot(document.body.appendChild(document.createElement('div'))).render(<Host />); }
  return new Promise((resolve) => {
    const r: Req = { message, kind, resolve };
    // Host vừa gắn thì chờ nó đăng ký xong
    const go = () => (push ? push(r) : setTimeout(go, 10));
    go();
  });
}

export const askConfirm = (message: string) => ask(message, 'confirm');
export const showAlert = (message: string) => ask(message, 'alert').then(() => undefined);

/** onSubmit của biểu mẫu: hỏi bằng hộp thoại, đồng ý thì gửi tiếp. */
export function confirmSubmit(message: string) {
  return (e: FormEvent<HTMLFormElement>) => {
    const form = e.currentTarget;
    if (form.dataset.confirmed) { delete form.dataset.confirmed; return; }
    e.preventDefault();
    void askConfirm(message).then((ok) => { if (ok) { form.dataset.confirmed = '1'; form.requestSubmit(); } });
  };
}

/** onClick của nút gửi biểu mẫu: hỏi trước, đồng ý thì gửi bằng đúng nút này (giữ name/value). */
export function confirmClick(message: string | false | undefined) {
  return (e: MouseEvent<HTMLButtonElement>) => {
    if (!message) return;
    e.preventDefault();
    const btn = e.currentTarget, form = btn.form;
    void askConfirm(message).then((ok) => { if (ok && form) form.requestSubmit(btn); });
  };
}
