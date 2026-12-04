import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { Metadata } from 'next';
import { PageHeader } from '@/components/layout/PageHeader';
import { PlanPicker, QueueTable, type PlanRow, type QueueItem } from '@/components/practice/PracticeParts';
import { Alert } from '@/components/ui/Alert';
import { Tag } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ConfirmForm } from '@/components/ui/ConfirmForm';
import { DataTable } from '@/components/ui/DataTable';
import { LinkButton } from '@/components/ui/Panel';
import { FAIL_MSG } from '@/lib/biz';
import { dmy } from '@/lib/format';
import { requirePage } from '@/lib/guard';
import { isAdmin, isOffice } from '@/lib/permissions';
import { wdOf } from '@/lib/schedule';
import { api } from '@/lib/server-api';
import { adminUrl } from '@/lib/urls';
import { approveProposalAction, confirmPlanAction, dismissProposalAction, practiceConfigAction, reschedulePracticeAction, schedulePracticeAction } from './actions';
import { FoldCard } from '@/components/ui/FoldCard';

export const metadata: Metadata = { title: 'Chờ xếp thực hành' };

const ALL_CATS: [string, string][] = [['san_tho', 'Sân thô (tự chọn)'], ['sa_hinh', 'Sa hình'], ['duong_truong', 'Đường trường (DAT)']];
const sel = 'min-h-[38px] rounded-lg border border-slate-300 bg-white px-2 text-sm';
const when = (s?: string) => (s ? `${wdOf(s.slice(0, 10))} ${dmy(s.slice(0, 10))} ${s.slice(11)}` : '');
const chips = (needs: { text: string }[]) => (needs.length ? <span className="flex flex-wrap gap-1">{needs.map((n, i) => <Tag key={i} tone="warn">{n.text}</Tag>)}</span> : <Tag tone="ok">Đã đủ thực hành bắt buộc</Tag>);

/** Chờ xếp thực hành: học viên xong lý thuyết còn thiếu thực hành; gợi ý giờ rảnh (thầy + xe), xếp một chạm hoặc xếp trọn gói. */
export default async function PracticeQueuePage({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  const { me, shell } = await requirePage('xep-thuc-hanh');
  if (!isOffice(me)) redirect(adminUrl('dashboard', { msg: 'Bạn không có quyền truy cập mục này.', type: 'error' }));
  const one = (k: string) => { const v = searchParams[k]; return Array.isArray(v) ? v[0] : v; };
  const head = (t = 'Chờ xếp thực hành') => <PageHeader me={me} slug="xep-thuc-hanh" title={t} pending={shell.pending} />;
  const id = Number(one('id')) || 0, back = (msg: string): never => redirect(adminUrl('xep-thuc-hanh', { msg, type: 'error' }));

  // ---- Xếp trọn gói: xem trước ----
  if (one('plan') === '1') {
    const raw = searchParams.ids, list = Array.isArray(raw) ? raw : raw ? [raw] : [];
    let ids = [...new Set(list.flatMap((x) => x.split(',')).map(Number).filter((n) => n > 0))];
    const days = [7, 14, 21, 30].includes(Number(one('days'))) ? Number(one('days')) : 14, all = one('all') === '1';
    if (all && !ids.length) { const qr = await api<{ items: { id: number; classId?: number; upcoming?: number }[] }>('/practice/queue'); ids = (qr.data?.items ?? []).filter((x) => !x.upcoming).map((x) => Number(x.id)).slice(0, 60); }
    if (!ids.length) back(all ? 'Hiện chưa có học viên nào cần xếp tự động (chưa có buổi thực hành sắp tới).' : 'Hãy chọn ít nhất một học viên để xếp trọn gói.');
    const counts: Record<number, Record<string, number>> = {};   // số buổi do người sắp lịch tự chọn (n_<id>_<hạng mục>)
    if (one('cnt_set') === '1') for (const i of ids) { counts[i] = {}; for (const c of ['san_tho', 'sa_hinh', 'duong_truong']) { const v = one(`n_${i}_${c}`); if (v !== undefined && v !== '') counts[i][c] = Math.max(0, Math.min(60, Math.trunc(Number(v)) || 0)); } }
    const teacherId = Number(one('teacherId')) || 0, startTime = /^\d{2}:\d{2}$/.test(one('startTime') ?? '') ? one('startTime')! : '';   // "lịch chung": một thầy, một giờ cho cả nhóm
    const cfgR = await api<{ teachers: { id: number; name: string; type?: string }[] }>('/calendar/config');
    const teachers = (cfgR.data?.teachers ?? []).filter((t) => !/lý thuyết/i.test(t.type ?? ''));
    const fromDate = /^\d{4}-\d{2}-\d{2}$/.test(one('fromDate') ?? '') ? one('fromDate')! : '';
    const r = await api<{ items: PlanRow[]; maxPerSession: number; students: { id: number; name: string; className?: string; totals?: Record<string, number> }[]; skipped: { name: string; reason: string }[]; shortfalls: { studentName: string; missing: number; label: string }[] }>('/practice/plan', { body: { studentIds: ids, days, only: ['sa_hinh', 'duong_truong'], ...(one('cnt_set') === '1' ? { counts } : {}), ...(teacherId ? { teacherId } : {}), ...(startTime ? { startTime } : {}), ...(fromDate ? { fromDate } : {}) } });
    if (r.status >= 400) back((r.data as any)?.message || FAIL_MSG);
    const d = r.data, rows = [...d.items].sort((a, b) => String(a.studentName).localeCompare(String(b.studentName), 'vi') || (a.date + a.start).localeCompare(b.date + b.start));
    const slim = d.items.map((i: any) => ({ key: i.key, studentId: i.studentId, category: i.category, date: i.date, start: i.start, end: i.end, teacherId: i.teacherId, vehicleId: i.vehicleId, joinSessionId: i.joinSessionId, group: i.group, seats: i.seats }));
    return (
      <>
        {head('Xếp trọn gói')}
        <Card className="mb-5">
          <h2 className="mb-2 mt-0 text-[17px] font-bold text-slate-800">Xếp trọn gói — xem trước</h2>
          <p className="mb-3 mt-0 text-sm"><Link className="font-semibold text-brand hover:underline" href={adminUrl('xep-thuc-hanh')}>← Danh sách chờ xếp thực hành</Link></p>
          <p className="mb-3 mt-0 text-[13px] text-slate-500">Hệ thống đề xuất sẵn các buổi còn thiếu (sa hình và đường trường) vào giờ thầy và xe còn trống, mỗi học viên tối đa một buổi mỗi ngày. Bỏ chọn buổi nào không muốn. Khi bấm <strong>Xếp và báo</strong>, từng buổi vẫn được kiểm tra lại đầy đủ rồi mỗi học viên nhận <strong>một tin</strong> liệt kê mọi buổi mới (học viên không dùng app được đưa vào danh sách báo tay qua Zalo).</p>
          <form method="get" className="mb-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <h3 className="mb-1 mt-0 text-[15px] font-bold text-slate-800">Lịch chung cho cả nhóm</h3>
            <p className="mb-3 mt-0 text-[13px] text-slate-500">Chọn số buổi sa hình và đường trường (DAT) cho từng học viên, rồi chọn một lần thầy dạy, giờ bắt đầu và ngày bắt đầu cho cả nhóm. Để trống thì hệ thống tự chọn thầy và giờ phù hợp. Sân thô xếp riêng ở tab <Link className="font-semibold text-brand hover:underline" href={adminUrl('xep-san-tho')}>Chờ xếp sân thô</Link>. Bấm <strong>Áp dụng</strong> để xếp lại.</p>
            <input type="hidden" name="plan" value="1" />{ids.map((i) => <input key={i} type="hidden" name="ids" value={i} />)}
            {d.students.some((s) => s.totals) ? <fieldset className="m-0 mb-3 grid w-full gap-1.5 border-0 p-0 text-sm"><legend className="mb-1 font-semibold">Số buổi muốn xếp lần này (để trống = xếp đủ phần còn thiếu)</legend><input type="hidden" name="cnt_set" value="1" />{d.students.filter((s) => s.totals).map((s) => <div key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1"><strong className="min-w-[150px]">{s.name}</strong>{([['sa_hinh', 'Sa hình'], ['duong_truong', 'DAT']] as const).filter(([k]) => (s.totals?.[k] ?? 0) > 0).map(([k, l]) => <label key={k} className="flex items-center gap-1.5">{l}<input type="number" name={`n_${s.id}_${k}`} min={0} max={60} defaultValue={counts[s.id]?.[k] ?? s.totals?.[k]} className={`${sel} w-20`} /><small className="text-slate-500">/ {s.totals?.[k]}</small></label>)}</div>)}</fieldset> : null}
            <div className="flex flex-wrap items-end gap-x-4 gap-y-2 text-sm">
              <label className="grid gap-1 font-semibold text-slate-700">Thầy dạy<select name="teacherId" defaultValue={teacherId || ''} className={sel + ' font-normal'}><option value="">Tự chọn thầy phù hợp</option>{teachers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
              <label className="grid gap-1 font-semibold text-slate-700">Giờ bắt đầu<select name="startTime" defaultValue={startTime} className={sel + ' font-normal'}><option value="">Tự chọn giờ</option>{['07:00', '08:00', '09:00', '10:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00', '19:00'].map((t) => <option key={t} value={t}>{t}</option>)}</select></label>
              <label className="grid gap-1 font-semibold text-slate-700">Từ ngày<input type="date" name="fromDate" defaultValue={fromDate} className={sel + ' font-normal'} /></label>
              <label className="grid gap-1 font-semibold text-slate-700">Xếp trong<select name="days" defaultValue={days} className={sel + ' font-normal'}>{[7, 14, 21, 30].map((n) => <option key={n} value={n}>{n} ngày</option>)}</select></label>
              <Button type="submit" variant="secondary">Áp dụng</Button>
            </div>
          </form>
          <p className="my-2 text-sm"><strong>Học viên:</strong> {d.students.map((s, i) => <Tag key={i} className="mr-1">{s.name}{s.className ? ` · ${s.className}` : ''}</Tag>)}</p>
          {d.skipped.map((s) => <p key={s.name} className="my-1 text-sm text-slate-600"><strong>{s.name}:</strong> {s.reason}</p>)}
          {d.shortfalls.map((s) => <Alert key={s.studentName}><strong>{s.studentName}</strong>: chưa đủ giờ trống cho {s.missing} buổi {String(s.label).toLowerCase()} trong {days} ngày tới. Thử chọn nhiều ngày hơn hoặc xếp tay phần còn lại.</Alert>)}
        </Card>
        {!rows.length ? <p className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">Không có buổi nào để xếp.</p> : (
          <form action={confirmPlanAction}>
            <h2 className="mb-3 mt-0 text-[17px] font-bold text-slate-800">Các buổi đề xuất ({rows.length})</h2><PlanPicker rows={rows} max={d.maxPerSession} /></form>
        )}
      </>
    );
  }

  // ---- Gợi ý lịch cho một học viên ----
  if (id) {
    const loai = one('loai') || 'sa_hinh', dur = one('dur') || '';
    const r = await api<{ student: { name: string }; label: string; needs: { text: string; loai?: string }[]; upcoming?: number; next?: string; category: string; durationMin: number; warning?: string; maxPerSession: number; sanTho?: { text: string }; days: number;
      joins: { sessionId: number; date: string; start: string; end: string; teacherName: string; plate: string; members: number }[]; suggestions: { date: string; start: string; end: string; night?: boolean; teacherName: string; plate: string; auto?: boolean; teacherId: number; vehicleId: number }[] }>(`/practice/suggest/${id}?${new URLSearchParams({ loai, ...(dur ? { dur } : {}) })}`);
    if (r.status >= 400) back((r.data as any)?.message || FAIL_MSG);
    const d = r.data, bk = `${loai}|${dur}`;
    return (
      <>
        {head('Gợi ý lịch thực hành')}
        <Card className="mb-5">
          <h2 className="mb-2 mt-0 text-[17px] font-bold text-slate-800">{d.student.name} — gợi ý {d.label.toLowerCase()}</h2>
          <p className="mb-3 mt-0 text-sm"><Link className="font-semibold text-brand hover:underline" href={adminUrl('xep-thuc-hanh')}>← Danh sách chờ xếp thực hành</Link> · <a className="font-semibold text-brand hover:underline" href={adminUrl('hoc-vien', { action: 'xem', id })}>Hồ sơ học viên</a></p>
          <p className="my-2 text-sm"><strong>Còn thiếu:</strong> {chips(d.needs)}</p>
          <p className="my-2 text-sm">{d.upcoming ? <>Đã xếp <strong>{d.upcoming}</strong> buổi sắp tới{d.next ? ` (gần nhất ${when(d.next)})` : ''}.</> : 'Chưa có buổi thực hành nào sắp tới.'}</p>
          <form method="get" className="flex flex-wrap items-center gap-3 text-sm"><input type="hidden" name="id" value={id} />
            <label className="flex items-center gap-1.5">Hạng mục <select name="loai" defaultValue={d.category} className={sel}>{ALL_CATS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
            <label className="flex items-center gap-1.5">Thời lượng <select name="dur" defaultValue={d.durationMin} className={sel}>{[60, 75, 90, 120, 150, 180, 240].map((m) => <option key={m} value={m}>{(m / 60).toString().replace('.', ',')} giờ</option>)}</select></label>
            <Button type="submit" variant="secondary">Xem gợi ý</Button></form>
        </Card>
        {d.warning ? <Alert>{d.warning}</Alert> : null}
        {d.category === 'san_tho' ? (
          <Card className="mb-5"><h2 className="mb-1 mt-0 text-[17px] font-bold text-slate-800">Ghép vào buổi sân thô đã có (còn chỗ)</h2><p className="mb-3 mt-0 text-[13px] text-slate-500">Mỗi buổi sân thô tối đa {d.maxPerSession} học viên. {d.sanTho ? `${d.sanTho.text}.` : ''}</p>
            <DataTable empty="Chưa có buổi sân thô nào còn chỗ trong thời gian này — mở buổi mới ở bảng dưới." head={['Ngày', 'Giờ', 'Giáo viên', 'Xe', 'Đã có', '']}
              rows={d.joins.map((j) => [`${wdOf(j.date)} ${dmy(j.date)}`, `${j.start}–${j.end}`, j.teacherName, j.plate, `${j.members}/${d.maxPerSession} học viên`,
                <ConfirmForm key="a" action={schedulePracticeAction} fields={{ studentId: id, category: 'san_tho', joinSessionId: j.sessionId, back: bk }} label="Ghép vào buổi này" variant="primary" />])} /></Card>
        ) : null}
        <Card>
          <h2 className="mb-1 mt-0 text-[17px] font-bold text-slate-800">{d.category === 'san_tho' ? 'Mở buổi sân thô mới' : 'Giờ còn trống'} trong {d.days} ngày tới</h2>
          <p className="mb-3 mt-0 text-[13px] text-slate-500">Đã loại giờ thầy nghỉ / ngoài khung nhận dạy, giờ thầy, xe hoặc học viên đã có buổi, thầy hết giấy phép hoặc không dạy hạng này, xe hết hạn kiểm định / bảo hiểm / giấy phép. Khi bấm Xếp, hệ thống kiểm tra lại đầy đủ rồi mới lưu và báo học viên.</p>
          <DataTable empty="Không tìm thấy giờ trống phù hợp. Thử đổi thời lượng, hạng mục, hoặc xếp tay trên lịch." head={['Ngày', 'Giờ', 'Giáo viên', 'Xe', '']}
            rows={d.suggestions.map((s) => [`${wdOf(s.date)} ${dmy(s.date)}`, <span key="g">{s.start}–{s.end}{s.night ? <Tag tone="info" className="ml-1.5">buổi tối</Tag> : null}</span>, s.teacherName, <span key="x">{s.plate}{s.auto ? <small> (số tự động)</small> : null}</span>,
              <ConfirmForm key="a" action={schedulePracticeAction} fields={{ studentId: id, category: d.category, date: s.date, start: s.start, end: s.end, teacherId: s.teacherId, vehicleId: s.vehicleId, back: bk }} label="Xếp buổi này" variant="primary" />])} />
        </Card>
      </>
    );
  }

  // ---- Danh sách chờ xếp ----
  const mine = one('mine') === '1';
  const [r, zt, cfg] = await Promise.all([api<{ items: QueueItem[] }>(`/practice/queue${mine ? '?mine=1' : ''}`), api<{ pending?: number }>('/zalo-tasks/count'), api<{ sanThoMax: number; sanThoDuration: number; sanThoAuto?: boolean }>('/practice/config')]);
  if (r.status >= 400) redirect(adminUrl('dashboard', { msg: (r.data as any)?.message || FAIL_MSG, type: 'error' }));
  const pr = await api<{ items: { studentId: number; name: string; license: string; fromDate: string; theoryEnd: string; warnings: string[]; items: { date: string; start: string; end: string; teacherName: string; plate: string; seats?: number }[] }[] }>('/practice/proposals');
  const proposals = pr.status < 400 ? pr.data.items : [];
  const sr = await api<{ items: { id: number; category: string; date: string; start: string; end: string; teacherName: string; plate: string; members: { id: number; name: string }[]; className: string }[] }>('/practice/sessions?cats=sa_hinh,duong_truong');
  const sessions = sr.status < 400 ? sr.data.items : [];
  const tr = await api<{ teachers: { id: number; name: string; type?: string }[] }>('/calendar/config');
  const teachers = (tr.data?.teachers ?? []).filter((t) => !/lý thuyết/i.test(t.type ?? ''));
  const items = r.data.items.filter((x) => (x.needs?.length ?? 0) > 0), zPending = Number(zt.data?.pending) || 0, ready = items.filter((s) => !s.upcoming).length, c = cfg.data ?? { sanThoMax: 3, sanThoDuration: 90, sanThoAuto: false }, admin = isAdmin(me);
  return (
    <>
      {head()}
      {proposals.length ? (
        <Card className="mb-5 border-brand/40">
          <h2 className="mb-1 mt-0 text-[17px] font-bold text-slate-800">Sân thô tự động chờ duyệt ({proposals.length})</h2>
          <p className="mb-3 mt-0 text-[13px] text-slate-500">Học viên vừa xong lý thuyết: hệ thống đã chọn sẵn giờ, thầy, xe cho sân thô. Bấm <strong>Duyệt</strong> là lưu lịch và báo học viên, thầy một lượt. Chưa duyệt thì chưa báo ai.</p>
          <div className="grid gap-3">
            {proposals.map((p) => (
              <div key={p.studentId} className="rounded-xl border border-slate-200 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div><strong>{p.name}</strong> <Tag className="ml-1">Hạng {p.license}</Tag> <span className="text-[13px] text-slate-500">xong lý thuyết {dmy(p.theoryEnd)}</span></div>
                  <div className="flex flex-wrap gap-2">
                    <form action={approveProposalAction}><input type="hidden" name="studentId" value={p.studentId} /><Button type="submit">Duyệt xếp {p.items.length} buổi</Button></form>
                    <form action={dismissProposalAction}><input type="hidden" name="studentId" value={p.studentId} /><Button type="submit" variant="secondary">Bỏ qua</Button></form>
                    <form action={dismissProposalAction}><input type="hidden" name="studentId" value={p.studentId} /><input type="hidden" name="off" value="1" /><Button type="submit" variant="secondary">Không đề xuất nữa</Button></form>
                  </div>
                </div>
                {p.warnings.map((w, i) => <p key={i} className="mb-0 mt-2 rounded-lg bg-amber-50 px-3 py-1.5 text-[13px] text-amber-900">{w}</p>)}
                <ul className="mb-0 mt-2 list-none p-0 text-sm">{p.items.map((it, i) => <li key={i} className="py-0.5">{wdOf(it.date)} {dmy(it.date)} · {it.start}–{it.end} · {it.teacherName} · Xe {it.plate}{it.seats && it.seats > 1 ? ` · ghép nhóm ${it.seats} học viên` : ''}</li>)}</ul>
              </div>
            ))}
          </div>
        </Card>
      ) : null}
      <Card className="mb-5">
        <h2 className="mb-2 mt-0 text-[17px] font-bold text-slate-800">Học viên chờ xếp thực hành ({items.length})</h2>
        <details className="mb-3 text-[13px] text-slate-500"><summary className="cursor-pointer font-semibold text-brand">Cách hoạt động</summary><p className="mb-0 mt-1.5">Học viên đã xong chuỗi lý thuyết và còn thiếu nội dung thực hành bắt buộc. Người chưa có buổi sắp tới nằm trên cùng. Bấm "Gợi ý" để xem giờ còn trống của thầy và xe rồi xếp một chạm.</p></details>
        <p className="mb-3 mt-0"><Link href={adminUrl('xep-thuc-hanh', mine ? {} : { mine: 1 })} aria-pressed={mine} className={`inline-flex min-h-[36px] items-center rounded-full border px-3.5 text-[13px] font-semibold ${mine ? 'border-brand bg-brand-soft text-brand' : 'border-slate-300 bg-white text-slate-700 hover:border-brand'}`}>{mine ? '✓ ' : ''}Chỉ học viên tôi phụ trách</Link></p>
        {zPending > 0 ? <p className="mb-3 mt-0 rounded-lg bg-amber-50 px-3.5 py-2.5 text-sm"><strong>{zPending}</strong> học viên đang chờ báo tay qua Zalo (không dùng app hoặc chọn nhận Zalo). <Link className="font-semibold text-brand hover:underline" href={adminUrl('bao-zalo')}>Mở danh sách báo Zalo</Link></p> : null}
        {ready ? <p className="mb-3 mt-0 rounded-lg bg-blue-50 px-3.5 py-2.5 text-sm"><strong>{ready}</strong> học viên chưa có buổi thực hành sắp tới. <Link className="font-semibold text-brand hover:underline" href={adminUrl('xep-thuc-hanh', { plan: 1, all: 1, days: 14 })}>Xếp tự động cho tất cả ({ready})</Link> <small className="text-slate-500">Hệ thống đề xuất cả gói, bạn xem lại rồi bấm duyệt một lần.</small></p> : null}
        <QueueTable items={items} />
      </Card>
      <p className="mb-5 mt-0 rounded-lg bg-blue-50 px-3.5 py-2.5 text-sm">Học viên còn đang học lý thuyết muốn học thực hành sớm: bật ở tab <Link className="font-semibold text-brand hover:underline" href={adminUrl('hoc-som')}>Cho học sớm</Link>.</p>
      {admin ? <p className="mt-5 text-[13px] text-slate-500">Số học viên tối đa mỗi buổi sân thô và tùy chọn tự xếp sân thô nằm ở <Link className="font-semibold text-brand hover:underline" href={adminUrl('cai-dat-san-tho')}>Cài đặt → Sân thô</Link>.</p> : null}
      {sessions.length ? (
        <FoldCard className="mt-5" title={<>Chọn lại ngày chạy sa hình, DAT đã xếp ({sessions.length})</>}>
          <p className="mb-3 mt-0 text-[13px] text-slate-500">Sửa ô ngày của từng buổi và/hoặc đổi thầy, giờ bắt đầu cho tất cả buổi đã tích. Hệ thống kiểm tra lại từng buổi, <strong>không cho trùng giờ thầy, xe hoặc lịch học viên</strong>; buổi nào trùng hoặc đã ghép đưa rước thì giữ nguyên và báo lý do. Học viên và thầy được báo lịch mới.</p>
          <form action={reschedulePracticeAction}>
            <div className="mb-3 flex flex-wrap items-end gap-x-4 gap-y-2 text-sm">
              <label className="grid gap-1 font-semibold text-slate-700">Đổi thầy (tất cả buổi đã tích)<select name="teacherId" defaultValue="" className={sel + ' font-normal'}><option value="">Giữ nguyên thầy</option>{teachers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
              <label className="grid gap-1 font-semibold text-slate-700">Đổi giờ bắt đầu<select name="startTime" defaultValue="" className={sel + ' font-normal'}><option value="">Giữ nguyên giờ</option>{['07:00', '08:00', '09:00', '10:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00', '19:00'].map((t) => <option key={t} value={t}>{t}</option>)}</select></label>
            </div>
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full min-w-[720px] border-collapse text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500"><tr><th className="p-2.5">Chọn</th><th className="p-2.5">Loại</th><th className="p-2.5">Ngày hiện tại</th><th className="p-2.5">Chọn ngày mới</th><th className="p-2.5">Giờ</th><th className="p-2.5">Thầy · Xe</th><th className="p-2.5">Học viên</th></tr></thead>
                <tbody>{sessions.map((g) => (
                  <tr key={g.id} className="border-t border-slate-100">
                    <td className="p-2.5"><input type="checkbox" name="r" value={g.id} aria-label={`Chọn buổi ${dmy(g.date)} ${g.start}`} className="size-4 accent-brand" /></td>
                    <td className="p-2.5"><Tag tone={g.category === 'duong_truong' ? 'info' : 'warn'}>{g.category === 'duong_truong' ? 'DAT' : 'Sa hình'}</Tag></td>
                    <td className="p-2.5">{wdOf(g.date)} {dmy(g.date)}</td>
                    <td className="p-2.5"><input type="date" name={`d_${g.id}`} defaultValue={g.date} className={sel} aria-label={`Ngày mới của buổi ${dmy(g.date)}`} /></td>
                    <td className="p-2.5">{g.start}–{g.end}</td><td className="p-2.5">{g.teacherName} · {g.plate}</td><td className="p-2.5">{g.members.map((m) => m.name).join(', ') || g.className || '—'}</td>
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
