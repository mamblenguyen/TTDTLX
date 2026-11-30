'use client';

import { ActionForm } from '@/components/forms/ActionForm';
import { BizField } from '@/components/forms/BizForm';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { LinkButton } from '@/components/ui/Panel';
import { dmy, numberFormat } from '@/lib/format';
import { adminUrl } from '@/lib/urls';
import type { FormState } from '@/types/auth';

export interface ReceiptPreview { code: string; student: string; date: string; amount: number; method: string; paid: number; debtAfter: number; reasons: string[] }
export interface ReceiptView { code: string; student: string; date: string; amount: number; method: string; note: string; collector: string; allocation: { installment: number; due_date?: string; amount: number; remaining: number }[] }

const Row = ({ k, v, danger }: { k: string; v: string; danger?: boolean }) => <tr className="border-t border-slate-100 first:border-t-0"><th className="w-52 px-3 py-2 text-left font-semibold text-slate-600">{k}</th><td className={`px-3 py-2 ${danger ? 'font-bold text-danger' : ''}`}>{v}</td></tr>;

/** Xác nhận xóa phiếu thu nhập sai: hiện số liệu trước/sau; phiếu có ràng buộc thì chỉ hướng dẫn dùng Điều chỉnh. */
export function DeleteReceipt({ p, action }: { p: ReceiptPreview; action: (prev: FormState, f: FormData) => Promise<FormState> }) {
  return (
    <Card>
      <h2 className="mb-3 mt-0 text-[17px] font-bold text-slate-800">Xóa phiếu thu nhập sai</h2>
      <div className="mb-4 overflow-x-auto rounded-lg border border-slate-200 text-sm"><table className="w-full border-collapse"><tbody>
        <Row k="Số phiếu" v={p.code} /><Row k="Học viên" v={p.student} /><Row k="Ngày thu" v={dmy(p.date)} /><Row k="Số tiền" v={`${numberFormat(p.amount)} VNĐ`} /><Row k="Hình thức" v={p.method} /><Row k="Đã thu hiện tại" v={`${numberFormat(p.paid)} VNĐ`} /><Row k="Công nợ sau khi xóa" v={`${numberFormat(p.debtAfter)} VNĐ`} danger />
      </tbody></table></div>
      {p.reasons.length ? (
        <>
          <div role="alert" className="mb-3 rounded-lg bg-danger-soft px-3.5 py-2.5 text-[13px] text-danger">{p.reasons.map((r) => <div key={r}>{r}</div>)}</div>
          <p className="mt-0 text-sm">Dùng chức năng <strong>Điều chỉnh</strong> (chứng từ âm, có duyệt) cho các trường hợp này.</p>
          <LinkButton href={adminUrl('hoc-phi')}>← Quay lại</LinkButton>
        </>
      ) : (
        <>
          <p className="mt-0 text-sm text-slate-600">Phiếu bị xóa khỏi hệ thống; <strong>Đã thu</strong> và công nợ của học viên được tính lại như chưa lập phiếu. Bản sao phiếu được lưu vào lịch sử thay đổi và nhật ký.</p>
          <ActionForm action={action} submit="Xóa phiếu thu" className="max-w-xl">
            <BizField name="reason" f={{ label: 'Lý do xóa' }} />
            <label className="mb-4 flex items-start gap-2 text-sm"><input type="checkbox" name="confirm" value="1" required className="mt-0.5 size-4 accent-brand" />Tôi hiểu phiếu thu này sẽ bị xóa và công nợ được tính lại.</label>
          </ActionForm>
          <div className="mt-3"><LinkButton href={adminUrl('hoc-phi')}>Hủy</LinkButton></div>
        </>
      )}
    </Card>
  );
}

/** Biên lai thu học phí (hoặc chứng từ điều chỉnh) với nút in. */
export function ReceiptCard({ p }: { p: ReceiptView }) {
  return (
    <Card className="max-w-2xl">
      <h2 className="mb-3 mt-0 text-[17px] font-bold text-slate-800">{p.amount < 0 ? 'CHỨNG TỪ ĐIỀU CHỈNH HỌC PHÍ' : 'BIÊN LAI THU HỌC PHÍ'}</h2>
      <p className="my-1"><strong>Số:</strong> {p.code}</p><p className="my-1"><strong>Học viên:</strong> {p.student}</p><p className="my-1"><strong>Ngày thu:</strong> {p.date}</p><p className="my-1"><strong>Số tiền:</strong> {numberFormat(p.amount)} VNĐ</p>
      {p.allocation.length ? <><h3 className="mb-1 mt-4 text-sm font-bold">Phân bổ tại thời điểm thu</h3>{p.allocation.map((a) => <p key={a.installment} className="my-1 text-sm">Đợt {a.installment | 0} ({a.due_date ? `hạn ${a.due_date}` : 'chưa định ngày'}): {numberFormat(a.amount)} VNĐ · Còn thiếu sau lần thu: {numberFormat(a.remaining)} VNĐ</p>)}</> : null}
      <p className="my-1"><strong>Ghi chú:</strong> {p.note}</p><p className="my-1"><strong>Hình thức:</strong> {p.method}</p><p className="my-1"><strong>Người thu:</strong> {p.collector}</p>
      <div className="mt-4 flex gap-2 print:hidden"><Button onClick={() => window.print()}>In biên lai</Button><LinkButton href={adminUrl('hoc-phi')}>← Quay lại</LinkButton></div>
    </Card>
  );
}
