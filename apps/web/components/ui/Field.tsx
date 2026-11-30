import type { InputHTMLAttributes, ReactNode } from 'react';
import { cn } from './cn';
import { PasswordInput } from './PasswordInput';

export interface FieldProps extends InputHTMLAttributes<HTMLInputElement> { label: ReactNode; hint?: ReactNode }

/** Ô nhập có nhãn, dùng chung cho mọi biểu mẫu. */
export function Field({ label, hint, id, className, ...rest }: FieldProps) {
  const fid = id ?? rest.name;
  return (
    <div className="mb-4">
      <label htmlFor={fid} className="mb-1.5 block text-[13px] font-bold text-slate-700">{label}</label>
      {rest.type === 'password' ? <PasswordInput id={fid} {...rest} className={className} /> : <input
        id={fid}
        {...rest}
        className={cn('block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-[15px] text-slate-900 outline-none placeholder:text-slate-400 focus:border-brand focus:ring-2 focus:ring-brand-ring/60', className)}
      />}
      {hint ? <p className="mt-1 text-xs text-slate-500">{hint}</p> : null}
    </div>
  );
}
