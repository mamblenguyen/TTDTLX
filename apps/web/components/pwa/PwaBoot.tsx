'use client';

import { useEffect } from 'react';

/** Mức cỡ chữ (0 nhỏ … 3 rất lớn) nhớ theo máy; `data-fs` trên <html> đổi cỡ chữ gốc (xem globals.css). */
export const FONT_KEY = 'dtlx-fs';
export const readFontLevel = (): number => { try { const v = parseInt(window.localStorage.getItem(FONT_KEY) ?? '', 10); return v >= 0 && v <= 3 ? v : 1; } catch { return 1; } };

/** Chạy một lần khi vào khung quản lý: áp cỡ chữ đã chọn, đăng ký service worker, giữ lời mời cài ứng dụng, dọn thiết bị khi đăng xuất. */
export function PwaBoot() {
  useEffect(() => {
    document.documentElement.setAttribute('data-fs', String(readFontLevel()));
    const w = window as unknown as { __dtlxInstall?: Event };
    const onPrompt = (e: Event) => { e.preventDefault(); w.__dtlxInstall = e; window.dispatchEvent(new Event('dtlx-install-ready')); };
    window.addEventListener('beforeinstallprompt', onPrompt);
    const secure = location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    let sub: PushSubscription | null = null;
    if ('serviceWorker' in navigator && secure) {
      navigator.serviceWorker.register('/admin/sw.js', { scope: '/admin/' }).then(() => navigator.serviceWorker.ready).then((reg) => reg.pushManager?.getSubscription()).then((s) => { sub = s ?? null; }).catch(() => {});
    }
    // Đăng xuất: hủy đăng ký thông báo của thiết bị và xóa đệm để người dùng sau không nhận nhầm tin của người trước.
    const onClick = (e: MouseEvent) => {
      const a = (e.target as HTMLElement | null)?.closest?.('a[href*="dang-xuat"]') as HTMLAnchorElement | null;
      if (!a) return;
      navigator.serviceWorker?.controller?.postMessage('clear-caches');
      if (!sub) return;
      e.preventDefault();
      const s = sub, go = () => { location.href = a.href; }, t = setTimeout(go, 2500);
      fetch('/api/push/unsubscribe', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: s.endpoint }) }).catch(() => {}).then(() => s.unsubscribe()).catch(() => {}).then(() => { clearTimeout(t); go(); });
    };
    document.addEventListener('click', onClick, true);
    return () => { window.removeEventListener('beforeinstallprompt', onPrompt); document.removeEventListener('click', onClick, true); };
  }, []);
  return null;
}
