import { ActionForm } from '@/components/forms/ActionForm';
import { Alert } from '@/components/ui/Alert';
import { Card } from '@/components/ui/Card';
import { LinkButton } from '@/components/ui/Panel';
import { numberFormat } from '@/lib/format';
import { adminUrl } from '@/lib/urls';
import type { FormState } from '@/types/auth';

type Act = (prev: FormState, form: FormData) => Promise<FormState>;
export interface DeletePreview { name: string; code?: string; status: string; blockers: string[]; payments: { code: string }[]; counts: { person: number; payments: number; paymentTotal: number; requests: number; contracts: number; account: number; openFees: number } }

/** Xác nhận lưu trữ hồ sơ (xóa mềm): cần lý do, đối chiếu bản sửa (revision). */
export function ArchiveStudent({ id, name, revision, action }: { id: number; name: string; revision: string; action: Act }) {
  return (
    <Card className="max-w-2xl">
      <h2 className="mb-1 mt-0 text-[17px] font-bold">{name}</h2>
      <p className="mt-0 text-sm text-slate-600">Hồ sơ sẽ chuyển sang lưu trữ và giữ nguyên lịch sử học, hợp đồng, học phí.</p>
      <ActionForm action={action} submit="Lưu trữ hồ sơ">
        <input type="hidden" name="revision" value={revision} />
        <label htmlFor="change_reason" className="mb-1.5 block text-[13px] font-bold text-slate-700">Lý do lưu trữ *</label>
        <textarea id="change_reason" name="change_reason" required rows={3} className="mb-3 block w-full rounded-lg border border-slate-300 px-3 py-2.5 text-[15px]" />
      </ActionForm>
      <div className="mt-3"><LinkButton href={adminUrl('hoc-vien')}>Hủy</LinkButton></div>
      <span className="hidden">{id}</span>
    </Card>
  );
}

/** Xác nhận xóa vĩnh viễn: liệt kê dữ liệu sẽ mất; hồ sơ đã có lịch sử đào tạo thì chỉ cho lưu trữ. */
export function DeleteStudent({ id, d, action }: { id: number; d: DeletePreview; action: Act }) {
  const n = d.counts;
  return (
    <Card className="max-w-2xl">
      <h2 className="mb-1 mt-0 text-[17px] font-bold">Xóa vĩnh viễn hồ sơ: {d.name}</h2>
      <p className="mt-0 text-sm text-slate-600">{(d.code || '') + ' · ' + d.status}</p>
      {d.blockers.length ? (
        <>
          <Alert><strong>Không xóa được hồ sơ này vì đã có lịch sử đào tạo:</strong><br />{d.blockers.map((b, i) => <span key={i}>{b}<br /></span>)}</Alert>
          <p className="text-sm">Hãy dùng <strong>Lưu trữ</strong> để giữ lại lịch sử.</p>
          <div className="flex gap-2"><LinkButton primary href={adminUrl('hoc-vien', { action: 'xoa', id })}>Lưu trữ hồ sơ</LinkButton><LinkButton href={adminUrl('hoc-vien')}>← Danh sách học viên</LinkButton></div>
        </>
      ) : (
        <>
          <p className="text-sm">Hồ sơ chưa có lịch sử đào tạo nên có thể xóa. <strong>Dữ liệu sau sẽ mất:</strong></p>
          <ul className="text-sm">
            <li>Hồ sơ học viên và hồ sơ cá nhân{n.person ? ' (người dùng chung)' : ''}</li>
            <li>{n.payments} phiếu thu (tổng {numberFormat(n.paymentTotal)} VNĐ){d.payments.length ? `: ${d.payments.map((p) => p.code).join(', ')}` : ''}</li>
            <li>{n.requests} đơn từ, {n.contracts} hợp đồng (chưa ký)</li>
            <li>{n.account} tài khoản đăng nhập và thông báo của học viên</li>
            <li>{n.openFees} khoản phụ phí chưa thu (bị hủy)</li>
          </ul>
          <p className="text-sm text-slate-600">Bản sao đầy đủ được lưu vào lịch sử thay đổi trước khi xóa.</p>
          <ActionForm action={action} submit="Xóa vĩnh viễn">
            <label className="mb-3 flex items-start gap-2 text-sm"><input type="checkbox" name="confirm" value="1" required className="mt-0.5 size-[18px]" /> Tôi hiểu hồ sơ và các dữ liệu trên sẽ bị xóa vĩnh viễn.</label>
          </ActionForm>
          <div className="mt-3"><LinkButton href={adminUrl('hoc-vien')}>Hủy</LinkButton></div>
        </>
      )}
    </Card>
  );
}
