'use client';
import { useEffect, useState } from 'react';

export function Flash({ type, children }: { type: 'ok' | 'error'; children: React.ReactNode }) {
  return children ? <div className={`dtlx-qldt-flash dtlx-qldt-flash--${type === 'ok' ? 'success' : 'error'}`}>{children}</div> : null;
}
export const Badge = ({ tone = 'gray', children }: { tone?: 'gray' | 'green' | 'red' | 'blue'; children: React.ReactNode }) => <span className={`dtlx-qldt-badge dtlx-qldt-badge-${tone}`}>{children}</span>;
export const Card = ({ title, children }: { title?: string; children: React.ReactNode }) => <section className="dtlx-qldt-card">{title && <h3 className="dtlx-qldt-card-heading">{title}</h3>}{children}</section>;

export function Table<T extends Record<string, any>>({ cols, rows, empty = 'Chưa có dữ liệu.', onRow }: { cols: { key: string; label: string; render?: (r: T) => React.ReactNode }[]; rows: T[]; empty?: string; onRow?: (r: T) => void }) {
  return (
    <div className="dtlx-qldt-table-wrap">
      <table className="dtlx-qldt-table">
        <thead><tr>{cols.map((c) => <th key={c.key}>{c.label}</th>)}</tr></thead>
        <tbody>
          {rows.length === 0 && <tr><td colSpan={cols.length} className="dtlx-qldt-table-empty">{empty}</td></tr>}
          {rows.map((r, i) => <tr key={r.id ?? i} onClick={onRow ? () => onRow(r) : undefined} style={onRow ? { cursor: 'pointer' } : undefined}>{cols.map((c) => <td key={c.key}>{c.render ? c.render(r) : r[c.key]}</td>)}</tr>)}
        </tbody>
      </table>
    </div>
  );
}

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => { const f = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f); }, [onClose]);
  return (
    <div className="dtlx-dialog-backdrop" onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div className="dtlx-qldt-card" onClick={(e) => e.stopPropagation()} style={{ width: 'min(720px,100%)', maxHeight: '90vh', overflow: 'auto' }}>
        <h3 className="dtlx-qldt-card-heading">{title}</h3>{children}
      </div>
    </div>
  );
}

export function useLoad<T>(fn: () => Promise<T>, deps: any[]) {
  const [data, setData] = useState<T | null>(null); const [error, setError] = useState(''); const [loading, setLoading] = useState(true); const [tick, setTick] = useState(0);
  useEffect(() => { let on = true; setLoading(true); fn().then((d) => on && (setData(d), setError(''))).catch((e) => on && setError(e.message)).finally(() => on && setLoading(false)); return () => { on = false; }; /* eslint-disable-next-line */ }, [...deps, tick]);
  return { data, error, loading, reload: () => setTick((t) => t + 1) };
}

export function Field({ label, children }: { label: string; children: React.ReactNode }) { return <label className="dtlx-qldt-field"><span>{label}</span>{children}</label>; }
