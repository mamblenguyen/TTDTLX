'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';

export interface OAuthState { hasApp: boolean; clientId: string; connected: boolean; email: string; redirectUri: string; lastError: string }
const input = 'min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm';

/** Ghi Google Sheet với tư cách một tài khoản Google (OAuth2): nhập Client ID/secret tạo ở Google Cloud, rồi bấm "Kết nối" một lần. */
export function OAuthBox({ oauth, onChange }: { oauth: OAuthState; onChange: (st: any) => void }) {
  const [open, setOpen] = useState(false), [cid, setCid] = useState(''), [sec, setSec] = useState(''), [busy, setBusy] = useState(''), [msg, setMsg] = useState<{ t: string; bad?: boolean } | null>(null), [copied, setCopied] = useState(false);

  async function call(key: string, path: string, method: string, body?: object) {
    setBusy(key); setMsg(null);
    const r = await fetch(`/api/sheet-sync${path}`, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), j = await r.json().catch(() => ({}));
    setBusy('');
    if (!r.ok) { setMsg({ t: j.message || 'Chưa thực hiện được.', bad: true }); return null; }
    return j;
  }
  const saveApp = async () => { const j = await call('app', '/oauth/app', 'PUT', { clientId: cid, clientSecret: sec }); if (j) { onChange(j); setCid(''); setSec(''); setOpen(false); setMsg({ t: 'Đã lưu (mã hóa trong hệ thống). Bấm "Kết nối tài khoản Google" để tiếp tục.' }); } };
  const connect = async () => { const j = await call('start', '/oauth/start', 'POST'); if (j?.url) window.location.href = j.url; };
  const disconnect = async () => { if (!window.confirm('Ngắt kết nối tài khoản Google? Hệ thống sẽ thu hồi quyền và dừng ghi bằng cách này.')) return; const j = await call('off', '/oauth/disconnect', 'POST'); if (j) { onChange(j); setMsg({ t: 'Đã ngắt kết nối.' }); } };
  const removeApp = async () => { if (!window.confirm('Xóa Client ID/secret và ngắt kết nối?')) return; const j = await call('rm', '/oauth/remove', 'POST'); if (j) { onChange(j); setMsg({ t: 'Đã xóa cấu hình OAuth2.' }); } };
  const copyUri = async () => { try { await navigator.clipboard.writeText(oauth.redirectUri); setCopied(true); setTimeout(() => setCopied(false), 2500); } catch { setMsg({ t: 'Trình duyệt không cho sao chép tự động. Hãy bôi đen và sao chép thủ công.', bad: true }); } };

  return (
    <div className="mb-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-[13px]">
      <p className="m-0 font-bold text-slate-700">OAuth2 (ghi bằng chính tài khoản Google của bạn, không cần khóa tài khoản dịch vụ)</p>
      {oauth.connected ? (
        <p className="mb-1 mt-1">Đã kết nối{oauth.email ? <> tài khoản <code className="select-all">{oauth.email}</code></> : ''}. Hệ thống ghi vào sheet với quyền của tài khoản này, nên tài khoản đó phải là chủ hoặc người chỉnh sửa của sheet.</p>
      ) : oauth.hasApp ? (
        <p className="mb-1 mt-1">Đã lưu Client ID <code className="select-all">{oauth.clientId}</code>. Còn bước kết nối tài khoản Google.</p>
      ) : (
        <p className="mb-1 mt-1 text-slate-600">Dùng khi không tạo được khóa tài khoản dịch vụ. Làm lần lượt các bước bên dưới.</p>
      )}
      {oauth.lastError ? <div role="alert" className="mb-2 rounded-lg border border-red-200 bg-red-50 p-2 text-red-800">{oauth.lastError}</div> : null}

      {!oauth.connected || open ? (
        <ol className="mb-2 mt-1 list-decimal space-y-1 pl-5 text-slate-700">
          <li>Google Cloud Console (đăng nhập bằng tài khoản chủ sheet) → dự án → bật <strong>Google Sheets API</strong>.</li>
          <li><strong>APIs &amp; Services → OAuth consent screen</strong> (hoặc <em>Google Auth platform</em>): đặt tên ứng dụng và email hỗ trợ; loại người dùng chọn <strong>Internal</strong> (nội bộ tổ chức) nếu có. Nếu chỉ có <strong>External</strong>, để chế độ <em>Testing</em> và thêm email tài khoản chủ sheet vào <em>Test users</em> (chế độ này Google tự hết hạn quyền sau 7 ngày, phải kết nối lại).</li>
          <li><strong>Credentials (Clients) → Create client → Web application</strong>. Ở <strong>Authorized redirect URIs</strong> dán đúng địa chỉ dưới đây → Create → sao chép <strong>Client ID</strong> và <strong>Client secret</strong>.</li>
          <li>Dán Client ID, Client secret vào hai ô dưới → <strong>Lưu</strong> → <strong>Kết nối tài khoản Google</strong> → chọn tài khoản chủ sheet → Cho phép.</li>
        </ol>
      ) : null}

      {!oauth.connected || open ? (
        <>
          <div className="mb-2">
            <p className="m-0 font-bold text-slate-700">Địa chỉ chuyển hướng (Authorized redirect URI) cần khai ở Google</p>
            {oauth.redirectUri ? (
              <div className="mt-1 flex flex-wrap items-center gap-2"><code className="select-all break-all rounded border border-slate-200 bg-white px-2 py-1">{oauth.redirectUri}</code><Button size="sm" variant="secondary" onClick={() => void copyUri()}>{copied ? 'Đã sao chép' : 'Sao chép'}</Button></div>
            ) : <p className="mb-0 mt-1 text-red-700">Server chưa cấu hình địa chỉ website (biến WEB_ORIGIN) nên chưa tạo được địa chỉ này. Nhờ người triển khai đặt WEB_ORIGIN rồi tải lại trang.</p>}
          </div>
          <label className="mb-2 block font-bold text-slate-700">Client ID<input value={cid} onChange={(e) => setCid(e.target.value.trim())} autoComplete="off" spellCheck={false} placeholder="123456-abc….apps.googleusercontent.com" className={`${input} mt-1 font-mono`} /></label>
          <label className="mb-2 block font-bold text-slate-700">Client secret<input type="password" value={sec} onChange={(e) => setSec(e.target.value.trim())} autoComplete="new-password" spellCheck={false} placeholder="GOCSPX-…" className={`${input} mt-1 font-mono`} /></label>
          <div className="mb-2 flex flex-wrap gap-2"><Button size="sm" onClick={saveApp} disabled={!!busy || !cid || !sec}>{busy === 'app' ? 'Đang lưu…' : 'Lưu'}</Button>{open ? <Button size="sm" variant="secondary" onClick={() => { setOpen(false); setCid(''); setSec(''); }}>Hủy</Button> : null}</div>
        </>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {oauth.hasApp ? <Button size="sm" onClick={connect} disabled={!!busy || !oauth.redirectUri}>{busy === 'start' ? 'Đang chuyển sang Google…' : oauth.connected ? 'Kết nối lại tài khoản Google' : 'Kết nối tài khoản Google'}</Button> : null}
        {oauth.connected && !open ? <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>Đổi Client ID/secret</Button> : null}
        {oauth.connected ? <Button size="sm" variant="secondary" onClick={disconnect} disabled={!!busy}>Ngắt kết nối</Button> : null}
        {oauth.hasApp ? <Button size="sm" variant="danger" onClick={removeApp} disabled={!!busy}>Xóa cấu hình</Button> : null}
      </div>
      {msg ? <div role="status" className={`mt-2 rounded-lg border p-2 ${msg.bad ? 'border-red-200 bg-red-50 text-red-800' : 'border-emerald-200 bg-emerald-50 text-emerald-900'}`}>{msg.t}</div> : null}
      <p className="mb-0 mt-2 text-xs text-slate-500">Hệ thống chỉ xin quyền Google Sheets (và email để hiển thị tài khoản). Client secret và token lưu mã hóa, không hiện lại. Quyền của tài khoản có thể thu hồi bất cứ lúc nào ở myaccount.google.com → Bảo mật → Truy cập của bên thứ ba.</p>
    </div>
  );
}
