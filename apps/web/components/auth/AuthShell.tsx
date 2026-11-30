import Image from 'next/image';
import type { ReactNode } from 'react';

/** Khung trang công khai (đăng nhập, quên mật khẩu, đăng ký, xác nhận): thẻ trắng giữa nền xanh. */
export function AuthShell({ title, lead, children }: { title: string; lead?: ReactNode; children: ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-brand px-4 py-8">
      <div className="w-full max-w-[400px] rounded-[14px] bg-white px-8 py-9 shadow-[0_20px_60px_rgba(0,0,0,.25)]">
        <Image src="/assets/icons/logo-source.png" alt="" width={72} height={72} priority unoptimized className="mx-auto mb-2.5 block size-[72px] object-contain" />
        <h1 className="mb-1 text-center text-xl font-semibold text-brand">{title}</h1>
        {lead ? <p className="mb-6 text-center text-[13px] text-slate-500">{lead}</p> : null}
        {children}
      </div>
    </main>
  );
}
