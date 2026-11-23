// Sức khỏe trang: mở mọi trang của 4 vai trò, báo lỗi console/JS, phản hồi HTTP ≥ 400 và liên kết nội bộ hỏng (404/5xx).
// Chỉ GET các liên kết an toàn (bỏ xóa/đăng xuất/xác nhận). Dùng: UI_BASE=http://localhost:3100 UI_PASSWORD=... node scripts/page-health.mjs
import { chromium } from 'playwright-core';

const BASE = process.env.UI_BASE || 'http://localhost:3000';
const PASSWORD = process.env.UI_PASSWORD;
if (!PASSWORD) throw new Error('Đặt UI_PASSWORD.');
const SLUGS = ['dashboard', 'hoc-vien', 'lop-hoc', 'nhan-vien', 'hoc-phi', 'chi-nhanh', 'xe-tap-lai', 'thu-chi', 'chi-phi-xe', 'bao-duong-xe', 'tai-san-cong-no', 'don-thue-xe', 'thue-xe', 'sat-hach', 'tien-do', 'hop-dong', 'nhat-ky', 'thong-bao', 'ho-so-so', 'ghi-danh', 'lich-hoc', 'lich-tong', 'lich-ca-nhan', 'gio-day', 'xin-nghi', 'dieu-chinh-dao-tao', 'bao-cao', 'bao-cao-quan-tri', 'noi-dung-website', 'yeu-cau', 'cong-cu', 'nhan-xet', 'giao-vien-nghiep-vu', 'lich-nghiep-vu', 'dang-ky-lich', 'cai-dat', 'cai-dat-giay-to', 'thanh-toan', 'dat-lai-du-lieu', 'hoc-vien?action=them', 'hoc-phi?action=thu-tien', 'lop-hoc?action=them', 'nhan-vien?action=them', 'chi-nhanh?action=them', 'xe-tap-lai?action=them', 'hop-dong?action=them'];
const ROLES = [['admin', 'super_admin'], ['sl1', 'sap_lich'], ['gv1', 'giao_vien'], ['hv_a', 'hoc_vien']];
const UNSAFE = /action=(xoa|xoa-han|xoa-phieu|nhac-no|huy|doi-trang-thai)|confirm=|dang-xuat|delete|logout|bulk/i;

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const problems = []; let pages = 0, links = 0;

for (const [user, role] of ROLES) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, serviceWorkers: 'block' });
  const page = await ctx.newPage(); let cur = '';
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`${role} ${cur}: console: ${m.text().slice(0, 160)}`); });
  page.on('pageerror', (e) => problems.push(`${role} ${cur}: LỖI JS: ${String(e).slice(0, 160)}`));
  page.on('response', (r) => { const u = r.url(); if (r.status() >= 400 && (u.startsWith(BASE + '/admin') || u.startsWith(BASE + '/api') || u.startsWith(BASE + '/legacy'))) problems.push(`${role} ${cur}: HTTP ${r.status()} ${u.replace(BASE, '')}`); });
  page.on('requestfailed', (r) => { if (!/aborted|ERR_ABORTED/.test(r.failure()?.errorText ?? '')) problems.push(`${role} ${cur}: request lỗi ${r.url().replace(BASE, '')} ${r.failure()?.errorText}`); });
  await page.goto(BASE + '/admin/dang-nhap'); await page.fill('#username', user); await page.fill('#password', PASSWORD);
  await Promise.all([page.waitForURL((u) => !u.pathname.includes('dang-nhap')), page.click('.dtlx-qldt-login-submit')]);
  const seenLinks = new Set();
  for (const slug of SLUGS) {
    cur = slug; await page.goto(BASE + '/admin' + (slug === 'dashboard' ? '' : '/' + slug), { waitUntil: 'load' }).catch(() => null); pages++;
    await page.waitForTimeout(150);
    const hrefs = await page.evaluate(() => [...new Set([...document.querySelectorAll('a[href]')].map((a) => a.getAttribute('href')).filter((h) => h && h.startsWith('/admin') && !h.includes('#')))]);
    for (const h of hrefs) {
      if (UNSAFE.test(h) || seenLinks.has(h)) continue; seenLinks.add(h); links++;
      const st = await page.evaluate(async (u) => { try { const r = await fetch(u, { credentials: 'include', redirect: 'follow' }); return r.status; } catch { return -1; } }, h);
      if (st >= 400 || st === -1) problems.push(`${role} ${slug}: liên kết hỏng ${h} → ${st}`);
    }
  }
  await ctx.close();
}
await browser.close();
const uniq = [...new Set(problems)];
console.log(`Đã mở ${pages} trang, thử ${links} liên kết nội bộ.`);
if (uniq.length) { console.log(`\n${uniq.length} vấn đề:`); for (const p of uniq) console.log('✘ ' + p); process.exit(1); }
console.log('✔ Không có lỗi console/JS, HTTP ≥ 400 hay liên kết hỏng.');
