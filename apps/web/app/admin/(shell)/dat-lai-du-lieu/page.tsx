import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card } from '@/components/ui/Card';
import { DataTable } from '@/components/ui/DataTable';
import { requirePage } from '@/lib/guard';
import { api } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import { resetAction } from '../cong-cu/actions';
import { ResetForm } from './ResetForm';

export const metadata: Metadata = { title: 'Đặt lại dữ liệu test' };
export const dynamic = 'force-dynamic';

const PHRASE = 'XOA DU LIEU TEST';
interface Plan { labels: Record<string, number>; keep: string[]; message?: string }

/** Xóa dữ liệu test (chỉ quản trị cấp cao): liệt kê phạm vi, gõ cụm xác nhận mới xóa. */
export default async function ResetPage() {
  const { me, shell } = await requirePage('dat-lai-du-lieu');
  const r = await api<Plan>('/tools/reset-plan');
  if (r.status >= 400) redirect(adminUrl('dashboard', { msg: 'Chỉ quản trị cấp cao dùng công cụ này.', type: 'error' }));
  const p = r.data;
  const rows: [string, number][] = [['Học viên', p.labels.students], ['Giáo viên / nhân viên (trừ tài khoản giữ lại)', p.labels.staff], ['Lớp học', p.labels.classes], ['Buổi học (lịch)', p.labels.sessions], ['Phiếu thu học phí', p.labels.payments], ['Đợt thi', p.labels.exam_sessions], ['Kết quả thi', p.labels.exam_results]];
  return (
    <>
      <PageHeader me={me} slug="dat-lai-du-lieu" title="Đặt lại dữ liệu test" pending={shell.pending} />
      <Card className="max-w-3xl">
        <h2 className="mb-3 mt-0 text-base font-bold">Sẽ xóa</h2>
        <DataTable head={['Dữ liệu', 'Số lượng']} rows={rows.map(([l, n]) => [l, n])} />
        <p className="text-sm text-slate-600">Kèm theo: điểm danh, hợp đồng, giấy tờ, thông báo, yêu cầu, nhận xét, mã QR, lịch rảnh/nghỉ, bảng lương, thao tác nghiệp vụ, hồ sơ cá nhân, tài khoản đăng nhập học viên/giáo viên, và các khoản thu chi/công nợ gắn với lớp hoặc học viên.</p>
        <h3 className="mb-1 text-sm font-bold">Được giữ lại</h3>
        <ul className="mt-0 text-sm text-slate-600"><li>Tài khoản quản trị cấp cao: {p.keep.join(', ') || '(không có)'}</li><li>Khóa học và nội dung học, xe tập lái, cấu hình, nhật ký / lịch sử thay đổi, thu chi chung không gắn lớp.</li></ul>
        <p className="text-sm font-semibold">Trước khi xóa, hệ thống sao lưu toàn bộ bản ghi bị xóa vào tệp JSON trong thư mục uploads. Thao tác không hoàn tác được từ giao diện.</p>
        <ResetForm action={resetAction} phrase={PHRASE} />
      </Card>
    </>
  );
}
