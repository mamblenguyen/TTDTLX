'use client';
/** Ô giờ 24h (HH:mm) – không phụ thuộc định dạng AM/PM của trình duyệt. */
export default function Time24({ value, onChange, step = 5, ...rest }: { value: string; onChange: (v: string) => void; step?: number } & Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'value' | 'onChange'>) {
  const [h, m] = (value || '').split(':');
  const set = (nh: string, nm: string) => onChange(nh ? `${nh}:${nm || '00'}` : '');
  return (
    <span className="dtlx-time24">
      <select {...rest} value={h || ''} onChange={(e) => set(e.target.value, m)}><option value="">--</option>{Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0')).map((x) => <option key={x}>{x}</option>)}</select>
      <b>:</b>
      <select {...rest} value={m || ''} onChange={(e) => set(h || '00', e.target.value)} disabled={!h}>{Array.from({ length: 60 / step }, (_, i) => String(i * step).padStart(2, '0')).map((x) => <option key={x}>{x}</option>)}</select>
    </span>
  );
}
