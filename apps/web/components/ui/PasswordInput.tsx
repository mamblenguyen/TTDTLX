'use client';

import { useState, type InputHTMLAttributes } from 'react';
import { cn } from './cn';

const base = 'block w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-3 pr-16 text-[15px] text-slate-900 outline-none placeholder:text-slate-400 focus:border-brand focus:ring-2 focus:ring-brand-ring/60';

/** Ô nhập mật khẩu có nút Hiện/Ẩn để người dùng kiểm tra lại điều mình gõ. */
export function PasswordInput({ className, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input {...rest} type={show ? 'text' : 'password'} className={cn(base, className)} />
      <button type="button" onClick={() => setShow((v) => !v)} aria-pressed={show} aria-label={show ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
        className="absolute inset-y-0 right-1 my-1 rounded-md px-2.5 text-xs font-semibold text-brand hover:bg-brand-soft">{show ? 'Ẩn' : 'Hiện'}</button>
    </div>
  );
}
