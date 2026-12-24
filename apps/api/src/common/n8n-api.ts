/** Hàm thuần cho các API n8n gọi vào (đặc tả "tích hợp với n8n"): nhận diện học viên, điều kiện học lý thuyết online, học phí lần 1. */
import { createHash, timingSafeEqual } from 'crypto';

/** Mã học viên n8n dùng (`hv_id`) là id ở hệ cơ số 36, ví dụ 4t25. Trả 0 nếu không hợp lệ. */
export function parseHvId(v: unknown): number {
  const s = String(v ?? '').trim().toLowerCase();
  if (!/^[0-9a-z]{1,10}$/.test(s)) return 0;
  const n = parseInt(s, 36);
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
}
export const hvIdOf = (id: number) => id.toString(36);

/** Số điện thoại → 9 số cuối (nhận 0xxxxxxxxx, 84xxxxxxxxx, +84…). Rỗng nếu không đủ 9 số. */
export function phoneTail(v: unknown): string {
  const d = String(v ?? '').replace(/\D/g, '');
  return d.length >= 9 ? d.slice(-9) : '';
}

/** Học lý thuyết online: hạng B, C1 hoặc nâng hạng (học viên đã có bằng cũ). Hạng khác chỉ học trực tiếp. */
export function onlineLicenseOk(license: string | null | undefined, currentLicense: string | null | undefined): boolean {
  const l = String(license ?? '').trim().toUpperCase();
  return l === 'B' || l === 'C1' || String(currentLicense ?? '').trim() !== '';
}

/** Đã đóng học phí lần 1 chưa (theo TỔNG tiền đã thu, không theo nhãn đợt của phiếu): có lịch đóng thì tổng đã thu ≥ đợt đầu; không có lịch thì chỉ cần đã đóng khoản nào đó; chưa đặt học phí thì coi là đạt. */
export function firstInstallmentPaid(total: number, paid: number, schedule: { date?: string; amount?: number }[]): boolean {
  if (!(total > 0)) return true;
  // Đợt 1 = đợt có hạn sớm nhất; đợt chưa định ngày xếp CUỐI (như lịch lưu trên hồ sơ).
  // Trước đây đợt chưa định ngày (chuỗi rỗng) bị xếp lên đầu và bị coi là đợt 1 (lỗi hồ sơ 4t3k).
  const rows = (Array.isArray(schedule) ? schedule : []).filter((x) => Number(x?.amount) > 0);
  const first = [...rows.filter((x) => x.date).sort((a, b) => String(a.date).localeCompare(String(b.date))), ...rows.filter((x) => !x.date)][0];
  const need = first ? Math.min(Number(first.amount), total) : 1;
  return paid + 0.5 >= need;
}

/** So khóa không lộ độ dài/thời gian. */
export function sameKey(given: unknown, stored: string): boolean {
  if (!stored || typeof given !== 'string' || !given) return false;
  const a = createHash('sha256').update(given).digest(), b = createHash('sha256').update(stored).digest();
  return timingSafeEqual(a, b);
}

/** Hạng gửi cho n8n: "B số sàn" / "B số tự động" khi tên khóa học cho biết loại số; không thì chỉ hạng. */
export function hangLabel(license: string | null | undefined, courseTitle: string | null | undefined): string {
  const l = String(license ?? '').trim(), t = String(courseTitle ?? '').toLowerCase();
  if (!l) return '';
  if (/số\s*sàn/.test(t)) return `${l} số sàn`;
  if (/số\s*tự\s*động|\bstd\b/.test(t)) return `${l} số tự động`;
  return l;
}
