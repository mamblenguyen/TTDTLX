// Chụp các trang đã port (đăng nhập admin, 1366×900, toàn trang) vào docs/screenshots/compare/ để so với ảnh của báo cáo.
// Dùng qua scripts/compare.sh. Tham số tùy chọn: lọc theo tên, vd `node scripts/compare-shots.mjs hoc-vien`.
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const BASE = process.env.UI_BASE || 'http://localhost:3100', PASSWORD = process.env.UI_PASSWORD;
const only = process.argv.slice(2);
const OUT = 'docs/screenshots/compare';
mkdirSync(OUT, { recursive: true });

// [tên tệp, đường dẫn] – id cố định do seed-report-sample.mjs (TRUNCATE nên bắt đầu từ 1).
const PAGES = [
  ['01-tong-quan', '/admin'],
  ['02-hoc-vien-danh-sach', '/admin/hoc-vien'],
  ['03-hoc-vien-them', '/admin/hoc-vien?action=them'],
  ['04-hoc-vien-sua', '/admin/hoc-vien?action=sua&id=1'],
  ['05-hoc-vien-chi-tiet', '/admin/hoc-vien?action=xem&id=1'],
  ['06-hoc-vien-luu-tru', '/admin/hoc-vien?action=xoa&id=6'],
  ['07-lop-hoc-danh-sach', '/admin/lop-hoc'],
  ['08-lop-hoc-them', '/admin/lop-hoc?action=them'],
  ['09-lop-hoc-sua', '/admin/lop-hoc?action=sua&id=1'],
  ['10-nhan-vien-danh-sach', '/admin/nhan-vien'],
  ['11-nhan-vien-them', '/admin/nhan-vien?action=them'],
  ['12-nhan-vien-sua', '/admin/nhan-vien?action=sua&id=4'],
  ['13-nhan-vien-chi-tiet', '/admin/nhan-vien?action=xem&id=3'],
  ['14-ghi-danh-danh-sach', '/admin/ghi-danh'],
  ['15-ghi-danh-lich-su', '/admin/ghi-danh?student_id=1'],
  ['16-dieu-chinh-dao-tao', '/admin/dieu-chinh-dao-tao'],
  ['39-hoc-phi', '/admin/hoc-phi'],
  ['39b-hoc-phi-thu-tien', '/admin/hoc-phi?action=thu-tien&hoc_vien_id=1'],
  ['51-khoa-hoc', '/admin/noi-dung-website'],
  ['52-kho-ho-so-so', '/admin/ho-so-so'],
  ['56-giay-to-theo-hang', '/admin/cai-dat-giay-to'],
];

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--disable-lcd-text', '--font-render-hinting=none'] });
const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
const page = await ctx.newPage();
await page.goto(BASE + '/admin/dang-nhap');
await page.fill('#username', 'admin'); await page.fill('#password', PASSWORD);
await Promise.all([page.waitForURL((u) => !u.pathname.includes('dang-nhap')), page.click('.dtlx-qldt-login-submit')]);
for (const [name, path] of PAGES) {
  if (only.length && !only.some((o) => name.includes(o))) continue;
  await page.goto(BASE + path, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true });
  console.log('✔', name);
}
await browser.close();
