import type { Metadata } from 'next';
import { BizForm } from '@/components/forms/BizForm';
import { PageHeader } from '@/components/layout/PageHeader';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { DataTable } from '@/components/ui/DataTable';
import { LinkButton } from '@/components/ui/Panel';
import { opts, type Fields } from '@/lib/biz';
import { numberFormat } from '@/lib/format';
import { requirePage } from '@/lib/guard';
import { api } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import { enrollAction, personAction } from './actions';
import { HangFilter } from '@/components/ui/HangFilter';

export const metadata: Metadata = { title: 'Hồ sơ cá nhân / lần ghi danh' };

const LABELS: [string, string][] = [['cccd', 'CCCD'], ['gioi_tinh', 'Giới tính'], ['ngay_sinh', 'Ngày sinh'], ['cccd_ngay_cap', 'Ngày cấp CCCD'], ['cccd_noi_cap', 'Nơi cấp CCCD'], ['sdt', 'Điện thoại'], ['email', 'Thư điện tử'], ['dia_chi', 'Địa chỉ'], ['emergency_name', 'Người liên hệ khẩn cấp'], ['emergency_phone', 'Điện thoại khẩn cấp']];
type Named = { id: number; name: string };
interface Data {
  token: string; students: Named[]; courses: Named[]; classes: Named[];
  profiles: { id: number; code: string; name: string; license: string; status: string }[];
  enrollments: { id: number; code: string; license: string; className: string; status: string; tuition: number; paid: number }[];
  person: { name: string; values: Record<string, string> };
}

/** Ghi danh thêm khóa, lịch sử ghi danh và thông tin cá nhân chung. */
export default async function EnrollmentPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  const { me, shell } = await requirePage('ghi-danh');
  const selected = Math.max(0, parseInt(searchParams.student_id ?? '0', 10) || 0);
  const r = await api<Data>(`/enrollment${selected ? `?student_id=${selected}` : ''}`);
  const head = <PageHeader me={me} slug="ghi-danh" title="Hồ sơ cá nhân / lần ghi danh" pending={shell.pending} />;
  if (r.status >= 400) return <>{head}<Alert>{(r.data as any)?.message || 'Bạn không có quyền.'}</Alert></>;
  const d = r.data;
  const enroll: Fields = {
    student_id: { label: 'Học viên / lần ghi danh', type: 'select', required: true, options: opts(d.students) },
    course_id: { label: 'Khóa học', type: 'select', required: true, options: opts(d.courses) },
    class_id: { label: 'Lớp (có thể xếp sau)', type: 'select', options: opts(d.classes) },
    tuition: { label: 'Học phí riêng của lần ghi danh', type: 'number', required: true },
    profile_code: { label: 'Mã ghi danh (để trống tự sinh)', type: 'text' },
    source: { label: 'Nguồn tuyển sinh', type: 'text' },
  };
  const person: Fields = { full_name: { label: 'Họ tên', type: 'text', required: true, value: d.person?.name } };
  for (const [k, label] of LABELS) person[k] = { label, type: k.includes('ngay') ? 'date' : 'text', required: ['cccd', 'ngay_sinh', 'sdt', 'dia_chi'].includes(k), value: d.person?.values?.[k] ?? '' };
  return (
    <>
      {head}
      <BizForm title="Ghi danh thêm khóa cho người đã có hồ sơ" description="Mỗi lần ghi danh có công nợ, hợp đồng, tiến độ và kết quả riêng. Không chuyển số tiền/lịch sử từ khóa cũ." action={enrollAction} token={d.token} businessAction="enroll" fields={enroll} />
      <Card className="mb-5">
        <h2 className="mb-3 mt-0 text-[17px] font-bold text-slate-800">Lịch sử ghi danh</h2>
        <form method="get" className="flex flex-wrap items-end gap-3">
          <label className="grid gap-1.5 text-[13px] font-bold text-slate-700">Chọn hồ sơ *
            <select name="student_id" required defaultValue={selected ? String(selected) : ''} className="min-h-[42px] min-w-[260px] rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal">
              {opts(d.students).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </label>
          <Button type="submit" variant="secondary">Xem</Button>
        </form>
      </Card>
      {!selected ? (
        <Card>
          <h2 className="mb-3 mt-0 text-[17px] font-bold text-slate-800">Danh sách hồ sơ ghi danh</h2>
          <HangFilter scope="#hang-ghi-danh" className="mb-3" />
          <div id="hang-ghi-danh"><DataTable hang={d.profiles.map((p) => p.license)} head={['Mã', 'Họ tên', 'Hạng', 'Trạng thái', '']} empty="Chưa có hồ sơ ghi danh." rows={d.profiles.map((p) => [p.code, p.name, p.license, p.status, <LinkButton key={p.id} href={adminUrl('ghi-danh', { student_id: p.id })}>Xem hồ sơ</LinkButton>])} /></div>
          <p className="mb-0 mt-3 text-[13px] text-slate-500">Hiển thị tối đa 200 hồ sơ mới nhất. Dùng ô “Chọn hồ sơ” để chọn hồ sơ khác.</p>
        </Card>
      ) : (
        <>
          <HangFilter scope="#hang-enrollments" className="mb-3" />
          <div id="hang-enrollments"><DataTable hang={d.enrollments.map((e) => e.license)} head={['ID', 'Mã', 'Hạng', 'Lớp', 'Trạng thái', 'Học phí', 'Đã thu ròng']} rows={d.enrollments.map((e) => [e.id, e.code, e.license, e.className, e.status, numberFormat(e.tuition), numberFormat(e.paid)])} /></div>
          <div className="mt-5"><BizForm title="Cập nhật thông tin cá nhân chung" description="Thông tin cá nhân được đồng bộ giữa các lần ghi danh. Bản chốt hợp đồng đã ký được giữ nguyên." action={personAction} token={d.token} businessAction="person_update" fields={person} hidden={{ student_id: String(selected) }} /></div>
        </>
      )}
    </>
  );
}
