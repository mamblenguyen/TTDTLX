/* Service worker của ứng dụng Quản lý đào tạo.
 * NGUYÊN TẮC BẢO MẬT: chỉ lưu đệm tệp tĩnh công khai (/assets/*, phông chữ). KHÔNG BAO GIỜ lưu trang /admin, /api,
 * tệp giấy tờ hay bất kỳ phản hồi nào có dữ liệu theo người dùng; mọi yêu cầu đó luôn đi thẳng ra mạng.
 * Khi mất mạng, trang điều hướng chỉ hiện trang "mất kết nối" tĩnh (không có dữ liệu cá nhân). */
const VERSION = 'v6';
const STATIC = 'dtlx-static-' + VERSION;
const OFFLINE_URL = '/assets/offline.html';

self.addEventListener('install', (e) => {
  // Lưu sẵn trang "mất kết nối" chỉ là phụ: lỗi ở bước này (mạng, bộ nhớ đệm của iPhone…) không được làm hỏng việc cài service worker, vì thông báo đẩy cần nó kích hoạt.
  e.waitUntil(caches.open(STATIC).then((c) => c.add(new Request(OFFLINE_URL, { cache: 'reload' }))).catch(() => undefined).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('dtlx-') && k !== STATIC).map((k) => caches.delete(k)))).catch(() => undefined).then(() => self.clients.claim()));
});
self.addEventListener('message', (e) => {
  // Đăng xuất: xóa mọi đệm (phòng hờ) rồi nạp lại trang tĩnh
  if (e.data === 'clear-caches') e.waitUntil(caches.keys().then((ks) => Promise.all(ks.map((k) => caches.delete(k)))).then(() => caches.open(STATIC)).then((c) => c.add(OFFLINE_URL)));
});

const isStaticAsset = (url) => (url.origin === self.location.origin && url.pathname.startsWith('/assets/'))
  || url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (req.mode === 'navigate') {
    if (url.origin !== self.location.origin) return;
    e.respondWith(fetch(req).catch(() => caches.match(OFFLINE_URL).then((r) => r || new Response('Mất kết nối', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } }))));
    return;
  }
  if (!isStaticAsset(url)) return;                 // /api, trang, tệp riêng tư: đi thẳng ra mạng, không đụng tới
  e.respondWith(caches.open(STATIC).then(async (cache) => {
    const hit = await cache.match(req);
    const net = fetch(req).then((res) => { if (res.ok && !res.headers.has('set-cookie')) cache.put(req, res.clone()); return res; }).catch(() => null);
    return hit || (await net) || new Response('', { status: 504 });
  }));
});

/* ---- Thông báo đẩy (Web Push) ---- */
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { body: e.data ? e.data.text() : '' }; }
  const url = typeof d.url === 'string' && d.url.startsWith('/admin') ? d.url : '/admin';
  e.waitUntil(self.registration.showNotification(String(d.title || 'Thông báo'), {
    body: String(d.body || ''), icon: '/assets/icons/icon-192.png?v=2', badge: '/assets/icons/icon-192.png?v=2', lang: 'vi',
    tag: d.tag || undefined, renotify: !!d.tag, data: { url, notificationId: Number(d.notificationId) || 0 },
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const nid = e.notification.data && Number(e.notification.data.notificationId);   // ghi nhận đã mở tin (theo dõi giao nhận)
  if (nid > 0) fetch('/api/notices/' + nid + '/mark-read', { method: 'POST', credentials: 'same-origin' }).catch(() => {});
  const target = new URL((e.notification.data && e.notification.data.url) || '/admin', self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    // navigate() có thể bị từ chối (trang chưa do service worker kiểm soát, iOS…): khi đó mở thẳng địa chỉ đích.
    const open = () => self.clients.openWindow(target);
    for (const c of list) if (c.url.startsWith(self.location.origin + '/admin') && 'focus' in c && 'navigate' in c) return c.navigate(target).then((x) => (x || c).focus(), open).catch(open);
    return open();
  }));
});
