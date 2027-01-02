import type { QueueItem } from './zalo-queue';

/**
 * Tin n8n KHÔNG tới được học viên (thiếu SĐT, số không dùng Zalo, ZBS lỗi, báo gửi tay): đưa vào "Cần báo Zalo" để nhân viên liên hệ.
 * Hàm thuần: soạn tiêu đề và nội dung từ dữ liệu của việc (du_lieu của API 1, hoặc nội dung webhook).
 */
const dmy = (d: unknown) => (/^\d{4}-\d{2}-\d{2}/.test(String(d ?? '')) ? String(d).slice(0, 10).split('-').reverse().join('/') : '');
const cham = (parts: (string | false | undefined | null)[]) => parts.filter(Boolean).join(' ');
const mo = (link: unknown) => (link ? ` Bạn mở link này để chọn lịch: ${link}` : ' Bạn nhắn lại để trung tâm gửi link chọn lịch nhé.');

export interface TinTraLai { title: string; message: string }

/** Loại việc báo cho học viên mà không có sẵn tin trong hàng đợi. Loại khác (nhóm nhân viên, thong_bao, nhac_buoi_hoc, xac_nhan_lich) xử lý riêng. */
export function tinTraLai(kind: string, du: Record<string, any> = {}): TinTraLai | null {
  switch (kind) {
    case 'ho_so_moi': return { title: 'Chào học viên mới', message: 'Trung tâm đã nhận hồ sơ của bạn. Trung tâm sẽ hướng dẫn bạn lịch học lý thuyết, cần hỏi gì bạn cứ nhắn lại nhé.' };
    case 'moi_ly_thuyet': return { title: 'Mời đăng ký lý thuyết', message: 'Bạn chọn giúp trung tâm hình thức học lý thuyết (học online hoặc học trực tiếp) để trung tâm xếp lịch nhé.' };
    case 'moi_san_tho': return { title: 'Mời đăng ký sân thô', message: 'Bạn đã tới lượt đăng ký học sân thô.' + mo(du.link) };
    case 'moi_dat': return { title: 'Mời đăng ký DAT', message: 'Bạn đã đủ điều kiện học chạy đường trường (DAT).' + mo(du.link) };
    case 'moi_san_tho_hoac_dat': { const n = Number(du.da_hoc_san_tho) || 4; return { title: 'Đã đủ sân thô', message: `Bạn đã học đủ ${n} buổi sân thô. Bạn có thể học thêm sân thô hoặc đăng ký học đường trường (DAT).${!du.link_dat && du.ly_do_chua_dat ? ` Đăng ký DAT: ${String(du.ly_do_chua_dat).replace(/\.$/, '').replace(/^./, (c) => c.toLowerCase())}.` : ''}${mo(du.link_chon_tiep)}` }; }
    case 'moi_sa_hinh': return { title: 'Mời đăng ký sa hình', message: 'Bạn đã tới lượt đăng ký học sa hình.' + mo(du.link) };
    case 'moi_cam_ung': return { title: 'Mời học cảm ứng sa hình', message: 'Bạn còn thiếu giờ học cảm ứng sa hình.' + mo(du.link) };
    case 'hoi_treo_gio': return { title: 'Hỏi đã đủ 120 giờ treo giờ chưa', message: 'Bạn đã học đủ 120 giờ lý thuyết online trên trang của trường chưa? Bạn nhắn lại để trung tâm kiểm tra và mở đăng ký DAT nhé.' };
    case 'hoi_tk_treo_gio': return { title: 'Hỏi tài khoản học online treo giờ', message: 'Bạn đã có tài khoản để học 120 giờ lý thuyết online chưa? Nếu chưa, bạn nhắn lại để trung tâm cấp nhé.' };
    case 'bo_sung_ho_so': { const g = Array.isArray(du.giay_to_thieu) ? du.giay_to_thieu.map((x: any) => (typeof x === 'string' ? x : x?.ten ?? '')).filter(Boolean).join(', ') : ''; return { title: 'Nhắc bổ sung hồ sơ', message: `Hồ sơ của bạn còn thiếu giấy tờ${g ? ': ' + g : ''}. Bạn bổ sung sớm giúp trung tâm nhé.` }; }
    case 'kham_suc_khoe_het_han': return { title: 'Giấy khám sức khỏe sắp hết hạn', message: `Giấy khám sức khỏe của bạn sắp hết hạn${dmy(du.han) ? ' ngày ' + dmy(du.han) : ''}. Bạn khám lại và gửi giấy mới cho trung tâm nhé.` };
    case 'du_dieu_kien_thi': return { title: 'Đủ điều kiện dự thi', message: 'Bạn đã đủ điều kiện dự thi. Trung tâm sẽ xếp lịch thi và báo lại cho bạn.' };
    case 'bao_lich_thi': return { title: `Lịch thi ${dmy(du.ngay)}`.trim(), message: [cham(['Bạn có lịch thi', dmy(du.ngay) && 'ngày ' + dmy(du.ngay), du.gio && 'lúc ' + du.gio, du.dia_diem && 'tại ' + du.dia_diem]) + '.', du.diem_don && `Điểm đón: ${du.diem_don}.`, Array.isArray(du.giay_to_mang_theo) && du.giay_to_mang_theo.length && `Giấy tờ mang theo: ${du.giay_to_mang_theo.join(', ')}.`].filter(Boolean).join('\n') };
    case 'ket_qua_thi': { if (!du.ket_qua) return { title: 'Kết quả thi', message: 'Trung tâm đã có kết quả thi của bạn. Bạn nhắn lại để trung tâm báo chi tiết nhé.' };
      const rot = Array.isArray(du.noi_dung_rot) ? du.noi_dung_rot.join(', ') : ''; return du.ket_qua === 'dat' ? { title: 'Kết quả thi: Đạt', message: 'Chúc mừng bạn đã thi đạt.' } : { title: 'Kết quả thi: Chưa đạt', message: cham([`Bạn chưa đạt${rot ? ' phần: ' + rot : ''}.`, du.huong_dan_thi_lai]) }; }
    case 'nhan_bang': return { title: 'Mời nhận bằng', message: [cham(['Bằng lái của bạn đã về.', dmy(du.ngay_nhan_tu) && `Bạn nhận từ ngày ${dmy(du.ngay_nhan_tu)}`, du.dia_diem && `${dmy(du.ngay_nhan_tu) ? 'tại' : 'Nơi nhận:'} ${du.dia_diem}`]), Array.isArray(du.giay_to_mang_theo) && du.giay_to_mang_theo.length && `Giấy tờ mang theo: ${du.giay_to_mang_theo.join(', ')}.`].filter(Boolean).join('\n') };
    case 'thong_bao_khoa': { const t = String(du.tin_nhan ?? du.du_lieu?.tin_nhan ?? '').trim(); if (t) return { title: 'Tin khai giảng khóa', message: t }; return { title: 'Tin khai giảng khóa', message: 'Khóa học của bạn sắp bắt đầu. Bạn nhắn lại để trung tâm báo lịch học của khóa nhé.' }; }
    case 'ghep_ruoc': return tinGhepRuoc(du);
    default: return null;
  }
}

function tinGhepRuoc(p: Record<string, any>): TinTraLai {
  const b = p.buoi_hoc ?? {}, buoi = cham([b.ngay && `cho buổi học ngày ${dmy(b.ngay)}`, b.bat_dau && `lúc ${b.bat_dau}`]);
  if (p.hanh_dong === 'da_huy') return { title: `Hủy chuyến rước ${dmy(b.ngay)}`.trim(), message: `Chuyến rước ${buoi} đã hủy. Bạn liên hệ trung tâm nếu cần xe rước nhé.` };
  if (p.hanh_dong === 'hoi') return { title: `Hỏi chuyến về ${dmy(b.ngay)}`.trim(), message: `Chưa có xe đưa bạn về trong ngày ${buoi}. Bạn muốn về hôm sau hay tự về? Nhắn lại giúp trung tâm nhé.` };
  const diem = typeof p.diem_don === 'string' ? p.diem_don : cham([p.diem_don?.ten, p.diem_don?.dia_chi && `(${p.diem_don.dia_chi})`]);
  return { title: `${p.hanh_dong === 'da_sua' ? 'Đổi chuyến rước' : 'Đã xếp xe rước'} ${dmy(b.ngay)}`.trim(), message: cham([`Trung tâm ${p.hanh_dong === 'da_sua' ? 'đã đổi' : 'đã xếp'} xe rước ${buoi}.`, p.gio_don && `Giờ đón: ${p.gio_don}.`, diem && `Điểm đón: ${diem}.`]) };
}

const moTaBuoi = (b: any) => cham([b?.ten_loai || 'học', dmy(b?.ngay), b?.bat_dau && `${b.bat_dau}${b.ket_thuc ? '-' + b.ket_thuc : ''}`]);
/** Tin nhân viên đổi / hủy buổi mà n8n không gửi được (payload của tin xác nhận lịch). */
export function tinDoiHuy(p: Record<string, any>): TinTraLai | null {
  const cu = p.buoi_cu, moi = p.buoi_moi;
  if (p.su_kien === 'huy' && cu) return { title: `Hủy buổi ${cu.ten_loai ?? ''} ${dmy(cu.ngay)}`.replace(/\s+/g, ' ').trim(), message: `Buổi ${moTaBuoi(cu)} đã được hủy.` };
  if (p.su_kien !== 'doi' || !moi) return null;
  const them = [moi.dia_diem && `Địa điểm: ${moi.dia_diem}`, moi.giao_vien && `Giáo viên: ${moi.giao_vien}`, moi.xe && `Xe: ${moi.xe}`, moi.diem_den && `Điểm đến: ${moi.diem_den}`].filter(Boolean) as string[];
  if (Array.isArray(p.buoi_moi_ds) && p.buoi_moi_ds.length) return { title: 'Đổi lịch học lý thuyết', message: ['Lịch lý thuyết mới của bạn:', ...p.buoi_moi_ds.map((b: any) => `• ${moTaBuoi(b)}`), ...(p.link_hoc ? [`Link học: ${p.link_hoc}`] : moi.dia_diem ? [`Địa điểm: ${moi.dia_diem}`] : [])].join('\n') };
  const title = `Đổi buổi ${moi.ten_loai ?? ''} ${dmy(moi.ngay)}`.replace(/\s+/g, ' ').trim();
  if (cu && cu.ngay === moi.ngay && cu.bat_dau === moi.bat_dau && cu.ket_thuc === moi.ket_thuc) return { title, message: [`Buổi ${moTaBuoi(moi)} có thay đổi, giờ học giữ nguyên.`, ...them].join('\n') };
  return { title, message: [`${cu ? `Buổi ${moTaBuoi(cu)} đổi sang` : 'Lịch mới:'} ${moTaBuoi(moi)}.`, ...them].join('\n') };
}

/** Loại tin trong hàng đợi dành cho các tin trên: n8n không lấy lại, chỉ nhân viên xử lý. */
export const TRA_LAI_TYPE = 'n8n_tra_lai';
export const laTinTraLai = (x: Pick<QueueItem, 'type'>) => x.type === TRA_LAI_TYPE;
