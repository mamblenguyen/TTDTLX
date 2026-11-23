/** Số tiền → chữ tiếng Việt (phiếu thu C40-BB). Ví dụ: 1030000 → "Một triệu không trăm ba mươi nghìn đồng". */
const DIGITS = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'];
const UNITS = ['', 'nghìn', 'triệu', 'tỷ'];

/** Đọc một nhóm 3 chữ số (0–999). `full` = đọc cả "không trăm" khi hàng trăm = 0 (nhóm không phải nhóm đầu). */
function readGroup(n: number, full: boolean): string {
  const h = Math.floor(n / 100), t = Math.floor((n % 100) / 10), u = n % 10;
  const parts: string[] = [];
  if (h > 0 || full) parts.push(DIGITS[h], 'trăm');
  if (t > 1) {
    parts.push(DIGITS[t], 'mươi');
    if (u === 1) parts.push('mốt'); else if (u === 4) parts.push('tư'); else if (u === 5) parts.push('lăm'); else if (u > 0) parts.push(DIGITS[u]);
  } else if (t === 1) {
    parts.push('mười');
    if (u === 5) parts.push('lăm'); else if (u > 0) parts.push(DIGITS[u]);
  } else if (u > 0) {
    if (h > 0 || full) parts.push('lẻ');
    parts.push(DIGITS[u]);
  }
  return parts.join(' ');
}

export function moneyToWords(value: number): string {
  const n = Math.round(Math.abs(Number(value) || 0));
  if (n === 0) return 'Không đồng';
  const groups: number[] = [];
  for (let x = n; x > 0; x = Math.floor(x / 1000)) groups.push(x % 1000);
  const out: string[] = [];
  for (let i = groups.length - 1; i >= 0; i--) {
    if (groups[i] === 0) continue;
    // nhóm "tỷ" lặp (>= 1e12) đọc nối "nghìn tỷ", "triệu tỷ"
    const unit = i < UNITS.length ? UNITS[i] : `${UNITS[(i - 1) % 3 + 1]} ${UNITS[3]}`.trim();
    const isFirst = out.length === 0;
    out.push([readGroup(groups[i], !isFirst), unit].filter(Boolean).join(' '));
  }
  const s = out.join(' ') + ' đồng';
  return (value < 0 ? 'Âm ' : '') + s.charAt(0).toUpperCase() + s.slice(1);
}
