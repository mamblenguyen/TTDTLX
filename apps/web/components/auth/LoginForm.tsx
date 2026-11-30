'use client';

import { useFormState, useFormStatus } from 'react-dom';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import type { FormState } from '@/types/auth';

type Action = (prev: FormState, form: FormData) => Promise<FormState>;

function Submit({ children }: { children: string }) {
  const { pending } = useFormStatus();
  return <Button type="submit" block disabled={pending} className="mt-1.5">{pending ? 'Đang xử lý…' : children}</Button>;
}

/** Biểu mẫu đăng nhập. `bootstrap`: chưa có tài khoản nào nên tạo quản trị viên đầu tiên. */
export function LoginForm({ action, bootstrap = false }: { action: Action; bootstrap?: boolean }) {
  const [state, formAction] = useFormState(action, {} as FormState);
  return (
    <form action={formAction} noValidate>
      {state.error ? <Alert>{state.error}</Alert> : null}
      {bootstrap ? <Field name="ho_ten" label="Họ tên" required autoFocus autoComplete="name" /> : null}
      <Field name="username" label="Tên đăng nhập" required autoFocus={!bootstrap} autoComplete="username" />
      <Field name="password" type="password" label={bootstrap ? 'Mật khẩu (tối thiểu 6 ký tự)' : 'Mật khẩu'} required minLength={bootstrap ? 6 : undefined} autoComplete={bootstrap ? 'new-password' : 'current-password'} />
      {bootstrap ? null : (
        <label className="mb-3.5 mt-1 flex items-start gap-2 text-sm leading-snug text-slate-700">
          <input type="checkbox" name="remember" value="1" className="mt-0.5 size-[18px] accent-brand" />
          Ghi nhớ đăng nhập trên máy này (30 ngày) — chỉ chọn trên máy của bạn
        </label>
      )}
      <Submit>{bootstrap ? 'Tạo tài khoản Quản trị viên' : 'Đăng nhập'}</Submit>
      {bootstrap ? null : (
        <p className="mt-4 text-center text-sm leading-relaxed text-slate-600">
          {/* trang cũ: dùng thẻ <a> để trình duyệt tải trọn trang, không để Next nạp trước dữ liệu RSC */}
          <a href="/admin/quen-mat-khau" className="font-bold text-brand hover:underline">Quên mật khẩu? (dành cho học viên)</a>
          <br />Giáo viên, nhân viên quên mật khẩu: liên hệ quản trị viên.
        </p>
      )}
    </form>
  );
}
