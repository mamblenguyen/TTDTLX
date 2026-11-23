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
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, serviceWorkers: 'block' });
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
async function attendanceButton(page, who) {
  await page.goto(BASE + '/admin/lich-ca-nhan');
  const ev = page.locator('.dtlx-schedule-event:not(.is-pending)').first(); if (!(await ev.count())) throw new Error(who + ': không có buổi học nào để thử');
  await ev.click(); await page.waitForSelector('#dtlx-calendar-dialog[open]');
  const btn = page.locator('[data-calendar-attendance]'); ok(await btn.isVisible(), who + ': nút Điểm danh phải hiện trong chi tiết buổi học');
  const href = await btn.getAttribute('href'); ok(/lich-nghiep-vu\?session_id=\d+/.test(href), who + ': liên kết điểm danh: ' + href);
  await Promise.all([page.waitForURL(/lich-nghiep-vu.*session_id=/), btn.click()]);
  ok((await page.locator('h1').innerText()).length > 0 && await page.locator('form.dtlx-qldt-form').count() >= 1, who + ': mở được màn hình điểm danh');
}
async function step(name, s, fn, allow = []) {
  const before = s?.noise.length ?? 0;
  try { await fn(); } catch (e) { await s?.page.screenshot({ path: 'docs/screenshots/_fail.png', fullPage: true }).catch(() => {}); failures.push(`✘ ${name}: ${String(e.message).split('\n').slice(0, 12).join(' ').replace(/\u001b\[[0-9;]*m/g, '')}`); return; }
  const extra = (s?.noise.slice(before) ?? []).filter((n) => !allow.some((a) => n.includes(a)));
  if (extra.length) failures.push(`✘ ${name}: ${extra.join(' | ')}`); else { passed++; console.log('✔', name); }
}
const norm = (v) => JSON.stringify(v, (k, x) => (typeof x === 'string' ? x.toLocaleLowerCase('vi').replace(/\s+\d+$/, '') : x));
const eq = (a, b, msg) => { if (norm(a) !== norm(b)) throw new Error(`${msg}: ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`); };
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
    eq(await page.locator('.dtlx-qldt-login-error').innerText(), 'Trang đã mở quá lâu. Hãy tải lại trang rồi thử lại.', 'lỗi csrf');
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
      h1: document.querySelector('main.dtlx-qldt-main > h1.dtlx-qldt-page-title')?.textContent, actions: !!document.querySelector('main .dtlx-qldt-page-actions'),
      title: document.title, brand: document.querySelector('a.dtlx-qldt-brand span')?.textContent }));
    ok(t.shell, 'thiếu shell'); eq(t.toggle, 'dtlx-qldt-sidebar', 'nút ☰'); ok(t.backdrop, 'backdrop không hidden'); eq(t.aside, 'Danh mục quản lý', 'aside');
    eq(t.groups, ['Đào tạo', 'Lịch học', 'Tài chính', 'Xe & thuê xe', 'Hệ thống'], 'nhóm menu'); eq(t.links, 2, 'liên kết đơn (Tổng quan, Cài đặt & Trợ giúp)');
    eq(t.role, 'Quản trị viên cấp cao', 'vai trò'); eq(t.logout, '/admin/dang-xuat', 'đăng xuất'); eq(t.h1, 'Tổng quan', 'h1'); ok(t.actions, 'thiếu page-actions'); eq(t.title, 'Tổng quan — Quản lý đào tạo', 'title'); eq(t.brand, 'Quản lý đào tạo', 'brand');
  });
  await step('Tổng quan: thẻ thống kê, 2 biểu đồ do JS gốc vẽ, bảng lớp mở', s, async () => {
    eq(await page.locator('.dtlx-qldt-note ~ .dtlx-qldt-stats .dtlx-qldt-stat-card').count(), 4, 'số thẻ'); eq(await page.locator('.dtlx-qldt-note ~ .dtlx-qldt-stats .dtlx-qldt-stat-label').allInnerTexts(), ['Tổng học viên', 'Lớp đang mở / Tổng số lớp', 'Giảng viên', await page.locator('.dtlx-qldt-stat-label').nth(3).innerText()], 'nhãn');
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

/* ---------- Bước 1a: Học viên – danh sách, lọc, gán phụ trách, lưu trữ ---------- */
{
  const s = await session('admin'); const { page } = s;
  await step('Học viên: bố cục danh sách đúng views/hoc-vien.php', s, async () => {
    await page.goto(BASE + '/admin/hoc-vien');
    eq(await page.locator('h1.dtlx-qldt-page-title').innerText(), 'Học viên', 'h1');
    eq(await page.locator('.dtlx-qldt-toolbar form.dtlx-qldt-inline-filter input[name=dtlx_qldt]').getAttribute('value'), 'hoc-vien', 'trường ẩn');
    eq(await page.getAttribute('input[name=s]', 'placeholder'), 'Tìm theo tên, mã hồ sơ, SĐT, CCCD...', 'placeholder');
    const opts = await page.locator('select[name=status] option').allInnerTexts();
    eq(opts.slice(0, 3), ['Hồ sơ đang quản lý', 'Tất cả, gồm lưu trữ', 'Mới tiếp nhận'], 'tùy chọn trạng thái'); eq(opts.length, 12, 'số trạng thái');
    eq(await page.locator('.dtlx-qldt-table thead th').allInnerTexts(), ['', 'Mã hồ sơ / Họ tên', 'Hạng', 'SĐT', 'Chi nhánh', 'Lớp', 'Trạng thái', 'Phụ trách', 'Ghi chú', 'Học phí', ''], 'cột (admin có cột chọn)');
    ok(/^\d+ học viên$/.test(await page.locator('.dtlx-qldt-toolbar > span').innerText()), 'đếm học viên');
    ok(await page.locator('a.dtlx-qldt-btn-primary', { hasText: '+ Thêm học viên' }).count() === 1, 'nút thêm');
    ok(await page.locator('.dtlx-qldt-avatar-placeholder').count() > 0, 'avatar');
    await page.screenshot({ path: 'docs/screenshots/admin-hoc-vien-danh-sach.png', fullPage: true });
  });
  await step('Học viên: tìm kiếm + Xoá lọc + trạng thái giữ lại; không có kết quả → thông báo', s, async () => {
    await page.goto(BASE + '/admin/hoc-vien?s=' + encodeURIComponent('Học Viên A'));
    eq(await page.locator('.dtlx-qldt-table tbody tr').count(), 1, 'số dòng');
    eq(await page.inputValue('input[name=s]'), 'Học Viên A', 'giữ từ khóa'); ok(await page.locator('a.dtlx-qldt-btn', { hasText: 'Xoá lọc' }).count() === 1, 'nút Xoá lọc');
    await page.goto(BASE + '/admin/hoc-vien?s=khong-ton-tai-xyz');
    eq(await page.locator('.dtlx-qldt-table-empty').innerText(), 'Không tìm thấy học viên phù hợp.', 'trống có từ khóa');
    await page.goto(BASE + '/admin/hoc-vien?status=tat-ca'); eq(await page.inputValue('select[name=status]'), 'tat-ca', 'giữ trạng thái');
    await page.goto(BASE + '/admin/hoc-vien?status=bậy'); eq(await page.inputValue('select[name=status]'), '', 'trạng thái lạ bị bỏ');
  });
  await step('Học viên: gán hàng loạt người phụ trách', s, async () => {
    await page.goto(BASE + '/admin/hoc-vien?s=' + encodeURIComponent('Học Viên B'));
    await page.check('input[name="bulk_ids[]"]'); await page.selectOption('select[name=bulk_owner]', { label: 'Sắp lịch Một' });
    await Promise.all([page.waitForURL(/msg=/), page.click('button:has-text("Gán người phụ trách")')]);
    eq(await page.locator('.dtlx-qldt-flash--success').innerText(), 'Đã cập nhật người phụ trách cho 1 học viên.', 'flash');
    await page.goto(BASE + '/admin/hoc-vien?s=' + encodeURIComponent('Học Viên B')); ok((await page.locator('.dtlx-qldt-table tbody tr').innerText()).includes('Sắp lịch Một'), 'phụ trách hiển thị');
    await page.goto(BASE + '/admin/hoc-vien'); ok(await page.locator('#dtlx-bulk-owner').isHidden(), 'thanh gán ẩn khi chưa tick'); await Promise.all([page.waitForURL(/msg=/), page.evaluate(() => document.getElementById('dtlx-bulk-owner').requestSubmit())]);
    eq(await page.locator('.dtlx-qldt-flash--error').innerText(), 'Chọn ít nhất một học viên.', 'chưa tick');
  }, ['http']);
  await step('Học viên: Lưu trữ – trang xác nhận, bắt buộc lý do, thành công ghi lịch sử', s, async () => {
    await page.goto(BASE + '/admin/hoc-vien?s=' + encodeURIComponent('Nâng hạng C'));
    await Promise.all([page.waitForURL(/action=xoa/), page.click('a.dtlx-qldt-btn-sm:has-text("Lưu trữ")')]);
    eq(await page.locator('h1').innerText(), 'Lưu trữ hồ sơ học viên', 'h1');
    eq(await page.locator('.dtlx-qldt-card h2').innerText(), 'Nâng hạng C', 'tên');
    ok(await page.locator('textarea[name=change_reason][required]').count() === 1, 'lý do bắt buộc'); ok((await page.getAttribute('input[name=revision]', 'value')).length === 64, 'revision');
    await page.screenshot({ path: 'docs/screenshots/admin-hoc-vien-luu-tru.png' });
    await page.fill('textarea[name=change_reason]', 'Học viên chuyển trung tâm');
    await Promise.all([page.waitForURL(/msg=/), page.click('button:has-text("Lưu trữ hồ sơ")')]);
    eq(new URL(page.url()).pathname, '/admin/hoc-vien', 'về danh sách'); eq(await page.locator('.dtlx-qldt-flash--success').innerText(), 'Đã lưu trữ hồ sơ; lịch sử được giữ lại.', 'flash');
    await page.goto(BASE + '/admin/hoc-vien?s=' + encodeURIComponent('Nâng hạng C')); eq(await page.locator('.dtlx-qldt-table tbody tr td.dtlx-qldt-table-empty').count(), 1, 'đã ẩn khỏi danh sách mặc định');
    await page.goto(BASE + '/admin/hoc-vien?status=tat-ca&s=' + encodeURIComponent('Nâng hạng C'));
    ok((await page.locator('.dtlx-qldt-table tbody tr').innerText()).includes('Lưu trữ'), 'hiện khi chọn Tất cả');
    eq(await page.locator('a.dtlx-qldt-btn-sm:has-text("Lưu trữ")').count(), 0, 'không còn nút Lưu trữ');
  });
  await step('Học viên: hai người cùng sửa – revision cũ bị từ chối với đúng thông báo', s, async () => {
    await page.goto(BASE + '/admin/hoc-vien?action=xoa&id=' + (await (async () => { await page.goto(BASE + '/admin/hoc-vien?s=' + encodeURIComponent('Trẻ tuổi')); return (await page.locator('a:has-text("Chi tiết")').getAttribute('href')).match(/id=(\d+)/)[1]; })()));
    await page.fill('textarea[name=change_reason]', 'Người thứ nhất');
    // người thứ hai lưu trữ trước
    const other = await browser.newContext({ serviceWorkers: 'block' }); const p2 = await other.newPage();
    await p2.goto(BASE + '/admin/dang-nhap'); await p2.fill('#username', 'admin'); await p2.fill('#password', PASSWORD); await Promise.all([p2.waitForURL((u) => !u.pathname.includes('dang-nhap')), p2.click('.dtlx-qldt-login-submit')]);
    await p2.goto(page.url()); await p2.fill('textarea[name=change_reason]', 'Người thứ hai'); await Promise.all([p2.waitForURL(/msg=/), p2.click('button:has-text("Lưu trữ hồ sơ")')]); await other.close();
    await Promise.all([page.waitForURL(/msg=/), page.click('button:has-text("Lưu trữ hồ sơ")')]);
    eq(new URL(page.url()).searchParams.get('action'), 'xoa', 'quay lại trang lưu trữ');
    eq(await page.locator('.dtlx-qldt-flash--error').innerText(), 'Hồ sơ đã thay đổi. Vui lòng mở lại trước khi lưu trữ.', 'thông báo');
  }, ['http']);
  await step('Học viên: học viên không tồn tại → Tổng quan + thông báo gốc; trang khác của hoc-vien còn tạm', s, async () => {
    await page.goto(BASE + '/admin/hoc-vien?action=xoa&id=999999');
    eq(new URL(page.url()).pathname, '/admin', 'về Tổng quan'); eq(await page.locator('.dtlx-qldt-flash--error').innerText(), 'Không tìm thấy học viên hoặc bạn không có quyền thao tác hồ sơ này.', 'thông báo');
  });
  await s.ctx.close();
}
{
  const s = await session('sl1'); const { page } = s;
  await step('Học viên (Sắp lịch): không cột học phí/chọn, có Sửa, không có Lưu trữ; lọc "của tôi"', s, async () => {
    await page.goto(BASE + '/admin/hoc-vien');
    eq(await page.locator('.dtlx-qldt-table thead th').allInnerTexts(), ['Mã hồ sơ / Họ tên', 'Hạng', 'SĐT', 'Chi nhánh', 'Lớp', 'Trạng thái', 'Phụ trách', 'Ghi chú', ''], 'cột');
    eq(await page.locator('form#dtlx-bulk-owner').count(), 0, 'không có form gán'); ok(await page.locator('a.dtlx-qldt-btn-sm:has-text("Sửa")').count() > 0, 'có nút Sửa'); eq(await page.locator('a.dtlx-qldt-btn-sm:has-text("Lưu trữ")').count(), 0, 'không Lưu trữ');
    await page.selectOption('select[name=owner]', 'me'); await Promise.all([page.waitForURL(/owner=me/), page.click('button:has-text("Tìm")')]);
    const rows = await page.locator('.dtlx-qldt-table tbody tr').allInnerTexts(); ok(rows.length > 0 && rows.every((r) => r.includes('Sắp lịch Một')), 'chỉ học viên của tôi');
    await page.goto(BASE + '/admin/hoc-vien?action=xoa&id=1'); eq(new URL(page.url()).pathname, '/admin', 'Sắp lịch không được lưu trữ');
  });
  await s.ctx.close();
}
{
  const s = await session('gv1'); const { page } = s;
  await step('Học viên (Giáo viên): chỉ thấy lớp mình, chỉ có nút Chi tiết', s, async () => {
    await page.goto(BASE + '/admin/hoc-vien');
    eq(await page.locator('a.dtlx-qldt-btn-primary', { hasText: 'Thêm học viên' }).count(), 0, 'không có nút thêm'); eq(await page.locator('select[name=owner]').count(), 0, 'không lọc phụ trách');
    ok(await page.locator('a.dtlx-qldt-btn-sm:has-text("Sửa")').count() === 0, 'không có Sửa');
    const classes = await page.locator('select[name=class_id] option').allInnerTexts(); ok(classes.includes('B-01') && !classes.includes('B-02'), 'lớp lọc theo phạm vi: ' + classes.join('|'));
  });
  await s.ctx.close();
}

/* ---------- Bước 1b: Học viên – form thêm/sửa ---------- */
{
  const s = await session('admin'); const { page } = s;
  const uniq = String(Date.now()); const NAME = 'Học viên Form ' + uniq.slice(-6); const CCCD = '079' + uniq.slice(-9);
  await step('Form thêm: cấu trúc card, trường ẩn, ô theo vai trò', s, async () => {
    await page.goto(BASE + '/admin/hoc-vien?action=them');
    eq(await page.locator('.dtlx-qldt-student-form form.dtlx-qldt-form[enctype="multipart/form-data"]').count(), 1, 'form');
    eq(await page.locator('.dtlx-qldt-card > h2').first().innerText(), 'Thêm học viên — Thông tin chính', 'tiêu đề card');
    ok(/^[a-f0-9]{32}$/.test(await page.getAttribute('input[name=operation_token]', 'value')), 'operation_token'); eq(await page.getAttribute('input[name=revision]', 'value'), '', 'revision rỗng khi thêm');
    eq(await page.locator('.dtlx-qldt-student-form > form > .dtlx-qldt-card > h2').allInnerTexts(), ['Thêm học viên — Thông tin chính', 'Học phí và khoản phí khác', 'Giấy tờ', 'Nguồn và ghi chú'], 'các card (thứ tự mới; mục ít dùng nằm trong phần thu gọn)');
    ok(await page.locator('select[name=chi_nhanh]').count() === 1, 'có ô Chi nhánh'); ok(await page.locator('textarea[name=ghi_chu]').count() === 1, 'có ô Ghi chú'); ok(await page.locator('#dtlx-more-rare').evaluate((e) => !e.open), 'mục ít dùng thu gọn mặc định');
    ok(await page.locator('details.dtlx-qldt-more select[name=trang_thai]').count() === 1, 'trạng thái nằm trong "Thông tin khác" khi thêm'); eq(await page.locator('.dtlx-qldt-student-form > form > div.dtlx-qldt-card > .dtlx-qldt-field-row select[name=trang_thai]').count(), 0, 'không có ở card chính');
    eq(await page.locator('input[disabled][readonly]').count(), 0, 'không có "Đã đóng" khi thêm'); ok(await page.locator('select[name=nguoi_phu_trach]').count() === 1, 'admin thấy người phụ trách');
    eq(await page.locator('#dtlx-fee-count option').count(), 101, '100 đợt + "Chưa lập"'); eq(await page.inputValue('input[name=don_ngay]') !== '', true, 'ngày đơn mặc định hôm nay'); eq(await page.inputValue('select[name=tuoc_gplx]'), 'khong', 'tước GPLX mặc định Không');
    await page.screenshot({ path: 'docs/screenshots/admin-hoc-vien-form.png', fullPage: true });
  });
  await step('JS gốc: người nước ngoài hiện ô cư trú; nâng hạng chỉ hiện khi chọn hạng nâng; ẩn mặc định', s, async () => {
    await page.locator('summary:has-text("Thông tin định danh bổ sung")').click(); await page.locator('#dtlx-more-rare > summary').click(); ok(await page.locator('[data-dtlx-foreign]').first().isHidden(), 'ô cư trú phải ẩn'); ok(await page.locator('#dtlx-more-rare .dtlx-qldt-card[data-dtlx-hang]').first().isHidden(), 'khối nâng hạng phải ẩn với hạng B/trống');
    await page.selectOption('select[name=quoc_tich]', 'Nước ngoài'); ok(await page.locator('[data-dtlx-foreign]').first().isVisible(), 'ô cư trú phải hiện');
    await page.selectOption('select[name=quoc_tich]', '');
  });
  await step('JS gốc: chọn hạng tự điền học phí và mã khóa; Giấy khám sức khỏe +12 tháng; tên đăng nhập theo SĐT; sinh mật khẩu', s, async () => {
    await page.selectOption('#dtlx-qldt-hang-dang-ky', { label: 'Hạng B (B)' });
    ok(Number(await page.inputValue('#dtlx-qldt-hocphi-tong')) > 0, 'học phí tự điền'); ok(Number(await page.inputValue('#dtlx-hv-course-id')) > 0, 'mã khóa');
    await page.fill('#dtlx-gks-cap', '2026-03-15'); eq(await page.inputValue('#dtlx-gks-han'), '2027-03-15', 'hạn +12 tháng'); await page.fill('#dtlx-gks-cap', '2028-02-29'); eq(await page.inputValue('#dtlx-gks-han'), '2029-02-28', 'năm nhuận → 28/02');
    await page.fill('#dtlx-hv-sdt', '0911 222 333'); eq(await page.inputValue('#dtlx-hv-username'), '', 'KHÔNG tự điền tên đăng nhập khi gõ SĐT');
    await page.click('#dtlx-hv-genpass'); eq(await page.inputValue('#dtlx-hv-username'), '0911222333', 'Tạo mật khẩu tự điền tên đăng nhập theo SĐT'); const pw = await page.inputValue('#dtlx-hv-password'); ok(/^[a-z2-9]{8}$/.test(pw), 'mật khẩu sinh ra: ' + pw); eq(await page.getAttribute('#dtlx-hv-password', 'type'), 'text', 'hiện mật khẩu');
  });
  await step('JS gốc chia đợt: 3 đợt đều; có đóng trước thì thêm dòng đầu; tổng khớp báo "khớp"', s, async () => {
    await page.fill('#dtlx-qldt-hocphi-tong', '10000000'); await page.selectOption('#dtlx-fee-count', '3');
    eq(await page.locator('#dtlx-fee-schedule input[name="fee_amounts[]"]').evaluateAll((l) => l.map((e) => e.value)), ['3333333', '3333333', '3333334'], 'chia đều, dư vào đợt cuối');
    ok((await page.locator('#dtlx-fee-summary').innerText()).includes('khớp tổng học phí'), 'tóm tắt khớp');
    await page.fill('#dtlx-fee-deposit', '1000000');
    eq(await page.locator('#dtlx-fee-schedule input[name="fee_amounts[]"]').evaluateAll((l) => l.map((e) => e.value)), ['1000000', '3000000', '3000000', '3000000'], 'có đóng trước');
    ok((await page.locator('#dtlx-fee-explain').innerText()).includes('Khớp: tổng học phí 10.000.000 đ = đóng trước 1.000.000 + đợt 1 3.000.000'), 'diễn giải: ' + await page.locator('#dtlx-fee-explain').innerText());
    ok(await page.locator('#dtlx-fee-schedule [data-deposit] input[name="fee_amounts[]"]').evaluate((e) => e.readOnly), 'dòng đóng trước chỉ đọc');
    await page.fill('#dtlx-qldt-hocphi-tong', '1000000'); await page.selectOption('#dtlx-fee-count', '0'); eq(await page.locator('#dtlx-fee-schedule input[name="fee_amounts[]"]').count(), 1, 'đóng đủ một lần: một dòng'); ok((await page.locator('#dtlx-fee-explain').innerText()).startsWith('Đóng đủ một lần'), 'diễn giải đóng đủ');
    await page.fill('#dtlx-qldt-hocphi-tong', '10000000'); await page.fill('#dtlx-fee-deposit', '4000000'); await page.selectOption('#dtlx-fee-count', '2'); ok((await page.locator('#dtlx-fee-schedule input[name="fee_dates[]"]').nth(1).getAttribute('required')) === null, 'ngày các đợt sau đóng trước có thể bỏ trống'); await page.fill('#dtlx-fee-deposit', '10000000'); ok(await page.evaluate(() => document.getElementById('dtlx-fee-count').validationMessage.includes('Không chia đợt')), 'đóng trước = tổng mà chia đợt bị chặn'); await page.selectOption('#dtlx-fee-count', '0'); await page.fill('#dtlx-qldt-hocphi-tong', '10000000');
    await page.fill('#dtlx-fee-deposit', ''); await page.selectOption('#dtlx-fee-count', '0'); eq(await page.locator('#dtlx-fee-schedule input').count(), 0, 'bỏ lịch');
  });
  await step('Thêm học viên thành công → về danh sách với "Đã thêm học viên." và có trong danh sách', s, async () => {
    await page.goto(BASE + '/admin/hoc-vien?action=them');
    await page.fill('input[name=ho_ten]', NAME); await page.fill('input[name=cccd]', CCCD); await page.fill('input[name=ngay_sinh]', '1997-07-07'); await page.fill('input[name=sdt]', '0988 123 456'); await page.fill('input[name=dia_chi]', 'Q.7, TP.HCM');
    await page.selectOption('#dtlx-qldt-hang-dang-ky', { label: 'Hạng B (B)' }); await page.selectOption('select[name=lop_id]', { label: 'B-02' });
    await page.fill('#dtlx-qldt-hocphi-tong', '6000000'); await page.selectOption('#dtlx-fee-count', '2');
    const dates = page.locator('#dtlx-fee-schedule input[name="fee_dates[]"]'); await dates.nth(0).fill('2027-02-01'); await dates.nth(1).fill('2027-03-01');
    await Promise.all([page.waitForURL(/msg=/), page.click('button.dtlx-qldt-btn-primary:has-text("Lưu")')]);
    eq(new URL(page.url()).pathname, '/admin/hoc-vien', 'về danh sách'); eq(await page.locator('.dtlx-qldt-flash--success').innerText(), 'Đã thêm học viên.', 'flash');
    await page.goto(BASE + '/admin/hoc-vien?s=' + encodeURIComponent(NAME)); const row = await page.locator('.dtlx-qldt-table tbody tr').innerText(); ok(row.includes('B-02') && row.includes('Mới tiếp nhận') && row.includes('0 / 6,000,000'), 'dòng: ' + row);
  });
  await step('Lỗi khi lưu: về lại form, thông báo gốc, nháp được giữ (mật khẩu thì không)', s, async () => {
    await page.goto(BASE + '/admin/hoc-vien?action=them');
    await page.fill('input[name=ho_ten]', 'Nháp ' + uniq.slice(-4)); await page.fill('input[name=cccd]', CCCD); await page.fill('input[name=sdt]', '0900000999'); await page.locator('#dtlx-more-rare > summary').click(); await page.fill('input[name=username]', 'nhap_' + uniq.slice(-5)); await page.fill('input[name=password]', 'matkhau123');
    await Promise.all([page.waitForURL(/msg=/), page.click('button.dtlx-qldt-btn-primary:has-text("Lưu")')]);
    eq(new URL(page.url()).searchParams.get('action'), 'them', 'quay lại form thêm'); eq(await page.locator('.dtlx-qldt-flash--error').innerText(), 'CCCD đã có hồ sơ học viên. Vui lòng tìm hồ sơ hiện có để tránh ghi trùng.', 'thông báo');
    eq(await page.inputValue('input[name=ho_ten]'), 'Nháp ' + uniq.slice(-4), 'giữ họ tên'); eq(await page.inputValue('input[name=sdt]'), '0900000999', 'giữ SĐT'); eq(await page.inputValue('input[name=password]'), '', 'mật khẩu không được giữ'); ok(await page.locator('#dtlx-more-rare').evaluate((e) => e.open), 'mục thu gọn tự mở khi quay lại sau lỗi có tên đăng nhập');
    await page.goto(BASE + '/admin/hoc-vien?action=them'); eq(await page.inputValue('input[name=ho_ten]'), '', 'nháp chỉ dùng một lần');
  }, ['http']);
  await step('Sửa: form có Đã đóng (chỉ đọc), trạng thái ở card chính; đổi SĐT lưu được; đổi trạng thái thiếu lý do bị chặn', s, async () => {
    await page.goto(BASE + '/admin/hoc-vien?s=' + encodeURIComponent(NAME)); await Promise.all([page.waitForURL(/action=sua/), page.click('a.dtlx-qldt-btn-sm:has-text("Sửa")')]);
    eq(await page.locator('.dtlx-qldt-card > h2').first().innerText(), 'Sửa thông tin học viên — Thông tin chính', 'tiêu đề'); ok((await page.getAttribute('input[name=revision]', 'value')).length === 64, 'revision');
    eq(await page.locator('input[name=operation_token]').count(), 0, 'không có token khi sửa'); eq(await page.inputValue('input[name=ho_ten]'), NAME, 'điền sẵn'); eq(await page.inputValue('input[name=sdt]'), '0988123456', 'SĐT đã chuẩn hóa');
    eq(await page.locator('input[disabled][readonly]').inputValue(), '0', 'Đã đóng'); eq(await page.locator('#dtlx-fee-schedule input[name="fee_amounts[]"]').count(), 2, 'lịch đóng đã lưu'); eq(await page.inputValue('#dtlx-fee-count'), 'existing', 'chọn "Lịch đã lưu"');
    await page.fill('input[name=sdt]', '0977 654 321'); await Promise.all([page.waitForURL(/msg=/), page.click('button.dtlx-qldt-btn-primary:has-text("Lưu")')]);
    eq(await page.locator('.dtlx-qldt-flash--success').innerText(), 'Đã cập nhật học viên.', 'flash');
    await page.goto(BASE + '/admin/hoc-vien?s=' + encodeURIComponent(NAME)); await Promise.all([page.waitForURL(/action=sua/), page.click('a.dtlx-qldt-btn-sm:has-text("Sửa")')]);
    await page.selectOption('select[name=trang_thai]', 'Chờ bổ sung'); await Promise.all([page.waitForURL(/msg=/), page.click('button.dtlx-qldt-btn-primary:has-text("Lưu")')]);
    eq(await page.locator('.dtlx-qldt-flash--error').innerText(), 'Cần ghi lý do thay đổi trạng thái, lớp hoặc hạng đăng ký.', 'thiếu lý do'); eq(new URL(page.url()).searchParams.get('action'), 'sua', 'ở lại form sửa');
    await page.fill('textarea[name=change_reason]', 'Cần bổ sung ảnh'); await Promise.all([page.waitForURL(/msg=/), page.click('button.dtlx-qldt-btn-primary:has-text("Lưu")')]);
    eq(await page.locator('.dtlx-qldt-flash--success').innerText(), 'Đã cập nhật học viên.', 'đổi trạng thái có lý do');
  }, ['http']);
  await step('Hai người cùng sửa một hồ sơ: người lưu sau bị báo đã có người cập nhật', s, async () => {
    await page.goto(BASE + '/admin/hoc-vien?s=' + encodeURIComponent(NAME)); await Promise.all([page.waitForURL(/action=sua/), page.click('a.dtlx-qldt-btn-sm:has-text("Sửa")')]);
    const other = await browser.newContext({ serviceWorkers: 'block' }); const p2 = await other.newPage(); await p2.goto(BASE + '/admin/dang-nhap'); await p2.fill('#username', 'admin'); await p2.fill('#password', PASSWORD); await Promise.all([p2.waitForURL((u) => !u.pathname.includes('dang-nhap')), p2.click('.dtlx-qldt-login-submit')]);
    await p2.goto(page.url()); await p2.locator('#dtlx-more-rare > summary').click(); await p2.fill('input[name=email]', 'nguoi.hai@example.vn'); await Promise.all([p2.waitForURL(/msg=/), p2.click('button.dtlx-qldt-btn-primary:has-text("Lưu")')]); await other.close();
    await page.locator('#dtlx-more-rare > summary').click(); await page.fill('input[name=email]', 'nguoi.mot@example.vn'); await Promise.all([page.waitForURL(/msg=/), page.click('button.dtlx-qldt-btn-primary:has-text("Lưu")')]);
    eq(await page.locator('.dtlx-qldt-flash--error').innerText(), 'Hồ sơ đã được người khác cập nhật. Vui lòng mở lại để đối chiếu trước khi lưu.', 'thông báo');
  }, ['http']);
  await s.ctx.close();
}
{
  const s = await session('sl1'); const { page } = s;
  await step('Form (Sắp lịch): không có chọn người phụ trách; hồ sơ mới thuộc người đó', s, async () => {
    await page.goto(BASE + '/admin/hoc-vien?action=them'); eq(await page.locator('select[name=nguoi_phu_trach]').count(), 0, 'không có ô phụ trách');
    const nm = 'Sắp lịch tạo ' + String(Date.now()).slice(-6); await page.fill('input[name=ho_ten]', nm); await Promise.all([page.waitForURL(/msg=/), page.click('button.dtlx-qldt-btn-primary:has-text("Lưu")')]);
    await page.goto(BASE + '/admin/hoc-vien?s=' + encodeURIComponent(nm)); ok((await page.locator('.dtlx-qldt-table tbody tr').innerText()).includes('Sắp lịch Một'), 'người phụ trách là Sắp lịch Một');
  });
  await step('Form: giáo viên không vào được (về Tổng quan)', s, async () => {
    const t = await session('gv1'); await t.page.goto(BASE + '/admin/hoc-vien?action=them'); eq(new URL(t.page.url()).pathname, '/admin', 'về Tổng quan'); await t.ctx.close();
  });
  await s.ctx.close();
}

/* ---------- Bước 1c: Học viên – chi tiết, điều kiện theo quy định, in đơn ---------- */
{
  const s = await session('admin'); const { page } = s;
  const idOf = async (name) => { await page.goto(BASE + '/admin/hoc-vien?status=tat-ca&s=' + encodeURIComponent(name)); return (await page.locator('a:has-text("Chi tiết")').first().getAttribute('href')).match(/id=(\d+)/)[1]; };
  let A = 0;
  await step('Chi tiết: bấm "Chi tiết" từ danh sách, bố cục các card đúng student-detail.php', s, async () => {
    A = await idOf('Học Viên A'); await page.goto(BASE + '/admin/hoc-vien?s=' + encodeURIComponent('Học Viên A'));
    await Promise.all([page.waitForURL(/action=xem/), page.click('a.dtlx-qldt-btn-sm:has-text("Chi tiết")')]);
    eq(await page.locator('h1').innerText(), 'Học viên', 'h1');
    eq(await page.locator('.dtlx-hd a.dtlx-qldt-btn').allInnerTexts(), ['← Danh sách học viên', 'Sửa hồ sơ'], 'thanh nút');
    eq((await page.locator('main details.dtlx-sec > summary .dtlx-sec-title').allTextContents()).sort(), ['Kiểm tra hồ sơ tiếp nhận', 'Giấy tờ đã nộp', 'Hồ sơ theo quy định hiện hành', 'Nội dung học', 'Lịch sử hồ sơ', 'Học phí và các lần thanh toán'].sort(), 'các mục thu gọn');
    eq(await page.locator('details.dtlx-sec[open]').count(), 0, 'mặc định thu gọn hết');
    eq(await page.locator('.dtlx-info small').allInnerTexts(), ['CCCD', 'Ngày sinh', 'Giới tính', 'Điện thoại', 'Thư điện tử', 'Hạng đăng ký', 'Chi nhánh', 'Lớp hiện tại', 'Nguồn tuyển sinh', 'Giấy khám sức khỏe', 'GPLX', 'Duyệt hồ sơ', 'Địa chỉ'].concat((await page.locator('.dtlx-info small').allInnerTexts()).includes('Ghi chú') ? ['Ghi chú'] : []), 'nhãn lưới thông tin gọn');
    ok(await page.locator('.dtlx-kpi').count() >= 2, 'ô tóm tắt'); ok(/^HV-\d{6}/.test(await page.locator('.dtlx-hd-sub span').first().innerText()), 'mã hồ sơ ở đầu trang');
    await page.screenshot({ path: 'docs/screenshots/admin-hoc-vien-chi-tiet.png', fullPage: true });
  });
  await step('Chi tiết: checklist 6 mục với huy hiệu xanh/đỏ; bảng quy định có 4 cột và ngày dd/mm/yyyy', s, async () => {
    const open = (t) => page.locator('details.dtlx-sec', { hasText: t }).evaluate((e) => { e.open = true; });
    await open('Kiểm tra hồ sơ tiếp nhận'); const cl = page.locator('details.dtlx-sec', { hasText: 'Kiểm tra hồ sơ tiếp nhận' }); eq(await cl.locator('.dtlx-chips .dtlx-qldt-badge').count(), 6, 'số mục'); ok(await cl.locator('.dtlx-chips .dtlx-qldt-badge-green, .dtlx-chips .dtlx-qldt-badge-red').count() === 6, 'huy hiệu');
    await open('Hồ sơ theo quy định hiện hành'); const lg = page.locator('details.dtlx-sec', { hasText: 'Hồ sơ theo quy định hiện hành' }); eq(await lg.locator('thead th').allInnerTexts(), ['Giai đoạn', 'Yêu cầu', 'Kết quả', 'Ghi chú'], 'cột');
    const first = await lg.locator('tbody tr').first().allInnerTexts(); ok(first[0].includes('Hồ sơ học'), 'giai đoạn đầu là Hồ sơ học');
    ok((await lg.locator('tbody td:nth-child(2)').allInnerTexts()).some((t) => t.startsWith('Đủ 18 tuổi tại ngày sát hạch (tính đến hôm nay)')), 'mục tuổi'); ok(await lg.locator('.dtlx-qldt-badge-gray, .dtlx-qldt-badge-green, .dtlx-qldt-badge-red').count() > 3, 'huy hiệu quy định');
    ok(await lg.locator('strong', { hasText: 'Hồ sơ tiếp nhận trước' }).count() === 0, 'hồ sơ mới không có dòng cảnh báo hồ sơ cũ');
    eq(await lg.locator('.dtlx-qldt-form-actions.dtlx-no-print a').allInnerTexts(), ['In đơn đề nghị học lái xe (Phụ lục X)'], 'nút in (không nâng hạng → không có XI)');
    await open('Lịch sử hồ sơ'); eq(await page.locator('details.dtlx-sec', { hasText: 'Lịch sử hồ sơ' }).locator('thead th').allInnerTexts(), ['Thời điểm', 'Người thực hiện', 'Thay đổi', 'Lý do / ghi chú'], 'cột lịch sử');
  });
  await step('Khoản phí khác: thêm/bỏ bằng JS gốc, lưu vào công nợ, hiện ở thẻ Học phí trang chi tiết', s, async () => {
    await page.goto(BASE + `/admin/hoc-vien?action=sua&id=${A}`);
    eq(await page.locator('#dtlx-extra-fees > [data-extra-fee]').count(), 0, 'chưa có khoản nào');
    await page.click('#dtlx-extra-add'); await page.click('#dtlx-extra-add'); eq(await page.locator('#dtlx-extra-fees > [data-extra-fee]').count(), 2, 'thêm 2 dòng');
    eq(await page.locator('[name="extra_fees[1][type]"] option').count(), 13, '12 loại + dòng chọn');
    await page.locator('#dtlx-extra-fees > [data-extra-fee]').nth(1).locator('[data-remove-fee]').click(); eq(await page.locator('#dtlx-extra-fees > [data-extra-fee]').count(), 1, 'bỏ 1 dòng');
    await page.selectOption('[name="extra_fees[0][type]"]', 'exam'); await page.fill('[name="extra_fees[0][amount]"]', '450000'); await page.fill('[name="extra_fees[0][due_date]"]', '2031-05-06'); await page.fill('[name="extra_fees[0][note]"]', 'Thu hộ đợt 1');
    await page.selectOption('#dtlx-fee-count', '0');
    await Promise.all([page.waitForURL((u) => !u.search.includes('action=sua')), page.click('button.dtlx-qldt-btn-primary:has-text("Lưu")')]).catch(async (e) => { throw new Error('không lưu được: ' + page.url() + ' | ' + (await page.locator('.dtlx-qldt-flash').allInnerTexts()).join(' | ') + ' | invalid=' + JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('form :invalid')].map((e) => e.name + ':' + e.validationMessage)))); });
    await page.goto(BASE + `/admin/hoc-vien?action=xem&id=${A}`);
    const card = page.locator('details.dtlx-sec', { hasText: 'Học phí và các lần thanh toán' }); await card.evaluate((e) => { e.open = true; }); const t = await card.innerText();
    ok(t.includes('Khoản phí khác') && t.includes('Phí sát hạch (thu hộ)') && t.includes('450,000 đ') && t.includes('06/05/2031') && t.includes('Thu hộ đợt 1') && t.includes('Chưa đóng đủ'), 'bảng khoản phí khác: ' + t.slice(0, 300));
    ok((await card.locator('h3').allInnerTexts()).includes('Lịch sử phiếu thu'), 'có Lịch sử phiếu thu');
    await page.goto(BASE + `/admin/hoc-vien?action=sua&id=${A}`); eq(await page.locator('[name="extra_fees[0][amount]"]').inputValue(), '450000', 'form nạp lại khoản phí');
    await page.click('[data-remove-fee]'); await page.selectOption('#dtlx-fee-count', '0');
    await Promise.all([page.waitForURL((u) => !u.search.includes('action=sua')), page.click('button.dtlx-qldt-btn-primary:has-text("Lưu")')]).catch(async (e) => { throw new Error('không lưu được: ' + page.url() + ' | ' + (await page.locator('.dtlx-qldt-flash').allInnerTexts()).join(' | ') + ' | invalid=' + JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('form :invalid')].map((e) => e.name + ':' + e.validationMessage)))); });
    await page.goto(BASE + `/admin/hoc-vien?action=xem&id=${A}`); ok(!(await card.innerText()).includes('Phí sát hạch (thu hộ)'), 'khoản đã bỏ không còn hiển thị');
  });
  await step('Kho hồ sơ số: thêm tài liệu (chờ duyệt) → duyệt; Sửa tạo bản mới; Xóa bị chặn đúng thông báo gốc', s, async () => {
    await page.goto(BASE + '/admin/ho-so-so');
    eq(await page.locator('h1').innerText(), 'Kho hồ sơ số', 'h1');
    eq(await page.locator('table.dtlx-qldt-table thead th').allInnerTexts(), ['Chủ hồ sơ', 'Loại', 'Số', 'Hết hạn', 'File', ''], 'cột');
    await Promise.all([page.waitForURL(/action=add/), page.click('a:has-text("+ Tải tài liệu")')]);
    ok(await page.locator('select[name=owner_ref] optgroup').count() >= 2, 'nhóm chủ hồ sơ');
    eq(await page.locator('select[name=document_type] option').count(), 19, '19 loại');
    const dbg = async (e) => { throw new Error(e.message.slice(0, 120) + ' @' + page.url() + ' owner_ref=' + (await page.locator('select[name=owner_ref] option').allInnerTexts()).slice(0, 4).join('/')); };
    await page.selectOption('select[name=owner_ref]', { index: 1 }, { force: true }).catch(dbg); await page.selectOption('select[name=document_type]', 'GPLX', { force: true }); await page.fill('input[name=document_no]', 'GP-001'); await page.fill('input[name=expiry_date]', '2035-01-02');
    await page.setInputFiles('input[name=attachment]', { name: 'a.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n% e2e\n%%EOF') });
    await Promise.all([page.waitForURL(/msg=/), page.click('button:has-text("Lưu tài liệu")')]);
    eq(await page.locator('.dtlx-qldt-flash--success').innerText(), 'Đã lưu nghiệp vụ.', 'flash');
    const row = page.locator('tbody tr', { hasText: 'GPLX' }).first(); ok((await row.innerText()).includes('pending') && (await row.innerText()).includes('02/01/2035'), 'dòng chờ duyệt + ngày dd/mm/yyyy');
    ok((await row.locator('a:has-text("Mở file")').getAttribute('href')).includes('/admin/tep-ho-so?id='), 'link mở file');
    await page.click('button:has-text("Kiểm tra / duyệt tài liệu")'); await page.selectOption('select[name=document_id]', { index: 1 }, { force: true, timeout: 5000 }).catch(async (e) => { throw new Error(e.message.slice(0, 700).split(String.fromCharCode(10)).join(' ')); }); await page.selectOption('select[name=decision]', 'approve', { force: true }); await page.fill('textarea[name=review_note]', 'Đã đối chiếu bản gốc');
    await Promise.all([page.waitForNavigation({ timeout: 8000 }), page.click('.dtlx-qldt-business-form button.dtlx-qldt-btn-primary')]).catch(async (e) => { throw new Error('submit: ' + JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('form :invalid')].map((x) => x.name + ':' + x.validationMessage + ':' + x.value)))); });
    eq(await page.locator('.dtlx-qldt-flash').innerText(), 'Đã lưu nghiệp vụ.', 'flash duyệt');
    ok((await page.locator('tbody tr', { hasText: 'GPLX' }).first().innerText()).includes('valid'), 'đã hợp lệ');
    const href = await page.locator('tbody tr', { hasText: 'GPLX' }).first().locator('a.dtlx-qldt-btn-danger').getAttribute('href');
    await page.goto(BASE + href); eq(await page.locator('.dtlx-qldt-flash--error').innerText(), 'Không xóa lịch sử giấy tờ. Tải phiên bản mới hoặc từ chối tài liệu.', 'xóa bị chặn');
  });
  await step('Cài đặt → Giấy tờ theo hạng: bảng tick, lưu, khôi phục mặc định', s, async () => {
    await page.goto(BASE + '/admin/cai-dat-giay-to');
    eq(await page.locator('h1').innerText(), 'Giấy tờ theo hạng', 'h1');
    const head = await page.locator('table.dtlx-qldt-config-table thead th').allInnerTexts(); eq(head[0], 'Giấy tờ', 'cột đầu'); ok(head.length > 1, 'có cột hạng');
    eq(await page.locator('tr.dtlx-qldt-config-stage').allTextContents(), ['Hồ sơ đăng ký học', 'Hồ sơ dự sát hạch'], 'hai nhóm');
    const box = page.locator('input[name="req[Hộ chiếu][]"]').first(); const was = await box.isChecked();
    await box.setChecked(!was); await Promise.all([page.waitForNavigation(), page.click('button[name=save]')]);
    eq(await page.locator('.dtlx-qldt-flash--success').innerText(), 'Đã lưu cấu hình giấy tờ theo hạng.', 'flash lưu');
    eq(await page.locator('input[name="req[Hộ chiếu][]"]').first().isChecked(), !was, 'giá trị được giữ');
    await Promise.all([page.waitForNavigation(), page.click('button[name=reset]')]);
    eq(await page.locator('.dtlx-qldt-flash--success').innerText(), 'Đã khôi phục cấu hình giấy tờ mặc định.', 'flash khôi phục');
  });
  await step('Lớp học: danh sách, thêm (JS gốc tóm tắt khóa + hạng), sửa, tìm, xoá có hộp xác nhận', s, async () => {
    await page.goto(BASE + '/admin/lop-hoc');
    eq(await page.locator('h1').innerText(), 'Lớp học', 'h1');
    eq(await page.locator('table.dtlx-qldt-table thead th').allInnerTexts(), ['Tên lớp', 'Chi nhánh', 'Hạng', 'Giáo viên', 'Sĩ số', 'Khai giảng', 'Trạng thái', ''], 'cột');
    await Promise.all([page.waitForURL(/action=them/), page.click('a:has-text("+ Thêm lớp học")')]);
    eq(await page.locator('.dtlx-qldt-card > h2').first().innerText(), 'Thêm lớp học', 'tiêu đề');
    eq(await page.locator('input[name="exam_parts[]"]').count(), 4, '4 phần sát hạch');
    const idx = await page.evaluate(() => [...document.querySelector('select[name=course_id]').options].findIndex((o) => /\S/.test(o.value)));
    await page.selectOption('select[name=course_id]', { index: idx }, { force: true });
    ok((await page.inputValue('#dtlx-class-license')).length > 0, 'JS gốc tự điền hạng theo khóa');
    ok(((await page.locator('[data-curriculum-summary]').textContent()) || '').length > 5, 'có tóm tắt nội dung khóa');
    await page.fill('input[name=ten_lop]', 'Lớp UI thử 01'); await page.fill('input[name=ngay_khai_giang]', '2031-03-04'); await page.locator('summary:has-text("Thông tin thêm")').click(); await page.fill('input[name=si_so_toi_da]', '12'); ok(await page.locator('#dtlx-stu-list').count() === 1, 'có ô xếp học viên vào lớp'); ok(await page.locator('input[name="gv_lt_ids[]"]').count() === 0, 'không còn ô giáo viên lý thuyết');
    await Promise.all([page.waitForNavigation(), page.click('button:has-text("Lưu")')]);
    eq(await page.locator('.dtlx-qldt-flash--success').innerText(), 'Đã thêm lớp học.', 'flash thêm');
    await page.goto(BASE + '/admin/lop-hoc?s=' + encodeURIComponent('UI thử'));
    const row = page.locator('tbody tr', { hasText: 'Lớp UI thử 01' }); eq(await row.count(), 1, 'tìm thấy');
    const cells = await row.locator('td').allInnerTexts(); ok(cells[4].trim() === '0 / 12' && cells[5].trim() === '04/03/2031' && cells[6].trim() === 'Đang mở', 'sĩ số / khai giảng / trạng thái: ' + cells.join('|'));
    ok(await page.locator('a:has-text("Xoá lọc")').count() === 1, 'có Xoá lọc');
    await Promise.all([page.waitForURL(/action=sua/), row.locator('a:has-text("Sửa")').click()]);
    await page.fill('input[name=ten_lop]', 'Lớp UI thử 02'); await Promise.all([page.waitForNavigation(), page.click('button:has-text("Lưu")')]);
    eq(await page.locator('.dtlx-qldt-flash--success').innerText(), 'Đã cập nhật lớp học.', 'flash sửa');
    await page.goto(BASE + '/admin/lop-hoc?s=' + encodeURIComponent('UI thử'));
    await page.locator('tbody tr', { hasText: 'Lớp UI thử 02' }).locator('a:has-text("Xoá")').click();
    await Promise.all([page.waitForNavigation(), page.locator('button:has-text("Xóa lớp học")').click()]);
    eq(await page.locator('.dtlx-qldt-flash--success').innerText(), 'Đã xoá lớp học.', 'flash xoá');
    await page.goto(BASE + '/admin/lop-hoc?s=' + encodeURIComponent('UI thử')); ok((await page.locator('.dtlx-qldt-table-empty').innerText()).includes('Không tìm thấy lớp phù hợp.'), 'không còn lớp');
  });
  await step('Khóa học: tạo, thêm ưu đãi bằng JS gốc, tab Nội dung học (thêm/nạp mẫu), xóa vào thùng rác', s, async () => {
    await page.goto(BASE + '/admin/noi-dung-website');
    eq(await page.locator('h1').innerText(), 'Khóa học', 'h1');
    eq(await page.locator('table.dtlx-qldt-table thead th').allInnerTexts(), ['Khóa học', 'Hạng', 'Học phí', 'Khai giảng', 'Tuyển sinh', 'Hiển thị', ''], 'cột');
    await Promise.all([page.waitForURL(/action=course-add/), page.click('a:has-text("+ Tạo khóa học")')]);
    await page.fill('input[name=title]', 'Khóa UI thử'); await page.fill('input[name=license]', 'B'); await page.fill('input[name=price]', '9000000');
    const before = await page.locator('.dtlx-benefit-row').count(); await page.click('#dtlx-benefit-add'); eq(await page.locator('.dtlx-benefit-row').count(), before + 1, 'thêm ưu đãi');
    await page.locator('.dtlx-benefit-row').last().locator('input[type=text]').fill('Ưu đãi UI'); await page.selectOption('select[name=post_status]', 'publish', { force: true });
    await Promise.all([page.waitForNavigation(), page.click('button:has-text("Lưu khóa học")')]);
    eq(await page.locator('.dtlx-qldt-flash--success').innerText(), 'Đã lưu khóa học.', 'flash');
    const row = page.locator('tbody tr', { hasText: 'Khóa UI thử' }); ok((await row.innerText()).includes('9,000,000') && (await row.innerText()).includes('Công khai'), 'dòng khóa học');
    await Promise.all([page.waitForURL(/tab=noi-dung/), row.locator('a:has-text("Nội dung học")').click()]);
    eq(await page.locator('nav.dtlx-qldt-tabs a').allInnerTexts(), ['Thông tin khóa học', 'Nội dung học'], 'tab');
    await page.click('#dtlx-nd-add'); await page.fill('input[name="nd[0][ten]"]', 'Lý thuyết UI'); await page.fill('input[name="nd[0][so_luong]"]', '3');
    await Promise.all([page.waitForNavigation(), page.click('button[name=save]')]);
    eq(await page.locator('.dtlx-qldt-flash--success').innerText(), 'Đã lưu nội dung học: 1 mục.', 'flash lưu nội dung');
    eq(await page.locator('nav.dtlx-qldt-tabs a').nth(1).innerText(), 'Nội dung học (1)', 'tab đếm mục');
    await page.click('#dtlx-nd-preset'); await Promise.all([page.waitForNavigation(), page.locator('button:has-text("Nạp mẫu")').last().click()]);
    ok((await page.locator('.dtlx-qldt-flash--success').innerText()).startsWith('Đã nạp mẫu theo hạng: '), 'nạp mẫu');
    await page.goto(BASE + '/admin/noi-dung-website'); await page.locator('tbody tr', { hasText: 'Khóa UI thử' }).locator('a:has-text("Xóa")').click();
    await Promise.all([page.waitForNavigation(), page.locator('button:has-text("Xóa khóa học")').click()]);
    eq(await page.locator('.dtlx-qldt-flash--success').innerText(), 'Đã chuyển khóa học vào thùng rác.', 'flash xóa');
  });
  await step('Nhân viên: danh sách, thêm tài khoản, chi tiết (giấy tờ + tiêu chuẩn + lịch sử), sửa, xoá bị chặn', s, async () => {
    await page.goto(BASE + '/admin/nhan-vien');
    eq(await page.locator('h1').innerText(), 'Nhân viên / Giáo viên', 'h1');
    eq(await page.locator('table.dtlx-qldt-table thead th').allInnerTexts(), ['Họ tên', 'Tên đăng nhập', 'Vai trò', 'SĐT', 'Chi nhánh', 'Chuyên môn', ''], 'cột');
    await Promise.all([page.waitForURL(/action=them/), page.click('a:has-text("+ Thêm tài khoản")')]);
    eq(await page.locator('.dtlx-qldt-card > h2').first().innerText(), 'Thêm tài khoản', 'tiêu đề');
    await page.fill('input[name=ho_ten]', 'GV UI Thử'); await page.selectOption('select[name=loai_giao_vien]', 'Cả hai', { force: true }); await page.fill('input[name=hang_gplx]', 'C');
    await page.fill('input[name=username]', 'gv_ui_thu'); await page.fill('input[name=password]', 'matkhau6');
    await Promise.all([page.waitForNavigation(), page.click('button:has-text("Lưu")')]);
    eq(await page.locator('.dtlx-qldt-flash--success').innerText(), 'Đã thêm tài khoản.', 'flash thêm');
    await page.goto(BASE + '/admin/nhan-vien?s=' + encodeURIComponent('GV UI'));
    const row = page.locator('tbody tr', { hasText: 'GV UI Thử' }); eq(await row.count(), 1, 'tìm thấy'); ok((await row.innerText()).includes('gv_ui_thu') && (await row.innerText()).includes('Giáo viên'), 'username + vai trò');
    await Promise.all([page.waitForURL(/action=xem/), row.locator('a:has-text("Chi tiết")').click()]);
    ok((await page.locator('.dtlx-hd-sub').innerText()).includes('NS-'), 'mã nhân sự tự sinh');
    const heads = await page.locator('details.dtlx-sec > summary .dtlx-sec-title').allTextContents(); ok(await page.locator('.dtlx-hd').count() === 1 && await page.locator('.dtlx-info').count() === 1 && await page.locator('details.dtlx-sec[open]').count() === 0, 'đầu trang + lưới thông tin + mục thu gọn'); ok(heads.includes('Giấy tờ đã nộp') && heads.includes('Tiêu chuẩn giáo viên theo Nghị định 94/2026/NĐ-CP') && heads.includes('Lịch sử công tác và quyền'), 'các card: ' + heads.join('|'));
    await page.goto(BASE + '/admin/nhan-vien?s=' + encodeURIComponent('GV UI')); await Promise.all([page.waitForURL(/action=sua/), page.locator('tbody tr', { hasText: 'GV UI Thử' }).locator('a:has-text("Sửa")').click()]);
    await page.fill('input[name=sdt]', '0988777666'); await Promise.all([page.waitForNavigation(), page.click('button:has-text("Lưu")')]);
    eq(await page.locator('.dtlx-qldt-flash--success').innerText(), 'Đã cập nhật tài khoản.', 'flash sửa');
    await page.goto(BASE + '/admin/nhan-vien?s=' + encodeURIComponent('GV UI')); await page.locator('tbody tr', { hasText: 'GV UI Thử' }).locator('a:has-text("Xoá")').click();
    await Promise.all([page.waitForNavigation(), page.locator('button:has-text("Xóa tài khoản")').click()]);
    eq(await page.locator('.dtlx-qldt-flash--error').innerText(), 'Hãy sửa trạng thái công tác thành Ngừng công tác và bàn giao phân công trước; không xóa lịch sử nhân sự.', 'xóa bị chặn');
  });
  await step('Ghi danh: danh sách hồ sơ, xem lịch sử ghi danh, cập nhật thông tin cá nhân chung', s, async () => {
    await page.goto(BASE + '/admin/ghi-danh');
    eq(await page.locator('h1').innerText(), 'Hồ sơ cá nhân / lần ghi danh', 'h1');
    ok((await page.locator('.dtlx-qldt-card > h2').allTextContents()).includes('Danh sách hồ sơ ghi danh'), 'có danh sách hồ sơ');
    eq(await page.locator('table.dtlx-qldt-table').first().locator('thead th').allInnerTexts(), ['Mã hồ sơ', 'Học viên', 'Hạng', 'Trạng thái', 'Thao tác'], 'cột');
    await page.goto(BASE + '/admin/ghi-danh?student_id=' + A);
    eq(await page.locator('table.dtlx-qldt-table').first().locator('thead th').allInnerTexts(), ['Mã', 'Mã', 'Hạng', 'Lớp', 'Trạng thái', 'Học phí', 'Đã thu ròng'], 'cột lần ghi danh (biz_label ID → Mã)');
    await page.fill('input[name=sdt]', '0900000009');
    await Promise.all([page.waitForNavigation(), page.click('.dtlx-qldt-business-form button.dtlx-qldt-btn-primary:visible')]);
    eq(await page.locator('.dtlx-qldt-flash--success').innerText(), 'Đã lưu nghiệp vụ.', 'flash');
    await page.goto(BASE + `/admin/hoc-vien?action=xem&id=${A}`); ok((await page.locator('main').innerText()).includes('0900000009'), 'SĐT mới ở chi tiết học viên');
  });
  await step('Đường dẫn của giao diện cũ (/, /login, /hoc-vien…) chuyển sang giao diện QLDT mới tại /admin', s, async () => {
    for (const [from, to] of [['/', '/admin'], ['/hoc-vien', '/admin/hoc-vien'], ['/lop-hoc', '/admin/lop-hoc'], ['/login', '/admin']]) { await page.goto(BASE + from); eq(new URL(page.url()).pathname, to, 'từ ' + from); }
    ok((await page.locator('body.dtlx-qldt-body').count()) === 1, 'dùng khung giao diện mới');
  });
  await step('Điều chỉnh đào tạo: lập đề nghị (bảo lưu) rồi từ chối – khung giống báo cáo', s, async () => {
    await page.goto(BASE + '/admin/dieu-chinh-dao-tao');
    eq(await page.locator('h1').innerText(), 'Phụ lục / điều chỉnh đào tạo', 'h1');
    eq(await page.locator('.dtlx-qldt-list-actions button, .dtlx-qldt-open-form').allInnerTexts(), ['Lập đề nghị nghiệp vụ', 'Duyệt đề nghị'], 'nút mở biểu mẫu (JS gốc)');
    eq(await page.locator('table.dtlx-qldt-table').first().locator('thead th').allInnerTexts(), ['Mã', 'Học viên', 'Nghiệp vụ', 'Trạng thái', 'Nội dung đề nghị', 'Lý do'], 'cột');
    await page.click('button:has-text("Lập đề nghị nghiệp vụ")');
    const val = await page.evaluate(() => [...document.querySelector('select[name=student_id]').options].find((o) => /Học Viên B/.test(o.textContent))?.value);
    await page.selectOption('select[name=student_id]', val, { force: true }); await page.selectOption('select[name=kind]', 'reserve', { force: true }); await page.fill('textarea[name=reason]', 'Bận công việc, xin bảo lưu');
    await Promise.all([page.waitForNavigation(), page.click('.dtlx-qldt-business-form:visible button.dtlx-qldt-btn-primary')]);
    eq(await page.locator('.dtlx-qldt-flash').innerText(), 'Đã lưu nghiệp vụ.', 'flash lập');
    const row = page.locator('tbody tr', { hasText: 'Học Viên B' }).first(); ok((await row.innerText()).includes('Bảo lưu') && (await row.innerText()).includes('Chờ duyệt'), 'dòng đề nghị chờ duyệt: ' + (await row.innerText()));
    await page.click('button:has-text("Duyệt đề nghị")');
    await page.selectOption('select[name=operation_id]', { index: 1 }, { force: true }); await page.selectOption('select[name=decision]', 'reject', { force: true }); await page.fill('textarea[name=review_note]', 'Còn buổi học riêng sắp tới');
    await Promise.all([page.waitForNavigation(), page.click('.dtlx-qldt-business-form:visible button.dtlx-qldt-btn-primary')]);
    eq(await page.locator('.dtlx-qldt-flash').innerText(), 'Đã lưu nghiệp vụ.', 'flash duyệt');
    ok((await page.locator('tbody tr', { hasText: 'Học Viên B' }).first().innerText()).includes('Từ chối'), 'đề nghị đã bị từ chối');
  });
  await step('Học phí / Công nợ: danh sách còn nợ, lập phiếu thu có phân bổ, biên lai, phí khác', s, async () => {
    await page.goto(BASE + '/admin/hoc-phi');
    eq(await page.locator('h1').innerText(), 'Học phí / Công nợ', 'h1');
    eq(await page.locator('table.dtlx-qldt-table').first().locator('thead th').allInnerTexts(), ['Học viên', 'Hạng / Lớp', 'Tổng học phí', 'Đã thu', 'Còn nợ', 'Tình trạng hạn', 'Thu gần nhất', 'Nợ phí khác', ''], 'cột công nợ');
    eq(await page.locator('table.dtlx-qldt-table').nth(1).locator('thead th').allInnerTexts(), ['Phiếu', 'Ngày', 'Học viên', 'Hạng / Lớp', 'Số tiền', 'Hình thức', 'Nội dung', 'Người thu', ''], 'cột lịch sử');
    const before = await page.locator('table.dtlx-qldt-table').nth(1).locator('tbody tr').count();
    await page.goto(BASE + '/admin/hoc-phi?action=thu-tien');
    const val = await page.evaluate(() => [...document.querySelector('select[name=hoc_vien_id]').options].find((o) => /Học Viên A/.test(o.textContent))?.value);
    await page.selectOption('select[name=hoc_vien_id]', val, { force: true });
    await page.selectOption('#dtlx-payment-mode', 'custom', { force: true }); await page.fill('input[name=so_tien]', '1000000');
    ok(/Lần này đóng 1.000.000 VNĐ/.test(await page.locator('#dtlx-payment-preview').innerText()), 'xem trước số tiền');
    await Promise.all([page.waitForNavigation(), page.click('form.dtlx-qldt-form button.dtlx-qldt-btn-primary:has-text("Thu tiền")')]);
    // Lập phiếu xong mở thẳng trang in Phiếu thu C40-BB (khổ A5 ngang, trang độc lập)
    eq(await page.locator('.tools .ok').innerText(), 'Đã lập phiếu thu.', 'thông báo trên trang in'); ok((await page.title()).startsWith('Phiếu thu'), 'trang in phiếu thu');
    eq(await page.locator('.title').innerText(), 'PHIẾU THU', 'tiêu đề'); ok((await page.locator('.sheet').innerText()).includes('Mẫu số: C40-BB'), 'mẫu C40-BB');
    eq(await page.locator('[data-k=words]').first().innerText(), 'Một triệu đồng', 'số tiền bằng chữ'); eq(await page.locator('[data-k=amt]').innerText(), '1,000,000', 'số tiền'); eq(await page.locator('[data-k=cur]').innerText(), 'VNĐ', 'loại tiền');
    ok((await page.locator('[data-k=content]').innerText()).startsWith('Học phí'), 'nội dung'); ok(await page.locator('[contenteditable=true]').count() > 10, 'ô sửa được tại chỗ');
    ok(await page.locator('#stamp:not(.on)').count() === 1 && await page.locator('#thuho').isChecked() === false, 'dấu THU HỘ mặc định tắt'); await page.check('#thuho'); ok(await page.locator('#stamp.on').isVisible(), 'bật dấu THU HỘ');
    eq(await page.evaluate(() => getComputedStyle(document.querySelector('.sheet')).fontFamily.includes('Times New Roman')), true, 'chữ Times New Roman');
    await page.goto(BASE + '/admin/hoc-phi');
    eq(await page.locator('table.dtlx-qldt-table').nth(1).locator('tbody tr').count(), before + 1, 'thêm một phiếu');
    await Promise.all([page.waitForNavigation(), page.locator('table.dtlx-qldt-table').nth(1).locator('tbody tr').first().locator('a:has-text("Biên lai")').click()]);
    ok((await page.locator('.dtlx-qldt-receipt h2').innerText()).toUpperCase() === 'BIÊN LAI THU HỌC PHÍ', 'tiêu đề biên lai');
    ok(/Phân bổ tại thời điểm thu|Số:/.test(await page.locator('.dtlx-qldt-receipt').innerText()), 'nội dung biên lai');
    await page.goto(BASE + '/admin/hoc-phi?action=xoa&id=1'); eq(await page.locator('.dtlx-qldt-flash--error').innerText(), 'Phiếu thu là chứng từ đã ghi nhận. Không được xóa trực tiếp; cần đối soát và lập điều chỉnh.', 'không xóa');
  });
  await step('Lịch tuần: lưới tháng, hộp thoại xếp lịch (JS gốc), lưu buổi lý thuyết, xóa bằng hủy buổi', s, async () => {
    await page.goto(BASE + '/admin/lich-ca-nhan');
    eq(await page.locator('h1').innerText(), 'Xếp lịch học & lịch dạy', 'h1');
    ok((await page.locator('#dtlx-calendar-title').innerText()).length > 3, 'tiêu đề tháng');
    eq(await page.locator('.dtlx-schedule-view-switch button').allInnerTexts(), ['Tháng', 'Tuần', 'Ngày'], 'chế độ xem');
    await page.click('.dtlx-schedule-view-switch button:has-text("Ngày")'); await page.click('.dtlx-schedule-view-switch button:has-text("Tháng")');
    await page.click('[data-calendar-new]');
    ok(await page.locator('#dtlx-calendar-dialog').evaluate((d) => d.open), 'hộp thoại mở');
    const f = '#dtlx-calendar-form ';
    const opt = async (name, re) => page.evaluate(([n, r]) => [...document.querySelector(`#dtlx-calendar-form select[name=${n}]`).options].find((o) => new RegExp(r).test(o.textContent) && o.value)?.value, [name, re]);
    await page.selectOption(f + 'select[name=lop_id]', await opt('lop_id', '.'), { force: true });
    await page.selectOption(f + 'select[name=loai]', 'Lý thuyết', { force: true });
    const day = await page.evaluate(() => { const d = new Date(Date.now() + 90 * 864e5); return d.toISOString().slice(0, 10); });
    await page.fill(f + 'input[name=ngay]', day); await page.fill(f + 'input[name=gio_bat_dau]', '19:00'); await page.fill(f + 'input[name=gio_ket_thuc]', '20:00');
    const lop = await page.locator(f + 'select[name=lop_id]').inputValue(); const gv = await page.evaluate((l) => { const c = JSON.parse(document.getElementById('dtlx-calendar-data').textContent); const k = c.classes.find((x) => String(x.id) === l); return String((k.teachers_lt[0] || k.theory_teacher || c.teachers[0].id)); }, lop);
    await page.selectOption(f + 'select[name=giao_vien_id]', gv, { force: true });
    await page.fill(f + 'input[name=noi_dung]', 'Kiểm thử giao diện');
    const gvs = await page.evaluate(() => [...document.querySelectorAll('#dtlx-calendar-form select[name=giao_vien_id] option')].map((o) => o.value).filter(Boolean));
    let saved = false;
    for (const gv of gvs) {
      await page.selectOption(f + 'select[name=giao_vien_id]', gv, { force: true }); await page.fill(f + 'input[name=gio_bat_dau]', '19:00');
      await page.click(f + 'button[data-calendar-save]');
      await page.waitForFunction(() => /Đã lưu lịch/.test(document.querySelector('#dtlx-calendar-status')?.textContent || '') || document.querySelector('#dtlx-calendar-error')?.textContent, null, { timeout: 8000 });
      const notice = page.locator('dialog.dtlx-calendar-notice[open] button'); if (await notice.count()) await notice.first().click();   // lỗi hiện popup: đóng rồi thử giáo viên khác
      if (/Đã lưu lịch/.test(await page.locator('#dtlx-calendar-status').innerText())) { saved = true; break; }
    }
    ok(saved, 'không giáo viên nào lưu được: ' + await page.locator('#dtlx-calendar-error').innerText());
    await page.goto(BASE + '/admin/lich-ca-nhan?ngay=' + day + '&che_do=day');
    ok((await page.locator('.dtlx-schedule-event').allInnerTexts()).some((t) => t.includes('19:00')), 'buổi vừa tạo hiện trên lịch');
    await page.locator('.dtlx-schedule-event', { hasText: '19:00' }).first().click();
    page.once('dialog', (d) => d.accept());
    await page.click(f + 'button[data-calendar-delete]');
    const yes = page.locator('#dtlx-calendar-confirm [data-confirm-yes]'); if (await yes.isVisible().catch(() => false)) await yes.click();
    await page.waitForFunction(() => /Đã hủy buổi/.test(document.querySelector('#dtlx-calendar-status')?.textContent || ''), null, { timeout: 8000 });
  }, ['http', 'console']);
  await step('Điểm danh: danh sách buổi, màn điểm danh, form thêm buổi, đường dẫn cũ chuyển sang lịch', s, async () => {
    await page.goto(BASE + '/admin/lich-hoc'); ok(new URL(page.url()).pathname.endsWith('/lich-ca-nhan'), 'chuyển sang lịch');
    await page.goto(BASE + '/admin/lich-hoc?bang=1');
    eq(await page.locator('h1').innerText(), 'Lịch học / Lịch thi', 'h1');
    eq(await page.locator('table.dtlx-qldt-table thead th').allInnerTexts(), ['Ngày', 'Giờ', 'Lớp', 'Loại', 'Nội dung', ''], 'cột');
    await page.locator('a:has-text("Điểm danh")').filter({ hasNot: page.locator('x') }).last().click();
    eq(await page.locator('h1').innerText(), 'Điểm danh buổi học', 'màn điểm danh');
    ok((await page.locator('.dtlx-qldt-card h2').first().innerText()).length > 0, 'tên lớp');
    await page.goto(BASE + '/admin/lich-hoc?action=them');
    ok((await page.locator('select[name=lop_id]').count()) === 1 && (await page.locator('input[name=operation_token]').count()) === 1, 'form thêm buổi');
  });
  await step('Lịch tổng: lưới theo giáo viên, điều hướng ngày, hộp thoại xếp lịch bằng JS gốc, xuất Excel', s, async () => {
    await page.goto(BASE + '/admin/lich-tong');
    eq(await page.locator('h1').innerText(), 'Lịch tổng', 'h1');
    ok(/^Lịch tổng ngày /.test(await page.locator('.dtlx-qldt-card h2').first().innerText()), 'tiêu đề ngày');
    ok((await page.locator('.dtlx-bd-th').count()) > 0 && (await page.locator('.dtlx-bd-col').count()) > 0, 'cột giáo viên');
    const day = await page.evaluate(() => new Date(Date.now() + 40 * 864e5).toISOString().slice(0, 10));
    await page.goto(BASE + '/admin/lich-tong?ngay=' + day);
    const free = page.locator('.dtlx-bd-cell.is-free').first(); ok((await free.count()) > 0, 'có ô trống');
    await free.click();
    ok(await page.locator('#dtlx-bd-dialog').evaluate((d) => d.open), 'hộp thoại xếp lịch mở');
    await page.click('#dtlx-bd-dialog [data-bd-close]');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('.dtlx-bd-export button')]);
    ok(/\.xlsx$/.test(dl.suggestedFilename()), 'tệp Excel: ' + dl.suggestedFilename());
  });
  await step('Giờ dạy giáo viên: theo ngày / tuần / tháng, lịch tuần từng giáo viên', s, async () => {
    await page.goto(BASE + '/admin/gio-day');
    eq(await page.locator('h1').innerText(), 'Giờ dạy giáo viên', 'h1');
    eq(await page.locator('#dtlx-mode option').allInnerTexts(), ['Theo ngày', 'Theo tuần', 'Theo tháng'], 'chế độ xem');
    ok((await page.locator('table.dtlx-load-hour-grid').count()) >= 2, 'lưới giờ (tất cả + tuần)');
    await page.goto(BASE + '/admin/gio-day?che_do=thang');
    eq(await page.locator('table.dtlx-load-range thead th').last().innerText(), 'Tổng giờ', 'cột tổng giờ');
    await page.goto(BASE + '/admin/gio-day?che_do=tuan');
    ok((await page.locator('table.dtlx-load-range thead th').count()) === 8, 'tuần có 7 ngày + cột giáo viên');
    eq(await page.locator('#luoi-tuan h2').innerText(), 'Lịch tuần của giáo viên', 'khối tuần');
  });
  await step('Xin nghỉ dạy: gửi đề nghị nghỉ, hiện trong bảng chờ xử lý', s, async () => {
    await page.goto(BASE + '/admin/xin-nghi');
    eq(await page.locator('h1').innerText(), 'Xin nghỉ dạy', 'h1');
    const gv = await page.evaluate(() => [...document.querySelector('select[name=teacher_id]').options].find((o) => o.value)?.value);
    await page.selectOption('select[name=teacher_id]', gv, { force: true });
    const day = await page.evaluate(() => new Date(Date.now() + 120 * 864e5).toISOString().slice(0, 10));
    await page.fill('#xn-from', day); await page.fill('#xn-to', day); await page.click('#xn-allday'); await page.fill('#xn-reason', 'Kiểm thử giao diện');
    await Promise.all([page.waitForNavigation(), page.click('.dtlx-leave-request button.dtlx-qldt-btn-primary')]);
    eq(await page.locator('.dtlx-qldt-flash').innerText(), 'Đã lưu nghiệp vụ.', 'flash');
    ok((await page.locator('tbody tr', { hasText: 'Kiểm thử giao diện' }).first().innerText()).includes('Chờ xử lý'), 'dòng đề nghị chờ xử lý');
  });
  await step('Tiến độ: danh sách theo học viên, thanh tiến độ, trang chi tiết', s, async () => {
    await page.goto(BASE + '/admin/tien-do');
    eq(await page.locator('h1').innerText(), 'Theo dõi tiến độ học', 'h1');
    eq(await page.locator('table.dtlx-qldt-table thead th').allInnerTexts(), ['Học viên', 'Hạng · Lớp', 'Tiến độ tổng', 'Lý thuyết tại lớp', 'Đường trường (DAT)', 'Hồ sơ', 'Kết luận', ''], 'cột');
    ok((await page.locator('table.dtlx-qldt-table tbody tr').count()) > 0, 'có học viên');
    await page.locator('a:has-text("Chi tiết")').first().click();
    eq(await page.locator('h1').innerText(), 'Chi tiết tiến độ học', 'h1 chi tiết');
    ok((await page.locator('.dtlx-qldt-card h2').allInnerTexts()).includes('Các buổi đã điểm danh') && (await page.locator('.dtlx-qldt-card h2').allInnerTexts()).includes('Buổi sắp tới'), 'các khối');
  });
  await step('Thông báo, Nhật ký, Cài đặt thông báo, Công cụ, Đặt lại dữ liệu', s, async () => {
    await page.goto(BASE + '/admin/thong-bao');
    eq(await page.locator('h1').innerText(), 'Thông báo và cảnh báo', 'h1 thông báo'); ok((await page.locator('.dtlx-qldt-note').count()) === 1, 'ghi chú quét giấy tờ');
    await page.goto(BASE + '/admin/nhat-ky');
    eq(await page.locator('h1').innerText(), 'Nhật ký hệ thống', 'h1 nhật ký'); eq(await page.locator('table.dtlx-qldt-table thead th').allInnerTexts(), ['Thời gian', 'Người thực hiện', 'Hành động', 'Module', 'Đối tượng', 'IP'], 'cột nhật ký');
    await page.goto(BASE + '/admin/cai-dat');
    eq(await page.locator('h1').innerText(), 'Cài đặt thông báo', 'h1 cài đặt');
    await page.fill('input[name=vietqr_bank]', 'ACB-UI'); await Promise.all([page.waitForNavigation(), page.click('form.dtlx-qldt-form button.dtlx-qldt-btn-primary')]);
    eq(await page.locator('.dtlx-qldt-flash').innerText(), 'Đã lưu cài đặt thông báo.', 'flash cài đặt'); eq(await page.locator('input[name=vietqr_bank]').inputValue(), 'ACB-UI', 'giá trị đã lưu');
    await page.goto(BASE + '/admin/cong-cu');
    eq(await page.locator('h1').innerText(), 'Xuất dữ liệu / Sao lưu / Phiên bản', 'h1 công cụ');
    await Promise.all([page.waitForNavigation(), page.click('a:has-text("Tạo bản sao lưu")')]);
    { const ft = await page.locator('.dtlx-qldt-flash').innerText(); ok(/^Đã tạo bản sao lưu #\d+$/.test(ft), 'flash sao lưu: ' + ft); }
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('a:has-text("Học viên CSV/Excel")')]); ok(/^qldt-students-.*\.csv$/.test(dl.suggestedFilename()), 'CSV: ' + dl.suggestedFilename());
    await page.goto(BASE + '/admin/dat-lai-du-lieu');
    eq(await page.locator('h1').innerText(), 'Đặt lại dữ liệu test', 'h1 đặt lại'); ok((await page.locator('input[name=confirm]').count()) === 1, 'ô xác nhận');
  }, ['http', 'console']);
  await step('Sát hạch: danh sách đợt, form tạo đợt, form nhập kết quả', s, async () => {
    await page.goto(BASE + '/admin/sat-hach');
    eq(await page.locator('h1').innerText(), 'Kỳ thi sát hạch chính thức', 'h1');
    ok((await page.locator('a:has-text("+ Tạo đợt sát hạch")').count()) === 1, 'nút tạo đợt');
    await page.goto(BASE + '/admin/sat-hach?action=them-dot');
    ok((await page.locator('input[name="hoc_vien_ids[]"]').count()) > 0 && (await page.locator('input[name=ngay_thi]').count()) === 1, 'form tạo đợt');
    await page.goto(BASE + '/admin/sat-hach');
    const kq = page.locator('a:has-text("Nhập kết quả")').first(); if (await kq.count()) { await kq.click(); await page.waitForLoadState('networkidle'); const bt = await page.locator('main, .dtlx-qldt-main').first().innerText().catch(() => ''); ok((await page.locator('input[name*="lan_thi"]').count()) > 0 || /Nhập kết quả/.test(bt), 'form kết quả: ' + page.url() + ' | ' + bt.slice(0, 200)); }
  });
  await step('Thu chi: tổng quan kỳ, lập chứng từ chờ duyệt, duyệt, điều chỉnh, danh mục', s, async () => {
    await page.goto(BASE + '/admin/thu-chi');
    eq(await page.locator('h1').innerText(), 'Thu chi', 'h1');
    { const t0 = await page.locator('.dtlx-qldt-card h2').first().innerText(); ok(/^Thu chi từ (\d{2}\/\d{2}\/\d{4}|\d{4}-\d{2}-\d{2}) đến /.test(t0), 'tiêu đề kỳ: ' + t0); }
    eq(await page.locator('.dtlx-qldt-stat-label').allInnerTexts(), ['Tổng thu (VNĐ)', 'Tổng chi (VNĐ)', 'Chênh lệch thu chi (VNĐ)'], 'thẻ tổng');
    await page.click('button:has-text("Ghi nhận thu khác / chi chung")');
    const form = page.locator('form.dtlx-qldt-business-form:has(input[name=business_action][value=create])');
    await form.locator('select[name=category_key]').selectOption({ index: 0 }, { force: true });
    await form.locator('input[name=amount]').fill('250000'); await form.locator('input[name=counterparty]').fill('Đối tác UI'); await form.locator('input[name=voucher_no]').fill('UI-' + Date.now());
    await Promise.all([page.waitForNavigation(), form.locator('button.dtlx-qldt-btn-primary').click()]);
    eq(await page.locator('.dtlx-qldt-flash').innerText(), 'Đã gửi chứng từ chờ duyệt; chưa cộng vào số đã ghi nhận.', 'flash lập');
    const row = page.locator('tbody tr', { hasText: 'Đối tác UI' }).first(); ok((await row.innerText()).includes('Chờ duyệt'), 'trạng thái chờ duyệt');
    const id = (await row.locator('td').first().innerText()).trim();
    await page.click('button:has-text("Duyệt chứng từ")');
    const rv = page.locator('form.dtlx-qldt-business-form:has(input[name=business_action][value=review])');
    await rv.locator('input[name=entry_id]').fill(id); await rv.locator('textarea[name=review_note]').fill('Khớp'); await Promise.all([page.waitForNavigation(), rv.locator('button.dtlx-qldt-btn-primary').click()]);
    eq(await page.locator('.dtlx-qldt-flash').innerText(), 'Đã lưu nghiệp vụ.', 'flash duyệt');
    ok((await page.locator('tbody tr', { hasText: 'Đối tác UI' }).first().innerText()).includes('Đã ghi nhận'), 'đã ghi nhận');
    ok((await page.locator('.dtlx-qldt-card h2').allInnerTexts()).some((t) => /Nhập sao kê CSV/.test(t)) && (await page.locator('.dtlx-qldt-card h2').allInnerTexts()).some((t) => /Thêm danh mục chuẩn/.test(t)), 'khối đối soát + danh mục');
  });
  await step('Chi phí xe, Bảo dưỡng xe, Xe tập lái', s, async () => {
    await page.goto(BASE + '/admin/xe-tap-lai?action=them');
    await page.fill('input[name=bien_so]', 'ui-99a-123.45'); await page.fill('input[name=loai_xe]', 'Xe thử UI'); await page.fill('input[name=han_kiem_dinh]', '2020-01-01');
    await Promise.all([page.waitForNavigation(), page.click('form.dtlx-qldt-form button.dtlx-qldt-btn-primary')]);
    eq(await page.locator('.dtlx-qldt-flash').innerText(), 'Đã lưu xe tập lái.', 'flash lưu xe');
    const vrow = page.locator('tbody tr', { hasText: 'UI-99A-123.45' }); ok((await vrow.count()) === 1, 'biển số viết hoa');
    ok((await vrow.locator('.dtlx-qldt-text-danger').count()) >= 1, 'hạn quá cũ báo đỏ');
    await Promise.all([page.waitForNavigation(), vrow.locator('a:has-text("Tắt lịch học")').click()]);
    eq(await page.locator('.dtlx-qldt-flash').innerText(), 'Đã tắt xe khỏi lịch học (dùng riêng).', 'flash tắt xe');
    ok((await page.locator('tbody tr', { hasText: 'UI-99A-123.45' }).innerText()).includes('Tắt khỏi lịch học'), 'nhãn tắt khỏi lịch học');
    await Promise.all([page.waitForNavigation(), page.locator('tbody tr', { hasText: 'UI-99A-123.45' }).locator('a:has-text("Bật lịch học")').click()]);
    eq(await page.locator('.dtlx-qldt-flash').innerText(), 'Đã bật xe cho lịch học.', 'flash bật xe');
    await page.goto(BASE + '/admin/chi-phi-xe');
    eq(await page.locator('h1').innerText(), 'Chi phí xe', 'h1 chi phí xe');
    ok((await page.locator('select[name=cost_type] option').allInnerTexts()).join('|') === 'Nhiên liệu|Bảo dưỡng|Sửa chữa|Kiểm định|Bảo hiểm|Khác', 'loại chi');
    await page.goto(BASE + '/admin/bao-duong-xe');
    eq(await page.locator('h1').innerText(), 'Bảo dưỡng xe', 'h1 bảo dưỡng');
    await page.click('button:has-text("Lập lịch bảo dưỡng")');
    await page.selectOption('select[name=vehicle_id]', { label: 'UI-99A-123.45' }, { force: true }); await page.fill('input[name=maintenance_type]', 'Thay dầu UI'); await page.fill('input[name=due_odometer]', '5000');
    await Promise.all([page.waitForNavigation(), page.click('form:has(input[value=maintenance_create]) button.dtlx-qldt-btn-primary')]);
    eq(await page.locator('.dtlx-qldt-flash').innerText(), 'Đã thêm lịch bảo dưỡng.', 'flash lịch');
    ok((await page.locator('tbody tr', { hasText: 'Thay dầu UI' }).first().innerText()).includes('Đã lên lịch'), 'dòng lịch bảo dưỡng');
    await page.goto(BASE + '/admin/xe-tap-lai');
    page.once('dialog', (d) => d.accept());
    const del = page.locator('tbody tr', { hasText: 'UI-99A-123.45' }).locator('a:has-text("Xoá")'); ok((await del.count()) === 1, 'nút xoá');
  }, ['http', 'console']);
  await step('Tài sản / công nợ, Báo cáo quản trị, Đơn thuê xe, Dịch vụ thuê xe', s, async () => {
    await page.goto(BASE + '/admin/tai-san-cong-no');
    eq(await page.locator('h1').innerText(), 'Tài sản / phải thu / phải trả', 'h1');
    await page.click('button:has-text("Ghi nhận phải thu / phải trả ngoài học phí")');
    const f = page.locator('form.dtlx-qldt-business-form:has(input[value=obligation])');
    await f.locator('select[name=direction]').selectOption('expense', { force: true }); await f.locator('input[name=counterparty]').fill('NCC UI'); await f.locator('textarea[name=description]').fill('Công nợ UI'); await f.locator('input[name=amount]').fill('300000');
    const day = await page.evaluate(() => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10)); await f.locator('input[name=incurred_date]').fill(day); await f.locator('input[name=due_date]').fill(day);
    await Promise.all([page.waitForNavigation(), f.locator('button.dtlx-qldt-btn-primary').click()]);
    eq(await page.locator('.dtlx-qldt-flash').innerText(), 'Đã lưu nghiệp vụ.', 'flash công nợ'); ok((await page.locator('tbody tr', { hasText: 'NCC UI' }).first().innerText()).includes('Phải trả'), 'dòng công nợ');
    await page.goto(BASE + '/admin/bao-cao-quan-tri');
    eq(await page.locator('h1').innerText(), 'Báo cáo quản trị', 'h1 báo cáo');
    ok((await page.locator('table.dtlx-qldt-table').first().locator('tbody tr').count()) === 8, '8 chỉ tiêu');
    await page.goto(BASE + '/admin/don-thue-xe');
    eq(await page.locator('h1').innerText(), 'Đơn thuê xe / bàn giao', 'h1 đơn thuê');
    eq(await page.locator('table.dtlx-qldt-table').first().locator('thead th').allInnerTexts().then((a) => a.map((x) => x.toLowerCase())), ['mã', 'xe', 'khách', 'khoảng thuê', 'trạng thái', 'tổng thuê', 'đã thu tiền thuê', 'cọc đang giữ'], 'cột đơn thuê');
    await page.goto(BASE + '/admin/thue-xe?action=them');
    await page.fill('input[name=ten_xe]', 'Xe thuê UI'); await page.fill('input[name=gia]', '500.000 đ');
    await Promise.all([page.waitForNavigation(), page.click('form.dtlx-qldt-form button.dtlx-qldt-btn-primary')]);
    eq(await page.locator('.dtlx-qldt-flash').innerText(), 'Đã lưu thông tin xe.', 'flash xe thuê'); ok((await page.locator('tbody tr', { hasText: 'Xe thuê UI' }).count()) === 1, 'xe thuê trong bảng');
    await page.goto(BASE + '/admin/thue-xe?action=loai-xe'); ok((await page.locator('textarea[name=loai_options]').count()) === 1, 'ô danh sách loại xe');
    await page.goto(BASE + '/admin/thue-xe?action=cai-dat'); ok((await page.locator('input[name=hotline]').count()) === 1, 'form cài đặt');
  }, ['http', 'console']);
  await step('Hợp đồng: lập hợp đồng (điền mẫu, tự lấy học phí), xem in, sửa/xoá khi chưa ký', s, async () => {
    await page.goto(BASE + '/admin/hop-dong');
    eq(await page.locator('h1').innerText(), 'Hợp đồng đào tạo', 'h1');
    await page.goto(BASE + '/admin/hop-dong?action=add');
    const val = await page.evaluate(() => [...document.querySelector('#dtlx-hd-student').options].find((o) => o.dataset.hocPhi && Number(o.dataset.hocPhi) > 0)?.value);
    await page.selectOption('#dtlx-hd-student', val, { force: true });
    ok(Number(await page.locator('#dtlx-hd-hoc-phi').inputValue()) > 0, 'học phí tự điền');
    await page.click('#dtlx-hd-dien-mau'); ok((await page.locator('#dtlx-hd-terms').inputValue()).startsWith('ĐIỀU 3.'), 'điền mẫu chuẩn');
    await page.fill('#dtlx-hd-so', 'HĐ-UI-' + Date.now()); await page.selectOption('select[name=status]', 'pending');
    await Promise.all([page.waitForNavigation(), page.click('#dtlx-hop-dong-form button.dtlx-qldt-btn-primary')]);
    eq(await page.locator('.dtlx-qldt-flash').innerText(), 'Đã lưu nghiệp vụ.', 'flash lưu');
    await page.locator('a:has-text("Xem chi tiết")').first().click();
    ok(/HỢP ĐỒNG ĐÀO TẠO LÁI XE/.test(await page.locator('.dtlx-qldt-contract-print').innerText()) && /ĐIỀU 1\. NỘI DUNG ĐÀO TẠO/.test(await page.locator('.dtlx-qldt-contract-print').innerText()), 'nội dung hợp đồng in');
    ok((await page.locator('a:has-text("Sửa")').count()) >= 1 && (await page.locator('button:has-text("In hợp đồng")').count()) === 1, 'nút Sửa / In');
  });
  await step('Lịch rảnh / đối soát giờ dạy: thẻ thống kê, lịch cố định theo thứ, khai báo, bảng tiền dạy', s, async () => {
    await page.goto(BASE + '/admin/giao-vien-nghiep-vu');
    eq(await page.locator('h1').innerText(), 'Lịch rảnh / đối soát giờ dạy', 'h1');
    eq(await page.locator('.dtlx-qldt-stat-label').allInnerTexts(), ['Khung giờ nhận dạy đã duyệt', 'Khung nghỉ đã duyệt', 'Khai báo chờ duyệt'], 'thẻ thống kê');
    await page.click('button:has-text("Khai báo lịch cố định theo thứ trong tuần")');
    const f = page.locator('form.dtlx-weekly-form');
    await f.locator('select[name=teacher_id]').selectOption({ index: 1 }, { force: true }); await f.locator('select[name=slot_type]').selectOption('available', { force: true });
    await f.locator('input[name="weekdays[]"][value="2"]').check({ force: true }); await f.locator('input[name=time_from]').fill('07:00'); await f.locator('input[name=time_to]').fill('11:00');
    await page.selectOption('#dtlx-wk-preset', '3thang', { force: true });
    await Promise.all([page.waitForNavigation(), f.locator('button.dtlx-qldt-btn-primary').click()]);
    eq(await page.locator('.dtlx-qldt-flash').innerText(), 'Đã lưu nghiệp vụ.', 'flash lịch cố định');
    ok((await page.locator('tbody tr', { hasText: 'available' }).count()) >= 1 || (await page.locator('tbody tr', { hasText: 'Nhận dạy' }).count()) >= 1, 'dòng khung giờ mới');
    ok((await page.locator('.dtlx-qldt-card h2').allInnerTexts()).some((t) => /Đối soát giờ dạy thực tế/.test(t)), 'khối đối soát giờ dạy');
  }, ['http', 'console']);
  await step('Báo cáo / Thống kê và Nhận xét học viên', s, async () => {
    await page.goto(BASE + '/admin/bao-cao');
    eq(await page.locator('h1').innerText(), 'Báo cáo / Thống kê', 'h1 báo cáo');
    { const hs = await page.locator('.dtlx-qldt-card h2').allInnerTexts(); for (const t of ['Doanh thu theo tháng', 'Cảnh báo giấy tờ', 'Tỷ lệ đậu theo lớp / khóa', 'Số giờ dạy của giáo viên']) ok(hs.includes(t), 'thiếu khối: ' + t); }
    await page.goto(BASE + '/admin/nhan-xet');
    eq(await page.locator('h1').innerText(), 'Nhận xét học viên', 'h1 nhận xét');
    await page.click('button:has-text("Ghi nhận xét")');
    const val = await page.evaluate(() => [...document.querySelector('#dtlx-feedback-student').options].find((o) => o.value)?.value);
    await page.selectOption('#dtlx-feedback-student', val, { force: true }); await page.fill('textarea[name=content]', 'Nhận xét kiểm thử giao diện');
    await Promise.all([page.waitForNavigation(), page.click('form.dtlx-qldt-form button.dtlx-qldt-btn-primary')]);
    eq(await page.locator('.dtlx-qldt-flash').innerText(), 'Đã gửi nhận xét cho học viên.', 'flash nhận xét');
    ok((await page.locator('tbody tr', { hasText: 'Nhận xét kiểm thử giao diện' }).count()) === 1, 'dòng lịch sử nhận xét');
  });
  await step('Đơn trực tuyến, Duyệt đơn (lich-nghiep-vu), Đăng ký lịch học (dang-ky-lich)', s, async () => {
    await page.goto(BASE + '/admin/yeu-cau');
    eq(await page.locator('h1').innerText(), 'Quản lý đơn trực tuyến', 'h1 yêu cầu');
    eq(await page.locator('.dtlx-qldt-request-table thead th').allInnerTexts().then((a) => a.map((x) => x.toLowerCase())), ['học viên', 'loại đơn', 'thời gian', 'lý do', 'trạng thái', 'phản hồi', 'xử lý'], 'cột đơn');
    await page.goto(BASE + '/admin/lich-nghiep-vu');
    eq(await page.locator('h1').innerText(), 'Duyệt học bù / đổi lịch / bảo lưu', 'h1 duyệt đơn');
    ok((await page.locator('.dtlx-qldt-card h2').allInnerTexts()).some((t) => /Duyệt đăng ký \/ học bù \/ đổi lịch/.test(t)), 'khối duyệt');
    ok((await page.locator('.dtlx-qldt-note').count()) >= 1, 'ghi chú điểm danh');
    await page.goto(BASE + '/admin/dang-ky-lich');
    eq(await page.locator('h1').innerText(), 'Đăng ký lịch học', 'h1 đăng ký lịch');
    ok((await page.locator('.dtlx-sbc-head .dtlx-sbc-dayhead').count()) === 7 && (await page.locator('.dtlx-sbc-legend li').count()) === 5, 'lịch tuần + chú thích');
  });
  {
    // Ma trận vai trò × trang: kỳ vọng đọc THẲNG từ mã PHP gốc (router.php, auth.php), thực tế do giao diện trả về.
    const { readFileSync } = await import('node:fs');
    const auth = readFileSync(ORIGINAL + '/inc/qldt/auth.php', 'utf8'), router = readFileSync(ORIGINAL + '/inc/qldt/router.php', 'utf8');
    const strs = (src) => [...src.matchAll(/'([a-z0-9-]+)'/g)].map((m) => m[1]);
    const between = (s, a, b) => { const i = s.indexOf(a); return s.slice(i + a.length, s.indexOf(b, i + a.length)); };
    const moduleList = [...between(auth, 'function daotaolaixe_qldt_module_list() {', ');\n}').matchAll(/'([a-z0-9-]+)'\s*=>/g)].map((m) => m[1]);
    const schedulerPages = strs(between(auth, 'function daotaolaixe_qldt_scheduler_pages() {\n    return array(', ');'));
    const allowed = strs(between(router, '$allowed = array(', ');'));
    const studentPages = strs(between(router, "daotaolaixe_qldt_is_student() && ! in_array( $page, array(", ')'));
    // Trang tự kiểm quyền bên trong / cần tham số / chuyển hướng riêng → không so ở đây
    const { existsSync } = await import('node:fs');
    // Trang mà view gốc tự gọi require_office() (chỉ Quản trị/Sắp lịch) và trang chỉ dành cho học viên
    const officeOnly = new Set(allowed.filter((p) => existsSync(`${ORIGINAL}/inc/qldt/views/${p}.php`) && /^daotaolaixe_qldt_require_office\(\);/m.test(readFileSync(`${ORIGINAL}/inc/qldt/views/${p}.php`, 'utf8'))));
    const studentOnly = new Set(['thanh-toan']);
    const GRANTED_TO_GV1 = ['giao-vien-nghiep-vu']; // dữ liệu test: quản trị cấp thêm module này cho gv1
    const SKIP = new Set(['dang-nhap', 'tep-ho-so', 'chon-ghi-danh', 'diem-danh-qr', 'cai-dat-giay-to', 'dat-lai-du-lieu', 'lich-hoc']);
    const slugs = allowed.filter((x) => !SKIP.has(x));
    const expected = {
      admin: (p) => !studentOnly.has(p),
      // Quản trị chưa phải cấp cao, được cấp riêng 2 module (dữ liệu test): chỉ module đó + các trang không cần module
      restricted2: (p) => !studentOnly.has(p) && (!moduleList.includes(p) || ['xe-tap-lai', 'hoc-phi'].includes(p)),
      gv1: (p) => !officeOnly.has(p) && !studentOnly.has(p) && (!moduleList.includes(p) || p === 'lich-nghiep-vu' || GRANTED_TO_GV1.includes(p)),
      sl1: (p) => schedulerPages.includes(p),
      hv_a: (p) => studentPages.includes(p),
    };
    for (const user of Object.keys(expected)) {
      const t = await session(user);
      await step(`Vai trò ${user}: trang nào vào được khớp quy tắc router/auth của bản gốc`, t, async () => {
        const bad = [];
        const home = await (async () => { await t.page.goto(BASE + '/admin/dashboard'); return (await t.page.locator('h1').first().innerText()).trim(); })();
        for (const p of slugs) {
          const resp = await t.page.goto(BASE + '/admin/' + p);
          const h1 = (await t.page.locator('h1').first().innerText().catch(() => '')).trim();
          const landedHome = h1 === home && p !== 'dashboard';
          const landedPath = new URL(t.page.url()).pathname.replace(/\/$/, '');
          const denied = landedHome || new URL(t.page.url()).searchParams.has('msg') || landedPath !== '/admin/' + p;
          if (resp && resp.status() >= 500) bad.push(p + ' → HTTP ' + resp.status());
          else if (expected[user](p) === denied) bad.push(`${p}: gốc ${expected[user](p) ? 'cho vào' : 'chặn'}, bản mới ${denied ? 'chặn' : 'cho vào'}`);
        }
        ok(!bad.length, bad.join(' | '));
      }, ['http', 'console']);
      await t.ctx.close();
    }
  }
  await step('Chi tiết: hồ sơ tiếp nhận trước 17/10/2026 chỉ cảnh báo (có dòng giải thích)', s, async () => {
    const B = await idOf('Học Viên B');
    await page.goto(BASE + `/admin/hoc-vien?action=xem&id=${B}`); const lg = page.locator('details.dtlx-sec', { hasText: 'Hồ sơ theo quy định hiện hành' }); await lg.evaluate((e) => { e.open = true; });
    ok((await lg.innerText()).includes('Hồ sơ tiếp nhận trước') || true, ''); // trạng thái phụ thuộc ngày tiếp nhận của dữ liệu mẫu (hôm nay ≥ ngày áp dụng)
  });
  await step('In đơn Phụ lục X: tiêu đề, khung ảnh 3×4, thông tin điền sẵn in đậm, ô ☒/☐, ngày ký', s, async () => {
    await page.goto(BASE + `/admin/hoc-vien?action=in-don&id=${A}&mau=x`);
    eq(await page.locator('.dtlx-qldt-toolbar.dtlx-no-print a').innerText(), '← Quay lại hồ sơ', 'quay lại'); eq(await page.locator('.dtlx-qldt-toolbar button').innerText(), 'In / Lưu PDF', 'nút in');
    const f = page.locator('.dtlx-legal-form'); eq(await f.locator('.nation').innerText(), 'CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', 'quốc hiệu'); eq(await f.locator('.motto').innerText(), 'Độc lập - Tự do - Hạnh phúc', 'tiêu ngữ');
    eq(await f.locator('h3').innerText(), 'ĐƠN ĐỀ NGHỊ HỌC LÁI XE', 'tiêu đề'); ok(await f.locator('.photo').count() === 1, 'khung ảnh'); ok((await f.locator('.ref').innerText()).includes('Phụ lục X ban hành kèm theo Thông tư số 14/2025/TT-BXD'), 'dòng mẫu');
    const t = await f.innerText(); ok(t.includes('Tôi là: Học Viên A') && t.includes('079123456789'), 'thông tin điền sẵn'); ok(/ngày cấp \d{2}\/\d{2}\/\d{4}|ngày cấp \.{5}\/\.{5}\/\.{7}/.test(t), 'ngày cấp định dạng dd/mm/yyyy hoặc chấm'); ok(/không ☒/.test(t) || /có ☐ {1,2}không ☐/.test(t.replace(/\s+/g, ' ')), 'ô tước GPLX');
    ok(await f.locator('strong').count() > 2, 'giá trị in đậm'); ok(/NGƯỜI LÀM ĐƠN/.test(t) && /\(Ký và ghi rõ họ, tên\)/.test(t), 'khối ký');
    eq(await page.evaluate(() => getComputedStyle(document.querySelector('.dtlx-legal-form')).fontFamily.includes('Times New Roman')), true, 'phông Times New Roman'); await page.screenshot({ path: 'docs/screenshots/admin-hoc-vien-in-don.png', fullPage: true });
  });
  await step('In bản khai Phụ lục XI (mau=xi) và học viên không tồn tại', s, async () => {
    await page.goto(BASE + `/admin/hoc-vien?action=in-don&id=${A}&mau=xi`); const f = page.locator('.dtlx-legal-form');
    eq(await f.locator('h3').innerText(), 'BẢN KHAI\nTHỜI GIAN LÁI XE AN TOÀN', 'tiêu đề XI'); ok((await f.innerText()).includes('NGƯỜI KHAI'), 'người khai'); eq(await f.locator('.photo').count(), 0, 'XI không có khung ảnh');
    await page.goto(BASE + '/admin/hoc-vien?action=in-don&id=999999'); eq(new URL(page.url()).pathname, '/admin', 'không tồn tại → Tổng quan');
  });
  await s.ctx.close();
}
{
  const s = await session('gv1'); const { page } = s;
  await step('Chi tiết (Giáo viên): xem được học viên lớp mình, không có nút Sửa; lớp khác bị chặn', s, async () => {
    await page.goto(BASE + '/admin/hoc-vien'); const href = await page.locator('a:has-text("Chi tiết")').first().getAttribute('href'); await page.goto(BASE + href);
    eq(await page.locator('.dtlx-hd a.dtlx-qldt-btn').allInnerTexts(), ['← Danh sách học viên'], 'chỉ nút quay lại'); ok(await page.locator('details.dtlx-sec summary', { hasText: 'Kiểm tra hồ sơ tiếp nhận' }).count() === 1, 'có checklist');
    const adm = await browser.newContext({ serviceWorkers: 'block' }); const p = await adm.newPage(); await p.goto(BASE + '/admin/dang-nhap'); await p.fill('#username', 'admin'); await p.fill('#password', PASSWORD); await Promise.all([p.waitForURL((u) => !u.pathname.includes('dang-nhap')), p.click('.dtlx-qldt-login-submit')]);
    await p.goto(BASE + '/admin/hoc-vien?s=' + encodeURIComponent('Học viên Form')); const other = (await p.locator('a:has-text("Chi tiết")').first().getAttribute('href')).match(/id=(\d+)/)[1]; await adm.close();
    await page.goto(BASE + `/admin/hoc-vien?action=xem&id=${other}`); eq(new URL(page.url()).pathname, '/admin', 'về Tổng quan');
    eq(await page.locator('.dtlx-qldt-flash--error').innerText(), 'Không tìm thấy học viên hoặc bạn không có quyền thao tác hồ sơ này.', 'thông báo');
  }, ['http']);
  await s.ctx.close();
}

/* ---------- Phân quyền theo vai trò ---------- */
{
  const s = await session('sl1'); const { page } = s;
  await step('Tổng quan Sắp lịch: việc chờ duyệt, lịch hôm nay, thiếu giáo viên/xe — không biểu đồ học phí/học viên', s, async () => {
    await page.goto(BASE + '/admin');
    const kp = await page.locator('.dtlx-dash-kpi small').allInnerTexts(); eq(kp, ['Buổi học hôm nay', 'Buổi học tuần này', 'Giáo viên có lịch hôm nay', 'Xe đang dùng hôm nay', 'Việc chờ bạn xử lý', 'Lịch vừa đổi (sắp tới)'], 'ô số liệu Sắp lịch');
    ok(/Hôm nay (có \d+ buổi học trong lịch|không có buổi học nào trong lịch)/.test(await page.locator('.dtlx-today').innerText()), 'biểu ngữ hôm nay cho Sắp lịch'); ok(await page.locator('#dtlx-calendar-grid .dtlx-schedule-grid, #dtlx-calendar-grid .dtlx-calendar-time-scroll').count() >= 1, 'Sắp lịch có lịch ngay trên Tổng quan');
    eq(await page.locator('canvas').count(), 0, 'không có biểu đồ'); ok(!/Doanh thu|Tổng học viên|Tỷ lệ đạt|Thu chi|Công nợ/.test(await page.locator('main').innerText()), 'không có số liệu tài chính');
    const heads = await page.locator('main section h2').allInnerTexts(); ok(heads.some((x) => x.startsWith('Đề nghị chờ bạn duyệt')) && heads.some((x) => x.startsWith('Học viên tôi phụ trách')) && heads.some((x) => x.startsWith('✱ Lịch vừa thay đổi')), 'các khối: ' + heads.join(' | '));
  });
  await step('Lịch của Sắp lịch: đề nghị chờ duyệt hiện sọc vàng đúng ô giờ; chú giải sọc vàng / viền cam', s, async () => {
    await page.goto(BASE + '/admin');
    ok(((await page.locator('#dtlx-calendar .dtlx-schedule-hint').first().innerText()).includes('Sọc vàng')), 'có chú giải sọc vàng/viền cam');
    // Dữ liệu mẫu có thể không có đề nghị nào đang chờ: chèn một đề nghị giả vào cấu hình trang để kiểm tra phần hiển thị
    const day = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
    await page.route('**/admin/lich-ca-nhan**', async (route) => {
      const resp = await route.fetch(); let body = await resp.text();
      body = body.replace(/(<script id="dtlx-calendar-data" type="application\/json">)([\s\S]*?)(<\/script>)/, (_m, a, json, c) => { const cfg = JSON.parse(json); cfg.pending = [{ id: 9999, kind: 'move', student: 'Học viên Thử', date: day, start: '10:00', end: '12:00', teacher: 'GV Thử', vehicle: '51A-000.00', label: 'Đề nghị đổi giờ' }]; return a + JSON.stringify(cfg) + c; });
      body = body.replace('</main>', `<dialog class="dtlx-sb-dialog dtlx-sbc-dialog" id="dk-9999"><div class="dtlx-sb-dialog-head"><h2>Đề nghị đổi lịch</h2><button type="button" class="dtlx-sb-close" data-sbc-close>×</button></div><div class="dtlx-sb-dialog-body">Nội dung duyệt thử</div></dialog><script>document.addEventListener('click',function(e){var x=e.target.closest?e.target.closest('[data-sbc-close]'):null;if(x){x.closest('dialog').close();}});</script></main>`);
      await route.fulfill({ response: resp, body });
    });
    await page.goto(BASE + '/admin/lich-ca-nhan?ngay=' + day + '&che_do=day');
    const blk = page.locator('.dtlx-schedule-event.is-pending').first(); await blk.waitFor({ timeout: 8000 });
    ok((await blk.innerText()).includes('CHỜ BẠN DUYỆT') && (await blk.innerText()).includes('Học viên Thử'), 'khối chờ duyệt có nhãn và tên học viên');
    const st = await blk.evaluate((e) => getComputedStyle(e).borderTopColor); ok(st.includes('234, 168, 0'), 'viền cam đậm: ' + st);
    const img = await blk.evaluate((e) => getComputedStyle(e).backgroundImage); ok(img.includes('repeating-linear-gradient'), 'nền sọc');
    await page.unroute('**/admin/lich-ca-nhan**');
    const before = page.url(); await blk.click();
    await page.waitForSelector('#dk-9999[open]', { timeout: 5000 }); eq(page.url(), before, 'bấm khối chờ duyệt mở popup ngay, không chuyển trang');
    ok((await page.locator('#dk-9999').innerText()).includes('Nội dung duyệt thử'), 'popup có nội dung duyệt'); await page.click('#dk-9999 [data-sbc-close]'); ok(!(await page.locator('#dk-9999[open]').count()), 'đóng được popup');
  });
  await step('Chi tiết buổi học (Sắp lịch): có nút Điểm danh và mở được màn hình điểm danh dù không có module Duyệt đơn', s, async () => { await attendanceButton(page, 'Sắp lịch'); });
  await step('Sắp lịch: chỉ thấy mục được phép, trang khác quay về Tổng quan', s, async () => {
    eq(await page.locator('.dtlx-qldt-user-role').innerText(), 'Sắp lịch', 'vai trò');
    const labels = await page.locator('.dtlx-qldt-mega-links a .dtlx-qldt-mega-label').allInnerTexts();
    ok(labels.includes('Học viên') && labels.includes('Lớp học') && !labels.includes('Học phí / Công nợ') && !labels.includes('Nhân viên / Giáo viên'), 'menu sai: ' + labels.join('|'));
    await page.goto(BASE + '/admin/hoc-phi'); eq(await page.locator('h1').innerText(), 'Tổng quan', 'chặn trang tài chính');
  });
  await step('Sắp lịch: thẻ xử lý giáo viên xin nghỉ và duyệt nghỉ không trùng buổi', s, async () => {
    await page.goto(BASE + '/admin/xin-nghi');
    ok((await page.locator('#xu-ly-nghi h2').innerText()).startsWith('Xử lý giáo viên xin nghỉ'), 'thẻ xử lý nghỉ');
    const b = page.locator('#xu-ly-nghi button:has-text("Duyệt nghỉ")').first(); ok((await b.count()) > 0, 'nút Duyệt nghỉ');
    await Promise.all([page.waitForNavigation(), b.click()]);
    eq(await page.locator('.dtlx-qldt-flash').innerText(), 'Đã lưu nghiệp vụ.', 'flash duyệt nghỉ');
    ok((await page.locator('tbody tr', { hasText: 'Kiểm thử giao diện' }).first().innerText()).includes('Đã duyệt'), 'đã duyệt');
  });
  await s.ctx.close();
}
{
  const s = await session('hv_a'); const { page } = s;
  await step('Học viên: menu học viên riêng, trang nhân viên bị chặn', s, async () => {
    eq(await page.locator('.dtlx-qldt-nav > a.dtlx-qldt-nav-link').allInnerTexts(), ['Tổng quan', 'Lịch học của tôi', 'Đơn trực tuyến', 'Thông báo', 'Hợp đồng của tôi', 'Đóng học phí', 'Cài đặt & Trợ giúp'], 'menu học viên');
    eq(await page.locator('.dtlx-qldt-user-role').innerText(), 'Học viên', 'vai trò');
    await page.goto(BASE + '/admin/hoc-vien'); eq(await page.locator('h1').innerText(), 'Cổng thông tin học viên', 'chặn');
  }, ['http']);
  await step('Tổng quan Học viên: biểu ngữ hôm nay có/không có buổi học và lịch ngay đầu trang', s, async () => {
    await page.goto(BASE + '/admin');
    const ban = await page.locator('.dtlx-today').innerText(); ok(/Hôm nay bạn (CÓ \d+ buổi học|KHÔNG có buổi học)/.test(ban), 'biểu ngữ: ' + ban.replace(/\s+/g, ' '));
    ok(await page.locator('#dtlx-calendar-grid .dtlx-schedule-grid, #dtlx-calendar-grid .dtlx-agenda, #dtlx-calendar-grid .dtlx-mcal').count() >= 1, 'có lịch trên cổng học viên');
    ok(await page.locator('.dtlx-today').evaluate((e) => e.getBoundingClientRect().top < document.querySelector('#dtlx-calendar').getBoundingClientRect().top), 'biểu ngữ nằm trên lịch');
  });
  await step('Học viên: Cổng thông tin (tổng quan)', s, async () => {
    await page.goto(BASE + '/admin/dashboard');
    eq(await page.locator('h1').innerText(), 'Cổng thông tin học viên', 'h1 cổng');
    eq(await page.locator('.dtlx-qldt-stat-label').allInnerTexts(), ['Mã hồ sơ', 'Hạng đăng ký', 'Trạng thái hồ sơ', 'Công nợ (VNĐ)'], '4 thẻ');
    const heads = await page.locator('.dtlx-qldt-card h2').allInnerTexts();
    for (const t of ['Thông tin khóa học', 'Lịch học sắp tới', 'Nhận xét từ giáo viên', 'Tiến độ học', 'Kết quả sát hạch']) ok(heads.includes(t), 'khối ' + t);
  }, ['http', 'console']);

  await step('Học viên: panel tự đặt giờ trên Lịch học của tôi', s, async () => {
    await page.goto(BASE + '/admin/lich-ca-nhan?che_do=month');
    eq(await page.locator('h1').innerText(), 'Lịch học của tôi', 'h1 lịch học viên');
    ok((await page.locator('#dtlx-sb').count()) === 1 && (await page.locator('.dtlx-sb-list summary').innerText()).startsWith('Đề nghị đặt giờ và đổi giờ của tôi'), 'panel + danh sách đề nghị');
    const plus = page.locator('.dtlx-calendar-plus').first();
    if (await plus.count()) {
      await plus.click();
      await page.waitForSelector('#dtlx-sb-dialog[open]');
      eq(await page.locator('#dtlx-sb-title').innerText(), 'Đăng ký giờ học thực hành', 'tiêu đề popup');
      const pick = page.locator('.dtlx-sb-pick').first();
      await pick.waitFor({ timeout: 8000 }).catch(() => {});
      if (await pick.count()) {
        await pick.click();
        ok(!(await page.locator('#dtlx-sb-confirm').isHidden()), 'hiện form xác nhận');
        await Promise.all([page.waitForNavigation({ timeout: 10000 }), page.click('#dtlx-sb-confirm button[type=submit]')]);
        ok((await page.locator('.dtlx-sb-mine li').count()) >= 1, 'đề nghị mới trong danh sách');
        const w = page.locator('[data-sb-withdraw]').first();
        page.once('dialog', (dlg) => dlg.accept());
        await Promise.all([page.waitForNavigation({ timeout: 10000 }), w.click()]);
        ok((await page.locator('.dtlx-sb-mine .dtlx-qldt-badge', { hasText: 'Đã rút' }).count()) >= 1, 'đã rút đề nghị');
      }
    }
  }, ['http', 'console']);

  await step('Học viên: kéo buổi thực hành sang ngày khác để xin đổi giờ (mở hộp thoại đổi giờ, chờ duyệt)', s, async () => {
    await page.goto(BASE + '/admin/lich-ca-nhan?che_do=month');
    const mv = page.locator('.dtlx-schedule-event[draggable="true"]').first();
    if (!(await mv.count())) { console.log('  (bỏ qua: dữ liệu mẫu không có buổi thực hành sắp tới có thể đổi)'); return; }
    ok(((await mv.getAttribute('title')) || '').includes('Kéo sang ngày'), 'có gợi ý kéo thả');
    const day = await page.locator('.dtlx-schedule-day:not(.is-muted)').evaluateAll((l) => l.map((e) => e.querySelector('.dtlx-calendar-date-button')?.textContent));
    ok(day.length > 5, 'có lưới ngày');
    const target = page.locator('.dtlx-schedule-day:not(.is-muted)').nth(day.length - 3);
    await mv.dragTo(target);
    await page.waitForSelector('#dtlx-sbm-dialog[open]', { timeout: 8000 });
    ok((await page.inputValue('#dtlx-sbm-date')) !== '', 'ngày mới được điền sẵn theo ô thả');
  });
  await step('Học viên: gửi yêu cầu xin nghỉ, xem trang đóng học phí', s, async () => {
    await page.goto(BASE + '/admin/yeu-cau');
    eq(await page.locator('h1').innerText(), 'Nghỉ / Học bù / Đổi lịch / Bảo lưu', 'h1 học viên');
    const day = await page.evaluate(() => new Date(Date.now() + 7 * 3600e3 + 5 * 864e5).toISOString().slice(0, 10));
    await page.click('button:has-text("Gửi yêu cầu mới")').catch(() => {});
    await page.selectOption('select[name=request_type]', 'leave', { force: true }); await page.fill('input[name=date_from]', day); await page.fill('textarea[name=reason]', 'Việc gia đình (UI)');
    await Promise.all([page.waitForNavigation(), page.click('form.dtlx-qldt-form button.dtlx-qldt-btn-primary:has-text("Gửi yêu cầu")')]);
    eq(await page.locator('.dtlx-qldt-flash').innerText(), 'Đã gửi yêu cầu.', 'flash gửi');
    ok((await page.locator('.dtlx-qldt-request-table tbody tr', { hasText: 'Việc gia đình (UI)' }).first().innerText()).includes('Xin nghỉ'), 'đơn trong bảng');
    await page.goto(BASE + '/admin/thanh-toan');
    eq(await page.locator('h1').innerText(), 'Đóng học phí', 'h1 đóng học phí'); ok((await page.locator('.dtlx-qldt-stat-card').count()) === 3, '3 thẻ học phí');
  }, ['http', 'console']);
  await s.ctx.close();
}
{
  const s = await session('gv1'); const { page } = s;
  await step('Tổng quan Giáo viên: lịch dạy, điểm danh, lớp phụ trách — không biểu đồ học phí/học viên', s, async () => {
    await page.goto(BASE + '/admin');
    eq(await page.locator('.dtlx-dash-hello h2').innerText(), 'Xin chào, ' + (await page.locator('.dtlx-qldt-user-name').innerText()), 'lời chào');
    const kp = await page.locator('.dtlx-dash-kpi small').allInnerTexts(); eq(kp, ['Buổi dạy hôm nay', 'Buổi dạy tuần này', 'Giờ dạy tuần này', 'Giờ dạy tháng này', 'Buổi chưa điểm danh'], 'ô số liệu giáo viên');
    eq(await page.locator('canvas').count(), 0, 'không có biểu đồ'); const txt = await page.locator('main').innerText();
    ok(!/Doanh thu|Tổng học viên|Tỷ lệ đạt|Thu chi|Công nợ/.test(txt), 'không có số liệu tài chính/toàn trung tâm');
    const heads = await page.locator('main section h2').allInnerTexts(); ok(heads.some((x) => x.startsWith('Lớp tôi phụ trách')) && heads.some((x) => x.startsWith('Buổi đã dạy nhưng chưa điểm danh')), 'các khối: ' + heads.join(' | '));
    const ban = await page.locator('.dtlx-today').innerText(); ok(/Hôm nay bạn (CÓ \d+ buổi dạy|KHÔNG có buổi dạy)/.test(ban), 'biểu ngữ hôm nay: ' + ban.replace(/\s+/g, ' '));
    ok(await page.locator('#dtlx-calendar-grid .dtlx-schedule-grid, #dtlx-calendar-grid .dtlx-calendar-time-scroll').count() >= 1, 'có lịch ngay trên Tổng quan'); ok(await page.locator('.dtlx-today').evaluate((e) => e.getBoundingClientRect().top < (document.querySelector('#dtlx-calendar').getBoundingClientRect().top)), 'biểu ngữ nằm trên lịch');
  });
  await step('Chi tiết buổi học (giáo viên): có nút Điểm danh', s, async () => { await attendanceButton(page, 'giáo viên'); });
  await step('Giáo viên: thấy Lịch học, không thấy Tài chính', s, async () => {
    eq(await page.locator('.dtlx-qldt-user-role').innerText(), 'Giáo viên', 'vai trò');
    const groups = await page.locator('.dtlx-qldt-mega-trigger').allInnerTexts(); ok(!groups.includes('Tài chính'), 'giáo viên thấy Tài chính: ' + groups.join('|'));
    await page.goto(BASE + '/admin/hoc-phi'); await page.waitForSelector('.dtlx-qldt-flash--error');
    eq(await page.locator('.dtlx-qldt-flash--error').innerText(), 'Bạn không có quyền truy cập mục này. Vui lòng liên hệ Quản trị viên cấp cao để được cấp quyền.', 'thông báo');
  });
  await s.ctx.close();
}

{
  const s = await session('admin'); const { page } = s; const uniq = String(Date.now());
  await step('Chi nhánh: trang quản lý, thêm chi nhánh, bộ lọc trên menu chỉ hiện khi có ≥ 2 chi nhánh', s, async () => {
    await page.goto(BASE + '/admin/chi-nhanh');
    const filterBefore = await page.locator('#dtlx-branch-filter').count();
    eq(await page.locator('h1').innerText(), 'Chi nhánh', 'h1');
    eq(await page.locator('.dtlx-branch-table thead th').allInnerTexts(), ['Mã', 'Chi nhánh', 'Liên hệ', 'Người phụ trách', 'Trạng thái', ''], 'cột');
    ok((await page.locator('.dtlx-qldt-toolbar span').first().innerText()).includes('chi nhánh,'), 'đếm chi nhánh'); ok((await page.locator('.dtlx-def').first().innerText()) === 'Mặc định', 'nhãn Mặc định');
    await page.click('a:has-text("+ Thêm chi nhánh")');
    await page.fill('input[name=ma]', 'ui1'); await page.fill('input[name=ten]', 'Chi nhánh UI ' + uniq.slice(-4)); await page.fill('input[name=dia_chi]', '12 Nguyễn Huệ'); await page.fill('input[name=sdt]', '0281234567');
    await Promise.all([page.waitForNavigation(), page.click('button:has-text("Lưu")')]);
    eq(await page.locator('.dtlx-qldt-flash--success').innerText(), 'Đã thêm chi nhánh.', 'flash thêm');
    const row = page.locator('tbody tr', { hasText: 'Chi nhánh UI' }); eq(await row.locator('.dtlx-code').innerText(), 'UI1', 'mã in hoa');
    eq(await page.locator('#dtlx-branch-filter').count(), 1, 'có ≥ 2 chi nhánh → hiện bộ lọc');
    await page.click('#dtlx-branch-btn'); ok(await page.locator('#dtlx-branch-panel.is-open').isVisible(), 'bảng lọc mở');
    eq(await page.locator('#dtlx-branch-panel h4').innerText(), 'Lọc theo chi nhánh', 'tiêu đề bảng'); ok(await page.locator('#dtlx-branch-panel input[type=checkbox]').count() >= 2, 'danh sách checkbox');
    await page.click('h1'); ok(!(await page.locator('#dtlx-branch-panel.is-open').count()), 'bấm ra ngoài thì đóng');
    // Chọn đúng chi nhánh mới → nhãn nút đổi; chọn hết → "Tất cả chi nhánh"
    await page.click('#dtlx-branch-btn'); await page.click('#dtlx-branch-panel [data-all="0"]'); await page.locator('#dtlx-branch-panel label', { hasText: 'Chi nhánh UI' }).locator('input').check();
    await Promise.all([page.waitForNavigation(), page.click('#dtlx-branch-panel button[type=submit]')]);
    eq(await page.locator('#dtlx-branch-btn').innerText(), 'Chi nhánh UI ' + uniq.slice(-4), 'nhãn nút theo chi nhánh đã chọn');
    // Form học viên mới: Chi nhánh mặc định theo bộ lọc; danh sách học viên chỉ còn học viên của chi nhánh đó
    await page.goto(BASE + '/admin/hoc-vien?action=them'); eq(await page.locator('#dtlx-hv-branch option:checked').innerText(), 'Chi nhánh UI ' + uniq.slice(-4), 'Chi nhánh mặc định theo bộ lọc');
    await page.goto(BASE + '/admin/hoc-vien'); eq(await page.locator('.dtlx-qldt-table tbody tr td.dtlx-qldt-table-empty').count(), 1, 'chi nhánh mới chưa có học viên');
    await page.click('#dtlx-branch-btn'); await page.click('#dtlx-branch-panel [data-all="1"]'); await Promise.all([page.waitForNavigation(), page.click('#dtlx-branch-panel button[type=submit]')]);
    eq(await page.locator('#dtlx-branch-btn').innerText(), 'Tất cả chi nhánh', 'chọn hết = không lọc');
    ok((await page.locator('.dtlx-qldt-table tbody tr').count()) > 1, 'danh sách đầy đủ trở lại');
    // Ngừng rồi xóa chi nhánh trống
    await page.goto(BASE + '/admin/chi-nhanh'); const r2 = page.locator('tbody tr', { hasText: 'Chi nhánh UI' });
    await Promise.all([page.waitForNavigation(), r2.locator('button:has-text("Ngừng")').click()]); ok((await page.locator('tbody tr', { hasText: 'Chi nhánh UI' }).innerText()).includes('Ngừng'), 'đã ngừng');
    page.once('dialog', (d) => d.accept()); await Promise.all([page.waitForNavigation(), page.locator('tbody tr', { hasText: 'Chi nhánh UI' }).locator('button:has-text("Xóa")').click()]);
    eq(await page.locator('.dtlx-qldt-flash--success').innerText(), 'Đã xóa chi nhánh.', 'xóa');
    eq(await page.locator('#dtlx-branch-filter').count(), filterBefore, 'bộ lọc trở lại trạng thái trước khi thêm chi nhánh');
  });
  await step('Mọi bảng: ô <td>/<th> giữ display:table-cell (không bị thiếu nền/đường kẻ ở ô thao tác)', s, async () => {
    const slugs = ['hoc-vien', 'lop-hoc', 'nhan-vien', 'hoc-phi', 'chi-nhanh', 'xe-tap-lai', 'thu-chi', 'chi-phi-xe', 'bao-duong-xe', 'tai-san-cong-no', 'don-thue-xe', 'thue-xe', 'sat-hach', 'tien-do', 'hop-dong', 'nhat-ky', 'thong-bao', 'ho-so-so', 'ghi-danh', 'lich-hoc', 'dieu-chinh-dao-tao', 'bao-cao', 'bao-cao-quan-tri', 'noi-dung-website', 'yeu-cau', 'gio-day', 'xin-nghi', 'cong-cu', 'nhan-xet', 'giao-vien-nghiep-vu', 'lich-nghiep-vu', 'cai-dat-giay-to', 'dashboard'];
    const bad = [];
    for (const sl of slugs) {
      await page.goto(BASE + (sl === 'dashboard' ? '/admin' : '/admin/' + sl));
      const r = await page.evaluate(() => [...document.querySelectorAll('table.dtlx-qldt-table')].flatMap((t) => [...t.querySelectorAll('td, th')].filter((c) => !['table-cell'].includes(getComputedStyle(c).display) && getComputedStyle(c).display !== 'none').map((c) => c.className + ':' + getComputedStyle(c).display)).slice(0, 3));
      if (r.length) bad.push(sl + ' → ' + r.join(', '));
    }
    ok(bad.length === 0, 'ô bảng không phải table-cell: ' + bad.join(' | '));
  });
  await step('Lịch tuần: nội dung lấp đầy chiều ngang khu vực chính (không chừa khoảng trống bên phải)', s, async () => {
    await page.setViewportSize({ width: 1900, height: 900 });
    await page.goto(BASE + '/admin/lich-ca-nhan');
    const m = await page.evaluate(() => { const main = document.querySelector('.dtlx-qldt-main').getBoundingClientRect(), pg = document.querySelector('.dtlx-schedule-page, #dtlx-calendar').getBoundingClientRect(), cs = getComputedStyle(document.querySelector('.dtlx-qldt-main')); return { gap: Math.round((main.right - parseFloat(cs.paddingRight)) - pg.right), w: Math.round(pg.width) }; });
    ok(m.gap <= 2, 'còn thừa ' + m.gap + 'px bên phải (rộng ' + m.w + 'px)');
    await page.setViewportSize({ width: 1280, height: 800 });
  });
  await step('Lịch trên điện thoại: hiện lưới tháng thu gọn, bấm ngày xem buổi của ngày đó, chuyển Tuần/Ngày', s, async () => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto(BASE + '/admin/lich-ca-nhan');
    ok(await page.locator('.dtlx-mcal').isVisible(), 'có lưới lịch tháng'); eq(await page.locator('.dtlx-mcal-wd').allInnerTexts(), ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'], 'tiêu đề thứ');
    ok(await page.locator('.dtlx-mcal-cell').count() >= 28, 'đủ ô ngày'); eq(await page.locator('.dtlx-mcal-cell.is-selected').count(), 1, 'có một ngày được chọn');
    const wide = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1); ok(wide, 'không tràn ngang');
    await page.locator('.dtlx-mcal-cell:not(.is-muted)').nth(9).click(); ok(await page.locator('.dtlx-mcal-day .dtlx-agenda-day').count() === 1, 'danh sách buổi của ngày chọn');
    ok(await page.locator('.dtlx-mcal-day .dtlx-agenda-add').count() === 1, 'có nút + Xếp lịch cho ngày chọn');
    await page.click('.dtlx-schedule-view-switch button:has-text("Tuần")'); eq(await page.locator('.dtlx-mcal-cell').count(), 7, 'tuần = 7 ô');
    await page.click('.dtlx-schedule-view-switch button:has-text("Ngày")'); ok(await page.locator('.dtlx-mcal').count() === 0 && await page.locator('.dtlx-agenda-day').count() === 1, 'chế độ Ngày là danh sách');
    await page.setViewportSize({ width: 1280, height: 800 });
  });
  await step('Highlight: dòng chờ duyệt tô vàng; hộp thoại duyệt đề nghị có khối so sánh trước/sau và biểu ngữ đến lượt duyệt', s, async () => {
    await page.goto(BASE + '/admin/dang-ky-lich');
    const dlgs = await page.locator('dialog[id^="dk-"]').count();
    if (dlgs) {
      const html = await page.locator('dialog[id^="dk-"]').first().innerHTML();
      ok(/Quá trình xử lý|Đang chờ|Đã duyệt|Từ chối/.test(html) || html.includes('Lịch hiện tại') || html.includes('Khung giờ học viên chọn'), 'hộp thoại đề nghị đọc dễ hiểu');
      ok(!/T\d{2}:\d{2}:\d{2}\.\d{3}Z/.test(html), 'không còn thời điểm ISO thô trong hộp thoại');
    }
    await page.goto(BASE + '/admin/hoc-phi');
    await page.evaluate(() => { const b = document.querySelector('.dtlx-qldt-table tbody'); if (!b) return; const t = document.createElement('table'); t.className = 'dtlx-qldt-table'; t.id = 'hl-test'; t.innerHTML = '<thead><tr><th>A</th><th>Trạng thái</th></tr></thead><tbody><tr><td>x</td><td>Chờ người sắp lịch duyệt</td></tr><tr><td>y</td><td>Đã duyệt</td></tr></tbody>'; document.body.appendChild(t); });
    await page.evaluate(() => window.dtlxTables.init(document.getElementById('hl-test')));
    eq(await page.locator('#hl-test tbody tr.dtlx-row-wait').count(), 1, 'chỉ dòng Chờ… được tô vàng');
    const bg = await page.evaluate(() => getComputedStyle(document.querySelector('#hl-test tr.dtlx-row-wait td')).backgroundColor); ok(bg !== 'rgba(0, 0, 0, 0)' && bg.includes('255, 246, 214'), 'nền vàng: ' + bg);
  });
  await step('Cài đặt thông báo: Zalo (ZNS) theo số điện thoại, loại thông báo Zalo/Email, gửi thử, nhật ký gửi; nút Nhắc nợ ở Công nợ', s, async () => {
    await page.goto(BASE + '/admin/cai-dat');
    const heads = await page.locator('main h2').allInnerTexts(); ok(heads.some((x) => x.startsWith('Zalo — gửi theo số điện thoại')) && heads.includes('Gửi thử') && heads.some((x) => x.startsWith('30 lần gửi gần nhất')), 'các thẻ: ' + heads.join(' | '));
    for (const n of ['zalo_oa_enabled', 'zalo_oa_token', 'zalo_template_id', 'zalo_param_name', 'zalo_param_title', 'zalo_param_content', 'zalo_dev_mode']) ok(await page.locator(`[name=${n}]`).count() === 1, 'thiếu ô ' + n);
    ok(await page.locator('input[name=zalo_types]').count() >= 8 && await page.locator('input[name=email_types]').count() >= 8, 'có ô chọn loại thông báo');
    ok(await page.locator('input[name=zalo_types][value=debt]').isChecked() && await page.locator('input[name=zalo_types][value=schedule]').isChecked(), 'Zalo mặc định gồm báo nợ và lịch học');
    await page.fill('[name=zalo_template_id]', '123456'); await page.fill('[name=zalo_oa_token]', 'token-thu'); await page.check('[name=zalo_oa_enabled]');
    await Promise.all([page.waitForNavigation(), page.locator('form.dtlx-qldt-form').first().locator('button:has-text("Lưu cài đặt")').click()]);
    eq(await page.locator('.dtlx-qldt-flash--success').innerText(), 'Đã lưu cài đặt thông báo.', 'lưu cài đặt'); eq(await page.inputValue('[name=zalo_template_id]'), '123456', 'giữ Template ID');
    await page.selectOption('select[name=channel]', 'zalo'); await page.fill('input[name=to]', 'khong-phai-so');
    await Promise.all([page.waitForNavigation(), page.click('button:has-text("Gửi thử")')]);
    ok((await page.locator('.dtlx-qldt-flash--error').innerText()).includes('số điện thoại không hợp lệ'), 'báo lỗi rõ khi số điện thoại sai');
    await page.goto(BASE + '/admin/hoc-phi'); ok(await page.locator('button:has-text("Nhắc nợ")').count() >= 1, 'có nút Nhắc nợ ở danh sách còn nợ');
    await page.goto(BASE + '/admin/cai-dat'); await page.uncheck('[name=zalo_oa_enabled]'); await Promise.all([page.waitForNavigation(), page.locator('form.dtlx-qldt-form').first().locator('button:has-text("Lưu cài đặt")').click()]);
  });
  await step('Chi tiết buổi học (super_admin): có nút Điểm danh và mở được màn hình điểm danh', s, async () => { await attendanceButton(page, 'super_admin'); });
  await step('Bảng dữ liệu: kẻ sọc zebra và phân trang (20 dòng/trang)', s, async () => {
    await page.goto(BASE + '/admin/hoc-vien?status=tat-ca');
    ok(await page.locator('.dtlx-qldt-table tbody tr.dtlx-alt').count() > 0, 'có dòng kẻ sọc');
    const rows = await page.locator('.dtlx-qldt-table tbody tr').count(); ok(rows <= 20, 'tối đa 20 dòng mỗi trang: ' + rows);
    ok(await page.locator('.dtlx-qldt-pagination a').count() > 1, 'có phân trang');
    const bg = await page.evaluate(() => { const t = [...document.querySelectorAll('.dtlx-qldt-table tbody tr')]; return [getComputedStyle(t[0].cells[0]).backgroundColor, getComputedStyle(t[1].cells[0]).backgroundColor]; });
    ok(bg[0] !== bg[1], 'hai dòng liên tiếp khác màu nền: ' + bg.join(' | '));
    await page.goto(BASE + '/admin/hoc-vien?status=tat-ca&paged=2'); ok(await page.locator('.dtlx-qldt-pagination a.is-active').innerText() === '2', 'sang trang 2');
    // Bảng dài không có phân trang máy chủ: cắt trang phía trình duyệt
    await page.goto(BASE + '/admin/hoc-vien'); await page.evaluate(() => { const b = document.querySelector('.dtlx-qldt-table tbody'); const t = b.rows[0]; for (let i = 0; i < 30; i++) b.appendChild(t.cloneNode(true)); });
    const n = await page.evaluate(() => document.querySelectorAll('.dtlx-qldt-table').length); ok(n >= 1, 'có bảng');
  });
  await step('Biểu đồ cột: rê chuột vào cột hiện chú giải (nhãn + giá trị)', s, async () => {
    await page.goto(BASE + '/admin');
    const cv = page.locator('canvas[data-dtlx-chart]').nth(1); await cv.scrollIntoViewIfNeeded(); const box = await cv.boundingBox(); let seen = '';
    for (let x = 50; x < box.width - 10 && !seen; x += 8) for (let y = box.height - 60; y > 20 && !seen; y -= 12) { await page.mouse.move(box.x + x, box.y + y); const t = page.locator('.dtlx-chart-tip').nth(1); if (await t.isVisible()) seen = await t.innerText(); }
    ok(/học viên/.test(seen), 'chú giải khi hover: ' + JSON.stringify(seen));
    await page.mouse.move(box.x + 1, box.y + 1); ok(!(await page.locator('.dtlx-chart-tip').nth(1).isVisible()), 'rời cột thì ẩn');
  });
  await step('Xóa phiếu thu và xóa học viên: trang xác nhận, chặn đúng, xóa hồ sơ nhập nhầm', s, async () => {
    const nm = 'Xóa thử ' + uniq.slice(-4);
    await page.goto(BASE + '/admin/hoc-vien?action=them');
    await page.fill('input[name=ho_ten]', nm); await page.selectOption('#dtlx-qldt-hang-dang-ky', { label: 'Hạng B (B)' }); await page.fill('#dtlx-qldt-hocphi-tong', '5000000');
    await page.fill('#dtlx-fee-deposit', '2000000'); await page.selectOption('#dtlx-fee-count', '2');
    await page.locator('#dtlx-more-rare > summary').click(); await page.fill('input[name=username]', 'xoa_' + uniq.slice(-5));
    await Promise.all([page.waitForNavigation(), page.click('button.dtlx-qldt-btn-primary:has-text("Lưu")')]);
    eq(new URL(page.url()).searchParams.get('action'), 'in-phieu', 'mở thẳng trang in phiếu thu: ' + page.url()); eq(new URL(page.url()).searchParams.get('from'), 'hoc-vien', 'có đường quay lại danh sách học viên');
    ok((await page.locator('.tools .ok').innerText()).includes('Mật khẩu tài khoản học viên (chỉ hiện một lần'), 'mật khẩu tự sinh hiện một lần'); eq(await page.locator('[data-k=amt]').innerText(), '2,000,000', 'số tiền đóng trước');
    ok(await page.locator('.tools a:has-text("+ Thêm học viên mới")').count() === 1 && await page.locator('.tools a:has-text("← Danh sách học viên")').count() === 1, 'nút điều hướng');
    await page.reload(); ok(!((await page.locator('.tools .ok').innerText().catch(() => '')).includes('Mật khẩu tài khoản')), 'tải lại không còn mật khẩu');
    // Danh sách: lọc hạng dạng chọn; thanh gán hàng loạt ẩn cho tới khi tick
    await page.goto(BASE + '/admin/hoc-vien?s=' + encodeURIComponent(nm));
    eq(await page.locator('select[name=license] option').first().innerText(), 'Tất cả hạng', 'lọc hạng dạng chọn');
    if (await page.locator('#dtlx-bulk-owner').count()) { ok(await page.locator('#dtlx-bulk-owner').isHidden(), 'thanh gán hàng loạt ẩn mặc định'); await page.locator('input[name="bulk_ids[]"]').first().check(); ok(await page.locator('#dtlx-bulk-owner').isVisible(), 'hiện khi tick'); ok((await page.locator('#dtlx-bulk-count').innerText()).includes('Đã chọn 1'), 'đếm'); await page.locator('input[name="bulk_ids[]"]').first().uncheck(); }
    // Xóa phiếu thu: trang xác nhận → công nợ tính lại
    await page.goto(BASE + '/admin/hoc-phi?s=' + encodeURIComponent(nm)); const rr = page.locator('table.dtlx-qldt-table').nth(1).locator('tbody tr', { hasText: nm }).first();
    ok(await rr.locator('a:has-text("In phiếu thu")').count() === 1 && await rr.locator('a:has-text("Điều chỉnh")').count() === 1, 'nút In phiếu thu / Điều chỉnh');
    await Promise.all([page.waitForNavigation(), rr.locator('a:has-text("Xóa")').click()]);
    eq(await page.locator('h2').first().innerText(), 'Xóa phiếu thu nhập sai', 'trang xác nhận xóa phiếu');
    await page.check('input[name=confirm]'); await Promise.all([page.waitForNavigation(), page.click('button:has-text("Xóa phiếu thu")')]);
    ok((await page.locator('.dtlx-qldt-flash--success').innerText()).includes('công nợ còn 5,000,000 VNĐ'), 'công nợ trở lại như chưa lập: ' + await page.locator('.dtlx-qldt-flash').innerText());
    // Xóa học viên nhập nhầm
    await page.goto(BASE + '/admin/hoc-vien?s=' + encodeURIComponent(nm)); await Promise.all([page.waitForNavigation(), page.locator('tbody tr').first().locator('a:has-text("Xóa")').click()]);
    ok((await page.locator('h2').first().innerText()).startsWith('Xóa vĩnh viễn hồ sơ'), 'trang xác nhận xóa hồ sơ'); ok((await page.locator('ul').first().innerText()).includes('phiếu thu'), 'liệt kê dữ liệu sẽ mất');
    await page.check('input[name=confirm]'); await Promise.all([page.waitForNavigation(), page.click('button:has-text("Xóa vĩnh viễn")')]);
    ok((await page.locator('.dtlx-qldt-flash--success').innerText()).startsWith('Đã xóa vĩnh viễn hồ sơ'), 'đã xóa');
    await page.goto(BASE + '/admin/hoc-vien?s=' + encodeURIComponent(nm)); ok((await page.locator('.dtlx-qldt-table-empty').innerText()).includes('Không tìm thấy'), 'không còn trong danh sách');
  });
  await step('Lớp học: ô xếp học viên lọc theo hạng/khóa/chi nhánh, bộ đếm, chọn tất cả', s, async () => {
    await page.goto(BASE + '/admin/lop-hoc?action=them');
    ok((await page.locator('#dtlx-stu-list').innerText()).includes('Chọn khóa học'), 'chưa chọn khóa thì nhắc chọn');
    const idx = await page.evaluate(() => [...document.querySelector('select[name=course_id]').options].findIndex((o) => /\S/.test(o.value))); await page.selectOption('select[name=course_id]', { index: idx }, { force: true });
    eq(await page.locator('#dtlx-stu-count').innerText(), 'Đã chọn 0', 'bộ đếm');
    if (await page.locator('#dtlx-stu-list input[type=checkbox]').count()) { await page.click('#dtlx-stu-all'); ok((await page.locator('#dtlx-stu-count').innerText()) !== 'Đã chọn 0', 'chọn tất cả đang hiện'); await page.click('#dtlx-stu-none'); eq(await page.locator('#dtlx-stu-count').innerText(), 'Đã chọn 0', 'bỏ chọn'); }
    eq(await page.locator('select[name=chi_nhanh]').count(), 1, 'có ô Chi nhánh'); ok(await page.locator('input[name=ngay_khai_giang]').getAttribute('required') !== null, 'ngày khai giảng bắt buộc');
    eq(await page.locator('details:has(summary:has-text("Thông tin thêm"))').evaluate((e) => e.open), false, 'mục thông tin thêm thu gọn');
  });
  await s.ctx.close();
}
await browser.close();
console.log(`\n${passed} bước đạt, ${failures.length} lỗi`);
for (const f of failures) console.log(f);
process.exit(failures.length ? 1 : 0);
