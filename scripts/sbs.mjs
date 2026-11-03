// Ghép 2 vùng ảnh (báo cáo ở trên, bản làm lại ở dưới) để so bằng mắt: node scripts/sbs.mjs <ảnh báo cáo> <ảnh mình> <x> <y> <w> <h> <scale> <ra.png>
import { chromium } from 'playwright-core';
import { readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const [, , a, b, ...n] = process.argv; const [x, y, w, h, s] = n.slice(0, 5).map(Number); const out = n[5];
const uri = (f) => 'data:image/png;base64,' + readFileSync(f).toString('base64');
const box = (src, label) => `<div style="position:relative;width:${w * s}px;height:${h * s}px;overflow:hidden;border-bottom:3px solid #e11"><img src="${uri(src)}" style="position:absolute;left:${-x * s}px;top:${-y * s}px;transform:scale(${s});transform-origin:0 0"><span style="position:absolute;right:4px;top:2px;background:#e11;color:#fff;font:11px monospace;padding:1px 4px">${label}</span></div>`;
const page = join(tmpdir(), 'sbs.html'); writeFileSync(page, `<meta charset="utf-8"><body style="margin:0;background:#fff">${box(a, 'BÁO CÁO')}${box(b, 'BẢN LÀM LẠI')}</body>`);
const br = await chromium.launch({ channel: 'chrome', headless: true });
const p = await br.newPage({ viewport: { width: Math.ceil(w * s), height: Math.ceil(h * s * 2 + 6) } });
await p.goto(pathToFileURL(page).href); await p.waitForTimeout(300); await p.screenshot({ path: out }); await br.close();
