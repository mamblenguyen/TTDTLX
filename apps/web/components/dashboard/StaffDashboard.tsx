import type { ReactNode } from 'react';
import { Tag } from '@/components/ui/Badge';
import { Empty, LinkButton, List, Panel, Row } from '@/components/ui/Panel';
import { dmy, numberFormat, weekdayOf } from '@/lib/format';
import { adminUrl } from '@/lib/urls';
import type { Me } from '@/types/auth';
import type { Inbox, Mine, MineAlert, MineChange } from '@/types/dashboard';
import { GroupTitle, KpiGrid } from './KpiGrid';
import { TodayBanner, TodayCards } from './TodayBanner';

const vnTime = (iso: string) => { const t = Date.parse(iso); if (!Number.isFinite(t)) return ''; const x = new Date(t + 7 * 3600e3).toISOString(); return `${dmy(x.slice(0, 10))} ${x.slice(11, 16)}`; };
const Sub = ({ children }: { children: ReactNode }) => <h3 className="mb-0.5 mt-3.5 text-[12.5px] font-bold text-slate-500">{children}</h3>;
const More = ({ children }: { children: ReactNode }) => <p className="mb-2 mt-0 text-[13px] text-slate-500">{children}</p>;
const Actions = ({ children }: { children: ReactNode }) => <div className="mt-2.5 flex flex-wrap items-center gap-1.5">{children}</div>;

/** Tổng quan của Giáo viên và Sắp lịch: hôm nay, số liệu, việc cần xử lý, theo dõi. Không có tài chính. */
export function StaffDashboard({ me, d, inbox }: { me: Me; d: Mine; inbox: Inbox | null }) {
  const teacher = d.role === 'teacher', st = d.stats;
  return (
    <div>
      <div className="mb-3.5 flex flex-wrap items-baseline gap-x-3 gap-y-1"><h2 className="m-0 text-xl font-bold text-slate-800">Xin chào, {me.name}</h2><span className="text-sm text-slate-500">{weekdayOf(d.today)}, {dmy(d.today)} · {teacher ? 'Giáo viên' : 'Sắp lịch'}</span></div>

      {!teacher && inbox ? (
        <Panel title="Việc hôm nay" count={inbox.total} tone={inbox.total ? 'bad' : undefined} full>
          {inbox.total ? <More>{inbox.sections.slice(0, 4).map((x) => `${x.title} (${x.count})`).join(' · ')}</More> : <Empty>Không còn việc nào đang chờ.</Empty>}
          <Actions><LinkButton href={adminUrl('viec-hom-nay')} primary={!!inbox.total}>{inbox.total ? 'Xử lý ngay' : 'Mở Việc hôm nay'}</LinkButton></Actions>
        </Panel>
      ) : null}

      <TodayBanner role={d.role} today={d.today} items={d.todayList} next={d.next && d.next.date > d.today ? d.next : null} />
      {teacher ? <TodayCards items={d.todayList} /> : null}
      <p className="mb-3.5 mt-2.5"><LinkButton href={adminUrl(teacher ? 'lich-ca-nhan' : 'lich-tong')}>{teacher ? 'Mở lịch dạy đầy đủ (lọc, in)' : 'Mở lịch tổng (giáo viên × giờ)'}</LinkButton></p>

      <KpiGrid items={teacher ? [
        { label: 'Buổi dạy hôm nay', value: String(st.today) },
        { label: 'Buổi dạy tuần này', value: String(st.week) },
        { label: 'Giờ dạy tuần này', value: numberFormat(st.weekHours, 1) },
        { label: 'Giờ dạy tháng này', value: numberFormat(st.monthHours, 1) },
        { label: 'Buổi chưa điểm danh', value: String(st.missing), tone: st.missing ? 'warn' : 'ok' },
      ] : [
        { label: 'Buổi học hôm nay', value: String(st.today) },
        { label: 'Buổi học tuần này', value: String(st.week) },
        { label: 'Giáo viên có lịch hôm nay', value: `${d.resources?.teachersToday ?? 0} / ${d.resources?.teachers ?? 0}` },
        { label: 'Xe đang dùng hôm nay', value: String(d.resources?.vehiclesToday ?? 0) },
        { label: 'Việc chờ bạn xử lý', value: String((d.pending?.total ?? 0) + (d.todo?.schedule.length ?? 0) + (d.todo?.files.length ?? 0)), tone: d.pending?.total ? 'warn' : 'ok' },
        { label: 'Lịch vừa đổi (sắp tới)', value: String(st.changed), tone: st.changed ? 'warn' : 'ok' },
      ]} />

      <GroupTitle>Cần xử lý</GroupTitle>
      <div className="grid items-start gap-4 md:grid-cols-2">{teacher ? <TeacherTodo d={d} /> : <SchedulerTodo d={d} />}<Changes list={d.changes} teacher={teacher} today={d.today} /></div>

      <GroupTitle>Theo dõi</GroupTitle>
      <div className="grid items-start gap-4 md:grid-cols-2">
        {teacher ? <TeacherClasses d={d} /> : <SchedulerWatch d={d} />}
        {!teacher && d.alerts ? <EarlyAlerts a={d.alerts} /> : null}
        <Panel title="Thông báo chưa đọc" count={d.notifications.length || ''} more={{ href: adminUrl('thong-bao'), label: 'Tất cả thông báo' }} full={!teacher}>
          {d.notifications.length ? <List>{d.notifications.map((n) => <Row key={n.id} title={n.title} meta={[vnTime(n.at) + (n.message ? ` · ${n.message}` : '')]} />)}</List> : <Empty>Không có thông báo mới.</Empty>}
        </Panel>
      </div>
    </div>
  );
}

function TeacherTodo({ d }: { d: Mine }) {
  const waiting = d.waiting ?? [], slots = d.slots ?? [], need = waiting.length + slots.length;
  return (
    <>
      <Panel title="Buổi đã dạy, chưa điểm danh" count={d.stats.missing || ''} tone="bad">
        {d.stats.missing ? <List>{d.missing.map((s) => <Row key={s.id} when={[dmy(s.date), s.start]} title={s.className || s.type} tags={<Tag tone="info">{s.type}</Tag>} meta={[s.vehicle ? `Xe ${s.vehicle}` : '']} actions={<LinkButton primary href={adminUrl('lich-nghiep-vu', { session_id: s.id })}>Điểm danh</LinkButton>} />)}</List> : <Empty>Bạn đã điểm danh đủ các buổi đã dạy.</Empty>}
      </Panel>
      <Panel title="Đề nghị liên quan đến tôi" count={need || ''} tone="bad">
        {waiting.length ? <><Sub>Chờ bạn duyệt</Sub><List>{waiting.map((w) => <Row key={w.id} title={w.student} meta={[w.text]} actions={<LinkButton href={adminUrl('dang-ky-lich')}>Xem và duyệt</LinkButton>} />)}</List></> : null}
        {slots.length ? <><Sub>Đơn xin nghỉ của tôi đang chờ xử lý</Sub><List>{slots.map((x) => <Row key={x.id} title={dmy(x.from) + (x.to !== x.from ? ` – ${dmy(x.to)}` : '')} meta={[x.time, 'Đang chờ Sắp lịch xử lý']} />)}</List></> : null}
        {need ? null : <Empty>Không có đề nghị nào cần theo dõi.</Empty>}
      </Panel>
    </>
  );
}

function SchedulerTodo({ d }: { d: Mine }) {
  const p = d.pending, gaps = d.gaps ?? [];
  if (!p) return null;
  return (
    <>
      <Panel title="Đề nghị chờ bạn duyệt" count={p.total || ''} tone="bad">
        {p.items.length ? <List>{p.items.map((i) => <Row key={i.id} title={`#${i.id} · ${i.student}`} meta={[i.text]} actions={<LinkButton href={adminUrl(i.page)}>Xử lý</LinkButton>} />)}</List> : <Empty>Không có đề nghị nào đang chờ bạn.</Empty>}
        {p.total > p.items.length ? <More>Và {p.total - p.items.length} đề nghị khác.</More> : null}
        <Actions>
          {p['dang-ky-lich'] ? <LinkButton href={adminUrl('dang-ky-lich')}>Duyệt đăng ký / đổi giờ ({p['dang-ky-lich']})</LinkButton> : null}
          {p['xin-nghi'] ? <LinkButton href={adminUrl('xin-nghi') + '#xu-ly-nghi'}>Xử lý giáo viên xin nghỉ ({p['xin-nghi']})</LinkButton> : null}
        </Actions>
      </Panel>
      <Panel title="Lịch hôm nay còn thiếu giáo viên / xe" count={gaps.length || ''} tone="bad">
        {gaps.length ? <List>{gaps.map((s) => <Row key={s.id} when={[s.start]} title={s.className || s.type} tags={<>{!s.teacher ? <Tag tone="bad">Chưa có giáo viên</Tag> : null} {!s.vehicle ? <Tag tone="bad">Chưa có xe</Tag> : null}</>} actions={<LinkButton href={adminUrl('lich-tong')}>Xếp lịch</LinkButton>} />)}</List> : <Empty>Mọi buổi thực hành hôm nay đã đủ giáo viên và xe.</Empty>}
      </Panel>
    </>
  );
}

function Changes({ list, teacher, today }: { list: MineChange[]; teacher: boolean; today: string }) {
  if (!list.length) return null;
  const upcoming = list.filter((x) => x.date >= today).length;
  return (
    <Panel full title="Lịch vừa thay đổi" count={upcoming ? `${upcoming} buổi sắp tới` : list.length} tone={upcoming ? 'warn' : undefined} sub={`${teacher ? 'Các buổi dạy của bạn bị đổi' : 'Các buổi học bị đổi ngày/giờ, giáo viên hoặc xe'} trong 14 ngày gần đây.`}>
      <List>
        {list.map((x) => (
          <Row key={x.id} when={[dmy(x.date), x.start]} title={x.className || x.type} tags={<Tag tone="info">{x.type}</Tag>}
            meta={[x.vehicle && !x.parts.some((p) => p.startsWith('Xe:')) ? `Xe ${x.vehicle}` : '']}
            extra={<>{x.parts.map((p) => <span key={p} className="mt-0.5 block text-[12.5px] font-medium leading-snug text-amber-800">{p}</span>)}<span className="mt-0.5 block text-[12.5px] text-slate-500">Đổi lúc {x.changedAt}{x.by ? ` · bởi ${x.by}` : ''}</span></>}
            actions={<LinkButton href={adminUrl('lich-ca-nhan', { ngay: x.date, che_do: 'day', event: x.id })}>Xem trên lịch</LinkButton>} />
        ))}
      </List>
    </Panel>
  );
}

function TeacherClasses({ d }: { d: Mine }) {
  const classes = d.classes ?? [];
  return (
    <Panel title="Lớp tôi phụ trách" count={classes.length}>
      {classes.length ? <List>{classes.map((k) => <Row key={k.id} title={k.name} tags={<Tag>Hạng {k.license}</Tag>} meta={[`${k.students} / ${k.capacity || '∞'} học viên`, k.next ? `Buổi tới: ${dmy(k.next.slice(0, 10))} ${k.next.slice(11)}` : 'Chưa có buổi sắp tới']} actions={<LinkButton href={adminUrl('hoc-vien', { class_id: k.id })}>Học viên</LinkButton>} />)}</List> : <Empty>Bạn chưa được phân công lớp nào đang mở.</Empty>}
    </Panel>
  );
}

function SchedulerWatch({ d }: { d: Mine }) {
  const idle = d.resources?.idleWeek ?? [], t = d.todo, sched = (t?.schedule ?? []).slice(0, 8), files = (t?.files ?? []).slice(0, 8);
  return (
    <>
      <Panel title="Giáo viên chưa có lịch tuần này" count={idle.length || ''} tone="warn">
        {idle.length ? <List>{idle.map((x) => <Row key={x.id} title={x.fullName} actions={<LinkButton href={adminUrl('gio-day', { gv: x.id })}>Giờ dạy</LinkButton>} />)}</List> : <Empty>Tất cả giáo viên đều đã có lịch trong tuần.</Empty>}
      </Panel>
      <Panel title="Học viên tôi phụ trách" count={t?.mine}>
        {sched.length ? <><Sub>Cần xếp thêm lịch thực hành ({t!.schedule.length})</Sub><List>{sched.map((x) => <Row key={x.id} title={x.name} meta={[x.need.join(' · ')]} actions={<LinkButton href={adminUrl('hoc-vien', { action: 'xem', id: x.id })}>Hồ sơ</LinkButton>} />)}</List></> : null}
        {files.length ? <><Sub>Hồ sơ chờ hoàn thiện ({t!.files.length})</Sub><List>{files.map((x) => <Row key={x.id} title={x.name} meta={[x.status]} actions={<LinkButton href={adminUrl('hoc-vien', { action: 'sua', id: x.id })}>Cập nhật</LinkButton>} />)}</List></> : null}
        {!sched.length && !files.length ? <Empty>Học viên của bạn đã được xếp đủ lịch và hồ sơ đầy đủ.</Empty> : null}
        <Actions><LinkButton href={adminUrl('hoc-vien', { owner: 'me' })}>Danh sách học viên của tôi</LinkButton></Actions>
      </Panel>
    </>
  );
}

function EarlyAlerts({ a }: { a: NonNullable<Mine['alerts']> }) {
  const total = a.counts.vehicles + a.counts.teachers + a.counts.students + a.counts.unattended;
  const li = (x: MineAlert) => <Row key={x.name + x.what} when={[dmy(x.date)]} title={x.name} tags={x.over ? <Tag tone="bad">Đã quá hạn</Tag> : null} meta={[x.what]} />;
  const Col = ({ title, n, children }: { title: string; n: number; children: ReactNode }) => (n ? <div><Sub>{title} ({n})</Sub><List>{children}</List></div> : null);
  return (
    <Panel full title="Cảnh báo sớm" count={total || ''} tone="bad">
      {total ? null : <Empty>Không có giấy tờ sắp hết hạn hay buổi chưa điểm danh.</Empty>}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,280px),1fr))] gap-x-7">
        <Col title="Buổi đã qua chưa điểm danh" n={a.counts.unattended}>{a.unattended.map((s) => <Row key={s.id} when={[dmy(s.date), s.start]} title={s.className} meta={[`GV ${s.teacher || '—'}`]} />)}</Col>
        <Col title="Xe sắp hết hạn giấy tờ" n={a.counts.vehicles}>{a.vehicles.map(li)}</Col>
        <Col title="Giáo viên sắp hết hạn giấy phép" n={a.counts.teachers}>{a.teachers.map(li)}</Col>
        <Col title="Học viên sắp hết hạn giấy khám sức khỏe" n={a.counts.students}>{a.students.map(li)}</Col>
      </div>
    </Panel>
  );
}
