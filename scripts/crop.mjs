// Cắt + phóng to một vùng ảnh để đối chiếu giao diện: node scripts/crop.mjs <ảnh> <x> <y> <w> <h> <scale> <ra.png>
import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [, , img, x, y, w, h, scale, out] = process.argv.map((v, i) => (i >= 3 && i <= 7 ? Number(v) : v));
const page = join(tmpdir(), 'crop-view.html');
writeFileSync(page, `<body style="margin:0;overflow:hidden"><img id="i" src="${pathToFileURL(img).href}" style="position:absolute;left:${-x * scale}px;top:${-y * scale}px"></body>`);
const b = await chromium.launch({ channel: 'chrome', headless: true });
const p = await b.newPage({ viewport: { width: Math.ceil(w * scale), height: Math.ceil(h * scale) } });
await p.goto(pathToFileURL(page).href, { waitUntil: 'load' });
await p.evaluate((s) => { const i = document.getElementById('i'); i.style.width = i.naturalWidth * s + 'px'; }, scale);
await p.waitForTimeout(200);
await p.screenshot({ path: out });
await b.close();
