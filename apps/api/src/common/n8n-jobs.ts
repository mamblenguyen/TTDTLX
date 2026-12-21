/** Việc nhắn cho n8n (API 1): quy tắc chọn việc cho từng học viên. Hàm thuần, không đụng CSDL. */
export const N8N_RULES = {
  /** Nhắc lại sau bao nhiêu ngày kể từ lần gửi thành công gần nhất. */
  remindEveryDays: 3,
  /** Mời sân thô: sau buổi lý thuyết đầu bao nhiêu ngày. */
  sanThoAfterTheoryDays: 7,
  /** Hỏi treo giờ: sau khi đủ sân thô bao nhiêu ngày. */
  treoGioAfterSanThoDays: 15,
  /** Mỗi loại tin nhắc tối đa bấy nhiêu lần (tránh nhắn mãi một người). */
  maxReminders: 5,
  /** Cảnh báo giấy tờ sắp hết hạn trong bấy nhiêu ngày. */
  docWarnDays: 30,
  /** Tin thông báo (đổi lịch, học phí…) trong hàng đợi "Cần báo Zalo" cũ hơn bấy nhiêu giờ thì không đưa cho n8n. */
  noticeMaxAgeHours: 36,
  /** Hỏi tài khoản học treo giờ: sau buổi lý thuyết đầu bao nhiêu ngày. */
  hoiTkTreoGioDays: 7,
  /** Học viên trả lời "chưa có tài khoản": sau bấy nhiêu ngày hỏi lại. */
  hoiLaiTkDays: 3,
};

export type N8nRules = typeof N8N_RULES;
const clampInt = (v: unknown, def: number, min: number, max: number) => { const n = Math.trunc(Number(v)); return Number.isFinite(n) && String(v ?? '').trim() !== '' && n >= min && n <= max ? n : def; };
/** Chuẩn hóa mốc nhắc lưu ở CMS; giá trị thiếu/sai quay về mặc định. */
export function normalizeN8nRules(raw: unknown): N8nRules {
  const r: any = raw && typeof raw === 'object' ? raw : {}, d = N8N_RULES;
  return {
    remindEveryDays: clampInt(r.remindEveryDays, d.remindEveryDays, 1, 60), sanThoAfterTheoryDays: clampInt(r.sanThoAfterTheoryDays, d.sanThoAfterTheoryDays, 0, 120),
    treoGioAfterSanThoDays: clampInt(r.treoGioAfterSanThoDays, d.treoGioAfterSanThoDays, 0, 120), maxReminders: clampInt(r.maxReminders, d.maxReminders, 1, 20), docWarnDays: clampInt(r.docWarnDays, d.docWarnDays, 1, 180), noticeMaxAgeHours: clampInt(r.noticeMaxAgeHours, d.noticeMaxAgeHours, 1, 168),
    hoiTkTreoGioDays: clampInt(r.hoiTkTreoGioDays, d.hoiTkTreoGioDays, 0, 60), hoiLaiTkDays: clampInt(r.hoiLaiTkDays, d.hoiLaiTkDays, 0, 30),
  };
}

export const STUDENT_JOB_KINDS = ['moi_ly_thuyet', 'moi_san_tho', 'hoi_treo_gio', 'moi_dat'] as const;
/** Việc một lần cho từng tin: tin thông báo khác (đổi lịch, học phí…) đang chờ báo Zalo trong hàng đợi "Cần báo Zalo". */
export const NOTICE_JOB_KINDS = ['thong_bao'] as const;
/** Việc hỏi học viên đã có tài khoản học online treo giờ chưa. Đếm lượt theo chu kỳ trả lời nên tách khỏi STUDENT_JOB_KINDS. */
export const TK_JOB = 'hoi_tk_treo_gio' as const;
/** Việc nhắn NHÓM nhân viên về học viên chậm tiến độ (không gắn một học viên cụ thể). */
export const PROGRESS_STAFF_JOB = 'canh_bao_tien_do' as const;
export const JOB_KINDS = [...STUDENT_JOB_KINDS, TK_JOB, 'het_han_giay_to', PROGRESS_STAFF_JOB, ...NOTICE_JOB_KINDS] as const;
/** Loại tin do API buoi-hoc lo (nhắc trước buổi học), không gộp vào thong_bao. */
export const NOTICE_SKIP_TYPES = ['reminder'];

/** API buoi-hoc: loại buổi n8n nhận (lý thuyết online / trực tiếp, sân thô, DAT). Buổi loại khác (sa hình, cảm ứng, thi…) chưa trả. */
export type BuoiLoai = 'lt_online' | 'lt_truc_tiep' | 'san_tho' | 'dat';
export const buoiLoai = (s: { type: string | null; category: string | null; classId: number | null }, online: boolean): BuoiLoai | null => {
  if (s.type === 'Lý thuyết') return online ? 'lt_online' : 'lt_truc_tiep';
  if (s.type === 'Thực hành' && s.category === 'san_tho') return 'san_tho';
  if (s.type === 'Thực hành' && s.category === 'duong_truong') return 'dat';
  return null;
};
const BUOI_PREFIX: Record<BuoiLoai, string> = { lt_online: 'lt', lt_truc_tiep: 'lt', san_tho: 'st', dat: 'dat' };
/** Mã buổi của một học viên: <lt|st|dat>-<hv_id>-<ngày yyyymmdd>-<giờ bắt đầu hhmm>. Cố định cho mỗi buổi; dời ngày/giờ thì mã đổi (nhắc lại cho lịch mới). */
export const buoiCode = (loai: BuoiLoai, hv: string, date: string, start: string) => `${BUOI_PREFIX[loai]}-${hv}-${date.replace(/-/g, '')}-${start.replace(':', '')}`;
export const BUOI_CODE_RE = /^(lt|st|dat)-([0-9a-z]{1,10})-(\d{8})-(\d{4})$/;
/** Câu nhắc buổi học gửi thẳng cho học viên. `when`: "hôm nay", "ngày mai" hoặc "ngày dd/mm/yyyy". */
export function buoiText(name: string, when: string, x: { ngay: string; loai: BuoiLoai; bat_dau: string; ket_thuc: string; dia_diem: string; giao_vien: string; xe: string; link_hoc: string; link_xac_nhan?: string }): string {
  const day = x.ngay.split('-').reverse().join('/'), what = { lt_online: 'Lý thuyết online', lt_truc_tiep: 'Lý thuyết trực tiếp', san_tho: 'Thực hành sân thô', dat: 'Thực hành đường trường (DAT)' }[x.loai];
  return [`Chào ${name || 'bạn'}, trung tâm nhắc lịch học ${when} (${day}):`, `• ${what} ${x.bat_dau}–${x.ket_thuc}`,
    ...(x.dia_diem ? [`• ${x.loai === 'dat' ? 'Điểm đón' : 'Địa điểm'}: ${x.dia_diem}`] : []), ...(x.link_hoc ? [`• Link học: ${x.link_hoc}`] : []), ...(x.giao_vien ? [`• Giáo viên: ${x.giao_vien}`] : []), ...(x.xe ? [`• Xe: ${x.xe}`] : []),
    ...(x.link_xac_nhan ? [`Bấm vào link này để xác nhận bạn sẽ tham gia: ${x.link_xac_nhan}`] : [])].join('\n');
}

export type StudentJobKind = (typeof STUDENT_JOB_KINDS)[number];

export interface StudentFacts {
  /** Đã đặt học phí và đóng đủ khoản lần 1. */
  paidFirst: boolean;
  /** Hạng có học lý thuyết theo lịch cố định và lịch này đang bật. */
  theoryEligible: boolean;
  hasTheory: boolean;
  /** Đã chọn hình thức nhưng đang chờ văn phòng duyệt. */
  hasChoice: boolean;
  theoryStart: string | null;
  sanTho: { open: boolean; daHoc: number; daXep: number; can: number } | null;
  sanThoDone: boolean;
  sanThoDoneDate: string | null;
  /** null = chương trình không có mục lý thuyết online (treo giờ). */
  treoGioDone: boolean | null;
  /** Học viên đã tự báo qua tin nhắn (đã treo đủ / cần hỗ trợ): ngừng hỏi, chờ nhân viên xử lý. */
  treoGioReported?: boolean;
  /** Đường trường (DAT): chỉ có khi đã tra cứu; open = còn thiếu và đang đăng ký được. */
  dat?: { open: boolean } | null;
  /** Việc hỏi tài khoản treo giờ đến hạn hôm nay (số lượt = lan); 0/undefined = không. */
  tkLan?: number;
  /** Học viên đã trả lời "chưa có tài khoản" và nhân viên chưa cấp: chưa hỏi tiến độ treo giờ vội. */
  tkChuaCo?: boolean;
}
export type JobHistory = Partial<Record<StudentJobKind, { count: number; lastOk: string }>>;

export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);

export function due(h: JobHistory, kind: StudentJobKind, today: string, rules: N8nRules): number {
  const x = h[kind], count = x?.count ?? 0;
  if (count >= rules.maxReminders) return 0;
  if (count > 0 && x && daysBetween(x.lastOk, today) < rules.remindEveryDays) return 0;
  return count + 1;
}

/** Việc nhắn học viên hôm nay (tối đa một việc, ưu tiên theo thứ tự lý thuyết → sân thô → treo giờ). */
export function pickStudentJob(f: StudentFacts, today: string, h: JobHistory, rules: N8nRules = N8N_RULES): { loai: StudentJobKind | typeof TK_JOB; lan: number } | null {
  if (f.theoryEligible && f.paidFirst && !f.hasTheory && !f.hasChoice) {
    const lan = due(h, 'moi_ly_thuyet', today, rules); if (lan) return { loai: 'moi_ly_thuyet', lan };
  }
  if (f.hasTheory && f.theoryStart && daysBetween(f.theoryStart, today) >= rules.sanThoAfterTheoryDays && f.sanTho && f.sanTho.open && f.sanTho.daHoc + f.sanTho.daXep < f.sanTho.can) {
    const lan = due(h, 'moi_san_tho', today, rules); if (lan) return { loai: 'moi_san_tho', lan };
  }
  if (f.tkLan) return { loai: TK_JOB, lan: f.tkLan };   // sau mời sân thô: cùng ngày thì sân thô trước, hỏi tài khoản vào lượt sau
  if (f.sanThoDone && f.sanThoDoneDate && f.treoGioDone === false && !f.treoGioReported && !f.tkChuaCo && daysBetween(f.sanThoDoneDate, today) >= rules.treoGioAfterSanThoDays) {
    const lan = due(h, 'hoi_treo_gio', today, rules); if (lan) return { loai: 'hoi_treo_gio', lan };
  }
  if (f.treoGioDone === true && f.dat?.open) {
    const lan = due(h, 'moi_dat', today, rules); if (lan) return { loai: 'moi_dat', lan };
  }
  return null;
}

/** Thông tin để xét việc hỏi tài khoản treo giờ của một học viên. */
export interface TkFacts {
  /** Ngày buổi lý thuyết đầu tiên (null = chưa có lịch lý thuyết trong hệ thống: chưa hỏi). */
  theoryStart: string | null;
  /** null = chương trình không có mục lý thuyết online (treo giờ); true = đã đủ giờ. Chỉ hỏi khi false. */
  treoGioDone: boolean | null;
  /** Câu trả lời / đánh dấu gần nhất: da_co, chua_co, da_cap (nhân viên đã cấp) hoặc rỗng. */
  state: string;
  /** Ngày (VN) học viên trả lời "chưa có" gần nhất. */
  answerDate: string | null;
  /** Lượt đã gửi thành công kể từ lần trả lời gần nhất (chưa trả lời: tính từ đầu). */
  cycle: { count: number; lastOk: string | null };
  /** Tổng số lượt đã gửi thành công từ trước tới nay (để mã việc mỗi lượt một khác). */
  total: number;
}
/** Số lượt (lan) của việc hỏi tài khoản treo giờ nếu hôm nay đến hạn; 0 nếu chưa đến hạn hoặc đã dừng. */
export function dueTk(f: TkFacts, today: string, rules: N8nRules): number {
  if (!f.theoryStart || f.treoGioDone !== false) return 0;
  if (f.state === 'da_co' || f.state === 'da_cap') return 0;
  if (daysBetween(f.theoryStart, today) < rules.hoiTkTreoGioDays) return 0;
  const lan = f.total + 1;
  // Đã trả lời "chưa có": lần hỏi lại đầu tiên sau hoiLaiTkDays ngày; không tính vào số lần nhắc tối đa (mỗi lần trả lời mở một chu kỳ mới).
  if (f.state === 'chua_co' && f.answerDate && f.cycle.count === 0) return daysBetween(f.answerDate, today) >= rules.hoiLaiTkDays ? lan : 0;
  if (f.cycle.count >= rules.maxReminders) return 0;
  if (f.cycle.count > 0 && f.cycle.lastOk && daysBetween(f.cycle.lastOk, today) < rules.remindEveryDays) return 0;
  return lan;
}

/** Cấu hình việc hỏi tài khoản treo giờ (nhập ở CMS). Mặc định TẮT. */
export interface TkConfig {
  enabled: boolean;
  /** Link 1 của website học online TREO GIỜ do Bộ cấp (không phải link Zoom lý thuyết với giáo viên). */
  link: string;
  /** Link 2 (website thứ hai, dùng luân phiên hoặc dự phòng). */
  link2: string;
  /** Đang dùng link nào: 1 hoặc 2. Tin gửi học viên dùng link này; link còn lại trả thêm ở du_lieu.link_khac. */
  dangDung: 1 | 2;
  /** Mật khẩu mặc định của tài khoản treo giờ, gửi kèm tin; tên đăng nhập là số CCCD của học viên. */
  matKhau: string;
  /** Chỉ áp cho các hv_id này (cách nhau dấu phẩy); để trống = áp cho mọi học viên đủ điều kiện. */
  chiHoSo: string;
}
export const TK_DEFAULT: TkConfig = { enabled: false, link: '', link2: '', dangDung: 1, matKhau: '123456', chiHoSo: '' };
export const tkIds = (v: unknown): string[] => [...new Set(String(v ?? '').toLowerCase().split(/[\s,;]+/).filter((x) => /^[0-9a-z]{1,10}$/.test(x)))];
export const tkLinkOk = (v: unknown): boolean => /^https?:\/\/\S{3,290}$/i.test(String(v ?? '').trim());
export function normalizeTkConfig(raw: unknown): TkConfig {
  const r: any = raw && typeof raw === 'object' ? raw : {}, link = String(r.link ?? '').trim(), link2 = String(r.link2 ?? '').trim();
  return { enabled: r.enabled === true, link: tkLinkOk(link) ? link : '', link2: tkLinkOk(link2) ? link2 : '', dangDung: Number(r.dangDung) === 2 ? 2 : 1, matKhau: String(r.matKhau ?? '').trim().slice(0, 60) || TK_DEFAULT.matKhau, chiHoSo: tkIds(r.chiHoSo).join(',') };
}
/** Link đang dùng để gửi học viên, và link còn lại (rỗng nếu chưa nhập). */
export const tkActiveLink = (c: TkConfig): string => (c.dangDung === 2 ? c.link2 : c.link);
export const tkOtherLink = (c: TkConfig): string => (c.dangDung === 2 ? c.link : c.link2);
