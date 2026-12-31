'use client';

import { useFormState, useFormStatus } from 'react-dom';
import { Loi } from './LoiO';
import { MoneyInput } from '@/components/ui/MoneyInput';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import type { BizAction, Fields, FieldSpec } from '@/lib/biz';
import type { FormState } from '@/types/auth';

const control = 'block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-[15px] text-slate-900 outline-none placeholder:text-slate-400 focus:border-brand focus:ring-2 focus:ring-brand-ring/30';

function Submit({ children }: { children: string }) {
  const { pending } = useFormStatus();
  return <Button type="submit" disabled={pending} className="justify-self-start">{pending ? 'Đang gửi…' : children}</Button>;
}

export function BizField({ name, f }: { name: string; f: FieldSpec }) {
  const type = f.type ?? 'text', v = f.value ?? '', id = `f-${name}`.replace(/[^a-zA-Z0-9_-]/g, '_');
  return (
    <div className={type === 'textarea' ? 'mb-4 sm:col-span-2' : 'mb-4'}>
      <label htmlFor={id} className="mb-1.5 block text-[13px] font-bold text-slate-700">{f.label}{f.required ? ' *' : ''}</label>
      {type === 'select' ? <select id={id} name={name} required={f.required} defaultValue={String(v)} className={control}>{(f.options ?? []).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        : type === 'textarea' ? <textarea id={id} name={name} rows={3} required={f.required} defaultValue={String(v)} className={control} />
        : type === 'checkbox' ? <input id={id} type="checkbox" name={name} value="1" defaultChecked={!!v} className="size-4 accent-brand" />
        : type === 'money' ? <MoneyInput id={id} name={name} required={f.required} defaultValue={v} />
        : type === 'csv' ? <input id={id} type="file" name={name} accept=".csv,text/csv" required className="block w-full text-sm" />
        : type === 'file' ? <input id={id} type="file" name={name} accept=".pdf,image/jpeg,image/png,image/webp" required={f.required} className="block w-full text-sm" />
        : <input id={id} type={type} name={name} required={f.required} defaultValue={String(v)} {...(type === 'number' ? { min: 0, step: /(?:_id$|_months$|^minutes$|\[lan_thi\]$)/.test(name) ? 1 : 0.01 } : {})} className={control} />}
      <Loi ten={name} />
    </div>
  );
}

/** Thẻ biểu mẫu nghiệp vụ: gửi bằng server action, hiện lỗi/thành công ngay tại chỗ (token thao tác chống gửi lặp đi kèm). */
export function BizForm({ title, description, action, token, businessAction, fields, hidden = {}, button = 'Lưu' }: { title: string; description?: string; action: BizAction; token: string; businessAction: string; fields: Fields; hidden?: Record<string, string>; button?: string }) {
  const [state, run] = useFormState<FormState, FormData>(action, {});
  return (
    <Card className="mb-5">
      <h2 className="mb-2 mt-0 text-[17px] font-bold text-slate-800">{title}</h2>
      {description ? <p className="mb-4 mt-0 text-[13px] text-slate-500">{description}</p> : null}
      {state?.error ? <Alert>{state?.error}</Alert> : state?.ok ? <Alert tone="success">{state?.ok}</Alert> : null}
      <form action={run} className="grid max-w-[1100px] gap-x-5 sm:grid-cols-2">
        <input type="hidden" name="operation_token" value={token} /><input type="hidden" name="business_action" value={businessAction} />
        {Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
        {Object.entries(fields).map(([k, f]) => <BizField key={k} name={k} f={f} />)}
        <div className="sm:col-span-2"><Submit>{button}</Submit></div>
      </form>
    </Card>
  );
}
