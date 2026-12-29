/**
 * Rước học viên ở tỉnh – quy tắc thuần hàm (không đụng CSDL) để kiểm thử.
 * Chuyến rước luôn ghép vào một buổi DAT có sẵn của thầy trong đúng ngày; hệ thống không tạo chuyến rước riêng
 * và không tự dời buổi DAT đã báo học viên.
 */
import { toMinutes } from './time';

export type PickupKind = 'san_tho' | 'cam_ung' | 'thi';
/** Chặng rước: đón lên trung tâm / chở về tỉnh sau buổi học. */
export type PickupChieu = 'di' | 've';
export const chieuOf = (v: unknown): PickupChieu => (v === 've' ? 've' : 'di');
export const PICKUP_KIND_LABEL: Record<PickupKind, string> = { san_tho: 'Sân thô', cam_ung: 'Cảm ứng', thi: 'Thi' };
/** Thời gian rước cộng vào buổi DAT: giới hạn hợp lý khi nhập tay. */
export const PICKUP_MIN = 10, PICKUP_MAX = 360, PICKUP_DEFAULT = 90;

/** Học viên có tỉnh = ở xa, cần rước. */
/** Tên thầy/cô kèm danh xưng, không thêm "Thầy" nếu tên đã có sẵn danh xưng. */
export const teacherTitle = (name: string): string => (/^(Thầy|Cô)\s/i.test(String(name).trim()) ? String(name).trim() : 'Thầy ' + String(name).trim());
export const needsPickup = (province: unknown): boolean => String(province ?? '').trim().length > 0;
/** Hồ sơ ghi "Không rước" (học viên tự đi): không vào danh sách chờ rước sân thô / cảm ứng / thi, không được ghép rước DAT. */
export const noPickup = (data: unknown): boolean => !!data && typeof data === 'object' && (data as any).ruoc === 'khong';
/** Luồng rước theo nơi đăng ký (ô tỉnh trống = Cần Thơ). */
export const pickupFlowLabel = (province: unknown, data: unknown): string => noPickup(data) ? 'Không rước (học viên tự đi)' : needsPickup(province) ? `Văn phòng ${String(province).trim()}: rước khi học sân thô, cảm ứng và đi thi (DAT học tại nơi đăng ký)` : 'Đăng ký ở Cần Thơ: rước khi học DAT (khi học viên xin), sân thô và cảm ứng tự đi';
export const cleanProvince = (v: unknown): string => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 100);

/** Hạng mục buổi học nào cần rước: sân thô và cảm ứng (lý thuyết, sa hình, DAT thì không). */
export function pickupKindOfSession(s: { type: string; category?: string | null }): PickupKind | null {
  if (s.category === 'san_tho') return 'san_tho';
  if (s.type === 'Mô phỏng' && (s.category === 'cam_ung' || s.category === 'cam_ung_duong_truong')) return 'cam_ung';
  return null;
}

export function normExtra(v: unknown): number {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? n : PICKUP_DEFAULT;
}
export const extraError = (n: number): string | null => (n < PICKUP_MIN || n > PICKUP_MAX ? `Thời gian đi rước phải từ ${PICKUP_MIN} đến ${PICKUP_MAX} phút.` : null);

const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
/** Giờ kết thúc mới sau khi cộng (delta > 0) hoặc bớt (delta < 0) phút; null nếu vượt 23:59 hoặc không còn sau giờ bắt đầu. */
export function shiftEnd(start: string, end: string, delta: number): string | null {
  const s = toMinutes(start), e = toMinutes(end);
  if (s < 0 || e < 0) return null;
  const n = e + delta;
  return n <= s || n > 23 * 60 + 59 ? null : hm(n);
}

const dmy = (d: string) => d.split('-').reverse().join('/');
const WD = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const wd = (d: string) => WD[new Date(d + 'T12:00:00Z').getUTCDay()];

export interface PickupLine { studentName: string; kind: PickupKind; address: string; phone?: string; pickupAt?: string; learnAt?: string; learnDate?: string; /** chặng về: giờ xuất phát ở trung tâm = pickupAt, giờ tới điểm trả = dropAt */ chieu?: PickupChieu; dropAt?: string }

/** Tin cho học viên được rước. */
export function studentPickupMessage(p: { kind: PickupKind; date: string; teacherName: string; address: string; extra: number; start: string; pickupAt?: string; learnAt?: string; datDate?: string }): { title: string; message: string } {
  const early = !!p.datDate && p.datDate !== p.date;   // rước ở buổi DAT của ngày trước buổi học
  return {
    title: 'Lịch rước học viên',
    message: [`Trung tâm sẽ rước bạn để đi ${PICKUP_KIND_LABEL[p.kind].toLowerCase()} ngày ${wd(p.date)} ${dmy(p.date)}.`, early ? `Thầy đón bạn trước đó, vào ngày ${wd(p.datDate!)} ${dmy(p.datDate!)}.` : '', `Điểm đón: ${p.address}.`, p.pickupAt ? `Thầy dự kiến đón bạn lúc khoảng ${p.pickupAt}${p.learnAt && !early ? `, kịp về trung tâm trước giờ học ${p.learnAt}` : ''}.` : '', p.teacherName ? `Giáo viên phụ trách: ${teacherTitle(p.teacherName)}.` : '', 'Vui lòng giữ điện thoại, thầy sẽ liên hệ khi đến.'].filter(Boolean).join('\n'),
  };
}
/** Tin cho học viên được chở về tỉnh sau buổi học (chặng về, chỉ báo). */
export function studentReturnMessage(p: { kind: PickupKind; date: string; teacherName: string; address: string; departAt: string; dropAt: string; plate?: string }): { title: string; message: string } {
  return {
    title: 'Lịch chở về sau buổi học',
    message: [`Sau buổi ${PICKUP_KIND_LABEL[p.kind].toLowerCase()} ngày ${wd(p.date)} ${dmy(p.date)}, ${p.teacherName ? teacherTitle(p.teacherName) : 'thầy'}${p.plate ? ` (xe ${p.plate})` : ''} chở bạn về ${p.address || 'điểm đã hẹn'}.`, p.departAt ? `Xuất phát ở trung tâm khoảng ${p.departAt}${p.dropAt ? `, tới nơi khoảng ${p.dropAt}` : ''}.` : '', 'Bạn không cần trả lời tin này.'].filter(Boolean).join('\n'),
  };
}
/** Tin cho thầy: danh sách người cần rước (chặng đi) và cần chở về (chặng về) trong buổi DAT. */
export function teacherPickupMessage(date: string, start: string, end: string, lines: PickupLine[]): { title: string; message: string } {
  return {
    title: `Buổi DAT kèm rước (${lines.length} học viên)`,
    message: [`Buổi DAT ${wd(date)} ${dmy(date)} ${start}–${end} có đi rước học viên. Thầy tự sắp tuyến cho hợp lý:`, ...lines.map((l) => l.chieu === 've'
      ? `• ${l.studentName} (chở về sau ${PICKUP_KIND_LABEL[l.kind].toLowerCase()}) – ${l.address}${l.phone ? ' · ' + l.phone : ''}${l.pickupAt ? ` · xuất phát khoảng ${l.pickupAt}${l.dropAt ? `, tới nơi khoảng ${l.dropAt}` : ''}` : ''}`
      : `• ${l.studentName} (${PICKUP_KIND_LABEL[l.kind]}${l.learnDate ? ' ngày ' + dmy(l.learnDate) : ''}) – ${l.address}${l.phone ? ' · ' + l.phone : ''}${l.pickupAt ? ` · đón khoảng ${l.pickupAt}${l.learnAt ? `, học ${l.learnAt}` : ''}` : ''}`)].join('\n'),
  };
}

/**
 * Thời gian di chuyển ƯỚC LƯỢNG một chiều từ trung tâm (Cần Thơ) tới tỉnh của học viên, đơn vị phút.
 * Dùng để gợi ý thời gian đi rước và tính giờ đón: học viên phải về tới trung tâm TRƯỚC giờ học.
 */
export const TRAVEL_ONE_WAY: Record<string, number> = {
  'hậu giang': 60, 'sóc trăng': 75, 'vĩnh long': 70, 'đồng tháp': 100, 'an giang': 100, 'trà vinh': 100, 'bến tre': 100,
  'bạc liêu': 120, 'tiền giang': 120, 'long an': 150, 'kiên giang': 150, 'cà mau': 150,
};
export const TRAVEL_DEFAULT = 90;
/** Dừng thêm một điểm đón trong cùng chuyến (cùng tỉnh). */
export const STOP_EXTRA = 10;
/** Học viên phải về tới trung tâm trước giờ học ít nhất bấy nhiêu phút. */
export const ARRIVE_BUFFER = 15;

export function oneWayMinutes(province: unknown): number {
  const p = String(province ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
  for (const [k, v] of Object.entries(TRAVEL_ONE_WAY)) if (p.includes(k)) return v;
  return TRAVEL_DEFAULT;
}
const roundUp5 = (n: number) => Math.ceil(n / 5) * 5;
/** Thời gian đi rước gợi ý cộng vào buổi DAT: người đầu tiên của tỉnh = đi và về; người cùng tỉnh đã có trong buổi = chỉ thêm một điểm dừng. */
export function suggestExtra(province: unknown, sameProvinceAlready: boolean): number {
  return sameProvinceAlready ? STOP_EXTRA : Math.min(PICKUP_MAX, Math.max(PICKUP_MIN, roundUp5(2 * oneWayMinutes(province))));
}
const toHm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
/** Giờ học viên về tới trung tâm (= giờ kết thúc buổi DAT sau khi cộng) và giờ đón tại nhà ≈ về tới trừ thời gian một chiều. */
export function pickupTiming(newEnd: string, province: unknown, learnStart?: string | null): { arriveAt: string; pickupAt: string; learnAt: string; late: boolean } {
  const end = toMinutes(newEnd), arrive = end < 0 ? 0 : end;
  const learn = learnStart ? toMinutes(learnStart) : -1;
  return { arriveAt: toHm(arrive), pickupAt: toHm(Math.max(0, arrive - oneWayMinutes(province))), learnAt: learnStart ?? '', late: learn >= 0 && arrive + ARRIVE_BUFFER > learn };
}

/* ---------- Luật ghép học viên tỉnh vào một buổi DAT (chốt 26/12/2026) ---------- */
/** Mỗi buổi DAT rước tối đa bấy nhiêu học viên tỉnh, và các học viên phải CÙNG TỈNH. */
export const PICKUP_MAX_PER_DAT = 2;
const provKey = (p: unknown) => String(p ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/^(tinh|tp\.?|thanh pho)\s+/, '').replace(/\s+/g, ' ').trim().replace(/^rach gia$/, 'kien giang');   // văn phòng Rạch Giá = tỉnh Kiên Giang
export const sameProvince = (a: unknown, b: unknown): boolean => provKey(a) === provKey(b);
/**
 * Lý do KHÔNG ghép được một học viên tỉnh vào buổi DAT (rỗng = được):
 * - học viên được rước chính là học viên chạy DAT buổi đó (không tự rước mình);
 * - buổi đã rước đủ PICKUP_MAX_PER_DAT học viên;
 * - buổi đang rước học viên ở tỉnh khác.
 * `others`: các học viên ĐÃ ghép vào buổi (không gồm chính học viên đang xét).
 */
export function pairingErrors(o: { studentId: number; province: unknown; driverIds: number[]; others: { studentId: number; province: unknown }[] }): string[] {
  const e: string[] = [], others = o.others.filter((x) => x.studentId !== o.studentId);
  if (o.driverIds.includes(o.studentId)) e.push('Học viên cần rước đang chạy DAT trong chính buổi này, không ghép rước vào buổi của mình.');
  if (others.length >= PICKUP_MAX_PER_DAT) e.push(`Buổi DAT đã rước đủ ${PICKUP_MAX_PER_DAT} học viên.`);
  const lech = others.find((x) => !sameProvince(x.province, o.province));
  if (lech) e.push(`Buổi DAT đang rước học viên ở ${String(lech.province ?? '').trim() || 'tỉnh khác'}; mỗi buổi chỉ rước học viên cùng tỉnh.`);
  return e;
}
/** Lý do của buổi DAT chưa gắn xe (nhập từ sheet LLV…): vẫn hiện để người sắp lịch bổ sung xe. */
export const NO_VEHICLE_REASON = 'Thiếu xe – bổ sung xe cho buổi DAT để ghép rước.';

/* ---------- Dòng thời gian của các chặng rước trong một buổi DAT (đợt 2, 27/12/2026) ---------- */
export interface RideLeg { id: number; chieu: PickupChieu; extra: number; province: unknown }
export interface LegTime { /** di: giờ đón ở tỉnh; ve: giờ xuất phát ở trung tâm */ gioDon: string; /** di: giờ về tới trung tâm; ve: '' */ gioVe: string; /** ve: giờ tới điểm trả; di: '' */ gioTra: string }
/**
 * Thời gian rước cộng SAU giờ học thật của buổi DAT (end0 = giờ kết thúc đang lưu − tổng phút rước).
 * Thứ tự: các chặng đi trước (đón về trung tâm), rồi các chặng về (chở học viên đã học xong về tỉnh); trong mỗi nhóm theo thứ tự ghép.
 * Chặng về thứ hai cùng tỉnh đi chung chuyến: cùng giờ xuất phát, tới nơi sau thêm một điểm dừng.
 */
export function rideTimeline(end0: number, legs: RideLeg[]): Map<number, LegTime> {
  const out = new Map<number, LegTime>(), sorted = [...legs.filter((l) => l.chieu !== 've').sort((a, b) => a.id - b.id), ...legs.filter((l) => l.chieu === 've').sort((a, b) => a.id - b.id)];
  let t = end0, lastVe: { depart: number; tra: number; province: unknown } | null = null;
  for (const l of sorted) {
    if (l.chieu === 've') {
      const prev: { depart: number; tra: number; province: unknown } | null = lastVe;
      const shared: boolean = !!prev && sameProvince(prev.province, l.province);
      const depart: number = shared && prev ? prev.depart : t, tra: number = shared && prev ? prev.tra + l.extra : depart + oneWayMinutes(l.province);
      t += l.extra; lastVe = { depart, tra, province: l.province };
      out.set(l.id, { gioDon: toHm(Math.max(0, depart)), gioVe: '', gioTra: toHm(Math.min(23 * 60 + 59, tra)) });
    } else {
      t += l.extra;
      out.set(l.id, { gioDon: toHm(Math.max(0, t - oneWayMinutes(l.province))), gioVe: toHm(Math.max(0, t)), gioTra: '' });
    }
  }
  return out;
}
/** Giờ học thật của buổi DAT (học viên DAT học tới đây); phần sau là thầy và xe đi rước. */
export function lessonEnd(start: string, storedEnd: string, totalExtra: number): string {
  if (!totalExtra) return storedEnd;
  return shiftEnd(start, storedEnd, -totalExtra) ?? storedEnd;
}
/** Chặng về: học viên phải học xong trước giờ xuất phát. */
export const returnLate = (departAt: string, learnEnd: string | null | undefined): boolean => !!learnEnd && toMinutes(departAt) < toMinutes(learnEnd);

/* ---------- Câu chữ cho học viên tự chọn ghép rước (không lộ dữ liệu nội bộ / học viên khác) ---------- */
export const PUBLIC_FULL = 'Buổi này đã đủ chỗ, bạn chọn buổi khác.';
export const PUBLIC_OWN = 'Buổi này trùng lịch học của bạn.';
export const PUBLIC_NONE = 'Hiện chưa có chuyến phù hợp. Trung tâm sẽ sắp xe và báo bạn qua Zalo.';
/** Lý do nội bộ → câu chung cho học viên (bỏ trùng). */
export function publicReasons(reasons: string[]): string[] {
  const out = new Set<string>();
  for (const r of reasons) out.add(/chính buổi này|buổi của mình/.test(r) ? PUBLIC_OWN : PUBLIC_FULL);
  return [...out];
}
/** Câu trả kèm khi học viên tỉnh đặt / đổi buổi cần rước mà ngày đó chưa có chuyến ghép được. */
export const RUOC_CANH_BAO_TEXT = 'Trung tâm sẽ sắp xe rước và báo lại bạn qua Zalo.';
