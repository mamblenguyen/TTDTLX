'use client';

import { useState } from 'react';
import { Loi } from '@/components/forms/LoiO';
import { MoneyInput } from '@/components/ui/MoneyInput';
import { chamTien } from '@/lib/tien';
import { FeeSchedule } from './FeeSchedule';

type Cach = '' | 'chua' | 'du' | 'mot_phan' | 'nhieu';
const CACH: [Cach, string, string][] = [['chua', 'Chưa đóng', 'Thu sau ở mục Học phí'], ['du', 'Đóng đủ', 'Cả tổng học phí'], ['mot_phan', 'Đóng một phần', 'Nhập số đã đóng'], ['nhieu', 'Chia nhiều đợt', 'Nhập ngày và số tiền từng đợt']];
const lab = 'mb-1.5 block text-[13px] font-bold text-slate-700', o = 'block min-h-[45px] w-full rounded-lg border border-slate-300 bg-white px-3 text-[15px]';

/** Thêm học viên: hỏi thẳng "đã đóng bao nhiêu" rồi điền giúp các ô học phí (cùng tên ô như biểu mẫu đầy đủ). */
export function HocPhiMoi({ total, today }: { total: string; today: string }) {
  const [cach, setCach] = useState<Cach>(''), [da, setDa] = useState(''), [ngay, setNgay] = useState(today), [han, setHan] = useState('');
  const tong = Number(total) || 0, dong = Number(da) || 0, con = tong - dong;
  const loiDa = da && dong <= 0 ? 'Nhập số tiền đã đóng.' : da && dong >= tong ? 'Bằng hoặc nhiều hơn tổng học phí. Chọn "Đóng đủ" hoặc sửa số tiền.' : '';
  const hop = (cach === 'du' && tong > 0) || (cach === 'mot_phan' && dong > 0 && dong < tong);
  return (
    <fieldset className="mb-4 rounded-[10px] border border-slate-200 bg-slate-50 p-4">
      <legend className="px-1 text-[15px] font-bold text-slate-800">Học viên đã đóng bao nhiêu? {tong > 0 ? <span className="text-red-600">*</span> : null}</legend>
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {CACH.map(([k, l, g]) => (
          <label key={k} className={`flex cursor-pointer items-start gap-2.5 rounded-lg border bg-white p-3 text-sm ${cach === k ? 'border-brand ring-2 ring-brand-ring/30' : 'border-slate-300'}`}>
            <input type="radio" name="da_dong_ui" value={k} required={tong > 0} checked={cach === k} onChange={() => setCach(k)} className="mt-0.5 size-4 accent-brand" /><span><strong className="block text-slate-800">{l}</strong><small className="text-slate-500">{g}</small></span>
          </label>
        ))}
      </div>
      <Loi ten="da_dong_ui" />
      {cach === 'chua' && tong > 0 ? <p className="mb-0 mt-3 rounded-lg bg-amber-50 p-2.5 text-sm text-amber-900">Khi chưa ghi đã đóng đợt 1, học viên <strong>chưa nhận được tin mời học lý thuyết</strong>. Thu tiền xong nhớ ghi vào mục Học phí.</p> : null}
      {cach === 'du' && tong <= 0 ? <p className="mb-0 mt-3 text-sm text-amber-900">Hãy chọn hạng hoặc nhập tổng học phí trước.</p> : null}
      {cach === 'du' || cach === 'mot_phan' ? (
        <div className="mt-3 grid items-start gap-x-5 gap-y-3 sm:grid-cols-2 xl:grid-cols-4">
          {cach === 'mot_phan' ? <div><label htmlFor="da-dong" className={lab}>Số tiền đã đóng *</label><MoneyInput id="da-dong" name="fee_deposit" value={da} onValue={setDa} required error={loiDa} /><Loi ten="fee_deposit" /></div>
            : <div><span className={lab}>Số tiền đã đóng</span><p className="m-0 py-2.5 text-[15px] font-bold tabular-nums text-slate-800">{chamTien(String(tong))} đ</p><input type="hidden" name="fee_deposit" value={tong || ''} /></div>}
          <div><label htmlFor="ngay-dong" className={lab}>Ngày đóng *</label><input id="ngay-dong" type="date" name="fee_deposit_date" required max={today} title="Ngày đóng không được ở tương lai." value={ngay} onChange={(e) => setNgay(e.target.value)} className={o} /><Loi ten="fee_deposit_date" /></div>
          <div><label htmlFor="cach-dong" className={lab}>Hình thức</label><select id="cach-dong" name="fee_deposit_method" className={o}>{['Tiền mặt', 'Chuyển khoản', 'Thẻ/POS'].map((m) => <option key={m}>{m}</option>)}</select></div>
          {cach === 'mot_phan' ? <div><label htmlFor="han-con" className={lab}>Hẹn đóng phần còn lại</label><input id="han-con" type="date" min={ngay || today} title="Ngày hẹn phải sau ngày đóng." data-ten="han_con_lai" value={han} onChange={(e) => setHan(e.target.value)} className={o} /><p className="m-0 mt-1 text-xs text-slate-500">{con > 0 && dong > 0 ? `Còn ${chamTien(String(con))} đ. ` : ''}Có thể để trống.</p><Loi ten="han_con_lai" /></div> : null}
          <p className="m-0 text-[13px] text-slate-600 sm:col-span-2 xl:col-span-4">Lưu xong hệ thống tự lập phiếu thu để in.</p>
        </div>
      ) : null}
      {cach === 'nhieu' ? <div className="mt-3"><FeeSchedule total={total} existing={[]} initialDeposit="" initialDepositDate={today} /></div> : (
        <>
          <input type="hidden" name="fee_installments" value={cach === 'mot_phan' ? '1' : '0'} />
          {hop ? <><input type="hidden" name="fee_dates[]" value={ngay} /><input type="hidden" name="fee_amounts[]" value={cach === 'du' ? tong : dong} /></> : null}
          {hop && cach === 'mot_phan' ? <><input type="hidden" name="fee_dates[]" value={han} /><input type="hidden" name="fee_amounts[]" value={con} /></> : null}
        </>
      )}
    </fieldset>
  );
}
