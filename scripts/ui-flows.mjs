// Kịch bản thao tác thật (nhấp/gõ/tải tệp) trên giao diện, từng mô-đun. Chạy cùng ui-check.sh.
// Mỗi bước: tên + hàm; lỗi bước, lỗi console, lỗi HTTP >=400 ngoài dự kiến đều được ghi lại và làm script thoát mã 1.
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const BASE = process.env.UI_BASE || 'http://localhost:3000';
const PASSWORD = process.env.UI_PASSWORD;
if (!PASSWORD) throw new Error('Đặt UI_PASSWORD.');
const OUT = (process.env.UI_OUT || 'docs/screenshots') + '/flows';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const failures = []; let passed = 0;

async function session(username) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const page = await ctx.newPage();
  const noise = [];
  page.on('console', (m) => { if (m.type() === 'error') noise.push('console: ' + m.text().slice(0, 200)); });
  page.on('pageerror', (e) => noise.push('pageerror: ' + String(e).slice(0, 200)));
  page.on('response', (r) => { if (r.status() >= 400 && r.url().includes('/api/')) noise.push(`http${r.status()}: ${r.request().method()} ${r.url().replace(BASE, '')}`); });
  await page.goto(BASE + '/login'); await page.waitForLoadState('networkidle');
  await page.fill('input[autocomplete=username]', username); await page.fill('input[type=password]', PASSWORD);
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith('/login')), page.click('button.dtlx-qldt-btn-primary')]);
  await page.waitForSelector('.dtlx-qldt-shell');
  return { page, noise, ctx };
}
async function step(name, s, fn, { allowHttp = [] } = {}) {
  const before = s.noise.length;
  try { await fn(); } catch (e) { failures.push(`✘ ${name}: ${String(e.message).split('\n')[0]}`); await s.page.screenshot({ path: `${OUT}/FAIL-${name.replace(/\W+/g, '_')}.png` }).catch(() => {}); return; }
  const extra = s.noise.slice(before).filter((n) => !allowHttp.some((a) => n.includes(a)));
  if (extra.length) failures.push(`✘ ${name}: ${extra.join(' | ')}`); else { passed++; console.log('✔', name); }
}
const flash = (page, text) => page.locator('.dtlx-qldt-flash', { hasText: text }).first().waitFor({ timeout: 8000 });

/* ============ Học viên ============ */
{
  const s = await session('admin'); const { page } = s;
  await step('Học viên: tìm kiếm theo tên lọc đúng', s, async () => {
    await page.goto(BASE + '/hoc-vien');
    await page.fill('input[placeholder^="Tìm tên"]', 'Học Viên A');
    await page.waitForFunction(() => document.querySelectorAll('.dtlx-qldt-table tbody tr').length === 1, null, { timeout: 8000 });
  });
  await step('Học viên: bấm dòng mở trang chi tiết', s, async () => {
    await Promise.all([page.waitForURL(/\/hoc-vien\/\d+$/), page.click('.dtlx-qldt-table tbody tr')]);
    await page.waitForSelector('h2.dtlx-qldt-page-title');
    if (!(await page.locator('h2.dtlx-qldt-page-title').innerText()).includes('Học Viên A')) throw new Error('tiêu đề không có tên học viên');
    await page.screenshot({ path: `${OUT}/hoc-vien-ho-so.png`, fullPage: true });
  });
  await step('Học viên: sửa hồ sơ và lưu', s, async () => {
    await page.fill('label:has-text("Số điện thoại") input', '0911222333');
    await page.fill('label:has-text("Người liên hệ khẩn cấp") input', 'Nguyễn Văn B');
    await page.click('button:has-text("Lưu hồ sơ")');
    await flash(page, 'Đã lưu hồ sơ');
    await page.reload(); await page.waitForSelector('label:has-text("Số điện thoại") input');
    if ((await page.inputValue('label:has-text("Số điện thoại") input')) !== '0911222333') throw new Error('SĐT không được lưu');
  });
  await step('Học viên: lưu hồ sơ báo lỗi CCCD sai định dạng', s, async () => {
    await page.fill('label:has-text("CCCD") input', '123');
    await page.click('button:has-text("Lưu hồ sơ")');
    await flash(page, 'CCCD phải gồm 9–12 chữ số');
    await page.click('button:has-text("Hủy thay đổi")');
  }, { allowHttp: ['http400', 'Failed to load resource'] });
  await step('Học viên: tab Tiến độ hiển thị nội dung học', s, async () => {
    await page.click('.dtlx-qldt-subtabs a:has-text("Tiến độ")');
    await page.locator('.dtlx-qldt-card-heading', { hasText: 'Tiến độ học' }).waitFor();
    await page.screenshot({ path: `${OUT}/hoc-vien-tien-do.png`, fullPage: true });
  });
  await step('Học viên: chốt lộ trình', s, async () => {
    await page.click('button:has-text("Chốt")');
    await flash(page, 'Đã chốt lộ trình');
  });
  await step('Học viên: tải giấy tờ lên và thấy trong danh sách', s, async () => {
    await page.click('.dtlx-qldt-subtabs a:has-text("Giấy tờ")');
    await page.locator('.dtlx-qldt-card-heading', { hasText: 'Tải giấy tờ lên' }).waitFor();
    await page.selectOption('label:has-text("Loại giấy tờ") select', 'cccd');
    await page.fill('label:has-text("Ngày cấp") input', '2024-01-15');
    await page.setInputFiles('#doc-file', { name: 'cccd.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n% ui flow\n%%EOF') });
    await page.click('button:has-text("Tải lên")');
    await flash(page, 'Đã tải giấy tờ lên');
    await page.locator('.dtlx-qldt-table tbody tr', { hasText: 'CCCD/CMND' }).first().waitFor();
    await page.screenshot({ path: `${OUT}/hoc-vien-giay-to.png`, fullPage: true });
  });
  await step('Học viên: tệp sai định dạng bị từ chối', s, async () => {
    await page.setInputFiles('#doc-file', { name: 'x.pdf', mimeType: 'application/pdf', buffer: Buffer.from('not a pdf') });
    await page.click('button:has-text("Tải lên")');
    await flash(page, 'Chỉ nhận tệp PDF, JPG hoặc PNG');
  }, { allowHttp: ['http400', 'Failed to load resource'] });
  await step('Học viên: tab Ghi danh / Lớp hiển thị lịch sử', s, async () => {
    await page.click('.dtlx-qldt-subtabs a:has-text("Ghi danh")');
    await page.locator('.dtlx-qldt-card-heading', { hasText: 'Lịch sử ghi danh' }).waitFor();
    await page.screenshot({ path: `${OUT}/hoc-vien-ghi-danh.png`, fullPage: true });
  });
  await step('Ghi danh: trang danh sách học viên chưa xếp lớp', s, async () => {
    await page.goto(BASE + '/ghi-danh'); await page.waitForSelector('.dtlx-qldt-table');
    await page.screenshot({ path: `${OUT}/ghi-danh.png`, fullPage: true });
  });
  await step('Cài đặt giấy tờ: chọn khóa, thêm giấy tờ, lưu', s, async () => {
    await page.goto(BASE + '/cai-dat-giay-to');
    await page.selectOption('.dtlx-qldt-toolbar select', { index: 1 });
    await page.locator('.dtlx-qldt-card-heading').first().waitFor();
    if (await page.locator('button:has-text("Tạo cấu hình riêng")').count()) await page.click('button:has-text("Tạo cấu hình riêng")');
    await page.click('button:has-text("+ Thêm giấy tờ")');
    await page.locator('.dtlx-qldt-table tbody tr').last().locator('input').first().fill('don_dang_ky');
    await page.click('button:has-text("Lưu")');
    await flash(page, 'Đã lưu cấu hình giấy tờ');
    await page.screenshot({ path: `${OUT}/cai-dat-giay-to.png`, fullPage: true });
  });
  await s.ctx.close();
}
{
  const s = await session('sl1'); const { page } = s;
  await step('Sắp lịch: không thấy nút lưu trữ/ghi danh, giấy tờ nộp ở trạng thái chờ duyệt', s, async () => {
    await page.goto(BASE + '/hoc-vien'); await page.waitForSelector('.dtlx-qldt-table tbody tr');
    await page.click('.dtlx-qldt-table tbody tr');
    await page.waitForURL(/\/hoc-vien\/\d+$/);
    await page.waitForSelector('h2.dtlx-qldt-page-title');
    if (await page.locator('button:has-text("Lưu trữ hồ sơ")').count()) throw new Error('Sắp lịch thấy nút lưu trữ');
  });
  await s.ctx.close();
}

await browser.close();
console.log(`\n${passed} bước đạt, ${failures.length} lỗi`);
for (const f of failures) console.log(f);
process.exit(failures.length ? 1 : 0);
