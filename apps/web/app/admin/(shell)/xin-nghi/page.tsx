import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { CreateLeaveForm, ConfirmForm, ResolveForm, type Conflict } from '@/components/leave/LeaveForms';
import { PageHeader } from '@/components/layout/PageHeader';
import { Tag } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { DataTable } from '@/components/ui/DataTable';
import { LinkButton } from '@/components/ui/Panel';
import { opts } from '@/lib/biz';
import { dmy, todayVN } from '@/lib/format';
import { requirePage } from '@/lib/guard';
import { isScheduler } from '@/lib/permissions';
import { api } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import { approveLeaveAction, cancelLeaveAction, rejectLeaveAction, resolveLeaveAction } from './actions';

export const metadata: Metadata = { title: 'Xin nghỉ dạy' };

const LABELS: Record<string, string> = { pending: 'Chờ xử lý', approved: 'Đã duyệt', rejected: 'Từ chối', cancelled: 'Đã hủy' };
const WD = ['', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const wdLabel = (csv: string) => csv.split(',').map((n) => WD[+n]).filter(Boolean).join(', ');
interface Slot { id: number; teacherName: string; dateFrom: string; dateTo: string; timeFrom: string; timeTo: string; reason: string; status: string; weekdays?: string }

const when = (s: Slot) => dmy(s.dateFrom) + (s.dateTo !== s.dateFrom ? ` – ${dmy(s.dateTo)}` : '') + (s.weekdays ? ` (${wdLabel(s.weekdays)})` : '');

/** Xin nghỉ dạy: giáo viên gửi đề nghị; quản trị viên và Sắp lịch duyệt (tự thay giáo viên hoặc dời lịch cho buổi trùng). */
export default async function LeavePage() {
  const { me, shell } = await requirePage('xin-nghi');
  if (me.role === 'hoc_vien') redirect('/admin');
  const sched = isScheduler(me), approver = me.role === 'admin' || sched, today = todayVN();
  const [list, cfg] = await Promise.all([api<Slot[]>('/teacher-slots?type=unavailable'), approver ? api<{ teachers: { id: number; name: string }[] }>('/calendar/config') : Promise.resolve(null)]);
  const rows = (Array.isArray(list.data) ? list.data : []).slice(0, 50);
  const pend = rows.filter((s) => s.status === 'pending' && s.dateTo >= today).slice(0, 30);
  const details = await Promise.all(pend.map((s) => api<{ conflicts?: Conflict[] }>(`/teacher-slots/${s.id}`)));

  return (
    <>
      <PageHeader me={me} slug="xin-nghi" title="Xin nghỉ dạy" pending={shell.pending} />
      {approver ? (
        <Card className="mb-5" >
          <h2 id="xu-ly-nghi" className="mb-3 mt-0 text-[17px] font-bold text-slate-800">Đơn xin nghỉ chờ duyệt {pend.length ? <Tag tone="bad">{pend.length}</Tag> : null}</h2>
          {!pend.length ? <p className="m-0 text-sm text-slate-500">Không có đơn nào đang chờ.</p> : pend.map((s, i) => {
            const conf = details[i].data?.conflicts ?? [], free = conf.filter((x) => x.substitutes?.length).length, stuck = conf.length - free;
            return (
              <section key={s.id} className="border-t border-slate-100 py-3.5 first:border-t-0">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 basis-72">
                    <h3 className="m-0 text-[15px] font-bold text-slate-800">{s.teacherName} nghỉ {when(s)}, {s.timeFrom}–{s.timeTo}</h3>
                    {s.reason ? <p className="my-1 text-[13px] text-slate-500">Lý do: {s.reason}</p> : null}
                    {conf.length ? <p className="my-1 text-sm"><Tag tone="warn">{conf.length} buổi trùng lịch</Tag> {stuck ? `${stuck} buổi chưa có giáo viên rảnh, cần dời lịch.` : 'Duyệt sẽ tự thay giáo viên rảnh và báo học viên.'}</p> : <p className="my-1 text-sm"><Tag tone="ok">Không trùng buổi nào</Tag></p>}
                  </div>
                  <div className="flex gap-2">
                    {stuck ? null : <ConfirmForm action={approveLeaveAction} slotId={s.id} label="Duyệt" variant="primary" message={`Duyệt nghỉ cho ${s.teacherName}${conf.length ? ` và tự thay giáo viên cho ${conf.length} buổi trùng` : ''}?`} />}
                    <ConfirmForm action={rejectLeaveAction} slotId={s.id} label="Từ chối" variant="danger" message={`Từ chối đơn xin nghỉ của ${s.teacherName}? Giáo viên sẽ được báo.`} />
                  </div>
                </div>
                {conf.length ? <ResolveForm action={resolveLeaveAction} slotId={s.id} conflicts={conf} stuck={stuck > 0} /> : null}
              </section>
            );
          })}
        </Card>
      ) : null}
      <details open={!approver} className="mb-5"><summary className="cursor-pointer text-[15px] font-bold text-brand">{sched ? '+ Ghi lịch nghỉ cho giáo viên' : '+ Gửi đề nghị nghỉ dạy'}</summary>
      <CreateLeaveForm today={today} title={sched ? 'Ghi lịch nghỉ cho giáo viên' : 'Gửi đề nghị nghỉ dạy'}
        hint="Chọn ngày và giờ nghỉ. Nếu trùng buổi đã xếp, quản lý sẽ thay giáo viên dạy hoặc dời lịch rồi mới duyệt nghỉ; học viên bị ảnh hưởng được thông báo."
        {...(approver ? { teachers: opts(cfg?.data?.teachers ?? []) } : { fixedTeacher: me.id })} />
      </details>
      <h2 className="mb-2.5 mt-6 text-[17px] font-bold text-slate-800">{approver ? 'Các đề nghị nghỉ gần đây' : 'Đề nghị của tôi'}</h2>
      <DataTable empty="Chưa có đề nghị nào." head={[...(approver ? ['Giáo viên'] : []), 'Ngày nghỉ', 'Giờ', 'Lý do', 'Trạng thái', ...(sched ? [''] : [])]}
        rows={rows.map((r) => [
          ...(approver ? [r.teacherName] : []), when(r), `${r.timeFrom}–${r.timeTo}`, r.reason,
          <Tag key="s" tone={r.status === 'approved' ? 'ok' : r.status === 'pending' ? 'neutral' : 'bad'}>{LABELS[r.status] ?? r.status}</Tag>,
          ...(sched ? [['pending', 'approved'].includes(r.status) && r.dateTo >= today ? <ConfirmForm key="c" action={cancelLeaveAction} slotId={r.id} label="Hủy nghỉ" variant="secondary" message="Hủy lịch nghỉ này?" /> : null] : []),
        ])} />
      {me.role === 'giao_vien' ? <p className="mt-4"><LinkButton href={adminUrl('lich-ca-nhan')}>← Lịch dạy của tôi</LinkButton></p> : null}
    </>
  );
}
