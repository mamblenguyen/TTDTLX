import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/PageHeader';
import { Board, type BoardConfig } from '@/components/schedule/Board';
import { DatePicker } from '@/components/schedule/DatePicker';
import { PrintButton } from '@/components/schedule/PrintButton';
import { Card } from '@/components/ui/Card';
import { dmy } from '@/lib/format';
import { requirePage } from '@/lib/guard';
import { addDay, clock, DAY_NAMES, isDate, mins, type BoardData } from '@/lib/schedule';
import { api } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';

export const metadata: Metadata = { title: 'Lịch tổng' };

interface Cfg { students: { id: number; class_id: number; name: string; active: boolean }[]; classes: { id: number; license: string; location: string }[]; practice_categories: Record<string, string>; token: string }
const nav = 'inline-flex min-h-[38px] items-center rounded-lg border border-slate-400 bg-white px-3 text-sm font-semibold text-slate-800 hover:border-brand hover:bg-brand-soft hover:text-brand print:hidden';

/** Lịch tổng: bảng một ngày, mỗi giáo viên một cột, mỗi dòng 30 phút; bấm ô trống để xếp buổi thực hành. */
export default async function BoardPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  const { me, shell } = await requirePage('lich-tong');
  const q = searchParams.ngay ?? '';
  const [br, cr] = await Promise.all([api<BoardData>(`/board${isDate(q) ? `?date=${q}` : ''}`), api<Cfg>('/calendar/config')]);
  if (br.status >= 400) redirect(adminUrl('dashboard', { msg: (br.data as any)?.message || 'Bạn không có quyền.', type: 'error' }));
  const data = br.data, c = cr.data, date = isDate(q) ? q : data.today;
  let lo = mins('06:00'), hi = mins('21:00');
  for (const s of data.sessions) { lo = Math.min(lo, Math.floor(s.a / 60) * 60); hi = Math.max(hi, Math.ceil(s.b / 60) * 60); }
  const dow = new Date(Date.parse(`${date}T12:00:00Z`)).getUTCDay(), month = date.slice(0, 8);
  const classHang: Record<number, string> = {}, classLoc: Record<number, string> = {};
  for (const s of c.students) { const k = c.classes.find((x) => x.id === s.class_id); if (k && !(s.class_id in classHang)) { classHang[s.class_id] = k.license; classLoc[s.class_id] = k.location; } }
  const cfg: BoardConfig = { students: c.students as BoardConfig['students'], class_hang: classHang, class_loc: classLoc, categories: c.practice_categories, token: c.token };
  const last = new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7), 0)).toISOString().slice(0, 10);
  return (
    <>
      <PageHeader me={me} slug="lich-tong" title="Lịch tổng" pending={shell.pending} />
      <p className="mb-3 mt-0 flex flex-wrap items-center gap-2 text-sm print:hidden"><span className="font-semibold text-slate-600">Kiểu xem:</span><span className="rounded-lg border border-brand bg-brand px-3 py-1.5 font-semibold text-white">Theo thầy</span>{([['month', 'Tháng'], ['week', 'Tuần'], ['day', 'Ngày']] as const).map(([k, l]) => <a key={k} href={adminUrl('lich-ca-nhan', { che_do: k })} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:border-brand">{l}</a>)}</p>
      <Card className="mb-4">
        <h2 className="mb-1.5 mt-0 text-[17px] font-bold text-slate-800">Lịch tổng ngày {DAY_NAMES[dow]} {dmy(date)}</h2>
        <details className="mb-3 text-[13px] text-slate-500 print:hidden"><summary className="cursor-pointer font-semibold text-brand">Cách xem</summary><p className="mb-0 mt-1.5">Mỗi giáo viên một cột. Ô <strong>trống</strong> bấm được để xếp buổi thực hành cho học viên; ô xám là giáo viên nghỉ hoặc ngoài giờ nhận dạy; bấm vào buổi đã có để xem hoặc sửa.</p></details>
        <div className="flex flex-wrap items-center gap-2">
          <Link href={adminUrl('lich-tong', { ngay: addDay(date, -1) })} aria-label="Hôm trước" className={nav}>‹</Link>
          <Link href={adminUrl('lich-tong', { ngay: data.today })} className={nav}>Hôm nay</Link>
          <Link href={adminUrl('lich-tong', { ngay: addDay(date, 1) })} aria-label="Hôm sau" className={nav}>›</Link>
          <DatePicker value={date} basePath="/admin/lich-tong" /><PrintButton>In lịch ngày</PrintButton>
          <details className="w-full print:hidden"><summary className="inline-flex min-h-[38px] cursor-pointer list-none items-center rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-600 hover:border-brand">Tùy chọn: xuất Excel, chú thích màu</summary>
          <div className="mt-2 flex flex-wrap items-center gap-3">
          <form method="get" action="/admin/lich-tong/export" className="flex flex-wrap items-center gap-1.5 text-sm text-slate-600 print:hidden">
            <label className="flex items-center gap-1.5">Xuất Excel từ <input type="date" name="tu" defaultValue={`${month}01`} required className="min-h-[38px] rounded-lg border border-slate-300 px-2" /></label>
            <label className="flex items-center gap-1.5">đến <input type="date" name="den" defaultValue={last} required className="min-h-[38px] rounded-lg border border-slate-300 px-2" /></label>
            <button type="submit" className={nav}>Xuất Excel</button>
          </form>
          <span className="flex items-center gap-3 text-xs text-slate-500"><i className="inline-block size-3 rounded border border-slate-300 bg-white" />Trống <i className="inline-block size-3 rounded border border-blue-300 bg-blue-100" />Có buổi <i className="inline-block size-3 rounded bg-slate-300" />Nghỉ / ngoài giờ</span>
          </div></details>
        </div>
      </Card>
      {!data.teachers.length ? <p className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">Chưa có giáo viên đang làm việc.</p> : <Board data={data} cfg={cfg} date={date} lo={lo} hi={hi} />}
      <p className="mb-3 mt-4 text-[13px] text-slate-500 md:hidden">Trên điện thoại, lưới giáo viên × giờ được thay bằng danh sách lịch dạy từng giáo viên bên dưới. Để xếp lịch, mở trang Lịch.</p>
      <Card className="mt-4">
        <h2 className="mb-3 mt-0 text-[17px] font-bold text-slate-800">Lịch dạy từng giáo viên ngày {dmy(date)}</h2>
        {(() => {
          const groups = data.teachers.map((tc) => ({ tc, list: data.sessions.filter((s) => s.teacher === tc.id).sort((x, y) => x.a - y.a), leave: data.blocks.filter((b) => b.teacher === tc.id) })).filter((g) => g.list.length || g.leave.length);
          if (!groups.length) return <p className="m-0 text-sm text-slate-500">Chưa có buổi dạy nào trong ngày.</p>;
          return groups.map(({ tc, list, leave }) => (
            <section key={tc.id} className="mb-3 last:mb-0"><h3 className="mb-1 mt-0 text-sm font-bold text-slate-800">GV {tc.name}</h3>
              <ul className="m-0 list-none p-0 text-sm text-slate-700">
                {list.map((s) => <li key={s.id} className="py-0.5"><strong>{s.start}–{s.end}</strong> · {s.who} · {s.content || s.type}{s.vehicle_name ? ` · Xe ${s.vehicle_name}` : ''}</li>)}
                {leave.map((b, i) => <li key={i} className="py-0.5 text-slate-500"><strong>{clock(b.a)}–{clock(b.b)}</strong> · Nghỉ{b.reason ? `: ${b.reason}` : ''}</li>)}
              </ul></section>
          ));
        })()}
      </Card>
    </>
  );
}
