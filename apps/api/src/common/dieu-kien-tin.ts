import type { AuthUser } from '../auth/access';
import { TEN_THU } from './giai-thich-tin';
import { O_SO } from './moc-nhac';
import { LOAI_BAT_LABEL, N8nRules, laBaoTay } from './n8n-jobs';
import type { ScheduleConfig } from './notify-schedule';
import type { WeekCfg } from './week-booking';

/**
 * Trang "Tin Zalo tự động": điều kiện gửi từng loại tin viết bằng câu thường ngày, số lấy từ cài đặt ĐANG DÙNG (không chép tay). Hàm thuần.
 */
/** Quyền "Chỉnh điều kiện gửi tin Zalo" quản trị viên cấp cao tick cho từng tài khoản ở trang Nhân viên. */
export const QUYEN_CHINH_TIN = 'chinh-dieu-kien-tin';
/** Ai được chỉnh: quản trị viên (chưa phân quyền riêng hoặc cấp cao), hoặc người được cấp quyền. */
export const duocChinhTin = (u: AuthUser): boolean => (u.role === 'admin' && (u.superAdmin || u.modulePermissions === null)) || ((u.role === 'admin' || u.role === 'sap_lich') && !!u.modulePermissions?.includes(QUYEN_CHINH_TIN));

/** Ô chỉnh được trên trang. `quanTri`: chỉ quản trị viên (ô ảnh hưởng nhiều học viên một lúc). */
export interface OChinh { ma: string; nhan: string; don_vi: string; kieu: 'so' | 'ngay'; min?: number; max?: number; gia_tri: number | string; giai_thich: string; quanTri?: boolean }
const O: Record<string, Pick<OChinh, 'nhan' | 'don_vi' | 'giai_thich' | 'quanTri'>> = {
  chiGuiTuNgay: { nhan: 'Chỉ gửi cho hồ sơ tạo từ ngày', don_vi: '', giai_thich: 'Hồ sơ tạo trước ngày này không nhận tin tự động. Bỏ trống là gửi cho mọi học viên.', quanTri: true },
  remindEveryDays: { nhan: 'Nhắc lại sau', don_vi: 'ngày', giai_thich: 'Học viên chưa làm theo tin thì bao nhiêu ngày sau nhắc lại.' },
  maxReminders: { nhan: 'Nhắc tối đa', don_vi: 'lần', giai_thich: 'Nhắc đủ số lần này thì dừng, nhân viên gọi học viên.' },
  boQuaNgay: { nhan: 'Gửi không được thì thử lại sau', don_vi: 'ngày', giai_thich: 'Ví dụ học viên chưa quan tâm Zalo của trung tâm.' },
  chaoGiuNgay: { nhan: 'Chờ tin chào tối đa', don_vi: 'ngày', giai_thich: 'Học viên mới nhận tin chào trước. Quá số ngày này mà chưa chào được thì các tin khác vẫn gửi.' },
  sanThoAfterTheoryDays: { nhan: 'Mời sân thô sau buổi lý thuyết đầu', don_vi: 'ngày', giai_thich: '36 ngày trở lên nghĩa là học xong cả 6 buổi lý thuyết mới mời.' },
  treoGioSauXongLyThuyetNgay: { nhan: 'Hỏi sau buổi lý thuyết cuối', don_vi: 'ngày', giai_thich: '1 = hỏi ngay sáng hôm sau.' },
  docWarnDays: { nhan: 'Nhắc trước khi hết hạn', don_vi: 'ngày', giai_thich: 'Giấy khám sức khỏe còn ít ngày hơn số này thì nhắc.' },
  noticeMaxAgeHours: { nhan: 'Chỉ gửi tin mới trong', don_vi: 'giờ', giai_thich: 'Tin cũ hơn thì không tự gửi nữa, nhân viên xem ở "Cần báo Zalo".' },
  nhacLichTruocNgay: { nhan: 'Nhắc trước buổi học', don_vi: 'ngày', giai_thich: '1 = nhắc tối hôm trước. 0 = nhắc ngay trong ngày học.' },
};
/** Khóa trên trang → ô trong cài đặt gốc. */
export const DUONG_O: Record<string, string> = { chaoGiuNgay: 'xacNhanLich.chaoGiuNgay' };
export const MA_O = Object.keys(O);
export const chiQuanTriO = (ma: string): boolean => !!O[ma]?.quanTri;
export const nhanO = (ma: string): string => O[ma]?.nhan ?? ma;
export const donViO = (ma: string): string => O[ma]?.don_vi ?? '';

/** Trung tâm chốt 31/12/2026: không gửi tin khai giảng riêng; link học online gửi riêng khi biết trường của học viên (link-khoa.service.ts). Bên gửi tin chưa có luồng cho loại này. */
export const KHAI_GIANG_KHONG_DUNG = 'Trung tâm không dùng tin này, hãy để tắt. Bên gửi tin Zalo chưa có luồng cho tin này: nếu bật, tin không gửi được và có thể làm các tin khác của học viên trong lớp bị chờ.';

export interface NguCanh { rules: N8nRules; /** Mốc mời sân thô đang lưu ở Lịch lý thuyết. */ sanThoSau: number; soBuoiLt: number; hangLt: string[]; nhacTruoc: number; tuan: { san_tho: WeekCfg; dat: WeekCfg; sa_hinh: WeekCfg }; datCanXongSanTho: boolean; lich: ScheduleConfig; hoiTk: boolean }
export interface TheTin { ma: string; ten: string; bat: boolean; khi_nao: string; dieu_kien: string[]; o: string[]; kenh: string; ghi_chu?: string }
export interface NhomTin { ten: string; tin: TheTin[] }

const KENH_CAU: Record<string, string> = {
  oa_zbs: 'Gửi qua Zalo của trung tâm; học viên chưa quan tâm thì gửi tin trả phí theo số điện thoại.',
  chi_oa: 'Chỉ gửi qua Zalo của trung tâm; không gửi được thì chuyển cho nhân viên báo.',
  chi_oa_bo_qua: 'Chỉ gửi qua Zalo của trung tâm; học viên chưa quan tâm thì không gửi.',
};
const thuCau = (w: WeekCfg) => w.ngayMoi.map((n) => TEN_THU[n]).join(', ');
const nhacLai = (r: N8nRules) => `Chưa làm thì nhắc lại sau ${r.remindEveryDays} ngày, tối đa ${r.maxReminders} lần.`;
const moiCau = (w: WeekCfg, r: N8nRules, ten: string) => w.bat
  ? [`Gửi vào ${thuCau(w)} hằng tuần để học viên chọn lịch (mỗi tuần tối đa ${w.soBuoi} buổi ${ten})${w.moiDauNgay ? '. Lần mời đầu tiên gửi ngay khi đủ điều kiện' : ''}.`, `Mời ${r.maxReminders} tuần liên tiếp mà không chọn thì ngừng mời.`]
  : [nhacLai(r)];
const MOI_SANG = 'Sáng, khoảng 8h05', NGAY = 'Ngay lúc đó';
const daDang = 'Hồ sơ ở trạng thái "Đang học" hoặc "Chờ thi".';

/** Điều kiện chung của mọi tin tự động. */
export function dieuKienChung(c: NguCanh): { cau: string[]; o: string[] } {
  const r = c.rules, d = r.chiGuiTuNgay;
  return {
    cau: [
      d ? `Chỉ gửi cho hồ sơ tạo từ ngày ${d.split('-').reverse().join('/')}.` : 'Gửi cho mọi học viên, không phân biệt ngày tạo hồ sơ.',
      'Không gửi cho hạng A, A1.', 'Không gửi khi hồ sơ Bảo lưu, Nghỉ hoặc Lưu trữ.', 'Không gửi cho học viên đang được nhân viên tạm dừng tin.',
      'Mỗi học viên mỗi sáng chỉ nhận một tin mời hoặc nhắc. Tin quan trọng hơn gửi trước.',
      ...(r.loaiBat.ho_so_moi ? [`Học viên mới nhận tin chào trước. Các tin khác chờ tối đa ${r.xacNhanLich.chaoGiuNgay} ngày.`] : []),
      `Tin gửi không được thì ${r.boQuaNgay} ngày sau hệ thống thử lại.`,
    ],
    o: ['chiGuiTuNgay', 'remindEveryDays', 'maxReminders', 'chaoGiuNgay', 'boQuaNgay'],
  };
}

export function nhomTin(c: NguCanh): NhomTin[] {
  const r = c.rules, kenh = (k: string) => KENH_CAU[r.kenhGui[k]] ?? '', hang = c.hangLt.length ? c.hangLt.join(', ') : 'có học lý thuyết';
  const t = (ma: string, ten: string, khi_nao: string, dieu_kien: string[], o: string[] = [], them: Partial<TheTin> = {}): TheTin => ({ ma, ten, bat: r.loaiBat[ma] !== false, khi_nao, dieu_kien, o, kenh: kenh(ma), ...them });
  const saBuoiLt = c.sanThoSau <= 0 || c.sanThoSau >= (c.soBuoiLt - 1) * 7 + 1;
  const xn = [r.xacNhanLich.dangKy ? 'đăng ký' : '', r.xacNhanLich.doi ? 'đổi' : '', r.xacNhanLich.huy ? 'hủy' : ''].filter(Boolean).join(', ');
  const i = c.lich.installment, b = c.lich.debt, mocDong = i.marks.map((m) => (m > 0 ? `trước ${m} ngày` : m === 0 ? 'đúng ngày' : `sau ${-m} ngày`)).join(', ');
  return [
    { ten: 'Khi học viên mới vào', tin: [
      t('ho_so_moi', 'Tin chào học viên mới', 'Ngay khi tạo hồ sơ', [`Hồ sơ mới, hạng ${hang}, có số điện thoại.`, 'Mỗi hồ sơ gửi một lần.']),
      t('moi_ly_thuyet', 'Mời đăng ký lý thuyết', MOI_SANG, ['Đã nhập học phí và đã đóng đủ đợt 1.', 'Chưa có lịch lý thuyết và chưa chọn hình thức học.', 'Hồ sơ chưa chuyển "Đang học" vẫn được gửi tin này.', nhacLai(r)], ['remindEveryDays', 'maxReminders']),
      t('bo_sung_ho_so', 'Nhắc bổ sung hồ sơ', MOI_SANG, ['Hồ sơ còn thiếu giấy tờ bắt buộc.', nhacLai(r)], ['remindEveryDays', 'maxReminders']),
      t('thong_bao_khoa', 'Tin khai giảng khóa', 'Khi nhân viên bấm "Gửi tin khai giảng" ở trang Lớp học', ['Học viên thuộc lớp đó, mỗi người nhận một lần.', 'Người xếp vào lớp sau khi đã gửi sẽ tự nhận vào sáng hôm sau.'], [], { ghi_chu: KHAI_GIANG_KHONG_DUNG }),
    ] },
    { ten: 'Mời học và hỏi tiến độ', tin: [
      t('link_treo_gio', 'Link học online 120 giờ', MOI_SANG, [daDang, 'Chương trình có phần học online và chưa đủ 120 giờ.', 'Đã biết trường của học viên: theo khóa, khóa chưa chọn thì theo hồ sơ. Chưa biết trường thì chưa gửi.', 'Mỗi người nhận một lần. Đổi sang trường có link khác thì gửi lại một lần.'], [], r.loaiBat.link_treo_gio ? {} : { ghi_chu: 'Đang tắt: chỉ hồ sơ thử tự nhận link. Học viên khác thì nhân viên bấm nút gửi link ở trang Tiến độ.' }),
      t('hoi_treo_gio', 'Hỏi đã học đủ 120 giờ online chưa', MOI_SANG, [daDang, `Sau buổi lý thuyết cuối ${r.treoGioSauXongLyThuyetNgay} ngày, chưa xác nhận đủ 120 giờ và học viên chưa trả lời.`, nhacLai(r)], ['treoGioSauXongLyThuyetNgay']),
      t('hoi_tk_treo_gio', 'Hỏi đã có tài khoản học online chưa', MOI_SANG, [daDang, `Đã nhận tin gửi link học online được ${r.hoiTkTreoGioDays} ngày, chưa đủ 120 giờ.`, 'Chưa nhận được link thì chưa hỏi. Nhân viên gửi link bằng tay rồi bấm "Đã báo" cũng tính là đã nhận.'], [], { bat: r.loaiBat.hoi_tk_treo_gio !== false && c.hoiTk, ghi_chu: c.hoiTk ? undefined : 'Muốn bật cần nhập link học online ở Cài đặt → Xếp lịch và tích hợp.' }),
      t('moi_san_tho', 'Mời đăng ký sân thô', MOI_SANG, [daDang, saBuoiLt ? 'Đã học xong lý thuyết.' : `Sau buổi lý thuyết đầu ${c.sanThoSau} ngày.`, 'Chưa học đủ 4 buổi sân thô và chưa đăng ký DAT.', ...moiCau(c.tuan.san_tho, r, 'sân thô')], ['sanThoAfterTheoryDays']),
      t('moi_san_tho_hoac_dat', 'Đủ 4 buổi sân thô: học thêm hoặc đăng ký DAT', MOI_SANG, [daDang, 'Đã học đủ 4 buổi sân thô, chưa hết 6 buổi và chưa đăng ký DAT.', 'Gửi ngay sáng hôm sau khi đủ 4 buổi, sau buổi 5, và khi nhân viên xác nhận đủ 120 giờ.', 'Có hai lựa chọn: học thêm sân thô hoặc đăng ký DAT. Chưa xác nhận đủ 120 giờ thì chưa có lựa chọn DAT.', ...moiCau(c.tuan.san_tho, r, 'sân thô')], [], r.loaiBat.moi_san_tho_hoac_dat ? {} : { ghi_chu: 'Đang tắt: chỉ gửi cho hồ sơ thử. Học viên khác vẫn nhận tin mời sân thô hoặc mời DAT như trước.' }),
      t('moi_dat', 'Mời đăng ký DAT', MOI_SANG, [daDang, `Đã học xong lý thuyết và đủ 120 giờ online${c.datCanXongSanTho ? ', đủ 4 buổi sân thô (trừ học viên được miễn)' : ''}.`, 'Khóa đã tới ngày bắt đầu chạy DAT, chưa đủ km, giờ hoặc giờ đêm.', ...moiCau(c.tuan.dat, r, 'DAT')]),
      t('moi_sa_hinh', 'Sa hình và cảm ứng', 'Không tự gửi', ['Học viên đủ 4 buổi sân thô thì có tên ở trang Báo khách qua Zalo với nhãn "Có thể mời học sa hình".', 'Nhân viên quyết định có báo hay không. Tin chỉ gửi khi nhân viên bấm "Gửi ngay".'], [], { bat: false, kenh: '', ghi_chu: 'Nhân viên báo tay, không bật gửi tự động được.' }),
    ] },
    { ten: 'Lịch học', tin: [
      t('nhac_buoi_hoc', 'Nhắc buổi học', 'Tối, khoảng 19h', [c.nhacTruoc === 0 ? 'Học viên có buổi học trong ngày.' : c.nhacTruoc === 1 ? 'Học viên có buổi học vào ngày mai.' : `Học viên có buổi học sau ${c.nhacTruoc} ngày nữa.`, 'Mỗi buổi nhắc một lần.'], ['nhacLichTruocNgay']),
      t('xac_nhan_lich', 'Báo khi lịch thay đổi', NGAY, [`Học viên ${xn || 'đổi'} buổi học, hoặc nhân viên đổi, hủy buổi.`, 'Không gửi khi nhân viên chọn "không báo học viên".']),
      t('ghep_ruoc', 'Báo xe rước', NGAY, ['Nhân viên xếp, sửa hoặc hủy chuyến rước của học viên.']),
    ] },
    { ten: 'Học phí và giấy tờ', tin: [
      t('thong_bao', 'Nhắc học phí và thông báo khác', MOI_SANG, [daDang, `Nhắc hạn đóng từng đợt: ${i.enabled ? mocDong : 'đang tắt'}. Nhắc nợ: ${b.enabled ? `${TEN_THU[b.weekday]} hằng tuần` : 'đang tắt'}.`, `Chỉ gửi tin tạo trong ${r.noticeMaxAgeHours} giờ gần nhất.`, 'Học viên đã nhận được qua ứng dụng thì không gửi thêm qua Zalo.'], ['noticeMaxAgeHours'], { kenh: kenh('thong_bao_khac') }),
      t('kham_suc_khoe_het_han', 'Nhắc giấy khám sức khỏe', MOI_SANG, [daDang, `Giấy khám đã hết hạn hoặc còn không quá ${r.docWarnDays} ngày.`, nhacLai(r)], ['docWarnDays']),
    ] },
    { ten: 'Thi và nhận bằng', tin: [
      t('du_dieu_kien_thi', 'Báo đủ điều kiện dự thi', MOI_SANG, ['Học viên đã đủ điều kiện dự thi. Gửi một lần.']), t('bao_lich_thi', 'Báo lịch thi', MOI_SANG, ['Học viên đã có tên trong đợt thi. Mỗi đợt gửi một lần.']),
      t('ket_qua_thi', 'Báo kết quả thi', MOI_SANG, ['Đã nhập kết quả thi trong vài ngày gần đây. Gửi một lần.']), t('nhan_bang', 'Báo nhận bằng', MOI_SANG, ['Nhân viên đã đánh dấu "Bằng đã về". Gửi một lần.']),
    ] },
  ];
}
/** Loại tin bật / tắt được ngay trên trang này. */
export const batTatDuoc = (ma: string): boolean => ma in LOAI_BAT_LABEL && ma !== 'hoi_tk_treo_gio' && !laBaoTay(ma);
export function oChinh(ma: string, c: NguCanh): OChinh {
  const r: any = c.rules, gia = ma === 'chaoGiuNgay' ? c.rules.xacNhanLich.chaoGiuNgay : ma === 'nhacLichTruocNgay' ? c.nhacTruoc : ma === 'sanThoAfterTheoryDays' ? c.sanThoSau : r[ma], m = O_SO[DUONG_O[ma] ?? ma];
  return { ma, ...O[ma], kieu: ma === 'chiGuiTuNgay' ? 'ngay' : 'so', ...(m ? { min: m.min, max: m.max } : {}), gia_tri: gia ?? '' };
}
