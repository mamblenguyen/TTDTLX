/**
 * Biên dịch CSS riêng của từng trang (styles/inline/*.css, viết bằng lớp tiện ích Tailwind qua @apply) thành public/legacy/inline/*.css.
 * Mỗi tệp được nạp bằng thẻ <link> đúng chỗ trước đây là thẻ <style> trong trang, nên phạm vi áp dụng giữ nguyên.
 */
const { readdirSync, mkdirSync, rmSync } = require('fs');
const { join } = require('path');
const { execFileSync } = require('child_process');

const SRC = join(__dirname, '..', 'styles', 'inline'), OUT = join(__dirname, '..', 'public', 'legacy', 'inline');
const bin = require.resolve('tailwindcss/lib/cli.js');
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const files = readdirSync(SRC).filter((f) => f.endsWith('.css'));
for (const f of files) execFileSync(process.execPath, [bin, '-i', join(SRC, f), '-o', join(OUT, f), '--minify'], { stdio: ['ignore', 'ignore', 'inherit'], cwd: join(__dirname, '..') });
console.log(`Đã biên dịch ${files.length} tệp CSS riêng của trang.`);
