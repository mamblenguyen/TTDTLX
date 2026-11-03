// Đo bề rộng 2 chuỗi mẫu ở 12px cho nhiều phông Google, sắp theo độ lệch so với số đo từ ảnh báo cáo.
// node scripts/font-measure.mjs <w1> <w2>   (w1 = "Trần Thị Sắp Lịch", w2 = "0 / 11,800,000")
import { chromium } from 'playwright-core';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const [t1, t2] = process.argv.slice(2).map(Number);
const fonts = ['Outfit', 'Jost', 'Urbanist', 'Lexend', 'Lexend Deca', 'Sora', 'Red Hat Display', 'Plus Jakarta Sans', 'Quicksand', 'Poppins', 'Albert Sans', 'Figtree', 'Manrope', 'Be Vietnam Pro', 'Montserrat', 'Nunito', 'Nunito Sans', 'Inter', 'Roboto', 'Open Sans', 'Work Sans', 'DM Sans', 'Raleway', 'Kumbh Sans', 'Mulish', 'Lato', 'Josefin Sans', 'Comfortaa', 'Varela Round', 'Baloo 2', 'Readex Pro', 'Epilogue', 'Public Sans', 'Rubik', 'Barlow', 'Encode Sans', 'Gantari', 'Onest', 'Golos Text', 'Geologica', 'Afacad', 'Instrument Sans', 'Hanken Grotesk', 'Livvic', 'League Spartan', 'Reddit Sans', 'Bai Jamjuree', 'Prompt', 'Sarabun', 'Kanit', 'Mitr', 'Space Grotesk', 'Syne', 'Lexend Exa', 'Cabin', 'Maven Pro', 'Questrial', 'Didact Gothic', 'Tenor Sans', 'Gothic A1', 'Be Vietnam', 'Arimo', 'Noto Sans', 'Source Sans 3', 'IBM Plex Sans', 'Fira Sans', 'Exo 2', 'Dosis', 'Oxygen', 'Ubuntu', 'Titillium Web', 'Asap', 'Heebo', 'Karla', 'Archivo', 'Overpass', 'Signika', 'Commissioner', 'Sen', 'Chivo', 'Libre Franklin', 'Mada', 'Hind', 'Catamaran', 'Assistant', 'Cairo', 'Almarai', 'Tajawal'];
const link = `https://fonts.googleapis.com/css2?${fonts.map((f) => 'family=' + f.replace(/ /g, '+') + ':wght@400').join('&')}&display=block`;
const page = join(tmpdir(), 'font-measure.html');
writeFileSync(page, `<link rel="stylesheet" href="${link}"><body>x</body>`);
const b = await chromium.launch({ channel: 'chrome', headless: true });
const p = await b.newPage();
await p.goto(pathToFileURL(page).href, { waitUntil: 'networkidle' });
const res = await p.evaluate(async (fonts) => {
  const out = [];
  for (const f of fonts) {
    try { await document.fonts.load(`12px "${f}"`, 'Trần Thị'); } catch { /* bỏ qua */ }
    if (!document.fonts.check(`12px "${f}"`)) { out.push([f, null]); continue; }
    const c = document.createElement('canvas').getContext('2d'); c.font = `12px "${f}"`;
    out.push([f, c.measureText('Trần Thị Sắp Lịch').width, c.measureText('0 / 11,800,000').width]);
  }
  return out;
}, fonts);
await b.close();
const rank = res.filter((r) => r[1]).map(([f, a, c]) => ({ f, a: +a.toFixed(1), n: +c.toFixed(1), d: Math.abs(a / c - t1 / t2) })).sort((x, y) => x.d - y.d);
console.log(rank.slice(0, 14).map((r) => `${r.f}: ${r.a} / ${r.n}  (tỉ lệ ${(r.a / r.n).toFixed(3)})`).join('\n'));
