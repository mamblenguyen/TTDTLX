'use client';

import { useFormStatus } from 'react-dom';
import { Button } from './Button';
import { confirmSubmit } from './dialog';

function Submit({ label, variant, size }: { label: string; variant?: 'primary' | 'secondary' | 'danger'; size?: 'md' | 'sm' }) {
  const { pending } = useFormStatus();
  return <Button type="submit" size={size ?? 'sm'} variant={variant} disabled={pending}>{pending ? 'Đang gửi…' : label}</Button>;
}

/** Biểu mẫu một nút bấm gọi server action; `confirm` (nếu có) hiện hộp xác nhận trước khi gửi. `fields` là các giá trị ẩn gửi kèm. */
export function ConfirmForm({ action, fields, confirm, label, variant, size }: { action: (f: FormData) => Promise<void>; fields: Record<string, string | number>; confirm?: string; label: string; variant?: 'primary' | 'secondary' | 'danger'; size?: 'md' | 'sm' }) {
  return (
    <form action={action} onSubmit={confirm ? confirmSubmit(confirm) : undefined}>
      {Object.entries(fields).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <Submit label={label} variant={variant} size={size} />
    </form>
  );
}
