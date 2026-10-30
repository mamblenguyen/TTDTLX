'use client';
import { useState } from 'react';
import { api } from '@/lib/api';
import { Flash } from '@/components/ui';

export default function Login() {
  const [u, setU] = useState(''); const [p, setP] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr('');
    try { await api('/auth/login', { body: { username: u, password: p } }); location.href = '/'; }
    catch (x: any) { setErr(x.message); setBusy(false); }
  }
  return (
    <div className="dtlx-qldt-login" style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 16 }}>
      <form className="dtlx-qldt-card dtlx-qldt-form" onSubmit={submit} style={{ width: 'min(380px,100%)' }}>
        <h2 className="dtlx-qldt-page-title">Đăng nhập quản lý đào tạo</h2>
        <Flash type="error">{err}</Flash>
        <label className="dtlx-qldt-field"><span>Tài khoản</span><input value={u} onChange={(e) => setU(e.target.value)} autoComplete="username" required autoFocus /></label>
        <label className="dtlx-qldt-field"><span>Mật khẩu</span><input type="password" value={p} onChange={(e) => setP(e.target.value)} autoComplete="current-password" required /></label>
        <div className="dtlx-qldt-form-actions"><button className="dtlx-qldt-btn dtlx-qldt-btn-primary" disabled={busy}>{busy ? 'Đang đăng nhập…' : 'Đăng nhập'}</button></div>
      </form>
    </div>
  );
}
