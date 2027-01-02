import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, NotFoundException, Post, Query } from '@nestjs/common';
import { cccdCuoi, taiKhoanCccd } from '../common/tin-text';
import { PrismaService } from '../prisma/prisma.service';
import { AdminOnly, CurrentUser } from '../auth/decorators';
import { AuthUser } from '../auth/access';
import { AuditService } from '../common/audit.service';
import { SettingsService } from '../common/settings.service';
import { TheoryService } from '../sessions/theory.service';
import { SanThoPublicService } from '../booking/san-tho-public.service';
import { ProgressService } from '../common/progress.service';
import { BuoiLoai, buoiCode, buoiLoai, buoiText, normalizeN8nRules, normalizeTkConfig, tkLinkData } from '../common/n8n-jobs';
import { SCHOOLS_KEY, normalizeSchools } from '../common/schools';
import { truongCuaKhoa } from '../common/khoa-info';
import { hangLabel, hvIdOf, parseHvId } from '../common/n8n-api';
import { PROGRESS_ALERT_TITLE } from '../common/progress-alert';
import { QueueItem, composeZaloText } from '../common/zalo-queue';
import { paidAmount } from '../common/student-rules';
import { CAU_CHO_120_GIO } from '../common/san-tho-dat';
import { SessSnap, snapOf } from '../common/lich-bus';
import { addDays, dateToDb, dbToDate, nowVN } from '../common/time';
import { N8nApiService, kenhOf } from './n8n-api.service';
import { N8nExtraService, GIAY_TO_THI_MAC_DINH, GIAY_TO_BANG_MAC_DINH } from './n8n-extra.service';
import { N8nHookService } from './n8n-hook.service';
import { JobsService } from '../jobs/jobs.service';

type Nhom = 'viec' | 'buoi_hoc' | 'xac_nhan' | 'nut' | 'tin';
interface TinhHuong { ma: string; nhom: Nhom; ten: string; khi_nao: string; doi_du_lieu: boolean; chon_buoi?: boolean; tin_mau?: string }
const th = (ma: string, nhom: Nhom, ten: string, khi_nao: string, doi_du_lieu = false, extra: Partial<TinhHuong> = {}): TinhHuong => ({ ma, nhom, ten, khi_nao, doi_du_lieu, ...extra });
/** 53 tình huống của trang "Thử tin Zalo" (A: tin 8h05, B: nhắc 19h, C: xác nhận gửi ngay, D: học viên bấm nút, E: học viên nhắn chat). */
export const TINH_HUONG: TinhHuong[] = [
  th('A01', 'viec', 'Mời đăng ký lý thuyết, lần đầu', 'Học viên đã đóng đợt 1, chưa có lịch lý thuyết (8h05)'),
  th('A02', 'viec', 'Mời đăng ký lý thuyết, nhắc lại lần 3', 'Học viên chưa chọn sau 2 lần mời'),
  th('A03', 'viec', 'Mời đăng ký sân thô', 'Sau mốc ngày kể từ buổi lý thuyết đầu, còn đăng ký được'),
  th('A04', 'viec', 'Mời đăng ký sa hình', 'Không còn tự gửi từ 02/01/2027, nhân viên báo tay'),
  th('A05', 'viec', 'Mời học cảm ứng', 'Không còn tự gửi từ 02/01/2027, nhân viên báo tay'),
  th('A06', 'viec', 'Mời đăng ký DAT', 'Đủ điều kiện mở link DAT'),
  th('A07', 'viec', 'Hỏi tài khoản học online, lần đầu', 'Sau mốc ngày kể từ buổi lý thuyết đầu'),
  th('A08', 'viec', 'Hỏi lại tài khoản (đã trả lời "Chưa có")', 'Sau số ngày hỏi lại'),
  th('A09', 'viec', 'Hỏi đủ 120 giờ, sau khi xong sân thô', 'Sau mốc ngày kể từ khi xong sân thô'),
  th('A10', 'viec', 'Hỏi đủ 120 giờ, học viên không học sân thô', 'Sau mốc ngày kể từ buổi lý thuyết đầu'),
  th('A11', 'viec', 'Thông báo tiến độ: vắng buổi', 'Cảnh báo tiến độ phát hiện vắng buổi'),
  th('A12', 'viec', 'Thông báo tiến độ: chậm so với lịch', 'Cảnh báo tiến độ phát hiện chậm'),
  th('A13', 'viec', 'Thông báo khác: lịch mới đã xếp', 'Nhân viên hoặc hệ thống xếp buổi mới'),
  th('A14', 'viec', 'Thông báo khác: học phí đến hạn', 'Đến hạn đóng đợt học phí'),
  th('A15', 'viec', 'Bổ sung hồ sơ', 'Hồ sơ còn thiếu giấy tờ'),
  th('A16', 'viec', 'Giấy khám sức khỏe sắp hết hạn', 'Giấy khám còn dưới số ngày báo trước'),
  th('A17', 'viec', 'Đủ điều kiện dự thi', 'Hồ sơ vừa đủ điều kiện dự thi'),
  th('A18', 'viec', 'Báo lịch thi', 'Học viên được xếp vào đợt thi'),
  th('A19', 'viec', 'Kết quả thi: đạt', 'Nhân viên nhập kết quả thi'),
  th('A20', 'viec', 'Kết quả thi: chưa đạt một phần', 'Nhân viên nhập kết quả thi'),
  th('A21', 'viec', 'Bằng đã về', 'Nhân viên bấm "Bằng đã về"'),
  th('A22', 'viec', 'Tin nhóm: giấy tờ sắp hết hạn', 'Giấy tờ học viên sắp hết hạn (báo nhóm)'),
  th('A23', 'viec', 'Tin nhóm: học viên chậm tiến độ', 'Cảnh báo tiến độ báo nhóm nhân viên'),
  th('A24', 'viec', 'Đủ 4 buổi sân thô: học thêm hoặc đăng ký DAT', 'Đủ 4 buổi, nhân viên đã xác nhận đủ 120 giờ (link thật, số buổi mẫu)'),
  th('A25', 'viec', 'Đủ 4 buổi sân thô, chưa đủ 120 giờ', 'Đủ 4 buổi, chưa xác nhận 120 giờ: chỉ có lựa chọn học thêm sân thô'),
  th('B01', 'buoi_hoc', 'Ngày mai học lý thuyết online', 'Lần nhắc 19h'),
  th('B02', 'buoi_hoc', 'Ngày mai học lý thuyết trực tiếp', 'Lần nhắc 19h'),
  th('B03', 'buoi_hoc', 'Ngày mai học sân thô', 'Lần nhắc 19h'),
  th('B04', 'buoi_hoc', 'Ngày mai học sa hình', 'Lần nhắc 19h'),
  th('B05', 'buoi_hoc', 'Ngày mai học cảm ứng', 'Lần nhắc 19h'),
  th('B06', 'buoi_hoc', 'Ngày mai học DAT', 'Lần nhắc 19h'),
  th('B07', 'buoi_hoc', 'Ngày mai thi', 'Lần nhắc 19h'),
  th('B08', 'buoi_hoc', 'Ngày mai có 2 buổi (lý thuyết + DAT)', 'Lần nhắc 19h'),
  th('C01', 'xac_nhan', 'Xác nhận đăng ký buổi', 'Học viên chọn buổi trên link'),
  th('C02', 'xac_nhan', 'Xác nhận đổi lịch (cũ → mới)', 'Học viên đổi qua Zalo rồi chọn buổi mới, hoặc nhân viên đổi'),
  th('C03', 'xac_nhan', 'Xác nhận hủy buổi do trung tâm hủy', 'Nhân viên hủy buổi trên web'),
  th('C04', 'xac_nhan', 'Xác nhận hủy buổi do học viên tự hủy', 'Học viên hủy qua Zalo'),
  th('D01', 'nut', 'Bấm nút đăng ký lý thuyết online', 'Học viên bấm nút trong tin mời lý thuyết', true),
  th('D02', 'nut', 'Bấm nút đăng ký lý thuyết trực tiếp', 'Học viên bấm nút trong tin mời lý thuyết', true),
  th('D03', 'nut', 'Bấm lại nút lý thuyết khi đã đăng ký', 'Học viên bấm lại nút cũ'),
  th('D04', 'nut', 'Bấm "Đã có tài khoản"', 'Trả lời tin hỏi tài khoản', true),
  th('D05', 'nut', 'Bấm "Chưa có tài khoản"', 'Trả lời tin hỏi tài khoản', true),
  th('D06', 'nut', 'Bấm "Đã đủ 120 giờ"', 'Trả lời tin hỏi treo giờ', true),
  th('D07', 'nut', 'Bấm "Cần hỗ trợ treo giờ"', 'Trả lời tin hỏi treo giờ (chỉ báo nhóm)'),
  th('D08', 'nut', 'Bấm "Hủy buổi này"', 'Học viên hủy một buổi qua Zalo', true, { chon_buoi: true }),
  th('D09', 'nut', 'Bấm "Đổi buổi này"', 'Học viên đổi một buổi qua Zalo', true, { chon_buoi: true }),
  th('D10', 'nut', 'Bấm hủy với mã buổi không tồn tại', 'Mã buổi sai hoặc đã hết hạn'),
  th('E01', 'tin', 'Nhắn xem lịch học', 'Học viên nhắn OA', false, { tin_mau: 'Cho em xem lịch học' }),
  th('E02', 'tin', 'Nhắn xin nghỉ buổi học', 'Học viên nhắn OA', false, { tin_mau: 'Mai em bận, cho em nghỉ buổi học' }),
  th('E03', 'tin', 'Nhắn xin đổi lịch DAT', 'Học viên nhắn OA', false, { tin_mau: 'Cho em đổi lịch DAT qua tuần sau' }),
  th('E04', 'tin', 'Nhắn số điện thoại', 'Bot hỏi SĐT để tìm hồ sơ', false, { tin_mau: 'SĐT 0769628651' }),
  th('E05', 'tin', 'Hỏi học phí (AI trả lời)', 'Học viên nhắn OA', false, { tin_mau: 'Học phí hạng B bao nhiêu?' }),
  th('E06', 'tin', 'Câu tự nhập', 'Học viên nhắn OA', false, { tin_mau: '' }),
];
const TEN_LOAI: Record<string, string> = { lt_online: 'Lý thuyết online', lt_truc_tiep: 'Lý thuyết trực tiếp', san_tho: 'Sân thô', dat: 'DAT', sa_hinh: 'Sa hình', cam_ung: 'Cảm ứng', thi: 'Thi' };
const CAT_OF: Record<string, { type: string; category: string | null }> = { lt_online: { type: 'Lý thuyết', category: null }, lt_truc_tiep: { type: 'Lý thuyết', category: null }, san_tho: { type: 'Thực hành', category: 'san_tho' }, sa_hinh: { type: 'Thực hành', category: 'sa_hinh' }, cam_ung: { type: 'Mô phỏng', category: 'cam_ung' }, dat: { type: 'Thực hành', category: 'duong_truong' } };
const dmy = (d: string) => d.split('-').reverse().join('/');

/**
 * Trang "Thử tin Zalo" (CMS, chỉ quản trị cấp cao): dựng dữ liệu từng tình huống từ HỒ SƠ THẬT của hồ sơ thử (bỏ qua mốc ngày, thứ tự ưu tiên và công tắc loại tin),
 * gửi sang webhook n8n để n8n soạn và gửi bằng đúng code chạy thật. Không gọi API 2, không đổi bộ đếm nhắc, không lưu buổi/link mẫu.
 */
@Injectable()
export class N8nGuiThuService {
  constructor(private prisma: PrismaService, private settings: SettingsService, private audit: AuditService, private theory: TheoryService, private sanTho: SanThoPublicService, private progress: ProgressService, private api: N8nApiService, private extra: N8nExtraService, private hook: N8nHookService, private jobs: JobsService) {}

  private guard(u: AuthUser) { if (!(u.role === 'admin' && u.superAdmin)) throw new ForbiddenException('Chỉ quản trị cấp cao được dùng trang thử tin.'); }
  private async rules() { return normalizeN8nRules(await this.settings.get('n8n_rules', null)); }
  private async student(hvIn: unknown) {
    const id = parseHvId(String(hvIn ?? '').trim().toLowerCase());
    const st = id ? await this.prisma.student.findUnique({ where: { id } }) : null;
    if (!st) throw new NotFoundException('Không tìm thấy hồ sơ với mã này.');
    if ((st.data as any)?.hoSoThu !== true) throw new BadRequestException('Hồ sơ này không phải hồ sơ thử. Hãy bấm "Đánh dấu hồ sơ thử" trên hồ sơ trước.');
    return st;
  }
  private async zaloOf(id: number) { return this.prisma.zaloContact.findFirst({ where: { studentId: id }, orderBy: [{ following: 'desc' }, { lastInteractAt: 'desc' }, { id: 'desc' }] }); }
  private async upcoming(st: any) {
    const today = nowVN().date, hv = hvIdOf(st.id);
    const rows = await this.prisma.session.findMany({ where: { date: { gte: dateToDb(today), lte: dateToDb(addDays(today, 30)) }, OR: [{ studentId: st.id }, { participants: { some: { studentId: st.id, kind: { in: ['participant', 'guest'] } } } }, ...(st.classId ? [{ classId: st.classId, studentId: null, participants: { none: { kind: 'participant' } } }] : [])] }, include: { teacher: { select: { fullName: true } }, vehicle: { select: { plateNumber: true } }, class: { select: { location: true } }, pickups: true }, orderBy: [{ date: 'asc' }, { startTime: 'asc' }] });
    return rows.map((s) => { const loai = buoiLoai(s, String((s.data as any)?.mode ?? '') === 'online'); return loai ? { s, loai, ma_buoi: buoiCode(loai, hv, dbToDate(s.date), s.startTime) } : null; }).filter((x): x is NonNullable<typeof x> => !!x);
  }
  private async logs() {
    return (await this.prisma.auditLog.findMany({ where: { moduleName: 'thu-tin-zalo' }, orderBy: { id: 'desc' }, take: 20 })).map((r) => ({ luc: r.createdAt, nguoi: r.actorName ?? '', ket_qua: r.entityTitle ?? '' }));
  }

  /** Thẻ học viên + danh sách tình huống + nhật ký. */
  async card(u: AuthUser, hvIn: unknown) {
    this.guard(u);
    const st = await this.student(hvIn), hv = hvIdOf(st.id), z = await this.zaloOf(st.id), d: any = st.data ?? {}, today = nowVN().date;
    const theory = d.theory as { startDate?: string; endDate?: string } | undefined;
    const giaiDoan = !theory?.startDate ? 'Chưa có lịch lý thuyết' : String(theory.endDate ?? '') >= today ? 'Đang học lý thuyết' : 'Đã xong lý thuyết, đang học thực hành';
    const up = await this.upcoming(st);
    return {
      hoc_vien: { hv_id: hv, ho_ten: st.fullName, sdt: st.phone ?? '', hang: st.licenseClass ?? '', trang_thai: st.status, da_gan_zalo: !!z, quan_tam_oa: !!z?.following, ho_so_thu: true, giai_doan: giaiDoan,
        buoi_sap_toi: up.slice(0, 20).map((x) => ({ ma_buoi: x.ma_buoi, loai: x.loai, ten_loai: TEN_LOAI[x.loai] ?? x.loai, ngay: dbToDate(x.s.date), bat_dau: x.s.startTime, ket_thuc: x.s.endTime })) },
      tinh_huong: TINH_HUONG, nhat_ky: await this.logs(), webhook_da_nhap: !!(await this.rules()).guiThuWebhook,
    };
  }

  // ---------- dựng dữ liệu ----------
  private async viec(st: any, ma: string) {
    const rules = await this.rules(), hv = hvIdOf(st.id), z = await this.zaloOf(st.id), d: any = st.data ?? {}, today = nowVN().date;
    const course = st.courseId ? await this.prisma.course.findUnique({ where: { id: st.courseId }, select: { title: true } }) : null;
    const sfx = Date.now().toString(36).slice(-5), name = st.fullName as string;
    const base = (loai: string, du_lieu: Record<string, unknown>, lan = 1, doiTuong: 'hoc_vien' | 'nhom' = 'hoc_vien') => {
      const v: any = { ma_viec: `${loai}:${hv}:thu-${ma.toLowerCase()}-${sfx}`, loai, doi_tuong: doiTuong, hv_id: hv, ho_ten: name, sdt: st.phone ?? '', zalo_id: z?.following ? z.userId : '', hang: hangLabel(st.licenseClass, course?.title), lan, du_lieu, ho_so_thu: true };
      v.kenh_gui = kenhOf(v, rules); return v;
    };
    const link = async (cat: string) => { try { const l = await this.sanTho.linkForN8n(st.id, cat); return l; } catch { return null; } };
    const center = String(((await this.settings.get<Record<string, any>>('dtlx_qldt_notify_settings', {})) ?? {}).contact_center_name ?? '').trim();
    const notice = (items: (QueueItem & Record<string, unknown>)[]) => base('thong_bao', { tin_nhan: composeZaloText(name, items, center), cac_tin: items.map((x) => ({ loai: x.type, tieu_de: x.title, noi_dung: x.message, luc: x.at, ma_buoi: (x as any).ma_buoi ?? '', ...((x as any).tinh_trang ? { tinh_trang: (x as any).tinh_trang, con_thieu: (x as any).con_thieu } : {}) })) });
    const at = new Date().toISOString(), pr = await this.progress.forStudent(st.id).catch(() => null), items = pr?.items ?? [];
    const thieu = items.filter((i: any) => !i.ok && i.row?.bat_buoc).map((i: any) => `${i.row.ten}: ${i.value}/${i.row.so_luong}`).slice(0, 5);
    switch (ma) {
      case 'A01': return base('moi_ly_thuyet', {}, 1);
      case 'A02': return base('moi_ly_thuyet', {}, 3);
      case 'A03': { const l = await link('san_tho'); return base('moi_san_tho', { da_hoc: l?.da_hoc ?? 0, da_xep: l?.da_xep ?? 0, can: l?.can ?? 0, toi_thieu: l?.toi_thieu ?? 4, toi_da: l?.toi_da ?? 6, link: l?.url ?? '', han_link: l?.han ?? '' }); }
      case 'A24': case 'A25': {
        const co = ma === 'A24', l = await link('san_tho'), dl = co ? await link('duong_truong') : null, r = items.find((i: any) => i.row?.loai === 'san_tho')?.row as any;
        return base('moi_san_tho_hoac_dat', { da_hoc_san_tho: 4, buoi_tiep: 5, toi_thieu_san_tho: Number(r?.so_luong) || 4, toi_da_san_tho: Number(r?.toi_da) || 6, link_san_tho: l?.url ?? '', link_dat: dl?.url ?? '', ly_do_chua_dat: co ? '' : CAU_CHO_120_GIO, ...this.api.datStats(items), han_link: l?.han ?? '', link_chon_tiep: l ? this.sanTho.linkChonTiep(l.t) : '' });
      }
      case 'A04': { const l = await link('sa_hinh'); return base('moi_sa_hinh', { da_hoc: l?.da_hoc ?? 0, da_xep: l?.da_xep ?? 0, can: l?.can ?? 0, link: l?.url ?? '', han_link: l?.han ?? '' }); }
      case 'A05': { const l = await link('sa_hinh'), cu = items.find((i: any) => i.row?.loai === 'cam_ung'); return base('moi_cam_ung', { gio_da_hoc: cu ? Math.round(cu.value * 100) / 100 : 0, gio_can: cu ? Number(cu.row.so_luong) : 0, link: l?.url ?? '', han_link: l?.han ?? '' }); }
      case 'A06': { const l = await link('duong_truong'); return base('moi_dat', { ...this.api.datStats(items), link: l?.url ?? '', han_link: l?.han ?? '' }); }
      case 'A07': case 'A08': { const tk = normalizeTkConfig(await this.settings.get('n8n_tk_treo_gio', null)); return base('hoi_tk_treo_gio', { ...tkLinkData(tk, normalizeSchools(await this.settings.get(SCHOOLS_KEY, null)), await truongCuaKhoa(this.prisma, st.classId), d), ten_dang_nhap: tk.cheTenDangNhap ? cccdCuoi(st.cccd) : st.cccd ?? '', tai_khoan: taiKhoanCccd(st.cccd), cccd_4_so_cuoi: cccdCuoi(st.cccd), mat_khau: tk.matKhau, tra_loi_truoc: ma === 'A08' ? 'chua_co' : '', ...(ma === 'A08' ? { hoi_lai: true } : {}) }, ma === 'A08' ? 2 : 1); }
      case 'A09': return base('hoi_treo_gio', { ngay_xong_san_tho: addDays(today, -15), ngay_ly_thuyet_dau: theoryStart(d) ?? addDays(today, -40), hoc_san_tho: true });
      case 'A10': return base('hoi_treo_gio', { ngay_xong_san_tho: null, ngay_ly_thuyet_dau: theoryStart(d) ?? addDays(today, -40), hoc_san_tho: false });
      case 'A11': return notice([{ type: 'schedule', title: PROGRESS_ALERT_TITLE, message: `Anh/chị đã vắng 1 buổi học gần đây. Còn thiếu: ${thieu.join('; ') || 'Thực hành sân thô: 0/2'}. Vui lòng sắp xếp học bù.`, at, key: 'thu-a11', tinh_trang: 'vang_buoi', con_thieu: thieu } as any]);
      case 'A12': return notice([{ type: 'schedule', title: PROGRESS_ALERT_TITLE, message: `Tiến độ học của anh/chị đang chậm so với lịch. Còn thiếu: ${thieu.join('; ') || 'Thực hành DAT: 0/20 giờ'}. Vui lòng đăng ký học thêm.`, at, key: 'thu-a12', tinh_trang: 'cham_tien_do', con_thieu: thieu } as any]);
      case 'A13': {
        const up = (await this.upcoming(st)).find((x) => x.loai !== 'lt_online' && x.loai !== 'lt_truc_tiep') ?? null, ngay = up ? dbToDate(up.s.date) : addDays(today, 1);
        const msg = up ? `Lịch chính thức: ${TEN_LOAI[up.loai]} ${dmy(ngay)} · ${up.s.startTime}–${up.s.endTime}${up.s.teacher ? ' · GV ' + up.s.teacher.fullName : ''}` : `Lịch chính thức: Thực hành đường trường (DAT) ${dmy(ngay)} · 07:00–08:00 · GV (mẫu)`;
        return notice([{ type: 'schedule', title: 'Giờ học đã được xếp', message: msg, at, key: 'thu-a13', ma_buoi: up ? up.ma_buoi : buoiCode('dat', hv, ngay, '07:00') } as any]);
      }
      case 'A14': {
        const a = await this.prisma.payment.aggregate({ where: { studentId: st.id }, _sum: { amount: true }, _count: { _all: true } });
        const paid = paidAmount(d.openingPaid, Number(a._sum.amount ?? 0), a._count._all, d.paidLegacy), no = Math.max(0, Number(st.tuitionTotal) - paid);
        return notice([{ type: 'installment', title: 'Nhắc hạn đóng học phí', message: `Học phí còn phải đóng: ${no.toLocaleString('vi-VN')} đồng. Anh/chị vui lòng đóng đúng hạn.`, at, key: 'thu-a14' }]);
      }
      case 'A15': { const t = await this.extra.boSung(st.id).catch(() => [] as string[]); return base('bo_sung_ho_so', { giay_to_thieu: t.length ? t : ['Ảnh 3×4', 'Giấy khám sức khỏe'] }); }
      case 'A16': return base('kham_suc_khoe_het_han', { han: /^\d{4}-\d{2}-\d{2}$/.test(String(d.gks_han ?? '')) ? d.gks_han : addDays(today, 20) });
      case 'A17': return base('du_dieu_kien_thi', { buoc_tiep_theo: 'Trung tâm sẽ xếp lịch thi và báo lại cho bạn.' });
      case 'A18': {
        const ex = (await this.prisma.examSession.findMany({ where: { examDate: { gte: dateToDb(today) } }, orderBy: { examDate: 'asc' } })).find((e) => ((e.data as any)?.hoc_vien_ids ?? []).includes(st.id));
        const ed: any = ex?.data ?? {};
        return base('bao_lich_thi', ex ? { loai_thi: ed.loai_thi === 'tot_nghiep' ? 'tot_nghiep' : 'sat_hach', ngay: dbToDate(ex.examDate), gio: ed.gio ?? '', dia_diem: ex.location ?? '', diem_don: ed.diem_don ?? '', giay_to_mang_theo: ed.giay_to_mang_theo?.length ? ed.giay_to_mang_theo : GIAY_TO_THI_MAC_DINH } : { loai_thi: 'sat_hach', ngay: addDays(today, 7), gio: '07:30', dia_diem: 'Trung tâm sát hạch (mẫu)', diem_don: 'Văn phòng trung tâm', giay_to_mang_theo: GIAY_TO_THI_MAC_DINH });
      }
      case 'A19': return base('ket_qua_thi', { loai_thi: 'sat_hach', lan_thi: 1, ket_qua: 'dat', noi_dung_rot: [], huong_dan_thi_lai: '' });
      case 'A20': return base('ket_qua_thi', { loai_thi: 'sat_hach', lan_thi: 1, ket_qua: 'khong_dat', noi_dung_rot: ['Sa hình'], huong_dan_thi_lai: 'Liên hệ trung tâm để đăng ký thi lại phần chưa đạt.' });
      case 'A21': { const b: any = d.bang ?? {}; return base('nhan_bang', { ngay_nhan_tu: b.nhanTu || addDays(today, 3), dia_diem: b.diaDiem || 'Văn phòng trung tâm', giay_to_mang_theo: Array.isArray(b.giayTo) && b.giayTo.length ? b.giayTo : GIAY_TO_BANG_MAC_DINH }); }
      case 'A22': return base('het_han_giay_to', { giay_to: 'Giấy khám sức khỏe', han: addDays(today, 20) }, 1, 'nhom');
      case 'A23': { const pa: any = (await this.jobs.scheduleConfig()).progressAlert ?? {}; const v = base('canh_bao_tien_do', { che_do: 'tong', nhom: pa.zaloNhom ?? '', so_hoc_vien: 1, tin_nhan: `(THỬ) Học viên chậm tiến độ (1)\n- ${name} (${st.profileCode ?? hv}): ${thieu[0] ?? 'Thực hành DAT: 0/20 giờ'}`, cac_tin: [{ nguoi_phu_trach: 'Nhóm nhân viên', tieu_de: 'Học viên chậm tiến độ (1)', noi_dung: name }] }, 1, 'nhom'); v.hv_id = ''; v.ho_ten = 'Nhóm nhân viên'; v.sdt = ''; v.zalo_id = ''; return v; }
    }
    throw new BadRequestException('Mã tình huống không hợp lệ.');
  }

  private async buoiHoc(st: any, ma: string) {
    const rules = await this.rules(), hv = hvIdOf(st.id), z = await this.zaloOf(st.id), today = nowVN().date, tomorrow = addDays(today, 1), cfg = await this.theory.config();
    const course = st.courseId ? await this.prisma.course.findUnique({ where: { id: st.courseId }, select: { title: true } }) : null, up = await this.upcoming(st);
    const when = (ngay: string) => (ngay === today ? 'hôm nay' : ngay === tomorrow ? 'ngày mai' : 'ngày ' + dmy(ngay));
    const row = async (loai: BuoiLoai) => {
      const real = loai === 'thi' ? null : up.find((x) => x.loai === loai);
      if (loai === 'thi') {
        const ex = (await this.prisma.examSession.findMany({ where: { examDate: { gte: dateToDb(today) } }, orderBy: { examDate: 'asc' } })).find((e) => ((e.data as any)?.hoc_vien_ids ?? []).includes(st.id)), ed: any = ex?.data ?? {};
        const ngay = ex ? dbToDate(ex.examDate) : tomorrow, gio = ex ? String(ed.gio ?? '') : '07:30', diaDiem = ex ? String(ed.diem_don || ex.location || '') : 'Trung tâm sát hạch (mẫu)', giayTo = ed.giay_to_mang_theo?.length ? ed.giay_to_mang_theo : GIAY_TO_THI_MAC_DINH;
        const du = { ngay, loai: 'thi' as const, bat_dau: gio, ket_thuc: '', dia_diem: diaDiem, giao_vien: '', xe: '', link_hoc: '' };
        return { ma_buoi: buoiCode('thi', hv, ngay, gio || '00:00'), hv_id: hv, ho_ten: st.fullName, sdt: st.phone ?? '', zalo_id: z?.following ? z.userId : '', hang: hangLabel(st.licenseClass, course?.title), loai: 'thi', loai_thi: ed.loai_thi === 'tot_nghiep' ? 'tot_nghiep' : 'sat_hach', bat_dau: gio, ket_thuc: '', dia_diem: diaDiem, link_hoc: '', giao_vien: '', xe: '', link_xac_nhan: '', giay_to_mang_theo: giayTo, tin_nhan: buoiText(st.fullName, when(ngay), du) + `\nGiấy tờ mang theo: ${giayTo.join(', ')}`, da_nhac_qua_app: false, ho_so_thu: true, buoi_mau: !ex };
      }
      const s: any = real?.s, ngay = s ? dbToDate(s.date) : tomorrow, theory = loai === 'lt_online' || loai === 'lt_truc_tiep';
      const sample = { start: theory ? '19:00' : loai === 'dat' ? '13:00' : '07:30', end: theory ? '21:00' : loai === 'dat' ? '17:00' : '09:00' };
      const pick = s?.pickups?.find((p: any) => p.studentId === st.id)?.address;
      const diaDiem = loai === 'lt_online' ? '' : loai === 'dat' ? String(pick || s?.location || s?.class?.location || 'Văn phòng trung tâm') : String(s?.location || (theory ? cfg.offline.place : '') || s?.class?.location || 'Sân tập trung tâm');
      const du = { ngay, loai, bat_dau: s?.startTime ?? sample.start, ket_thuc: s?.endTime ?? sample.end, dia_diem: diaDiem, link_hoc: loai === 'lt_online' ? String((s?.data as any)?.joinUrl || cfg.online.joinUrl || '') : '', giao_vien: s?.teacher?.fullName ?? (theory ? '' : 'Giáo viên (mẫu)'), xe: s?.vehicle?.plateNumber ?? (loai === 'dat' || loai === 'san_tho' || loai === 'sa_hinh' ? 'Xe (mẫu)' : ''), link_xac_nhan: theory ? await this.theory.confirmUrl(st.id).catch(() => '') : '' };
      return { ma_buoi: buoiCode(loai, hv, ngay, du.bat_dau), hv_id: hv, ho_ten: st.fullName, sdt: st.phone ?? '', zalo_id: z?.following ? z.userId : '', hang: hangLabel(st.licenseClass, course?.title), loai, bat_dau: du.bat_dau, ket_thuc: du.ket_thuc, dia_diem: du.dia_diem, link_hoc: du.link_hoc, giao_vien: du.giao_vien, xe: du.xe, link_xac_nhan: du.link_xac_nhan, tin_nhan: buoiText(st.fullName, when(ngay), du), da_nhac_qua_app: false, ho_so_thu: true, buoi_mau: !s };
    };
    const map: Record<string, BuoiLoai[]> = { B01: ['lt_online'], B02: ['lt_truc_tiep'], B03: ['san_tho'], B04: ['sa_hinh'], B05: ['cam_ung'], B06: ['dat'], B07: ['thi'], B08: ['lt_online', 'dat'] };
    const loais = map[ma]; if (!loais) throw new BadRequestException('Mã tình huống không hợp lệ.');
    const buoi = []; for (const l of loais) buoi.push(await row(l));
    if (ma === 'B08') for (const b of buoi) { b.tin_nhan = buoiText(st.fullName, 'ngày mai', { ngay: tomorrow, loai: b.loai, bat_dau: b.bat_dau, ket_thuc: b.ket_thuc, dia_diem: b.dia_diem, link_hoc: b.link_hoc, giao_vien: b.giao_vien, xe: b.xe, link_xac_nhan: b.link_xac_nhan } as any); }
    return { ngay: buoi[0]?.ma_buoi ? (ma === 'B08' ? tomorrow : (buoi[0] as any).ma_buoi.split('-')[2].replace(/(\d{4})(\d{2})(\d{2})/, '$1-$2-$3')) : tomorrow, kenh_gui: rules.kenhGui.nhac_buoi_hoc, buoi };
  }

  private async xacNhan(st: any, ma: string) {
    const rules = await this.rules(), hv = hvIdOf(st.id), z = await this.zaloOf(st.id), today = nowVN().date, sfx = Date.now().toString(36).slice(-5);
    const up = (await this.upcoming(st)).find((x) => ['san_tho', 'dat', 'sa_hinh', 'cam_ung'].includes(x.loai)) ?? null;
    const sample = (date: string, start: string, end: string): SessSnap => ({ date, start, end, type: 'Thực hành', category: 'duong_truong', classId: null, teacherId: null, vehicleId: null, location: 'Văn phòng trung tâm', online: false });
    const moi = up ? snapOf(up.s) : sample(addDays(today, 3), '13:00', '17:00'), cu = sample(addDays(today, 2), '07:00', '08:00');
    const obj = async (s: SessSnap) => {
      const loai = buoiLoai({ type: s.type, category: s.category, classId: s.classId }, s.online) ?? 'dat';
      const [t, v] = await Promise.all([s.teacherId ? this.prisma.staff.findUnique({ where: { id: s.teacherId }, select: { fullName: true } }) : null, s.vehicleId ? this.prisma.vehicle.findUnique({ where: { id: s.vehicleId }, select: { plateNumber: true } }) : null]);
      return { ma_buoi: buoiCode(loai, hv, s.date, s.start), loai, ten_loai: TEN_LOAI[loai] ?? loai, ngay: s.date, bat_dau: s.start, ket_thuc: s.end, dia_diem: s.location, giao_vien: t?.fullName ?? 'Giáo viên (mẫu)', xe: v?.plateNumber ?? 'Xe (mẫu)' };
    };
    const cfg: Record<string, { su: 'dang_ky' | 'doi' | 'huy'; nguon: 'link' | 'zalo' | 'nhan_vien' }> = { C01: { su: 'dang_ky', nguon: 'link' }, C02: { su: 'doi', nguon: 'link' }, C03: { su: 'huy', nguon: 'nhan_vien' }, C04: { su: 'huy', nguon: 'zalo' } };
    const c = cfg[ma]; if (!c) throw new BadRequestException('Mã tình huống không hợp lệ.');
    const bMoi = c.su !== 'huy' ? await obj(moi) : null, bCu = c.su === 'doi' ? await obj(cu) : c.su === 'huy' ? await obj(moi) : null, maBuoi = (c.su === 'huy' ? bCu! : bMoi!).ma_buoi;
    return { request_id: `xn-${c.su}-${hv}-${maBuoi}-${sfx}`, ma_viec: `xac_nhan_lich:${hv}:${c.su}-${maBuoi}-${sfx}`, loai: 'xac_nhan_lich', su_kien: c.su, nguon: c.nguon, kenh_gui: rules.kenhGui.xac_nhan_lich ?? 'chi_oa_bo_qua', hv_id: hv, ho_ten: st.fullName, hang: hangLabel(st.licenseClass, undefined), sdt: st.phone ?? '', zalo_id: z?.following ? z.userId : '', ho_so_thu: true, ...(bMoi ? { buoi_moi: bMoi } : {}), ...(bCu ? { buoi_cu: bCu } : {}) };
  }

  private nut(hv: string, ma: string, maBuoi: string) {
    const m: Record<string, string> = { D01: `#LH LT ONLINE ${hv}`, D02: `#LH LT TRUCTIEP ${hv}`, D03: `#LH LT ONLINE ${hv}`, D04: `#LH TK DACO ${hv}`, D05: `#LH TK CHUACO ${hv}`, D06: `#LH TG XONG ${hv}`, D07: `#LH TG HOTRO ${hv}`, D10: `#LH HUY ${'dat-' + hv + '-20000101-0000'} ${hv}` };
    if (ma === 'D08' || ma === 'D09') { if (!/^(lt|st|dat|sh|cu|thi)-[0-9a-z]{1,10}-\d{8}-\d{4}$/.test(maBuoi)) throw new BadRequestException('Chọn một buổi thật trong danh sách.'); return `#LH ${ma === 'D08' ? 'HUY' : 'DOI'} ${maBuoi} ${hv}`; }
    if (!m[ma]) throw new BadRequestException('Mã tình huống không hợp lệ.');
    return m[ma];
  }

  /** Xem trước hoặc gửi thử một tình huống: dựng dữ liệu, gọi webhook n8n (30 giây), ghi nhật ký. */
  async send(u: AuthUser, b: any) {
    this.guard(u);
    const st = await this.student(b?.hv_id), hv = hvIdOf(st.id), ma = String(b?.ma ?? '').toUpperCase(), tinh = TINH_HUONG.find((t) => t.ma === ma);
    if (!tinh) throw new BadRequestException('Mã tình huống không hợp lệ.');
    const xemTruoc = b?.xem_truoc === true, kenhEp = ['chi_oa', 'nhom'].includes(String(b?.kenh_ep)) ? String(b.kenh_ep) : '';
    if (tinh.doi_du_lieu && !xemTruoc && b?.xac_nhan_doi_du_lieu !== true) throw new BadRequestException('Tình huống này đổi dữ liệu thật của hồ sơ thử: cần xác nhận trước khi gửi.');
    const z = await this.zaloOf(st.id);
    const payload: Record<string, unknown> = { request_id: `thu-${hv}-${ma}-${Date.now()}`, ma_tinh_huong: ma, hv_id: hv, zalo_id: z?.following ? z.userId : '', nhom: tinh.nhom, xem_truoc: xemTruoc, kenh_ep: kenhEp };
    if (tinh.nhom === 'viec') payload.viec = await this.viec(st, ma);
    else if (tinh.nhom === 'buoi_hoc') payload.buoi_hoc = await this.buoiHoc(st, ma);
    else if (tinh.nhom === 'xac_nhan') payload.xac_nhan = await this.xacNhan(st, ma);
    else if (tinh.nhom === 'nut') payload.nut = this.nut(hv, ma, String(b?.ma_buoi ?? ''));
    else { const text = String(b?.tin ?? tinh.tin_mau ?? '').trim().slice(0, 1000); if (!text) throw new BadRequestException('Nhập nội dung tin nhắn.'); payload.tin = text; }
    const url = (await this.rules()).guiThuWebhook, key = await this.hook.keyForSend();
    let http = 0, phanHoi: any = null, loi = '';
    if (!url) loi = 'Chưa nhập địa chỉ webhook trang thử tin.';
    else if (!key) loi = 'Chưa nhập khóa n8n ở "Kết nối n8n".';
    else {
      try {
        const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-schedule-key': key }, body: JSON.stringify(payload), signal: AbortSignal.timeout(Number(process.env.N8N_GUI_THU_TIMEOUT_MS) || 30_000), redirect: 'error' });
        http = r.status; const text = await r.text(); try { phanHoi = JSON.parse(text); } catch { phanHoi = { raw: text.slice(0, 2000) }; }
        if (!r.ok) loi = String(phanHoi?.loi || `n8n trả HTTP ${r.status}`);
      } catch (e: any) { loi = e?.name === 'TimeoutError' ? 'n8n không trả lời trong 30 giây.' : String(e?.message ?? e).slice(0, 200); }
    }
    const ok = !loi && phanHoi?.ok !== false;
    await this.audit.log(u, xemTruoc ? 'xem_truoc' : 'gui_thu', 'thu-tin-zalo', st.id, `${ma} · ${hv} · ${xemTruoc ? 'xem trước' : 'gửi thử'}${kenhEp ? ' · ép ' + kenhEp : ''} · ${ok ? 'ok' : 'lỗi'}${phanHoi?.kenh ? ' · kênh ' + phanHoi.kenh : ''}${loi ? ' · ' + loi : ''}`.slice(0, 255)).catch(() => undefined);
    return { ok, http, loi, phan_hoi: phanHoi, du_lieu_gui: payload };
  }
}

function theoryStart(d: any): string | null { const s = String(d?.theory?.startDate ?? ''); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null; }

@Controller('n8n-gui-thu')
export class N8nGuiThuController {
  constructor(private s: N8nGuiThuService) {}
  @AdminOnly() @Get() card(@CurrentUser() u: AuthUser, @Query('hv_id') hv: string) { return this.s.card(u, hv); }
  @AdminOnly() @Post() send(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.send(u, b); }
}
