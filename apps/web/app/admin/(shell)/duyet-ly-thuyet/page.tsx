import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/PageHeader';
import { TheoryApprovalForm, type PendingStudent } from '@/components/students/TheoryApprovalForm';
import { Alert } from '@/components/ui/Alert';
import { Card } from '@/components/ui/Card';
import { CopyArea } from '@/components/ui/CopyArea';
import { FAIL_MSG } from '@/lib/biz';
import { dmy, weekdayOf } from '@/lib/format';
import { requirePage } from '@/lib/guard';
import { isOffice } from '@/lib/permissions';
import { api } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';

export const metadata: Metadata = { title: 'Duyệt lịch lý thuyết' };

interface Data { enabled: boolean; multiBranch: boolean; total: number; preview: Record<string, { label: string; first: string; last: string }>; items: PendingStudent[] }
const short = (l: string) => l.replace(/ \(.*/, '').toLowerCase();

/** Duyệt lịch lý thuyết (ngày nào cũng duyệt được): chốt học viên học online hay trực tiếp; bấm duyệt thì mới xếp lịch. */
export default async function TheoryApprovalPage() {
  const { me, shell } = await requirePage('duyet-ly-thuyet');
  if (!isOffice(me)) redirect(adminUrl('dashboard', { msg: 'Bạn không có quyền truy cập mục này.', type: 'error' }));
  const r = await api<Data>('/theory/pending');
  if (r.status >= 400) redirect(adminUrl('dashboard', { msg: (r.data as any)?.message || FAIL_MSG, type: 'error' }));
  const d = r.data, on = d.preview.online, off = d.preview.offline;
  const ask = `Chào anh/chị, trung tâm xin hỏi anh/chị chọn hình thức học lý thuyết (${d.total} buổi, mỗi tuần một buổi):\n1) ${off.label}\n2) ${on.label}\nAnh/chị vui lòng nhắn lại để trung tâm xếp lịch. Cảm ơn!`;
  return (
    <>
      <PageHeader me={me} slug="duyet-ly-thuyet" title="Duyệt lịch lý thuyết" pending={shell.pending} />
      <Card className="mb-5">
        <h2 className="mb-2 mt-0 text-[17px] font-bold text-slate-800">Duyệt lịch lý thuyết hằng tuần</h2>
        <p className="mb-3 mt-0 text-[13px] text-slate-500">Duyệt vào bất kỳ ngày nào: chốt từng học viên học <strong>online</strong> hay <strong>trực tiếp</strong>, bấm <strong>Duyệt & xếp lịch</strong> thì hệ thống mới tạo {d.total} buổi liên tiếp và báo học viên. Nếu duyệt hôm nay, buổi đầu của {short(on.label)} là {on.first ? <strong>{weekdayOf(on.first)} {dmy(on.first)}</strong> : '—'}, của {short(off.label)} là {off.first ? <strong>{weekdayOf(off.first)} {dmy(off.first)}</strong> : '—'}.</p>
        {!d.enabled ? <Alert><strong>Đang tắt xếp lịch lý thuyết tự động</strong> (Cài đặt → Lịch lý thuyết).</Alert> : null}
        <label htmlFor="th-ask" className="mb-1 block text-[13px] font-bold text-slate-700">Tin Zalo hỏi hình thức học (mẫu)</label>
        <CopyArea id="th-ask" text={ask} rows={5} label="Sao chép tin hỏi" />
      </Card>
      <TheoryApprovalForm items={d.items} multiBranch={d.multiBranch} offLabel={off.label} onLabel={on.label} />
    </>
  );
}
