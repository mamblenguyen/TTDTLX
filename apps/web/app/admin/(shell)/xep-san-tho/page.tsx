import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/PageHeader';
import { SanThoProposals, loadProposals } from '@/components/practice/SanThoProposals';
import { PlanPicker, type PlanRow, type QueueItem } from '@/components/practice/PracticeParts';
import { Alert } from '@/components/ui/Alert';
import { Tag } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { FAIL_MSG } from '@/lib/biz';
import { requirePage } from '@/lib/guard';
import { isOffice } from '@/lib/permissions';
import { api } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import { dmy } from '@/lib/format';
import { wdOf } from '@/lib/schedule';
import { addToGroupsAction, confirmSanThoAction, rescheduleAction } from './actions';
import { FoldCard } from '@/components/ui/FoldCard';
import { HangFilter } from '@/components/ui/HangFilter';

export const metadata: Metadata = { title: 'Chờ xếp sân thô' };
const sel = 'min-h-[38px] rounded-lg border border-slate-300 bg-white px-2 text-sm';

/** Chờ xếp sân thô: người sắp lịch chọn học viên và số buổi; hệ thống tự chia giờ và thầy trong đúng khung dạy, ghép nhiều học viên vào chung buổi. */
export default async function SanThoQueuePage({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  const { me, shell } = await requirePage('xep-san-tho');
  if (!isOffice(me)) redirect(adminUrl('dashboard', { msg: 'Bạn không có quyền truy cập mục này.', type: 'error' }));
  const one = (k: string) => { const v = searchParams[k]; return Array.isArray(v) ? v[0] : v; };
  const head = (t = 'Chờ xếp sân thô') => <PageHeader me={me} slug="xep-san-tho" title={t} pending={shell.pending} />;
  const back = (msg: string): never => redirect(adminUrl('xep-san-tho', { msg, type: 'error' }));
  const days = [7, 14, 21, 30].includes(Number(one('days'))) ? Number(one('days')) : 7;

  // ---- Xem trước ----
  if (one('plan') === '1') {
    const raw = searchParams.ids, list = Array.isArray(raw) ? raw : raw ? [raw] : [];
    const ids = [...new Set(list.map(Number).filter((n) => n > 0))];
    if (!ids.length) back('Hãy tích chọn ít nhất một học viên.');
    const counts: Record<number, { san_tho: number }> = {};
    for (const i of ids) counts[i] = { san_tho: Math.max(0, Math.min(20, Math.trunc(Number(one('n_' + i))) || 0)) };
    const teacherId = Number(one('teacherId')) || 0, startTime = /^\d{2}:\d{2}$/.test(one('startTime') ?? '') ? one('startTime')! : '', fromDate = /^\d{4}-\d{2}-\d{2}$/.test(one('fromDate') ?? '') ? one('fromDate')! : '';
    const cfgR = await api<{ teachers: { id: number; name: string; type?: string }[] }>('/calendar/config');
    const teachers = (cfgR.data?.teachers ?? []).filter((t) => !/lý thuyết/i.test(t.type ?? ''));
    const r = await api<{ items: PlanRow[]; maxPerSession: number; skipped: { name: string; reason: string }[]; shortfalls: { studentName: string; missing: number }[] }>('/practice/plan', { body: { studentIds: ids, days, only: ['san_tho'], sanThoIds: ids, counts, ...(teacherId ? { teacherId } : {}), ...(startTime ? { startTime } : {}), ...(fromDate ? { fromDate } : {}) } });
    if (r.status >= 400) back((r.data as any)?.message || FAIL_MSG);
    const d = r.data, rows = [...d.items].sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start) || String(a.studentName).localeCompare(String(b.studentName), 'vi'));
    const slim = d.items.map((i: any) => ({ key: i.key, studentId: i.studentId, category: i.category, date: i.date, start: i.start, end: i.end, teacherId: i.teacherId, vehicleId: i.vehicleId, joinSessionId: i.joinSessionId, group: i.group, seats: i.seats }));
    return (
      <>
        {head()}
        <Card className="mb-5">
          <h2 className="mb-2 mt-0 text-[17px] font-bold text-slate-800">Xếp sân thô — xem trước</h2>
          <p className="mb-3 mt-0 text-sm"><Link className="font-semibold text-brand hover:underline" href={adminUrl('xep-san-tho')}>← Danh sách chờ xếp sân thô</Link></p>
          <p className="mb-3 mt-0 text-[13px] text-slate-500">Hệ thống chia giờ và thầy trong đúng khung thầy nhận dạy, không trùng thầy, xe hoặc lịch của học viên, và ghép nhiều học viên vào chung một buổi (tối đa {d.maxPerSession} người). Bỏ chọn buổi nào không muốn rồi bấm <strong>Xếp và báo học viên</strong>.</p>
          <form method="get" className="mb-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <h3 className="mb-1 mt-0 text-[15px] font-bold text-slate-800">Lịch chung cho cả nhóm</h3>
            <p className="mb-3 mt-0 text-[13px] text-slate-500">Chọn một lần, áp dụng cho tất cả học viên đang xếp: thầy dạy, giờ bắt đầu, ngày bắt đầu. Để trống thì hệ thống tự chọn thầy và giờ phù hợp. Bấm <strong>Áp dụng</strong> để xếp lại.</p>
            <input type="hidden" name="plan" value="1" />{ids.map((i) => <span key={i}><input type="hidden" name="ids" value={i} /><input type="hidden" name={`n_${i}`} value={one('n_' + i) ?? ''} /></span>)}
            <div className="flex flex-wrap items-end gap-x-4 gap-y-2 text-sm">
              <label className="grid gap-1 font-semibold text-slate-700">Thầy dạy<select name="teacherId" defaultValue={teacherId || ''} className={sel + ' font-normal'}><option value="">Tự chọn thầy phù hợp</option>{teachers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
              <label className="grid gap-1 font-semibold text-slate-700">Giờ bắt đầu<select name="startTime" defaultValue={startTime} className={sel + ' font-normal'}><option value="">Tự chọn giờ</option>{['07:00', '08:00', '09:00', '10:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00', '19:00'].map((t) => <option key={t} value={t}>{t}</option>)}</select></label>
              <label className="grid gap-1 font-semibold text-slate-700">Từ ngày<input type="date" name="fromDate" defaultValue={fromDate} className={sel + ' font-normal'} /></label>
              <label className="grid gap-1 font-semibold text-slate-700">Xếp trong<select name="days" defaultValue={days} className={sel + ' font-normal'}>{[7, 14, 21, 30].map((n) => <option key={n} value={n}>{n} ngày</option>)}</select></label>
              <Button type="submit" variant="secondary">Áp dụng</Button>
            </div>
          </form>
          {d.skipped.map((s) => <p key={s.name} className="my-1 text-sm text-slate-600"><strong>{s.name}:</strong> {s.reason}</p>)}
          {d.shortfalls.map((s) => <Alert key={s.studentName}><strong>{s.studentName}</strong>: chưa đủ giờ trống cho {s.missing} buổi sân thô trong {days} ngày tới. Thử chọn nhiều ngày hơn.</Alert>)}
        </Card>
        {!rows.length ? <p className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">Không có buổi nào để xếp (số buổi bằng 0 hoặc học viên đã đủ buổi sắp tới).</p> : (
          <form action={confirmSanThoAction}>
            <h2 className="mb-3 mt-0 text-[17px] font-bold text-slate-800">Các buổi sân thô đề xuất ({rows.length})</h2><PlanPicker rows={rows} max={d.maxPerSession} /></form>
        )}
      </>
    );
  }

  // ---- Danh sách ----
  const r = await api<{ items: QueueItem[] }>('/practice/queue');
  const proposals = await loadProposals();
  if (r.status >= 400) redirect(adminUrl('dashboard', { msg: (r.data as any)?.message || FAIL_MSG, type: 'error' }));
  /** Còn thiếu buổi bắt buộc và chưa xếp đủ: cần xếp. */
  const can = (x: QueueItem) => !!x.sanTho && x.sanTho.want !== 'no' && !x.sanTho.thoi && Math.ceil(x.sanTho.min - x.sanTho.done - 1e-9) - (x.sanTho.upcoming ?? 0) > 0;
  const items = r.data.items.filter((x) => x.sanTho && !x.sanTho.complete).sort((a, b) => Number(can(b)) - Number(can(a)));
  const gr = await api<{ max: number; items: { id: number; date: string; start: string; end: string; teacherName: string; plate: string; members: { id: number; name: string }[]; seatsLeft: number }[] }>('/practice/san-tho-groups');
  const groups = gr.status < 400 ? gr.data.items : [];
  const cfgR = await api<{ teachers: { id: number; name: string; type?: string }[] }>('/calendar/config');
  const teachers = (cfgR.data?.teachers ?? []).filter((t) => !/lý thuyết/i.test(t.type ?? ''));
  return (
    <>
      {head()}
      <SanThoProposals proposals={proposals} back="xep-san-tho" />
      <Card>
        <h2 className="mb-2 mt-0 text-[17px] font-bold text-slate-800">Học viên chờ xếp sân thô ({items.filter(can).length})</h2>
        <details className="mb-3 text-[13px] text-slate-500"><summary className="cursor-pointer font-semibold text-brand">Cách hoạt động</summary><p className="mb-0 mt-1.5">Mỗi học viên học 4 buổi sân thô bắt buộc, có thể học thêm tới 6 buổi. Học viên còn thiếu buổi được tích sẵn. Tích thêm người cần xếp, nhập số buổi muốn xếp lần này, rồi bấm <strong>Xem trước</strong>. Hệ thống tự chia giờ và thầy đúng thời gian dạy; bạn xem lại rồi mới lưu.</p></details>
        {!items.length ? <div className="text-sm text-slate-600"><p className="m-0">Chưa có học viên nào cần xếp sân thô.</p><p className="mb-0 mt-2 text-[13px] text-slate-500">Chỉ học viên <strong>đã xong lý thuyết</strong> hoặc <strong>được bật học thực hành sớm</strong> mới hiện ở đây. Học viên đang học lý thuyết (6 tuần) thì vào <Link className="font-semibold text-brand hover:underline" href={adminUrl('xep-thuc-hanh')}>Chờ xếp thực hành</Link>, mục "Học viên đang học lý thuyết", bấm <strong>Cho học sớm</strong>. Học viên chưa được duyệt lịch lý thuyết thì duyệt ở <Link className="font-semibold text-brand hover:underline" href={adminUrl('duyet-ly-thuyet')}>Duyệt lý thuyết</Link> trước.</p></div> : (
          <form method="get">
            <input type="hidden" name="plan" value="1" />
            <div className="mb-3 flex flex-wrap items-center gap-3 text-sm">
              <label className="flex items-center gap-1.5">Xếp trong <select name="days" defaultValue={days} className={sel}>{[7, 14, 21, 30].map((n) => <option key={n} value={n}>{n} ngày tới</option>)}</select></label>
              <Button type="submit">Xem trước xếp sân thô</Button>
            </div>
            <HangFilter scope="#hang-san-tho" className="mb-3" />
            <div id="hang-san-tho" className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="rtable w-full md:min-w-[640px] border-collapse text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500"><tr><th className="p-2.5">Chọn</th><th className="p-2.5">Học viên</th><th className="p-2.5">Tiến độ sân thô</th><th className="p-2.5">Đã xếp sắp tới</th><th className="p-2.5">Số buổi xếp lần này</th></tr></thead>
                <tbody>{items.map((s) => {
                  const st = s.sanTho!, left = Math.max(0, Math.ceil(st.min - st.done - 1e-9) - (st.upcoming ?? 0));
                  return (
                    <tr key={s.id} data-hang={s.license || ''} className="border-t border-slate-100">
                      <td className="p-2.5"><input type="checkbox" name="ids" value={s.id} defaultChecked={can(s)} className="size-4 accent-brand" aria-label={`Chọn ${s.name}`} /></td>
                      <td className="p-2.5"><strong>{s.name}</strong><br /><span className="text-xs text-slate-500">{[s.code, `Hạng ${s.license}`].filter(Boolean).join(' · ')}</span></td>
                      <td className="p-2.5">{st.done}/{st.min}{st.max > st.min ? ` (tối đa ${st.max})` : ''} buổi {st.want === 'no' ? <Tag>Được miễn</Tag> : st.thoi ? <Tag>Đã chuyển DAT</Tag> : st.done >= st.min ? <Tag tone="ok">Đủ buổi bắt buộc</Tag> : null}</td>
                      <td className="p-2.5">{st.upcoming ? `${st.upcoming} buổi` : '—'}</td>
                      <td className="p-2.5"><input type="number" name={`n_${s.id}`} min={0} max={st.max || 20} defaultValue={left || 1} className={`${sel} w-20`} aria-label={`Số buổi sân thô của ${s.name}`} /></td>
                    </tr>
                  );
                })}</tbody>
              </table>
            </div>
          </form>
        )}
      </Card>
      <FoldCard className="mt-5" title={<>Thêm học viên vào buổi sân thô đã xếp ({groups.length})</>}>
        <p className="mb-3 mt-0 text-[13px] text-slate-500">Buổi sân thô nhóm tối đa {gr.data?.max ?? 3} học viên. Tích các buổi muốn thêm người, tích học viên cần thêm rồi bấm nút. Hệ thống kiểm tra lại từng buổi (trùng lịch, hết chỗ…) và báo học viên.</p>
        {!groups.length ? <p className="m-0 text-sm text-slate-500">Chưa có buổi sân thô nào sắp tới.</p> : (
          <form action={addToGroupsAction}>
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="rtable w-full md:min-w-[640px] border-collapse text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500"><tr><th className="p-2.5">Chọn</th><th className="p-2.5">Ngày</th><th className="p-2.5">Giờ</th><th className="p-2.5">Thầy · Xe</th><th className="p-2.5">Học viên đã có</th><th className="p-2.5">Chỗ trống</th></tr></thead>
                <tbody>{groups.map((g) => (
                  <tr key={g.id} className="border-t border-slate-100">
                    <td className="p-2.5"><input type="checkbox" name="g" value={g.id} disabled={!g.seatsLeft} aria-label={`Chọn buổi ${dmy(g.date)} ${g.start}`} className="size-4 accent-brand" /></td>
                    <td className="p-2.5">{wdOf(g.date)} {dmy(g.date)}</td><td className="p-2.5">{g.start}–{g.end}</td><td className="p-2.5">{g.teacherName} · {g.plate}</td>
                    <td className="p-2.5">{g.members.map((m) => m.name).join(', ') || '—'}</td>
                    <td className="p-2.5">{g.seatsLeft ? <Tag tone="ok">còn {g.seatsLeft}</Tag> : <Tag>đầy</Tag>}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
            <p className="mb-2 mt-4 text-sm font-semibold">Học viên cần thêm vào các buổi đã tích:</p>
            {!items.length ? <p className="m-0 text-sm text-slate-500">Chưa có học viên nào đủ điều kiện học sân thô.</p> : (
              <div className="mb-3 flex flex-wrap gap-x-5 gap-y-2 text-sm">{items.map((s) => <label key={s.id} className="flex items-center gap-1.5"><input type="checkbox" name="s" value={s.id} className="size-4 accent-brand" />{s.name}</label>)}</div>
            )}
            <Button type="submit">Thêm học viên vào các buổi đã chọn</Button>
          </form>
        )}
      </FoldCard>
      {groups.length ? (
        <FoldCard className="mt-5" title={<>Chọn lại ngày chạy sân thô</>}>
          <p className="mb-3 mt-0 text-[13px] text-slate-500">Đổi ngày của từng buổi (sửa ô ngày), và/hoặc đổi thầy, giờ bắt đầu cho tất cả buổi đã tích; một buổi đổi là đổi cho mọi học viên trong buổi đó. Hệ thống kiểm tra lại từng buổi, <strong>không cho trùng giờ thầy, xe hoặc lịch học viên</strong>; buổi nào trùng thì giữ nguyên và báo lý do. Học viên và thầy được báo lịch mới.</p>
          <form action={rescheduleAction}>
            <div className="mb-3 flex flex-wrap items-end gap-x-4 gap-y-2 text-sm">
              <label className="grid gap-1 font-semibold text-slate-700">Đổi thầy (tất cả buổi đã tích)<select name="teacherId" defaultValue="" className={sel + ' font-normal'}><option value="">Giữ nguyên thầy</option>{teachers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
              <label className="grid gap-1 font-semibold text-slate-700">Đổi giờ bắt đầu<select name="startTime" defaultValue="" className={sel + ' font-normal'}><option value="">Giữ nguyên giờ</option>{['07:00', '08:00', '09:00', '10:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00', '19:00'].map((t) => <option key={t} value={t}>{t}</option>)}</select></label>
            </div>
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="rtable w-full md:min-w-[640px] border-collapse text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500"><tr><th className="p-2.5">Chọn</th><th className="p-2.5">Ngày hiện tại</th><th className="p-2.5">Chọn ngày mới</th><th className="p-2.5">Giờ</th><th className="p-2.5">Thầy · Xe</th><th className="p-2.5">Học viên</th></tr></thead>
                <tbody>{groups.map((g) => (
                  <tr key={g.id} className="border-t border-slate-100">
                    <td className="p-2.5"><input type="checkbox" name="r" value={g.id} aria-label={`Chọn buổi ${dmy(g.date)} ${g.start}`} className="size-4 accent-brand" /></td>
                    <td className="p-2.5">{wdOf(g.date)} {dmy(g.date)}</td>
                    <td className="p-2.5"><input type="date" name={`d_${g.id}`} defaultValue={g.date} className={sel} aria-label={`Ngày mới của buổi ${dmy(g.date)}`} /></td>
                    <td className="p-2.5">{g.start}–{g.end}</td><td className="p-2.5">{g.teacherName} · {g.plate}</td><td className="p-2.5">{g.members.map((m) => m.name).join(', ') || '—'}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
            <div className="mt-3"><Button type="submit">Lưu thay đổi các buổi đã chọn</Button></div>
          </form>
        </FoldCard>
      ) : null}
    </>
  );
}
