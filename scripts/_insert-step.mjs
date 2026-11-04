// Công cụ tạm: chèn một đoạn bước kiểm thử (tệp .txt) vào scripts/admin-dom.mjs, trước bước "Chi tiết: hồ sơ tiếp nhận".
import { readFileSync, writeFileSync } from 'node:fs';
const [src] = process.argv.slice(2);
let s = readFileSync('scripts/admin-dom.mjs', 'utf8');
const k = "  await step('Chi tiết: hồ sơ tiếp nhận trước 17/10/2026";
const i = s.indexOf(k);
if (i < 0) throw new Error('không thấy điểm chèn');
writeFileSync('scripts/admin-dom.mjs', s.slice(0, i) + readFileSync(src, 'utf8') + s.slice(i));
