import { BarChart, HBarChart } from '@/components/charts/BarChart';
import { Tag } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { Empty, LinkButton, List, Panel, Row } from '@/components/ui/Panel';
import { dmy, numberFormat, todayVN, vnDates, weekdayOf } from '@/lib/format';
import { isHiddenPage } from '@/lib/menu-data.ts';
import { adminUrl } from '@/lib/urls';
import type { Me } from '@/types/auth';
import type { DashPending, Extras, Overview } from '@/types/dashboard';
import { GroupTitle, KpiGrid } from './KpiGrid';
import { RevenueFilter } from './RevenueFilter';

/** Tổng quan của quản trị viên: lời chào, số liệu, việc cần xử lý, theo dõi, biểu đồ doanh thu và trạng thái, lớp đang mở, thu chi. */
export function AdminDashboard({ me, ov, ex, chartsOpen = false }: { me: Me; ov: Overview; ex: Extras; chartsOpen?: boolean }) {
  const today = todayVN(), watch = ex.watch, idle = ex.idle;
  return (
    <div>
      <div className="mb-3.5 flex flex-wrap items-baseline gap-x-3 gap-y-1"><h2 className="m-0 text-xl font-bold text-slate-800">Xin chào, {me.name}</h2><span className="text-sm text-slate-500">{dmy(today)} · {weekdayOf(today)} · {me.superAdmin ? 'Quản trị viên cấp cao' : 'Quản trị viên'}</span></div>
      <KpiGrid items={[
        { label: 'Tổng học viên', value: String(ov.counts.students) },
        { label: 'Lớp đang mở / tổng số lớp', value: `${ov.counts.classesOpen} / ${ov.counts.classesAll}` },
        { label: 'Giảng viên', value: String(ov.counts.teachers) },
        { label: `Tỷ lệ đạt sát hạch (${ov.exam.total} lượt)`, value: `${ov.exam.rate}%` },
      ]} />

      <GroupTitle>Cần xử lý</GroupTitle>
      <p className="-mt-1 mb-3 text-[13px] text-slate-500">Danh sách đầy đủ và các nút xử lý nhanh nằm ở <a className="font-semibold text-brand hover:underline" href={adminUrl('viec-hom-nay')}>Việc hôm nay</a>.</p>
      <div className="grid items-start gap-4 md:grid-cols-2">
        <PendingPanel p={ex.pending} />
        <TasksPanel ex={ex} />
      </div>

      {watch || idle ? <GroupTitle>Theo dõi</GroupTitle> : null}
      <div className="grid items-start gap-4 md:grid-cols-2">
        {watch ? <WatchPanel w={watch} /> : null}
        {idle ? (
          <Panel title="Giáo viên chưa có giờ dạy tuần này" count={idle.idle.length || ''} tone="warn" sub={idle.idle.length ? `Tuần ${dmy(idle.from).slice(0, 5)}–${dmy(idle.to)}` : undefined} more={{ href: adminUrl('gio-day'), label: 'Xem giờ dạy' }}>
            {!idle.teachers ? <Empty>Chưa có giáo viên nào.</Empty> : !idle.idle.length ? <Empty>Tất cả giáo viên đều đã có giờ dạy trong tuần.</Empty> : <List>{idle.idle.slice(0, 8).map((t) => <Row key={t.id} title={t.fullName} actions={<LinkButton href={adminUrl('gio-day', { gv: t.id })}>Giờ dạy</LinkButton>} />)}</List>}
          </Panel>
        ) : null}
      </div>

      <details open={chartsOpen} className="mt-5 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <summary className="cursor-pointer font-bold">Số liệu: doanh thu và trạng thái học viên</summary>
      <div className="mt-4 grid gap-5 min-[1100px]:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <Card>
          <div className="flex items-start justify-between gap-3 max-sm:flex-col">
            <div><h2 className="mb-1 mt-0 text-[15px] font-bold text-slate-800">Doanh thu học phí</h2><p className="m-0 text-xs text-slate-500">{dmy(ov.revenue.from)} – {dmy(ov.revenue.to)} · {ov.revenue.byDay ? 'theo ngày' : 'theo tháng'} · Tổng {numberFormat(ov.revenue.total)} VNĐ</p></div>
            <a href={adminUrl('hoc-phi')} className="whitespace-nowrap text-xs font-semibold text-brand hover:underline">Xem công nợ</a>
          </div>
          <RevenueFilter presets={ov.revenue.presets} preset={ov.revenue.preset} from={ov.revenue.from} to={ov.revenue.to} />
          <BarChart labels={ov.revenue.labels} values={ov.revenue.values} unit="VNĐ" />
        </Card>
        <Card>
          <div className="mb-4 flex items-start justify-between gap-3"><div><h2 className="mb-1 mt-0 text-[15px] font-bold text-slate-800">Trạng thái học viên</h2><p className="m-0 text-xs text-slate-500">Phân bố hồ sơ hiện tại</p></div><a href={adminUrl('hoc-vien')} className="whitespace-nowrap text-xs font-semibold text-brand hover:underline">Xem học viên</a></div>
          <HBarChart unit="học viên" labels={['Đang học', 'Bảo lưu', 'Chờ thi', 'Đã đạt', 'Đã cấp']} values={Object.values(ov.statusChart)} />
        </Card>
      </div>
      </details>

      <details className="mt-5 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <summary className="cursor-pointer font-bold">Lớp học đang mở ({ov.openClasses.length})</summary>
        <div className="mt-3">
        <div className="overflow-x-auto">
          <table className="rtable w-full md:min-w-[560px] border-collapse text-left text-sm">
            <thead><tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">{['Tên lớp', 'Hạng đào tạo', 'Giáo viên phụ trách', 'Sĩ số', 'Khai giảng'].map((h) => <th key={h} className="px-3 py-2.5 font-bold">{h}</th>)}</tr></thead>
            <tbody>
              {ov.openClasses.length ? ov.openClasses.map((l) => (
                <tr key={l.id} className="border-b border-slate-100 last:border-0"><td className="px-3 py-3 font-semibold">{l.name}</td><td className="px-3 py-3">{l.licenseClass}</td><td className="px-3 py-3">{l.teacher || '—'}</td><td className="px-3 py-3 tabular-nums">{l.studentCount} / {l.capacity}</td><td className="px-3 py-3">{l.startDate ? dmy(l.startDate) : '—'}</td></tr>
              )) : <tr><td colSpan={5} className="px-3 py-8 text-center text-slate-500">Chưa có lớp nào đang mở.</td></tr>}
            </tbody>
          </table>
        </div>
        </div>
      </details>

      {ex.finance ? <FinanceCard f={ex.finance} /> : null}

      <details className="mt-5 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <summary className="cursor-pointer font-bold">Căn cứ cấu hình nghiệp vụ</summary>
        <p className="mb-0 mt-2.5 text-sm leading-relaxed text-slate-600">Luật Trật tự, an toàn giao thông đường bộ 2024; Nghị định 94/2026/NĐ-CP; Thông tư 14/2025/TT-BXD (sửa đổi bởi Thông tư 17/2026/TT-BXD); Thông tư 108/2026/TT-BCA về sát hạch. Chỉ tiêu giờ, km và mô phỏng được lưu riêng theo từng lớp để quản trị viên cập nhật đúng hạng và thời điểm áp dụng; hệ thống không tự coi giá trị mặc định là căn cứ pháp lý.</p>
      </details>
    </div>
  );
}

function PendingPanel({ p }: { p: DashPending }) {
  const n = (k: string) => (typeof p[k] === 'number' ? (p[k] as number) : 0);
  const acts: [string, string][] = [];
  if (n('lich-nghiep-vu')) acts.push([adminUrl('lich-nghiep-vu'), `Duyệt đơn (${n('lich-nghiep-vu')})`]);
  if (n('dang-ky-lich')) acts.push([adminUrl('dang-ky-lich'), `Duyệt đăng ký lịch học (${n('dang-ky-lich')})`]);
  if (n('yeu-cau')) acts.push([adminUrl('yeu-cau'), `Xác nhận thanh toán (${n('yeu-cau')})`]);
  if (n('xin-nghi')) acts.push([adminUrl('xin-nghi') + '#xu-ly-nghi', `Xử lý giáo viên nghỉ (${n('xin-nghi')})`]);
  if (n('giao-vien-nghiep-vu')) acts.push([adminUrl('giao-vien-nghiep-vu'), `Xử lý xin nghỉ (${n('giao-vien-nghiep-vu')})`]);
  return (
    <Panel title="Đơn cần xử lý" count={p.total || ''} tone="bad">
      {p.total ? (
        <>
          <List>{p.items.map((i) => <Row key={`${i.page}${i.id}`} title={`#${i.id} · ${i.student}`} meta={[vnDates(i.text)]} actions={<LinkButton href={adminUrl(i.page)}>Xử lý</LinkButton>} />)}</List>
          {p.total > p.items.length ? <p className="mb-2 mt-1 text-[13px] text-slate-500">Và {p.total - p.items.length} đơn khác.</p> : null}
          {acts.length ? <div className="mt-2.5 flex flex-wrap gap-1.5">{acts.map(([href, label]) => <LinkButton key={href} href={href}>{label}</LinkButton>)}</div> : null}
        </>
      ) : <Empty>Hiện không có đơn nào đang chờ bạn.</Empty>}
    </Panel>
  );
}

function TasksPanel({ ex }: { ex: Extras }) {
  const tasks = ex.tasks.filter((t) => !isHiddenPage(t.page)), late = ex.late && ex.late.count > 0 ? ex.late : null, n = tasks.length + (late ? 1 : 0);
  if (!n) return null;
  return (
    <Panel title="Việc cần làm" count={n}>
      <List>
        {tasks.map((t) => <Row key={t.page + t.label} title={t.kind === 'don' ? `${t.n} đơn chờ` : `${t.n} · ${t.label}`} meta={t.kind === 'don' ? [t.label] : []} actions={<LinkButton href={adminUrl(t.page)}>{t.kind === 'don' ? 'Mở danh sách xử lý' : 'Mở danh sách'}</LinkButton>} />)}
        {late ? <Row title={`${late.count} hồ sơ có học phí quá hạn`} tags={<Tag tone="bad">{numberFormat(late.amount)} VNĐ</Tag>} actions={<LinkButton href={adminUrl('hoc-phi')}>Kiểm tra công nợ</LinkButton>} /> : null}
      </List>
    </Panel>
  );
}

function WatchPanel({ w }: { w: NonNullable<Extras['watch']> }) {
  const sections: [string, typeof w.upcoming][] = [['Buổi sắp tới trong 7 ngày', w.upcoming], ['Buổi đã kết thúc, chưa điểm danh trong 30 ngày', w.missing]];
  return (
    <Panel title="Lịch và điểm danh cần theo dõi" more={{ href: adminUrl('lich-hoc', { bang: 1 }), label: 'Mở điểm danh' }}>
      {sections.every(([, items]) => !items.length) ? <Empty>Không có buổi nào cần theo dõi.</Empty> : sections.map(([label, items]) => items.length ? (
        <div key={label}>
          <h3 className="mb-0.5 mt-3.5 text-[12.5px] font-bold text-slate-500">{label} ({items.length})</h3>
          <List>{items.slice(0, 10).map((i) => <Row key={i.id} title={vnDates(i.text)} actions={<LinkButton href={adminUrl('lich-nghiep-vu', { session_id: i.id })}>Mở</LinkButton>} />)}</List>
          {items.length > 10 ? <p className="mb-2 mt-1 text-[13px] text-slate-500">Hiển thị 10 buổi đầu. Mở Lịch học / Điểm danh để xem thêm.</p> : null}
        </div>
      ) : null)}
    </Panel>
  );
}

function FinanceCard({ f }: { f: NonNullable<Extras['finance']> }) {
  const stat = (label: string, v: number) => <div className="rounded-[10px] border border-slate-200 bg-white px-5 py-4"><div className="text-[26px] font-semibold text-brand max-sm:text-[22px]">{numberFormat(v)}</div><div className="mt-1 text-[13px] text-slate-500">{label} (VNĐ)</div></div>;
  return (
    <Card className="mt-5">
      <h2 className="mb-3 mt-0 text-[15px] font-bold text-slate-800">Thu chi từ {dmy(f.from)} đến {dmy(f.to)}</h2>
      <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-3">{stat('Tổng thu', f.income)}{stat('Tổng chi', f.expense)}{stat('Chênh lệch thu chi', f.net)}</div>
      <p className="my-1 text-sm text-slate-600">Thu học phí: {numberFormat(f.tuition)}; thu khác: {numberFormat(f.other_income)}; chi xe: {numberFormat(f.vehicle)}; chi khác: {numberFormat(f.other_expense)} VNĐ.</p>
      <p className="my-1 text-sm text-slate-600">Chênh lệch tính theo tiền thực thu và chi phí đã ghi nhận trong kỳ. Đây chưa phải lợi nhuận kế toán; chưa tính khấu hao, chi phí chưa nhập và các khoản phải thu/phải trả.</p>
    </Card>
  );
}
