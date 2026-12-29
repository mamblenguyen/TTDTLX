'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Tag } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { DataTable } from '@/components/ui/DataTable';
import { askConfirm } from '@/components/ui/dialog';
import { dmy } from '@/lib/format';
import { adminUrl } from '@/lib/urls';

export interface TheorySession { id: number; no: number; date: string; start: string; end: string; modeLabel: string; mode: string; joinUrl?: string; passcode?: string; place?: string; teacher?: string; confirmed?: boolean; absent?: boolean }
export interface TheoryData {
  enabled: boolean; eligible: boolean; mode?: string; modeLabel?: string; pendingMode?: boolean; pendingLabel?: string; total: number; confirmedCount: number; finished?: boolean;
  sessions: TheorySession[]; zalo: { text?: string; link?: string; phone?: string };
}
const WD = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];

/** Học viên đã được xếp lịch nhưng buổi đầu trong hệ thống không đúng ngày học thật: xếp lại đủ số buổi từ ngày buổi đầu. */
function XepLaiBuoiDau({ studentId, p }: { studentId: number; p: TheoryData }) {
  const router = useRouter(), [ngay, setNgay] = useState(p.sessions[0]?.date ?? ''), [busy, setBusy] = useState(false), [msg, setMsg] = useState<{ t: string; bad?: boolean } | null>(null);
  const save = async () => {
    if (!ngay) { setMsg({ t: 'Chọn ngày buổi đầu.', bad: true }); return; }
    if (!(await askConfirm(`Xếp lại ${p.total} buổi lý thuyết (${p.modeLabel}) bắt đầu từ ${dmy(ngay)}? Buổi gần nhất thay đổi thì học viên được báo lịch mới.`))) return;
    setBusy(true); setMsg(null);
    try {
      const r = await fetch(`/api/theory/students/${studentId}/enroll`, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mode: p.mode, batDau: ngay }) }), j = await r.json().catch(() => ({}));
      setMsg(r.ok ? { t: 'Đã xếp lại lịch lý thuyết.' } : { t: j.message || 'Chưa xếp lại được.', bad: true }); if (r.ok) router.refresh();
    } finally { setBusy(false); }
  };
  return (
    <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
      <label className="block text-[13px] font-bold text-slate-700">Buổi đầu (đã học)<input type="date" value={ngay} onChange={(e) => setNgay(e.target.value)} className="mt-1 block min-h-[38px] rounded-lg border border-slate-300 bg-white px-2 text-sm font-normal" /></label>
      <p className="mb-2 mt-1 text-xs text-slate-500">Dùng khi học viên đã học buổi đầu trước ngày hệ thống xếp. Chọn đúng thứ của lịch {p.modeLabel?.toLowerCase()}; hệ thống xếp đủ {p.total} buổi liên tiếp từ ngày đó, buổi đã qua tính là đã học.</p>
      <Button size="sm" variant="secondary" disabled={busy} onClick={save}>{busy ? 'Đang xếp…' : 'Xếp lại từ buổi đầu này'}</Button>
      {msg ? <p role="status" className={`mb-0 mt-2 text-xs font-semibold ${msg.bad ? 'text-red-700' : 'text-emerald-700'}`}>{msg.t}</p> : null}
    </div>
  );
}

/** Lịch học lý thuyết của học viên (cho văn phòng) + tin Zalo soạn sẵn kèm link học để sao chép/gửi tay. */
export function TheoryOfficeCard({ studentId, p }: { studentId: number; p: TheoryData }) {
  const ref = useRef<HTMLTextAreaElement>(null), [copied, setCopied] = useState(false), z = p.zalo;
  const copy = async () => { const t = ref.current; if (!t) return; t.select(); try { await navigator.clipboard.writeText(t.value); } catch { document.execCommand('copy'); } setCopied(true); setTimeout(() => setCopied(false), 1800); };
  return (
    <details id="ly-thuyet" className="mb-4 scroll-mt-20 rounded-xl border border-slate-200 bg-white">
      <summary className="flex cursor-pointer flex-wrap items-center gap-2 px-4 py-3 text-[15px] font-bold text-slate-800">Lịch học lý thuyết <Tag>Online / trực tiếp</Tag></summary>
      <div className="px-4 pb-4 text-sm">
        {!p.mode ? (
          <p className="m-0">{p.pendingMode ? <>Đã chọn <strong>{p.pendingLabel}</strong>, đang chờ duyệt xếp lịch.</> : 'Chưa chọn hình thức học lý thuyết (online / trực tiếp).'} Duyệt ở mục <a className="font-semibold text-brand hover:underline" href={adminUrl('duyet-ly-thuyet')}>Duyệt lịch lý thuyết</a> để hệ thống xếp {p.total} buổi.</p>
        ) : (
          <>
            <p className="mt-0"><strong>{p.modeLabel}</strong> · đã xác nhận {p.confirmedCount}/{p.total} buổi{p.finished ? <> · <strong>đã hết chuỗi buổi — tiến độ lý thuyết mặc định hoàn thành</strong></> : null}</p>
            <DataTable head={['Buổi', 'Ngày', 'Giờ', 'Hình thức', 'Link / Địa điểm', 'Giáo viên', 'Trạng thái']}
              rows={p.sessions.map((s) => [`${s.no}/${p.total}`, `${WD[new Date(`${s.date}T12:00:00Z`).getUTCDay()]} ${dmy(s.date)}`, `${s.start} - ${s.end}`, s.modeLabel,
                s.mode === 'online' ? (s.joinUrl ? <span key="w"><a className="font-semibold text-brand hover:underline" target="_blank" rel="noopener noreferrer" href={s.joinUrl}>Vào lớp học online</a>{s.passcode ? <small className="block text-slate-500">Mật khẩu: {s.passcode}</small> : null}</span> : <small key="w">Link học sẽ được gửi sau</small>) : s.place || 'Địa điểm sẽ được thông báo',
                s.teacher || '—', <Tag key="t" tone={s.confirmed ? 'ok' : s.absent ? 'bad' : 'neutral'}>{s.confirmed ? 'Đã xác nhận' : s.absent ? 'Không xác nhận' : 'Chờ xác nhận'}</Tag>])} />
            <XepLaiBuoiDau key={p.sessions[0]?.date ?? ''} studentId={studentId} p={p} />
            {z.text ? (
              <div className="mt-4">
                <label htmlFor={`zalo-lt-${studentId}`} className="mb-1.5 block text-[13px] font-bold text-slate-700">Tin gửi học viên (kèm link học / địa chỉ)</label>
                <textarea key={z.text} id={`zalo-lt-${studentId}`} ref={ref} rows={9} readOnly defaultValue={z.text} className="block w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm" />
                <div className="mt-2 flex flex-wrap items-center gap-2"><Button size="sm" variant="secondary" onClick={copy}>{copied ? 'Đã sao chép' : 'Sao chép nội dung'}</Button>
                  {z.link ? <a className="inline-flex min-h-[34px] items-center rounded-lg border border-brand bg-brand px-3 text-xs font-semibold text-white" target="_blank" rel="noopener noreferrer" href={z.link}>Mở Zalo {z.phone}</a> : <small className="text-slate-500">Học viên chưa có số điện thoại Zalo hợp lệ.</small>}</div>
              </div>
            ) : null}
          </>
        )}
      </div>
    </details>
  );
}
