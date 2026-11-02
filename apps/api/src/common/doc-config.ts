/** Cài đặt → Giấy tờ theo hạng (legal_config_columns / legal_config_save). */
import { HANG_OPTIONS, docDefaults } from './legal-student';

/** Các hạng hiện trên bảng: hạng của khóa học đang mở; chưa có khóa nào thì dùng danh sách mặc định. */
export function configColumns(courseLicenses: (string | null | undefined)[]): string[] {
  const codes = [...new Set(courseLicenses.map((c) => String(c ?? '')).filter(Boolean))];
  const use = codes.length ? codes : ['A1', 'A', 'B', 'C1', 'C', 'CE', 'D2', 'D'];
  return HANG_OPTIONS.filter((h) => use.includes(h));
}

/** Gộp các ô đã tick vào cấu hình hiện tại; hạng không hiện trên bảng giữ nguyên; reset thì về mặc định. */
export function configSave(current: Record<string, string[]>, posted: unknown, columns: string[], reset: boolean): Record<string, string[]> {
  if (reset) return docDefaults();
  const post = posted && typeof posted === 'object' && !Array.isArray(posted) ? (posted as Record<string, unknown>) : {};
  const next: Record<string, string[]> = {};
  for (const [type, list] of Object.entries(current)) {
    const raw = post[type], ticked = Array.isArray(raw) ? raw.map(String) : [];
    const keep = list.filter((h) => !columns.includes(h));
    const merged = new Set([...keep, ...ticked.filter((h) => columns.includes(h))]);
    next[type] = HANG_OPTIONS.filter((h) => merged.has(h));
  }
  return next;
}
