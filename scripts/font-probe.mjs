// Vẽ cùng một chuỗi ở cỡ 12px (phóng 4 lần) bằng nhiều phông Google để so với ảnh báo cáo: node scripts/font-probe.mjs <ra.png> [weight] [font...]
import { chromium } from 'playwright-core';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const [, , out, weight = '400', ...custom] = process.argv;
const fonts = custom.length ? custom : ['Quicksand', 'Outfit', 'Jost', 'Urbanist', 'Questrial', 'Manrope', 'Poppins', 'Sora'];
const link = `https://fonts.googleapis.com/css2?${fonts.map((f) => 'family=' + f.replace(/ /g, '+') + ':wght@400;500;600').join('&')}&display=block`;
const rows = fonts.map((f) => `<div style="display:flex;gap:8px;align-items:center;height:30px"><span style="width:80px;font:10px monospace;color:#999">${f}</span><span style="font-family:'${f}';font-weight:${weight};font-size:12px;color:#666;white-space:nowrap">Trần Thị Sắp Lịch &nbsp;&nbsp; 0 / 11,800,000</span></div>`).join('');
const page = join(tmpdir(), 'font-probe.html');
writeFileSync(page, `<link rel="stylesheet" href="${link}"><body style="margin:6px;background:#fff">${rows}</body>`);
const b = await chromium.launch({ channel: 'chrome', headless: true });
const p = await b.newPage({ viewport: { width: 330, height: fonts.length * 30 + 12 }, deviceScaleFactor: 4 });
await p.goto(pathToFileURL(page).href, { waitUntil: 'networkidle' });
await p.waitForTimeout(1500);
await p.screenshot({ path: out, timeout: 90000 });
await b.close();
