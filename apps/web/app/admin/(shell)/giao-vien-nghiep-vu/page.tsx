import type { Metadata } from 'next';
import { BizForm } from '@/components/forms/BizForm';
import { PageHeader } from '@/components/layout/PageHeader';
import { WeeklyForm } from '@/components/teachers/WeeklyForm';
import { Alert } from '@/components/ui/Alert';
import { Card } from '@/components/ui/Card';
import { DataTable } from '@/components/ui/DataTable';
import { opts, type Fields, type Options } from '@/lib/biz';
import { dmy } from '@/lib/format';
import { requirePage } from '@/lib/guard';
import { api } from '@/lib/server-api';
import { teacherHubAction } from './actions';

export const metadata: Metadata = { title: 'Lịch rảnh / đối soát giờ dạy' };

const WD = ['', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const wdLabel = (csv: string) => csv.split(',').map((n) => WD[+n]).filter(Boolean).join(', ');
const TYPES: Options = ['Lý thuyết', 'Thực hành', 'Mô phỏng', 'Thi'].map((t): [string, string] => [t, t]);
const DECISION: Options = [['approve', 'Duyệt'], ['reject', 'Từ chối']];
const SLOT_LABEL: Record<string, string> = { available: 'Nhận dạy', unavailable: 'Nghỉ / không nhận dạy' };
type Named = { id: number; name: string };
type Row = (string | number)[];
interface Data {
  token: string; today: string; admin: boolean; teachers: Named[]; classes: Named[]; vehicles: Named[];
  counts: Record<string, number>; cards: { teacher: string; type: string; from: string; to: string; weekdays?: string; time: string; reason: string }[];
  scheduleRows: Row[]; slotRows: Row[]; payrollRows: Row[]; profiles: { id: number; name: string }[];
}

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Lịch rảnh của giáo viên, đăng ký lịch dạy chờ duyệt, khung nhận dạy/nghỉ, đối soát giờ dạy và hồ sơ giáo viên công khai. */
export default async function TeacherHubPage() {
  const { me, shell } = await requirePage('giao-vien-nghiep-vu');
  const r = await api<Data>('/teacher-hub');
  const head = <PageHeader me={me} slug="giao-vien-nghiep-vu" title="Lịch rảnh / đối soát giờ dạy" pending={shell.pending} />;
  if (r.status >= 400) return <>{head}<Alert>{(r.data as any)?.message || 'Bạn không có quyền.'}</Alert></>;
  const d = r.data, T = d.token, today = d.today, y = +today.slice(0, 4), m = +today.slice(5, 7);
  const presets: Record<string, [string, string]> = {
    thang: [today, iso(new Date(Date.UTC(y, m, 0)))],
    thangsau: [iso(new Date(Date.UTC(y, m, 1))), iso(new Date(Date.UTC(y, m + 1, 0)))],
    '3thang': [today, iso(new Date(Date.UTC(y, m + 2, +today.slice(8, 10))))],
  };
  const teachers = opts(d.teachers);
  const propose: Fields = {
    teacher_id: { label: 'Giáo viên', type: 'select', required: true, options: teachers }, class_id: { label: 'Lớp', type: 'select', required: true, options: opts(d.classes) },
    session_date: { label: 'Ngày', type: 'date', required: true }, time_from: { label: 'Giờ bắt đầu', type: 'time', required: true }, time_to: { label: 'Giờ kết thúc', type: 'time', required: true },
    session_type: { label: 'Loại buổi', type: 'select', required: true, options: TYPES }, vehicle_id: { label: 'Xe tập lái', type: 'select', options: opts(d.vehicles) },
    location: { label: 'Sân tập', type: 'text' }, reason: { label: 'Nội dung / lý do', type: 'textarea', required: true },
  };
  const slot: Fields = {
    teacher_id: { label: 'Giáo viên', type: 'select', required: true, options: teachers }, slot_type: { label: 'Loại', type: 'select', required: true, options: [['available', 'Nhận dạy'], ['unavailable', 'Nghỉ / không nhận dạy']] },
    date_from: { label: 'Từ ngày', type: 'date', required: true, value: today }, date_to: { label: 'Đến ngày', type: 'date', required: true, value: today },
    time_from: { label: 'Từ giờ', type: 'time', required: true }, time_to: { label: 'Đến giờ', type: 'time', required: true }, reason: { label: 'Nội dung', type: 'textarea', required: true },
  };
  const form = (title: string, act: string, fields: Fields, description?: string) => <BizForm title={title} description={description} action={teacherHubAction} token={T} businessAction={act} fields={fields} />;
  return (
    <>
      {head}
      <div className="mb-5 grid grid-cols-[repeat(auto-fit,minmax(min(100%,180px),1fr))] gap-3">
        {[['available', 'Khung giờ nhận dạy đã duyệt'], ['unavailable', 'Khung nghỉ đã duyệt'], ['pending', 'Khai báo chờ duyệt']].map(([k, l]) => <div key={k} className="rounded-xl border border-slate-200 bg-white px-3.5 py-3"><b className="block text-2xl tabular-nums text-slate-800">{d.counts[k]}</b><small className="text-[12.5px] text-slate-500">{l}</small></div>)}
      </div>
      <Card className="mb-5">
        <h2 className="mb-2 mt-0 text-[17px] font-bold text-slate-800">Lịch nhận dạy sắp tới</h2>
        <p className="mb-4 mt-0 text-[13px] text-slate-500">Khung giờ nhận dạy cần được duyệt trước khi xếp buổi học. Lịch nghỉ được kiểm tra với các buổi dạy đã có.</p>
        {d.cards.length ? (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-3">
            {d.cards.map((s, i) => (
              <article key={i} className="rounded-xl border border-slate-200 p-3.5 text-sm">
                <h3 className="m-0 text-[15px] font-bold text-slate-800">{s.teacher}</h3><strong className="text-[13px] text-brand">{SLOT_LABEL[s.type] ?? s.type}</strong>
                <p className="my-1">{dmy(s.from)} – {dmy(s.to)}</p>{s.weekdays ? <p className="my-1 font-semibold">{wdLabel(s.weekdays)}</p> : null}
                <p className="my-1 text-lg font-bold tabular-nums">{s.time.replace('–', ' – ')}</p><p className="m-0 text-slate-500">{s.reason}</p>
              </article>
            ))}
          </div>
        ) : <p className="m-0 text-sm text-slate-500">Chưa có khung giờ sắp tới được duyệt.</p>}
      </Card>
      {form('Đăng ký lịch dạy chờ duyệt', 'schedule_propose', propose, 'Đăng ký này chưa tạo lịch chính thức; quản lý sẽ kiểm tra lại khi duyệt.')}
      <div className="mb-5"><DataTable head={['Mã', 'Giáo viên', 'Ngày', 'Từ', 'Đến', 'Trạng thái', 'Buổi chính thức']} rows={d.scheduleRows} /></div>
      {d.admin ? form('Duyệt đăng ký lịch dạy', 'schedule_review', { operation_id: { label: 'Mã đăng ký', type: 'number', required: true }, decision: { label: 'Quyết định', type: 'select', required: true, options: DECISION }, review_note: { label: 'Ý kiến duyệt', type: 'textarea', required: true } }) : null}
      <WeeklyForm token={T} teachers={teachers} today={today} presets={presets} />
      {form('Khai báo khung nhận dạy / nghỉ', 'slot_create', slot)}
      <div className="mb-5"><DataTable head={['Mã', 'Giáo viên', 'Loại', 'Ngày', 'Giờ', 'Trạng thái', 'Nội dung']} rows={d.slotRows} /></div>
      {d.admin ? (
        <>
          {form('Duyệt / hủy khung giờ', 'slot_review', { slot_id: { label: 'Mã khai báo', type: 'number', required: true }, decision: { label: 'Quyết định', type: 'select', required: true, options: [['approved', 'Duyệt'], ['rejected', 'Từ chối'], ['cancelled', 'Hủy khung đã duyệt']] } })}
          {form('Đối soát giờ dạy thực tế', 'payroll_create', { teacher_id: { label: 'Giáo viên', type: 'select', required: true, options: teachers }, date_from: { label: 'Từ ngày', type: 'date', required: true }, date_to: { label: 'Đến ngày', type: 'date', required: true }, rate: { label: 'Đơn giá mỗi giờ', type: 'number', required: true } }, 'Chỉ tính buổi đã có học viên điểm danh có mặt. Không lập trùng kỳ đã có bảng đối soát.')}
          {form('Duyệt tiền dạy', 'payroll_review', { payroll_id: { label: 'Mã bảng đối soát', type: 'number', required: true }, decision: { label: 'Quyết định', type: 'select', required: true, options: DECISION } }, 'Duyệt tạo khoản phải trả; thanh toán tại Tài sản / công nợ để tránh ghi chi hai lần.')}
          {form('Hồ sơ giáo viên công khai', 'profile', { teacher_id: { label: 'Giáo viên', type: 'select', required: true, options: teachers }, display_name: { label: 'Tên hiển thị', type: 'text', required: true }, bio: { label: 'Giới thiệu', type: 'textarea' }, experience: { label: 'Kinh nghiệm', type: 'text' }, area: { label: 'Khu vực dạy', type: 'text' }, license_classes: { label: 'Hạng nhận dạy', type: 'text' }, contact_phone: { label: 'Điện thoại công khai', type: 'text' }, contact_email: { label: 'Thư điện tử công khai', type: 'text' }, accepting: { label: 'Đang nhận học viên', type: 'checkbox' }, published: { label: 'Cho phép công bố hồ sơ', type: 'checkbox' } }, 'Chỉ thông tin được nhập ở đây được công khai. Mã nhúng [dtlx_giao_vien] có thể đặt trên trang do trung tâm chọn; không tự thay đổi trang chủ.')}
          {d.profiles.map((p) => <p key={p.id} className="my-1 text-sm"><a className="font-semibold text-brand hover:underline" target="_blank" rel="noreferrer" href={`/?dtlx_giao_vien=${p.id}`}>Hồ sơ công khai: {p.name}</a></p>)}
        </>
      ) : null}
      <h2 className="mb-2.5 mt-6 text-[17px] font-bold text-slate-800">Bảng đối soát giờ dạy</h2>
      <DataTable head={['Mã', 'Giáo viên', 'Kỳ', 'Giờ', 'Tiền dạy', 'Trạng thái', 'Mã phải trả']} rows={d.payrollRows} />
    </>
  );
}
