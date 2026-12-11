'use client';

import { useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { dmy } from '@/lib/format';

/** Lấy link đăng ký giờ SÂN THÔ (không cần đăng nhập) của một học viên để gửi tay qua Zalo. Chỉ văn phòng; mỗi lần bấm lấy link mới còn hạn 14 ngày. */
export function SanThoLinkCard({ studentId }: { studentId: number }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [data, setData] = useState<{ url: string; expires: string; text: string } | null>(null), [err, setErr] = useState(''), [busy, setBusy] = useState(false), [copied, setCopied] = useState(false);

  async function get() {
    setBusy(true); setErr(''); setCopied(false);
    try {
      const r = await fetch(`/api/san-tho-link/${studentId}`, { cache: 'no-store' }), j = await r.json().catch(() => ({}));
      if (r.ok) setData(j); else { setData(null); setErr(j.message || 'Chưa lấy được liên kết.'); }
    } catch { setErr('Không kết nối được. Vui lòng thử lại.'); }
    setBusy(false);
  }
  async function copy() {
    const t = ref.current; if (!t) return; t.select();
    try { await navigator.clipboard.writeText(t.value); } catch { document.execCommand('copy'); }
    setCopied(true); setTimeout(() => setCopied(false), 2000);
  }

  return (
    <section id="link-san-tho" className="mb-4 scroll-mt-20 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm">
      <h2 className="m-0 text-[15px] font-bold text-slate-800">Link đăng ký giờ sân thô</h2>
      <p className="mb-3 mt-1 text-[13px] text-slate-500">Học viên bấm link là đăng ký được giờ sân thô, không cần đăng nhập. Đề nghị vẫn chờ trung tâm duyệt.</p>
      {err ? <p className="mb-2 mt-0 text-red-700">{err}</p> : null}
      {data ? (
        <>
          <label htmlFor={`san-tho-${studentId}`} className="mb-1.5 block text-[13px] font-bold text-slate-700">Tin gửi học viên (hạn đến {dmy(data.expires)})</label>
          <textarea id={`san-tho-${studentId}`} ref={ref} rows={4} readOnly value={data.text} className="block w-full rounded-lg border border-slate-300 bg-slate-50 p-2.5 text-[13px] text-slate-800" />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Button size="sm" variant="secondary" onClick={copy}>{copied ? 'Đã sao chép' : 'Sao chép tin'}</Button>
            <a className="inline-flex min-h-[34px] items-center rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700" href={data.url} target="_blank" rel="noopener noreferrer">Mở thử link</a>
            <Button size="sm" variant="secondary" onClick={get} disabled={busy}>Lấy link mới</Button>
          </div>
        </>
      ) : <Button size="sm" onClick={get} disabled={busy}>{busy ? 'Đang lấy…' : 'Lấy link đăng ký sân thô'}</Button>}
    </section>
  );
}
