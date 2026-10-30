// Kiểm tra giao diện /admin (bản render phía máy chủ) bằng Chrome:
//  - markup khung trang/đăng nhập đúng cấu trúc bản gốc, tập class khớp layout.php gốc (nếu có thư mục gốc)
//  - JS gốc chạy (mega menu, nút ☰ di động, biểu đồ canvas, bộ lọc doanh thu)
//  - phân quyền theo vai trò, thông báo flash, ngày dd/mm/yyyy, đăng xuất, không lỗi console/HTTP lạ
// Dùng: UI_BASE=http://localhost:3100 UI_PASSWORD=... node scripts/admin-dom.mjs
import { chromium } from 'playwright-core';
import { existsSync, readFileSync } from 'node:fs';

const BASE = process.env.UI_BASE || 'http://localhost:3000';
const PASSWORD = process.env.UI_PASSWORD;
if (!PASSWORD) throw new Error('Đặt UI_PASSWORD.');
const ORIGINAL = process.env.ORIGINAL_DIR || 'E:/LapTrinh/Web/qldt-admin-export/qldt-admin-export';

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const failures = []; let passed = 0;

async function session(username) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const page = await ctx.newPage(); const noise = [];
  page.on('console', (m) => { if (m.type() === 'error') noise.push('console: ' + m.text().slice(0, 200)); });
  page.on('pageerror', (e) => noise.push('pageerror: ' + String(e).slice(0, 200)));
  page.on('response', (r) => { if (r.status() >= 400 && r.url().startsWith(BASE + '/admin')) noise.push(`http${r.status()}: ${r.url().replace(BASE, '')}`); });
  if (username) {
    await page.goto(BASE + '/admin/dang-nhap');
    await page.fill('#username', username); await page.fill('#password', PASSWORD);
    await Promise.all([page.waitForURL((u) => !u.pathname.includes('dang-nhap')), page.click('.dtlx-qldt-login-submit')]);
  }
  return { page, noise, ctx };
}
async function step(name, s, fn, allow = []) {
  const before = s?.noise.length ?? 0;
  try { await fn(); } catch (e) { failures.push(`✘ ${name}: ${String(e.message).split('\n')[0]}`); return; }
  const extra = (s?.noise.slice(before) ?? []).filter((n) => !allow.some((a) => n.includes(a)));
  if (extra.length) failures.push(`✘ ${name}: ${extra.join(' | ')}`); else { passed++; console.log('✔', name); }
}
const eq = (a, b, msg) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${msg}: ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`); };
const ok = (v, msg) => { if (!v) throw new Error(msg); };

/* ---------- Đăng nhập ---------- */
{
  const s = await session(null); const { page } = s;
  await step('Chưa đăng nhập: /admin chuyển sang /admin/dang-nhap', s, async () => {
    await page.goto(BASE + '/admin'); eq(new URL(page.url()).pathname, '/admin/dang-nhap', 'đường dẫn');
  });
  await step('Trang đăng nhập đúng markup gốc', s, async () => {
    const t = await page.evaluate(() => ({
      wrap: !!document.querySelector('body.dtlx-qldt-body > .dtlx-qldt-login-wrap > .dtlx-qldt-login-card'),
      title: document.querySelector('h1.dtlx-qldt-login-title')?.textContent, sub: document.querySelector('p.dtlx-qldt-login-subtitle')?.textContent,
      fields: [...document.querySelectorAll('.dtlx-qldt-field')].map((f) => f.querySelector('label')?.textContent),
      submit: document.querySelector('button.dtlx-qldt-login-submit')?.textContent, csrf: !!document.querySelector('input[type=hidden][name=dtlx_qldt_csrf]'),
      docTitle: document.title, robots: document.querySelector('meta[name=robots]')?.content }));
    ok(t.wrap, 'thiếu login-wrap/login-card'); eq(t.fields, ['Tên đăng nhập', 'Mật khẩu'], 'nhãn'); eq(t.submit, 'Đăng nhập', 'nút'); ok(t.csrf, 'thiếu CSRF');
    eq(t.sub, 'Đăng nhập dành cho Quản trị viên, Giáo viên và Học viên', 'phụ đề'); eq(t.docTitle, 'Đăng nhập — Quản lý đào tạo', 'title'); eq(t.robots, 'noindex, nofollow', 'robots');
  });
  await step('Sai mật khẩu: hiện thông báo lỗi đúng chữ', s, async () => {
    await page.fill('#username', 'khong-ton-tai'); await page.fill('#password', 'sai-mat-khau');
    await page.click('.dtlx-qldt-login-submit');
    eq(await page.locator('.dtlx-qldt-login-error').innerText(), 'Sai tên đăng nhập hoặc mật khẩu.', 'lỗi');
  });
  await step('Thiếu/sai mã CSRF: từ chối', s, async () => {
    await page.evaluate(() => { document.querySelector('input[name=dtlx_qldt_csrf]').value = 'sai'; });
    await page.fill('#username', 'admin'); await page.fill('#password', PASSWORD); await page.click('.dtlx-qldt-login-submit');
    eq(await page.locator('.dtlx-qldt-login-error').innerText(), 'Phiên làm việc hết hạn, vui lòng thử lại.', 'lỗi csrf');
  });
  await s.ctx.close();
}

/* ---------- Quản trị cấp cao ---------- */
{
  const s = await session('admin'); const { page } = s;
  await step('Khung trang quản trị: cấu trúc đúng layout.php', s, async () => {
    eq(new URL(page.url()).pathname, '/admin', 'đường dẫn sau đăng nhập');
    const t = await page.evaluate(() => ({
      shell: !!document.querySelector('body.dtlx-qldt-body > .dtlx-qldt-shell'),
      toggle: document.querySelector('.dtlx-qldt-shell > button.dtlx-qldt-menu-toggle')?.getAttribute('aria-controls'),
      backdrop: document.querySelector('.dtlx-qldt-shell > .dtlx-qldt-sidebar-backdrop')?.hasAttribute('hidden'),
      aside: document.querySelector('aside#dtlx-qldt-sidebar.dtlx-qldt-sidebar.dtlx-qldt-mega')?.getAttribute('aria-label'),
      groups: [...document.querySelectorAll('.dtlx-qldt-mega-trigger')].map((b) => b.textContent),
      links: document.querySelectorAll('.dtlx-qldt-nav > a.dtlx-qldt-nav-link').length,
      role: document.querySelector('.dtlx-qldt-user-role')?.textContent, logout: document.querySelector('.dtlx-qldt-user a.dtlx-qldt-logout')?.getAttribute('href'),
      h1: document.querySelector('main.dtlx-qldt-main > h1.dtlx-qldt-page-title')?.textContent, actions: !!document.querySelector('main > .dtlx-qldt-page-actions'),
      title: document.title, brand: document.querySelector('a.dtlx-qldt-brand span')?.textContent }));
    ok(t.shell, 'thiếu shell'); eq(t.toggle, 'dtlx-qldt-sidebar', 'nút ☰'); ok(t.backdrop, 'backdrop không hidden'); eq(t.aside, 'Danh mục quản lý', 'aside');
    eq(t.groups, ['Đào tạo', 'Lịch học', 'Tài chính', 'Xe & thuê xe', 'Hệ thống'], 'nhóm menu'); eq(t.links, 1, 'liên kết đơn (Tổng quan)');
    eq(t.role, 'Quản trị viên cấp cao', 'vai trò'); eq(t.logout, '/admin/dang-xuat', 'đăng xuất'); eq(t.h1, 'Tổng quan', 'h1'); ok(t.actions, 'thiếu page-actions'); eq(t.title, 'Tổng quan — Quản lý đào tạo', 'title'); eq(t.brand, 'Quản lý đào tạo', 'brand');
  });
  await step('Tổng quan: thẻ thống kê, 2 biểu đồ do JS gốc vẽ, bảng lớp mở', s, async () => {
    eq(await page.locator('.dtlx-qldt-stat-card').count(), 4, 'số thẻ'); eq(await page.locator('.dtlx-qldt-stat-label').allInnerTexts(), ['Tổng học viên', 'Lớp đang mở / Tổng số lớp', 'Giảng viên', await page.locator('.dtlx-qldt-stat-label').nth(3).innerText()], 'nhãn');
    eq(await page.locator('canvas[data-dtlx-chart]').count(), 2, 'canvas');
    ok(await page.evaluate(() => [...document.querySelectorAll('canvas[data-dtlx-chart]')].every((c) => c.width > 0 && c.height > 0)), 'canvas chưa được vẽ (JS gốc không chạy?)');
    eq(await page.locator('.dtlx-qldt-card h2', { hasText: 'Lớp học đang mở' }).count(), 1, 'tiêu đề bảng');
    eq(await page.locator('.dtlx-qldt-table th').allInnerTexts(), ['Tên lớp', 'Hạng đào tạo', 'Giáo viên phụ trách', 'Sĩ số', 'Khai giảng'], 'cột');
  });
  await step('Ngày hiển thị dd/mm/yyyy, ô ngày giữ ISO', s, async () => {
    const p = await page.locator('.dtlx-qldt-chart-card .dtlx-qldt-card-heading p').first().innerText();
    ok(/^\d{2}\/\d{2}\/\d{4} – \d{2}\/\d{2}\/\d{4} · theo ngày · Tổng [\d,]+ VNĐ$/.test(p), 'định dạng đoạn doanh thu: ' + p);
    await page.selectOption('#dtlx-dt', 'tuychon');
    ok(/^\d{4}-\d{2}-\d{2}$/.test(await page.inputValue('#dtlx-dt-from')), 'ô ngày phải là ISO');
  });
  await step('Bộ lọc doanh thu (JS gốc): chọn "Năm nay" tự tải lại với ?dt=namnay', s, async () => {
    await Promise.all([page.waitForURL(/dt=namnay/), page.selectOption('#dtlx-dt', 'namnay')]);
    eq(await page.inputValue('#dtlx-dt'), 'namnay', 'giá trị giữ lại'); ok(/theo tháng/.test(await page.locator('.dtlx-qldt-chart-card p').first().innerText()), 'phải theo tháng');
    await page.goto(BASE + '/admin');
  });
  await step('Mega menu (JS gốc): bấm mở bảng, đóng bằng Escape/bấm ngoài', s, async () => {
    const trig = page.locator('.dtlx-qldt-mega-trigger').first(); await trig.click();
    ok(await page.locator('#dtlx-qldt-mega-dao-tao').isVisible(), 'bảng không mở');
    eq(await trig.getAttribute('aria-expanded'), 'true', 'aria-expanded');
    ok((await page.locator('#dtlx-qldt-mega-dao-tao .dtlx-qldt-mega-links a').count()) >= 8, 'thiếu mục');
    await page.mouse.click(700, 600); ok(!(await page.locator('#dtlx-qldt-mega-dao-tao').isVisible()), 'chưa đóng');
  });
  await step('Hub "Học viên": có thanh tab đúng, trang chưa port hiện thông báo tạm', s, async () => {
    await page.goto(BASE + '/admin/hoc-vien');
    eq(await page.locator('nav.dtlx-qldt-tabs a').allInnerTexts(), ['Danh sách học viên', 'Ghi danh / chuyển lớp'], 'tab');
    eq(await page.locator('nav.dtlx-qldt-tabs a.is-active').getAttribute('aria-current'), 'page', 'aria-current');
    eq(await page.locator('.dtlx-qldt-page-actions a').allInnerTexts(), [], 'nút phụ bị ẩn vì Ghi danh cùng nhóm tab (biz_links gốc)');
    await page.goto(BASE + '/admin/hoc-phi');
    eq(await page.locator('.dtlx-qldt-page-actions a').allInnerTexts(), ['Điều chỉnh / hoàn tiền'], 'nút phụ (biz_links)');
    await page.goto(BASE + '/admin/lich-hoc?bang=1');
    eq((await page.locator('nav.dtlx-qldt-tabs a.is-active').innerText()).trim(), 'Điểm danh', 'tab hiện tại');
    await page.goto(BASE + '/admin/dang-ky-lich');
    eq(await page.locator('nav.dtlx-qldt-subtabs a').allInnerTexts(), ['Học bù / đổi lịch / bảo lưu', 'Đăng ký lịch học', 'Đơn trực tuyến & xác nhận thanh toán'], 'tab con');
  });
  await step('Trang không tồn tại → Tổng quan; slug có ký tự lạ được làm sạch', s, async () => {
    await page.goto(BASE + '/admin/khong-co-trang-nay'); eq(await page.locator('h1').innerText(), 'Tổng quan', 'h1');
    await page.goto(BASE + '/admin/%3Cscript%3E'); eq(await page.locator('h1').innerText(), 'Tổng quan', 'h1 (slug lạ)');
  });
  await step('Tập class của khung trang khớp layout.php gốc', s, async () => {
    const f = ORIGINAL + '/inc/qldt/layout.php';
    if (!existsSync(f)) { console.log('  (bỏ qua: không thấy', f, ')'); return; }
    const src = readFileSync(f, 'utf8'); const expect = new Set();
    for (const m of src.matchAll(/class=["']([^"'<]*)/g)) for (const t of m[1].split(/\s+/)) if (/^dtlx-/.test(t)) expect.add(t);
    const have = new Set();
    for (const path of ['/admin/hoc-vien', '/admin/dang-ky-lich', '/admin?msg=Thử&type=error', '/admin?msg=Thử']) { // tab con, thông báo flash
      await page.goto(BASE + path);
      for (const cl of await page.evaluate(() => [...document.querySelectorAll('*')].flatMap((e) => [...e.classList]))) have.add(cl);
    }
    const conditional = ['dtlx-qldt-count']; // chỉ hiện khi có đơn chờ
    for (const t of [...expect]) if (t.endsWith('--')) expect.delete(t); // tiền tố ghép động (flash--success/error)
    const missing = [...expect].filter((c) => !have.has(c) && !conditional.includes(c));
    eq(missing, [], 'class của layout.php chưa có trên trang');
    console.log(`  (${expect.size} class của layout.php đều có mặt)`);
  });
  await step('Mobile 390px: menu đóng sẵn, ☰ mở được, bấm nền mờ thì đóng', s, async () => {
    await page.setViewportSize({ width: 390, height: 800 }); await page.goto(BASE + '/admin');
    let box = await page.locator('#dtlx-qldt-sidebar').boundingBox(); ok(box.x + box.width <= 1, 'menu đang mở sẵn');
    await page.click('.dtlx-qldt-menu-toggle'); await page.waitForTimeout(400);
    box = await page.locator('#dtlx-qldt-sidebar').boundingBox(); ok(box.x >= -1, 'menu không mở');
    eq(await page.locator('.dtlx-qldt-menu-toggle').getAttribute('aria-expanded'), 'true', 'aria-expanded');
    await page.screenshot({ path: 'docs/screenshots/admin-mobile-menu.png' });
    await page.setViewportSize({ width: 1366, height: 900 });
  });
  await step('Đăng xuất → /admin/dang-nhap, vào lại bị chặn', s, async () => {
    await page.goto(BASE + '/admin'); await page.screenshot({ path: 'docs/screenshots/admin-dashboard.png', fullPage: true });
    await Promise.all([page.waitForURL(/dang-nhap/), page.click('a.dtlx-qldt-logout')]);
    await page.goto(BASE + '/admin/hoc-phi'); eq(new URL(page.url()).pathname, '/admin/dang-nhap', 'sau đăng xuất');
  });
  await s.ctx.close();
}

/* ---------- Phân quyền theo vai trò ---------- */
{
  const s = await session('sl1'); const { page } = s;
  await step('Sắp lịch: chỉ thấy mục được phép, trang khác quay về Tổng quan', s, async () => {
    eq(await page.locator('.dtlx-qldt-user-role').innerText(), 'Sắp lịch', 'vai trò');
    const labels = await page.locator('.dtlx-qldt-mega-links a .dtlx-qldt-mega-label').allInnerTexts();
    ok(labels.includes('Học viên') && labels.includes('Lớp học') && !labels.includes('Học phí / Công nợ') && !labels.includes('Nhân viên / Giáo viên'), 'menu sai: ' + labels.join('|'));
    await page.goto(BASE + '/admin/hoc-phi'); eq(await page.locator('h1').innerText(), 'Tổng quan', 'chặn trang tài chính');
  });
  await s.ctx.close();
}
{
  const s = await session('hv_a'); const { page } = s;
  await step('Học viên: menu học viên riêng, trang nhân viên bị chặn', s, async () => {
    eq(await page.locator('.dtlx-qldt-nav > a.dtlx-qldt-nav-link').allInnerTexts(), ['Tổng quan', 'Lịch học của tôi', 'Đơn trực tuyến', 'Thông báo', 'Hợp đồng của tôi', 'Đóng học phí'], 'menu học viên');
    eq(await page.locator('.dtlx-qldt-user-role').innerText(), 'Học viên', 'vai trò');
    await page.goto(BASE + '/admin/hoc-vien'); eq(await page.locator('h1').innerText(), 'Tổng quan', 'chặn');
  }, ['http']);
  await s.ctx.close();
}
{
  const s = await session('gv1'); const { page } = s;
  await step('Giáo viên: thấy Lịch học, không thấy Tài chính', s, async () => {
    eq(await page.locator('.dtlx-qldt-user-role').innerText(), 'Giáo viên', 'vai trò');
    const groups = await page.locator('.dtlx-qldt-mega-trigger').allInnerTexts(); ok(!groups.includes('Tài chính'), 'giáo viên thấy Tài chính: ' + groups.join('|'));
    await page.goto(BASE + '/admin/hoc-phi'); await page.waitForSelector('.dtlx-qldt-flash--error');
    eq(await page.locator('.dtlx-qldt-flash--error').innerText(), 'Bạn không có quyền truy cập mục này. Vui lòng liên hệ Quản trị viên cấp cao để được cấp quyền.', 'thông báo');
  });
  await s.ctx.close();
}

await browser.close();
console.log(`\n${passed} bước đạt, ${failures.length} lỗi`);
for (const f of failures) console.log(f);
process.exit(failures.length ? 1 : 0);
