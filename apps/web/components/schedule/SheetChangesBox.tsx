'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';

interface Change {
  id: string; kind: 'them' | 'doi' | 'xoa'; status: 'cho' | 'da' | 'bo'; teacher: string; date: string; from: string; to: string;
  studentName: string; text: string; oldText: string; category: string | null; categoryLabel: string; location: string; needCategory: boolean;
  summary: string; valid: boolean | null; reason: string; result: string; doneAt: string;
}
interface Store { items: Change[]; unmatched: number; samples: { teacher: string; date: string; text: string; why: string }[] }
const vn = (d: string) => d.split('-').reverse().join('/');
const KIND: Record<Change['kind'], { t: string; cls: string }> = {
  them: { t: 'Thêm buổi', cls: 'bg-sky-100 text-sky-900' },
  doi: { t: 'Đổi buổi', cls: 'bg-amber-100 text-amber-900' },
  xoa: { t: 'Dòng bị xóa', cls: 'bg-slate-200 text-slate-800' },
};
const CATS: [string, string][] = [['san_tho', 'Sân thô'], ['sa_hinh', 'Sa hình'], ['duong_truong', 'Đường trường (DAT)'], ['thi_thu', 'Thi thử']];

/** Thay đổi phát hiện trên Google Sheet, CHỜ BẠN DUYỆT: hệ thống không tự áp dụng. Chỉ gắn vào học viên đã có, không tạo học viên mới; áp dụng im lặng (không báo thầy/học viên). */
export function SheetChangesBox({ disabled }: { disabled: boolean }) {
  const [st, setSt] = useState<Store | null>(null), [busy, setBusy] = useState(''), [msg, setMsg] = useState<{ t: string; bad?: boolean } | null>(null), [pick, setPick] = useState<Record<string, string>>({}), [more, setMore] = useState(false);

  const load = useCallback(async () => { const r = await fetch('/api/sheet-sync/changes', { cache: 'no-store' }); if (r.ok) setSt(await r.json()); }, []);
  useEffect(() => { if (!disabled) void load(); }, [disabled, load]);

  async function act(id: string, what: 'apply' | 'reject', body?: object) {
    setBusy(id + what); setMsg(null);
    const r = await fetch(`/api/sheet-sync/changes/${encodeURIComponent(id)}/${what}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) }), j = await r.json().catch(() => ({}));
    setBusy('');
    if (!r.ok) { setMsg({ t: j.message || 'Chưa thực hiện được.', bad: true }); await load(); return; }
    setSt(j); setMsg({ t: what === 'apply' ? 'Đã áp dụng.' : 'Đã bỏ qua.' });
  }
  async function scan() { setBusy('scan'); setMsg(null); const r = await fetch('/api/sheet-sync/run', { method: 'POST' }), j = await r.json().catch(() => ({})); setBusy(''); await load(); setMsg(!r.ok || j.error ? { t: j.error || j.message || 'Chưa quét được.', bad: true } : j.skipped ? { t: j.skipped, bad: true } : { t: 'Đã quét Sheet.' }); }

  const pending = st?.items.filter((i) => i.status === 'cho') ?? [], done = st?.items.filter((i) => i.status !== 'cho') ?? [];
  return (
    <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3 text-[13px]">
      <p className="m-0 font-bold text-slate-700">Thay đổi từ Sheet chờ duyệt {pending.length ? <span className="ml-1 rounded-full bg-red-600 px-2 py-0.5 text-xs text-white">{pending.length}</span> : null}</p>
      <p className="mb-2 mt-1 text-slate-600">Hệ thống đọc lịch người sắp lịch gõ hoặc sửa trên Sheet và <strong>chỉ đề nghị</strong>, bạn bấm <strong>Áp dụng</strong> thì mới đổi trong hệ thống. Chỉ gắn vào <strong>học viên đã có</strong> (khớp họ tên + ngày sinh hoặc SĐT), <strong>không tạo học viên mới</strong>. Áp dụng im lặng: không báo thầy hay học viên. Buổi không có biển số xe vẫn tạo được. Thay đổi sai quy tắc (thầy nghỉ, trùng lịch…) chỉ được báo lý do, không ghi đè dòng trên Sheet.</p>
      <div className="flex flex-wrap gap-2"><Button size="sm" variant="secondary" onClick={scan} disabled={disabled || !!busy}>{busy === 'scan' ? 'Đang quét…' : 'Quét Sheet ngay'}</Button><Button size="sm" variant="secondary" onClick={() => void load()} disabled={disabled || !!busy}>Tải lại</Button></div>
      {msg ? <div role="status" className={`mt-2 rounded-lg border p-2 ${msg.bad ? 'border-red-200 bg-red-50 text-red-800' : 'border-emerald-200 bg-emerald-50 text-emerald-900'}`}>{msg.t}</div> : null}

      {st && !pending.length ? <p className="mb-0 mt-2 text-slate-500">Không có thay đổi nào đang chờ duyệt.</p> : null}
      {pending.length ? (
        <div className="mt-2 max-h-96 overflow-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 bg-slate-100 text-slate-600"><tr><th className="px-2 py-1.5">Loại</th><th className="px-2 py-1.5">Học viên</th><th className="px-2 py-1.5">Thầy · ngày · giờ</th><th className="px-2 py-1.5">Nội dung</th><th className="px-2 py-1.5">Kiểm tra</th><th className="px-2 py-1.5"><span className="sr-only">Thao tác</span></th></tr></thead>
            <tbody>{pending.map((c) => (
              <tr key={c.id} className="border-t border-slate-100 align-top">
                <td className="px-2 py-1.5"><span className={`inline-block whitespace-nowrap rounded px-1.5 py-0.5 font-semibold ${KIND[c.kind].cls}`}>{KIND[c.kind].t}</span></td>
                <td className="px-2 py-1.5 font-semibold text-slate-800">{c.studentName}</td>
                <td className="whitespace-nowrap px-2 py-1.5">{c.teacher}<br />{vn(c.date)} · {c.from}–{c.to}</td>
                <td className="max-w-[320px] px-2 py-1.5 text-slate-600">
                  {c.kind === 'them' ? <><span className="break-words">{c.text}</span><br /><span className="text-slate-500">{c.location ? `Địa điểm: ${c.location} · ` : ''}Loại: {c.categoryLabel || 'chưa rõ'}</span>{c.needCategory ? <select aria-label="Chọn loại buổi" value={pick[c.id] ?? ''} onChange={(e) => setPick({ ...pick, [c.id]: e.target.value })} className="ml-2 rounded border border-slate-300 bg-white px-1 py-0.5"><option value="">Chọn loại buổi…</option>{CATS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select> : null}</> : c.kind === 'doi' ? <><strong>{c.summary}</strong><br /><span className="break-words text-slate-500">Dòng mới trên Sheet: {c.text}</span></> : <>{c.summary}<br /><span className="break-words text-slate-500">Dòng cũ: {c.oldText}</span></>}
                </td>
                <td className="px-2 py-1.5">{c.kind === 'xoa' ? <span className="text-slate-500">Chỉ báo</span> : c.valid === true ? <span className="font-semibold text-emerald-700">Hợp lệ</span> : c.valid === false ? <span className="text-red-700">{c.reason}</span> : <span className="text-amber-700">{c.reason || 'Chưa kiểm tra'}</span>}</td>
                <td className="whitespace-nowrap px-2 py-1.5"><div className="flex gap-1.5"><Button size="sm" onClick={() => void act(c.id, 'apply', c.needCategory ? { category: pick[c.id] } : {})} disabled={!!busy || (c.needCategory && !pick[c.id])}>{busy === c.id + 'apply' ? '…' : c.kind === 'xoa' ? 'Đã xem' : 'Áp dụng'}</Button>{c.kind !== 'xoa' ? <Button size="sm" variant="secondary" onClick={() => void act(c.id, 'reject')} disabled={!!busy}>Bỏ qua</Button> : null}</div></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      ) : null}

      {st && st.unmatched ? (
        <div className="mt-2"><p className="m-0 text-slate-600">Có <strong>{st.unmatched}</strong> dòng gõ tay trên Sheet không gắn được vào học viên nào có sẵn (hệ thống bỏ qua, không tạo học viên mới). <button type="button" className="font-semibold text-brand underline" onClick={() => setMore(!more)}>{more ? 'Ẩn' : 'Xem ví dụ'}</button></p>
          {more ? <ul className="m-0 mt-1 list-disc space-y-0.5 pl-5 text-slate-600">{st.samples.map((s, i) => <li key={i}>{s.teacher} · {vn(s.date)}: <span className="break-words">{s.text}</span> <span className="text-amber-700">({s.why})</span></li>)}</ul> : null}</div>
      ) : null}
      {done.length ? <p className="mb-0 mt-2 text-xs text-slate-500">Đã xử lý gần đây (7 ngày): {done.filter((d) => d.status === 'da').length} đã áp dụng, {done.filter((d) => d.status === 'bo').length} bỏ qua.</p> : null}
    </div>
  );
}
