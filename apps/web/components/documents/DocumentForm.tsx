'use client';

import { useFormState, useFormStatus } from 'react-dom';
import { saveDocumentAction } from '@/app/admin/(shell)/ho-so-so/actions';
import { BizField } from '@/components/forms/BizForm';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { LinkButton } from '@/components/ui/Panel';
import { adminUrl } from '@/lib/urls';
import type { FormState } from '@/types/auth';

export interface DocForm {
  token: string; types: string[]; owners: { label: string; items: { value: string; name: string }[] }[];
  doc: { id: number; owner: string; type: string; no?: string; issue?: string; expiry?: string; issuer?: string; note?: string } | null;
}
const select = 'block min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm';
function Submit() { const { pending } = useFormStatus(); return <Button type="submit" disabled={pending}>{pending ? 'Đang lưu…' : 'Lưu tài liệu'}</Button>; }

/** Thêm / sửa tài liệu hồ sơ của học viên, giáo viên hoặc xe, kèm tệp scan/PDF. */
export function DocumentForm({ id, f }: { id: number; f: DocForm }) {
  const [state, run] = useFormState<FormState, FormData>(saveDocumentAction, {});
  const d = f.doc;
  return (
    <Card>
      <h2 className="mb-3 mt-0 text-[17px] font-bold text-slate-800">Tài liệu hồ sơ</h2>
      {state?.error ? <Alert>{state.error}</Alert> : null}
      <form action={run} encType="multipart/form-data" className="grid max-w-[1100px] gap-x-5 sm:grid-cols-2">
        <input type="hidden" name="operation_token" value={f.token} /><input type="hidden" name="business_action" value="document_save" /><input type="hidden" name="document_id" value={d ? d.id : 0} />
        <div className="mb-4 sm:col-span-2"><label htmlFor="owner_ref" className="mb-1.5 block text-[13px] font-bold text-slate-700">Chủ hồ sơ *</label>
          <select id="owner_ref" name="owner_ref" required defaultValue={d?.owner ?? ''} className={select}><option value="">— Chọn học viên, giáo viên hoặc xe —</option>
            {f.owners.map((g) => <optgroup key={g.label} label={g.label}>{g.items.map((i) => <option key={i.value} value={i.value}>{i.name}</option>)}</optgroup>)}</select></div>
        <div className="mb-4"><label htmlFor="document_type" className="mb-1.5 block text-[13px] font-bold text-slate-700">Loại giấy tờ *</label><select id="document_type" name="document_type" defaultValue={d?.type} className={select}>{f.types.map((v) => <option key={v}>{v}</option>)}</select></div>
        <BizField name="document_no" f={{ label: 'Số giấy tờ', value: d?.no }} />
        <BizField name="issue_date" f={{ label: 'Ngày cấp', type: 'date', value: d?.issue }} /><BizField name="expiry_date" f={{ label: 'Ngày hết hạn', type: 'date', value: d?.expiry }} />
        <div className="sm:col-span-2"><BizField name="issuer" f={{ label: 'Nơi cấp', value: d?.issuer }} /></div>
        <div className="mb-4 sm:col-span-2"><label htmlFor="attachment" className="mb-1.5 block text-[13px] font-bold text-slate-700">File scan/PDF{id ? '' : ' *'}</label><input id="attachment" type="file" name="attachment" accept=".pdf,image/*" required={!id} className="block w-full text-sm" /></div>
        <BizField name="note" f={{ label: 'Ghi chú', type: 'textarea', value: d?.note }} />
        <div className="flex gap-2.5 sm:col-span-2"><Submit /><LinkButton href={adminUrl('ho-so-so')}>Hủy</LinkButton></div>
      </form>
    </Card>
  );
}
