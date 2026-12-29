/**
 * Ghi chú (note) của ô buổi DAT trên Sheet LLV: SĐT, tỉnh, địa chỉ và chỗ đón của từng học viên. Hàm thuần, không gọi Google.
 *  - Mỗi ô một ghi chú, gộp mọi học viên DAT mà hệ thống đã ghi dòng trong ô đó (ô gộp nhiều buổi cũng vậy).
 *  - Chỉ ghi đè / xóa ghi chú còn NGUYÊN VĂN như hệ thống đã ghi; ghi chú của người khác giữ nguyên, chỉ báo.
 */
import { DesiredLine, Merge, PERIOD_LABEL, Period, SyncState, keyOf, locate, masterCell, normName } from './sheet-plan';

/** Google không công bố giới hạn riêng cho ghi chú ô (chữ trong ô tối đa 50.000 ký tự); vẫn rút gọn địa chỉ để đọc được trên điện thoại. */
export const NOTE_DIA_CHI_MAX = 150, NOTE_DON_MAX = 200;
export const CHUA_BAO_DON = 'chưa báo, thầy liên hệ';
const gon = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim();
/** Địa chỉ dài quá thì bỏ dần phần đầu (số nhà, ấp), giữ xã / huyện / tỉnh. */
export function rutGonDiaChi(diaChi: unknown, max = NOTE_DIA_CHI_MAX): string {
  let t = gon(diaChi);
  while (t.length > max && t.includes(',')) t = t.slice(t.indexOf(',') + 1).trim();
  return t.length > max ? '…' + t.slice(-(max - 1)) : t;
}
export function ghiChuHocVien(o: { ten: string; sdt?: string | null; tinh?: string; diaChi?: string | null; don?: string }): string {
  const don = gon(o.don);
  return [`${gon(o.ten)} - ${gon(o.sdt) || 'chưa có SĐT'}`, `Tỉnh: ${gon(o.tinh) || 'chưa rõ'} · ĐC: ${rutGonDiaChi(o.diaChi) || 'chưa có'}`, `Đón: ${don ? (don.length > NOTE_DON_MAX ? don.slice(0, NOTE_DON_MAX - 1) + '…' : don) : CHUA_BAO_DON}`].join('\n');
}

export interface NoteState { text: string; teacher: string; date: string; period: Period; /** Ô đang có ghi chú của người khác nên chưa ghi. */ khac?: boolean }
export interface NoteWant extends NoteState { row: number; col: number }
export interface NotePlan { edits: { row: number; col: number; note: string }[]; notes: Record<string, NoteState>; conflicts: string[] }
interface TabIn { year: number; month: number; grid: string[][]; merges: Merge[]; from: string; to: string }

/** Ghi chú cần có của từng ô trong MỘT tab, tính theo các dòng hệ thống đang giữ (state) sau khi ghi chữ. null = không nhận ra tab. */
export function wantNotes(o: TabIn & { desired: DesiredLine[]; entries: SyncState['entries'] }): Map<string, NoteWant> | null {
  const loc = locate(o.grid, o.year, o.month); if (!loc) return null;
  const prefix = `${o.year}-${String(o.month).padStart(2, '0')}-`, out = new Map<string, NoteWant>();
  for (const d of o.desired) {
    if (!d.note || !d.date.startsWith(prefix) || d.date < o.from || d.date > o.to) continue;
    if (!o.entries[keyOf(d.date, d.period, d.teacherId)]?.some((e) => e.id === d.id && !e.manual)) continue;   // dòng người sắp lịch tự gõ / đã sửa tay: không đụng ô đó
    const col = loc.cols.get(normName(d.teacher)), rows = loc.rows.get(d.date), row = rows?.[d.period]; if (col === undefined || row === undefined) continue;
    const m = masterCell(row, col, o.merges), first = (['sang', 'chieu', 'toi'] as Period[]).find((p) => rows![p] === m.r) ?? d.period, k = keyOf(d.date, first, d.teacherId), cur = out.get(k);
    if (cur) { if (!cur.text.split('\n\n').includes(d.note)) cur.text += '\n\n' + d.note; } else out.set(k, { text: d.note, teacher: d.teacher, date: d.date, period: first, row: m.r, col: m.c });
  }
  return out;
}
const trongTab = (o: TabIn, date: string) => date.startsWith(`${o.year}-${String(o.month).padStart(2, '0')}-`) && date >= o.from && date <= o.to;
/** Có gì cần đọc / ghi không (để khỏi gọi Google mỗi 2 phút). */
export function notesChanged(o: TabIn & { want: Map<string, NoteWant>; prev: Record<string, NoteState> }): boolean {
  return [...o.want].some(([k, w]) => o.prev[k]?.text !== w.text || !!o.prev[k]?.khac) || Object.entries(o.prev).some(([k, p]) => trongTab(o, p.date) && !o.want.has(k));
}
/** `current`: ghi chú đang có trên sheet (sau khi đã ghi chữ và gộp / tách ô). */
export function planNotes(o: TabIn & { want: Map<string, NoteWant>; prev: Record<string, NoteState>; current: string[][] }): NotePlan {
  const res: NotePlan = { edits: [], notes: { ...o.prev }, conflicts: [] }, loc = locate(o.grid, o.year, o.month); if (!loc) return res;
  const at = (r: number, c: number) => String(o.current[r]?.[c] ?? '').replace(/\r\n/g, '\n').trim(), cua = new Set(Object.values(o.prev).filter((p) => !p.khac).map((p) => p.text)), dung = new Set<string>();
  for (const [k, w] of o.want) {
    const cur = at(w.row, w.col), { row, col, ...st } = w; dung.add(`${row},${col}`);
    if (cur && cur !== w.text && !cua.has(cur)) { res.notes[k] = { ...st, khac: true }; res.conflicts.push(`Ô ${PERIOD_LABEL[w.period]} ${w.date.split('-').reverse().join('/')} · ${w.teacher} đã có ghi chú khác: giữ nguyên, chưa ghi SĐT, tỉnh, chỗ đón của học viên.`); continue; }
    if (cur !== w.text) res.edits.push({ row, col, note: w.text });
    res.notes[k] = st;
  }
  for (const [k, p] of Object.entries(o.prev)) {   // ô không còn buổi DAT của hệ thống: gỡ ghi chú của mình
    if (o.want.has(k) || !trongTab(o, p.date)) continue;
    const col = loc.cols.get(normName(p.teacher)), row = loc.rows.get(p.date)?.[p.period];
    if (!p.khac && col !== undefined && row !== undefined && !dung.has(`${row},${col}`) && at(row, col) === p.text) res.edits.push({ row, col, note: '' });
    delete res.notes[k];
  }
  return res;
}
