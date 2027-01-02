'use client';

import { useEffect, useRef, useState } from 'react';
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

interface TinhTrang { co: boolean; text: string; du: boolean; mien: boolean; da_chuyen_dat: boolean }
/** Tình trạng sân thô và ô "Miễn sân thô": nhân viên dùng khi học viên không cần học 4 buổi bắt buộc. */
function MienSanTho({ studentId }: { studentId: number }) {
  const [d, setD] = useState<TinhTrang | null>(null), [hoi, setHoi] = useState(false), [busy, setBusy] = useState(false), [tin, setTin] = useState(''), [err, setErr] = useState('');
  const tai = () => fetch(`/api/practice/san-tho/${studentId}`, { cache: 'no-store' }).then(async (r) => setD(r.ok ? await r.json() : null)).catch(() => setD(null));
  useEffect(() => { void tai(); }, [studentId]);
  async function luu(want: '' | 'no') {
    setBusy(true); setErr(''); setTin('');
    try {
      const r = await fetch(`/api/practice/san-tho/${studentId}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ want }) }), j = await r.json().catch(() => ({}));
      if (r.ok) { setTin(want === 'no' ? 'Đã miễn sân thô.' : 'Đã bỏ miễn. Học viên học sân thô như bình thường.'); setHoi(false); await tai(); } else setErr(j.message || 'Chưa lưu được. Hãy thử lại.');
    } catch { setErr('Không kết nối được. Vui lòng thử lại.'); }
    setBusy(false);
  }
  if (!d?.co) return null;
  return (
    <div className="mb-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
      <p className="m-0 font-semibold text-slate-800">{d.text}{d.mien ? ' · Được miễn' : d.da_chuyen_dat ? ' · Đã chuyển sang học DAT' : d.du ? ' · Đủ buổi bắt buộc' : ''}</p>
      {d.mien ? <div className="mt-2"><Button size="sm" variant="secondary" onClick={() => luu('')} disabled={busy}>{busy ? 'Đang lưu…' : 'Bỏ miễn sân thô'}</Button></div>
        : d.du ? null : hoi ? (
          <div className="mt-2"><p className="mb-2 mt-0 text-[13px] text-slate-700">Học viên được tính là đã đủ sân thô, không nhận tin mời sân thô nữa và không cần sân thô để đăng ký DAT.</p>
            <div className="flex flex-wrap gap-2"><Button size="sm" onClick={() => luu('no')} disabled={busy}>{busy ? 'Đang lưu…' : 'Miễn sân thô'}</Button><Button size="sm" variant="secondary" onClick={() => setHoi(false)} disabled={busy}>Không miễn</Button></div></div>
        ) : <div className="mt-2"><Button size="sm" variant="secondary" onClick={() => { setHoi(true); setTin(''); }}>Miễn sân thô…</Button></div>}
      <div role="status" aria-live="polite">{tin ? <p className="mb-0 mt-2 text-[13px] text-emerald-800">{tin}</p> : null}{err ? <p className="mb-0 mt-2 text-[13px] text-red-700">{err}</p> : null}</div>
    </div>
  );
}

/** Lấy link đăng ký (không cần đăng nhập) của một học viên để gửi tay qua Zalo: sân thô, sa hình, DAT, ghép rước. Chỉ văn phòng; link còn hạn 14 ngày. */
export function SanThoLinkCard({ studentId }: { studentId: number }) {
  return (
    <section id="link-san-tho" className="mb-4 scroll-mt-20 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm">
      <h2 className="m-0 text-[15px] font-bold text-slate-800">Link đăng ký giờ học cho học viên</h2>
      <p className="mb-3 mt-1 text-[13px] text-slate-500">Học viên bấm link là đăng ký được, không cần đăng nhập. Mỗi loại một link riêng; cùng một học viên thì mã trong link giống nhau.</p>
      <MienSanTho studentId={studentId} />
      {KINDS.map((k) => <One key={k.cat} studentId={studentId} {...k} />)}
    </section>
  );
}
