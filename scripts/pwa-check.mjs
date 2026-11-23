// Kiểm tra PWA: manifest, biểu tượng, service worker, trang ngoại tuyến, và QUAN TRỌNG: đệm không chứa trang /admin hay /api (không lộ dữ liệu).
// (kịch bản giao diện chặn service worker để Playwright chặn/sửa được yêu cầu trang)
// Dùng: UI_BASE=http://localhost:3100 UI_PASSWORD=... node scripts/pwa-check.mjs
import { chromium } from 'playwright-core';
import http from 'node:http';

// Chạy qua một proxy cục bộ để có thể "rút phích mạng" thật (Playwright setOffline không áp dụng cho service worker).
const UPSTREAM = new URL(process.env.UI_BASE || 'http://localhost:3000');
const sockets = new Set();
const proxy = http.createServer((req, res) => {
  const up = http.request({ host: UPSTREAM.hostname, port: UPSTREAM.port, path: req.url, method: req.method, headers: { ...req.headers, host: UPSTREAM.host } }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
  up.on('error', () => { res.statusCode = 502; res.end(); }); req.pipe(up);
});
proxy.on('connection', (sk) => { sockets.add(sk); sk.on('close', () => sockets.delete(sk)); });
await new Promise((r) => proxy.listen(0, '127.0.0.1', r));
const BASE = 'http://localhost:' + proxy.address().port;
const PASSWORD = process.env.UI_PASSWORD;
if (!PASSWORD) throw new Error('Đặt UI_PASSWORD.');
let fails = 0;
const ok = (c, m) => { if (c) console.log('✔ ' + m); else { fails++; console.log('✘ ' + m); } };

// 1) Tệp tĩnh
const man = await fetch(BASE + '/admin/manifest.webmanifest'); const m = await man.json().catch(() => null);
ok(man.status === 200 && /manifest\+json|json/.test(man.headers.get('content-type') || ''), 'manifest 200, đúng kiểu nội dung');
ok(m && m.start_url === '/admin' && m.scope === '/admin/' && m.display === 'standalone', 'manifest: start_url /admin, scope /admin/, standalone');
for (const i of m?.icons ?? []) { const r = await fetch(BASE + i.src); ok(r.status === 200 && /image\/png/.test(r.headers.get('content-type') || ''), 'biểu tượng ' + i.src); }
const sw = await fetch(BASE + '/admin/sw.js');
ok(sw.status === 200 && /javascript/.test(sw.headers.get('content-type') || '') && /no-cache|no-store/.test(sw.headers.get('cache-control') || ''), 'sw.js 200, là JavaScript, không bị đệm');
ok((await fetch(BASE + '/legacy/offline.html')).status === 200, 'trang ngoại tuyến có sẵn');
const login = await (await fetch(BASE + '/admin/dang-nhap')).text();
ok(/rel="manifest"/.test(login) && /qldt-pwa\.js/.test(login) && /apple-touch-icon/.test(login), 'trang đăng nhập có manifest, biểu tượng iOS và script PWA');

// 2) Trình duyệt thật: đăng ký SW, kiểm tra đệm, ngoại tuyến
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 } });
const page = await ctx.newPage();
await page.goto(BASE + '/admin/dang-nhap'); await page.fill('#username', 'admin'); await page.fill('#password', PASSWORD);
await Promise.all([page.waitForURL((u) => !u.pathname.includes('dang-nhap')), page.click('.dtlx-qldt-login-submit')]);
await page.goto(BASE + '/admin/hoc-vien'); await page.goto(BASE + '/admin/lich-ca-nhan');
const reg = await page.evaluate(async () => { const r = await navigator.serviceWorker.ready; return { scope: r.scope, active: !!r.active }; }).catch(() => null);
ok(reg && reg.active && reg.scope === BASE + '/admin/', 'service worker đã kích hoạt, phạm vi /admin/');
await page.reload(); await page.waitForTimeout(500);
const keys = await page.evaluate(async () => { const out = []; for (const n of await caches.keys()) for (const r of await (await caches.open(n)).keys()) out.push(r.url); return out; });
const allowed = (u) => u.startsWith(BASE + '/legacy/') || /^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(u);
ok(keys.length > 0 && keys.includes(BASE + '/legacy/offline.html'), 'đệm có trang ngoại tuyến + tệp tĩnh (' + keys.length + ' mục)');
ok(keys.every(allowed), 'đệm CHỈ chứa tệp tĩnh /legacy/ và phông chữ (không có /admin, /api): ' + keys.filter((u) => !allowed(u)).join(', '));
proxy.close(); for (const sk of sockets) sk.destroy();   // mất mạng thật: máy chủ không còn trả lời
await page.goto(BASE + '/admin/hoc-vien').catch(() => null);
const body = await page.locator('body').innerText();
ok(/Mất kết nối mạng/.test(body) && !/Học viên|Nguyễn/.test(body.replace('học viên', '')), 'mất mạng: chỉ thấy trang "Mất kết nối", không có dữ liệu học viên');
// 3) Xóa đệm (đăng xuất)
await page.evaluate(() => navigator.serviceWorker.controller && navigator.serviceWorker.controller.postMessage('clear-caches')); await page.waitForTimeout(500);
const after = await page.evaluate(async () => { const out = []; for (const n of await caches.keys()) for (const r of await (await caches.open(n)).keys()) out.push(new URL(r.url).pathname); return out; });
ok(after.every((p) => p === '/legacy/offline.html'), 'lệnh xóa đệm: chỉ còn trang ngoại tuyến');
await browser.close();
console.log(fails ? `\n${fails} kiểm tra PWA lỗi.` : '\nPWA đạt.'); process.exit(fails ? 1 : 0);
