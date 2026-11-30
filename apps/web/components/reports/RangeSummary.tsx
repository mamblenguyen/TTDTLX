import { KpiGrid } from '@/components/dashboard/KpiGrid';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { numberFormat } from '@/lib/format';

export interface Totals { income: number; expense: number; net: number; tuition: number; other_income: number; vehicle: number; other_expense: number }

/** Khoảng ngày + tổng thu / chi / chênh lệch của kỳ (dùng cho Báo cáo, Báo cáo quản trị). */
export function RangeSummary({ from, to, totals: t }: { from: string; to: string; totals: Totals }) {
  const input = 'min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm';
  return (
    <Card className="mb-5">
      <h2 className="mb-3 mt-0 text-[17px] font-bold text-slate-800">Thu chi từ {from} đến {to}</h2>
      <form method="get" className="mb-4 flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-[13px] font-bold text-slate-700">Từ ngày<input type="date" name="from" required defaultValue={from} className={input} /></label>
        <label className="grid gap-1 text-[13px] font-bold text-slate-700">Đến ngày<input type="date" name="to" required defaultValue={to} className={input} /></label>
        <Button type="submit">Xem báo cáo</Button>
      </form>
      <KpiGrid items={[{ label: 'Tổng thu (VNĐ)', value: numberFormat(t.income) }, { label: 'Tổng chi (VNĐ)', value: numberFormat(t.expense) }, { label: 'Chênh lệch thu chi (VNĐ)', value: numberFormat(t.net), tone: t.net < 0 ? 'warn' : 'ok' }]} />
      <p className="mb-1 mt-3 text-sm text-slate-700">Thu học phí: {numberFormat(t.tuition)}; thu khác: {numberFormat(t.other_income)}; chi xe: {numberFormat(t.vehicle)}; chi khác: {numberFormat(t.other_expense)} VNĐ.</p>
      <p className="m-0 text-[13px] text-slate-500">Chênh lệch tính theo tiền thực thu và chi phí đã ghi nhận trong kỳ. Đây chưa phải lợi nhuận kế toán; chưa tính khấu hao, chi phí chưa nhập và các khoản phải thu/phải trả.</p>
    </Card>
  );
}
