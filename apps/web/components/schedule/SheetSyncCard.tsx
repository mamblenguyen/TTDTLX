'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { AppsScriptBox } from './AppsScriptBox';

interface Last { at: string; trigger: string; ok: boolean; written: number; removed: number; conflicts: string[]; error: string; skipped: string; dryRun?: boolean; preview?: string[] }
interface Status { configured: boolean; method: 'google' | 'script'; hasScript: boolean; hasKey: boolean; keySource: string; source: string; scriptHost?: string; serviceEmail: string; enabled: boolean; spreadsheetId: string; last: Last | null }
const input = 'min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm';

/** Cài đặt → Sân thô: ghi lịch sân thô ra Google Sheet LLV (chỉ quản trị). Khóa tài khoản dịch vụ nằm trong cấu hình server, không nhập ở đây. */
export function SheetSyncCard() {
  const [st, setSt] = useState<Status | null>(null), [id, setId] = useState(''), [on, setOn] = useState(false), [busy, setBusy] = useState(''), [msg, setMsg] = useState<{ t: string; bad?: boolean } | null>(null), [res, setRes] = useState<Last | null>(null), [tabs, setTabs] = useState<string[] | null>(null), [keyText, setKeyText] = useState(''), [editKey, setEditKey] = useState(false);

  const load = useCallback(async () => {
    const r = await fetch('/api/sheet-sync', { cache: 'no-store' }); if (!r.ok) return;
    const j: Status = await r.json(); setSt(j); setId(j.spreadsheetId); setOn(j.enabled); setRes(j.last);
  }, []);
  useEffect(() => { void load(); }, [load]);
  const [view, setView] = useState<'google' | 'script' | null>(null), cur = view ?? st?.method ?? 'google';

  async function call(key: string, path: string, method = 'POST', body?: object) {
    setBusy(key); setMsg(null);
    const r = await fetch(`/api/sheet-sync${path}`, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), j = await r.json().catch(() => ({}));
    setBusy('');
    if (!r.ok) { setMsg({ t: j.message || 'Chưa thực hiện được.', bad: true }); return null; }
    return j;
  }
  const saveKey = async () => { const j = await call('key', '/credentials', 'PUT', { json: keyText }); if (j) { setSt(j); setKeyText(''); setEditKey(false); setMsg({ t: 'Đã lưu khóa (mã hóa trong hệ thống). Hãy chia sẻ Google Sheet cho email bên dưới rồi bấm Kiểm tra kết nối.' }); } };
  const removeKey = async () => { if (!window.confirm('Xóa khóa Google đã lưu? Đồng bộ sẽ dừng cho tới khi nhập khóa mới.')) return; const j = await call('key', '/credentials/remove'); if (j) { setSt(j); setOn(false); setMsg({ t: 'Đã xóa khóa.' }); } };
  const pickFile = async (f: File | undefined) => { if (f) setKeyText(await f.text()); };
  const choose = async (m: 'google' | 'script') => { const j = await call('method', '/method', 'PUT', { method: m }); if (j) { setSt(j); setView(null); setMsg({ t: m === 'script' ? 'Đã chọn ghi bằng Apps Script.' : 'Đã chọn ghi bằng khóa tài khoản dịch vụ Google.' }); } };
  const save = async () => { const j = await call('save', '', 'PUT', { enabled: on, spreadsheetId: id }); if (j) { setSt(j); setId(j.spreadsheetId); setMsg({ t: 'Đã lưu.' }); } };
  const test = async () => { const j = await call('test', '/test'); if (j) { setTabs(j.tabs); setMsg(j.hasCurrentTab ? { t: `Kết nối được. Có ${j.tabs.length} tab, đã thấy tab của tháng này.` } : { t: `Kết nối được nhưng chưa thấy tab của tháng này (cần tab "${j.needTabs[0]}").`, bad: true }); } };
  const preview = async () => { const j = await call('preview', '/preview'); if (j) { setRes(j); setMsg(j.error ? { t: j.error, bad: true } : j.skipped ? { t: j.skipped, bad: true } : { t: `Xem trước: sẽ ghi ${j.written} dòng, xóa ${j.removed} dòng. Chưa ghi gì vào sheet.` }); } };
  const run = async () => { const j = await call('run', '/run'); if (j) { setRes(j); setMsg(j.error ? { t: j.error, bad: true } : j.skipped ? { t: j.skipped, bad: true } : { t: `Đã đồng bộ: ghi ${j.written} dòng, xóa ${j.removed} dòng.` }); await load(); } };

  if (!st) return null;
  return (
    <Card className="mt-4">
      <h2 className="mb-1 mt-0 text-[17px] font-bold text-slate-800">Đồng bộ sang Google Sheet (LLV)</h2>
      <p className="mb-3 mt-0 text-[13px] text-slate-500">Buổi sân thô hệ thống xếp được tự ghi vào đúng ô trên sheet (cột thầy, dòng ngày và Sáng/Chiều/Tối), mỗi học viên một dòng. Dòng do người khác nhập, hoặc dòng bạn đã sửa tay, không bị ghi đè hay xóa.</p>
      <div className="mb-3 rounded-lg border border-slate-200 bg-white p-3 text-[13px]">
        <p className="m-0 font-bold text-slate-700">Cách ghi Google Sheet</p>
        <div className="mt-2 flex flex-wrap gap-2" role="tablist">
          {(['google', 'script'] as const).map((m) => (
            <button key={m} type="button" role="tab" aria-selected={cur === m} onClick={() => setView(m)} className={`min-h-[40px] rounded-lg border px-3 text-left text-sm font-bold ${cur === m ? 'border-brand bg-slate-100 text-slate-900' : 'border-slate-300 bg-white text-slate-600'}`}>
              {m === 'google' ? 'Khóa tài khoản dịch vụ Google' : 'Apps Script'}
              <span className="ml-2 text-xs font-normal">{(m === 'google' ? st.hasKey : st.hasScript) ? 'đã cấu hình' : 'chưa cấu hình'}{st.method === m && st.configured ? ' · ĐANG DÙNG' : ''}</span>
            </button>
          ))}
        </div>
        <p className="mb-0 mt-2 text-slate-600">{!st.configured ? 'Chưa có cách ghi nào được cấu hình.' : st.method === 'script' ? 'Đang ghi bằng Apps Script.' : 'Đang ghi bằng khóa tài khoản dịch vụ Google.'} Có thể cấu hình cả hai (giữ riêng) và chọn một trong hai để dùng; nhập xong cách nào thì hệ thống chuyển sang dùng cách đó.</p>
        {cur !== st.method && (cur === 'google' ? st.hasKey : st.hasScript) ? <div className="mt-2"><Button size="sm" onClick={() => void choose(cur)} disabled={!!busy}>{busy === 'method' ? 'Đang chuyển…' : 'Dùng cách này'}</Button></div> : null}
      </div>
      {cur === 'script' ? <AppsScriptBox has={st.hasScript} host={st.scriptHost ?? ''} onChange={(j) => { setSt(j); setView(null); setMsg(null); }} /> : null}
      <div className={`mb-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-[13px] ${cur === 'google' ? '' : 'hidden'}`}>
        <p className="m-0 font-bold text-slate-700">Khóa tài khoản dịch vụ Google</p>
        {st.hasKey && !editKey ? (
          <>
            <p className="mb-1 mt-1">Đã có khóa{st.keySource === 'env' ? ' (cấu hình trên server)' : ' (lưu mã hóa trong hệ thống)'}. Chia sẻ Google Sheet cho email này với quyền <strong>Người chỉnh sửa</strong>: <code className="select-all rounded bg-white px-1.5 py-0.5">{st.serviceEmail}</code></p>
            <div className="flex flex-wrap gap-2"><Button size="sm" variant="secondary" onClick={() => setEditKey(true)}>Thay khóa</Button>{st.keySource === 'cms' ? <Button size="sm" variant="danger" onClick={removeKey} disabled={!!busy}>Xóa khóa</Button> : null}</div>
          </>
        ) : (
          <>
            <p className="mb-2 mt-1 text-slate-600">Dán nội dung file khóa <strong>.json</strong> tải từ Google Cloud (Service Accounts → Keys → Add key → JSON), hoặc chọn file. Khóa được mã hóa khi lưu và không bao giờ hiện lại.</p>
            <textarea value={keyText} onChange={(e) => setKeyText(e.target.value)} rows={4} spellCheck={false} autoComplete="off" placeholder='{ "type": "service_account", "client_email": "…@….iam.gserviceaccount.com", "private_key": "-----BEGIN PRIVATE KEY-----…" }' className={`${input} font-mono text-xs`} />
            <div className="mt-2 flex flex-wrap items-center gap-2"><input type="file" accept=".json,application/json" onChange={(e) => void pickFile(e.target.files?.[0])} className="text-xs" />
              <Button size="sm" onClick={saveKey} disabled={!!busy || !keyText.trim()}>{busy === 'key' ? 'Đang lưu…' : 'Lưu khóa'}</Button>{editKey ? <Button size="sm" variant="secondary" onClick={() => { setEditKey(false); setKeyText(''); }}>Hủy</Button> : null}</div>
          </>
        )}
      </div>
      <label className="mb-2 block text-[13px] font-bold text-slate-700">Đường dẫn hoặc ID Google Sheet<input value={id} onChange={(e) => setId(e.target.value)} placeholder="https://docs.google.com/spreadsheets/d/…" className={`${input} mt-1 font-normal`} /></label>
      <label className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-700"><input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} className="size-4 accent-brand" />Bật đồng bộ tự động (khi có buổi mới / đổi / hủy và định kỳ 2 phút)</label>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={save} disabled={!!busy}>{busy === 'save' ? 'Đang lưu…' : 'Lưu'}</Button>
        <Button size="sm" variant="secondary" onClick={test} disabled={!!busy || !st.configured}>{busy === 'test' ? 'Đang kiểm tra…' : 'Kiểm tra kết nối'}</Button>
        <Button size="sm" variant="secondary" onClick={preview} disabled={!!busy || !st.configured}>{busy === 'preview' ? 'Đang tính…' : 'Xem trước (không ghi)'}</Button>
        <Button size="sm" variant="secondary" onClick={run} disabled={!!busy || !st.configured || !on}>{busy === 'run' ? 'Đang đồng bộ…' : 'Đồng bộ ngay'}</Button>
      </div>
      {msg ? <div role="status" className={`mt-3 rounded-lg border p-2.5 text-sm ${msg.bad ? 'border-red-200 bg-red-50 text-red-800' : 'border-emerald-200 bg-emerald-50 text-emerald-900'}`}>{msg.t}</div> : null}
      {tabs ? <p className="mb-0 mt-2 text-xs text-slate-500">Các tab trên sheet: {tabs.join(' · ')}</p> : null}
      {res ? (
        <div className="mt-3 text-[13px]">
          <p className="m-0 text-slate-600">{res.dryRun ? 'Xem trước' : 'Lần đồng bộ gần nhất'}: {new Date(res.at).toLocaleString('vi-VN')} · {res.trigger}{res.error ? ` · LỖI: ${res.error}` : res.skipped ? ` · ${res.skipped}` : ` · ghi ${res.written}, xóa ${res.removed}`}</p>
          {res.preview?.length ? <ul className="m-0 mt-1 list-disc space-y-0.5 pl-5 text-slate-700">{res.preview.map((p, i) => <li key={i}>{p}</li>)}</ul> : null}
          {res.conflicts.length ? <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-amber-900"><strong>Cần kiểm tra ({res.conflicts.length}):</strong><ul className="m-0 mt-1 list-disc space-y-0.5 pl-5">{res.conflicts.map((c, i) => <li key={i}>{c}</li>)}</ul></div> : null}
        </div>
      ) : null}
    </Card>
  );
}
