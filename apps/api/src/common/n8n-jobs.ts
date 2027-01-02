/** Việc nhắn cho n8n (API 1): quy tắc chọn việc cho từng học viên. Hàm thuần, không đụng CSDL. */
import { School, schoolOf, treoGioLink, truongCuaHocVien } from './schools';
/**
 * Công tắc từng loại việc / loại buổi (CMS → Mốc nhắc việc cho n8n). Loại đang chạy giữ BẬT; loại mới mặc định TẮT cho tới khi n8n thử xong.
 * Việc "hoi_tk_treo_gio" và "canh_bao_tien_do" có công tắc riêng nên không nằm ở đây.
 */
export const LOAI_BAT_DEFAULT: Record<string, boolean> = {
  moi_ly_thuyet: true, moi_san_tho: true, hoi_treo_gio: true, moi_dat: true, het_han_giay_to: true, thong_bao: true,
  moi_sa_hinh: false, moi_cam_ung: false, bo_sung_ho_so: false, kham_suc_khoe_het_han: false,
  du_dieu_kien_thi: false, bao_lich_thi: false, ket_qua_thi: false, nhan_bang: false,
  buoi_sa_hinh: false, buoi_cam_ung: false, buoi_thi: false,
  hoi_tk_treo_gio: true, nhac_buoi_hoc: true, canh_bao_tien_do: true,
  buoi_ly_thuyet: true, buoi_san_tho: true, buoi_dat: true,
  xac_nhan_lich: false,
  san_tho_chua_diem_danh: false,
  ghep_ruoc: false, cho_ghep_ruoc_qua_han: false,
  ho_so_moi: false, thong_bao_khoa: false, link_treo_gio: false, moi_san_tho_hoac_dat: false,
};
/** Việc không bao giờ tự gửi cho học viên (chốt 02/01/2027): nhân viên thấy ở "Cần báo Zalo" và tự báo. Công tắc luôn tắt dù trước đây đã bật. */
export const BAO_TAY_KINDS = ['moi_sa_hinh', 'moi_cam_ung'] as const;
export const laBaoTay = (k: string): boolean => (BAO_TAY_KINDS as readonly string[]).includes(k);
/** Tên tiếng Việt của từng loại để hiện ở CMS. */
export const LOAI_BAT_LABEL: Record<string, string> = {
  moi_ly_thuyet: 'Mời đăng ký lý thuyết', moi_san_tho: 'Mời đăng ký sân thô', hoi_treo_gio: 'Hỏi đã đủ 120 giờ treo giờ chưa', moi_dat: 'Mời đăng ký DAT', moi_san_tho_hoac_dat: 'Đủ 4 buổi sân thô: học thêm sân thô hoặc đăng ký DAT (đang tắt: chỉ gửi cho hồ sơ thử)', het_han_giay_to: 'Giấy tờ sắp hết hạn (báo nhóm)', thong_bao: 'Tin thông báo khác (đổi lịch, học phí…)',
  moi_sa_hinh: 'Mời đăng ký sa hình (nhân viên báo tay)', moi_cam_ung: 'Mời học cảm ứng sa hình (nhân viên báo tay)', bo_sung_ho_so: 'Nhắc bổ sung hồ sơ', kham_suc_khoe_het_han: 'Nhắc giấy khám sức khỏe sắp hết hạn',
  du_dieu_kien_thi: 'Báo đủ điều kiện dự thi', bao_lich_thi: 'Báo lịch thi', ket_qua_thi: 'Báo kết quả thi', nhan_bang: 'Báo nhận bằng',
  buoi_sa_hinh: 'Nhắc buổi sa hình (API buổi học)', buoi_cam_ung: 'Nhắc buổi cảm ứng (API buổi học)', buoi_thi: 'Nhắc buổi thi (API buổi học)',
  hoi_tk_treo_gio: 'Hỏi đã có tài khoản học online treo giờ chưa', nhac_buoi_hoc: 'Nhắc buổi lý thuyết, sân thô, DAT ngày mai (API buổi học)', canh_bao_tien_do: 'Báo nhóm nhân viên học viên chậm tiến độ',
  buoi_ly_thuyet: 'Nhắc buổi lý thuyết (API buổi học)', buoi_san_tho: 'Nhắc buổi sân thô (API buổi học)', buoi_dat: 'Nhắc buổi DAT (API buổi học)',
  xac_nhan_lich: 'Xác nhận đăng ký / đổi / hủy buổi học (gửi ngay)',
  san_tho_chua_diem_danh: 'Báo nhóm nhân viên buổi sân thô đã qua chưa điểm danh (khi bật "Sân thô cần điểm danh")',
  ghep_ruoc: 'Báo học viên đã xếp / sửa / hủy chuyến rước DAT (webhook W1, gửi ngay)', cho_ghep_ruoc_qua_han: 'Báo nhóm nhân viên học viên chờ ghép rước DAT quá hạn',
  thong_bao_khoa: 'Tin khai giảng khóa: ngày lý thuyết online, ngày chạy DAT, tháng thi, link + tài khoản học treo giờ (nhân viên bấm gửi ở trang Lớp học)',
  link_treo_gio: 'Tự gửi link học online 120 giờ khi đã biết trường của học viên (đang tắt: chỉ gửi cho hồ sơ thử)',
  ho_so_moi: 'Chào học viên mới + mời quan tâm OA + mời chọn hình thức lý thuyết (gửi ngay khi tạo hồ sơ, webhook)',
};
export const normalizeLoaiBat = (raw: unknown): Record<string, boolean> => {
  const r: any = raw && typeof raw === 'object' ? raw : {}, out: Record<string, boolean> = {};
  for (const [k, d] of Object.entries(LOAI_BAT_DEFAULT)) out[k] = laBaoTay(k) ? false : r[k] === undefined || r[k] === null ? d : r[k] === true || r[k] === 'true' || r[k] === 1 || r[k] === '1' || r[k] === 'on';
  return out;
};

/**
 * Kênh gửi từng loại tin (BE quyết định, n8n làm theo):
 * oa_zbs = OA miễn phí, không được thì ZBS theo SĐT (tốn phí), không được nữa thì nhân viên gửi tay;
 * chi_oa = chỉ OA, không được thì nhân viên gửi tay; chi_oa_bo_qua = chỉ OA, không được thì bỏ qua.
 */
export const KENH_GUI_VALUES = ['oa_zbs', 'chi_oa', 'chi_oa_bo_qua'] as const;
export type KenhGui = (typeof KENH_GUI_VALUES)[number];
export const KENH_GUI_LABEL: Record<KenhGui, string> = { oa_zbs: 'OA + ZBS (tốn phí)', chi_oa: 'Chỉ OA', chi_oa_bo_qua: 'Chỉ OA, bỏ qua' };
/** Mặc định giữ đúng cách đang chạy; tin báo nhóm nhân viên (het_han_giay_to, canh_bao_tien_do) không có kênh. */
export const KENH_GUI_DEFAULT: Record<string, KenhGui> = {
  moi_ly_thuyet: 'oa_zbs', moi_san_tho: 'oa_zbs', moi_dat: 'oa_zbs', moi_san_tho_hoac_dat: 'oa_zbs',
  moi_sa_hinh: 'chi_oa', moi_cam_ung: 'chi_oa', hoi_treo_gio: 'chi_oa', hoi_tk_treo_gio: 'chi_oa', bo_sung_ho_so: 'chi_oa', kham_suc_khoe_het_han: 'chi_oa',
  du_dieu_kien_thi: 'chi_oa', bao_lich_thi: 'chi_oa', ket_qua_thi: 'chi_oa', nhan_bang: 'chi_oa',
  thong_bao_tien_do: 'chi_oa', thong_bao_khac: 'chi_oa', link_treo_gio: 'chi_oa', nhac_buoi_hoc: 'chi_oa', xac_nhan_lich: 'chi_oa_bo_qua', ghep_ruoc: 'chi_oa', ho_so_moi: 'oa_zbs', thong_bao_khoa: 'oa_zbs',
};
/** Giá ZBS ước tính (đồng/tin) của các loại có mẫu ZBS; chỉnh được ở CMS. */
export const GIA_ZBS_DEFAULT: Record<string, number> = { moi_ly_thuyet: 500, moi_san_tho: 400, moi_dat: 400, moi_san_tho_hoac_dat: 400, ho_so_moi: 500, thong_bao_khoa: 500, nhac_buoi_hoc: 300, thong_bao_tien_do: 300, hoi_tk_treo_gio: 500 };
export const normalizeKenhGui = (raw: unknown): Record<string, KenhGui> => {
  const r: any = raw && typeof raw === 'object' ? raw : {}, out: Record<string, KenhGui> = {};
  for (const [k, d] of Object.entries(KENH_GUI_DEFAULT)) out[k] = (KENH_GUI_VALUES as readonly string[]).includes(r[k]) ? r[k] : d;
  return out;
};
export const normalizeGiaZbsLoai = (raw: unknown): Record<string, number> => {
  const r: any = raw && typeof raw === 'object' ? raw : {}, out: Record<string, number> = {};
  for (const [k, d] of Object.entries(GIA_ZBS_DEFAULT)) { const n = Math.trunc(Number(r[k])); out[k] = r[k] !== undefined && r[k] !== null && String(r[k]).trim() !== '' && Number.isFinite(n) && n >= 0 && n <= 5000 ? n : d; }
  return out;
};

/** Học viên tự hủy / tự đổi buổi qua Zalo (n8n). Mặc định TẮT; `chiHoSo` trống = mọi học viên. */
export interface TuHuyDoi { bat: boolean; loaiDuocHuy: string[]; huyTruocGio: number; soLanHuy: number; soLanDoi: number; doiTrongNgay: number; chiHoSo: string }
export const TU_HUY_LOAI = ['dat', 'san_tho', 'sa_hinh', 'cam_ung'] as const;
export const TU_HUY_DOI_DEFAULT: TuHuyDoi = { bat: false, loaiDuocHuy: [...TU_HUY_LOAI], huyTruocGio: 12, soLanHuy: 3, soLanDoi: 3, doiTrongNgay: 7, chiHoSo: '4t3h' };
export const normalizeTuHuyDoi = (raw: unknown): TuHuyDoi => {
  const r: any = raw && typeof raw === 'object' ? raw : {}, d = TU_HUY_DOI_DEFAULT;
  const loai = Array.isArray(r.loaiDuocHuy) ? [...new Set(r.loaiDuocHuy.map(String))].filter((x) => (TU_HUY_LOAI as readonly string[]).includes(x as string)) as string[] : d.loaiDuocHuy;
  const ids = String(r.chiHoSo ?? d.chiHoSo).split(',').map((x) => x.trim().toLowerCase()).filter((x) => /^[0-9a-z]{1,10}$/.test(x));
  return {
    bat: r.bat === true || r.bat === 'true', loaiDuocHuy: loai,
    huyTruocGio: clampInt(r.huyTruocGio, d.huyTruocGio, 0, 168), soLanHuy: clampInt(r.soLanHuy, d.soLanHuy, 0, 50), soLanDoi: clampInt(r.soLanDoi, d.soLanDoi, 0, 50), doiTrongNgay: clampInt(r.doiTrongNgay, d.doiTrongNgay, 1, 30),
    chiHoSo: r.chiHoSo === undefined ? d.chiHoSo : [...new Set(ids)].join(','),
  };
};

/** Tin xác nhận đăng ký / đổi / hủy: công tắc con theo sự kiện và địa chỉ webhook n8n (trống = chỉ đưa vào API 1 lúc 8h05). */
export interface XacNhanLichCfg { dangKy: boolean; doi: boolean; huy: boolean; webhook: string; /** Webhook riêng cho tin hồ sơ mới (loại ho_so_moi). */ webhookHoSoMoi: string; /** Webhook riêng cho tin khai giảng khóa (loại thong_bao_khoa); trống = chỉ đưa vào API 1. */ webhookKhoa: string; /** Chỉ hồ sơ tạo từ ngày này (YYYY-MM-DD) cần tin chào (loại ho_so_moi) trước các tin khác; trống = từ lúc bật loại tin. */ hoSoMoiTu: string; /** Giữ các việc khác chờ tin chào tối đa bấy nhiêu ngày; quá hạn mà n8n chưa báo thì thả các việc khác. */ chaoGiuNgay: number; /** Gửi kèm mật khẩu mặc định trong tin khai giảng khóa. */ guiMatKhauKhaiGiang: boolean }
export const XAC_NHAN_LICH_DEFAULT: XacNhanLichCfg = { dangKy: true, doi: true, huy: true, webhook: '', webhookHoSoMoi: '', webhookKhoa: '', hoSoMoiTu: '', chaoGiuNgay: 3, guiMatKhauKhaiGiang: false };
export const normalizeXacNhanLich = (raw: unknown): XacNhanLichCfg => {
  const r: any = raw && typeof raw === 'object' ? raw : {}, d = XAC_NHAN_LICH_DEFAULT, on = (v: unknown, def: boolean) => (v === undefined || v === null ? def : v === true || v === 'true');
  return { dangKy: on(r.dangKy, d.dangKy), doi: on(r.doi, d.doi), huy: on(r.huy, d.huy), webhook: String(r.webhook ?? '').trim().slice(0, 300), webhookHoSoMoi: String(r.webhookHoSoMoi ?? '').trim().slice(0, 300), webhookKhoa: String(r.webhookKhoa ?? '').trim().slice(0, 300), hoSoMoiTu: /^\d{4}-\d{2}-\d{2}$/.test(String(r.hoSoMoiTu ?? '').trim()) && !Number.isNaN(Date.parse(String(r.hoSoMoiTu).trim() + 'T00:00:00Z')) ? String(r.hoSoMoiTu).trim() : '', chaoGiuNgay: clampInt(r.chaoGiuNgay, d.chaoGiuNgay, 1, 30), guiMatKhauKhaiGiang: on(r.guiMatKhauKhaiGiang, d.guiMatKhauKhaiGiang) };
};

export const N8N_RULES = {
  /** Nhắc lại sau bao nhiêu ngày kể từ lần gửi thành công gần nhất. */
  remindEveryDays: 3,
  /** Mời sân thô: sau buổi lý thuyết đầu bao nhiêu ngày. */
  sanThoAfterTheoryDays: 7,
  /** Hỏi treo giờ: sau khi đủ sân thô bao nhiêu ngày. */
  treoGioAfterSanThoDays: 15,
  /** Mỗi loại tin nhắc tối đa bấy nhiêu lần (tránh nhắn mãi một người). */
  maxReminders: 3,
  /** Cảnh báo giấy tờ sắp hết hạn trong bấy nhiêu ngày. */
  docWarnDays: 30,
  /** Tin thông báo (đổi lịch, học phí…) trong hàng đợi "Cần báo Zalo" cũ hơn bấy nhiêu giờ thì không đưa cho n8n. */
  noticeMaxAgeHours: 36,
  /** Hỏi đủ 120 giờ treo giờ khi học viên KHÔNG học sân thô: sau buổi lý thuyết đầu bấy nhiêu ngày. */
  treoGioSauLyThuyetNgay: 30,
  /** Hỏi đủ 120 giờ treo giờ: sau buổi lý thuyết CUỐI bấy nhiêu ngày (1 = ngay sáng hôm sau). Áp cho mọi học viên có lịch lý thuyết trong hệ thống. */
  treoGioSauXongLyThuyetNgay: 1,
  /** Chỉ gửi việc / tin Zalo cho học viên nhập từ ngày này (YYYY-MM-DD); trống = mọi học viên. Khi môi trường thử đang bật thì theo danh sách hồ sơ thử. */
  chiGuiTuNgay: '',
  /** Việc `bo_qua` (n8n báo không gửi): không trả lại trong bấy nhiêu ngày. */
  boQuaNgay: 7,
  /** Đơn giá một tin ZBS (đồng) để CMS ước tính chi phí. */
  giaZbs: 400,
  /** Ngày bật gần nhất của từng loại (YYYY-MM-DDTHH:mm:ss.sssZ): tin tạo trước mốc này không gửi bù. Hệ thống tự ghi. */
  batTu: {} as Record<string, string>,
  /** Kênh gửi từng loại tin (xem KENH_GUI_VALUES). */
  kenhGui: normalizeKenhGui(null),
  /** Giá ZBS ước tính theo loại (đồng/tin). */
  giaZbsLoai: normalizeGiaZbsLoai(null),
  /** Địa chỉ webhook n8n của trang "Thử tin Zalo" (trống = chưa gửi thử được). */
  guiThuWebhook: '',
  /** Địa chỉ webhook n8n cho nút "Gửi ngay" ở trang Báo khách qua Zalo (trống = chưa gửi nhanh được). */
  guiNhanhWebhook: '',
  /** Tin xác nhận đăng ký / đổi / hủy (loại `xac_nhan_lich`). */
  xacNhanLich: { ...XAC_NHAN_LICH_DEFAULT } as XacNhanLichCfg,
  /** Học viên tự hủy / tự đổi buổi qua Zalo. */
  tuHuyDoi: { ...TU_HUY_DOI_DEFAULT } as TuHuyDoi,
  /** Công tắc từng loại việc / buổi. */
  loaiBat: { ...LOAI_BAT_DEFAULT } as Record<string, boolean>,
  /** Hỏi tài khoản học treo giờ: sau ngày học viên nhận tin gửi link bao nhiêu ngày. */
  hoiTkTreoGioDays: 7,
  /** Học viên trả lời "chưa có tài khoản": sau bấy nhiêu ngày hỏi lại. */
  hoiLaiTkDays: 3,
};

export type N8nRules = typeof N8N_RULES;
const clampInt = (v: unknown, def: number, min: number, max: number) => { const n = Math.trunc(Number(v)); return Number.isFinite(n) && String(v ?? '').trim() !== '' && n >= min && n <= max ? n : def; };
export const ngayHopLe = (v: unknown): string => { const s = String(v ?? '').trim(); return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s ? s : ''; };
/** Chuẩn hóa mốc nhắc lưu ở CMS; giá trị thiếu/sai quay về mặc định. */
export function normalizeN8nRules(raw: unknown): N8nRules {
  const r: any = raw && typeof raw === 'object' ? raw : {}, d = N8N_RULES;
  return {
    remindEveryDays: clampInt(r.remindEveryDays, d.remindEveryDays, 1, 60), sanThoAfterTheoryDays: clampInt(r.sanThoAfterTheoryDays, d.sanThoAfterTheoryDays, 0, 120),
    treoGioAfterSanThoDays: clampInt(r.treoGioAfterSanThoDays, d.treoGioAfterSanThoDays, 0, 120), maxReminders: clampInt(r.maxReminders, d.maxReminders, 1, 20), docWarnDays: clampInt(r.docWarnDays, d.docWarnDays, 1, 180), noticeMaxAgeHours: clampInt(r.noticeMaxAgeHours, d.noticeMaxAgeHours, 1, 168),
    hoiTkTreoGioDays: clampInt(r.hoiTkTreoGioDays, d.hoiTkTreoGioDays, 0, 60), hoiLaiTkDays: clampInt(r.hoiLaiTkDays, d.hoiLaiTkDays, 0, 30),
    treoGioSauXongLyThuyetNgay: clampInt(r.treoGioSauXongLyThuyetNgay, d.treoGioSauXongLyThuyetNgay, 1, 60), chiGuiTuNgay: ngayHopLe(r.chiGuiTuNgay),
    treoGioSauLyThuyetNgay: clampInt(r.treoGioSauLyThuyetNgay, d.treoGioSauLyThuyetNgay, 0, 180), loaiBat: normalizeLoaiBat(r.loaiBat),
    boQuaNgay: clampInt(r.boQuaNgay, d.boQuaNgay, 1, 60), giaZbs: clampInt(r.giaZbs, d.giaZbs, 0, 5000), kenhGui: normalizeKenhGui(r.kenhGui), tuHuyDoi: normalizeTuHuyDoi(r.tuHuyDoi), xacNhanLich: normalizeXacNhanLich(r.xacNhanLich), guiThuWebhook: String(r.guiThuWebhook ?? '').trim().slice(0, 300), guiNhanhWebhook: String(r.guiNhanhWebhook ?? '').trim().slice(0, 300), giaZbsLoai: normalizeGiaZbsLoai(r.giaZbsLoai),
    batTu: Object.fromEntries(Object.entries(r.batTu && typeof r.batTu === 'object' ? r.batTu : {}).filter(([k, v]) => k in LOAI_BAT_DEFAULT && Number.isFinite(Date.parse(String(v)))).map(([k, v]) => [k, String(v)])) as Record<string, string>,
  };
}

export const STUDENT_JOB_KINDS = ['moi_ly_thuyet', 'moi_san_tho', 'hoi_treo_gio', 'moi_dat', 'moi_san_tho_hoac_dat', 'bo_sung_ho_so', 'kham_suc_khoe_het_han'] as const;
/** Việc báo tin (gửi một lần, không nhắc lại): thi và nhận bằng. Mã việc: <loai>:<hv_id>:<mã sự kiện>. */
export const REPORT_JOB_KINDS = ['du_dieu_kien_thi', 'bao_lich_thi', 'ket_qua_thi', 'nhan_bang'] as const;
/** Việc một lần cho từng tin: tin thông báo khác (đổi lịch, học phí…) đang chờ báo Zalo trong hàng đợi "Cần báo Zalo". */
export const NOTICE_JOB_KINDS = ['thong_bao'] as const;
/** Việc hỏi học viên đã có tài khoản học online treo giờ chưa. Đếm lượt theo chu kỳ trả lời nên tách khỏi STUDENT_JOB_KINDS. */
export const TK_JOB = 'hoi_tk_treo_gio' as const;
/** Việc nhắn NHÓM nhân viên về học viên chậm tiến độ (không gắn một học viên cụ thể). */
export const PROGRESS_STAFF_JOB = 'canh_bao_tien_do' as const;
export const XAC_NHAN_JOB = 'xac_nhan_lich' as const;
/** Việc nhắn NHÓM nhân viên: buổi sân thô đã qua mà chưa điểm danh (chỉ khi bật "Sân thô cần điểm danh"). */
export const SAN_THO_DD_JOB = 'san_tho_chua_diem_danh' as const;
/** Ghép rước DAT: tin W1 cho học viên (đi qua webhook, hết cách thì vào API 1) và việc nhóm 'chờ ghép rước quá hạn'. */
export const GHEP_RUOC_JOBS = ['ghep_ruoc', 'cho_ghep_ruoc_qua_han'] as const;
/** Học viên vừa được tạo hồ sơ: gọi webhook n8n ngay (chào + mời quan tâm OA + mời lý thuyết). Mã việc: ho_so_moi:<hv_id>:1. */
export const HO_SO_MOI_JOB = 'ho_so_moi' as const;
/** Tin khai giảng của khóa (lớp): nhân viên bấm gửi ở trang Lớp học, mỗi học viên trong lớp một việc cho mỗi đợt. Mã việc: thong_bao_khoa:<hv_id>:<id lớp>-<đợt>. */
export const THONG_BAO_KHOA_JOB = 'thong_bao_khoa' as const;
/** Giá trị cột su_kien (bảng xac_nhan_lich) của tin khai giảng gửi qua webhook. */
export const KHAI_GIANG_SU_KIEN = 'khai_giang' as const;
export const JOB_KINDS = [...STUDENT_JOB_KINDS, ...BAO_TAY_KINDS, HO_SO_MOI_JOB, THONG_BAO_KHOA_JOB, ...REPORT_JOB_KINDS, TK_JOB, XAC_NHAN_JOB, 'het_han_giay_to', PROGRESS_STAFF_JOB, SAN_THO_DD_JOB, ...NOTICE_JOB_KINDS, ...GHEP_RUOC_JOBS] as const;
/** Loại tin do API buoi-hoc lo (nhắc trước buổi học), không gộp vào thong_bao. */
export const NOTICE_SKIP_TYPES = ['reminder', 'n8n_tra_lai', 'bao_tay'];   // n8n_tra_lai: tin n8n không gửi được, chỉ nhân viên xử lý (tin-tra-lai.ts); bao_tay: việc nhân viên tự quyết định có báo không (bao-tay.ts)

/** API buoi-hoc: loại buổi n8n nhận (lý thuyết online / trực tiếp, sân thô, DAT). Buổi loại khác (sa hình, cảm ứng, thi…) chưa trả. */
export type BuoiLoai = 'lt_online' | 'lt_truc_tiep' | 'san_tho' | 'dat' | 'sa_hinh' | 'cam_ung' | 'thi';
export const buoiLoai = (s: { type: string | null; category: string | null; classId: number | null }, online: boolean): BuoiLoai | null => {
  if (s.type === 'Lý thuyết') return online ? 'lt_online' : 'lt_truc_tiep';
  if (s.type === 'Thực hành' && s.category === 'san_tho') return 'san_tho';
  if (s.type === 'Thực hành' && s.category === 'duong_truong') return 'dat';
  if (s.type === 'Thực hành' && s.category === 'sa_hinh') return 'sa_hinh';
  if (s.type === 'Mô phỏng' && String(s.category ?? '').startsWith('cam_ung')) return 'cam_ung';
  if (s.type === 'Thi') return 'thi';
  return null;
};
const BUOI_PREFIX: Record<BuoiLoai, string> = { lt_online: 'lt', lt_truc_tiep: 'lt', san_tho: 'st', dat: 'dat', sa_hinh: 'sh', cam_ung: 'cu', thi: 'thi' };
/** Mã buổi của một học viên: <lt|st|dat>-<hv_id>-<ngày yyyymmdd>-<giờ bắt đầu hhmm>. Cố định cho mỗi buổi; dời ngày/giờ thì mã đổi (nhắc lại cho lịch mới). */
export const buoiCode = (loai: BuoiLoai, hv: string, date: string, start: string) => `${BUOI_PREFIX[loai]}-${hv}-${date.replace(/-/g, '')}-${start.replace(':', '')}`;
/** dr = nhắc ngày ĐÓN của học viên văn phòng tỉnh khi ngày đón khác ngày học (giờ trong mã là giờ đón). */
export const BUOI_CODE_RE = /^(lt|st|dat|sh|cu|thi|dr)-([0-9a-z]{1,10})-(\d{8})-(\d{4})$/;
/** Câu nhắc buổi học gửi thẳng cho học viên. `when`: "hôm nay", "ngày mai" hoặc "ngày dd/mm/yyyy". */
export function buoiText(name: string, when: string, x: { ngay: string; loai: BuoiLoai; bat_dau: string; ket_thuc: string; dia_diem: string; giao_vien: string; xe: string; link_hoc: string; link_xac_nhan?: string }): string {
  const day = x.ngay.split('-').reverse().join('/'), what = { lt_online: 'Lý thuyết online', lt_truc_tiep: 'Lý thuyết trực tiếp', san_tho: 'Thực hành sân thô', dat: 'Thực hành đường trường (DAT)', sa_hinh: 'Thực hành sa hình', cam_ung: 'Học cảm ứng sa hình', thi: 'Thi' }[x.loai];
  return [`Chào ${name || 'bạn'}, trung tâm nhắc lịch học ${when} (${day}):`, `• ${what}${x.bat_dau ? ` ${x.bat_dau}${x.ket_thuc ? `–${x.ket_thuc}` : ''}` : ''}`,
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
  /** Ngày buổi lý thuyết CUỐI trong hệ thống (kể cả sắp tới); trống = hệ thống không có lịch lý thuyết của học viên. */
  theoryLast?: string | null;
  sanTho: { open: boolean; daHoc: number; daXep: number; can: number } | null;
  sanThoDone: boolean;
  sanThoDoneDate: string | null;
  /** null = chương trình không có mục lý thuyết online (treo giờ). */
  treoGioDone: boolean | null;
  /** Học viên đã tự báo qua tin nhắn (đã treo đủ / cần hỗ trợ): ngừng hỏi, chờ nhân viên xử lý. */
  treoGioReported?: boolean;
  /** Đường trường (DAT): chỉ có khi đã tra cứu; open = còn thiếu và đang đăng ký được. */
  dat?: { open: boolean } | null;
  /** Học viên có đăng ký / đã xếp buổi sân thô nào chưa (kể cả buổi sắp tới). false = không học sân thô. */
  sanThoRegistered?: boolean;
  /**
   * Đã đủ 4 buổi sân thô, chưa hết 6 buổi và chưa chuyển DAT: một tin với hai lựa chọn thay cho tin mời sân thô và tin mời DAT.
   * `ma`: tình trạng (số buổi đã học + DAT đã mở chưa), nằm trong mã việc; `moi`: hôm nay mời được; `lan`: lần mời thứ mấy của tình trạng này.
   */
  hoacDat?: { ma: string; moi: boolean; lan: number } | null;
  /** Chọn lịch theo tuần đang bật cho loại mời này: ngày mời / dừng mời đã xét ở chỗ khác (theo số tuần liên tiếp không chọn), bỏ giới hạn tổng số lần mời. */
  moiTuan?: Partial<Record<'moi_san_tho' | 'moi_dat', boolean>>;
  /** Ngày bắt đầu mời sân thô theo lịch lý thuyết hiện tại (sanThoMoTu); bỏ trống = buổi lý thuyết đầu + sanThoAfterTheoryDays. */
  sanThoTu?: string | null;
  /** Tên giấy tờ bắt buộc còn thiếu (rỗng = đủ). */
  boSung?: string[];
  /** Hạn giấy khám sức khỏe nếu đã hết hạn hoặc còn trong số ngày cảnh báo; null nếu không. */
  khamHan?: string | null;
  /** Việc hỏi tài khoản treo giờ đến hạn hôm nay (số lượt = lan); 0/undefined = không. */
  tkLan?: number;
  /** Học viên đã trả lời "chưa có tài khoản" và nhân viên chưa cấp: chưa hỏi tiến độ treo giờ vội. */
  tkChuaCo?: boolean;
}
/** Lý do n8n được báo khi bỏ qua một việc (API 2, `trang_thai: "bo_qua"`). */
export const BO_QUA_LY_DO: Record<string, string> = { tat_trong_n8n: 'Tắt trong n8n', khong_quan_tam_oa: 'Không quan tâm OA', khong_co_zalo: 'Không có Zalo', khong_co_sdt: 'Thiếu số điện thoại', zbs_loi: 'Gửi ZBS lỗi', hang_A_khong_gui: 'Hạng A, A1 không gửi' };
/** Lý do lưu ở cột error của việc bị bỏ qua: mã, hoặc "mã: nội dung lỗi" khi n8n gửi kèm `loi`. */
export const boQuaMa = (error: string): string => String(error ?? '').split(':')[0].trim();
/** ZBS báo số không đăng ký Zalo (mã -118). */
export const soKhongZalo = (error: string): boolean => /-118\b|account not exist/i.test(String(error ?? ''));
export function boQuaText(error: string): string {
  if (soKhongZalo(error)) return 'Số không dùng Zalo';
  const ma = boQuaMa(error), loi = String(error ?? '').slice(ma.length + 1).trim(), ten = BO_QUA_LY_DO[ma] ?? ma;
  return loi ? `${ten}: ${loi}` : ten;
}
/** Bỏ qua vì KHÔNG TỚI được học viên (không phải do cài đặt): nhân viên phải liên hệ. */
export const BO_QUA_CAN_NGUOI = ['khong_co_sdt', 'zbs_loi'];
export type JobHistory = Partial<Record<StudentJobKind, { count: number; lastOk: string }>>;

export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);

export function due(h: JobHistory, kind: StudentJobKind, today: string, rules: N8nRules): number {
  const x = h[kind], count = x?.count ?? 0;
  if (count >= rules.maxReminders) return 0;
  if (count > 0 && x && daysBetween(x.lastOk, today) < rules.remindEveryDays) return 0;
  return count + 1;
}

/**
 * Việc nhắn học viên hôm nay: TỐI ĐA MỘT việc mỗi học viên mỗi ngày, theo thứ tự ưu tiên:
 * bổ sung hồ sơ > giấy khám sắp hết hạn > mời lý thuyết > hỏi tài khoản treo giờ > hỏi đủ 120 giờ > đủ 4 buổi sân thô (học thêm hoặc DAT) > mời sân thô > mời DAT. Sa hình, cảm ứng: nhân viên báo tay.
 * Treo giờ đứng trước sân thô vì là điều kiện mở DAT; mỗi loại cách nhau remindEveryDays ngày nên mời sân thô vẫn vào các ngày kế tiếp.
 * `bat`: công tắc từng loại (loại đang tắt bị bỏ qua để không che việc kế tiếp). Việc báo tin (thi, bằng) và tin thông báo không tính vào giới hạn này.
 */
export function pickStudentJob(f: StudentFacts, today: string, h: JobHistory, rules: N8nRules = N8N_RULES, bat: (kind: string) => boolean = () => true): { loai: StudentJobKind | typeof TK_JOB; lan: number } | null {
  const ask = (loai: StudentJobKind) => {
    if (f.moiTuan?.[loai as 'moi_san_tho']) { const x = h[loai]; if (x && daysBetween(x.lastOk, today) < rules.remindEveryDays) return null; return { loai, lan: (x?.count ?? 0) + 1 }; }
    const lan = due(h, loai, today, rules); return lan ? { loai, lan } : null;
  };
  if (bat('bo_sung_ho_so') && f.boSung?.length) { const j = ask('bo_sung_ho_so'); if (j) return j; }
  if (bat('kham_suc_khoe_het_han') && f.khamHan) { const j = ask('kham_suc_khoe_het_han'); if (j) return j; }
  if (bat('moi_ly_thuyet') && f.theoryEligible && f.paidFirst && !f.hasTheory && !f.hasChoice) { const j = ask('moi_ly_thuyet'); if (j) return j; }
  if (f.tkLan) return { loai: TK_JOB, lan: f.tkLan };
  if (bat('hoi_treo_gio') && f.treoGioDone === false && !f.treoGioReported && !f.tkChuaCo && denLucHoiTreoGio(f, today, rules)) { const j = ask('hoi_treo_gio'); if (j) return j; }
  if (bat('moi_san_tho_hoac_dat') && f.hoacDat) return f.hoacDat.moi ? { loai: 'moi_san_tho_hoac_dat', lan: f.hoacDat.lan } : null;   // tin này thay cho mời sân thô và mời DAT
  if (bat('moi_san_tho') && f.hasTheory && f.theoryStart && (f.sanThoTu ? today >= f.sanThoTu : daysBetween(f.theoryStart, today) >= rules.sanThoAfterTheoryDays) && f.sanTho && f.sanTho.open && f.sanTho.daHoc + f.sanTho.daXep < f.sanTho.can) { const j = ask('moi_san_tho'); if (j) return j; }
  if (bat('moi_dat') && f.treoGioDone === true && f.dat?.open) { const j = ask('moi_dat'); if (j) return j; }
  return null;
}

/**
 * Đến lúc hỏi "đã đủ 120 giờ treo giờ chưa": có lịch lý thuyết trong hệ thống thì hỏi khi học XONG buổi cuối (không cần học sân thô; còn buổi sắp tới thì chưa hỏi).
 * Không có lịch lý thuyết (hồ sơ cũ): sau khi đủ sân thô, hoặc không học sân thô thì tính từ buổi lý thuyết đầu.
 */
export function denLucHoiTreoGio(f: Pick<StudentFacts, 'theoryStart' | 'theoryLast' | 'sanThoDone' | 'sanThoDoneDate' | 'sanThoRegistered'>, today: string, rules: N8nRules): boolean {
  if (f.theoryLast) return daysBetween(f.theoryLast, today) >= rules.treoGioSauXongLyThuyetNgay;
  if (f.sanThoDone && f.sanThoDoneDate && daysBetween(f.sanThoDoneDate, today) >= rules.treoGioAfterSanThoDays) return true;
  return f.sanThoRegistered === false && !!f.theoryStart && daysBetween(f.theoryStart, today) >= rules.treoGioSauLyThuyetNgay;
}

/** Thông tin để xét việc hỏi tài khoản treo giờ của một học viên. */
export interface TkFacts {
  /** Ngày học viên nhận tin gửi link học online (null = chưa nhận: chưa hỏi). */
  nhanLink: string | null;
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
  if (!f.nhanLink || f.treoGioDone !== false) return 0;
  if (f.state === 'da_co' || f.state === 'da_cap') return 0;
  if (daysBetween(f.nhanLink, today) < rules.hoiTkTreoGioDays) return 0;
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
  /** Che số CCCD trong `ten_dang_nhap` (chỉ còn "…4 số cuối"). Bật sau khi n8n báo đã chuyển sang dùng `tai_khoan`. */
  cheTenDangNhap: boolean;
}
export const TK_DEFAULT: TkConfig = { enabled: false, link: '', link2: '', dangDung: 1, matKhau: '123456', chiHoSo: '', cheTenDangNhap: false };
export const tkIds = (v: unknown): string[] => [...new Set(String(v ?? '').toLowerCase().split(/[\s,;]+/).filter((x) => /^[0-9a-z]{1,10}$/.test(x)))];
export const tkLinkOk = (v: unknown): boolean => /^https?:\/\/\S{3,290}$/i.test(String(v ?? '').trim());
export function normalizeTkConfig(raw: unknown): TkConfig {
  const r: any = raw && typeof raw === 'object' ? raw : {}, link = String(r.link ?? '').trim(), link2 = String(r.link2 ?? '').trim();
  return { enabled: r.enabled === true, link: tkLinkOk(link) ? link : '', link2: tkLinkOk(link2) ? link2 : '', dangDung: Number(r.dangDung) === 2 ? 2 : 1, matKhau: String(r.matKhau ?? '').trim().slice(0, 60) || TK_DEFAULT.matKhau, chiHoSo: tkIds(r.chiHoSo).join(','), cheTenDangNhap: r.cheTenDangNhap === true };
}
/** Link đang dùng để gửi học viên, và link còn lại (rỗng nếu chưa nhập). */
export const tkActiveLink = (c: TkConfig): string => (c.dangDung === 2 ? c.link2 : c.link);
export const tkOtherLink = (c: TkConfig): string => (c.dangDung === 2 ? c.link : c.link2);
/**
 * Phần link trong du_lieu của việc hoi_tk_treo_gio (dùng chung cho API 1 và tin gửi thử A07/A08):
 * khóa của học viên (`khoaTruongId`) hoặc hồ sơ đã chọn trường đào tạo → link của trường (khóa trước, hồ sơ sau), link_khac rỗng, truong = tên trường;
 * chưa chọn → link chung đang dùng / link chung còn lại, truong rỗng.
 */
export function tkLinkData(c: TkConfig, schools: School[], khoaTruongId: number, studentData: unknown): { link: string; link_khac: string; truong: string } {
  const r = treoGioLink(schools, khoaTruongId, studentData, tkActiveLink(c));
  return r.school ? { link: r.link, link_khac: '', truong: r.school.name } : { link: r.link, link_khac: tkOtherLink(c), truong: '' };
}

export type TkTrangThai = 'da_co' | 'chua_co' | 'da_cap' | 'chua_tra_loi';
/**
 * Mục `treo_gio` trong API tóm tắt học viên (n8n trả lời "gửi lại tài khoản treo giờ", "em học trường nào").
 * Không trả số CCCD: chỉ ghi kiểu tên đăng nhập và hồ sơ đã có CCCD chưa. `link_hoc` (không đặt tên `link`: API tóm tắt cấm khóa link/url/token
 * để không lộ link cá nhân có mã) = link của trường đã xác định (khóa, chưa có thì hồ sơ). Chưa biết trường: `link_hoc` rỗng, `cho_chon_truong` = true
 * (n8n trả lời trung tâm sẽ gửi link khi xác định trường). `truong` = tên trường đó. Giờ học chỉ có khi chương trình có mục treo giờ.
 */
export function treoGioTomTat(o: { tk: TkConfig; schools: School[]; khoaTruongId: number; data: unknown; lms: { password: string }; coCccd: boolean; online: { can: number; da: number } | null }) {
  const k = truongCuaHocVien(o.schools, o.khoaTruongId, o.data), truong = k ?? schoolOf(o.schools, o.data), tt = String((o.data as any)?.tkTreoGio?.trang_thai ?? '');
  return {
    ap_dung: !!o.online, truong: truong?.name ?? '', link_hoc: k?.link ?? '', cho_chon_truong: !!o.online && !k, ten_dang_nhap_kieu: 'so_cccd' as const, co_cccd: o.coCccd,
    mat_khau_mac_dinh: o.tk.matKhau || o.lms.password || '',
    trang_thai_tk: (['da_co', 'chua_co', 'da_cap'].includes(tt) ? tt : 'chua_tra_loi') as TkTrangThai,
    gio_da_hoc: o.online ? o.online.da : null, gio_can: o.online ? o.online.can : null,
  };
}
