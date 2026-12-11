'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';

interface Last { at: string; ok: boolean; httpStatus: number; attempts: number; error: string; buoi: number; test?: boolean }
interface Status { enabled: boolean; url: string; host: string; includeStatus: boolean; hasKey: boolean; last: Last | null }
const input = 'min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm';

/** Cài đặt → Sân thô: báo kết quả đăng ký sang n8n (webhook). Khóa X-Schedule-Key chỉ nhập, lưu mã hóa và không bao giờ hiện lại. Chỉ quản trị. */
export function N8nHookCard() {
  const [st, setSt] = useState<Status | null>(null), [url, setUrl] = useState(''), [on, setOn] = useState(false), [inc, setInc] = useState(true), [key, setKey] = useState(''), [editKey, setEditKey] = useState(false), [busy, setBusy] = useState(''), [msg, setMsg] = useState<{ t: string; bad?: boolean } | null>(null);

  const load = useCallback(async () => { const r = await fetch('/api/n8n-hook', { cache: 'no-store' }); if (!r.ok) return; const j: Status = await r.json(); setSt(j); setUrl(j.url); setOn(j.enabled); setInc(j.includeStatus); }, []);
  useEffect(() => { void load(); }, [load]);

  async function call(k: string, path: string, method: string, body?: object) {
    setBusy(k); setMsg(null);
    const r = await fetch(`/api/n8n-hook${path}`, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), j = await r.json().catch(() => ({}));
    setBusy('');
    if (!r.ok) { setMsg({ t: j.message || 'Chưa thực hiện được.', bad: true }); return null; }
    return j;
  }
  const save = async () => { const j = await call('save', '', 'PUT', { enabled: on, url, includeStatus: inc }); if (j) { setSt(j); setUrl(j.url); setMsg({ t: 'Đã lưu.' }); } };
  const saveKey = async () => { const j = await call('key', '/key', 'PUT', { key }); if (j) { setSt(j); setKey(''); setEditKey(false); setMsg({ t: 'Đã lưu khóa (mã hóa trong hệ thống).' }); } };
  const removeKey = async () => { if (!window.confirm('Xóa khóa đã lưu? Báo n8n sẽ dừng cho tới khi nhập khóa mới.')) return; const j = await call('key', '/key/remove', 'POST'); if (j) { setSt(j); setMsg({ t: 'Đã xóa khóa.' }); } };
  const test = async () => {
    if (!window.confirm('Gửi MỘT lượt thử tới địa chỉ n8n đã lưu (nội dung mẫu, su_kien = thu_nghiem, không phải học viên thật)?')) return;
    const j = await call('test', '/test', 'POST'); if (j) { setMsg(j.ok ? { t: `n8n nhận được (HTTP ${j.httpStatus}).` } : { t: `n8n chưa nhận được: ${j.error || 'HTTP ' + j.httpStatus} (đã thử ${j.attempts} lần).`, bad: true }); await load(); }
  };

  if (!st) return null;
  return (
    <Card className="mt-4">
      <h2 className="mb-1 mt-0 text-[17px] font-bold text-slate-800">Báo kết quả đăng ký sang n8n</h2>
      <p className="mb-2 mt-0 text-[13px] text-slate-500">Sau khi học viên đăng ký sân thô qua link xong, hệ thống gọi một webhook n8n (POST JSON, header <code>X-Schedule-Key</code>) kèm mã link (tham số <code>t</code>), số điện thoại và các buổi xếp được (ngày, buổi, giáo viên, xe) để n8n báo cho học viên. Chạy nền: n8n chậm hay lỗi không làm hỏng đăng ký.</p>
      <p className="mb-3 mt-0 rounded-lg border border-amber-200 bg-amber-50 p-2 text-[13px] text-amber-900">Bật mục này nghĩa là <strong>số điện thoại và lịch học của học viên được gửi tới máy chủ n8n</strong>. Chỉ bật khi đã được phép và đúng địa chỉ.</p>
      <label className="mb-2 block text-[13px] font-bold text-slate-700">Địa chỉ webhook (https)<input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://n8n.example.com/webhook/lich-hoc-santho" className={`${input} mt-1 font-normal`} /></label>
      <div className="mb-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-[13px]">
        <p className="m-0 font-bold text-slate-700">Khóa X-Schedule-Key</p>
        {st.hasKey && !editKey ? (
          <div className="mt-1 flex flex-wrap items-center gap-2"><span>Đã lưu khóa (không hiển thị lại).</span><Button size="sm" variant="secondary" onClick={() => setEditKey(true)}>Thay khóa</Button><Button size="sm" variant="danger" onClick={removeKey} disabled={!!busy}>Xóa khóa</Button></div>
        ) : (
          <div className="mt-1 flex flex-wrap items-center gap-2"><input type="password" autoComplete="new-password" value={key} onChange={(e) => setKey(e.target.value)} placeholder="Dán khóa do bên n8n cấp" className={`${input} max-w-[420px] flex-1`} /><Button size="sm" onClick={saveKey} disabled={!!busy || key.trim().length < 8}>{busy === 'key' ? 'Đang lưu…' : 'Lưu khóa'}</Button>{editKey ? <Button size="sm" variant="secondary" onClick={() => { setEditKey(false); setKey(''); }}>Hủy</Button> : null}</div>
        )}
      </div>
      <label className="mb-1 flex items-center gap-2 text-sm font-bold text-slate-700"><input type="checkbox" checked={inc} onChange={(e) => setInc(e.target.checked)} className="size-4 accent-brand" />Gửi kèm <code>trang_thai</code> (da_xep = đã chốt thầy/xe; cho_duyet = còn chờ duyệt, thầy/xe là dự kiến)</label>
      <label className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-700"><input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} className="size-4 accent-brand" />Bật báo sang n8n</label>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={save} disabled={!!busy}>{busy === 'save' ? 'Đang lưu…' : 'Lưu'}</Button>
        <Button size="sm" variant="secondary" onClick={test} disabled={!!busy || !st.url || !st.hasKey}>{busy === 'test' ? 'Đang gửi…' : 'Gửi thử'}</Button>
      </div>
      {msg ? <div role="status" className={`mt-3 rounded-lg border p-2.5 text-sm ${msg.bad ? 'border-red-200 bg-red-50 text-red-800' : 'border-emerald-200 bg-emerald-50 text-emerald-900'}`}>{msg.t}</div> : null}
      {st.last ? <p className="mb-0 mt-3 text-[13px] text-slate-600">Lần gọi gần nhất{st.last.test ? ' (gửi thử)' : ''}: {new Date(st.last.at).toLocaleString('vi-VN')} · {st.last.ok ? `thành công (HTTP ${st.last.httpStatus})` : `LỖI: ${st.last.error || 'HTTP ' + st.last.httpStatus}`} · {st.last.buoi} buổi · {st.last.attempts} lần thử</p> : null}
    </Card>
  );
}
