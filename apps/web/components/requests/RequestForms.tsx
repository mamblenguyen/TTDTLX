'use client';

import { useState } from 'react';
import { useFormState, useFormStatus } from 'react-dom';
import { createRequestAction, handleRequestAction } from '@/app/admin/(shell)/yeu-cau/actions';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Field } from '@/components/ui/Field';
import type { FormState } from '@/types/auth';

const select = 'block min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm';
const lab = 'mb-1.5 block text-[13px] font-bold text-slate-700';
function Submit({ children }: { children: string }) { const { pending } = useFormStatus(); return <Button type="submit" disabled={pending}>{pending ? 'Đang gửi…' : children}</Button>; }

const TYPES: [string, string][] = [['leave', 'Xin nghỉ'], ['makeup', 'Đăng ký học bù'], ['reserve', 'Xin bảo lưu'], ['booking', 'Đăng ký lịch học'], ['reschedule', 'Đề nghị đổi lịch học']];

/** Học viên gửi yêu cầu mới. Đổi lịch: chọn buổi gốc rồi chọn buổi thay thế cùng bài học còn chỗ. */
export function StudentRequestForm({ token, sources, choices, sessionTypes }: { token: string; sources: { id: number; label: string }[]; choices: Record<string, { id: number; label: string }[]>; sessionTypes: string[] }) {
  const [state, run] = useFormState<FormState, FormData>(createRequestAction, {});
  const [kind, setKind] = useState('leave'), [source, setSource] = useState('');
  const exchange = kind === 'reschedule', options = choices[source] ?? [];
  return (
    <Card className="mb-5">
      <h2 className="mb-3 mt-0 text-[17px] font-bold text-slate-800">Gửi yêu cầu mới</h2>
      {state?.error ? <Alert>{state.error}</Alert> : null}
      <form action={run} className="grid max-w-[1100px] gap-x-5 sm:grid-cols-2">
        <input type="hidden" name="operation_token" value={token} /><input type="hidden" name="business_action" value="booking_create" />
        <div className="mb-4 sm:col-span-2"><label htmlFor="rq-type" className={lab}>Loại yêu cầu</label>
          <select id="rq-type" name="request_type" value={kind} onChange={(e) => setKind(e.target.value)} className={`${select} sm:max-w-sm`}>{TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        {exchange ? (
          <fieldset className="m-0 mb-2 min-w-0 border-0 p-0 sm:col-span-2">
            <div className="mb-4"><label htmlFor="rq-src" className={lab}>Buổi học muốn đổi</label>
              <select id="rq-src" name="source_session_id" required value={source} onChange={(e) => setSource(e.target.value)} className={select}><option value="">— Chọn buổi học muốn đổi —</option>{sources.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select></div>
            <div className="mb-4"><label htmlFor="rq-tgt" className={lab}>Buổi thay thế cùng bài học, còn chỗ</label>
              <select id="rq-tgt" name="target_session_id" required className={select}><option value="">{options.length ? '— Chọn buổi thay thế —' : source ? 'Không có buổi phù hợp còn chỗ' : '— Chọn buổi gốc trước —'}</option>{options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select>
              <p role="status" aria-live="polite" className="mb-0 mt-1 text-xs text-slate-500">{!source ? 'Chọn buổi muốn đổi để xem lịch các lớp phù hợp.' : options.length ? `Có ${options.length} buổi phù hợp.` : 'Không có buổi nào cùng bài học còn chỗ.'}</p></div>
            <p className="mt-0 text-[13px] text-slate-500">Giáo viên buổi gốc duyệt trước, sau đó giáo viên buổi nhận duyệt. Quản trị viên có thể duyệt một lần để hoàn tất.</p>
          </fieldset>
        ) : (
          <>
            <Field label="Từ ngày" type="date" name="date_from" required /><Field label="Đến ngày" type="date" name="date_to" />
            <Field label="Giờ bắt đầu mong muốn (đăng ký / học bù)" type="time" name="time_from" /><Field label="Giờ kết thúc" type="time" name="time_to" />
            <div className="mb-4"><label htmlFor="rq-st" className={lab}>Loại buổi yêu cầu</label><select id="rq-st" name="session_type" className={select}>{sessionTypes.map((k) => <option key={k}>{k}</option>)}</select></div>
          </>
        )}
        <div className="mb-4 sm:col-span-2"><label htmlFor="rq-reason" className={lab}>{exchange ? 'Ghi chú (không bắt buộc)' : 'Lý do *'}</label><textarea id="rq-reason" name="reason" rows={3} required={!exchange} className="block w-full rounded-lg border border-slate-300 px-3 py-2.5 text-[15px]" /></div>
        <div className="sm:col-span-2"><Submit>Gửi yêu cầu</Submit></div>
      </form>
    </Card>
  );
}

/** Duyệt / từ chối đơn xác nhận thanh toán, kèm phản hồi cho học viên. */
export function HandlePaymentForm({ id }: { id: number }) {
  return (
    <form action={handleRequestAction} className="flex min-w-[220px] flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <input name="admin_note" placeholder="Phản hồi cho học viên" aria-label="Phản hồi" className="min-h-[34px] min-w-0 flex-1 rounded-lg border border-slate-300 px-2.5 text-sm" />
      <Button type="submit" size="sm" name="status" value="approved">Duyệt</Button>
      <Button type="submit" size="sm" variant="danger" name="status" value="rejected">Từ chối</Button>
    </form>
  );
}
