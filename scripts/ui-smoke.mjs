// Duyệt giao diện bằng Chrome (playwright-core): đăng nhập từng vai trò, mở mọi trang trong menu, chụp ảnh,
// ghi lỗi console / lỗi mạng. Dùng:  UI_BASE=http://localhost:3100 UI_PASSWORD=... node scripts/ui-smoke.mjs
import { chromium } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';

const BASE = process.env.UI_BASE || 'http://localhost:3000';
const PASSWORD = process.env.UI_PASSWORD;
if (!PASSWORD) throw new Error('Đặt UI_PASSWORD (mật khẩu các tài khoản kiểm thử).');
const USERS = (process.env.UI_USERS || 'admin,gv1,sl1,hv_a').split(',');
const OUT = process.env.UI_OUT || 'docs/screenshots';
const VIEWPORTS = { desktop: { width: 1366, height: 800 }, mobile: { width: 390, height: 800 } };

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const report = [];

for (const username of USERS) {
  const ctx = await browser.newContext({ viewport: VIEWPORTS.desktop });
  const page = await ctx.newPage();
  const issues = [];
  let current = 'login';
  page.on('console', (m) => { if (m.type() === 'error') issues.push({ page: current, kind: 'console', text: m.text().slice(0, 300) }); });
  page.on('pageerror', (e) => issues.push({ page: current, kind: 'pageerror', text: String(e).slice(0, 300) }));
  page.on('response', (r) => { if (r.status() >= 400 && r.url().includes('/api/')) issues.push({ page: current, kind: 'http' + r.status(), text: r.request().method() + ' ' + r.url().replace(BASE, '') }); });

  await page.goto(BASE + '/login');
  await page.fill('input[autocomplete=username]', username);
  await page.fill('input[type=password]', PASSWORD);
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 }), page.click('button.dtlx-qldt-btn-primary')]);
  await page.waitForSelector('.dtlx-qldt-shell', { timeout: 15000 });

  const me = await (await ctx.request.get(BASE + '/api/auth/me')).json();
  const slugs = new Set(['dashboard']);
  for (const g of me.menu) for (const it of g.items) slugs.add(it.slug);
  for (const tabs of Object.values(me.tabs)) for (const t of tabs) for (const p of t.pages) slugs.add(p.slug);

  mkdirSync(`${OUT}/${username}`, { recursive: true });
  for (const slug of slugs) {
    current = slug;
    const before = issues.length;
    await page.goto(BASE + (slug === 'dashboard' ? '/' : '/' + slug));
    await page.waitForSelector('.dtlx-qldt-main', { timeout: 15000 }).catch(() => issues.push({ page: slug, kind: 'render', text: 'không thấy .dtlx-qldt-main' }));
    await page.waitForLoadState('networkidle').catch(() => {});
    const text = (await page.locator('.dtlx-qldt-main').innerText().catch(() => '')).trim();
    const placeholder = /Chưa chuyển sang bản mới/.test(text);
    await page.screenshot({ path: `${OUT}/${username}/${slug}.png`, fullPage: true });
    // mobile: kiểm tra tràn ngang
    await page.setViewportSize(VIEWPORTS.mobile);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (overflow > 4) issues.push({ page: slug, kind: 'mobile-overflow', text: `tràn ngang ${overflow}px ở 390px` });
    await page.screenshot({ path: `${OUT}/${username}/${slug}.mobile.png`, fullPage: true });
    await page.setViewportSize(VIEWPORTS.desktop);
    report.push({ user: username, slug, placeholder, chars: text.length, issues: issues.length - before });
  }
  // Tương tác menu
  current = 'menu';
  await page.goto(BASE + '/');
  await page.waitForSelector('.dtlx-qldt-shell');
  const trigger = page.locator('.dtlx-qldt-mega-trigger').first();
  if (await trigger.count()) {
    await trigger.click();
    if (!(await page.locator('.dtlx-qldt-mega-panel').first().isVisible())) issues.push({ page: 'menu', kind: 'menu', text: 'menu mega không mở trên desktop' });
  }
  await page.setViewportSize(VIEWPORTS.mobile);
  await page.reload(); await page.waitForSelector('.dtlx-qldt-shell');
  const box = await page.locator('.dtlx-qldt-sidebar').boundingBox();
  if (box && box.x + box.width > 1) issues.push({ page: 'menu', kind: 'mobile-menu', text: 'menu bên trái đang mở sẵn trên di động' });
  await page.click('.dtlx-qldt-menu-toggle');
  await page.waitForTimeout(400);
  const box2 = await page.locator('.dtlx-qldt-sidebar').boundingBox();
  if (!box2 || box2.x < -1) issues.push({ page: 'menu', kind: 'mobile-menu', text: 'nút ☰ không mở được menu' });
  await page.screenshot({ path: `${OUT}/${username}/menu-open.mobile.png` });
  report.push({ user: username, summary: true, issues });
  await ctx.close();
}
await browser.close();
writeFileSync(`${OUT}/report.json`, JSON.stringify(report, null, 2));
for (const r of report.filter((x) => x.summary)) { console.log(`\n== ${r.user}: ${r.issues.length} vấn đề`); for (const i of r.issues) console.log(`  [${i.kind}] ${i.page}: ${i.text}`); }
console.log('\nTrang placeholder:', report.filter((r) => r.placeholder).map((r) => `${r.user}/${r.slug}`).join(', ') || 'không');
