'use client';

import { useState } from 'react';
import { useFormState, useFormStatus } from 'react-dom';
import { reviewBookingAction } from '@/app/admin/(shell)/lich-nghiep-vu/actions';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import type { Options } from '@/lib/biz';
import type { FormState } from '@/types/auth';

export interface Preview { student: string; type: string; requested: string; reason: string; kind?: string }
const control = 'block min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm';
const lab = 'mb-1.5 block text-[13px] font-bold text-slate-700';
function Submit() { const { pending } = useFormStatus(); return <Button type="submit" disabled={pending}>{pending ? 'Đang lưu…' : 'Lưu'}</Button>; }
const Sel = ({ name, label, options, value, onChange, required }: { name: string; label: string; options: Options; value?: string; onChange?: (v: string) => void; required?: boolean }) => (
  <div className="mb-4"><label htmlFor={`br-${name}`} className={lab}>{label}{required ? ' *' : ''}</label>
    <select id={`br-${name}`} name={name} required={required} {...(onChange ? { value, onChange: (e: React.ChangeEvent<HTMLSelectElement>) => onChange(e.target.value) } : { defaultValue: value })} className={control}>{options.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
);

/** Duyệt đăng ký / học bù / đổi lịch: chọn yêu cầu, quyết định, buổi có sẵn hoặc tạo buổi mới; bảng "Kiểm tra trước khi duyệt" cập nhật theo lựa chọn. */
export function BookingReviewForm({ token, pending, sessions, teachers, vehicles, types, preview }: { token: string; pending: Options; sessions: Options; teachers: Options; vehicles: Options; types: string[]; preview: Record<string, Preview> }) {
  const [state, run] = useFormState<FormState, FormData>(reviewBookingAction, {});
  const [req, setReq] = useState(''), [sess, setSess] = useState(''), [date, setDate] = useState(''), [from, setFrom] = useState(''), [to, setTo] = useState(''), [tid, setTid] = useState(''), [vid, setVid] = useState('');
  const r = preview[req], label = (o: Options, v: string) => o.find(([k]) => k === v)?.[1] ?? '';
  const lines: string[] = [];
  if (r) {
    lines.push(`Học viên: ${r.student} · ${r.type}`, `Học viên đề nghị: ${r.requested}`, `Lý do: ${r.reason}`);
    if (sess) lines.push(`Buổi được xếp: ${label(sessions, sess) || 'Cần chọn buổi còn hiệu lực.'}`);
    else if (['booking', 'makeup', 'reschedule'].includes(r.kind ?? '') || date) lines.push(`Tạo buổi mới: ${date} ${from}–${to}`);
    else lines.push('Nếu để trống buổi có sẵn: ngày, giờ và loại buổi lấy theo đề nghị; bạn chọn giáo viên và xe nếu cần.');
    if (!sess) { if (tid) lines.push(`Giáo viên: ${label(teachers, tid)}`); if (vid) lines.push(`Xe: ${label(vehicles, vid)}`); }
  }
  return (
    <Card className="mb-5">
      <h2 className="mb-2 mt-0 text-[17px] font-bold text-slate-800">Duyệt đăng ký / học bù / đổi lịch</h2>
      <p className="mb-4 mt-0 text-[13px] text-slate-500">Duyệt đăng ký/học bù sẽ liên kết buổi có sẵn hoặc tạo lịch chính thức sau khi kiểm tra trùng. Xin nghỉ không tự cộng giờ; bảo lưu cập nhật trạng thái.</p>
      {state?.error ? <Alert>{state.error}</Alert> : null}
      <form action={run} className="grid max-w-[1100px] gap-x-5 sm:grid-cols-2">
        <input type="hidden" name="operation_token" value={token} /><input type="hidden" name="business_action" value="booking_review" />
        <Sel name="request_id" label="Mã yêu cầu" required options={pending} value={req} onChange={setReq} />
        <Sel name="decision" label="Quyết định" required options={[['approve', 'Duyệt'], ['reject', 'Từ chối']]} />
        <Sel name="session_id" label="Buổi có sẵn (để trống để tạo buổi)" options={sessions} value={sess} onChange={setSess} />
        <div className="mb-4"><label htmlFor="br-date" className={lab}>Ngày buổi mới</label><input id="br-date" type="date" name="session_date" value={date} onChange={(e) => setDate(e.target.value)} className={control} /></div>
        <div className="mb-4"><label htmlFor="br-from" className={lab}>Giờ bắt đầu</label><input id="br-from" type="time" name="time_from" value={from} onChange={(e) => setFrom(e.target.value)} className={control} /></div>
        <div className="mb-4"><label htmlFor="br-to" className={lab}>Giờ kết thúc</label><input id="br-to" type="time" name="time_to" value={to} onChange={(e) => setTo(e.target.value)} className={control} /></div>
        <Sel name="session_type" label="Loại buổi" options={types.map((t): [string, string] => [t, t])} />
        <Sel name="teacher_id" label="Giáo viên (khi tạo buổi mới)" options={teachers} value={tid} onChange={setTid} />
        <Sel name="vehicle_id" label="Xe tập lái" options={vehicles} value={vid} onChange={setVid} />
        <div className="mb-4"><label htmlFor="br-loc" className={lab}>Sân tập</label><input id="br-loc" name="location" className={control} /></div>
        <div className="mb-4 sm:col-span-2"><label htmlFor="br-note" className={lab}>Phản hồi *</label><textarea id="br-note" name="admin_note" rows={3} required className="block w-full rounded-lg border border-slate-300 px-3 py-2.5 text-[15px]" /></div>
        <section aria-live="polite" className="mb-4 rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-sm sm:col-span-2">
          <h3 className="mb-1.5 mt-0 text-sm font-bold text-slate-800">Kiểm tra trước khi duyệt</h3>
          {r ? lines.map((t, i) => <p key={i} className="my-0.5">{t}</p>) : <p className="m-0 text-slate-500">Chọn yêu cầu để xem học viên, buổi gốc và lịch đề nghị.</p>}
        </section>
        <div className="sm:col-span-2"><Submit /></div>
      </form>
    </Card>
  );
}
