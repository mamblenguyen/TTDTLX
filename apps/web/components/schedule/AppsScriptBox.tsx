'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { APPS_SCRIPT_CODE } from '@/lib/apps-script-code';

const input = 'min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm';
const newSecret = () => { const a = new Uint8Array(24); crypto.getRandomValues(a); return Array.from(a, (x) => 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'[x % 56]).join(''); };

/** Ghi Google Sheet bằng Apps Script gắn trong sheet (chạy bằng tài khoản chủ sheet): không cần Google Cloud hay khóa tài khoản dịch vụ. */
export function AppsScriptBox({ source, host, onChange }: { source: string; host: string; onChange: (st: any) => void }) {
  const [open, setOpen] = useState(false), [url, setUrl] = useState(''), [secret, setSecret] = useState(''), [busy, setBusy] = useState(false), [msg, setMsg] = useState<{ t: string; bad?: boolean } | null>(null), [copied, setCopied] = useState('');
  const on = source === 'script';

  async function call(path: string, method: string, body?: object) {
    setBusy(true); setMsg(null);
    const r = await fetch(`/api/sheet-sync${path}`, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setMsg({ t: j.message || 'Chưa thực hiện được.', bad: true }); return null; }
    return j;
  }
  const copy = async (what: string, text: string) => { try { await navigator.clipboard.writeText(text); setCopied(what); setTimeout(() => setCopied(''), 2500); } catch { setMsg({ t: 'Trình duyệt không cho sao chép tự động. Hãy bôi đen và sao chép thủ công.', bad: true }); } };
  const save = async () => { const j = await call('/script', 'PUT', { url, secret }); if (j) { onChange(j); setUrl(''); setSecret(''); setOpen(false); setMsg({ t: 'Đã lưu (mã hóa trong hệ thống). Bấm "Kiểm tra kết nối" bên dưới để thử.' }); } };
  const remove = async () => { if (!window.confirm('Xóa cấu hình Apps Script? Đồng bộ sẽ dừng cho tới khi cấu hình lại (hoặc dùng khóa tài khoản dịch vụ Google).')) return; const j = await call('/script/remove', 'POST'); if (j) { onChange(j); setMsg({ t: 'Đã xóa cấu hình Apps Script.' }); } };

  return (
    <div className="mb-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-[13px]">
      <p className="m-0 font-bold text-slate-700">Cách 2: ghi bằng Apps Script (không cần Google Cloud, chạy bằng chính tài khoản chủ sheet)</p>
      {on && !open ? (
        <>
          <p className="mb-1 mt-1">Đang dùng Apps Script{host ? ` (${host})` : ''}. Cấu hình lưu mã hóa, không hiện lại.</p>
          <div className="flex flex-wrap gap-2"><Button size="sm" variant="secondary" onClick={() => setOpen(true)}>Thay cấu hình</Button><Button size="sm" variant="danger" onClick={remove} disabled={busy}>Xóa</Button></div>
        </>
      ) : !open ? (
        <div className="mt-1 flex flex-wrap items-center gap-2"><span className="text-slate-600">Dùng khi tổ chức Google chặn tạo khóa tài khoản dịch vụ.</span><Button size="sm" variant="secondary" onClick={() => setOpen(true)}>Thiết lập</Button></div>
      ) : (
        <>
          <ol className="mb-2 mt-1 list-decimal space-y-1 pl-5 text-slate-700">
            <li>Bấm <strong>Tạo mã bí mật</strong> rồi <strong>Sao chép đoạn mã Apps Script</strong>.</li>
            <li>Mở Google Sheet LLV → <strong>Tiện ích → Apps Script</strong> → xóa mã mẫu, dán đoạn mã → thay chữ <code className="select-all">DAN_MA_BI_MAT_VAO_DAY</code> bằng mã bí mật vừa tạo → <strong>Lưu</strong>.</li>
            <li><strong>Triển khai → Triển khai mới → Ứng dụng web</strong> → Thực thi bằng: <strong>Tôi</strong> → Ai có quyền truy cập: <strong>Bất kỳ ai</strong> → Triển khai (cấp quyền khi Google hỏi). Sao chép <strong>địa chỉ ứng dụng web</strong> (kết thúc bằng /exec).</li>
            <li>Dán địa chỉ đó và đúng mã bí mật vào hai ô dưới → <strong>Lưu</strong>. Rồi nhập ID sheet và bấm <strong>Kiểm tra kết nối</strong>.</li>
          </ol>
          <div className="mb-2 flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={() => setSecret(newSecret())}>Tạo mã bí mật</Button>
            <Button size="sm" variant="secondary" onClick={() => void copy('code', APPS_SCRIPT_CODE)}>{copied === 'code' ? 'Đã sao chép mã' : 'Sao chép đoạn mã Apps Script'}</Button>
            {secret ? <Button size="sm" variant="secondary" onClick={() => void copy('secret', secret)}>{copied === 'secret' ? 'Đã sao chép mã bí mật' : 'Sao chép mã bí mật'}</Button> : null}
          </div>
          <label className="mb-2 block font-bold text-slate-700">Mã bí mật (giống hệt mã trong Apps Script)<input value={secret} onChange={(e) => setSecret(e.target.value.trim())} autoComplete="off" spellCheck={false} placeholder="16–200 ký tự, không dấu, không khoảng trắng" className={`${input} mt-1 font-mono`} /></label>
          <label className="mb-2 block font-bold text-slate-700">Địa chỉ ứng dụng web Apps Script<input value={url} onChange={(e) => setUrl(e.target.value.trim())} autoComplete="off" spellCheck={false} placeholder="https://script.google.com/macros/s/…/exec" className={`${input} mt-1 font-mono`} /></label>
          <div className="flex flex-wrap gap-2"><Button size="sm" onClick={save} disabled={busy || !url || !secret}>{busy ? 'Đang lưu…' : 'Lưu'}</Button><Button size="sm" variant="secondary" onClick={() => { setOpen(false); setUrl(''); setSecret(''); }}>Hủy</Button></div>
          <p className="mb-0 mt-2 text-xs text-slate-500">Ai biết cả địa chỉ lẫn mã bí mật đều ghi được vào sheet này, nên đừng chia sẻ hai thứ đó. Muốn đổi mã: sửa trong Apps Script, triển khai phiên bản mới, rồi lưu lại ở đây.</p>
        </>
      )}
      {msg ? <div role="status" className={`mt-2 rounded-lg border p-2 ${msg.bad ? 'border-red-200 bg-red-50 text-red-800' : 'border-emerald-200 bg-emerald-50 text-emerald-900'}`}>{msg.t}</div> : null}
    </div>
  );
}
