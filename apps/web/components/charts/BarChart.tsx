import { numberFormat } from '@/lib/format';

/** Biểu đồ cột (SVG, không cần thư viện): trục dọc tự chia vạch, mỗi cột có chú thích khi rê chuột. */
export function BarChart({ labels, values, unit, height = 260 }: { labels: string[]; values: number[]; unit: string; height?: number }) {
  const max = Math.max(1, ...values), steps = 4, W = 640, padL = 56, padB = 28, padT = 10, innerW = W - padL - 8, innerH = height - padB - padT;
  const nice = (() => { const raw = max / steps, p = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p; })(), top = nice * steps;
  const bw = Math.max(2, Math.min(34, innerW / Math.max(1, values.length) - 3)), every = Math.ceil(values.length / 10);
  const short = (n: number) => (n >= 1e9 ? `${+(n / 1e9).toFixed(1)}tỷ` : n >= 1e6 ? `${+(n / 1e6).toFixed(1)}tr` : n >= 1e3 ? `${+(n / 1e3).toFixed(0)}k` : String(n));
  return (
    <svg viewBox={`0 0 ${W} ${height}`} role="img" aria-label={`Biểu đồ ${unit}`} className="block h-auto w-full max-w-full">
      {Array.from({ length: steps + 1 }, (_, i) => { const y = padT + innerH - (innerH * i) / steps; return <g key={i}><line x1={padL} x2={W - 8} y1={y} y2={y} className="stroke-slate-200" /><text x={padL - 6} y={y + 4} textAnchor="end" className="fill-slate-500 text-[11px]">{short((top * i) / steps)}</text></g>; })}
      {values.map((v, i) => {
        const x = padL + (innerW / values.length) * (i + 0.5) - bw / 2, h = (innerH * v) / top;
        return (
          <g key={i}>
            <rect x={x} y={padT + innerH - h} width={bw} height={Math.max(h, v > 0 ? 1 : 0)} rx={2} className="fill-brand"><title>{`${labels[i]}: ${numberFormat(v)} ${unit}`}</title></rect>
            {i % every === 0 ? <text x={x + bw / 2} y={height - 8} textAnchor="middle" className="fill-slate-500 text-[11px]">{labels[i]}</text> : null}
          </g>
        );
      })}
    </svg>
  );
}

/** Biểu đồ thanh ngang cho vài hạng mục (ví dụ trạng thái học viên). */
export function HBarChart({ labels, values, unit }: { labels: string[]; values: number[]; unit: string }) {
  const max = Math.max(1, ...values);
  return (
    <ul className="m-0 list-none space-y-3 p-0" aria-label={`Biểu đồ ${unit}`}>
      {labels.map((l, i) => (
        <li key={l}>
          <div className="mb-1 flex justify-between text-[13px]"><span className="text-slate-600">{l}</span><b className="text-slate-800">{numberFormat(values[i] ?? 0)}</b></div>
          <div className="h-2.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-brand" style={{ width: `${((values[i] ?? 0) / max) * 100}%` }} /></div>
        </li>
      ))}
    </ul>
  );
}
