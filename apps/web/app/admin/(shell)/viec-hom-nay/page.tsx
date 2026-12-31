import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { deHieu } from '@/lib/chu-de';
import { PageHeader } from '@/components/layout/PageHeader';
import { Alert } from '@/components/ui/Alert';
import { ConfirmForm } from '@/components/ui/ConfirmForm';
import { CopyArea } from '@/components/ui/CopyArea';
import { Empty, LinkButton, List, Panel, Row } from '@/components/ui/Panel';
import { dmy, weekdayOf } from '@/lib/format';
import { requirePage } from '@/lib/guard';
import { isOffice } from '@/lib/permissions';
import { api } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import { Calendar } from '@/components/schedule/Calendar';
import type { CalConfig } from '@/lib/calendar';
import { remindTeacherAction, zaloDoneAction } from './actions';

export const metadata: Metadata = { title: 'Việc hôm nay' };

type Link = { page: string; args?: Record<string, string | number> };
interface Item { title: string; meta?: string; remindSessionId?: number; open?: Link; zalo?: { taskId: number; text: string; link?: string } }
interface Section { key: string; title: string; count: number; tone?: string; hint?: string; items: Item[]; cta?: { link: Link; label: string }; more?: Link }
const href = (l: Link) => adminUrl(l.page, l.args);

/** Việc hôm nay: một danh sách duy nhất cho người sắp lịch / quản trị, mọi việc đang chờ xử lý, mỗi việc một nút bấm ngay tại chỗ. */
export default async function TodayPage() {
  const { me, shell } = await requirePage('viec-hom-nay');
  if (!isOffice(me)) redirect('/admin');
  const [r, cal] = await Promise.all([api<{ today: string; total: number; sections: Section[] }>('/inbox'), api<CalConfig>('/calendar/config?che_do=month')]);
  const head = <PageHeader me={me} slug="viec-hom-nay" title="Việc hôm nay" pending={shell.pending} />;
  if (r.status !== 200) return <>{head}<Alert>{(r.data as any)?.message || 'Chưa thực hiện được. Hãy thử lại.'}</Alert></>;
  const d = r.data, sections = d.sections;
  return (
    <>
      {head}
      <div className="mb-3.5 flex flex-wrap items-baseline gap-x-3 gap-y-1"><h2 className="m-0 text-xl font-bold text-slate-800">Xin chào, {me.name}</h2><span className="text-sm text-slate-500">{weekdayOf(d.today)}, {dmy(d.today)} · Việc hôm nay</span></div>
      {!sections.length ? <Panel title="Không còn việc nào đang chờ" full><Empty>Mọi việc đã được xử lý. Học viên dùng app hoặc Zalo trung tâm nhận thông báo tự động.</Empty></Panel> : (
        <>
          <p className="mb-3 mt-0 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm"><span><strong>{d.total}</strong> việc đang chờ. Việc gấp nằm trên cùng; mỗi việc có nút bấm ngay tại chỗ.</span><LinkButton primary href={adminUrl('chay-tu-dong')}>Chạy tự động toàn bộ</LinkButton></p>
          <div className="grid items-start gap-4 md:grid-cols-2">
            {sections.map((s) => (
              <Panel key={s.key} title={s.title} count={s.count} tone={s.tone === 'bad' || s.tone === 'warn' ? s.tone : undefined} sub={deHieu(s.hint)} full={s.key === 'zalo'}>
                {s.items.length ? <List>{s.items.map((it, i) => (
                  <Row key={i} title={it.title} meta={[it.meta]} extra={it.zalo ? <CopyArea id={`inbox-zalo-${it.zalo.taskId}`} text={it.zalo.text} label="Sao chép">{it.zalo.link ? <a className="inline-flex min-h-[34px] items-center rounded-lg border border-brand bg-brand px-3 text-xs font-semibold text-white" href={it.zalo.link} target="_blank" rel="noopener noreferrer">Mở Zalo</a> : null}<ConfirmForm action={zaloDoneAction} fields={{ id: it.zalo.taskId }} label="Đã báo" variant="primary" /></CopyArea> : undefined}
                    actions={<>{it.remindSessionId ? <ConfirmForm action={remindTeacherAction} fields={{ id: it.remindSessionId }} label="Nhắc giáo viên" variant="secondary" /> : null}{it.open ? <LinkButton href={href(it.open)}>Mở</LinkButton> : null}</>} />
                ))}</List> : null}
                {s.count > s.items.length ? <p className="mb-2 mt-1 text-[13px] text-slate-500">Và {s.count - s.items.length} việc khác.</p> : null}
                {s.cta || s.more ? <div className="mt-2.5 flex flex-wrap gap-1.5">{s.cta ? <LinkButton primary href={href(s.cta.link)}>{s.cta.label}</LinkButton> : null}{s.more ? <LinkButton href={href(s.more)}>Xem tất cả</LinkButton> : null}</div> : null}
              </Panel>
            ))}
          </div>
        </>
      )}
      {cal.status === 200 ? <section className="mt-5"><h2 className="mb-3 mt-0 text-[17px] font-bold text-slate-800">Lịch tháng</h2><Calendar cfg={cal.data} pendingList={[]} panel={null} /></section> : null}
    </>
  );
}
