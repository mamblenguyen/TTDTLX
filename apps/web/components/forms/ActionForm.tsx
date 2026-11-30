'use client';

import type { ReactNode } from 'react';
import { useFormState, useFormStatus } from 'react-dom';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import type { FormState } from '@/types/auth';

function Submit({ children }: { children: string }) {
  const { pending } = useFormStatus();
  return <Button type="submit" disabled={pending}>{pending ? 'Đang lưu…' : children}</Button>;
}

/** Biểu mẫu tổng quát: nội dung (ô nhập) dựng ở máy chủ, gửi bằng server action, hiện lỗi/thành công ngay tại chỗ. */
export function ActionForm({ action, submit, children, className, encType }: { action: (prev: FormState, form: FormData) => Promise<FormState>; submit: string; children: ReactNode; className?: string; encType?: string }) {
  const [state, run] = useFormState<FormState, FormData>(action, {});
  return (
    <form action={run} encType={encType} className={className}>
      {state?.error ? <Alert>{state.error}</Alert> : state?.ok ? <Alert tone="success">{state.ok}</Alert> : null}
      {children}
      <div className="mt-2"><Submit>{submit}</Submit></div>
    </form>
  );
}
