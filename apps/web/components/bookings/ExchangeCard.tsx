'use client';

import { useFormStatus } from 'react-dom';
import { reviewExchangeAction } from '@/app/admin/(shell)/lich-nghiep-vu/actions';
import { Button } from '@/components/ui/Button';

function Btn({ value, children, danger }: { value: string; children: string; danger?: boolean }) {
  const { pending } = useFormStatus();
  return <Button type="submit" size="sm" variant={danger ? 'danger' : 'primary'} name="decision" value={value} disabled={pending}>{children}</Button>;
}

/** Duyệt / từ chối đổi buổi cùng bài học: giáo viên buổi gốc duyệt trước, giáo viên buổi nhận duyệt sau (quản trị viên duyệt một lần). */
export function ExchangeReviewForm({ id, stage, token, admin }: { id: number; stage: string; token: string; admin: boolean }) {
  const approve = admin ? 'Duyệt và hoàn tất đổi buổi' : stage === 'source' ? 'Duyệt chuyển sang giáo viên buổi nhận' : 'Duyệt nhận học viên';
  return (
    <form action={reviewExchangeAction} className="mt-3 grid gap-3">
      <input type="hidden" name="operation_token" value={token} /><input type="hidden" name="business_action" value="booking_review" /><input type="hidden" name="request_id" value={id} /><input type="hidden" name="approval_stage" value={stage} />
      <div><label htmlFor={`note-${id}`} className="mb-1.5 block text-[13px] font-bold text-slate-700">Ý kiến (bắt buộc khi từ chối)</label><textarea id={`note-${id}`} name="admin_note" rows={2} className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" /></div>
      <div className="flex flex-wrap gap-2"><Btn value="approve">{approve}</Btn><Btn value="reject" danger>Từ chối</Btn></div>
    </form>
  );
}
