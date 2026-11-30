import type { Metadata } from 'next';
import { ActionForm } from '@/components/forms/ActionForm';
import { AuthShell } from '@/components/auth/AuthShell';
import { Field } from '@/components/ui/Field';
import { registerAction } from './actions';

export const metadata: Metadata = { title: 'Đăng ký học lái xe' };
export const dynamic = 'force-dynamic';

const LICENSES = ['A1', 'A', 'B1', 'B', 'C1', 'C', 'D1', 'D2', 'D', 'BE', 'C1E', 'CE', 'D1E', 'D2E', 'DE'];
const control = 'block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-[15px] text-slate-900 outline-none focus:border-brand focus:ring-2 focus:ring-brand-ring/60';

/** Biểu mẫu công khai để học viên tự đăng ký (không cần đăng nhập). ?cn=<chi nhánh>&hang=<hạng> điền sẵn. */
export default function RegisterPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  const branch = /^\d{1,6}$/.test(searchParams.cn ?? '') ? searchParams.cn! : '', license = LICENSES.includes(searchParams.hang ?? '') ? searchParams.hang! : '';
  return (
    <AuthShell title="Đăng ký học lái xe" lead={`${process.env.SITE_NAME || 'Trung tâm đào tạo lái xe'} — để lại thông tin, trung tâm sẽ liên hệ tư vấn cho bạn.`}>
      <ActionForm action={registerAction} submit="Gửi đăng ký">
        <Field label="Họ và tên" name="name" required maxLength={120} autoComplete="name" autoFocus />
        <Field label="Số điện thoại (Zalo)" name="phone" type="tel" required inputMode="tel" autoComplete="tel" />
        <div className="mb-4">
          <label htmlFor="license" className="mb-1.5 block text-[13px] font-bold text-slate-700">Hạng bằng muốn học</label>
          <select id="license" name="license" defaultValue={license} className={control}><option value="">Chưa chọn / cần tư vấn</option>{LICENSES.map((l) => <option key={l} value={l}>Hạng {l}</option>)}</select>
        </div>
        <div className="mb-4">
          <label htmlFor="note" className="mb-1.5 block text-[13px] font-bold text-slate-700">Ghi chú (không bắt buộc)</label>
          <textarea id="note" name="note" rows={2} maxLength={500} className={control} />
        </div>
        <div aria-hidden="true" className="absolute -left-[9999px] size-px overflow-hidden"><label>Để trống<input type="text" name="hp" tabIndex={-1} autoComplete="off" /></label></div>
        <input type="hidden" name="branch" value={branch} />
      </ActionForm>
    </AuthShell>
  );
}
