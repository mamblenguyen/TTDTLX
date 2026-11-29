/**
 * "Việc hôm nay" của văn phòng: gom mọi việc đang chờ người sắp lịch / quản trị xử lý về một danh sách.
 * Phần thuần (không đụng CSDL) để kiểm thử: sắp xếp mức ưu tiên, tổng số việc, câu nhắc giáo viên.
 */
export type InboxTone = 'bad' | 'warn' | 'info';
export interface InboxLink { page: string; args?: Record<string, string | number> }
export interface InboxItem {
  title: string; meta?: string;
  /** Mở trang xử lý. */ open?: InboxLink;
  /** Nhắc giáo viên ngay trên danh sách (POST /inbox/remind-teacher/:sessionId). */ remindSessionId?: number;
  /** Việc báo tay Zalo: nội dung soạn sẵn + liên kết mở Zalo + mã việc. */ zalo?: { taskId: number; text: string; link: string };
}
export interface InboxSection {
  key: string; title: string; tone: InboxTone; count: number; hint: string;
  items: InboxItem[]; cta?: { label: string; link: InboxLink }; more?: InboxLink;
}

const RANK: Record<InboxTone, number> = { bad: 0, warn: 1, info: 2 };

/** Chỉ giữ mục có việc; việc gấp (đỏ) lên trước, trong cùng mức giữ nguyên thứ tự khai báo. */
export function orderSections(list: InboxSection[]): InboxSection[] {
  return list.map((s, i) => ({ s, i })).filter((x) => x.s.count > 0).sort((a, b) => RANK[a.s.tone] - RANK[b.s.tone] || a.i - b.i).map((x) => x.s);
}
export const inboxTotal = (list: InboxSection[]) => list.reduce((n, s) => n + Math.max(0, s.count), 0);

/** Buổi thực hành đã kết thúc mà giáo viên chưa báo cáo: cần điểm danh (sân thô và lý thuyết thì không). */
export function needsTeacherReport(s: { type: string; category?: string | null }): boolean {
  return s.type === 'Thực hành' && s.category !== 'san_tho';
}
export function remindText(s: { date: string; start: string; end: string; dat: boolean; students: string[] }): { title: string; message: string } {
  const [y, m, d] = s.date.split('-'), day = `${d}/${m}/${y}`, who = s.students.length ? ` (${s.students.slice(0, 3).join(', ')}${s.students.length > 3 ? '…' : ''})` : '';
  return s.dat
    ? { title: 'Nhắc báo cáo phiên chạy DAT', message: `Buổi DAT ${day} ${s.start}–${s.end}${who} chưa có báo cáo. Vui lòng nhập số giờ, số km, giờ chạy tối và tải ảnh phiên chạy DAT.` }
    : { title: 'Nhắc điểm danh buổi thực hành', message: `Buổi thực hành ${day} ${s.start}–${s.end}${who} chưa được điểm danh. Vui lòng điểm danh và nhập giờ thực học.` };
}
