'use client';

import { useState, useTransition } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Tag } from '@/components/ui/Badge';
import { dmy } from '@/lib/format';
import { previewAutoAction, runAutoAction, type AutoOptions, type AutoReport, type AutoXemTruoc } from '@/app/admin/(shell)/chay-tu-dong/actions';

export interface AutoOverview { theory: { ready: number; noChoice: number; enabled: boolean }; practice: { ready: number; hasUpcoming: number; max: number }; pickup: { waiting: number; noDat: number } }
export interface TeacherOption { id: number; name: string }
const sel = 'min-h-[38px] rounded-lg border border-slate-300 bg-white px-2 text-sm';
const HOURS = ['07:00', '08:00', '09:00', '10:00', '13:00', '14:00', '15:00', '16:00', '17:00', '17:30', '18:00', '19:00'];
const SAN_MODES: [AutoOptions['sanTho'], string][] = [['config', 'Theo Cấu hình sân thô (mặc định: chỉ người đã chọn học)'], ['all', 'Xếp sân thô cho mọi học viên còn thiếu'], ['none', 'Không xếp sân thô lần này']];

/** Chạy tự động toàn bộ: bấm nút mở cửa sổ cấu hình (bước nào, số ngày, sân thô, thầy, giờ, ngày bắt đầu), xem tóm tắt rồi mới chạy. */
export function AutoRunPanel({ o, teachers = [] }: { o: AutoOverview; teachers?: TeacherOption[] }) {
  const [opts, setOpts] = useState<AutoOptions>({ theory: true, practice: true, pickup: true, days: 14, sanTho: 'config', teacherId: 0, startTime: '', fromDate: '' });
  const [open, setOpen] = useState(false), [rep, setRep] = useState<AutoReport | null>(null), [xem, setXem] = useState<AutoXemTruoc | null>(null), [err, setErr] = useState(''), [pending, start] = useTransition();
  const nothing = !(opts.theory && o.theory.ready) && !(opts.practice && o.practice.ready) && !(opts.pickup && o.pickup.waiting);
  const set = (p: Partial<AutoOptions>) => setOpts((c) => ({ ...c, ...p }));
  const run = () => {
    if (!xem) return; const x = xem;
    setErr('');
    start(async () => { const r = await runAutoAction(opts, x); setOpen(false); setXem(null); if (r.ok) setRep(r.report); else setErr(r.message); });
  };
  const xemTruoc = () => { setErr(''); setRep(null); start(async () => { const r = await previewAutoAction(opts); if (r.ok) setXem(r.xem); else { setOpen(false); setErr(r.message); } }); };
  const dong = () => { if (!pending) { setOpen(false); setXem(null); } };
  const stage = (key: 'theory' | 'practice' | 'pickup', title: string, n: number, text: string) => (
    <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 bg-white p-4">
      <input type="checkbox" checked={opts[key]} onChange={(e) => set({ [key]: e.target.checked })} className="mt-1 size-4 accent-brand" />
      <span className="text-sm"><strong className="text-slate-800">{title}</strong> <Tag tone={n ? 'warn' : 'neutral'}>{n} việc</Tag><br /><span className="text-slate-500">{text}</span></span>
    </label>
  );
  const steps = [opts.theory ? `duyệt lý thuyết (${o.theory.ready} học viên)` : '', opts.practice ? `xếp thực hành (${o.practice.ready} học viên)` : '', opts.pickup ? `ghép rước (${o.pickup.waiting} yêu cầu)` : ''].filter(Boolean);
  const teacherName = teachers.find((t) => t.id === opts.teacherId)?.name;
  return (
    <>
      <Card className="mb-5">
        <h2 className="mb-1 mt-0 text-[17px] font-bold text-slate-800">Chạy tự động toàn bộ</h2>
        <p className="mb-3 mt-0 text-[13px] text-slate-500">Duyệt lý thuyết, xếp thực hành và ghép rước trong một lần. Bạn được <strong>xem trước ai học ngày nào, thầy nào</strong>; chỉ sau khi bạn đồng ý, hệ thống mới lưu lịch và báo học viên, thầy.</p>
        <div className="mb-4 grid gap-3 md:grid-cols-3">
          {stage('theory', '1. Duyệt lý thuyết', o.theory.ready, `Học viên đã chọn hình thức${o.theory.noChoice ? ` (còn ${o.theory.noChoice} người chưa chọn, sẽ bỏ qua)` : ''}.`)}
          {stage('practice', '2. Xếp gói thực hành', o.practice.ready, `Học viên đã xong lý thuyết và chưa có buổi sắp tới (tối đa ${o.practice.max} người mỗi lượt): sân thô, sa hình, DAT.`)}
          {stage('pickup', '3. Ghép rước từ lịch DAT', o.pickup.waiting, `Yêu cầu rước của học viên ở tỉnh${o.pickup.noDat ? ` (${o.pickup.noDat} yêu cầu chưa có DAT trong ngày, sẽ bỏ qua)` : ''}; cần có điểm đón.`)}
        </div>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <Button onClick={() => setOpen(true)} disabled={pending || nothing || !(opts.theory || opts.practice || opts.pickup)}>{pending ? 'Đang làm…' : 'Chọn và xem trước'}</Button>
          {nothing ? <span className="text-slate-500">Không có việc nào để chạy ở các giai đoạn đã chọn.</span> : null}
        </div>
      </Card>
      {open ? (
        <div role="dialog" aria-modal="true" aria-label="Cấu hình chạy tự động" className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" onClick={(e) => { if (e.target === e.currentTarget) dong(); }}>
          <div className="max-h-[92vh] w-full max-w-[680px] overflow-y-auto rounded-2xl bg-white p-5 shadow-xl">
            {xem ? <XemTruoc x={xem} pending={pending} lam={opts} onBack={() => setXem(null)} onRun={run} /> : (<>
            <div className="mb-2 flex items-start justify-between gap-3"><h2 className="m-0 text-[17px] font-bold text-slate-800">Chọn việc muốn làm</h2><button type="button" onClick={dong} aria-label="Đóng" className="rounded-lg px-2 py-1 text-lg leading-none text-slate-500 hover:bg-slate-100">×</button></div>
            <p className="mb-3 mt-0 text-[13px] text-slate-500">Chọn xong bấm <strong>Xem trước</strong>. Bước này chưa lưu lịch và chưa báo ai.</p>
            <fieldset className="mb-3 grid gap-1.5 border-0 p-0 text-sm"><legend className="mb-1 font-bold text-slate-800">Các bước sẽ chạy</legend>
              {([['theory', 'Duyệt lý thuyết cho học viên đã chọn hình thức'], ['practice', 'Xếp gói thực hành (sân thô, sa hình, DAT)'], ['pickup', 'Ghép rước từ lịch DAT']] as const).map(([k, l]) => <label key={k} className="flex items-center gap-2"><input type="checkbox" checked={opts[k]} onChange={(e) => set({ [k]: e.target.checked })} className="size-4 accent-brand" />{l}</label>)}
            </fieldset>
            {opts.practice ? (
              <>
                <div className="mb-3 grid gap-x-4 gap-y-2 text-sm sm:grid-cols-2">
                  <label className="grid gap-1 font-semibold text-slate-700">Xếp trong (tự nới thêm nếu thiếu giờ trống)<select value={opts.days} onChange={(e) => set({ days: Number(e.target.value) })} className={sel + ' font-normal'}>{[7, 14, 21, 30].map((n) => <option key={n} value={n}>{n} ngày</option>)}</select></label>
                  <label className="grid gap-1 font-semibold text-slate-700">Bắt đầu từ ngày<input type="date" value={opts.fromDate} onChange={(e) => set({ fromDate: e.target.value })} className={sel + ' font-normal'} /></label>
                  <label className="grid gap-1 font-semibold text-slate-700">Thầy dạy (cho cả lượt)<select value={opts.teacherId} onChange={(e) => set({ teacherId: Number(e.target.value) })} className={sel + ' font-normal'}><option value={0}>Tự chọn thầy phù hợp</option>{teachers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
                  <label className="grid gap-1 font-semibold text-slate-700">Giờ bắt đầu (cho cả lượt)<select value={opts.startTime} onChange={(e) => set({ startTime: e.target.value })} className={sel + ' font-normal'}><option value="">Tự chọn giờ</option>{HOURS.map((t) => <option key={t} value={t}>{t}</option>)}</select></label>
                </div>
                <fieldset className="mb-3 grid gap-1.5 border-0 p-0 text-sm"><legend className="mb-1 font-bold text-slate-800">Sân thô</legend>
                  {SAN_MODES.map(([k, l]) => <label key={k} className="flex items-center gap-2"><input type="radio" name="san-mode" checked={opts.sanTho === k} onChange={() => set({ sanTho: k })} className="size-4 accent-brand" />{l}</label>)}
                </fieldset>
              </>
            ) : null}
            <div className="mb-4 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm">
              <strong>Tóm tắt:</strong> {steps.length ? `sẽ ${steps.join(', ')}.` : 'chưa chọn bước nào.'}
              {opts.practice ? <> Xếp trong {opts.days} ngày{opts.fromDate ? ` từ ${opts.fromDate.split('-').reverse().join('/')}` : ' tới'}{teacherName ? `, thầy ${teacherName}` : ', tự chọn thầy'}{opts.startTime ? `, bắt đầu ${opts.startTime}` : ', tự chọn giờ'}; sân thô: {opts.sanTho === 'all' ? 'cho mọi học viên' : opts.sanTho === 'none' ? 'không xếp' : 'theo cấu hình'}. Mỗi buổi vẫn được kiểm tra không trùng thầy, xe, học viên.</> : null}
            </div>
            <div className="flex justify-end gap-2"><Button variant="secondary" onClick={dong}>Hủy</Button><Button onClick={xemTruoc} disabled={pending || !(opts.theory || opts.practice || opts.pickup)}>{pending ? 'Đang tính lịch…' : 'Xem trước'}</Button></div>
            </>)}
          </div>
        </div>
      ) : null}
      {err ? <Alert>{err}</Alert> : null}
      {rep ? <Report r={rep} /> : null}
    </>
  );
}

const ten = (k: string) => (k === 'online' ? 'học online' : k === 'offline' ? 'học trực tiếp' : k);
/** Danh sách sẽ làm, theo từng học viên; đồng ý mới lưu. */
function XemTruoc({ x, pending, lam, onBack, onRun }: { x: AutoXemTruoc; pending: boolean; lam: AutoOptions; onBack: () => void; onRun: () => void }) {
  const hv = new Map<number, AutoXemTruoc['thucHanh']>(); for (const b of x.thucHanh) hv.set(b.studentId, [...(hv.get(b.studentId) ?? []), b]);
  const ruoc = x.ruoc.filter((r) => !r.noDat), khong = !x.lyThuyet.length && !x.thucHanh.length && !ruoc.length, h = 'mb-1.5 mt-4 text-[15px] font-bold text-slate-800';
  const dong = (t: string, ds: string[]) => (ds.length ? <details className="mt-3 rounded-lg border border-slate-200 px-3"><summary className="cursor-pointer py-2 text-sm font-semibold text-slate-700">{t} ({ds.length})</summary><ul className="mb-2 mt-0 list-disc pl-5 text-sm text-slate-700">{ds.map((d, i) => <li key={i}>{d}</li>)}</ul></details> : null);
  return (
    <>
      <h2 className="m-0 text-[17px] font-bold text-slate-800">Xem trước, chưa lưu</h2>
      <p className="mb-0 mt-1 text-sm text-slate-600">{khong ? 'Không có lịch nào xếp được với lựa chọn này. Bấm Quay lại để đổi.' : `Sẽ duyệt lý thuyết ${x.lyThuyet.length} người, xếp ${x.thucHanh.length} buổi thực hành cho ${hv.size} người${lam.pickup ? `, ghép rước ${ruoc.length} yêu cầu` : ''}.`}</p>
      {x.lyThuyet.length ? <><h3 className={h}>Lý thuyết</h3><ul className="m-0 grid list-none gap-1.5 p-0 text-sm">{x.lyThuyet.map((l) => <li key={l.studentId} className="rounded-lg border border-slate-200 px-3 py-2"><strong>{l.name}</strong> · {ten(l.mode)}{l.first ? `, từ ${dmy(l.first)}${l.last ? ` đến ${dmy(l.last)}` : ''}` : ''}</li>)}</ul></> : null}
      {hv.size ? <><h3 className={h}>Thực hành</h3><ul className="m-0 grid list-none gap-1.5 p-0 text-sm">{[...hv.entries()].map(([id, ds]) => (
        <li key={id} className="rounded-lg border border-slate-200 px-3 py-2"><strong>{ds[0].studentName}</strong> <span className="text-slate-500">({ds.length} buổi)</span>
          <ul className="m-0 mt-1 list-none p-0">{ds.map((b) => <li key={b.key} className="py-0.5 text-slate-700">{dmy(b.date)} {b.start}–{b.end} · {b.label}{b.teacherName ? ` · ${b.teacherName}` : ''}{b.plate ? ` · ${b.plate}` : ''}</li>)}</ul></li>
      ))}</ul></> : null}
      {ruoc.length ? <><h3 className={h}>Ghép rước</h3><p className="mb-1.5 mt-0 text-[13px] text-slate-500">Xe cụ thể được chọn lúc lưu, theo chỗ trống của các buổi DAT trong ngày.</p><ul className="m-0 list-disc pl-5 text-sm text-slate-700">{ruoc.map((r, i) => <li key={i}>{r.name} · {r.meta}</li>)}</ul></> : null}
      {x.conLai ? <p className="mb-0 mt-3 rounded-lg bg-blue-50 p-2.5 text-sm text-blue-900">Còn {x.conLai} người chưa nằm trong lượt này. Lưu xong, bấm chạy thêm lượt nữa.</p> : null}
      {dong('Còn thiếu buổi vì hết giờ trống', x.thieu.map((t) => `${t.name}: thiếu ${t.missing} buổi ${t.label.toLowerCase()}`))}
      {dong('Bỏ qua khi xếp thực hành', x.boQua.map((b) => `${b.name}: ${b.reason}`))}
      {dong('Chưa chọn học online hay trực tiếp', x.chuaChon)}
      {dong('Yêu cầu rước chưa có buổi DAT trong ngày', x.ruoc.filter((r) => r.noDat).map((r) => `${r.name} · ${r.meta}`))}
      <p className="mb-0 mt-4 text-[13px] text-slate-600">Đồng ý thì hệ thống lưu lịch và báo học viên, thầy ngay.</p>
      <div className="sticky -bottom-5 -mx-5 -mb-5 mt-2 flex justify-end gap-2 border-t border-slate-200 bg-white px-5 py-3"><Button variant="secondary" onClick={onBack} disabled={pending}>Quay lại</Button><Button onClick={onRun} disabled={pending || khong}>{pending ? 'Đang lưu…' : 'Đồng ý, xếp lịch'}</Button></div>
    </>
  );
}

function Report({ r }: { r: AutoReport }) {
  const rows: [string, string][] = [];
  if (r.ran.theory) rows.push(['Duyệt lý thuyết', `Đã duyệt ${r.theory.approved} học viên (mỗi người 6 buổi và đã báo).`]);
  if (r.ran.practice) rows.push(['Xếp gói thực hành', `Đã xếp ${r.practice.sessions} buổi cho ${r.practice.students} học viên (trong ${(r.practice as any).days ?? r.ran.days} ngày tới).`]);
  if (r.ran.pickup) rows.push(['Ghép rước', `Đã ghép ${r.pickup.assigned} lượt${r.pickup.pending ? `, còn ${r.pickup.pending} yêu cầu chưa ghép được` : ''}.`]);
  const list = (title: string, items: string[]) => (items.length ? <div className="mb-3"><h3 className="mb-1 mt-0 text-sm font-bold text-slate-800">{title}</h3><ul className="m-0 list-disc pl-5 text-sm text-slate-700">{items.map((x, i) => <li key={i}>{x}</li>)}</ul></div> : null);
  return (
    <Card className="mb-5">
      <h2 className="mb-2 mt-0 text-[17px] font-bold text-slate-800">Kết quả lần chạy</h2>
      <ul className="mb-4 mt-0 list-none p-0 text-sm">{rows.map(([a, b]) => <li key={a} className="mb-1"><strong>{a}:</strong> {b}</li>)}</ul>
      {r.check.conflicts.length ? <Alert>{list('Kiểm tra trùng lịch: CÓ chỗ trùng, cần sửa ngay', r.check.conflicts)}</Alert> : <p className="mb-3 mt-0 text-sm font-semibold text-emerald-700">✓ Đã kiểm tra lại toàn bộ lịch sắp tới: không có chỗ nào trùng giáo viên, xe hay học viên.</p>}
      {list('Việc còn lại phải xử lý tay', r.todo)}
      {list('Chưa chọn hình thức lý thuyết (bỏ qua)', r.theory.noChoice.map((x) => x.name))}
      {list('Duyệt lý thuyết không được', r.theory.failed.map((x) => `${x.name}: ${x.message}`))}
      {list('Học viên bị bỏ qua khi xếp thực hành', r.practice.skipped.map((x) => `${x.name}: ${x.reason}`))}
      {list('Còn thiếu buổi vì hết giờ trống', r.practice.shortfalls.map((x) => `${x.name}: thiếu ${x.missing} buổi ${x.label.toLowerCase()}`))}
      {list('Buổi không lưu được', r.practice.failed.map((x) => `${x.name}: ${x.message}`))}
      {!r.todo.length ? <p className="m-0 text-sm text-emerald-700">Không còn việc nào phải xử lý tay.</p> : null}
    </Card>
  );
}
