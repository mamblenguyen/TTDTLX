import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { ActionForm } from '@/components/forms/ActionForm';
import { AuthShell } from '@/components/auth/AuthShell';
import { Alert } from '@/components/ui/Alert';
import { Field } from '@/components/ui/Field';
import { getMe } from '@/lib/server-api';
import { resetPasswordAction, sendCodeAction } from './actions';

export const metadata: Metadata = { title: 'Quên mật khẩu' };
export const dynamic = 'force-dynamic';

/** Học viên tự đặt lại mật khẩu bằng mã gửi tới số điện thoại trong hồ sơ (2 bước). */
export default async function ForgotPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  if (await getMe()) redirect('/admin');
  const step2 = searchParams.buoc === '2', u = searchParams.u ?? '';
  return (
    <AuthShell title="Quên mật khẩu" lead={step2 ? 'Nhập mã vừa nhận và đặt mật khẩu mới.' : 'Nhập tên đăng nhập và số điện thoại của học viên, chúng tôi gửi mã xác nhận.'}>
      {searchParams.msg ? <Alert tone={searchParams.type === 'error' ? 'error' : 'success'}>{searchParams.msg}</Alert> : null}
      {step2 ? (
        <>
          <ActionForm action={resetPasswordAction} submit="Đặt lại mật khẩu">
            <input type="hidden" name="username" value={u} />
            <Field label="Mã xác nhận 6 chữ số" name="code" required inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoFocus autoComplete="one-time-code" />
            <Field label="Mật khẩu mới (tối thiểu 6 ký tự)" name="password" type="password" required minLength={6} autoComplete="new-password" />
            <Field label="Nhập lại mật khẩu mới" name="password2" type="password" required minLength={6} autoComplete="new-password" />
          </ActionForm>
          <p className="mt-4 text-center text-sm"><a className="font-bold text-brand hover:underline" href="/admin/quen-mat-khau">Chưa nhận được mã? Gửi lại</a></p>
        </>
      ) : (
        <ActionForm action={sendCodeAction} submit="Gửi mã xác nhận">
          <Field label="Tên đăng nhập" name="username" required autoFocus autoComplete="username" />
          <Field label="Số điện thoại đã đăng ký với trung tâm" name="phone" type="tel" required inputMode="tel" autoComplete="tel" />
        </ActionForm>
      )}
      <p className="mt-4 text-center text-sm"><a className="font-bold text-brand hover:underline" href="/admin/dang-nhap">← Quay lại đăng nhập</a></p>
    </AuthShell>
  );
}
