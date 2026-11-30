'use client';

import { useState } from 'react';
import { useFormState, useFormStatus } from 'react-dom';
import { teacherHubAction } from '@/app/admin/(shell)/giao-vien-nghiep-vu/actions';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Field } from '@/components/ui/Field';
import type { Options } from '@/lib/biz';
import type { FormState } from '@/types/auth';

const WDN = ['', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật'];
const select = 'block min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm';
const lab = 'mb-1.5 block text-[13px] font-bold text-slate-700';
function Submit() { const { pending } = useFormStatus(); return <Button type="submit" disabled={pending}>{pending ? 'Đang lưu…' : 'Lưu lịch cố định'}</Button>; }

/** Khai báo lịch cố định theo thứ trong tuần: các thứ, tối đa 2 khung giờ mỗi ngày, khoảng áp dụng (có mẫu sẵn: hết tháng, tháng sau, 3 tháng tới). */
export function WeeklyForm({ token, teachers, today, presets }: { token: string; teachers: Options; today: string; presets: Record<string, [string, string]> }) {
  const [state, run] = useFormState<FormState, FormData>(teacherHubAction, {});
  const [from, setFrom] = useState(today), [to, setTo] = useState(presets.thang[1]);
  return (
    <Card className="mb-5">
      <h2 className="mb-2 mt-0 text-[17px] font-bold text-slate-800">Khai báo lịch cố định theo thứ trong tuần</h2>
      <p className="mb-4 mt-0 text-[13px] text-slate-500">Chọn các thứ giáo viên nhận dạy (hoặc nghỉ), tối đa 2 khung giờ mỗi ngày (ví dụ sáng và chiều), và khoảng thời gian áp dụng. Ngày không thuộc các thứ đã chọn không bị ảnh hưởng.</p>
      {state?.error ? <Alert>{state?.error}</Alert> : null}
      <form action={run} className="grid max-w-[1100px] gap-x-5 sm:grid-cols-2">
        <input type="hidden" name="operation_token" value={token} /><input type="hidden" name="business_action" value="slot_weekly" />
        <div className="mb-4"><label htmlFor="w-teacher" className={lab}>Giáo viên *</label><select id="w-teacher" name="teacher_id" required className={select}>{teachers.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        <div className="mb-4"><label htmlFor="w-type" className={lab}>Loại *</label><select id="w-type" name="slot_type" required className={select}><option value="available">Nhận dạy (chỉ dạy trong các khung giờ này)</option><option value="unavailable">Nghỉ / không nhận dạy</option></select></div>
        <fieldset className="mb-4 rounded-lg border border-slate-200 px-3 pb-2 sm:col-span-2"><legend className="px-1 text-[13px] font-bold text-slate-700">Các thứ trong tuần *</legend>
          <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-sm">{[1, 2, 3, 4, 5, 6, 7].map((n) => <label key={n} className="flex items-center gap-1.5"><input type="checkbox" name="weekdays[]" value={n} className="size-4 accent-brand" />{WDN[n]}</label>)}</div>
        </fieldset>
        <Field label="Khung 1: từ giờ *" type="time" name="time_from" required /><Field label="Khung 1: đến giờ *" type="time" name="time_to" required />
        <Field label="Khung 2: từ giờ (không bắt buộc)" type="time" name="time_from2" /><Field label="Khung 2: đến giờ" type="time" name="time_to2" />
        <div className="mb-4 sm:col-span-2"><label htmlFor="w-preset" className={lab}>Áp dụng trong</label>
          <select id="w-preset" defaultValue="thang" className={`${select} sm:max-w-sm`} onChange={(e) => { const p = presets[e.target.value]; if (p) { setFrom(p[0]); setTo(p[1]); } }}>
            <option value="thang">Đến hết tháng này</option><option value="thangsau">Tháng sau</option><option value="3thang">3 tháng tới</option><option value="tuychon">Tùy chọn (chọn ngày bên dưới)</option>
          </select></div>
        <Field label="Từ ngày *" type="date" name="date_from" required value={from} onChange={(e) => setFrom(e.target.value)} /><Field label="Đến ngày *" type="date" name="date_to" required value={to} onChange={(e) => setTo(e.target.value)} />
        <div className="mb-4 sm:col-span-2"><label htmlFor="w-reason" className={lab}>Ghi chú</label><textarea id="w-reason" name="reason" rows={3} className="block w-full rounded-lg border border-slate-300 px-3 py-2.5 text-[15px]" /></div>
        <div className="sm:col-span-2"><Submit /></div>
      </form>
    </Card>
  );
}
