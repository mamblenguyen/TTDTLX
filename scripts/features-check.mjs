// Kiểm tra toàn bộ tính năng/giao diện mới (đợt cải tiến dễ dùng): thanh trên, cỡ chữ & Cài đặt, hướng dẫn lần đầu, Trợ giúp,
// cổng học viên, việc hôm nay của giáo viên, điểm danh một tay + mất mạng, gợi ý khi trùng lịch, lặp hằng tuần, hàng chờ duyệt, cảnh báo sớm,
// đăng nhập (ghi nhớ, quên mật khẩu), bảng→thẻ trên điện thoại, thông báo đẩy (nút), thông tin liên hệ.
// Dùng sau khi ui-check dựng máy chủ thử: UI_BASE=http://localhost:3100 UI_PASSWORD=... DATABASE_URL_TEST=... node scripts/features-check.mjs
import { chromium } from 'playwright-core';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { PrismaClient } = require('@prisma/client');
const BASE = process.env.UI_BASE || 'http://localhost:3100';
const PASSWORD = process.env.UI_PASSWORD;
if (!PASSWORD || !process.env.DATABASE_URL_TEST) throw new Error('Đặt UI_PASSWORD và DATABASE_URL_TEST.');
const prisma = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL_TEST });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const failures = []; let passed = 0;
const ok = (v, m) => { if (!v) throw new Error(m); };
const eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m}: ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`); };
const vn = () => new Date(Date.now() + 7 * 3600e3);
const day = (n) => new Date(vn().getTime() + n * 864e5).toISOString().slice(0, 10);
const dbDate = (s) => new Date(s + 'T00:00:00Z');
const created = [];   // buổi học tạo cho kiểm tra, dọn cuối cùng

async function login(username, { sw = 'block', width = 1366, height = 900 } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, serviceWorkers: sw });
  const page = await ctx.newPage(); const noise = [];
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_INTERNET_DISCONNECTED|net::/.test(m.text())) noise.push('console: ' + m.text().slice(0, 200)); });
  page.on('pageerror', (e) => noise.push('pageerror: ' + String(e).slice(0, 200)));
  if (username) {
    await page.goto(BASE + '/admin/dang-nhap'); await page.fill('#username', username); await page.fill('#password', PASSWORD);
    await Promise.all([page.waitForURL((u) => !u.pathname.includes('dang-nhap')), page.click('.dtlx-qldt-login-submit')]);
  }
  return { ctx, page, noise };
}
async function t(name, s, fn) {
  const before = s?.noise.length ?? 0;
  try { await fn(); } catch (e) { failures.push(`✘ ${name}: ${String(e.message).split('\n').slice(0, 6).join(' ').slice(0, 600)}`); console.log('✘', name); return; }
  const extra = (s?.noise.slice(before) ?? []);
  if (extra.length) { failures.push(`✘ ${name}: ${extra.join(' | ')}`); console.log('✘', name); } else { passed++; console.log('✔', name); }
}

const teacherAcc = await prisma.account.findFirstOrThrow({ where: { username: 'gv1' } });
const teacherId = teacherAcc.entityId;
const klass = await prisma.class.findFirstOrThrow({ where: { students: { some: {} } }, include: { students: { select: { id: true, status: true } } } });
async function mkSession(o) {
  const row = await prisma.session.create({ data: { classId: klass.id, teacherId, type: 'Lý thuyết', category: 'ly_thuyet', content: 'FC-test', ...o, date: dbDate(o.date) } });
  created.push(row.id); return row;
}

/* ---------- 1. Thanh trên (header) đúng ở mọi vai trò và khổ máy ---------- */
for (const [user, role] of [['admin', 'super_admin'], ['sl1', 'sap_lich'], ['gv1', 'giao_vien'], ['hv_a', 'hoc_vien']]) {
  for (const width of [1366, 1100, 900, 390]) {
    const s = await login(user, { width, height: width < 700 ? 800 : 900 });
    await t(`Thanh trên ${role} ${width}px: gọn, không có nút cỡ chữ/thông báo, "Đăng xuất" không bị xuống dòng, không tràn ngang`, s, async () => {
      const m = await s.page.evaluate(() => {
        const user = document.querySelector('.dtlx-qldt-user'), out = document.querySelector('.dtlx-qldt-logout'), r = (e) => { const b = e.getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom, h: b.height, w: b.width }; };
        const lh = parseFloat(getComputedStyle(out).lineHeight) || parseFloat(getComputedStyle(out).fontSize) * 1.4;
        return { hasFs: !!document.querySelector('.dtlx-qldt-sidebar .dtlx-fs, .dtlx-qldt-user .dtlx-fs'), hasPush: !!document.querySelector('.dtlx-qldt-user .dtlx-push-btn'), user: user && r(user), logout: out && r(out), lh, sw: document.documentElement.scrollWidth, iw: window.innerWidth,
          sidebar: r(document.querySelector('.dtlx-qldt-sidebar')) };
      });
      ok(!m.hasFs && !m.hasPush, 'cỡ chữ / nút thông báo không được nằm ở thanh trên');
      ok(m.logout && m.logout.h <= m.lh * 1.6, `"Đăng xuất" bị xuống dòng (cao ${m.logout?.h}px, dòng ${m.lh}px)`);
      ok(m.sw <= m.iw + 1, `tràn ngang ${m.sw} > ${m.iw}`);
      if (width >= 901) { ok(m.sidebar.h <= 120, `thanh trên quá cao: ${m.sidebar.h}px`); ok(m.user.r <= m.iw + 1 && m.user.l >= 0, 'khối người dùng ra ngoài khung'); }
    });
    await s.ctx.close();
  }
}

/* ---------- 2. Cài đặt & Trợ giúp: cỡ chữ, thông báo, liên hệ ---------- */
{
  const adm = await login('admin');
  await t('Cài đặt thông báo (admin): lưu thông tin liên hệ + thẻ thông báo đẩy', adm, async () => {
    await adm.page.goto(BASE + '/admin/cai-dat');
    ok(await adm.page.locator('input[name=contact_phone]').count() === 1, 'thiếu ô số điện thoại liên hệ');
    ok((await adm.page.locator('.dtlx-qldt-card h2').allInnerTexts()).some((x) => /Thông báo đẩy/.test(x)), 'thiếu thẻ thông báo đẩy');
    await adm.page.check('input[name=push_enabled]');
    await adm.page.fill('input[name=contact_phone]', '0900 123 456'); await adm.page.fill('input[name=contact_zalo]', 'https://zalo.me/123456'); await adm.page.fill('input[name=contact_hours]', '7h30–17h, thứ 2–thứ 7'); await adm.page.fill('input[name=contact_address]', '12 Đường Thử, Cần Thơ');
    await Promise.all([adm.page.waitForNavigation(), adm.page.locator('form:has(input[name=contact_phone]) button.dtlx-qldt-btn-primary').first().click()]);
    ok(/Đã lưu cài đặt/.test(await adm.page.locator('.dtlx-qldt-flash').innerText()), 'không lưu được cài đặt');
    eq(await adm.page.inputValue('input[name=contact_phone]'), '0900 123 456', 'số điện thoại sau lưu');
  });
  await adm.ctx.close();
}
for (const [user, role] of [['hv_a', 'hoc_vien'], ['gv1', 'giao_vien'], ['sl1', 'sap_lich'], ['admin', 'super_admin']]) {
  const s = await login(user);
  await t(`Cài đặt & Trợ giúp (${role}): liên hệ trung tâm, chỉnh cỡ chữ A−/A+ (nhớ sau khi tải lại), hướng dẫn từng bước`, s, async () => {
    await s.page.goto(BASE + '/admin/tro-giup');
    eq(await s.page.locator('h1').innerText(), 'Cài đặt & Trợ giúp', 'h1');
    const body = await s.page.locator('main').innerText();
    ok(/0900 123 456/.test(body) && /zalo\.me\/123456/.test(body) && /7h30/.test(body) && /Cần Thơ/.test(body), 'thiếu thông tin liên hệ đã nhập');
    ok((await s.page.locator('a[href^="tel:"]').first().getAttribute('href')) === 'tel:0900123456', 'liên kết gọi điện sai');
    const fs = () => s.page.evaluate(() => document.documentElement.getAttribute('data-fs'));
    eq(await fs(), '1', 'mức chữ mặc định');
    const size = () => s.page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.dtlx-qldt-card p, .dtlx-qldt-card li')).fontSize));
    const base = await size();
    await s.page.click('.dtlx-fs button[aria-label="Tăng cỡ chữ"]'); await s.page.click('.dtlx-fs button[aria-label="Tăng cỡ chữ"]');
    eq(await fs(), '3', 'sau 2 lần A+'); ok((await size()) > base, 'chữ phải to hơn sau A+'); ok(await s.page.locator('.dtlx-fs button[aria-label="Tăng cỡ chữ"]').isDisabled(), 'A+ phải khóa ở mức tối đa');
    await s.page.reload(); eq(await fs(), '3', 'nhớ cỡ chữ sau khi tải lại');
    ok(await s.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'tràn ngang ở cỡ chữ lớn nhất');
    await s.page.click('.dtlx-fs button[aria-label="Giảm cỡ chữ"]'); await s.page.click('.dtlx-fs button[aria-label="Giảm cỡ chữ"]'); eq(await fs(), '1', 'về mức chuẩn');
    // hướng dẫn từng bước
    await s.page.click('[data-dtlx-onboard]'); await s.page.waitForSelector('#dtlx-onb[open]');
    const total = await s.page.locator('#dtlx-onb span').count(); ok(total >= 3, 'hướng dẫn quá ít bước');
    for (let i = 0; i < total - 1; i++) await s.page.click('#dtlx-onb button:has-text("Tiếp")');
    ok(/Bắt đầu dùng/.test(await s.page.locator('#dtlx-onb button').last().innerText()), 'bước cuối phải là "Bắt đầu dùng"');
    await s.page.click('#dtlx-onb button:has-text("Bắt đầu dùng")'); await s.page.waitForSelector('#dtlx-onb', { state: 'detached' });
  });
  await t(`Hướng dẫn lần đầu (${role}): tự mở ở Tổng quan, "Bỏ qua" thì không mở lại`, s, async () => {
    const fresh = await login(user); const p = fresh.page;
    await p.goto(BASE + '/admin'); await p.waitForSelector('#dtlx-onb[open]', { timeout: 5000 });
    await p.click('#dtlx-onb button:has-text("Bỏ qua")'); await p.waitForSelector('#dtlx-onb', { state: 'detached' });
    await p.reload(); await p.waitForTimeout(1500); eq(await p.locator('#dtlx-onb').count(), 0, 'không được mở lại sau khi bỏ qua');
    await fresh.ctx.close();
  });
  await s.ctx.close();
}
{
  const s = await login('hv_a', { sw: 'allow' });
  await t('Thông báo đẩy: có nút "Bật thông báo lịch học" trong Cài đặt & Trợ giúp (khi service worker chạy)', s, async () => {
    await s.page.goto(BASE + '/admin/tro-giup');
    await s.page.waitForSelector('[data-dtlx-push-host] button.dtlx-push-btn', { timeout: 10000 });
    const text = await s.page.locator('[data-dtlx-push-host] button').innerText();
    ok(/Bật thông báo lịch học|đang bị chặn|Đang bật/.test(text), 'nhãn nút thông báo: ' + text);
    eq(await s.page.locator('.dtlx-qldt-user .dtlx-push-btn').count(), 0, 'không được có nút thông báo ở thanh trên');
  });
  await s.ctx.close();
}

/* ---------- 3. Cổng học viên ---------- */
{
  const s = await login('hv_a');
  await t('Học viên: nút nhanh (gọi trung tâm, Zalo, xin đổi giờ), lịch sắp tới, tiến độ dạng thanh', s, async () => {
    await s.page.goto(BASE + '/admin');
    ok(await s.page.locator('.dtlx-quick a[href="tel:0900123456"]').count() === 1, 'thiếu nút Gọi trung tâm');
    ok(await s.page.locator('.dtlx-quick a[href="https://zalo.me/123456"]').count() === 1, 'thiếu nút Zalo');
    const move = s.page.locator('.dtlx-quick [data-dtlx-move]');
    if (await move.count()) { await move.first().click(); await s.page.waitForSelector('#dtlx-sbm-dialog[open]'); ok(await s.page.locator('#dtlx-sbm-date').isVisible(), 'hộp đổi giờ thiếu ô chọn ngày'); await s.page.keyboard.press('Escape'); }
    else ok(await s.page.locator('.dtlx-quick a[href="#dtlx-upcoming"]').count() === 1, 'không có buổi đổi được thì phải có liên kết xem lịch');
    ok((await s.page.locator('#dtlx-upcoming h2').innerText()) === 'Lịch học sắp tới', 'thẻ lịch sắp tới');
    const h = (await s.page.locator('.dtlx-qldt-card h2').allInnerTexts()); ok(h.includes('Tiến độ học'), 'thiếu thẻ Tiến độ học');
    const rows = await s.page.locator('.dtlx-prog-row').count();
    if (rows) { ok(await s.page.locator('.dtlx-prog-bar[role=progressbar]').count() === rows, 'mỗi mục phải có thanh tiến độ'); ok(await s.page.locator('.dtlx-prog-sub').first().innerText() !== '', 'thiếu dòng "Đã học/Còn thiếu"'); }
  });
  await s.ctx.close();
}

/* ---------- 4. Giáo viên: việc hôm nay + điểm danh một tay ---------- */
const today = day(0), yday = day(-1);
const rosterIds = klass.students.filter((x) => !['Nghỉ học', 'Đã lưu trữ', 'Bảo lưu'].includes(x.status)).map((x) => x.id);
const sEnded = await mkSession({ date: yday, startTime: '05:00', endTime: '06:30', content: 'FC-online' });
const sOffline = await mkSession({ date: yday, startTime: '06:40', endTime: '08:00', content: 'FC-offline' });
const sNow = await mkSession({ date: today, startTime: '23:30', endTime: '23:59', content: 'FC-today' });
{
  const s = await login('gv1');
  await t('Giáo viên: "Việc hôm nay" có thẻ lớn cho từng buổi; buổi chưa kết thúc chưa cho điểm danh', s, async () => {
    await s.page.goto(BASE + '/admin');
    const cards = s.page.locator('.dtlx-tcard'); ok((await cards.count()) >= 1, 'không có thẻ việc hôm nay');
    const mine = s.page.locator('.dtlx-tcard', { hasText: '23:30–23:59' }); ok((await mine.count()) === 1, 'thiếu thẻ buổi 23:30');
    ok(/Xem danh sách học viên/.test(await mine.locator('a.go').innerText()), 'buổi chưa kết thúc phải là "Xem danh sách học viên"');
    ok(await mine.locator('a.go').evaluate((a) => a.getBoundingClientRect().height >= 44), 'nút phải đủ lớn (≥44px)');
    ok(/session_id=\d+/.test(await mine.locator('a.go').getAttribute('href')), 'liên kết điểm danh');
    ok(await s.page.locator('.dtlx-tbar').count() === 0, 'thanh chuyển nhanh chỉ ở trang xin nghỉ / giờ dạy');
  });
  await t('Giáo viên: thanh chuyển nhanh Lịch dạy · Xin nghỉ · Giờ dạy ở hai trang', s, async () => {
    for (const slug of ['xin-nghi', 'gio-day']) { await s.page.goto(BASE + '/admin/' + slug); eq(await s.page.locator('.dtlx-tbar a').count(), 3, 'số liên kết ' + slug); eq(await s.page.locator('.dtlx-tbar a[aria-current=page]').count(), 1, 'trang hiện tại ' + slug); }
  });
  await t('Điểm danh một tay: nút Có mặt/Vắng, +/− giờ và km, tất cả có mặt, nút Lưu cố định, lưu trực tuyến', s, async () => {
    await s.page.goto(BASE + `/admin/lich-nghiep-vu?session_id=${sEnded.id}`);
    const form = s.page.locator('form.dtlx-att'); ok(await form.count() === 1, 'không có form điểm danh');
    const n = await form.locator('select[name^="attendance["]').count(); ok(n >= 1, 'không có học viên trong danh sách');
    eq(await form.locator('.dtlx-seg').count(), n, 'số cặp nút Có mặt/Vắng');
    ok(await form.locator('.dtlx-seg button.dtlx-seg-co_mat.on').count() === n, 'mặc định tất cả "Có mặt"');
    const first = form.locator('.dtlx-seg').first();
    ok((await first.locator('button').first().evaluate((b) => b.getBoundingClientRect().height)) >= 44, 'nút Có mặt/Vắng phải ≥44px');
    await first.locator('button.dtlx-seg-vang').click();
    eq(await form.locator('select[name^="attendance["]').first().inputValue(), 'vang', 'chọn Vắng');
    ok(await form.locator('tr.dtlx-att-absent').count() === 1, 'dòng vắng phải được tô');
    const hours = form.locator('input[name^="hours["]').first(); ok(await hours.evaluate((i) => i.readOnly), 'giờ của người vắng phải khóa');
    await first.locator('button.dtlx-seg-co_mat').click(); ok(!(await hours.evaluate((i) => i.readOnly)), 'có mặt lại thì mở khóa giờ');
    const h0 = parseFloat(await hours.inputValue()); await form.locator('.dtlx-step button[aria-label="Tăng giờ"]').first().click(); eq(parseFloat(await hours.inputValue()), h0 + 0.5, 'nút + giờ');
    await form.locator('.dtlx-step button[aria-label="Giảm giờ"]').first().click(); eq(parseFloat(await hours.inputValue()), h0, 'nút − giờ');
    const km = form.locator('input[name^="kms["]').first(); const k0 = parseFloat((await km.inputValue()) || '0'); await form.locator('.dtlx-step button[aria-label="Tăng km"]').first().click(); eq(parseFloat(await km.inputValue()), k0 + 1, 'nút + km');
    await form.locator('.dtlx-step button[aria-label="Giảm km"]').first().click(); eq(parseFloat(await km.inputValue()), k0, 'nút − km');   // buổi lý thuyết không nhận km
    if (n > 1) { await form.locator('.dtlx-seg-vang').nth(1).click(); await s.page.click('.dtlx-att-all'); eq(await form.locator('.dtlx-seg button.dtlx-seg-co_mat.on').count(), n, '"Đặt tất cả có mặt"'); }
    const sticky = await s.page.locator('.dtlx-sticky-save').evaluate((e) => getComputedStyle(e).position); eq(sticky, 'sticky', 'nút Lưu cố định');
    await Promise.all([s.page.waitForURL(/msg=/), s.page.locator('.dtlx-sticky-save button').click()]);
    const flash1 = await s.page.locator('.dtlx-qldt-flash').innerText(); ok(/Đã lưu nghiệp vụ/.test(flash1), 'không báo đã lưu: ' + flash1);
    eq(await prisma.attendance.count({ where: { sessionId: sEnded.id } }), n, 'số dòng điểm danh trong CSDL');
  });
  await t('Điểm danh khi mất mạng: lưu tạm mã hóa, báo cho giáo viên, tự gửi lại khi có mạng', s, async () => {
    await s.page.goto(BASE + `/admin/lich-nghiep-vu?session_id=${sOffline.id}`);
    await s.page.waitForFunction(() => !!window.dtlxOffline);
    const nOff = await s.page.locator('form.dtlx-att select[name^="attendance["]').count();
    await s.page.locator('form.dtlx-att .dtlx-seg-vang').first().click();
    await s.ctx.setOffline(true);
    await s.page.locator('.dtlx-sticky-save button').click();
    await s.page.waitForSelector('.dtlx-qldt-flash-warning', { timeout: 8000 });
    ok(/Chưa có mạng/.test(await s.page.locator('.dtlx-qldt-flash-warning').innerText()), 'thiếu thông báo lưu tạm');
    eq(await prisma.attendance.count({ where: { sessionId: sOffline.id } }), 0, 'chưa được ghi vào CSDL khi mất mạng');
    eq(await s.page.evaluate(() => window.dtlxOffline.pending()), 1, 'số bản chờ gửi');
    const raw = await s.page.evaluate(async () => { const db = await new Promise((r) => { const q = indexedDB.open('dtlx-offline'); q.onsuccess = () => r(q.result); }); return await new Promise((r) => { const c = db.transaction('q').objectStore('q').getAll(); c.onsuccess = () => r(c.result.map((x) => ({ keys: Object.keys(x), len: x.data.byteLength, plain: new TextDecoder().decode(x.data).includes('attendance') }))); }); });
    ok(raw.length === 1 && raw[0].plain === false && raw[0].len > 20, 'dữ liệu chờ gửi phải được mã hóa');
    await s.ctx.setOffline(false);
    await s.page.evaluate(() => window.dtlxOffline.flush());
    for (let i = 0; i < 30 && (await s.page.evaluate(() => window.dtlxOffline.pending())) > 0; i++) await s.page.waitForTimeout(500);
    eq(await s.page.evaluate(() => window.dtlxOffline.pending()), 0, 'hàng đợi phải rỗng sau khi gửi');
    const banner = await s.page.evaluate(() => [...document.querySelectorAll('div[role=status]')].map((d) => d.textContent).join(' | '));
    eq(await prisma.attendance.count({ where: { sessionId: sOffline.id } }), nOff, 'điểm danh phải được ghi sau khi có mạng (thanh báo: ' + banner + ')');
    const absent = await prisma.attendance.count({ where: { sessionId: sOffline.id, attendanceStatus: 'vang' } }); eq(absent, 1, 'người vắng phải được giữ');
  });
  await s.ctx.close();
}

/* ---------- 5. Sắp lịch: gợi ý khi trùng, lặp hằng tuần, hàng chờ, cảnh báo ---------- */
{
  const s = await login('sl1');
  const target = day(200);
  await mkSession({ date: target, startTime: '09:00', endTime: '11:00', content: 'FC-block' });
  const fill = async (f, { start, end, date = target, weeks }) => {
    await s.page.goto(BASE + `/admin/lich-ca-nhan?ngay=${date}&che_do=day`);
    await s.page.click('[data-calendar-new]'); await s.page.waitForSelector('#dtlx-calendar-dialog[open]');
    await s.page.selectOption(f + 'select[name=lop_id]', String(klass.id), { force: true }); await s.page.selectOption(f + 'select[name=loai]', 'Lý thuyết', { force: true });
    await s.page.fill(f + 'input[name=ngay]', date); await s.page.fill(f + 'input[name=gio_bat_dau]', start); await s.page.fill(f + 'input[name=gio_ket_thuc]', end);
    await s.page.selectOption(f + 'select[name=giao_vien_id]', String(teacherId), { force: true }); await s.page.fill(f + 'input[name=noi_dung]', 'FC-ui');
    if (weeks) { ok(await s.page.locator('[data-repeat]').isVisible(), 'ô lặp hằng tuần phải hiện khi tạo mới'); await s.page.selectOption(f + 'select[name=lap_tuan]', String(weeks), { force: true }); }
  };
  const f = '#dtlx-calendar-form ';
  await t('Lịch: trùng giáo viên → popup lỗi kèm gợi ý khung giờ & giáo viên rảnh; bấm gợi ý là lưu luôn', s, async () => {
    await fill(f, { start: '10:00', end: '12:00' });
    await s.page.click(f + 'button[data-calendar-save]');
    await s.page.waitForSelector('dialog.dtlx-calendar-notice[open] .dtlx-suggest-btn', { timeout: 8000 });
    const txt = await s.page.locator('dialog.dtlx-calendar-notice[open]').innerText(); ok(/Giáo viên đã có lịch trùng/.test(txt) && /Khung giờ gần nhất còn trống/.test(txt), 'nội dung popup: ' + txt.slice(0, 160));
    const first = s.page.locator('dialog.dtlx-calendar-notice[open] .dtlx-suggest-btn').first(); const label = await first.innerText(); ok(/^Dùng \d\d:\d\d–\d\d:\d\d$/.test(label), 'nhãn gợi ý: ' + label);
    await first.click();
    await s.page.waitForFunction(() => /Đã lưu lịch/.test(document.querySelector('#dtlx-calendar-status')?.textContent || ''), null, { timeout: 8000 });
    const made = await prisma.session.findMany({ where: { content: 'FC-ui', date: dbDate(target) } }); eq(made.length, 1, 'phải có đúng 1 buổi mới'); created.push(made[0].id);
    ok(made[0].startTime >= '11:00' || made[0].endTime <= '09:00', `buổi gợi ý không được chồng giờ: ${made[0].startTime}–${made[0].endTime}`);
  });
  await t('Lịch: xếp lặp hằng tuần 3 buổi cùng một lần; học viên chỉ nhận một thông báo', s, async () => {
    const d2 = day(230), before = await prisma.notification.count({ where: { recipientRole: 'hoc_vien', notificationType: 'schedule' } });
    await fill(f, { start: '14:00', end: '15:00', date: d2, weeks: 3 });
    await s.page.click(f + 'button[data-calendar-save]');
    await s.page.waitForFunction(() => /Đã lưu lịch/.test(document.querySelector('#dtlx-calendar-status')?.textContent || ''), null, { timeout: 8000 });
    await s.page.waitForTimeout(1500);
    const made = await prisma.session.findMany({ where: { content: 'FC-ui', startTime: '14:00' }, orderBy: { date: 'asc' } }); made.forEach((x) => created.push(x.id));
    eq(made.map((x) => x.date.toISOString().slice(0, 10)), [d2, day(237), day(244)], 'ngày các buổi lặp');
    const after = await prisma.notification.count({ where: { recipientRole: 'hoc_vien', notificationType: 'schedule' } });
    ok(after - before <= klass.students.length, `thông báo bị nhân theo số buổi: +${after - before} cho ${klass.students.length} học viên`);
  });
  await t('Sắp lịch: Tổng quan có "Cảnh báo sớm"; trang Đăng ký lịch học tải được, hàng chờ (nếu có) lọc và chọn hàng loạt đúng', s, async () => {
    await s.page.goto(BASE + '/admin'); ok((await s.page.locator('.dtlx-qldt-card h2').allInnerTexts()).some((x) => /Cảnh báo sớm/.test(x)), 'thiếu thẻ Cảnh báo sớm');
    await s.page.goto(BASE + '/admin/dang-ky-lich'); ok((await s.page.locator('h1').innerText()).length > 0, 'trang không tải');
    if (await s.page.locator('#hang-cho').count()) {
      const total = await s.page.locator('#dtlx-bulk input[name=ids]').count(); ok(total > 0, 'hàng chờ rỗng');
      ok(await s.page.locator('#dtlx-bulk .dtlx-qbulk button').first().isDisabled(), 'chưa chọn thì nút duyệt phải khóa');
      await s.page.check('#dtlx-bulk-all'); eq(await s.page.locator('#dtlx-bulk input[name=ids]:checked').count(), total, 'chọn tất cả');
      ok(!(await s.page.locator('#dtlx-bulk .dtlx-qbulk button').first().isDisabled()), 'đã chọn thì nút duyệt phải mở');
      ok(/Đã chọn \d+/.test(await s.page.locator('#dtlx-bulk-n').innerText()), 'bộ đếm đã chọn');
    }
  });
  await s.ctx.close();
}

/* ---------- 6. Đăng nhập: ghi nhớ, quên mật khẩu ---------- */
{
  const s = await login(null);
  await t('Đăng nhập: có ô ghi nhớ (mặc định tắt) và liên kết Quên mật khẩu; logo', s, async () => {
    await s.page.goto(BASE + '/admin/dang-nhap');
    ok(await s.page.locator('input[name=remember]').count() === 1 && !(await s.page.locator('input[name=remember]').isChecked()), 'ô ghi nhớ phải có và mặc định tắt');
    ok(await s.page.locator('a[href$="/admin/quen-mat-khau"]').count() === 1, 'thiếu liên kết quên mật khẩu');
    ok(await s.page.locator('img.dtlx-qldt-login-logo').evaluate((i) => i.complete && i.naturalWidth > 0), 'logo không tải được');
  });
  await t('Quên mật khẩu: trả lời chung khi sai thông tin, sang bước nhập mã; mã sai và mật khẩu lệch được báo bằng lời thường', s, async () => {
    await s.page.goto(BASE + '/admin/quen-mat-khau'); eq(await s.page.locator('h1').innerText(), 'Quên mật khẩu', 'h1');
    await s.page.fill('#username', 'khong_ton_tai'); await s.page.fill('#phone', '0911111111');
    await Promise.all([s.page.waitForURL(/buoc=2/), s.page.click('.dtlx-qldt-login-submit')]);
    ok(/Nếu thông tin khớp/.test(await s.page.locator('.dtlx-login-ok').innerText()), 'phải trả lời chung, không lộ tài khoản');
    await s.page.fill('#code', '000000'); await s.page.fill('#password', 'abcdef1'); await s.page.fill('#password2', 'abcdef2');
    await s.page.click('.dtlx-qldt-login-submit'); ok(/chưa giống nhau/.test(await s.page.locator('.dtlx-qldt-login-error').innerText()), 'báo mật khẩu lệch');
    await s.page.fill('#code', '000000'); await s.page.fill('#password', 'abcdef1'); await s.page.fill('#password2', 'abcdef1');
    await s.page.click('.dtlx-qldt-login-submit'); ok(/Mã xác nhận không đúng hoặc đã hết hạn/.test(await s.page.locator('.dtlx-qldt-login-error').innerText()), 'báo mã sai');
  });
  await s.ctx.close();
}

/* ---------- 7. Điện thoại: bảng → thẻ, cỡ chữ lớn không tràn ---------- */
for (const [user, role, slug] of [['admin', 'super_admin', 'hoc-vien'], ['admin', 'super_admin', 'nhan-vien'], ['sl1', 'sap_lich', 'lop-hoc']]) {
  const s = await login(user, { width: 390, height: 800 });
  await t(`Điện thoại 390px (${role}) /${slug}: bảng thành thẻ có nhãn cột, không cuộn ngang; cỡ chữ "Rất lớn" vẫn gọn`, s, async () => {
    await s.page.goto(BASE + '/admin/' + slug);
    const info = await s.page.evaluate(() => { const t = document.querySelector('table.dtlx-qldt-table[data-cards]'); if (!t) return null; const td = t.querySelector('tbody td[data-label]:not([data-label=""])'); return { thead: getComputedStyle(t.tHead).display, tr: getComputedStyle(t.querySelector('tbody tr')).display, label: td && getComputedStyle(td, '::before').content, sw: document.documentElement.scrollWidth, iw: innerWidth }; });
    ok(info, 'không có bảng nào chuyển thành thẻ'); eq(info.thead, 'none', 'ẩn hàng tiêu đề'); eq(info.tr, 'block', 'dòng thành thẻ'); ok(info.label && info.label !== 'none' && info.label !== '""', 'nhãn cột: ' + info.label); ok(info.sw <= info.iw + 1, 'tràn ngang');
    await s.page.evaluate(() => localStorage.setItem('dtlx-fs', '3')); await s.page.reload();
    ok(await s.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'tràn ngang ở cỡ chữ rất lớn');
  });
  await s.ctx.close();
}

/* ---------- Dọn ---------- */
await prisma.session.deleteMany({ where: { id: { in: created } } });
await prisma.$disconnect(); await browser.close();
console.log(`\n${passed} kiểm tra đạt, ${failures.length} lỗi.`);
for (const f of failures) console.log(f);
process.exit(failures.length ? 1 : 0);
