// Tạo biểu tượng PWA (PNG). Nếu có logo của trung tâm tại apps/web/public/legacy/icons/logo-source.(png|svg|jpg|webp)
// thì dùng logo đó (nền trắng, logo nằm trong vùng an toàn); nếu không thì dùng chữ "Q" tạm.
// Dùng: node scripts/make-pwa-icons.mjs  (cần Chrome + playwright-core)
import { chromium } from 'playwright-core';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const OUT = resolve(import.meta.dirname, '../apps/web/public/legacy/icons');
mkdirSync(OUT, { recursive: true });
const MIME = { png: 'image/png', svg: 'image/svg+xml', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };
const ext = Object.keys(MIME).find((e) => existsSync(resolve(OUT, 'logo-source.' + e)));
const logo = ext ? `data:${MIME[ext]};base64,${readFileSync(resolve(OUT, 'logo-source.' + ext)).toString('base64')}` : null;

// any: nền bo góc, logo chiếm ~78%; maskable/iOS: nền phủ kín, logo trong vùng an toàn ~62%.
const html = (size, maskable) => {
  if (logo) {
    const pct = maskable ? 62 : 78;
    return `<body style="margin:0"><div style="width:${size}px;height:${size}px;background:#fff;${maskable ? '' : `border-radius:${Math.round(size * 0.22)}px;`}display:flex;align-items:center;justify-content:center"><img src="${logo}" style="width:${pct}%;height:${pct}%;object-fit:contain"></div></body>`;
  }
  return `<body style="margin:0;background:transparent"><svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 32 32">${maskable ? '<rect width="32" height="32" fill="#0d2b6b"/>' : '<rect width="32" height="32" rx="7" fill="#0d2b6b"/>'}<text x="16" y="${maskable ? 21.2 : 22.6}" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-size="${maskable ? 15 : 19}" font-weight="700" fill="#ffc72c">Q</text></svg></body>`;
};
const jobs = [['icon-192.png', 192, false], ['icon-512.png', 512, false], ['maskable-512.png', 512, true], ['apple-touch-icon.png', 180, true]];
const browser = await chromium.launch({ channel: 'chrome', headless: true });
for (const [name, size, maskable] of jobs) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(html(size, maskable)); await page.waitForTimeout(150);
  await page.screenshot({ path: resolve(OUT, name), omitBackground: !logo && !maskable, clip: { x: 0, y: 0, width: size, height: size } });
  await page.close();
  console.log('✔', name, logo ? '(logo của trung tâm)' : '(chữ Q tạm)');
}
await browser.close();
