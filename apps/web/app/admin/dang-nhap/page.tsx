import Image from 'next/image';
import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { Alert } from '@/components/ui/Alert';
import { LoginForm } from '@/components/auth/LoginForm';
import { getAuthStatus, getMe } from '@/lib/server-api';
import { bootstrapAction, loginAction } from './actions';

export const metadata: Metadata = { title: 'Đăng nhập' };
export const dynamic = 'force-dynamic';

const SITE_NAME = () => process.env.SITE_NAME || 'Trung tâm đào tạo lái xe';

export default async function LoginPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  if (await getMe()) redirect('/admin');
  const { hasStaff } = await getAuthStatus();
  return (
    <main className="flex min-h-screen items-center justify-center bg-brand px-4 py-8">
      <div className="w-full max-w-[380px] rounded-[14px] bg-white px-8 py-9 shadow-[0_20px_60px_rgba(0,0,0,.25)]">
        <Image src="/legacy/icons/logo-source.png" alt="" width={84} height={84} priority unoptimized className="mx-auto mb-2.5 block size-[84px] object-contain" />
        <h1 className="mb-1 text-center text-xl font-semibold text-brand">{SITE_NAME()}</h1>
        <p className="mb-6 text-center text-[13px] text-slate-500">
          {hasStaff ? 'Đăng nhập dành cho Quản trị viên, Giáo viên và Học viên' : 'Chưa có tài khoản nào — tạo tài khoản Quản trị viên đầu tiên'}
        </p>
        {searchParams.msg ? <Alert tone={searchParams.type === 'error' ? 'error' : 'success'}>{searchParams.msg}</Alert> : null}
        <LoginForm action={hasStaff ? loginAction : bootstrapAction} bootstrap={!hasStaff} />
      </div>
    </main>
  );
}
