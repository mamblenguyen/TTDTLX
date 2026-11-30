import type { ButtonHTMLAttributes } from 'react';
import { cn } from './cn';

type Variant = 'primary' | 'secondary' | 'danger';
type Size = 'md' | 'sm';

const VARIANT: Record<Variant, string> = {
  primary: 'border-brand bg-brand text-white hover:border-brand-hover hover:bg-brand-hover active:border-brand-active active:bg-brand-active',
  secondary: 'border-slate-400 bg-white text-slate-800 hover:border-brand hover:bg-brand-soft hover:text-brand',
  danger: 'border-red-300 bg-white text-danger hover:border-danger hover:bg-danger hover:text-white',
};
const SIZE: Record<Size, string> = { md: 'min-h-[42px] px-4 py-2.5 text-sm', sm: 'min-h-[34px] px-3 py-1.5 text-xs' };

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> { variant?: Variant; size?: Size; block?: boolean }

/** Nút bấm dùng chung: biến thể (primary/secondary/danger), cỡ (md/sm), trạng thái hover/active/focus/disabled. */
export function Button({ variant = 'primary', size = 'md', block, className, type = 'button', ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      {...rest}
      className={cn(
        'inline-flex items-center justify-center gap-1.5 rounded-lg border font-semibold transition-colors',
        'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-ring',
        'disabled:cursor-not-allowed disabled:border-slate-300 disabled:bg-slate-100 disabled:text-slate-500',
        VARIANT[variant], SIZE[size], block && 'w-full', className,
      )}
    />
  );
}
