'use client';

import { useState } from 'react';
import { useFormState, useFormStatus } from 'react-dom';
import { confirmPaymentAction } from '@/app/admin/(shell)/thanh-toan/actions';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Field } from '@/components/ui/Field';
import type { FormState } from '@/types/auth';
import { PaymentChoice, type PayOption } from './CollectForm';

function Submit() { const { pending } = useFormStatus(); return <Button type="submit" disabled={pending}>{pending ? 'Đang gửi…' : 'Gửi xác nhận thanh toán'}</Button>; }

/** Học viên xác nhận đã thanh toán: chọn khoản, số tiền đã chuyển, mã giao dịch và ảnh/PDF xác nhận. */
export function PayConfirmForm({ token, options, selected }: { token: string; options: [string, PayOption][]; selected: number }) {
  const [state, run] = useFormState<FormState, FormData>(confirmPaymentAction, {});
  const [file, setFile] = useState('');
  return (
    <Card className="mb-5">
      <h2 className="mb-3 mt-0 text-[17px] font-bold text-slate-800">Xác nhận đã thanh toán</h2>
      {state?.error ? <Alert>{state.error}</Alert> : null}
      <form action={run} encType="multipart/form-data" className="max-w-[760px]">
        <input type="hidden" name="operation_token" value={token} />
        <PaymentChoice options={{ [selected]: options }} studentId={String(selected)} amountName="amount" />
        <Field label="Mã giao dịch / ghi chú" name="reference" placeholder="VD: FT123456" />
        <div className="mb-4"><span className="mb-1.5 block text-[13px] font-bold text-slate-700">Ảnh xác nhận thanh toán</span>
          <label htmlFor="payment-proof" className="inline-flex min-h-[42px] cursor-pointer items-center rounded-lg border border-slate-400 bg-white px-4 text-sm font-semibold text-slate-800 hover:border-brand">Chọn ảnh / PDF xác nhận</label>
          <input id="payment-proof" type="file" name="payment_proof" accept="image/jpeg,image/png,image/webp,application/pdf" className="sr-only" onChange={(e) => setFile(e.target.files?.[0]?.name ?? '')} />
          <span aria-live="polite" className="ml-3 text-sm text-slate-500">{file || 'Chưa chọn tệp'}</span>
          <p className="mb-0 mt-1 text-xs text-slate-500">Ảnh chụp giao dịch hoặc PDF biên lai, tối đa theo giới hạn tải lên của website.</p></div>
        <Submit />
      </form>
    </Card>
  );
}
