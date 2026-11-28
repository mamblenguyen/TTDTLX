/** Tiến độ học viên theo nội dung học (curriculum) – chuyển từ training-flow.php (flow_metrics / curriculum_progress). */
import { categoryOf, vehicleTraits } from './rules';
import { nightFraction } from './time';
import { SESSION_CATEGORIES } from './constants';

export interface CurriculumRow { id: string; ten: string; loai: string; so_luong: number; toi_da?: number; don_vi: 'buoi' | 'gio' | 'km' | 'ngay'; gio_kem?: number; ap_dung_tu?: string[]; bat_buoc: boolean; ghi_chu?: string }
export interface AttendedSession { /** giờ chạy tối do giáo viên báo cáo (buổi DAT); null/không có = tính theo giờ của buổi */ nightHours?: number | null; type: string; category?: string | null; content?: string | null; date: string; start: string; end: string; hours: number; km: number; vehicleKind?: string | null; vehicleClass?: string | null }
export interface CatMetric { sessions: number; hours: number; km: number; days: number }
export interface Metrics { cats: Record<string, CatMetric>; night: number; auto: number; truck: number }

export function metricsOf(att: AttendedSession[]): Metrics {
  const cats: Record<string, CatMetric> = {}; const days: Record<string, Set<string>> = {};
  for (const k of [...Object.keys(SESSION_CATEGORIES), 'thuc_hanh', 'khac']) { cats[k] = { sessions: 0, hours: 0, km: 0, days: 0 }; days[k] = new Set(); }
  const m: Metrics = { cats, night: 0, auto: 0, truck: 0 };
  for (const a of att) {
    const cat = categoryOf(a.type, a.content, a.category);
    const c = (cats[cat] ??= { sessions: 0, hours: 0, km: 0, days: 0 }); (days[cat] ??= new Set());
    c.sessions++; c.hours += a.hours; c.km += a.km; if (a.date) days[cat].add(a.date);
    if (cat === 'duong_truong') {
      const t = vehicleTraits(a.vehicleKind, a.vehicleClass);
      m.night += a.nightHours != null ? a.nightHours : a.hours * nightFraction(a.start, a.end);
      if (t.auto) m.auto += a.hours;
      if (t.truck) m.truck += a.hours;
    }
  }
  for (const k of Object.keys(cats)) { cats[k].hours = round2(cats[k].hours); cats[k].km = round2(cats[k].km); cats[k].days = days[k].size; }
  m.night = round2(m.night); m.auto = round2(m.auto); m.truck = round2(m.truck);
  return m;
}
const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Lý thuyết tại lớp theo lịch cố định: học xong chuỗi buổi theo lịch (qua buổi cuối) thì mặc định đủ số buổi, không cần học hết
 * (nhiều học viên không đi đủ được). Nút "Xác nhận tham gia" và điểm danh buổi lý thuyết đều KHÔNG tính vào tiến độ lý thuyết (xem ProgressService).
 */
export function applyTheory(m: Metrics, rows: CurriculumRow[], finished: boolean): Metrics {
  if (!finished) return m;
  const c = (m.cats.ly_thuyet ??= { sessions: 0, hours: 0, km: 0, days: 0 });
  for (const r of rows) if (r.loai === 'ly_thuyet') { c.sessions = Math.max(c.sessions, r.so_luong); c.hours = Math.max(c.hours, r.gio_kem ?? 0); c.days = Math.max(c.days, r.so_luong); }
  return m;
}

export interface ProgressItem { row: CurriculumRow; value: number; hours: number; tracked: boolean; ok: boolean }
export function progressOf(rows: CurriculumRow[], metrics: Metrics, onlineHours = 0): ProgressItem[] {
  return rows.map((row) => {
    let value = 0, hours = 0, tracked = true;
    if (row.loai === 'ly_thuyet_online') { value = hours = onlineHours; }
    else if (row.loai === 'khac') { tracked = false; }
    else if (row.loai === 'ban_dem' || row.loai === 'xe_tu_dong' || row.loai === 'xe_tai') {
      value = hours = { ban_dem: metrics.night, xe_tu_dong: metrics.auto, xe_tai: metrics.truck }[row.loai]!;
    } else {
      const c = metrics.cats[row.loai] ?? { sessions: 0, hours: 0, km: 0, days: 0 };
      value = { buoi: c.sessions, gio: c.hours, km: c.km, ngay: c.days }[row.don_vi] ?? 0; hours = c.hours;
    }
    const ok = tracked && value + 0.0001 >= row.so_luong && (!row.gio_kem || hours + 0.0001 >= row.gio_kem);
    return { row, value, hours, tracked, ok };
  });
}
/** Các mục áp dụng cho học viên theo hạng GPLX đang có (nâng hạng). */
export function rowsForStudent(rows: CurriculumRow[], currentLicense?: string | null): CurriculumRow[] {
  const from = String(currentLicense ?? '').toUpperCase();
  return rows.filter((r) => !r.ap_dung_tu?.length || r.ap_dung_tu.includes(from));
}
export function overallPercent(items: ProgressItem[]): number | null {
  let sum = 0, n = 0;
  for (const p of items) {
    if (!p.row.bat_buoc || !p.tracked) continue;
    const parts: number[] = [];
    if (p.row.so_luong > 0) parts.push(p.value / p.row.so_luong);
    if (p.row.gio_kem) parts.push(p.hours / p.row.gio_kem);
    sum += parts.length ? Math.floor(Math.min(1, Math.max(0, Math.min(...parts))) * 100) : p.ok ? 100 : 0; n++;
  }
  return n ? Math.round(sum / n) : null;
}
