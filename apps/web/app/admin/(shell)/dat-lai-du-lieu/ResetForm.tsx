'use client';

import { useFormStatus } from 'react-dom';
import { Button } from '@/components/ui/Button';

function Submit() {
  const { pending } = useFormStatus();
  return <Button type="submit" variant="danger" disabled={pending}>{pending ? 'Đang xóa…' : 'Xóa dữ liệu test'}</Button>;
}

/** Ô gõ cụm xác nhận rồi mới được xóa dữ liệu test. */
export function ResetForm({ action, phrase }: { action: (f: FormData) => Promise<void>; phrase: string }) {
  return (
    <form action={action} className="grid max-w-md gap-3">
      <label className="grid gap-1 text-[13px] font-bold text-slate-700">Gõ <code>{phrase}</code> để xác nhận<input name="confirm" autoComplete="off" required className="rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-[15px] font-normal" /></label>
      <div><Submit /></div>
    </form>
  );
}
