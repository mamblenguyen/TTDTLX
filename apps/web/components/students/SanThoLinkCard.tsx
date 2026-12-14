'use client';

import { useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { dmy } from '@/lib/format';

const KINDS = [
  { cat: 'san_tho', title: 'sân thô', note: 'Nhóm tối đa 3 bạn, khối giờ cố định.' },
  { cat: 'sa_hinh', title: 'sa hình (cảm ứng)', note: 'Một kèm một, khối giờ cố định.' },
  { cat: 'duong_truong', title: 'DAT', note: 'Khối giờ cố định.' },
  { cat: 'ghep_ruoc', title: 'ghép rước xe', note: 'Chỉ cho học viên ở tỉnh: chọn buổi DAT để đi cùng.' },
] as const;

function One({ studentId, cat, title, note }: { studentId: number; cat: string; title: string; note: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [data, setData] = useState<{ url: string; expires: string; text: string } | null>(null), [err, setErr] = useState(''), [busy, setBusy] = useState(false), [copied, setCopied] = useState(false);
  async function get() {
    setBusy(true); setErr(''); setCopied(false);
    try {
      const r = await fetch(`/api/san-tho-link/${studentId}?cat=${cat}`, { cache: 'no-store' }), j = await r.json().catch(() => ({}));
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
    <div className="mb-3 last:mb-0">
      <p className="mb-1 mt-0 text-[13px] font-bold text-slate-700">Link {title} <span className="font-normal text-slate-500">· {note}</span></p>
      {err ? <p className="mb-2 mt-0 text-red-700">{err}</p> : null}
      {data ? (
        <>
          <textarea id={`link-${cat}-${studentId}`} aria-label={`Tin gửi học viên: link ${title}`} ref={ref} rows={4} readOnly value={data.text} className="block w-full rounded-lg border border-slate-300 bg-slate-50 p-2.5 text-[13px] text-slate-800" />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-500">Hạn đến {dmy(data.expires)}</span>
            <Button size="sm" variant="secondary" onClick={copy}>{copied ? 'Đã sao chép' : 'Sao chép tin'}</Button>
            <a className="inline-flex min-h-[34px] items-center rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700" href={data.url} target="_blank" rel="noopener noreferrer">Mở thử link</a>
            <Button size="sm" variant="secondary" onClick={get} disabled={busy}>Lấy link mới</Button>
          </div>
        </>
      ) : <Button size="sm" variant="secondary" onClick={get} disabled={busy}>{busy ? 'Đang lấy…' : `Lấy link ${title}`}</Button>}
    </div>
  );
}

/** Lấy link đăng ký (không cần đăng nhập) của một học viên để gửi tay qua Zalo: sân thô, sa hình, DAT, ghép rước. Chỉ văn phòng; link còn hạn 14 ngày. */
export function SanThoLinkCard({ studentId }: { studentId: number }) {
  return (
    <section id="link-san-tho" className="mb-4 scroll-mt-20 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm">
      <h2 className="m-0 text-[15px] font-bold text-slate-800">Link đăng ký giờ học cho học viên</h2>
      <p className="mb-3 mt-1 text-[13px] text-slate-500">Học viên bấm link là đăng ký được, không cần đăng nhập. Mỗi loại một link riêng; cùng một học viên thì mã trong link giống nhau.</p>
      {KINDS.map((k) => <One key={k.cat} studentId={studentId} {...k} />)}
    </section>
  );
}
