'use client';

import { useState, useTransition } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Tag } from '@/components/ui/Badge';
import { runAutoAction, type AutoReport } from '@/app/admin/(shell)/chay-tu-dong/actions';

export interface AutoOverview { theory: { ready: number; noChoice: number; enabled: boolean }; practice: { ready: number; hasUpcoming: number; max: number }; pickup: { waiting: number; noDat: number } }
const sel = 'min-h-[38px] rounded-lg border border-slate-300 bg-white px-2 text-sm';

/** Một nút làm lần lượt: duyệt lý thuyết, xếp gói thực hành, ghép rước. Có chọn giai đoạn và số ngày; kết quả hiện ngay bên dưới. */
export function AutoRunPanel({ o }: { o: AutoOverview }) {
  const [opts, setOpts] = useState({ theory: true, practice: true, pickup: true, days: 14 });
  const [rep, setRep] = useState<AutoReport | null>(null), [err, setErr] = useState(''), [pending, start] = useTransition();
  const nothing = !(opts.theory && o.theory.ready) && !(opts.practice && o.practice.ready) && !(opts.pickup && o.pickup.waiting);
  const run = () => {
    if (!window.confirm('Chạy tự động toàn bộ? Hệ thống sẽ xếp lịch và báo học viên, thầy ngay, không có bước xem lại.')) return;
    setErr(''); setRep(null);
    start(async () => { const r = await runAutoAction(opts); if (r.ok) setRep(r.report); else setErr(r.message); });
  };
  const stage = (key: 'theory' | 'practice' | 'pickup', title: string, n: number, text: string) => (
    <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 bg-white p-4">
      <input type="checkbox" checked={opts[key]} onChange={(e) => setOpts({ ...opts, [key]: e.target.checked })} className="mt-1 size-4 accent-brand" />
      <span className="text-sm"><strong className="text-slate-800">{title}</strong> <Tag tone={n ? 'warn' : 'neutral'}>{n} việc</Tag><br /><span className="text-slate-500">{text}</span></span>
    </label>
  );
  return (
    <>
      <Card className="mb-5">
        <h2 className="mb-1 mt-0 text-[17px] font-bold text-slate-800">Chạy tự động toàn bộ</h2>
        <p className="mb-3 mt-0 text-[13px] text-slate-500">Làm lần lượt đúng các bước thủ công hiện có, một lần bấm. Hệ thống <strong>không tạo buổi DAT mới</strong>, <strong>không đoán hình thức lý thuyết</strong> và <strong>không gửi Zalo thay bạn</strong>: tin Zalo vẫn vào danh sách "Cần báo Zalo".</p>
        <div className="mb-4 grid gap-3 md:grid-cols-3">
          {stage('theory', '1. Duyệt lý thuyết', o.theory.ready, `Học viên đã chọn hình thức${o.theory.noChoice ? ` (còn ${o.theory.noChoice} người chưa chọn, sẽ bỏ qua)` : ''}.`)}
          {stage('practice', '2. Xếp gói thực hành', o.practice.ready, `Học viên đã xong lý thuyết và chưa có buổi sắp tới (tối đa ${o.practice.max} người mỗi lượt): sân thô, sa hình, DAT.`)}
          {stage('pickup', '3. Ghép rước từ lịch DAT', o.pickup.waiting, `Yêu cầu rước của học viên ở tỉnh${o.pickup.noDat ? ` (${o.pickup.noDat} yêu cầu chưa có DAT trong ngày, sẽ bỏ qua)` : ''}; cần có điểm đón.`)}
        </div>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <label className="flex items-center gap-1.5">Xếp thực hành trong (tự nới thêm nếu thiếu giờ trống) <select value={opts.days} onChange={(e) => setOpts({ ...opts, days: Number(e.target.value) })} className={sel}>{[7, 14, 21, 30].map((n) => <option key={n} value={n}>{n} ngày tới</option>)}</select></label>
          <Button onClick={run} disabled={pending || nothing || !(opts.theory || opts.practice || opts.pickup)}>{pending ? 'Đang chạy…' : 'Chạy tự động toàn bộ'}</Button>
          {nothing ? <span className="text-slate-500">Không có việc nào để chạy ở các giai đoạn đã chọn.</span> : null}
        </div>
      </Card>
      {err ? <Alert>{err}</Alert> : null}
      {rep ? <Report r={rep} /> : null}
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
