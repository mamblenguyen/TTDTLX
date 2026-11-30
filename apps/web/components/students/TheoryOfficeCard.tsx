'use client';

import { useRef, useState } from 'react';
import { Tag } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { DataTable } from '@/components/ui/DataTable';
import { dmy } from '@/lib/format';
import { adminUrl } from '@/lib/urls';

export interface TheorySession { id: number; no: number; date: string; start: string; end: string; modeLabel: string; mode: string; joinUrl?: string; passcode?: string; place?: string; teacher?: string; confirmed?: boolean; absent?: boolean }
export interface TheoryData {
  enabled: boolean; eligible: boolean; mode?: string; modeLabel?: string; pendingMode?: boolean; pendingLabel?: string; total: number; confirmedCount: number; finished?: boolean;
  sessions: TheorySession[]; zalo: { text?: string; link?: string; phone?: string };
}
const WD = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];

/** Lịch học lý thuyết của học viên (cho văn phòng) + tin Zalo soạn sẵn kèm link học để sao chép/gửi tay. */
export function TheoryOfficeCard({ studentId, p }: { studentId: number; p: TheoryData }) {
  const ref = useRef<HTMLTextAreaElement>(null), [copied, setCopied] = useState(false), z = p.zalo;
  const copy = async () => { const t = ref.current; if (!t) return; t.select(); try { await navigator.clipboard.writeText(t.value); } catch { document.execCommand('copy'); } setCopied(true); setTimeout(() => setCopied(false), 1800); };
  return (
    <details id="ly-thuyet" className="mb-4 scroll-mt-20 rounded-xl border border-slate-200 bg-white">
      <summary className="flex cursor-pointer flex-wrap items-center gap-2 px-4 py-3 text-[15px] font-bold text-slate-800">Lịch học lý thuyết <Tag>Online / trực tiếp</Tag></summary>
      <div className="px-4 pb-4 text-sm">
        {!p.mode ? (
          <p className="m-0">{p.pendingMode ? <>Đã chọn <strong>{p.pendingLabel}</strong>, đang chờ duyệt xếp lịch vào thứ Hai.</> : 'Chưa chọn hình thức học lý thuyết (online / trực tiếp).'} Duyệt ở mục <a className="font-semibold text-brand hover:underline" href={adminUrl('duyet-ly-thuyet')}>Duyệt lịch lý thuyết</a> để hệ thống xếp {p.total} buổi.</p>
        ) : (
          <>
            <p className="mt-0"><strong>{p.modeLabel}</strong> · đã xác nhận {p.confirmedCount}/{p.total} buổi{p.finished ? <> · <strong>đã hết chuỗi buổi — tiến độ lý thuyết mặc định hoàn thành</strong></> : null}</p>
            <DataTable head={['Buổi', 'Ngày', 'Giờ', 'Hình thức', 'Link / Địa điểm', 'Giáo viên', 'Trạng thái']}
              rows={p.sessions.map((s) => [`${s.no}/${p.total}`, `${WD[new Date(`${s.date}T12:00:00Z`).getUTCDay()]} ${dmy(s.date)}`, `${s.start} - ${s.end}`, s.modeLabel,
                s.mode === 'online' ? (s.joinUrl ? <span key="w"><a className="font-semibold text-brand hover:underline" target="_blank" rel="noopener noreferrer" href={s.joinUrl}>Vào lớp học online</a>{s.passcode ? <small className="block text-slate-500">Mật khẩu: {s.passcode}</small> : null}</span> : <small key="w">Link học sẽ được gửi sau</small>) : s.place || 'Địa điểm sẽ được thông báo',
                s.teacher || '—', <Tag key="t" tone={s.confirmed ? 'ok' : s.absent ? 'bad' : 'neutral'}>{s.confirmed ? 'Đã xác nhận' : s.absent ? 'Không xác nhận' : 'Chờ xác nhận'}</Tag>])} />
            {z.text ? (
              <div className="mt-4">
                <label htmlFor={`zalo-lt-${studentId}`} className="mb-1.5 block text-[13px] font-bold text-slate-700">Tin gửi học viên (kèm link học / địa chỉ)</label>
                <textarea id={`zalo-lt-${studentId}`} ref={ref} rows={9} readOnly defaultValue={z.text} className="block w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm" />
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
