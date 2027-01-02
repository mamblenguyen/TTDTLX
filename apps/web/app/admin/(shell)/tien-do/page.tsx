import { redirect } from 'next/navigation';
import { ActionForm } from '@/components/forms/ActionForm';
import { Field } from '@/components/ui/Field';
import { isOffice } from '@/lib/permissions';
import { ConfirmForm } from '@/components/ui/ConfirmForm';
import { onlineDoneAction, onlineHoursAction, onlineInfoAction, readyForExamAction, tkTreoGioAction, treoGioBatDauAction } from './actions';
import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/PageHeader';
import { Alert } from '@/components/ui/Alert';
import { Tag } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { DataTable } from '@/components/ui/DataTable';
import { LinkButton } from '@/components/ui/Panel';
import { Progress } from '@/components/ui/Progress';
import { dmy } from '@/lib/format';
import { requirePage } from '@/lib/guard';
import { api } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import { HangFilter } from '@/components/ui/HangFilter';

export const metadata: Metadata = { title: 'Theo dõi tiến độ học' };

type Bar = { pct: number | null; text: string } | null;
interface Row { id: number; name: string; code: string; license: string; className: string; overall: number | null; badge: { done: number; need: number } | null; lt: Bar; dat: Bar; profileOk: boolean; ready: boolean; status?: string; tk?: string }
interface Detail { coTruong?: boolean; treoGioBatDau?: string; treoGio?: { trang_thai: string; at: string } | null; tk?: { trang_thai: string; at: string; nguon?: string } | null;
  name: string; info: string; overall: number | null; ready: boolean; reasons: string[]; status?: string; online?: { required: number; hours: number; done: boolean } | null;
  items: { name: string; required: boolean; note?: string; text: string; pct: number | null; status: [string, string] }[];
  done: { date: string; start: string; end: string; label: string; teacher: string; vehicle: string; present: boolean; hours: number; km: number; result: string }[];
  upcoming: { date: string; start: string; end: string; label: string; teacher: string; vehicle: string }[];
}
const TONE: Record<string, 'ok' | 'bad' | 'neutral' | 'warn'> = { green: 'ok', red: 'bad', gray: 'neutral', yellow: 'warn', orange: 'warn' };
const bar = (b: Bar) => (b ? <Progress percent={b.pct} caption={b.text} /> : <span className="text-slate-400">—</span>);

/** Tiến độ học của học viên: danh sách và chi tiết từng người (chỉ đọc). */
export default async function ProgressPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  const { me, shell } = await requirePage('tien-do');
  const id = searchParams.action === 'xem' ? parseInt(searchParams.id ?? '0', 10) || 0 : 0;
  const head = (title: string) => <PageHeader me={me} slug="tien-do" title={title} pending={shell.pending} />;

  if (id) {
    const r = await api<Detail>(`/tien-do/${id}`);
    if (r.status >= 400) redirect(adminUrl('dashboard', { msg: (r.data as any)?.message || 'Không tìm thấy học viên.', type: 'error' }));
    const d = r.data;
    const sd = isOffice(me) ? await api<{ curriculum: { canEditOnline?: boolean; token: string; onlineHours?: number | string; hasRows?: boolean } }>(`/students/${id}/detail`) : null, cu = sd && sd.status === 200 ? sd.data.curriculum : null;
    return (
      <>
        {head('Chi tiết tiến độ học')}
        <p className="mb-4 flex flex-wrap gap-2"><LinkButton href={adminUrl('tien-do')}>← Danh sách tiến độ</LinkButton><LinkButton href={adminUrl('hoc-vien', { action: 'xem', id })}>Hồ sơ học viên</LinkButton></p>
        <Card className="mb-5">
          <h2 className="mb-1 mt-0 text-lg font-bold text-slate-800">{d.name}</h2><p className="mb-3 mt-0 text-sm text-slate-500">{d.info}</p>
          {d.overall === null ? <p className="text-sm text-slate-500">Khóa học của học viên chưa cấu hình nội dung học.</p> : <div className="mb-3 max-w-md"><Progress percent={d.overall} caption="Tổng tiến độ" /></div>}
          <Tag tone={d.ready ? 'ok' : 'neutral'}>{d.ready ? 'Đủ điều kiện dự thi' : 'Chưa đủ điều kiện dự thi'}</Tag>
          {d.ready && d.status === 'Đang học' && isOffice(me) ? <div className="mt-3"><ConfirmForm action={readyForExamAction} fields={{ id }} label="Chuyển Chờ thi" variant="primary" /></div> : null}
          {d.status === 'Chờ thi' ? <p className="mb-0 mt-3 text-sm text-slate-600">Học viên đang ở trạng thái <strong>Chờ thi</strong>.</p> : null}
          {!d.ready ? <details className="mt-3 text-sm"><summary className="cursor-pointer font-semibold text-brand">Xem {d.reasons.length} điều kiện còn thiếu</summary><ul className="mt-2 list-disc pl-5">{d.reasons.map((x) => <li key={x}>{x}</li>)}</ul></details> : null}
        </Card>
        {d.online && isOffice(me) ? (
          <Card className="mb-5">
            <h2 className="mb-1 mt-0 text-[17px] font-bold text-slate-800">Học online {d.online.required} giờ tại trung tâm</h2>
            <p className="mb-3 mt-0 text-[13px] text-slate-500">Học viên học trên hệ thống học online của trung tâm. Học viên học xong thì báo cho người sắp lịch; người sắp lịch bấm tick bên dưới để ghi nhận hoàn thành. Có thể gửi lại link học và tài khoản đăng nhập cho học viên.</p>
            {d.treoGio && !d.online.done ? <p role="status" className="my-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-sm text-amber-900">{d.treoGio.trang_thai === 'da_xong' ? 'Học viên tự báo đã treo đủ giờ' : 'Học viên báo cần hỗ trợ học online'} ({new Date(d.treoGio.at).toLocaleString('vi-VN')}). {d.treoGio.trang_thai === 'da_xong' ? 'Kiểm tra rồi bấm tick hoàn thành.' : 'Hãy liên hệ học viên.'}</p> : null}
            <div className="my-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-sm">
              <strong>Tài khoản học treo giờ (website do Bộ cấp):</strong>{' '}
              {d.tk?.trang_thai === 'chua_co' ? <Tag tone="bad">Học viên báo CHƯA có tài khoản: cần cấp</Tag> : d.tk?.trang_thai === 'da_cap' ? <Tag tone="ok">Nhân viên đã cấp tài khoản</Tag> : d.tk?.trang_thai === 'da_co' ? <Tag tone="ok">Học viên báo đã có tài khoản</Tag> : <Tag>Chưa có trả lời</Tag>}
              {d.tk?.at ? <span className="ml-1.5 text-xs text-slate-500">({new Date(d.tk.at).toLocaleDateString('vi-VN')})</span> : null}
              {!d.online.done && d.tk?.trang_thai !== 'da_cap' && d.tk?.trang_thai !== 'da_co' ? <div className="mt-2"><ConfirmForm action={tkTreoGioAction} fields={{ id, on: 1 }} label="✓ Đã cấp tài khoản" variant="primary" confirm="Xác nhận đã cấp tài khoản học treo giờ cho học viên này? Hệ thống sẽ ngừng hỏi học viên về tài khoản." /></div> : null}
              {d.tk?.trang_thai === 'da_cap' ? <div className="mt-2"><ConfirmForm action={tkTreoGioAction} fields={{ id, on: 0 }} label="Bỏ đánh dấu đã cấp" variant="secondary" confirm="Bỏ đánh dấu đã cấp tài khoản? Hệ thống có thể hỏi lại học viên khi đến hạn." /></div> : null}
            </div>
            <form action={treoGioBatDauAction} className="my-2 flex flex-wrap items-end gap-2 text-sm">
              <input type="hidden" name="id" value={id} />
              <label className="text-[13px] font-bold text-slate-700">Ngày bắt đầu học treo giờ<input type="date" name="ngay" defaultValue={d.treoGioBatDau ?? ''} className="mt-1 block min-h-[38px] rounded-lg border border-slate-300 px-2 text-sm font-normal" /></label>
              <button type="submit" className="min-h-[38px] rounded-lg border border-slate-400 bg-white px-3 text-sm font-semibold text-slate-800 hover:border-brand">Lưu ngày</button>
              <span className="text-xs text-slate-500">Theo cột 120H › NGÀY HỌC của sheet hồ sơ; để trống rồi lưu là xóa.</span>
            </form>
            <p className="my-2 text-sm"><Tag tone={d.online.done ? 'ok' : 'warn'}>{d.online.done ? 'Đã hoàn thành' : 'Chưa hoàn thành'}</Tag> <span className="ml-1.5">{Number(d.online.hours)}/{d.online.required} giờ</span></p>
            <div className="flex flex-wrap gap-2.5">
              {d.online.done ? <ConfirmForm action={onlineDoneAction} fields={{ id, on: 0 }} confirm="Bỏ ghi nhận hoàn thành học online?" label="Bỏ tick hoàn thành" variant="secondary" /> : <ConfirmForm action={onlineDoneAction} fields={{ id, on: 1 }} confirm={`Học viên đã học xong ${d.online.required} giờ online? Hệ thống sẽ ghi nhận hoàn thành.`} label={`Đã học xong ${d.online.required} giờ: tick hoàn thành`} variant="primary" />}
              <ConfirmForm action={onlineInfoAction} fields={{ id }} confirm={d.coTruong ? undefined : 'Chưa biết học viên học trường nào (khóa và hồ sơ đều chưa chọn trường). Nếu gửi bây giờ, học viên nhận link chung, có thể không đúng trường. Bạn vẫn muốn gửi?'} label="Gửi link học và tài khoản cho học viên" variant="secondary" />
            </div>
          </Card>
        ) : null}
        {cu?.canEditOnline ? (
          <Card className="mb-5">
            <h2 className="mb-2 mt-0 text-[17px] font-bold text-slate-800">Giờ lý thuyết online</h2>
            <ActionForm action={onlineHoursAction.bind(null, id)} submit="Lưu giờ online" className="max-w-sm">
              <input type="hidden" name="operation_token" value={cu.token} />
              <Field label="Giờ học lý thuyết online đã hoàn thành" name="online_hours" type="number" min={0} step="0.01" defaultValue={String(Number(cu.onlineHours) || 0)} />
            </ActionForm>
          </Card>
        ) : null}
        {d.items.length ? (
          <section className="mb-5"><h2 className="mb-2.5 text-[17px] font-bold text-slate-800">Tiến độ theo nội dung</h2>
            <DataTable head={['Nội dung', 'Đã học / yêu cầu', 'Tiến độ', 'Tình trạng']} rows={d.items.map((p) => [<span key="n"><strong>{p.name}</strong>{p.required ? '' : <small className="text-slate-500"> (không bắt buộc)</small>}{p.note ? <small className="block text-slate-500">{p.note}</small> : null}</span>, p.text, <Progress key="p" percent={p.pct} />, <Tag key="s" tone={TONE[p.status[0]] ?? 'neutral'}>{p.status[1]}</Tag>])} /></section>
        ) : null}
        <section className="mb-5"><h2 className="mb-2.5 text-[17px] font-bold text-slate-800">Các buổi đã điểm danh</h2>
          <DataTable empty="Chưa có buổi nào được điểm danh." head={['Ngày', 'Nội dung', 'Giáo viên', 'Xe', 'Điểm danh', 'Giờ / km', 'Kết quả']} rows={d.done.map((s) => [`${dmy(s.date)} ${s.start}–${s.end}`, s.label, s.teacher, s.vehicle, <Tag key="a" tone={s.present ? 'ok' : 'bad'}>{s.present ? 'Có mặt' : 'Vắng'}</Tag>, s.present ? `${s.hours} giờ${s.km ? ` · ${s.km} km` : ''}` : '—', s.result])} /></section>
        <section><h2 className="mb-2.5 text-[17px] font-bold text-slate-800">Buổi sắp tới</h2>
          <DataTable empty="Chưa có buổi nào được xếp." head={['Ngày', 'Nội dung', 'Giáo viên', 'Xe']} rows={d.upcoming.map((s) => [`${dmy(s.date)} ${s.start}–${s.end}`, s.label, s.teacher, s.vehicle])} /></section>
      </>
    );
  }

  const r = await api<{ rows: Row[] }>('/tien-do');
  if (r.status >= 400) redirect(adminUrl('dashboard', { msg: (r.data as any)?.message || 'Bạn không có quyền.', type: 'error' }));
  const CAND = ['Đang học', 'Chờ thi', 'Đã duyệt hồ sơ'], dk = searchParams.dk === 'du' ? 'du' : searchParams.dk === 'chua' ? 'chua' : searchParams.dk === 'tk' ? 'tk' : '';
  const all = r.data.rows, du = all.filter((s) => s.ready && CAND.includes(s.status ?? '')), chua = all.filter((s) => !s.ready && CAND.includes(s.status ?? ''));
  const canCap = all.filter((s) => s.tk === 'chua_co' && CAND.includes(s.status ?? '')), loc = dk === 'du' ? du : dk === 'chua' ? chua : dk === 'tk' ? canCap : all;
  const tim = (searchParams.tim ?? '').trim().slice(0, 60), gon = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd'), rowsShown = tim ? loc.filter((s) => gon(`${s.name} ${s.code ?? ''}`).includes(gon(tim))) : loc;
  return (
    <>
      {head('Theo dõi tiến độ học')}
      <Alert tone="success"><strong>Điều kiện dự thi:</strong> hệ thống cộng giờ từ các buổi đã điểm danh “Có mặt”, rồi so sánh với chỉ tiêu cấu hình của lớp. Hồ sơ và giấy khám sức khỏe còn hạn cũng phải đầy đủ.</Alert>
      <p className="mb-3 flex flex-wrap items-center gap-2 text-sm"><span className="font-semibold text-slate-700">Điều kiện dự thi:</span>
        <LinkButton href={adminUrl('tien-do')}>{`Tất cả (${all.length})`}</LinkButton><LinkButton primary={dk === 'du'} href={adminUrl('tien-do', { dk: 'du' })}>{`Đủ điều kiện thi (${du.length})`}</LinkButton><LinkButton primary={dk === 'chua'} href={adminUrl('tien-do', { dk: 'chua' })}>{`Chưa đủ (${chua.length})`}</LinkButton>
        <LinkButton primary={dk === 'tk'} href={adminUrl('tien-do', { dk: 'tk' })}>{`Cần cấp tài khoản treo giờ (${canCap.length})`}</LinkButton>
        {du.length ? <LinkButton href={adminUrl('sat-hach', { action: 'them-dot' })}>+ Tạo đợt sát hạch</LinkButton> : null}</p>
      <form method="get" className="mb-3 flex flex-wrap items-center gap-2">{dk ? <input type="hidden" name="dk" value={dk} /> : null}
        <input type="search" name="tim" defaultValue={tim} placeholder="Tìm theo tên hoặc mã hồ sơ" aria-label="Tìm học viên" className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm sm:w-[300px]" />
        <button type="submit" className="min-h-[42px] rounded-lg border border-slate-400 bg-white px-3.5 text-sm font-semibold hover:border-brand hover:text-brand">Tìm</button>
        {tim ? <LinkButton href={adminUrl('tien-do', { dk: dk || undefined })}>Xóa tìm</LinkButton> : null}</form>
      <HangFilter scope="#hang-tien-do" className="mb-3" />
      <div id="hang-tien-do">
      <DataTable hang={rowsShown.map((s) => s.license)} empty={tim ? 'Không tìm thấy học viên phù hợp.' : 'Chưa có học viên.'} head={['Học viên', 'Hạng · Lớp', 'Tiến độ tổng', 'Lý thuyết tại lớp', 'Đường trường (DAT)', 'Hồ sơ', 'Kết luận', '']}
        rows={rowsShown.map((s) => [
          <span key="n"><a className="font-semibold text-brand hover:underline" href={adminUrl('tien-do', { action: 'xem', id: s.id })}>{s.name}</a><small className="block text-slate-500">{s.code}</small>{s.tk === 'chua_co' ? <Tag tone="bad">Cần cấp tài khoản treo giờ</Tag> : null}</span>,
          <span key="l">{s.license}<small className="block text-slate-500">{s.className}</small></span>,
          <div key="o"><Progress percent={s.overall} />{s.badge ? <a href={adminUrl('hoc-vien', { action: 'xem', id: s.id }) + '#noi-dung-hoc'}><Tag tone={s.badge.need && s.badge.done >= s.badge.need ? 'ok' : 'neutral'}>{s.badge.done}/{s.badge.need} mục</Tag></a> : <Tag>Chưa cấu hình</Tag>}</div>,
          bar(s.lt), bar(s.dat),
          <Tag key="h" tone={s.profileOk ? 'ok' : 'bad'}>{s.profileOk ? 'Đủ' : 'Thiếu/hết hạn'}</Tag>, <Tag key="k" tone={s.ready ? 'ok' : 'neutral'}>{s.ready ? 'Đủ điều kiện' : 'Chưa đủ'}</Tag>,
          <LinkButton key="c" href={adminUrl('tien-do', { action: 'xem', id: s.id })}>Chi tiết</LinkButton>,
        ])} />
      </div>
    </>
  );
}
