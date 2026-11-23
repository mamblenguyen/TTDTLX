// Kiểm tra responsive: mở từng trang của 4 vai trò ở nhiều khổ điện thoại/máy tính bảng và báo
//  - trang cuộn ngang (scrollWidth > chiều rộng khung nhìn)
//  - phần tử tràn ra ngoài khung nhìn mà không nằm trong vùng tự cuộn riêng (bảng, lịch…)
// Dùng: UI_BASE=http://localhost:3100 UI_PASSWORD=... node scripts/responsive-audit.mjs
import { chromium } from 'playwright-core';

const BASE = process.env.UI_BASE || 'http://localhost:3000';
const PASSWORD = process.env.UI_PASSWORD;
if (!PASSWORD) throw new Error('Đặt UI_PASSWORD.');
const VIEWPORTS = [[320, 640], [360, 740], [390, 844], [768, 1024]];
const SLUGS = ['dashboard', 'hoc-vien', 'lop-hoc', 'nhan-vien', 'hoc-phi', 'chi-nhanh', 'xe-tap-lai', 'thu-chi', 'chi-phi-xe', 'bao-duong-xe', 'tai-san-cong-no', 'don-thue-xe', 'thue-xe', 'sat-hach', 'tien-do', 'hop-dong', 'nhat-ky', 'thong-bao', 'ho-so-so', 'ghi-danh', 'lich-hoc', 'lich-tong', 'lich-ca-nhan', 'gio-day', 'xin-nghi', 'dieu-chinh-dao-tao', 'bao-cao', 'bao-cao-quan-tri', 'noi-dung-website', 'yeu-cau', 'cong-cu', 'nhan-xet', 'giao-vien-nghiep-vu', 'lich-nghiep-vu', 'dang-ky-lich', 'cai-dat', 'cai-dat-giay-to', 'thanh-toan', 'dat-lai-du-lieu'];
const EXTRA = ['hoc-vien?action=them', 'hoc-phi?action=thu-tien', 'lop-hoc?action=them', 'nhan-vien?action=them', 'chi-nhanh?action=them', 'xe-tap-lai?action=them', 'hop-dong?action=them', 'lich-hoc?bang=1', 'thue-xe?action=them'];
const ROLES = [['admin', 'super_admin'], ['sl1', 'sap_lich'], ['gv1', 'giao_vien'], ['hv_a', 'hoc_vien']];

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const problems = []; let checked = 0;

const measure = () => {
  const vw = document.documentElement.clientWidth, out = [], inner = [];
  const rootOverflow = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - vw;
  const sel = (el) => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : '');
  const hidden = (el) => { const cs = getComputedStyle(el); return cs.display === 'none' || cs.visibility === 'hidden' || !!el.closest('[hidden],dialog:not([open]),script,style,noscript,template'); };
  // vùng được phép cuộn ngang riêng (overflow auto/scroll) mà nội dung rộng hơn vùng
  for (const el of document.body.querySelectorAll('*')) {
    const cs = getComputedStyle(el); if (!['auto', 'scroll'].includes(cs.overflowX) || hidden(el)) continue;
    if (el.scrollWidth > el.clientWidth + 2 && el.clientWidth > 0) inner.push(`${sel(el)} (nội dung ${el.scrollWidth}px > vùng ${el.clientWidth}px)`);
  }
  // phần tử tràn ra ngoài khung nhìn (kể cả bị cắt bởi overflow:hidden = nội dung bị mất)
  for (const el of document.body.querySelectorAll('*')) {
    const cs = getComputedStyle(el); if (cs.position === 'fixed' || hidden(el)) continue;
    const sb = el.closest('.dtlx-qldt-sidebar'); if (sb && !sb.classList.contains('is-open') && window.innerWidth <= 1100) continue;   // menu kéo ra đang đóng nằm ngoài màn hình có chủ đích
    const r = el.getBoundingClientRect(); if (r.width === 0 || r.height === 0) continue;
    if (r.right <= vw + 1 && r.left >= -1) continue;
    let p = el.parentElement, scrolled = false;
    while (p && p !== document.documentElement) { const ps = getComputedStyle(p); if (['auto', 'scroll'].includes(ps.overflowX) && p.getBoundingClientRect().right <= vw + 1) { scrolled = true; break; } p = p.parentElement; }
    if (scrolled) continue;   // nằm trong vùng cuộn riêng (đã liệt kê ở mục "vùng cuộn ngang")
    out.push(`${sel(el)} (mép phải=${Math.round(r.right)} / khung=${vw})`);
    if (out.length >= 4) break;
  }
  return { rootOverflow, offenders: out, inner: [...new Set(inner)].slice(0, 4), text: (document.querySelector('h1')?.textContent || document.title || '').trim().slice(0, 40) };
};

for (const [user, role] of ROLES) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' }); await ctx.addInitScript((v) => { try { localStorage.setItem('dtlx-fs', v); } catch (e) { /* bỏ qua */ } }, process.env.UI_FS || '1');
  const page = await ctx.newPage();
  await page.goto(BASE + '/admin/dang-nhap');
  await page.fill('#username', user); await page.fill('#password', PASSWORD);
  await Promise.all([page.waitForURL((u) => !u.pathname.includes('dang-nhap')), page.click('.dtlx-qldt-login-submit')]);
  // thêm trang chi tiết đầu tiên của học viên / nhân viên nếu có
  const extra = [...EXTRA];
  if (role !== 'hoc_vien') {
    await page.goto(BASE + '/admin/hoc-vien'); const a = await page.locator('a[href*="action=xem"]').first().getAttribute('href').catch(() => null); if (a) extra.push(a.replace('/admin/', ''));
    if (role === 'super_admin') { await page.goto(BASE + '/admin/nhan-vien'); const b = await page.locator('a[href*="action=xem"]').first().getAttribute('href').catch(() => null); if (b) extra.push(b.replace('/admin/', '')); }
  }
  const seen = new Set();
  for (const [w, h] of VIEWPORTS) {
    await page.setViewportSize({ width: w, height: h });
    for (const slug of [...SLUGS, ...extra]) {
      const path = '/admin' + (slug === 'dashboard' ? '' : '/' + slug);
      const resp = await page.goto(BASE + path, { waitUntil: 'load' }).catch(() => null);
      if (!resp) continue;
      await page.waitForTimeout(250);
      const finalPath = new URL(page.url()).pathname + new URL(page.url()).search;
      const key = w + ':' + finalPath.replace(/[?&](msg|type)=[^&]*/g, '');
      if (seen.has(key)) continue; seen.add(key);
      const m = await page.evaluate(measure); checked++;
      if (m.rootOverflow > 1 || m.offenders.length || (w <= 430 && m.inner.length)) problems.push(`${role} ${w}px ${finalPath} [${m.text}]: ${m.rootOverflow > 1 ? 'CUỘN NGANG +' + m.rootOverflow + 'px; ' : ''}${m.offenders.join(' | ')}${w <= 430 && m.inner.length ? ' || VÙNG CUỘN NGANG: ' + m.inner.join(' | ') : ''}`);
    }
  }
  await ctx.close();
}
await browser.close();
console.log(`Đã kiểm ${checked} lượt (trang × khổ máy × vai trò).`);
if (problems.length) { console.log(`\n${problems.length} lượt có lỗi responsive:`); for (const p of problems) console.log('✘ ' + p); process.exit(1); }
console.log('✔ Không có trang nào cuộn ngang hoặc tràn khung nhìn.');
