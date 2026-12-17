'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { AppsScriptBox } from './AppsScriptBox';
import { OAuthBox, type OAuthState } from './OAuthBox';
import { SheetLeaveBox } from './SheetLeaveBox';
import { SheetChangesBox } from './SheetChangesBox';

interface Last { at: string; trigger: string; ok: boolean; written: number; removed: number; conflicts: string[]; error: string; skipped: string; marked?: number; leaveAdded?: number; leaveRemoved?: number; busy?: number; pending?: number; dryRun?: boolean; preview?: string[] }
type Method = 'google' | 'script' | 'oauth';
const NAME: Record<Method, string> = { google: 'Khóa tài khoản dịch vụ Google', script: 'Apps Script', oauth: 'OAuth2 (tài khoản Google)' };
interface Status { configured: boolean; method: Method; hasScript: boolean; hasOauth: boolean; oauth: OAuthState; hasKey: boolean; keySource: string; delayMin: number; autoMerge: boolean; autoLeave: boolean; readBusy: boolean; detectChanges: boolean; pendingChanges: number; source: string; scriptHost?: string; serviceEmail: string; enabled: boolean; spreadsheetId: string; last: Last | null }
const input = 'min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm';

/** Cài đặt → Sân thô: ghi lịch sân thô ra Google Sheet LLV (chỉ quản trị). Khóa tài khoản dịch vụ nằm trong cấu hình server, không nhập ở đây. */
export function SheetSyncCard({ part = 'sync' }: { part?: 'sync' | 'connect' }) {
  const [st, setSt] = useState<Status | null>(null), [id, setId] = useState(''), [on, setOn] = useState(false), [busy, setBusy] = useState(''), [msg, setMsg] = useState<{ t: string; bad?: boolean } | null>(null), [res, setRes] = useState<Last | null>(null), [tabs, setTabs] = useState<string[] | null>(null), [keyText, setKeyText] = useState(''), [editKey, setEditKey] = useState(false);

  const load = useCallback(async () => {
    const r = await fetch('/api/sheet-sync', { cache: 'no-store' }); if (!r.ok) return;
    const j: Status = await r.json(); setSt(j); setId(j.spreadsheetId); setOn(j.enabled); setDelay(String(j.delayMin ?? 0)); setAutoMerge(j.autoMerge !== false); setAutoLeave(j.autoLeave !== false); setReadBusy(j.readBusy !== false); setDetect(j.detectChanges !== false); setRes(j.last);
  }, []);
  useEffect(() => { void load(); }, [load]);
  const [delay, setDelay] = useState('0'), [autoMerge, setAutoMerge] = useState(true), [autoLeave, setAutoLeave] = useState(true), [readBusy, setReadBusy] = useState(true), [detect, setDetect] = useState(true), [view, setView] = useState<Method | null>(null), cur: Method = view ?? st?.method ?? 'google';
  useEffect(() => { const p = new URLSearchParams(window.location.search).get('oauth'); if (p) { setView('oauth'); window.history.replaceState(null, '', window.location.pathname + '?tab=google'); if (p === 'ok') setMsg({ t: 'Đã kết nối tài khoản Google. Hệ thống chuyển sang ghi bằng OAuth2.' }); } }, []);   // quay về từ trang đồng ý của Google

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
  const choose = async (m: Method) => { const j = await call('method', '/method', 'PUT', { method: m }); if (j) { setSt(j); setView(null); setMsg({ t: `Đã chọn ghi bằng ${NAME[m]}.` }); } };
  const save = async () => { const j = await call('save', '', 'PUT', { enabled: on, spreadsheetId: id, delayMin: delay === '' ? 0 : Number(delay), autoMerge, autoLeave, readBusy, detectChanges: detect }); if (j) { setSt(j); setId(j.spreadsheetId); setMsg({ t: 'Đã lưu.' }); } };
  const test = async () => { const j = await call('test', '/test'); if (j) { setTabs(j.tabs); setMsg(j.hasCurrentTab ? { t: `Kết nối được. Có ${j.tabs.length} tab, đã thấy tab của tháng này.` } : { t: `Kết nối được nhưng chưa thấy tab của tháng này (cần tab "${j.needTabs[0]}").`, bad: true }); } };
  const preview = async () => { const j = await call('preview', '/preview'); if (j) { setRes(j); setMsg(j.error ? { t: j.error, bad: true } : j.skipped ? { t: j.skipped, bad: true } : { t: `Xem trước: sẽ ghi ${j.written} dòng, xóa ${j.removed} dòng. Chưa ghi gì vào sheet.` }); } };
  const run = async () => { const j = await call('run', '/run'); if (j) { setRes(j); setMsg(j.error ? { t: j.error, bad: true } : j.skipped ? { t: j.skipped, bad: true } : { t: `Đã đồng bộ: ghi ${j.written} dòng, xóa ${j.removed} dòng.` }); await load(); } };

  if (!st) return null;
  if (part === 'connect') return (
    <Card className="mt-4">
      <h2 className="mb-1 mt-0 text-[17px] font-bold text-slate-800">Kết nối Google</h2>
      <p className="mb-3 mt-0 text-[13px] text-slate-500">Dùng chung cho sheet lịch học và sheet hồ sơ. (Apps Script chỉ dùng được cho sheet lịch học.)</p>
      <div className="mb-3 rounded-lg border border-slate-200 bg-white p-3 text-[13px]">
        <p className="m-0 font-bold text-slate-700">Cách ghi Google Sheet</p>
        <div className="mt-2 flex flex-wrap gap-2" role="tablist">
          {(['google', 'script', 'oauth'] as const).map((m) => (
            <button key={m} type="button" role="tab" aria-selected={cur === m} onClick={() => setView(m)} className={`min-h-[40px] rounded-lg border px-3 text-left text-sm font-bold ${cur === m ? 'border-brand bg-slate-100 text-slate-900' : 'border-slate-300 bg-white text-slate-600'}`}>
              {NAME[m]}
              <span className="ml-2 text-xs font-normal">{(m === 'google' ? st.hasKey : m === 'script' ? st.hasScript : st.hasOauth) ? 'đã cấu hình' : 'chưa cấu hình'}{st.method === m && st.configured ? ' · ĐANG DÙNG' : ''}</span>
            </button>
          ))}
        </div>
        <p className="mb-0 mt-2 text-slate-600">{!st.configured ? 'Chưa có cách ghi nào được cấu hình.' : `Đang ghi bằng ${NAME[st.method]}.`} Có thể cấu hình cả ba (giữ riêng) và chọn một để dùng; nhập xong cách nào thì hệ thống chuyển sang dùng cách đó.</p>
        {cur !== st.method && (cur === 'google' ? st.hasKey : cur === 'script' ? st.hasScript : st.hasOauth) ? <div className="mt-2"><Button size="sm" onClick={() => void choose(cur)} disabled={!!busy}>{busy === 'method' ? 'Đang chuyển…' : 'Dùng cách này'}</Button></div> : null}
      </div>
      {cur === 'oauth' ? <OAuthBox oauth={st.oauth} onChange={(j) => { setSt(j); setView(null); setMsg(null); }} /> : null}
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
      {msg ? <div role="status" className={`mt-3 rounded-lg border p-2.5 text-sm ${msg.bad ? 'border-red-200 bg-red-50 text-red-800' : 'border-emerald-200 bg-emerald-50 text-emerald-900'}`}>{msg.t}</div> : null}
    </Card>
  );
  return (
    <Card className="mt-4">
      <h2 className="mb-1 mt-0 text-[17px] font-bold text-slate-800">Đồng bộ sang Google Sheet (LLV)</h2>
      <p className="mb-3 mt-0 text-[13px] text-slate-500">Buổi sân thô hệ thống xếp được tự ghi vào đúng ô trên sheet (cột thầy, dòng ngày và Sáng/Chiều/Tối), mỗi học viên một dòng. Dòng do người khác nhập, hoặc dòng bạn đã sửa tay, không bị ghi đè hay xóa.</p>
      <p className="mb-3 mt-0 text-[13px] text-slate-600">{st.configured ? `Đang ghi bằng ${NAME[st.method]}.` : 'Chưa kết nối Google.'} Đổi hoặc nhập khóa ở tab <Link href="?tab=google" className="font-bold text-brand">Kết nối Google</Link>.</p>
      <label className="mb-2 block text-[13px] font-bold text-slate-700">Đường dẫn hoặc ID Google Sheet<input value={id} onChange={(e) => setId(e.target.value)} placeholder="https://docs.google.com/spreadsheets/d/…" className={`${input} mt-1 font-normal`} /></label>
      <label className="mb-3 block text-[13px] font-bold text-slate-700">Độ trễ đồng bộ sau khi lưu lịch (phút)<input type="number" min={0} max={60} step={1} inputMode="numeric" value={delay} onChange={(e) => setDelay(e.target.value)} className={`${input} mt-1 max-w-[160px]`} /><span className="mt-1 block font-normal text-slate-500">0 = ghi sang Sheet ngay khi lưu (khoảng 1–3 giây); 1 = sau 1 phút (gom các thay đổi liên tiếp vào một lần ghi). Hệ thống vẫn quét lại mỗi 2 phút để bắt các thay đổi bị sót.</span></label>
      <label className="mb-3 flex items-start gap-2 text-sm font-bold text-slate-700"><input type="checkbox" checked={autoLeave} onChange={(e) => setAutoLeave(e.target.checked)} className="mt-0.5 size-4 accent-brand" /><span>Tự đồng bộ lịch nghỉ hai chiều (chữ NGHỈ trên Sheet ⇄ khung nghỉ trong hệ thống)<span className="mt-0.5 block font-normal text-slate-500">Ô NGHỈ trên Sheet tự thành lịch nghỉ trong hệ thống (và tự gỡ khi bạn xóa chữ NGHỈ); lịch nghỉ nhập trong hệ thống tự ghi chữ NGHỈ lên Sheet (chỉ vào ô trống). Không gửi gì cho thầy hay học viên; buổi đã xếp trùng chỉ được báo cho người sắp lịch và quản trị, không tự đổi.</span></span></label>
      <label className="mb-3 flex items-start gap-2 text-sm font-bold text-slate-700"><input type="checkbox" checked={readBusy} onChange={(e) => setReadBusy(e.target.checked)} className="mt-0.5 size-4 accent-brand" /><span>Coi thầy đang có buổi khác trên Sheet (DAT, KDC, cảm ứng, trực thi…) là bận khi hệ thống tự xếp<span className="mt-0.5 block font-normal text-slate-500">Chỉ đọc Sheet. Hệ thống không tạo buổi nào từ các dòng đó, chỉ tránh xếp sân thô trùng giờ. Người sắp lịch xếp tay vẫn không bị chặn.</span></span></label>
      <label className="mb-3 flex items-start gap-2 text-sm font-bold text-slate-700"><input type="checkbox" checked={detect} onChange={(e) => setDetect(e.target.checked)} className="mt-0.5 size-4 accent-brand" /><span>Phát hiện lịch học gõ tay hoặc sửa trên Sheet để bạn duyệt{st.pendingChanges ? ` (đang chờ duyệt: ${st.pendingChanges})` : ''}<span className="mt-0.5 block font-normal text-slate-500">Chỉ đề nghị trong hộp "Thay đổi từ Sheet chờ duyệt" bên dưới, không tự áp dụng; chỉ gắn vào học viên đã có, không tạo học viên mới.</span></span></label>
      <label className="mb-3 flex items-start gap-2 text-sm font-bold text-slate-700"><input type="checkbox" checked={autoMerge} onChange={(e) => setAutoMerge(e.target.checked)} className="mt-0.5 size-4 accent-brand" /><span>Tự gộp ô khi một thầy có 2 buổi liên tục trong ngày, tách lại khi chỉ còn 1 buổi<span className="mt-0.5 block font-normal text-slate-500">Buổi đơn lẻ nằm riêng ở dòng Sáng/Chiều/Tối của nó. Chỉ đổi cấu trúc ô khi các ô đó trống hoặc chỉ có dòng do hệ thống ghi; ô có chữ khác (NGHỈ, DAT…) không bao giờ bị đụng. Cần cách ghi Apps Script, OAuth2 hoặc khóa Google (không có thì tự bỏ qua).</span></span></label>
      <label className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-700"><input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} className="size-4 accent-brand" />Bật đồng bộ tự động (khi có buổi mới / đổi / hủy và định kỳ 2 phút)</label>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={save} disabled={!!busy}>{busy === 'save' ? 'Đang lưu…' : 'Lưu'}</Button>
        <Button size="sm" variant="secondary" onClick={test} disabled={!!busy || !st.configured}>{busy === 'test' ? 'Đang kiểm tra…' : 'Kiểm tra kết nối'}</Button>
        <Button size="sm" variant="secondary" onClick={preview} disabled={!!busy || !st.configured}>{busy === 'preview' ? 'Đang tính…' : 'Xem trước (không ghi)'}</Button>
        <Button size="sm" variant="secondary" onClick={run} disabled={!!busy || !st.configured || !on}>{busy === 'run' ? 'Đang đồng bộ…' : 'Đồng bộ ngay'}</Button>
      </div>
      {msg ? <div role="status" className={`mt-3 rounded-lg border p-2.5 text-sm ${msg.bad ? 'border-red-200 bg-red-50 text-red-800' : 'border-emerald-200 bg-emerald-50 text-emerald-900'}`}>{msg.t}</div> : null}
      <SheetLeaveBox disabled={!st.configured || !st.spreadsheetId} />
      <SheetChangesBox disabled={!st.configured || !st.spreadsheetId} />
      {tabs ? <p className="mb-0 mt-2 text-xs text-slate-500">Các tab trên sheet: {tabs.join(' · ')}</p> : null}
      {res ? (
        <div className="mt-3 text-[13px]">
          <p className="m-0 text-slate-600">{res.dryRun ? 'Xem trước' : 'Lần đồng bộ gần nhất'}: {new Date(res.at).toLocaleString('vi-VN')} · {res.trigger}{res.error ? ` · LỖI: ${res.error}` : res.skipped ? ` · ${res.skipped}` : ` · ghi ${res.written}, xóa ${res.removed}${res.marked ? ` · NGHỈ lên Sheet ${res.marked}` : ''}${res.leaveAdded || res.leaveRemoved ? ` · lịch nghỉ từ Sheet +${res.leaveAdded ?? 0}/-${res.leaveRemoved ?? 0}` : ''}${res.busy ? ` · thầy bận theo Sheet ${res.busy}` : ''}${res.pending ? ` · chờ duyệt ${res.pending}` : ''}`}</p>
          {res.preview?.length ? <ul className="m-0 mt-1 list-disc space-y-0.5 pl-5 text-slate-700">{res.preview.map((p, i) => <li key={i}>{p}</li>)}</ul> : null}
          {res.conflicts.length ? <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-amber-900"><strong>Cần kiểm tra ({res.conflicts.length}):</strong><ul className="m-0 mt-1 list-disc space-y-0.5 pl-5">{res.conflicts.map((c, i) => <li key={i}>{c}</li>)}</ul></div> : null}
        </div>
      ) : null}
    </Card>
  );
}
