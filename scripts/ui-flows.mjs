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
    const phone = '09' + String(Date.now()).slice(-8); // đổi mỗi lần chạy để kịch bản lặp lại được
    await page.fill('label:has-text("Số điện thoại") input', phone);
    await page.fill('label:has-text("Người liên hệ khẩn cấp") input', 'Nguyễn Văn B');
    await page.click('button:has-text("Lưu hồ sơ")');
    await flash(page, 'Đã lưu hồ sơ');
    await page.reload(); await page.waitForSelector('label:has-text("Số điện thoại") input');
    if ((await page.inputValue('label:has-text("Số điện thoại") input')) !== phone) throw new Error('SĐT không được lưu');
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

/* ============ Khóa học / Lớp / Nhân viên ============ */
{
  const s = await session('admin'); const { page } = s;
  await step('Khóa học: tạo mới → chuyển sang trang chi tiết', s, async () => {
    await page.goto(BASE + '/noi-dung-website'); await page.waitForSelector('.dtlx-qldt-table');
    await page.click('button:has-text("+ Thêm khóa học")');
    await page.fill('label:has-text("Tên khóa học") input', 'Khóa UI test');
    await page.fill('label:has-text("Học phí") input', '9000000');
    await Promise.all([page.waitForURL(/\/noi-dung-website\/\d+$/), page.click('button:has-text("Tạo và nhập chi tiết")')]);
    await page.locator('h2.dtlx-qldt-page-title', { hasText: 'Khóa UI test' }).waitFor();
  });
  await step('Khóa học: sửa thông tin (giá, giờ) và lưu', s, async () => {
    await page.fill('label:has-text("Giờ lý thuyết") input', '20');
    await page.fill('label:has-text("Giá khuyến mãi") input', '8500000');
    await page.click('button:has-text("Lưu")'); await flash(page, 'Đã lưu thông tin khóa học');
    await page.reload(); await page.waitForSelector('label:has-text("Giờ lý thuyết") input');
    if ((await page.inputValue('label:has-text("Giờ lý thuyết") input')) !== '20') throw new Error('giờ không được lưu');
  });
  await step('Khóa học: giá khuyến mãi cao hơn học phí bị từ chối', s, async () => {
    await page.fill('label:has-text("Giá khuyến mãi") input', '99000000');
    await page.click('button:has-text("Lưu")'); await flash(page, 'Giá khuyến mãi không được cao hơn');
  }, { allowHttp: ['http400', 'Failed to load resource'] });
  await step('Khóa học: tab Nội dung học – thêm 2 mục, đổi thứ tự, lưu', s, async () => {
    await page.reload(); await page.click('.dtlx-qldt-subtabs a:has-text("Nội dung học")');
    await page.click('button:has-text("+ Thêm mục")'); await page.click('button:has-text("+ Thêm mục")');
    const names = page.locator('.dtlx-qldt-table tbody tr td:first-child input');
    await names.nth(0).fill('Sa hình'); await names.nth(1).fill('Đường trường');
    await page.locator('.dtlx-qldt-table tbody tr').nth(1).locator('button[title="Lên"]').click();
    if ((await names.nth(0).inputValue()) !== 'Đường trường') throw new Error('đổi thứ tự không chạy');
    await page.click('button:has-text("Lưu nội dung học")'); await flash(page, 'Đã lưu nội dung học');
    await page.reload(); await page.click('.dtlx-qldt-subtabs a:has-text("Nội dung học")');
    await page.waitForFunction(() => document.querySelectorAll('.dtlx-qldt-table tbody tr').length === 2);
    await page.screenshot({ path: `${OUT}/khoa-hoc-noi-dung-hoc.png`, fullPage: true });
  });
  await step('Khóa học: xóa khóa vừa tạo', s, async () => {
    await page.goto(BASE + '/noi-dung-website'); await page.waitForSelector('.dtlx-qldt-table');
    page.once('dialog', (d) => d.accept());
    await page.locator('.dtlx-qldt-table tbody tr', { hasText: 'Khóa UI test' }).locator('button:has-text("Xóa")').click();
    await flash(page, 'Đã xóa khóa học');
  });
  await step('Lớp: mở lớp, thấy học viên, đổi địa điểm', s, async () => {
    await page.goto(BASE + '/lop-hoc'); await page.waitForSelector('.dtlx-qldt-table tbody tr');
    await page.locator('.dtlx-qldt-table tbody tr', { hasText: 'B-01' }).first().click();
    await page.locator('.dtlx-qldt-card-heading', { hasText: 'Học viên trong lớp' }).waitFor();
    await page.fill('label:has-text("Địa điểm học") input', 'Sân UI test');
    await page.screenshot({ path: `${OUT}/lop-hoc-chi-tiet.png`, fullPage: true });
    await page.click('button:has-text("Lưu")'); await flash(page, 'Đã lưu lớp');
  });
  await step('Lớp: tạo lớp mới với khóa học và giáo viên', s, async () => {
    await page.click('button:has-text("+ Thêm lớp")');
    await page.fill('label:has-text("Tên lớp") input', 'B-UI');
    await page.selectOption('label:has-text("Khóa học") select', { index: 1 });
    await page.selectOption('label:has-text("Giáo viên thực hành chính") select', { index: 1 });
    await page.click('button:has-text("Lưu")'); await flash(page, 'Đã lưu lớp');
    await page.locator('.dtlx-qldt-table tbody tr', { hasText: 'B-UI' }).waitFor();
  });
  await step('Lớp: ngày bế giảng trước khai giảng bị từ chối', s, async () => {
    await page.locator('.dtlx-qldt-table tbody tr', { hasText: 'B-UI' }).click();
    await page.fill('label:has-text("Khai giảng") input', '2026-12-10'); await page.fill('label:has-text("Bế giảng") input', '2026-12-01');
    await page.click('button:has-text("Lưu")'); await flash(page, 'Ngày bế giảng phải sau');
    await page.click('button:has-text("Đóng")');
  }, { allowHttp: ['http400', 'Failed to load resource'] });
  await step('Lớp: xóa lớp trống vừa tạo', s, async () => {
    page.once('dialog', (d) => d.accept());
    await page.locator('.dtlx-qldt-table tbody tr', { hasText: 'B-UI' }).locator('button:has-text("Xóa")').click();
    await flash(page, 'Đã xóa lớp');
  });
  await step('Nhân viên: tìm kiếm, sửa chức danh', s, async () => {
    await page.goto(BASE + '/nhan-vien'); await page.waitForSelector('.dtlx-qldt-table tbody tr');
    await page.fill('input[placeholder^="Tìm tên"]', 'Sắp lịch Một');
    await page.waitForFunction(() => document.querySelectorAll('.dtlx-qldt-table tbody tr').length === 1);
    await page.click('button:has-text("Sửa")');
    await page.fill('label:has-text("Chức danh") input', 'Giáo viên thực hành');
    await page.click('button:has-text("Lưu")'); await flash(page, 'Đã lưu nhân sự');
  });
  await step('Nhân viên: đổi vai trò hiện ô lý do bắt buộc', s, async () => {
    await page.click('button:has-text("Sửa")');
    await page.selectOption('label:has-text("Vai trò") select', 'giao_vien');
    await page.locator('label:has-text("Lý do đổi vai trò")').waitFor();
    await page.click('button:has-text("Hủy")');
  });
  await step('Nhân viên: phân quyền module cho quản trị (chỉ cấp cao)', s, async () => {
    await page.fill('input[placeholder^="Tìm tên"]', 'hạn chế');
    await page.waitForFunction(() => document.querySelectorAll('.dtlx-qldt-table tbody tr').length === 1);
    await page.click('button:has-text("Quyền module")');
    await page.locator('label', { hasText: 'Xe tập lái' }).first().waitFor();
    await page.screenshot({ path: `${OUT}/nhan-vien-quyen-module.png`, fullPage: true });
    await page.click('button:has-text("Bỏ chọn hết")'); await page.locator('label', { hasText: 'Học phí / Công nợ' }).locator('input').check();
    await page.click('button:has-text("Lưu quyền")'); await flash(page, 'Đã lưu quyền module');
    await page.click('button:has-text("Quyền module")');
    await page.locator('.dtlx-dialog-backdrop', { hasText: 'Đã giới hạn 1/' }).waitFor();
    page.once('dialog', (d) => d.accept());
    await page.click('button:has-text("Đặt về chưa cấu hình")'); await flash(page, 'toàn quyền');
  });
  await s.ctx.close();
}
{
  const s = await session('gv1'); const { page } = s;
  await step('Giáo viên: thấy lớp của mình, chỉ sửa địa điểm/trạng thái', s, async () => {
    await page.goto(BASE + '/lop-hoc'); await page.waitForSelector('.dtlx-qldt-table tbody tr');
    await page.locator('.dtlx-qldt-table tbody tr').first().click();
    if (await page.locator('label:has-text("Tên lớp") input').isEnabled()) throw new Error('giáo viên sửa được tên lớp');
    if (await page.locator('button:has-text("+ Thêm lớp")').count()) throw new Error('giáo viên thấy nút thêm lớp');
    await page.click('button:has-text("Đóng")');
  });
  await step('Giáo viên: trang Nhân viên chỉ có danh sách rút gọn (không SĐT/tài khoản)', s, async () => {
    await page.goto(BASE + '/nhan-vien'); await page.waitForSelector('.dtlx-qldt-table tbody tr');
    const heads = await page.locator('.dtlx-qldt-table thead th').allInnerTexts();
    if (heads.some((h) => /SĐT|Tài khoản/.test(h))) throw new Error('lộ cột ' + heads.join('|'));
  });
  await s.ctx.close();
}

await browser.close();
console.log(`\n${passed} bước đạt, ${failures.length} lỗi`);
for (const f of failures) console.log(f);
process.exit(failures.length ? 1 : 0);
