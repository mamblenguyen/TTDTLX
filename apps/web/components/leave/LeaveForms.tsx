'use client';

import { useState, type ReactNode } from 'react';
import { useFormState, useFormStatus } from 'react-dom';
import { createLeaveAction } from '@/app/admin/(shell)/xin-nghi/actions';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Field } from '@/components/ui/Field';
import type { Options } from '@/lib/biz';
import type { FormState } from '@/types/auth';
import { confirmSubmit } from '@/components/ui/dialog';

function Submit({ children, variant }: { children: string; variant?: 'primary' | 'secondary' | 'danger' }) {
  const { pending } = useFormStatus();
  return <Button type="submit" size="sm" variant={variant} disabled={pending}>{pending ? 'Đang gửi…' : children}</Button>;
}

/** Biểu mẫu một nút có hộp xác nhận (duyệt, từ chối, hủy nghỉ). */
export function ConfirmForm({ action, slotId, message, label, variant }: { action: (f: FormData) => Promise<void>; slotId: number; message: string; label: string; variant?: 'primary' | 'secondary' | 'danger' }) {
  return (
    <form action={action} onSubmit={confirmSubmit(message)}>
      <input type="hidden" name="slot_id" value={slotId} /><Submit variant={variant}>{label}</Submit>
    </form>
  );
}

export interface Conflict { id: number; date: string; start: string; end: string; className: string; type: string; students: number; substitutes: { id: number; name: string }[] }

/** Chọn cách xử lý từng buổi trùng lịch (thay người dạy / dời lịch) rồi duyệt nghỉ. */
export function ResolveForm({ action, slotId, conflicts, stuck }: { action: (f: FormData) => Promise<void>; slotId: number; conflicts: Conflict[]; stuck: boolean }) {
  const [acts, setActs] = useState<Record<number, string>>(() => Object.fromEntries(conflicts.map((x) => [x.id, x.substitutes.length ? 'sub' : 'move'])));
  const dmy = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
  const sel = 'min-h-[36px] rounded-lg border border-slate-300 bg-white px-2 text-sm';
  return (
    <details open={stuck} className="mt-3 text-sm">
      <summary className="cursor-pointer font-semibold text-brand">{stuck ? 'Chọn cách xử lý từng buổi (bắt buộc)' : 'Muốn chọn người thay hoặc dời lịch khác?'}</summary>
      <form action={action} className="mt-3 grid gap-3">
        <input type="hidden" name="slot_id" value={slotId} />
        {conflicts.map((x) => (
          <div key={x.id} className="rounded-lg border border-slate-200 p-3">
            <div className="font-semibold">{dmy(x.date)} · {x.start}–{x.end}</div><div className="text-slate-500">{x.className} · {x.type} · {x.students} học viên</div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <select name={`act[${x.id}]`} value={acts[x.id]} onChange={(e) => setActs({ ...acts, [x.id]: e.target.value })} className={sel} aria-label="Cách xử lý">
                <option value="sub" disabled={!x.substitutes.length}>Thay người dạy{x.substitutes.length ? '' : ' (không có giáo viên rảnh)'}</option><option value="move">Dời lịch</option>
              </select>
              {acts[x.id] === 'sub' ? (
                <select name={`sub[${x.id}]`} className={sel} aria-label="Giáo viên thay">{x.substitutes.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
              ) : (
                <>
                  <input type="date" name={`date[${x.id}]`} defaultValue={x.date} required className={sel} aria-label="Ngày mới" />
                  <input type="time" name={`from[${x.id}]`} defaultValue={x.start} required className={sel} aria-label="Từ giờ" />
                  <input type="time" name={`to[${x.id}]`} defaultValue={x.end} required className={sel} aria-label="Đến giờ" />
                </>
              )}
            </div>
          </div>
        ))}
        <div><Submit>Xử lý các buổi và duyệt nghỉ</Submit></div>
      </form>
    </details>
  );
}

/** Gửi đề nghị / ghi lịch nghỉ dạy. */
export function CreateLeaveForm({ today, teachers, fixedTeacher, title, hint }: { today: string; teachers?: Options; fixedTeacher?: number; title: string; hint: ReactNode }) {
  const [state, run] = useFormState<FormState, FormData>(createLeaveAction, {});
  const [from, setFrom] = useState(today), [to, setTo] = useState(today), [tf, setTf] = useState('07:00'), [tt, setTt] = useState('09:00');
  return (
    <Card className="mb-5">
      <h2 className="mb-2 mt-0 text-[17px] font-bold text-slate-800">{title}</h2><p className="mb-4 mt-0 text-[13px] text-slate-500">{hint}</p>
      {state?.error ? <Alert>{state.error}</Alert> : null}
      <form action={run} className="grid max-w-[1100px] gap-x-5 sm:grid-cols-2">
        {teachers ? (
          <div className="mb-4 sm:col-span-2"><label htmlFor="xn-gv" className="mb-1.5 block text-[13px] font-bold text-slate-700">Giáo viên *</label>
            <select id="xn-gv" name="teacher_id" required className="block min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm sm:max-w-sm">{teachers.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        ) : <input type="hidden" name="teacher_id" value={fixedTeacher} />}
        <Field label="Từ ngày" type="date" name="date_from" min={today} value={from} required onChange={(e) => { setFrom(e.target.value); if (to < e.target.value) setTo(e.target.value); }} />
        <Field label="Đến ngày" type="date" name="date_to" min={today} value={to} required onChange={(e) => setTo(e.target.value)} />
        <Field label="Từ giờ" type="time" name="time_from" value={tf} required onChange={(e) => setTf(e.target.value)} />
        <Field label="Đến giờ" type="time" name="time_to" value={tt} required onChange={(e) => setTt(e.target.value)} />
        <div className="mb-4 sm:col-span-2"><Button size="sm" variant="secondary" onClick={() => { setTf('00:00'); setTt('23:59'); }}>Nghỉ cả ngày</Button></div>
        <div className="mb-4 sm:col-span-2"><label htmlFor="xn-reason" className="mb-1.5 block text-[13px] font-bold text-slate-700">Nội dung *</label><textarea id="xn-reason" name="reason" rows={3} required className="block w-full rounded-lg border border-slate-300 px-3 py-2.5 text-[15px]" /></div>
        <div className="sm:col-span-2"><Submit variant="primary">Lưu</Submit></div>
      </form>
    </Card>
  );
}
