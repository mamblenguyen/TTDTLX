'use client';

import { useMemo, useState } from 'react';
import { useFormState, useFormStatus } from 'react-dom';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Field } from '@/components/ui/Field';
import { MoneyInput } from '@/components/ui/MoneyInput';
import { StudentPicker, type PickStudent } from '@/components/ui/StudentPicker';
import type { FormState } from '@/types/auth';

export interface PayOption { label: string; remaining: number; limit?: number; revision: string; kind: string; schedule?: { remaining: number }[] }
export type PayOptions = Record<string, [string, PayOption][]>;
const vn = (n: number) => n.toLocaleString('vi-VN');
const select = 'block min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm';
const lab = 'mb-1.5 block text-[13px] font-bold text-slate-700';
function Submit({ children }: { children: string }) { const { pending } = useFormStatus(); return <Button type="submit" disabled={pending}>{pending ? 'Đang gửi…' : children}</Button>; }

/**
 * Chọn khoản thanh toán + số tiền (dùng chung cho Thu tiền của nhân viên và Đóng học phí của học viên).
 * Học phí được phân bổ theo hạn đóng, từ đợt còn thiếu sớm nhất; phí khác thu riêng.
 */
export function PaymentChoice({ options, studentId, amountName, defaultAmount }: { options: PayOptions; studentId: string; amountName: string; defaultAmount?: number }) {
  const list = useMemo(() => options[studentId] ?? [], [options, studentId]);
  const [target, setTarget] = useState(''), [mode, setMode] = useState('full'), [custom, setCustom] = useState(defaultAmount ? String(defaultAmount) : '');
  const key = list.some(([k]) => k === target) ? target : list[0]?.[0] ?? '';
  const o = list.find(([k]) => k === key)?.[1] ?? null;
  const limit = o ? (mode === 'custom' ? o.limit || o.remaining : o.remaining) : 0;
  const amount = o ? (mode === 'full' ? String(o.remaining) : mode === 'half' ? String(Math.ceil(o.remaining / 2)) : custom) : '';
  const value = Number(amount), valid = !!o && amount !== '' && Number.isSafeInteger(value) && value > 0 && value <= limit;
  let preview = 'Chọn học viên còn công nợ để thanh toán.';
  if (o) {
    preview = `${o.label} — còn ${vn(o.remaining)} VNĐ. ${valid ? `Lần này đóng ${vn(value)} VNĐ; phần đã chọn còn ${vn(Math.max(0, o.remaining - value))} VNĐ.` : 'Nhập số tiền nguyên dương không vượt khoản còn thiếu.'}`;
    if (valid && o.kind === 'tuition') {
      let left = value; const parts: string[] = [];
      (list.find(([k]) => k === 'tuition')?.[1].schedule ?? o.schedule ?? []).forEach((row, i) => { const a = Math.min(left, row.remaining); if (a > 0) { parts.push(`Đợt ${i + 1}: ${vn(a)} VNĐ (còn ${vn(row.remaining - a)} VNĐ)`); left -= a; } });
      if (parts.length) preview += ` Phân bổ: ${parts.join('; ')}.`;
      preview += ` Tổng học phí còn nợ sau lần này: ${vn(Math.max(0, (o.limit || o.remaining) - value))} VNĐ.`;
    }
  }
  return (
    <div className="mb-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
      <h3 className="mb-1 mt-0 text-[15px] font-bold text-slate-800">Chọn khoản thanh toán</h3>
      <p className="mb-3 mt-0 text-[13px] text-slate-500">Học phí được phân bổ theo hạn đóng, từ đợt còn thiếu sớm nhất. Đóng vượt một đợt sẽ trừ tiếp vào đợt sau. Phí khác được thu riêng.</p>
      <div className="grid gap-x-5 sm:grid-cols-2">
        <div className="mb-3"><label htmlFor="pay-target" className={lab}>Khoản cần đóng</label>
          <select id="pay-target" name="payment_target" required value={key} onChange={(e) => setTarget(e.target.value)} className={select}>{list.map(([k, p]) => <option key={k} value={k}>{p.label} — {vn(p.remaining)} VNĐ</option>)}</select></div>
        <div className="mb-3"><label htmlFor="pay-mode" className={lab}>Cách đóng</label>
          <select id="pay-mode" name="payment_mode" value={mode} onChange={(e) => setMode(e.target.value)} className={select}><option value="full">Đóng đủ phần đã chọn</option><option value="half">Đóng một nửa phần đã chọn</option><option value="custom">Nhập số tiền khác</option></select></div>
      </div>
      <input type="hidden" name="payment_revision" value={o?.revision ?? ''} />
      <div className="mb-2 max-w-sm"><label htmlFor="pay-amount" className={lab}>Số tiền *</label>
        <MoneyInput id="pay-amount" name={amountName} min={1} max={limit || undefined} required readOnly={mode !== 'custom'} value={amount} onValue={setCustom} className={`${select} tabular-nums read-only:bg-slate-100`} /></div>
      <p role="status" aria-live="polite" className="m-0 text-[13px] text-slate-600">{preview}</p>
    </div>
  );
}

/** Lập phiếu thu: chọn học viên, khoản đóng, ngày, số tiền, hình thức, ghi chú. */
export function CollectForm({ token, students, options, selected, today, action }: { token: string; students: PickStudent[]; options: PayOptions; selected: number; today: string; action: (p: FormState, f: FormData) => Promise<FormState> }) {
  const [state, run] = useFormState<FormState, FormData>(action, {});
  const [sid, setSid] = useState(selected ? String(selected) : ''), [thieu, setThieu] = useState(false);
  return (
    <Card>
      <h2 className="mb-3 mt-0 text-[17px] font-bold text-slate-800">Lập phiếu thu</h2>
      {state?.error ? <Alert>{state.error}</Alert> : null}
      <form action={run} onSubmit={(e) => { if (!sid) { e.preventDefault(); setThieu(true); } }} className="max-w-[900px]">
        <input type="hidden" name="operation_token" value={token} />
        <div className="mb-4"><span className={lab}>Học viên *</span>
          <StudentPicker students={students} value={sid ? Number(sid) : null} onChange={(id) => { setSid(id ? String(id) : ''); setThieu(false); }} placeholder="Gõ tên, số điện thoại hoặc mã hồ sơ" />
          <input type="hidden" name="hoc_vien_id" value={sid} />
          {thieu ? <p role="alert" className="mb-0 mt-1 text-[13px] font-semibold text-red-700">Chọn học viên trước khi thu tiền.</p> : null}
          {sid && !(options[sid] ?? []).length ? <p className="mb-0 mt-1 text-[13px] text-emerald-700">Học viên này không còn khoản nào phải đóng.</p> : null}</div>
        <PaymentChoice options={options} studentId={sid} amountName="so_tien" />
        <div className="grid gap-x-5 sm:grid-cols-2">
          <Field label="Ngày thu *" type="date" name="ngay_thu" required defaultValue={today} />
          <div className="mb-4"><label htmlFor="pay-method" className={lab}>Hình thức</label><select id="pay-method" name="hinh_thuc" className={select}>{['Tiền mặt', 'Chuyển khoản', 'Thẻ/POS'].map((m) => <option key={m}>{m}</option>)}</select></div>
        </div>
        <Field label="Ghi chú" name="ghi_chu" />
        <Submit>Thu tiền</Submit>
      </form>
    </Card>
  );
}
