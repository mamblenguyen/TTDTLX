'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { FONT_KEY, readFontLevel } from './PwaBoot';

const LABELS = ['Nhỏ', 'Chuẩn', 'Lớn', 'Rất lớn'];
const b64 = (s: string): Uint8Array<ArrayBuffer> => { const p = '='.repeat((4 - (s.length % 4)) % 4), raw = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(raw, (c) => c.charCodeAt(0)) as Uint8Array<ArrayBuffer>; };
const withTimeout = <T,>(p: Promise<T>, ms: number): Promise<T> => Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error('Hết thời gian chờ dịch vụ thông báo của thiết bị. Hãy đóng ứng dụng, mở lại rồi thử lại.')), ms))]);
/** Service worker của khung quản lý: dùng bản đã đăng ký, chưa có thì đăng ký ngay, rồi chờ kích hoạt (có giới hạn thời gian để nút không bị kẹt). */
async function swReady(ms = 10000): Promise<ServiceWorkerRegistration> {
  const reg = (await navigator.serviceWorker.getRegistration('/admin/')) ?? (await navigator.serviceWorker.register('/admin/sw.js', { scope: '/admin/' }));
  const stateOf = () => [reg.installing && 'đang cài đặt (' + reg.installing.state + ')', reg.waiting && 'đang chờ (' + reg.waiting.state + ')', reg.active && 'đã kích hoạt (' + reg.active.state + ')'].filter(Boolean).join(', ') || 'không có';
  // service worker cài đặt hỏng (redundant) thì không bao giờ kích hoạt: báo ngay và đăng ký lại ở lần sau
  const failed = new Promise<never>((_, rej) => { const w = reg.installing ?? reg.waiting; if (w && !reg.active) w.addEventListener('statechange', () => { if (w.state === 'redundant') rej(new Error('Dịch vụ nền của ứng dụng cài đặt thất bại. Hãy xóa ứng dụng khỏi màn hình chính, thêm lại từ Safari rồi thử lại.')); }); });
  try { return await Promise.race([navigator.serviceWorker.ready.then(() => reg), failed, new Promise<never>((_, rej) => setTimeout(() => rej(new Error('Dịch vụ nền của thiết bị chưa kích hoạt sau ' + Math.round(ms / 1000) + ' giây (trạng thái: ' + stateOf() + '). Hãy đóng hẳn ứng dụng, mở lại rồi thử lại; nếu vẫn lỗi hãy xóa ứng dụng và thêm lại từ Safari.')), ms))]); } catch (e) { void reg.update().catch(() => undefined); throw e; }
}
async function push<T>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(`/api/push/${path}`, { credentials: 'same-origin', headers: { 'content-type': 'application/json' }, ...(body !== undefined ? { method: 'POST', body: JSON.stringify(body) } : {}) });
  if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { message?: string }).message || `Lỗi ${r.status}`);
  return r.json() as Promise<T>;
}

/** Cài đặt riêng của thiết bị: cỡ chữ, thông báo đẩy (Web Push) và cài ứng dụng lên màn hình chính. */
export function DeviceSettings() {
  const [level, setLevel] = useState(1), [state, setState] = useState<'checking' | 'unsupported' | 'blocked' | 'on' | 'off'>('checking'), [busy, setBusy] = useState(false), [err, setErr] = useState(''), [canInstall, setCanInstall] = useState(false);
  const fs = (v: number) => { const n = Math.max(0, Math.min(3, v)); setLevel(n); document.documentElement.setAttribute('data-fs', String(n)); try { window.localStorage.setItem(FONT_KEY, String(n)); } catch { /* bỏ qua */ } };
  useEffect(() => {
    setLevel(readFontLevel());
    const ready = () => setCanInstall(!!(window as unknown as { __dtlxInstall?: Event }).__dtlxInstall);
    ready(); window.addEventListener('dtlx-install-ready', ready);
    const secure = location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    if (!secure || !('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) setState('unsupported');
    // không để nút kẹt mờ: kiểm tra tối đa 6 giây rồi cho bấm (lúc bấm sẽ hiện lỗi cụ thể nếu có)
    else swReady(6000).then((reg) => reg.pushManager.getSubscription()).then((s) => setState(Notification.permission === 'denied' ? 'blocked' : s ? 'on' : 'off')).catch(() => setState(Notification.permission === 'denied' ? 'blocked' : 'off'));
    return () => window.removeEventListener('dtlx-install-ready', ready);
  }, []);
  const toggle = async () => {
    setBusy(true); setErr('');
    try {
      const reg = await swReady(), cur = await reg.pushManager.getSubscription();
      if (cur) { await push('unsubscribe', { endpoint: cur.endpoint }).catch(() => {}); await cur.unsubscribe(); setState('off'); }
      else {
        if ((await Notification.requestPermission()) !== 'granted') { setState(Notification.permission === 'denied' ? 'blocked' : 'off'); return; }
        const k = await push<{ key: string }>('key'), sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(k.key) });
        await push('subscribe', { subscription: sub.toJSON() }); setState('on'); push('test', {}).catch(() => {});
      }
    } catch (e) { setErr(`Không bật được thông báo: ${(e as Error).message}`); } finally { setBusy(false); }
  };
  const install = async () => {
    const ev = (window as unknown as { __dtlxInstall?: Event & { prompt: () => Promise<void> } }).__dtlxInstall;
    if (!ev) return; await ev.prompt(); (window as unknown as { __dtlxInstall?: Event }).__dtlxInstall = undefined; setCanInstall(false);
  };
  const row = 'mb-5 last:mb-0';
  return (
    <div>
      <div className={row}>
        <p className="mb-1.5 mt-0 text-[13px] font-bold text-slate-700">Cỡ chữ</p>
        <div role="group" aria-label="Cỡ chữ" className="flex items-center gap-2">
          <Button size="sm" variant="secondary" aria-label="Giảm cỡ chữ" disabled={level === 0} onClick={() => fs(level - 1)}>A−</Button>
          <output aria-live="polite" className="min-w-[72px] text-center text-sm font-semibold">{LABELS[level]}</output>
          <Button size="sm" variant="secondary" aria-label="Tăng cỡ chữ" disabled={level === 3} onClick={() => fs(level + 1)}>A+</Button>
        </div>
        <p className="mb-0 mt-1.5 text-xs text-slate-500">Chọn mức chữ dễ đọc nhất với bạn. Cài đặt được nhớ trên máy này.</p>
      </div>
      <div className={row}>
        <p className="mb-1.5 mt-0 text-[13px] font-bold text-slate-700">Thông báo trên thiết bị</p>
        {state === 'unsupported' ? <p className="m-0 text-sm text-slate-600">Thiết bị hoặc trình duyệt này chưa hỗ trợ thông báo đẩy. Cần mở bằng địa chỉ HTTPS; trên iPhone cần cài ứng dụng lên màn hình chính (Chia sẻ → Thêm vào MH chính).</p>
          : <Button variant={state === 'on' ? 'secondary' : 'primary'} disabled={busy || state === 'checking' || state === 'blocked'} aria-pressed={state === 'on'} onClick={toggle}>
            {state === 'blocked' ? '🔕 Thông báo đang bị chặn (mở khóa trong cài đặt trình duyệt)' : state === 'on' ? '🔔 Đang bật — bấm để tắt thông báo' : '🔔 Bật thông báo lịch học'}</Button>}
        {err ? <p role="alert" className="mb-0 mt-2 text-sm text-danger">{err}</p> : null}
        <p className="mb-0 mt-1.5 text-xs text-slate-500">Nhận nhắc lịch học và tin quan trọng ngay trên điện thoại hoặc máy tính, miễn phí. Trên iPhone cần cài ứng dụng lên màn hình chính trước.</p>
      </div>
      {canInstall ? <div className={row}><p className="mb-1.5 mt-0 text-[13px] font-bold text-slate-700">Ứng dụng</p><Button variant="secondary" onClick={install}>Cài ứng dụng lên màn hình chính</Button></div> : null}
    </div>
  );
}
