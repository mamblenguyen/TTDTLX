import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/PageHeader';
import { AutoPlaced } from '@/components/schedule/AutoPlaced';
import { BookingWeek, WaitingQueue, type BEntry } from '@/components/schedule/BookingBoard';
import { Card } from '@/components/ui/Card';
import { cn } from '@/components/ui/cn';
import { dmy, todayVN } from '@/lib/format';
import { requirePage } from '@/lib/guard';
import { addDay } from '@/lib/schedule';
import { api } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';

export const metadata: Metadata = { title: 'Đăng ký lịch học' };

const weekStart = (d: string) => addDay(d, -((new Date(Date.parse(`${d}T12:00:00Z`)).getUTCDay() + 6) % 7));
const wdOf = (d: string) => ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'][new Date(`${d}T12:00:00Z`).getUTCDay()];
const pill = 'inline-flex min-h-[36px] items-center rounded-lg border border-slate-400 bg-white px-3 text-sm font-semibold text-slate-800 hover:border-brand hover:bg-brand-soft hover:text-brand';

/** Đăng ký lịch học (nhân viên): hàng chờ duyệt (duyệt hàng loạt) và lịch tuần các đề nghị đặt / đổi giờ của học viên. */
export default async function BookingsPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  const { me, shell } = await requirePage('dang-ky-lich');
  const admin = me.role === 'admin', today = todayVN(), wq = searchParams.tuan ?? '', teacher = admin ? parseInt(searchParams.giao_vien ?? '0', 10) || 0 : 0;
  const wr = await api<BEntry[]>('/booking/waiting');
  if (wr.status >= 400) redirect(adminUrl('dashboard', { msg: (wr.data as any)?.message || 'Bạn không có quyền.', type: 'error' }));
  const waiting = wr.data;
  const week = /^\d{4}-\d{2}-\d{2}$/.test(wq) ? weekStart(wq) : weekStart(waiting.find((e) => e.to.ngay >= today)?.to.ngay ?? waiting[0]?.to.ngay ?? today);
  const days = Array.from({ length: 7 }, (_, i) => addDay(week, i));
  const [er, cfg] = await Promise.all([api<BEntry[]>(`/booking/staff?${new URLSearchParams({ from: days[0], to: days[6], ...(teacher ? { teacherId: String(teacher) } : {}) })}`), admin ? api<{ teachers: { id: number; name: string }[] }>('/calendar/config') : Promise.resolve(null)]);
  const entries = Array.isArray(er.data) ? er.data : [];
  const link = (w: string) => adminUrl('dang-ky-lich', { tuan: w, ...(teacher ? { giao_vien: teacher } : {}) });
  const kind = searchParams.loai === 'book' || searchParams.loai === 'move' ? searchParams.loai : '', all = [...waiting].sort((x, y) => x.id - y.id), shown = kind ? all.filter((e) => e.kind === kind) : all;
  const nBook = all.filter((e) => e.kind === 'book').length, chip = (k: string, label: string, n: number) => <Link key={k} href={adminUrl('dang-ky-lich', { ...(k ? { loai: k } : {}), ...(wq ? { tuan: wq } : {}), ...(teacher ? { giao_vien: teacher } : {}) })} className={cn('rounded-full border px-3 py-1 text-[13px] font-semibold', kind === k ? 'border-brand bg-brand text-white' : 'border-slate-300 bg-white text-slate-700')}>{label} <b>{n}</b></Link>;
  return (
    <>
      <PageHeader me={me} slug="dang-ky-lich" title="Đăng ký lịch học" pending={shell.pending} />
      {admin || me.role === 'sap_lich' ? <AutoPlaced /> : null}
      {waiting.length ? (
        <Card className="mb-5">
          <h2 id="hang-cho" className="mb-3 mt-0 text-[17px] font-bold text-slate-800">Hàng chờ duyệt ({all.length}) <span className="text-xs font-normal text-slate-500">cũ nhất ở trên</span></h2>
          <div className="mb-3 flex flex-wrap gap-2">{chip('', 'Tất cả', all.length)}{chip('book', 'Đăng ký mới', nBook)}{chip('move', 'Đổi lịch', all.length - nBook)}</div>
          <WaitingQueue rows={shown} inWeek={entries.map((e) => e.id)} wd={Object.fromEntries(shown.map((e) => [e.id, wdOf(e.to.ngay)]))} />
        </Card>
      ) : null}
      <Card>
        <h2 className="mb-1.5 mt-0 text-[17px] font-bold text-slate-800">Đăng ký và đổi lịch học của học viên</h2>
        <p className="mb-3 mt-0 text-[13px] text-slate-500">Lịch tuần chỉ hiện các khung giờ học viên đăng ký hoặc đề nghị đổi. Bấm vào một khung để xem chi tiết và duyệt. Giáo viên duyệt trước, quản lý duyệt cuối.</p>
        {waiting.length ? <div role="status" className="mb-3 rounded-lg bg-amber-50 px-3.5 py-2.5 text-sm"><strong>{waiting.length} đề nghị đang chờ bạn duyệt:</strong>
          <ul className="m-0 mt-1 pl-5">{waiting.slice(0, 8).map((e) => <li key={e.id}><a className="font-semibold text-brand hover:underline" href={`${link(weekStart(e.to.ngay))}#dk-${e.id}`}>{`${e.to.ngay.slice(8, 10)}/${e.to.ngay.slice(5, 7)} ${e.to.gio_bat_dau}–${e.to.gio_ket_thuc} · ${e.studentName} · ${e.kind === 'move' ? 'đổi lịch' : e.content}`}</a></li>)}</ul></div> : null}
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <Link href={link(addDay(week, -7))} aria-label="Tuần trước" className={pill}>‹</Link><Link href={link(weekStart(today))} className={pill}>Tuần này</Link><Link href={link(addDay(week, 7))} aria-label="Tuần sau" className={pill}>›</Link>
          <strong className="text-sm">{dmy(week)} – {dmy(days[6])}</strong>
          {admin ? <form method="get" className="ml-auto flex items-center gap-1.5 text-sm"><input type="hidden" name="tuan" value={week} /><label className="flex items-center gap-1.5">Giáo viên <select name="giao_vien" defaultValue={teacher} className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-2 text-sm"><option value="0">Tất cả</option>{(cfg?.data?.teachers ?? []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label><button type="submit" className={pill}>Lọc</button></form> : null}
        </div>
        <ul className="mb-3 flex list-none flex-wrap gap-2 p-0 text-xs"><li className="rounded border border-amber-400 bg-amber-50 px-2 py-0.5">Chờ giáo viên</li><li className="rounded border border-violet-400 bg-violet-50 px-2 py-0.5">Chờ quản lý</li><li className="rounded border border-emerald-400 bg-emerald-50 px-2 py-0.5">Đã duyệt</li><li className="rounded border border-red-300 bg-red-50 px-2 py-0.5">Từ chối / không thực hiện</li><li className="rounded border border-slate-300 px-2 py-0.5">⇄ Đề nghị đổi lịch</li></ul>
        <BookingWeek entries={entries} days={days} admin={admin} />
        {!entries.length ? <p className="mb-0 mt-3 text-sm text-slate-500">Tuần này chưa có đăng ký hoặc đề nghị đổi lịch nào{waiting.length ? '. Xem danh sách đang chờ ở phía trên.' : '.'}</p> : null}
      </Card>
    </>
  );
}
