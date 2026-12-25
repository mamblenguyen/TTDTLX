import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AuthShell } from '@/components/auth/AuthShell';
import { Alert } from '@/components/ui/Alert';
import { ConfirmForm } from '@/components/ui/ConfirmForm';
import { dmy, weekdayOf } from '@/lib/format';
import { api } from '@/lib/server-api';
import { linkError } from '@/lib/link-error';
import { ZaloOaBox } from '@/components/ui/ZaloOaBox';

export const metadata: Metadata = { title: 'Xác nhận tham gia buổi học', referrer: 'no-referrer' };
export const dynamic = 'force-dynamic';

interface Info { name: string; state: 'none' | 'open' | 'confirmed'; session?: { date: string; start: string; end: string; modeLabel: string; joinUrl?: string; passcode?: string; place?: string } | null; message?: string; zalo_oa?: string | null }

async function confirmAction(form: FormData): Promise<void> {
  'use server';
  const t = String(form.get('t') ?? '').slice(0, 60);
  const r = await api<{ message?: string }>(`/theory/c/${encodeURIComponent(t)}`, { method: 'POST', body: {} });
  const ok = r.status < 400;
  redirect(`/admin/xac-nhan-ly-thuyet?t=${encodeURIComponent(t)}&type=${ok ? 'success' : 'error'}&msg=${encodeURIComponent(ok ? r.data?.message || 'Đã xác nhận tham gia.' : r.data?.message || 'Chưa xác nhận được. Vui lòng thử lại.')}`);
}

/** Xác nhận tham gia buổi lý thuyết bằng link riêng (gửi qua Zalo), không cần đăng nhập; mã trong link quyết định học viên nào. */
export default async function ConfirmTheoryPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  const t = String(searchParams.t ?? '').slice(0, 60);
  const r = await api<Info>(`/theory/c/${encodeURIComponent(t)}`);
  const title = process.env.SITE_NAME || 'Trung tâm đào tạo lái xe';
  if (r.status >= 400) return <AuthShell title={title}><Alert>{linkError(r.data)}</Alert><p className="text-center text-sm text-slate-600">Nếu cần hỗ trợ, vui lòng liên hệ trung tâm.</p></AuthShell>;
  const d = r.data, s = d.session;
  return (
    <AuthShell title={title}>
      <p className="mt-0 text-sm">Xin chào <strong>{d.name}</strong></p>
      {searchParams.msg ? <Alert tone={searchParams.type === 'success' ? 'success' : 'error'}>{searchParams.msg}</Alert> : null}
      {!s ? <p className="text-sm">Hiện bạn không có buổi lý thuyết nào sắp diễn ra.</p> : (
        <>
          <div className="mb-4 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
            <p className="mt-0"><strong>{weekdayOf(s.date)} {dmy(s.date)}</strong><br />{s.start} – {s.end} · {s.modeLabel}</p>
            {s.joinUrl ? <p className="mb-0"><a className="font-semibold text-blue-700 hover:underline" target="_blank" rel="noopener noreferrer" href={s.joinUrl}>Vào lớp học online</a>{s.passcode ? <><br /><small>Mật khẩu: {s.passcode}</small></> : null}</p> : null}
            {s.place ? <p className="mb-0">Địa điểm: {s.place}</p> : null}
          </div>
          {d.state === 'confirmed' ? <Alert tone="success">Bạn đã xác nhận tham gia buổi học này. Chúc bạn học tốt!</Alert>
            : d.state === 'open' ? <ConfirmForm action={confirmAction} fields={{ t }} label="Xác nhận tham gia" size="md" /> : null}
        </>
      )}
      <ZaloOaBox url={d.zalo_oa} />
    </AuthShell>
  );
}
