'use client';

import { useRef, useState } from 'react';
import { useFormStatus } from 'react-dom';
import { linkContactAction, zaloTaskAction } from '@/app/admin/(shell)/bao-zalo/actions';
import { Tag } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ConfirmForm } from '@/components/ui/ConfirmForm';

export interface ZaloItem { id: number; name: string; code?: string; overdue: boolean; reasonLabel: string; phone?: string; owner?: string; count: number; at: string; nextIn: number | null; text: string; status: string; link?: string; doneAt?: string; note?: string }
function Go({ children, variant }: { children: string; variant?: 'primary' | 'secondary' }) { const { pending } = useFormStatus(); return <Button type="submit" size="sm" variant={variant} disabled={pending}>{children}</Button>; }

/** Một mục cần báo tay qua Zalo: nội dung soạn sẵn, sao chép, mở Zalo, đánh dấu đã báo hoặc bỏ qua (kèm lý do). */
export function ZaloTask({ t }: { t: ZaloItem }) {
  const ref = useRef<HTMLTextAreaElement>(null), [copied, setCopied] = useState(false);
  const copy = async () => { const el = ref.current; if (!el) return; el.select(); try { await navigator.clipboard.writeText(el.value); } catch { document.execCommand('copy'); } setCopied(true); setTimeout(() => setCopied(false), 1500); };
  return (
    <section id={`zalo-${t.id}`} className="mb-4 rounded-xl border border-slate-200 bg-white p-4 text-sm">
      <h3 className="m-0 flex flex-wrap items-center gap-2 text-[15px] font-bold text-slate-800">{t.name}{t.code ? <small className="font-normal text-slate-500">{t.code}</small> : null}{t.overdue ? <Tag tone="bad">Quá hạn báo</Tag> : null}</h3>
      <p className="my-2 text-slate-600"><Tag tone="info">{t.reasonLabel}</Tag> · {t.phone || 'chưa có số điện thoại'}{t.owner ? ` · phụ trách: ${t.owner}` : ''} · {t.count} thay đổi · từ {t.at}{t.nextIn !== null && t.nextIn <= 180 ? <strong> · học {t.nextIn <= 0 ? 'đang diễn ra' : `sau ${t.nextIn} phút`}</strong> : null}</p>
      <textarea ref={ref} rows={Math.min(10, 3 + t.count)} readOnly defaultValue={t.text} aria-label="Nội dung tin" className="block w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2" />
      {t.status === 'pending' ? (
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" onClick={copy}>{copied ? 'Đã sao chép' : 'Sao chép nội dung'}</Button>
          {t.link ? <a className="inline-flex min-h-[34px] items-center rounded-lg border border-brand bg-brand px-3 text-xs font-semibold text-white" href={t.link} target="_blank" rel="noopener noreferrer">Mở Zalo</a> : <span className="text-[13px] text-danger">Thiếu/sai số điện thoại – không mở được Zalo.</span>}
          <ConfirmForm action={zaloTaskAction} fields={{ act: 'done', id: t.id }} label="Đã báo" variant="primary" />
          <form action={zaloTaskAction} className="flex flex-wrap items-center gap-2"><input type="hidden" name="act" value="skip" /><input type="hidden" name="id" value={t.id} /><input name="note" required maxLength={200} placeholder="Lý do bỏ qua" aria-label="Lý do bỏ qua" className="min-h-[34px] rounded-lg border border-slate-300 px-2.5 text-sm" /><Go variant="secondary">Bỏ qua</Go></form>
        </div>
      ) : <p className="mb-0 mt-2 text-slate-500">{t.status === 'done' ? 'Đã báo' : 'Bỏ qua'} lúc {t.doneAt}{t.note ? ` · ${t.note}` : ''}</p>}
    </section>
  );
}

export interface Unlinked { id: number; userId: string; lastAt: string; inWindow: boolean; lastText?: string }
/** Danh sách người đã nhắn OA nhưng chưa gắn hồ sơ: nhập mã hồ sơ (HV-…) hoặc số điện thoại để gắn. */
export function UnlinkedContacts({ list, windowHours }: { list: Unlinked[]; windowHours: number | string }) {
  return (
    <div className="mb-5 rounded-xl border border-slate-200 bg-white p-4">
      <h3 className="mb-1 mt-0 text-[15px] font-bold text-slate-800">Người đã nhắn OA, chưa gắn hồ sơ ({list.length})</h3>
      <p className="mb-3 mt-0 text-[13px] text-slate-500">Nhập mã hồ sơ (HV-…) hoặc số điện thoại học viên để gắn. Gắn xong, tin gửi cho học viên đó sẽ đi thẳng qua OA khi còn trong khung {windowHours} giờ.</p>
      {list.map((u) => (
        <form key={u.id} action={linkContactAction} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-slate-100 py-2 text-sm">
          <input type="hidden" name="contact" value={u.id} />
          <span className="basis-40"><strong>Zalo {u.userId.slice(-6)}</strong><small className="block text-slate-500">{u.lastAt}{u.inWindow ? '' : ' · hết khung'}</small></span>
          <span className="min-w-0 flex-1 basis-60 text-slate-600">{u.lastText || '(chưa có nội dung)'}</span>
          <input name="ref" required placeholder="Mã hồ sơ hoặc số điện thoại" aria-label="Mã hồ sơ hoặc số điện thoại" className="min-h-[34px] rounded-lg border border-slate-300 px-2.5 text-sm" /><Go variant="secondary">Gắn</Go>
        </form>
      ))}
    </div>
  );
}
