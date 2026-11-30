import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { BookingReviewForm, type Preview } from '@/components/bookings/BookingReviewForm';
import { ExchangeReviewForm } from '@/components/bookings/ExchangeCard';
import { PageHeader } from '@/components/layout/PageHeader';
import { Tag } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { DataTable } from '@/components/ui/DataTable';
import { bizLabel, type Options } from '@/lib/biz';
import { requirePage } from '@/lib/guard';
import { api } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';

export const metadata: Metadata = { title: 'Duyệt học bù / đổi lịch / bảo lưu' };

const TL: Record<string, string> = { leave: 'Xin nghỉ', makeup: 'Học bù', reserve: 'Bảo lưu', booking: 'Đăng ký lịch học', reschedule: 'Đề nghị đổi lịch học' };
type Named = { id: number; name: string };
interface Data {
  token: string; admin: boolean; types: string[]; teachers: Named[]; vehicles: Named[]; sessions: { id: number; label: string }[]; preview: Record<string, Preview>; manual: (string | number)[][];
  exchanges: { id: number; student: string; source: string; target: string; reason: string; status: string; approvals: string[]; canReview: boolean; stage: string; rejected?: string }[];
}

/** Duyệt học bù / đổi lịch / bảo lưu (Điểm danh một buổi cụ thể vẫn là trang cũ: ?session_id=…). */
export default async function BookingsPage() {
  const { me, shell } = await requirePage('lich-nghiep-vu');
  const r = await api<Data>('/requests-inbox');
  if (r.status >= 400) redirect(adminUrl('dashboard', { msg: (r.data as any)?.message || 'Bạn không có quyền.', type: 'error' }));
  const d = r.data, people = (rows: Named[]): Options => [['', '— Chọn —'], ...rows.map((x): [string, string] => [String(x.id), x.name])];
  const pending: Options = [['', '— Chọn —'], ...d.manual.filter((x) => x[4] === 'pending').map((x): [string, string] => [String(x[0]), [`#${x[0]}`, x[1], TL[String(x[2])] ?? x[2], x[3], bizLabel(x[4])].filter((p) => p !== '').join(' · ')])];
  return (
    <>
      <PageHeader me={me} slug="lich-nghiep-vu" title="Duyệt học bù / đổi lịch / bảo lưu" pending={shell.pending} />
      {d.exchanges.length ? (
        <Card className="mb-5">
          <h2 className="mb-1.5 mt-0 text-[17px] font-bold text-slate-800">Đổi buổi cùng bài học</h2>
          <p className="mb-3 mt-0 text-[13px] text-slate-500">Giáo viên buổi gốc duyệt trước, giáo viên buổi nhận duyệt sau. Chỉ khi hoàn tất mới chuyển danh sách điểm danh. Quản trị viên duyệt một lần để hoàn tất.</p>
          {d.exchanges.map((x) => (
            <section key={x.id} className="mb-3 rounded-xl border border-slate-200 p-4 text-sm">
              <h3 className="m-0 text-[15px] font-bold text-slate-800">Yêu cầu #{x.id} · {x.student}</h3>
              <p className="my-1"><strong>Buổi gốc:</strong> {x.source}</p><p className="my-1"><strong>Buổi nhận:</strong> {x.target}</p><p className="my-1"><strong>Lý do:</strong> {x.reason}</p>
              <p role="status" className="my-1"><Tag tone="info">{x.status}</Tag></p>{x.approvals.map((a) => <p key={a} className="my-0.5 text-slate-600">{a}</p>)}
              {x.canReview ? <ExchangeReviewForm id={x.id} stage={x.stage} token={d.token} admin={d.admin} /> : x.rejected ? <p className="mb-0 mt-1 text-danger">{x.rejected}</p> : null}
            </section>
          ))}
        </Card>
      ) : null}
      {d.admin ? (
        <>
          <div className="mb-5"><DataTable empty="Chưa có yêu cầu." head={['Mã', 'Học viên', 'Loại', 'Ngày', 'Trạng thái', 'Buổi đã xếp', 'Lý do', 'Khung giờ yêu cầu']} rows={d.manual.map((x) => x.map((v, i) => (i === 2 ? TL[String(v)] ?? v : i === 4 ? bizLabel(v) : v)))} /></div>
          <BookingReviewForm token={d.token} pending={pending} sessions={[['', '— Chọn —'], ...d.sessions.map((s): [string, string] => [String(s.id), s.label])]} teachers={people(d.teachers)} vehicles={people(d.vehicles)} types={d.types} preview={d.preview} />
        </>
      ) : null}
      <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600"><strong>Điểm danh:</strong> mở tab <a className="font-semibold text-brand hover:underline" href={adminUrl('lich-hoc', { bang: 1 })}>Điểm danh</a> rồi bấm nút Điểm danh ở buổi học cần ghi nhận.</p>
    </>
  );
}
