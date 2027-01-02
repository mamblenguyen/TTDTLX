import { JobHistory, N8nRules, STUDENT_JOB_KINDS, StudentFacts, StudentJobKind, daysBetween, denLucHoiTreoGio, due } from './n8n-jobs';
import { addDays } from './time';

/**
 * Vì sao một loại tin CHƯA gửi cho học viên này, bằng câu thường ngày cho nhân viên đọc. Dùng đúng số liệu mà bộ chọn tin (pickStudentJob) đã xét,
 * nên câu giải thích không lệch với việc hệ thống làm. Hàm thuần.
 */
type Gate = { ok: boolean; vi?: 'dung_moi' | 'cho_thu' | 'du_tuan'; ngayMoi?: number[] } | null;
type LoaiTuan = 'moi_san_tho' | 'moi_dat';
export interface GiaiIn {
  preStudy: boolean; facts: StudentFacts; hist: JobHistory;
  tuan: Record<LoaiTuan, Gate>; link: Record<LoaiTuan, { open: boolean; cau: string } | null>;
  /** Loại tin n8n vừa báo bỏ qua (chưa hết số ngày chờ). */ boQua: string[];
  hocPhi: boolean; /** Ngày lý thuyết online theo khóa. */ ltKhoa: string; /** Khóa chưa tới ngày bắt đầu DAT. */ datTu: string;
  /** Tin "đủ 4 buổi: học thêm hoặc DAT": null = chưa tới lúc / không còn áp dụng; cau = vì sao hôm nay chưa mời. */ hoacDat?: { cau: string; canNguoi?: boolean } | null; /** Loại tin đó có gửi cho học viên này không (công tắc hoặc hồ sơ thử). */ hoacDatBat?: boolean; /** Câu thay cho lý do chung khi chưa có `hoacDat`. */ hoacDatCau?: string;
}
/** du = đủ điều kiện; cho = đang chờ điều kiện; can_nguoi = hệ thống đã dừng, nhân viên nên liên hệ; xong = không cần nữa; tat = loại tin đang tắt. */
export type TinTT = 'du' | 'cho' | 'can_nguoi' | 'xong' | 'tat';
export interface GiaiTin { tt: TinTT; ly_do: string }

export const TEN_THU = ['', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'Chủ nhật'];
export const dmy = (d: string) => d.split('-').reverse().join('/');
/** Thứ tự ưu tiên của pickStudentJob: mỗi ngày chỉ một tin đứng trước nhất được gửi. */
export const THU_TU_TIN: StudentJobKind[] = ['bo_sung_ho_so', 'kham_suc_khoe_het_han', 'moi_ly_thuyet', 'hoi_treo_gio', 'moi_san_tho_hoac_dat', 'moi_san_tho', 'moi_dat'];
const cho = (ly_do: string): GiaiTin => ({ tt: 'cho', ly_do }), xong = (ly_do: string): GiaiTin => ({ tt: 'xong', ly_do });

/** Trang đăng ký + chọn lịch theo tuần: null = mời được. */
function xetMoi(x: GiaiIn, k: LoaiTuan, rules: N8nRules): GiaiTin | null {
  const l = x.link[k], t = x.tuan[k];
  if (!l) return cho('Chưa tra được trang đăng ký của học viên.');
  if (!l.open) return cho(l.cau || 'Trang đăng ký chưa mở cho học viên này.');
  if (t && !t.ok) {
    if (t.vi === 'dung_moi') return { tt: 'can_nguoi', ly_do: `Đã mời ${rules.maxReminders} tuần liên tiếp mà học viên chưa chọn lịch. Hệ thống ngừng mời, nhân viên nên gọi học viên.` };
    if (t.vi === 'cho_thu') return cho(`Tin mời gửi vào ${(t.ngayMoi ?? []).map((n) => TEN_THU[n]).join(', ')} hằng tuần.`);
    return xong('Học viên đã chọn đủ buổi của đợt này.');
  }
  return null;
}

function dieuKien(k: StudentJobKind, x: GiaiIn, today: string, rules: N8nRules): GiaiTin | null {
  const f = x.facts, du = (y: { daHoc: number; daXep: number; can: number } | null | undefined) => !!y && y.daHoc + y.daXep >= y.can;
  switch (k) {
    case 'bo_sung_ho_so': return f.boSung?.length ? null : xong('Giấy tờ bắt buộc đã đủ.');
    case 'kham_suc_khoe_het_han': return f.khamHan ? null : xong('Giấy khám sức khỏe còn hạn, hoặc hồ sơ chưa nhập ngày hết hạn.');
    case 'moi_ly_thuyet':
      if (f.hasTheory) return xong('Đã có lịch lý thuyết.');
      if (x.ltKhoa) return xong('Học lý thuyết theo lịch chung của khóa.');
      if (!f.theoryEligible) return xong('Hạng này không học lý thuyết theo lịch cố định.');
      if (f.hasChoice) return cho('Học viên đã chọn hình thức học, đang chờ nhân viên duyệt lịch lý thuyết.');
      if (!x.hocPhi) return cho('Hồ sơ chưa nhập học phí.');
      return f.paidFirst ? null : cho('Chưa đóng đủ học phí đợt 1.');
    case 'hoi_treo_gio':
      if (f.treoGioDone === null) return xong('Khóa học này không có phần học online 120 giờ.');
      if (f.treoGioDone) return xong('Đã học đủ 120 giờ online.');
      if (f.treoGioReported) return xong('Học viên đã trả lời. Nhân viên kiểm tra rồi xác nhận trong hồ sơ.');
      if (f.tkChuaCo) return cho('Học viên báo chưa có tài khoản học online. Nhân viên cấp tài khoản rồi đánh dấu trong hồ sơ.');
      if (denLucHoiTreoGio(f, today, rules)) return null;
      return f.theoryLast ? cho(`Buổi lý thuyết cuối là ngày ${dmy(f.theoryLast)}. Hỏi từ ngày ${dmy(addDays(f.theoryLast, rules.treoGioSauXongLyThuyetNgay))}.`) : cho('Chưa học xong lý thuyết.');
    case 'moi_san_tho_hoac_dat':
      if (!x.hoacDat) return cho(x.hoacDatCau || 'Chưa học đủ 4 buổi sân thô.');
      return f.hoacDat?.moi ? null : x.hoacDat.canNguoi ? { tt: 'can_nguoi', ly_do: x.hoacDat.cau } : cho(x.hoacDat.cau);
    case 'moi_san_tho': {
      if (x.hoacDat && x.hoacDatBat) return xong('Đã đủ 4 buổi sân thô, học viên nhận tin chọn học thêm hoặc đăng ký DAT.');
      if (f.sanThoDone && !f.sanTho) return xong('Đã học đủ buổi sân thô.');
      if (!f.hasTheory || !f.theoryStart) return cho('Chưa có lịch lý thuyết.');
      const tu = f.sanThoTu ?? addDays(f.theoryStart, rules.sanThoAfterTheoryDays);
      if (today < tu) return cho(`Bắt đầu mời từ ngày ${dmy(tu)}.`);
      if (x.link.moi_san_tho?.open && du(f.sanTho)) return xong('Đã học và đã xếp đủ buổi sân thô.');
      return xetMoi(x, 'moi_san_tho', rules);
    }
    case 'moi_dat':
      if (x.hoacDat && x.hoacDatBat) return xong('Đã đủ 4 buổi sân thô, học viên nhận tin chọn học thêm hoặc đăng ký DAT.');
      if (f.treoGioDone === null) return cho('Khóa học không có phần học online 120 giờ nên hệ thống không tự mời DAT. Nhân viên xếp lịch.');
      if (!f.treoGioDone) return cho('Chưa xác nhận học đủ 120 giờ online.');
      if (x.datTu) return cho(`Khóa bắt đầu chạy DAT từ ngày ${dmy(x.datTu)}.`);
      return xetMoi(x, 'moi_dat', rules);
    default: return null;
  }
}

/** Xét một loại tin. `bat`: loại tin đang bật không. */
export function giaiThichTin(k: StudentJobKind, x: GiaiIn, today: string, rules: N8nRules, bat: boolean): GiaiTin {
  if (!bat) return { tt: 'tat', ly_do: 'Loại tin này đang tắt.' };
  if (x.preStudy && k !== 'moi_ly_thuyet') return cho('Hồ sơ chưa chuyển sang "Đang học".');
  const d = dieuKien(k, x, today, rules); if (d) return d;
  if (k === 'moi_san_tho_hoac_dat') return x.boQua.includes(k) ? cho(`Lần gửi gần đây không thành công. Hệ thống thử lại sau ${rules.boQuaNgay} ngày kể từ lần đó.`) : { tt: 'du', ly_do: 'Đủ điều kiện gửi.' };   // lần mời tính theo từng tình trạng, đã xét ở hoacDat
  const h = x.hist[k], tuan = !!x.facts.moiTuan?.[k as LoaiTuan];
  if (x.boQua.includes(k)) return cho(`Lần gửi gần đây không thành công. Hệ thống thử lại sau ${rules.boQuaNgay} ngày kể từ lần đó.`);
  if (!tuan && h && h.count >= rules.maxReminders) return { tt: 'can_nguoi', ly_do: `Đã nhắc đủ ${rules.maxReminders} lần. Hệ thống ngừng nhắc, nhân viên nên gọi học viên.` };
  if (tuan ? h && daysBetween(h.lastOk, today) < rules.remindEveryDays : !due(x.hist, k, today, rules)) return cho(`Đã gửi ngày ${dmy(h!.lastOk)}. Nhắc lại từ ngày ${dmy(addDays(h!.lastOk, rules.remindEveryDays))} nếu học viên chưa làm.`);
  return { tt: 'du', ly_do: 'Đủ điều kiện gửi.' };
}
/** Mọi loại tin mời / nhắc của một học viên theo thứ tự ưu tiên. */
export const giaiThichTatCa = (x: GiaiIn, today: string, rules: N8nRules, bat: (k: string) => boolean): (GiaiTin & { ma: StudentJobKind })[] => THU_TU_TIN.filter((k) => (STUDENT_JOB_KINDS as readonly string[]).includes(k)).map((k) => ({ ma: k, ...giaiThichTin(k, x, today, rules, bat(k)) }));
