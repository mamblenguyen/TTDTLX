// Đo màu chữ (điểm tối nhất) và màu nền (phổ biến nhất) + bề rộng vùng chữ trong một khung ảnh: node scripts/pixels.mjs <ảnh> <x> <y> <w> <h>
import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
import { readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [, , img, ...n] = process.argv; const [x, y, w, h] = n.map(Number);
const page = join(tmpdir(), 'pix.html');
writeFileSync(page, `<body><img id="i" src="data:image/png;base64,${readFileSync(img).toString('base64')}"></body>`);
const b = await chromium.launch({ channel: 'chrome', headless: true });
const p = await b.newPage();
await p.goto(pathToFileURL(page).href);
await p.waitForFunction(() => document.getElementById('i').complete);
const r = await p.evaluate(([x, y, w, h]) => {
  const i = document.getElementById('i'), c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight;
  const g = c.getContext('2d'); g.drawImage(i, 0, 0); const d = g.getImageData(x, y, w, h).data;
  const cnt = {}; let dark = [255, 255, 255, 1e9]; let minX = w, maxX = -1, minY = h, maxY = -1;
  for (let k = 0; k < d.length; k += 4) { const key = d[k] + ',' + d[k + 1] + ',' + d[k + 2]; cnt[key] = (cnt[key] || 0) + 1; const lum = d[k] + d[k + 1] + d[k + 2]; if (lum < dark[3]) dark = [d[k], d[k + 1], d[k + 2], lum]; }
  const bg = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0][0].split(',').map(Number);
  for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) { const k = (yy * w + xx) * 4; if (Math.abs(d[k] - bg[0]) + Math.abs(d[k + 1] - bg[1]) + Math.abs(d[k + 2] - bg[2]) > 90) { minX = Math.min(minX, xx); maxX = Math.max(maxX, xx); minY = Math.min(minY, yy); maxY = Math.max(maxY, yy); } }
  return { bg: `rgb(${bg})`, text: `rgb(${dark.slice(0, 3)})`, textBox: { w: maxX - minX + 1, h: maxY - minY + 1 } };
}, [x, y, w, h]);
console.log(JSON.stringify(r));
await b.close();
