/** Hàng đợi "Cần báo Zalo" – quy tắc thuần hàm: khi nào một thông báo cho học viên phải để người sắp lịch báo tay qua Zalo. */
import { PROGRESS_ALERT_TITLE } from './progress-alert';
import { zaloPhone } from './notify-delivery';
import { addDays } from './time';
import { boQuaMa, boQuaText, soKhongZalo } from './n8n-jobs';
import { laTinTraLai } from './tin-tra-lai';
import { TAM_DUNG_NHAN } from './tam-dung-tin';

/** Loại thông báo vào hàng đợi: lịch học (đặt/đổi/hủy), nhắc trước buổi học, nhắc học phí, nhắc hạn đóng đợt. */
export const ZALO_QUEUE_TYPES = ['schedule', 'reminder', 'debt', 'installment'];
/** Loại quan trọng: học viên đã cài app nhưng lâu không mở app thì vẫn phải báo thêm qua Zalo. */
export const ZALO_IMPORTANT_TYPES = ['schedule', 'reminder'];
/** Số ngày không đăng nhập thì coi là "lâu không mở app". */
export const STALE_APP_DAYS = 7;
/** Quá số giờ này mà chưa báo thì tô đỏ trong hàng đợi. */
export const OVERDUE_HOURS = 2;

export type ContactChannel = 'auto' | 'zalo' | 'app';
export type QueueReason = 'channel' | 'no_push' | 'stale_push' | 'zns_failed' | 'bao_tay';
export const REASON_LABEL: Record<QueueReason, string> = { channel: 'Khách chọn nhận qua Zalo', no_push: 'Chưa cài app / chưa bật thông báo', stale_push: 'Lâu không mở app', zns_failed: 'Tin Zalo tự động gửi lỗi', bao_tay: 'Nhân viên chủ động báo' };

export const normChannel = (v: unknown): ContactChannel => (['zalo', 'app'].includes(String(v)) ? (String(v) as ContactChannel) : 'auto');

export interface QueueInput {
  type: string; channel: ContactChannel;
  /** Số thiết bị đã gửi push thành công. */ pushSent: number;
  /** Lần đăng nhập gần nhất của học viên. */ lastLogin: Date | null; now: Date;
  /** ZNS (Zalo tự động) đã gửi thành công. */ znsSent: boolean; /** ZNS đã được thử gửi nhưng lỗi. */ znsTried: boolean;
}
/** Trả về lý do phải báo tay, hoặc null nếu không cần. */
export function queueReason(i: QueueInput): QueueReason | null {
  if (!ZALO_QUEUE_TYPES.includes(i.type)) return null;
  if (i.znsSent) return null;                                   // Zalo tự động đã đến khách
  if (i.channel === 'app') return null;                         // khách dặn chỉ nhận qua app
  if (i.channel === 'zalo') return 'channel';
  if (i.pushSent === 0) return i.znsTried ? 'zns_failed' : 'no_push';
  const idle = !i.lastLogin || i.now.getTime() - i.lastLogin.getTime() > STALE_APP_DAYS * 86400000;
  return idle && ZALO_IMPORTANT_TYPES.includes(i.type) ? 'stale_push' : null;
}

export interface QueueItem { type: string; title: string; message: string; at: string; key: string; /** Tin n8n không gửi được: vì sao. */ ly_do?: string }

/** Tin nhân viên đổi / hủy buổi mà n8n không gửi được cho học viên (khóa `n8n-xn-…`). */
export const laDoiHuyTraLai = (x: QueueItem) => laTinTraLai(x) && x.key.startsWith('n8n-xn-');

/** Tin lịch lý thuyết (xếp lịch, xếp lại): nội dung luôn là toàn bộ lịch lý thuyết của học viên. */
export const isTheoryTin = (x: QueueItem) => x.type === 'schedule' && (/^Lịch học lý thuyết/.test(x.title) || /^theory-\d/.test(x.key) || /buổi lý thuyết, mỗi tuần một buổi/.test(x.message));
/** Gộp tin mới vào danh sách đang chờ: cùng khóa thì bỏ; cùng loại + cùng tiêu đề thì giữ bản mới nhất (đổi giờ rồi đổi lại). */
export function mergeItems(old: QueueItem[], add: QueueItem): QueueItem[] {
  if (old.some((x) => x.key === add.key)) return old;
  return [...old.filter((x) => !(x.type === add.type && x.title === add.title)), add].slice(-20);
}

/** Giữ xuống dòng gốc của tin: bỏ khoảng trắng thừa ở đầu, cuối và trong mỗi dòng; bỏ dòng trống ở hai đầu và gộp nhiều dòng trống liền nhau thành một. */
const keepLines = (s: string) => s.split('\n').map((l) => l.replace(/[ \t]+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
/** Tin có cần học viên trả lời để xác nhận đã nhận không: chỉ tin thay đổi lịch học (loại schedule); tin tiến độ, học phí, nhắc hạn thì không. */
export const needsReply = (x: QueueItem) => (x.type === 'schedule' && x.title !== PROGRESS_ALERT_TITLE) || laDoiHuyTraLai(x);

/**
 * Nội dung gửi cho khách: MỘT tin duy nhất gộp mọi thay đổi đang chờ.
 * - Một lời chào ở đầu; mỗi tin con là một đoạn riêng (cách nhau một dòng trống), giữ xuống dòng gốc; không dùng dấu đầu dòng.
 * - Chỉ có tin "Nhắc tiến độ học": dùng chính câu của tin đó làm lời chào, không thêm tiêu đề.
 * - Câu "phản hồi để xác nhận đã nhận tin" chỉ có khi trong tin có thay đổi lịch học.
 */
export function composeZaloText(name: string, items: QueueItem[], center = ''): string {
  const who = (name || 'Anh/chị').trim(), onlyProgress = items.length === 1 && items[0].title === PROGRESS_ALERT_TITLE && !!items[0].message;
  const greet = onlyProgress ? `Chào ${who}, trung tâm nhận thấy tiến độ học của bạn đang chậm:` : `Chào ${who}, ${center ? center + ' ' : 'trung tâm '}xin thông báo:`;
  const paras = onlyProgress ? [keepLines(items[0].message)] : items.map((x) => {
    const m = keepLines(x.message || '');
    return !m ? x.title : m.includes('\n') ? `${x.title}:\n${m}` : `${x.title}: ${m}`;
  });
  return [greet, '', paras.join('\n\n'), ...(items.some(needsReply) ? ['', 'Anh/chị vui lòng phản hồi để xác nhận đã nhận tin. Cảm ơn!'] : [])].join('\n');
}

/** Liên kết mở khung chat Zalo theo số điện thoại; rỗng nếu số không hợp lệ. */
export function zaloChatLink(phone: string | null | undefined): string {
  const p = zaloPhone(phone);
  return p ? 'https://zalo.me/' + p : '';
}

export const isOverdue = (createdAt: Date, now: Date) => now.getTime() - createdAt.getTime() > OVERDUE_HOURS * 3600000;

/** Buổi học bắt đầu trong vòng số phút này mà chưa báo khách thì cảnh báo gấp. */
export const SOON_MINUTES = 180;
/** Số phút còn lại tới buổi học gần nhất (hôm nay hoặc ngày mai; buổi đã bắt đầu dưới 60 phút vẫn tính); null nếu không có. */
export function minutesToNext(sessions: { date: string; start: string }[], today: string, tomorrow: string, nowMin: number): number | null {
  let best: number | null = null;
  for (const s of sessions) {
    const m = /^(\d{2}):(\d{2})$/.exec(s.start); if (!m) continue;
    const at = +m[1] * 60 + +m[2], d = s.date === today ? at - nowMin : s.date === tomorrow ? 1440 + at - nowMin : null;
    if (d !== null && d >= -60 && (best === null || d < best)) best = d;
  }
  return best;
}

/**
 * Thời điểm buổi học mà một tin lịch nhắc tới, đọc từ chữ trong tin: lấy ngày dd/mm/yyyy MUỘN NHẤT trong tin (tin đổi lịch có thể nhắc cả ngày cũ lẫn ngày mới)
 * và giờ bắt đầu hh:mm đầu tiên đứng sau ngày đó. null nếu tin không nêu ngày.
 */
export function eventOf(text: string): { date: string; start: string } | null {
  let best: { date: string; at: number; len: number } | null = null;
  for (const m of text.matchAll(/(\d{1,2})\/(\d{1,2})\/(\d{4})/g)) {
    const date = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    if (!best || date > best.date) best = { date, at: m.index ?? 0, len: m[0].length };
  }
  if (!best) return null;
  const t = /(\d{1,2}):(\d{2})/.exec(text.slice(best.at + best.len));
  return { date: best.date, start: t ? `${t[1].padStart(2, '0')}:${t[2]}` : '' };
}
/** Như eventOf nhưng đọc thêm ngày dạng yyyy-mm-dd (tin "Nhắc lịch học ngày mai" ghi ngày kiểu này). */
export function eventOfAny(text: string): { date: string; start: string } | null {
  const a = eventOf(text); if (a) return a;
  let best: { date: string; at: number; len: number } | null = null;
  for (const m of text.matchAll(/(\d{4})-(\d{2})-(\d{2})/g)) { const date = `${m[1]}-${m[2]}-${m[3]}`; if (!best || date > best.date) best = { date, at: m.index ?? 0, len: m[0].length }; }
  if (!best) return null;
  const t = /(\d{1,2}):(\d{2})/.exec(text.slice(best.at + best.len));
  return { date: best.date, start: t ? `${t[1].padStart(2, '0')}:${t[2]}` : '' };
}
/** Loại buổi nhắc tới trong tin (để gắn mã buổi và nhận ra buổi được thay thế). */
export function kindOfText(text: string): 'cam_ung' | 'sa_hinh' | 'dat' | 'san_tho' | 'lt' | '' {
  if (/cảm ứng/i.test(text)) return 'cam_ung';
  if (/sa hình/i.test(text)) return 'sa_hinh';
  if (/DAT|đường trường/.test(text)) return 'dat';
  if (/sân thô/i.test(text)) return 'san_tho';
  if (/lý thuyết/i.test(text)) return 'lt';
  return '';
}
const isNewItem = (x: QueueItem) => x.type === 'schedule' && /^(Lịch học thực hành mới|Lịch học mới|Giờ học đã được xếp|Lịch học đã thay đổi|Đổi lịch thực hành|Thầy \/ xe buổi học đã đổi)$/.test(x.title.trim());
const isCancelItem = (x: QueueItem) => /đã được hủy|đã hủy/i.test(`${x.title} ${x.message}`);
const isPlacedItem = (x: QueueItem) => !isCancelItem(x) && /đã được xếp|đã xếp|lịch chính thức/i.test(`${x.title} ${x.message}`);

/**
 * Tin còn giá trị để gửi cho học viên: bỏ tin lịch học (loại schedule) về buổi đã qua giờ bắt đầu (hoặc đã qua ngày nếu tin không nêu giờ) và tin "đã xếp"
 * của buổi đã có tin "đã hủy" (chỉ giữ tin hủy). Tin tiến độ, học phí và tin không nêu ngày luôn được giữ.
 */
export function liveItems(items: QueueItem[], now: { date: string; minutes: number }, existing?: Set<string>): QueueItem[] {
  const ev = (x: QueueItem) => (x.type === 'schedule' && x.title !== PROGRESS_ALERT_TITLE ? eventOf(`${x.title} ${x.message}`) : null);
  const key = (e: { date: string; start: string }) => `${e.date} ${e.start}`;
  const cancelled = new Set(items.filter(isCancelItem).map(ev).filter((e): e is { date: string; start: string } => !!e).map(key));
  return items.filter((x) => {
    const e = ev(x);
    if (!e) return true;
    const mm = /^(\d{2}):(\d{2})$/.exec(e.start), started = e.date < now.date || (e.date === now.date && (mm ? +mm[1] * 60 + +mm[2] <= now.minutes : false)), pastDay = e.date < now.date;
    if (mm ? started : pastDay) return false;
    if (isPlacedItem(x) && cancelled.has(key(e))) return false;
    if (!existing || !e.start) return true;
    // Chỉ tin về buổi CÒN TỒN TẠI mới có giá trị: buổi đã bị hủy, đổi giờ hoặc xếp lại thì bỏ tin lịch cũ của buổi đó
    if (isNewItem(x) && !existing.has(key(e))) return false;
    if (isCancelItem(x)) {
      if (items.some((y) => isNewItem(y) && ev(y) && key(ev(y)!) === key(e))) return false;   // học viên chưa từng nhận tin về buổi này: không báo "đã hủy"
      const kind = kindOfText(`${x.title} ${x.message}`);
      if (kind && items.some((y) => { const ey = isNewItem(y) ? ev(y) : null; return !!ey && ey.start !== '' && existing.has(key(ey)) && kindOfText(`${y.title} ${y.message}`) === kind; })) return false;   // đã có buổi mới thay thế: chỉ gửi lịch mới
    }
    return true;
  });
}

/** Nhóm và mục đích của một tin trong hàng đợi "Cần báo Zalo" (để nhân viên biết gửi tin này để làm gì). */
export type TinNhom = 'lich_moi' | 'doi_lich' | 'huy_lich' | 'nhac_buoi' | 'hoc_phi' | 'tien_do' | 'khac';
export const TIN_NHOM_LABEL: Record<TinNhom, string> = { lich_moi: 'Lịch học mới', doi_lich: 'Đổi lịch', huy_lich: 'Hủy lịch', nhac_buoi: 'Nhắc buổi học', hoc_phi: 'Học phí', tien_do: 'Tiến độ học', khac: 'Thông báo khác' };
const MUC_DICH: Record<TinNhom, string> = {
  lich_moi: 'Báo học viên lịch học vừa được xếp để đi học đúng ngày giờ.',
  doi_lich: 'Báo học viên lịch học đã đổi (ngày, giờ, giáo viên hoặc xe) để không đi nhầm lịch cũ.',
  huy_lich: 'Báo học viên buổi học đã hủy để không đến trung tâm.',
  nhac_buoi: 'Nhắc học viên buổi học sắp tới để không quên.',
  hoc_phi: 'Nhắc học viên học phí còn nợ hoặc đến hạn đóng đợt.',
  tien_do: 'Báo học viên đang chậm hoặc thiếu nội dung học để đăng ký học bù.',
  khac: 'Thông báo khác của trung tâm.',
};
export function tinKind(x: QueueItem): { nhom: TinNhom; nhan: string; muc_dich: string } {
  const t = `${x.title} ${x.message}`, title = x.title.trim();
  let nhom: TinNhom = 'khac';
  if (laDoiHuyTraLai(x)) nhom = /^Hủy/.test(title) ? 'huy_lich' : 'doi_lich';
  else if (x.type === 'reminder') nhom = /tiến độ|chuẩn bị học thực hành/i.test(title) ? 'tien_do' : 'nhac_buoi';   // "Nhắc tiến độ thực hành", "Hoàn thành lý thuyết — chuẩn bị học thực hành" là tin tiến độ
  else if (x.type === 'debt' || x.type === 'installment') nhom = 'hoc_phi';
  else if (title === PROGRESS_ALERT_TITLE) nhom = 'tien_do';
  else if (x.type === 'schedule' && (isCancelItem(x) || /hủy/i.test(title))) nhom = 'huy_lich';
  else if (x.type === 'schedule' && /đổi/i.test(title)) nhom = 'doi_lich';   // Đổi lịch thực hành, Lịch học đã thay đổi, Thầy / xe buổi học đã đổi, Đổi giờ học…
  else if (x.type === 'schedule' && (/mới|được xếp|đã xếp|lịch chính thức|bạn học ghép/i.test(t) || /^Lịch (học|thực hành)/i.test(title))) nhom = 'lich_moi';   // gồm "Lịch học lý thuyết (…)"
  return { nhom, nhan: TIN_NHOM_LABEL[nhom], muc_dich: x.type === 'bao_tay' ? 'Nhân viên quyết định có báo học viên hay không.' : MUC_DICH[nhom] };
}

/** Tình trạng gửi tự động của một việc "Cần báo Zalo" so với luồng n8n đang chạy. */
/** `nhan`: nhãn ngắn cho biết vì sao phải làm tay (Thiếu SĐT, Số không dùng Zalo…). */
export type AutoState = { state: 'can_gui_tay' | 'cho_n8n' | 'het_han'; label: string; note: string; nhan?: string };
type JobKq = { ok: boolean; channel: string; error: string };
/** n8n đã báo kết quả nhưng tin KHÔNG tới học viên. */
const chuaToi = (j: JobKq) => !j.ok || j.channel === 'gui_tay' || j.channel === 'nhom';
/** Tin nói về một buổi học đã bắt đầu (hoặc đã qua ngày nếu tin không nêu giờ): không còn giá trị để gửi. */
export function itemPast(x: QueueItem, now: { date: string; minutes: number }): boolean {
  if ((x.type !== 'schedule' && x.type !== 'reminder' && !laDoiHuyTraLai(x)) || x.title.trim() === PROGRESS_ALERT_TITLE) return false;
  const e = eventOfAny(`${x.title} ${x.message}`); if (!e) return false;
  const mm = /^(\d{2}):(\d{2})$/.exec(e.start);
  return e.date < now.date || (e.date === now.date && !!mm && +mm[1] * 60 + +mm[2] <= now.minutes);
}
/** Tin nhắc qua app mà n8n không gửi (nhắc tiến độ thực hành, chuẩn bị học thực hành): không có buổi học cụ thể. */
const isAppOnlyReminder = (x: QueueItem) => x.type === 'reminder' && /tiến độ|chuẩn bị học thực hành/i.test(x.title);
export function autoState(i: { deleted?: boolean; items: QueueItem[]; now: { date: string; minutes: number }; nowMs: number; thongBaoOn: boolean; nhacOn: boolean; maxAgeHours: number; testBlocked: boolean; /** Lý do khác khiến n8n không gửi cho học viên này (hạng A, nhập trước ngày bắt đầu gửi). */ chan?: string; activeForN8n: boolean; jobs: JobKq[]; /** Kết quả n8n báo cho lần nhắc buổi học của các tin nhắc trong việc này. */ nhacJobs?: JobKq[]; /** Hồ sơ không có SĐT và chưa quan tâm OA: không kênh Zalo nào gửi được. */ thieuSdt?: boolean }): AutoState {
  const tay = (note: string, nhan?: string): AutoState => ({ state: 'can_gui_tay', label: 'Cần gửi tay', note, ...(nhan ? { nhan } : {}) });
  const ketQua = (j: JobKq): AutoState => {
    if (j.ok) return tay('n8n không gửi được và chuyển cho nhân viên gửi tay.', 'n8n chuyển gửi tay');
    if (soKhongZalo(j.error)) return tay('Số điện thoại trong hồ sơ không đăng ký Zalo. Hãy gọi học viên và hỏi số có dùng Zalo để sửa hồ sơ.', 'Số không dùng Zalo');
    if (j.channel === 'bo_qua') { const ma = boQuaMa(j.error); return tay(`n8n đã bỏ qua tin này (${boQuaText(j.error).replace(/^./, (c) => c.toLowerCase())}).`, ma === 'khong_co_sdt' ? 'Thiếu SĐT' : ma === 'zbs_loi' ? 'Gửi ZBS lỗi' : ma === 'khong_quan_tam_oa' ? 'Chưa quan tâm OA' : undefined); }
    return tay(`n8n gửi lỗi${j.error ? ': ' + j.error : ''}.`, 'n8n gửi lỗi');
  };
  if (i.items.length && i.items.every((x) => itemPast(x, i.now))) return { state: 'het_han', label: 'Tin đã qua ngày', note: 'Buổi học trong tin đã diễn ra, không cần gửi nữa. Bấm "Bỏ qua" để dọn.' };
  if (i.deleted) return tay('Hồ sơ học viên đã bị xóa: không gửi được. Bấm "Bỏ qua" (ghi lý do).');
  if (i.thieuSdt) return tay('Hồ sơ chưa có số điện thoại nên không gửi Zalo được. Hãy liên hệ học viên bằng cách khác và bổ sung số vào hồ sơ.', 'Thiếu SĐT');
  const baoTay = i.items.some((x) => x.type !== 'bao_tay') ? undefined : i.items[0];
  if (baoTay) return tay('Việc này hệ thống không tự gửi. Nếu muốn báo học viên, bấm "Gửi ngay" hoặc nhắn tay; chưa cần thì để lại hoặc bấm "Bỏ qua".', baoTay.ly_do || 'Nhân viên chủ động báo');
  if (i.testBlocked) return tay('Môi trường thử đang bật: n8n chỉ gửi cho hồ sơ thử.');
  if (i.chan) return tay(i.chan, /^Ngoài nhóm gửi tự động/.test(i.chan) ? 'Ngoài nhóm gửi tự động' : i.chan.startsWith(TAM_DUNG_NHAN) ? TAM_DUNG_NHAN : undefined);
  if (!i.activeForN8n) return tay('Học viên không ở trạng thái Đang học hoặc Chờ thi: n8n không gửi tin này.');
  const kq = i.jobs.find((j) => j.channel === 'bo_qua') ?? i.jobs.find(chuaToi);
  if (kq) return ketQua(kq);
  const traLai = i.items.find((x) => laTinTraLai(x) && !itemPast(x, i.now));
  if (traLai) return tay('n8n không gửi được tin này cho học viên (xem lý do ở từng tin). Hãy gọi hoặc nhắn tay rồi bấm "Đã báo".', traLai.ly_do || 'n8n không gửi được');
  const nhac = (i.nhacJobs ?? []).find(chuaToi);
  if (nhac) return ketQua(nhac);
  const since = i.nowMs - i.maxAgeHours * 3600e3, notice = i.items.filter((x) => x.type !== 'reminder' && x.type !== 'bao_tay' && Date.parse(x.at) >= since);
  if (notice.length) return i.thongBaoOn ? { state: 'cho_n8n', label: 'n8n sẽ gửi lúc 8h05', note: 'n8n gửi tự động ở lần chạy 8h05 tới. Không cần gửi tay, trừ khi gấp (gửi tay rồi thì bấm "Đã báo" để n8n không gửi lặp).' } : tay('Loại "Tin thông báo khác" đang tắt cho n8n.');
  const coBaoTay = i.items.find((x) => x.type === 'bao_tay');
  if (coBaoTay) return tay('Việc này hệ thống không tự gửi. Nếu muốn báo học viên, bấm "Gửi ngay" hoặc nhắn tay; chưa cần thì để lại hoặc bấm "Bỏ qua".', coBaoTay.ly_do || 'Nhân viên chủ động báo');
  if (i.items.some(isAppOnlyReminder) && i.items.every((x) => x.type === 'reminder')) return tay('Tin nhắc tiến độ gửi qua app; n8n không gửi loại tin này. Lưu ý n8n có thể đã mời đăng ký sân thô/DAT, tránh nhắn trùng.');
  const rem = i.items.filter((x) => x.type === 'reminder');
  if (rem.length && rem.length === i.items.length) {
    const tomorrow = addDays(i.now.date, 1), ev = rem.map((x) => eventOfAny(`${x.title} ${x.message}`)).filter(Boolean) as { date: string }[];
    if (i.nhacOn && ev.length && ev.every((e) => e.date === tomorrow) && i.now.minutes < 19 * 60) return { state: 'cho_n8n', label: 'n8n nhắc lúc 19h', note: 'n8n nhắc buổi học ngày mai lúc 19h hôm nay. Không cần gửi tay.' };
    return tay('Nhắc buổi học: n8n không còn lượt nhắc tự động cho buổi này (đã qua 19h hôm trước hoặc nhắc buổi đang tắt).');
  }
  return tay(`Tin cũ hơn ${i.maxAgeHours} giờ: n8n không gửi nữa.`);
}
