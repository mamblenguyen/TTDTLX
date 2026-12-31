'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Loi } from '@/components/forms/LoiO';
import { MoneyInput } from '@/components/ui/MoneyInput';
import { numberFormat } from '@/lib/format';

export interface FeeRow { date: string; amount: number }
interface Row { date: string; amount: string; deposit?: boolean }
const input = 'block min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm read-only:bg-slate-100';
const lab = 'mb-1 block text-[13px] font-bold text-slate-700';

/** Dựng lại các dòng đợt đóng theo tổng học phí, khoản đóng trước và số đợt (đợt cuối nhận phần dư). Giữ ngày đã nhập của các đợt. */
function build(count: string, pre: number, money: number, prev: Row[], depositDate: string): { rows: Row[]; error?: { field: 'deposit' | 'count'; msg: string } } {
  if (count === 'existing') return { rows: prev };
  const dates = prev.filter((r) => !r.deposit).map((r) => r.date), n = Number(count);
  if (!Number.isSafeInteger(pre) || pre < 0) return { rows: [], error: { field: 'deposit', msg: 'Số tiền đóng trước phải là số nguyên VNĐ không âm.' } };
  if (pre > money) return { rows: [], error: { field: 'deposit', msg: 'Số tiền đóng trước không được lớn hơn tổng học phí.' } };
  if (pre > 0 && pre === money && n !== 0) return { rows: [], error: { field: 'count', msg: 'Đóng trước bằng tổng học phí là đóng đủ một lần: hãy chọn "Không chia đợt".' } };
  if (pre > 0 && pre < money && n === 0) return { rows: [], error: { field: 'count', msg: 'Đóng trước nhỏ hơn tổng học phí: hãy chọn số đợt để chia phần còn lại, hoặc nhập đóng trước bằng tổng học phí.' } };
  if (pre > 0 && pre === money && n === 0) return { rows: [{ date: depositDate, amount: String(pre), deposit: true }] };
  if (n === 0) return { rows: [] };
  const rest = money - pre;
  if (!Number.isSafeInteger(money) || rest < n || money > 9000000000000) return { rows: [], error: { field: 'count', msg: 'Phần học phí còn lại phải là số nguyên VNĐ dương và không nhỏ hơn số đợt đã chọn.' } };
  const base = Math.floor(rest / n), rows: Row[] = pre > 0 ? [{ date: depositDate, amount: String(pre), deposit: true }] : [];
  for (let i = 0; i < n; i++) rows.push({ date: dates[i] ?? '', amount: String(base + (i === n - 1 ? rest % n : 0)) });
  return { rows };
}

/** Lịch đóng học phí: đóng trước, số đợt, tự chia phần còn lại; kiểm tổng các đợt khớp tổng học phí. Gửi fee_installments, fee_deposit, fee_deposit_date, fee_dates[], fee_amounts[]. */
export function FeeSchedule({ total, existing, initialDeposit, initialDepositDate }: { total: string; existing: FeeRow[]; initialDeposit: string; initialDepositDate: string }) {
  const [count, setCount] = useState(existing.length ? 'existing' : '0'), [deposit, setDeposit] = useState(initialDeposit), [depositDate, setDepositDate] = useState(initialDepositDate);
  const [rows, setRows] = useState<Row[]>(existing.map((r) => ({ date: r.date, amount: String(r.amount) })));
  const money = Number(total), pre = deposit === '' ? 0 : Number(deposit), countRef = useRef<HTMLSelectElement>(null);
  const firstRun = useRef(true);
  const built = useMemo(() => build(count, pre, money, rows, depositDate), [count, deposit, total, depositDate]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (firstRun.current) { firstRun.current = false; if (count === 'existing') return; } if (count !== 'existing') setRows(built.rows); }, [built, count]);

  const shown = count === 'existing' ? rows : built.error ? [] : rows;
  const amounts = shown.map((r) => Number(r.amount) || 0), sum = amounts.reduce((a, b) => a + b, 0), diff = money - sum;
  const valid = shown.every((r) => r.amount !== '' && Number.isSafeInteger(Number(r.amount)) && Number(r.amount) > 0);
  const mismatch = shown.length > 0 && (!valid || diff !== 0);
  useEffect(() => {
    countRef.current?.setCustomValidity(built.error?.field === 'count' ? built.error.msg : mismatch ? 'Số tiền từng đợt phải là số nguyên dương và tổng các đợt phải bằng tổng học phí.' : '');
  });
  const hasDeposit = shown.some((r) => r.deposit), k = hasDeposit ? 1 : 0, vnd = (n: number) => numberFormat(n);
  let summary = 'Chưa lập lịch đóng học phí.', explain = '', bad = false;
  if (built.error) { summary = built.error.msg; bad = true; }
  else if (shown.length) {
    summary = `Tổng ${shown.length} dòng: ${vnd(sum)} VNĐ${valid && diff === 0 ? ' — khớp tổng học phí.' : valid ? ` — ${diff > 0 ? 'còn thiếu ' : 'vượt '}${vnd(Math.abs(diff))} VNĐ.` : ' — cần nhập số tiền nguyên dương cho từng đợt.'}`;
    if (count === 'existing' && pre > 0) summary += ' Chọn số đợt để chia lại lịch có khoản đóng trước.';
    if (diff !== 0) { explain = `Tổng các đợt ${vnd(sum)} đ ${diff > 0 ? 'còn thiếu ' : 'vượt '}${vnd(Math.abs(diff))} đ so với tổng học phí ${vnd(money)} đ.`; bad = true; }
    else if (hasDeposit && shown.length === 1) explain = `Đóng đủ một lần: ${vnd(amounts[0])} đ = tổng học phí. Không còn đợt nào phải đóng sau đó.`;
    else {
      const parts = [...(hasDeposit ? [`đóng trước ${vnd(amounts[0])}`] : []), ...amounts.slice(k).map((a, i) => `đợt ${i + 1} ${vnd(a)}`)], n = amounts.length - k;
      explain = `Khớp: tổng học phí ${vnd(money)} đ = ${parts.join(' + ')}.`;
      if (n > 0) { const rest = money - (hasDeposit ? amounts[0] : 0), base = Math.floor(rest / n); explain += ` Còn lại ${vnd(rest)} đ chia ${n} đợt = ${vnd(base)} đ/đợt${rest % n ? ` (đợt cuối ${vnd(amounts[amounts.length - 1])} đ gồm phần dư ${vnd(rest % n)} đ)` : ''}.`; }
    }
  }
  const setRow = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const onDepositDate = (v: string) => { setDepositDate(v); setRows((rs) => rs.map((r) => (r.deposit ? { ...r, date: v } : r))); };
  return (
    <div className="mb-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
      <h3 className="mb-1 mt-0 text-[15px] font-bold text-slate-800">Lịch đóng học phí</h3>
      <p className="mb-3 mt-0 text-[13px] text-slate-500">Đóng trước chính là số đã đóng: khi tạo hồ sơ mới có Đóng trước và ngày đóng trước không ở tương lai, hệ thống tự lập phiếu thu. Phần còn lại chia đều theo số đợt (đợt cuối nhận phần dư). Ngày hạn của các đợt sau đóng trước có thể để trống (“Chưa định ngày”). Tổng các đợt phải bằng tổng học phí.</p>
      <div className="grid gap-x-5 sm:grid-cols-2">
        <div className="mb-3"><label htmlFor="fee-deposit" className={lab}>Đóng trước (VNĐ)</label><MoneyInput id="fee-deposit" name="fee_deposit" value={deposit} onValue={setDeposit} error={built.error?.field === 'deposit' ? built.error.msg : ''} placeholder="Để trống nếu không đóng trước" className={input} /><Loi ten="fee_deposit" /></div>
        <div className="mb-3"><label htmlFor="fee-deposit-date" className={lab}>Ngày đóng trước</label><input id="fee-deposit-date" type="date" name="fee_deposit_date" value={depositDate} onChange={(e) => onDepositDate(e.target.value)} className={input} /><Loi ten="fee_deposit_date" /></div>
      </div>
      <div className="mb-3"><label htmlFor="fee-count" className={lab}>Số đợt đóng (chia phần còn lại sau khi đóng trước)</label>
        <select id="fee-count" ref={countRef} name="fee_installments" value={count} onChange={(e) => setCount(e.target.value)} className={`${input} sm:max-w-md`}>
          {existing.length ? <option value="existing">Lịch đã lưu — có thể chỉnh sửa ({existing.length} đợt)</option> : null}
          <option value="0">Không chia đợt (đóng đủ một lần, hoặc chưa lập lịch)</option>
          {Array.from({ length: 100 }, (_, i) => <option key={i + 1} value={String(i + 1)}>{i + 1} đợt</option>)}
        </select><Loi ten="fee_installments" /></div>
      {shown.map((r, i) => (
        <div key={i} className="grid gap-x-5 sm:grid-cols-2">
          <div className="mb-3"><label className={lab}>{r.deposit ? 'Đóng trước — hạn đóng' : `Hạn đóng đợt ${i + 1 - k} (có thể bỏ trống)`}<input type="date" name="fee_dates[]" value={r.date} onChange={(e) => (r.deposit ? onDepositDate(e.target.value) : setRow(i, { date: e.target.value }))} className={`${input} mt-1 font-normal`} /></label></div>
          <div className="mb-3"><label className={lab}>{r.deposit ? 'Số tiền đóng trước (VNĐ) — khóa theo ô Đóng trước' : 'Số tiền đợt (VNĐ)'}<MoneyInput name="fee_amounts[]" min={1} required value={r.amount} readOnly={!!r.deposit} onValue={(v) => setRow(i, { amount: v })} className={`${input} mt-1 font-normal`} /></label></div>
        </div>
      ))}
      <p aria-live="polite" className={`mb-1 mt-0 text-[13px] ${bad ? 'text-danger' : 'text-slate-600'}`}>{summary}</p>
      <p aria-live="polite" className={`m-0 text-[13px] ${bad ? 'text-danger' : 'text-slate-600'}`}>{explain}</p>
    </div>
  );
}
