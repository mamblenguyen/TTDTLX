import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/PageHeader';
import { Calendar } from '@/components/schedule/Calendar';
import type { CalConfig, CalEvent } from '@/lib/calendar';
import { requirePage } from '@/lib/guard';
import { api } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';

export const metadata: Metadata = { title: 'Lịch' };

/** Lịch tuần / tháng / ngày của nhân viên và giáo viên. Học viên vẫn dùng bản cũ (đặt giờ tự chọn) cho tới khi được chuyển. */
export default async function CalendarPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  const { me, shell } = await requirePage('lich-ca-nhan', { allowStudent: true });
  if (me.role === 'hoc_vien') redirect(`/admin/cu/lich-ca-nhan${Object.keys(searchParams).length ? `?${new URLSearchParams(searchParams as Record<string, string>)}` : ''}`);
  const q = new URLSearchParams(); for (const k of ['ngay', 'che_do', 'giao_vien', 'xe', 'loai', 'lop', 'event']) if (searchParams[k]) q.set(k, searchParams[k]!);
  const [r, w] = await Promise.all([api<CalConfig & { message?: string }>(`/calendar/config${q.size ? `?${q}` : ''}`), api<{ id: number; kind: string; studentName: string; toTeacher: string; toVehicle: string; to?: { ngay: string; gio_bat_dau: string; gio_ket_thuc: string } }[]>('/booking/waiting')]);
  if (r.status >= 400) redirect(adminUrl('dashboard', { msg: r.data?.message || 'Bạn không có quyền.', type: 'error' }));
  const pending: CalEvent[] = (w.status === 200 && Array.isArray(w.data) ? w.data : []).filter((e) => e.to?.ngay).map((e) => ({
    id: -e.id, pending: true, request_id: e.id, kind: e.kind, date: e.to!.ngay, start: e.to!.gio_bat_dau, end: e.to!.gio_ket_thuc, type: 'Thực hành', class_name: `${e.kind === 'move' ? '⇄ ' : '＋ '}${e.studentName}`,
    content: e.kind === 'move' ? 'Đề nghị đổi giờ' : 'Đề nghị đăng ký giờ', teacher_name: e.toTeacher, vehicle_name: e.toVehicle,
  }));
  return (<><PageHeader me={me} slug="lich-ca-nhan" title="Xếp lịch học & lịch dạy" pending={shell.pending} /><Calendar cfg={r.data} pendingList={pending} /></>);
}
