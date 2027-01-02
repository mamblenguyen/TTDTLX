import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, Injectable, NotFoundException, Param, ParseIntPipe, Post, Put } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CurrentUser, OfficeOnly } from '../auth/decorators';
import { AuthUser, isAdmin, isOffice } from '../auth/access';
import { AuditService } from '../common/audit.service';
import { ScopeService } from '../common/scope.service';
import { TestEnvService } from '../common/test-env.service';
import { ACTIVE_FOR_TRAINING, INACTIVE_STATUSES } from '../common/constants';
import { addDays, isDate, nowVN } from '../common/time';
import { hvIdOf } from '../common/n8n-api';
import { HO_SO_MOI_JOB, LOAI_BAT_LABEL, N8nRules, boQuaText, ngayHopLe } from '../common/n8n-jobs';
import { KHONG_HANG_A, dauNgayVN, laHangA, nhapTuNgay } from '../common/pham-vi-gui';
import { TamDungTin, tamDungCua } from '../common/tam-dung-tin';
import { GiaiIn, dmy, giaiThichTatCa } from '../common/giai-thich-tin';
import { DUONG_O, MA_O, NguCanh, batTatDuoc, chiQuanTriO, dieuKienChung, donViO, duocChinhTin, nhanO, nhomTin, oChinh } from '../common/dieu-kien-tin';
import { cauLoi, loiMocNhac } from '../common/moc-nhac';
import { TheoryService } from '../sessions/theory.service';
import { PracticeService } from '../sessions/practice.service';
import { JobsService } from '../jobs/jobs.service';
import { N8nApiService } from './n8n-api.service';

/** Giờ n8n lấy việc: tin mời / nhắc 8h05 sáng, nhắc buổi học 19h. */
const GIO_SANG = 8 * 60 + 5, GIO_TOI = 19 * 60;
const TEN_NGAN: Record<string, string> = { thong_bao: 'Học phí / thông báo khác', nhac_buoi_hoc: 'Nhắc buổi học', ho_so_moi: 'Tin chào học viên mới', xac_nhan_lich: 'Báo thay đổi lịch học', ghep_ruoc: 'Báo xe rước', kham_suc_khoe_het_han: 'Nhắc giấy khám sức khỏe', thong_bao_khoa: 'Tin khai giảng', moi_san_tho_hoac_dat: 'Mời học thêm sân thô hoặc đăng ký DAT', moi_sa_hinh: 'Mời đăng ký sa hình', moi_cam_ung: 'Mời học cảm ứng sa hình', hoi_treo_gio: 'Hỏi đã học đủ 120 giờ online chưa', hoi_tk_treo_gio: 'Hỏi đã có tài khoản học online chưa' };
const tenTin = (k: string) => TEN_NGAN[k] ?? LOAI_BAT_LABEL[k] ?? k;
const gioVN = (d: Date) => { const s = new Date(d.getTime() + 7 * 3600e3).toISOString(); return `${s.slice(11, 16)} ${dmy(s.slice(0, 10))}`; };
const dataOf = (s: any): Record<string, any> => (s?.data && typeof s.data === 'object' ? s.data : {});

/** Khung "Tin Zalo" trong hồ sơ học viên: sắp gửi gì, đã gửi gì, vì sao chưa gửi, và nút tạm dừng. Chỉ đọc (trừ tạm dừng). */
/** Lý do không gửi được, viết cho nhân viên đọc trong hồ sơ học viên (không dùng chữ OA, ZBS, n8n). */
const LY_DO_DE: Record<string, string> = { khong_quan_tam_oa: 'học viên chưa quan tâm Zalo của trung tâm', tat_trong_n8n: 'loại tin này đang tắt ở hệ thống gửi tin' };
export const lyDoDe = (error: string) => LY_DO_DE[error.split(':')[0]] ?? boQuaText(error).replace('Gửi ZBS lỗi', 'Tin trả phí bị lỗi').replace(/^./, (c) => c.toLowerCase());

@Injectable()
export class TinHocVienService {
  constructor(private prisma: PrismaService, private api: N8nApiService, private testEnv: TestEnvService, private scope: ScopeService, private audit: AuditService) {}

  private async hocVien(u: AuthUser, id: number) {
    const s = await this.prisma.student.findUnique({ where: { id }, select: { id: true, fullName: true, phone: true, licenseClass: true, classId: true, status: true, createdAt: true, data: true } });
    if (!s || !(await this.scope.canSeeStudent(u, s))) throw new NotFoundException('Không tìm thấy học viên.');
    return s;
  }

  async xem(u: AuthUser, id: number) {
    const s = await this.hocVien(u, id), now = nowVN(), rules = await this.api.rules(), env = await this.testEnv.get(), dung = tamDungCua(s.data, now.date);
    const coOa = (await this.prisma.zaloContact.count({ where: { studentId: id, following: true } })) > 0, [logs, choTay] = await Promise.all([
      this.prisma.n8nJob.findMany({ where: { studentId: id }, orderBy: [{ sentAt: 'desc' }, { id: 'desc' }], take: 40 }), this.prisma.zaloTask.count({ where: { studentId: id, status: 'pending' } })]);
    // Lý do chung khiến hệ thống không tự gửi gì cho học viên này
    const chan = laHangA(s.licenseClass) ? 'Hạng A, A1: hệ thống không gửi tin Zalo.' : INACTIVE_STATUSES.includes(s.status) ? `Hồ sơ đang ở trạng thái "${s.status}" nên không nhận tin.`
      : env.enabled ? ((await this.testEnv.blocks(id)) ? 'Hệ thống đang chạy thử, chỉ gửi cho hồ sơ thử.' : '')
        : !nhapTuNgay(rules.chiGuiTuNgay, s.createdAt) ? `Hồ sơ tạo trước ngày ${dmy(rules.chiGuiTuNgay)} nên không nhận tin tự động. Nhân viên tự báo cho học viên.` : '';
    const guiDuoc = !chan && !dung, ngaySang = now.minutes < GIO_SANG ? now.date : addDays(now.date, 1), ngayToi = now.minutes < GIO_TOI ? now.date : addDays(now.date, 1);
    const luc = (ngay: string, gio: string) => `${gio} ${ngay === now.date ? 'hôm nay' : 'ngày mai'} (${dmy(ngay)})`;
    const sap: { ten: string; luc: string; ghi_chu: string }[] = []; let loai: { ma: string; ten: string; tt: string; ly_do: string }[] = [];
    if (guiDuoc) {
      const xemMot = { chi: [id] }, giai = new Map<number, GiaiIn>(), nhacNgay = addDays(ngayToi, await this.api.nhacTruoc());
      const [j, buoi] = await Promise.all([this.api.pendingJobs(ngaySang, true, false, xemMot), this.api.buoiHoc(nhacNgay, true)]);
      await this.api.pendingJobs(ngaySang, true, false, { ...xemMot, giai });
      const viec = j.viec as any[], giu = ((j as any).giu ?? []) as any[], hv = hvIdOf(id);
      const tenViec = (v: any) => (v.loai === 'thong_bao' && Array.isArray(v.du_lieu?.cac_tin) && v.du_lieu.cac_tin.length ? [...new Set(v.du_lieu.cac_tin.map((x: any) => String(x.tieu_de)))].join('; ') : tenTin(v.loai));
      for (const v of viec) sap.push({ ten: tenViec(v), luc: luc(ngaySang, '8h05'), ghi_chu: '' });
      for (const r of (buoi.buoi as any[]).filter((x) => x.hv_id === hv)) sap.push({ ten: 'Nhắc buổi học', luc: luc(ngayToi, '19h'), ghi_chu: `Buổi ${r.bat_dau || ''} ngày ${dmy(nhacNgay)}` });
      const x = giai.get(id), dangGui = new Set(viec.map((v) => v.loai)), dangGiu = new Set(giu.map((v) => v.loai));
      if (x) loai = giaiThichTatCa(x, ngaySang, rules, (k) => (k === 'moi_san_tho_hoac_dat' ? !!x.hoacDatBat : rules.loaiBat[k] !== false)).map((g) => ({ ma: g.ma, ten: tenTin(g.ma), tt: dangGui.has(g.ma) ? 'se_gui' : g.tt,
        ly_do: dangGui.has(g.ma) ? `Sẽ gửi lúc ${luc(ngaySang, '8h05')}.` : dangGiu.has(g.ma) ? 'Đủ điều kiện, đang chờ gửi tin chào trước.' : g.tt === 'du' ? 'Đủ điều kiện, đang chờ lượt: mỗi sáng chỉ gửi một tin mời hoặc nhắc.' : g.ly_do }));
    }
    // Đã gửi: tin chào kèm mời lý thuyết được ghi hai dòng cùng giờ, chỉ hiện một
    const chao = new Set(logs.filter((l) => l.kind === HO_SO_MOI_JOB && l.ok).map((l) => l.sentAt.getTime()));
    const da = logs.filter((l) => !(l.kind === 'moi_ly_thuyet' && l.ok && /:1$/.test(l.jobCode) && chao.has(l.sentAt.getTime()))).slice(0, 15).map((l) => ({ ten: tenTin(l.kind), luc: gioVN(l.sentAt), ...(l.channel === 'bo_qua' ? { kq: 'khong_gui', cau: `Không gửi được: ${lyDoDe(l.error)}` } : !l.ok ? { kq: 'loi', cau: `Gửi lỗi${l.error ? ': ' + l.error : ''}` } : l.channel === 'oa' ? { kq: 'da_gui', cau: 'Đã gửi qua Zalo của trung tâm' } : l.channel === 'zbs' ? { kq: 'da_gui', cau: 'Đã gửi qua Zalo theo số điện thoại' } : { kq: 'gui_tay', cau: 'Chuyển cho nhân viên gửi tay' }) }));
    const luuY = !guiDuoc ? '' : !s.phone && !coOa ? 'Hồ sơ chưa có số điện thoại và học viên chưa quan tâm Zalo của trung tâm nên không tin nào gửi tới được. Hãy bổ sung số điện thoại.' : !coOa ? 'Học viên chưa quan tâm Zalo của trung tâm nên có tin sẽ không tới. Hãy nhắc học viên bấm "Quan tâm".' : '';
    return { id, ten: s.fullName, trang_thai: s.status, gui_duoc: guiDuoc, ly_do_chung: chan, tam_dung: dung ? { den: dung.den, ly_do: dung.lyDo, nguoi: dung.nguoi, luc: dung.luc ? gioVN(new Date(dung.luc)) : '' } : null, luu_y: luuY, cho_nhan_vien: choTay, sap_gui: sap, loai, da_gui: da,
      cho_vao_hoc: !ACTIVE_FOR_TRAINING.includes(s.status) && !INACTIVE_STATUSES.includes(s.status) && ['Mới tiếp nhận', 'Chờ bổ sung', 'Đã duyệt hồ sơ'].includes(s.status) };
  }

  /** Tạm dừng (den trống = đến khi bật lại) hoặc bật lại tin Zalo tự động của một học viên. */
  async tamDung(u: AuthUser, id: number, b: any) {
    const s = await this.hocVien(u, id), today = nowVN().date, d = { ...dataOf(s) }, dang = tamDungCua(s.data, today);
    if (b?.bat === true || b?.bat === 'true') {
      if (d.tamDungTin === undefined) return { ok: true, message: `Tin Zalo của ${s.fullName} đang bật.` };
      delete d.tamDungTin;
      await this.prisma.student.update({ where: { id }, data: { data: d } });
      await this.audit.log(u, 'update', 'hoc-vien', id, 'Bật lại tin Zalo tự động').catch(() => undefined);
      return { ok: true, message: `Đã bật lại tin Zalo cho ${s.fullName}. Các tin đủ điều kiện sẽ gửi từ lượt tới, không gửi bù tin cũ.` };
    }
    const den = String(b?.den ?? '').trim(), lyDo = String(b?.lyDo ?? '').trim().slice(0, 200);
    if (den && !isDate(den)) throw new BadRequestException({ message: 'Ngày không hợp lệ. Chọn lại ngày trên lịch.', loi: { den: 'Ngày không hợp lệ. Chọn lại ngày trên lịch.' } });
    if (den && den < today) throw new BadRequestException({ message: 'Ngày dừng phải từ hôm nay trở đi.', loi: { den: 'Chọn ngày từ hôm nay trở đi.' } });
    const moi: TamDungTin = { den, lyDo, nguoi: u.name, luc: new Date().toISOString() };
    await this.prisma.student.update({ where: { id }, data: { data: { ...d, tamDungTin: moi } as any } });
    await this.audit.log(u, 'update', 'hoc-vien', id, `${dang ? 'Đổi hạn tạm dừng' : 'Tạm dừng'} tin Zalo tự động ${den ? 'đến hết ' + dmy(den) : 'đến khi bật lại'}${lyDo ? ': ' + lyDo : ''}`.slice(0, 255)).catch(() => undefined);
    return { ok: true, message: `Đã tạm dừng tin Zalo của ${s.fullName} ${den ? `đến hết ngày ${dmy(den)}` : 'cho đến khi bật lại'}. Trong thời gian này nhân viên tự báo lịch học cho học viên.` };
  }

  async dangDung(u: AuthUser) {
    const today = nowVN().date, rows = await this.prisma.student.findMany({ where: { status: { notIn: ['Lưu trữ'] } }, select: { id: true, fullName: true, profileCode: true, phone: true, classId: true, status: true, data: true }, orderBy: { id: 'desc' } }), out: any[] = [];
    for (const s of rows) { const t = tamDungCua(s.data, today); if (t && (await this.scope.canSeeStudent(u, s))) out.push({ id: s.id, ten: s.fullName, ma: s.profileCode ?? '', sdt: s.phone ?? '', trang_thai: s.status, den: t.den, ly_do: t.lyDo, nguoi: t.nguoi, luc: t.luc ? gioVN(new Date(t.luc)) : '' }); }
    return { items: out };
  }
}

/** Trang "Tin Zalo tự động": xem điều kiện gửi bằng câu thường ngày; người được cấp quyền bật tắt loại tin và đổi số ngày. */
@Injectable()
export class DieuKienTinService {
  constructor(private prisma: PrismaService, private api: N8nApiService, private theory: TheoryService, private practice: PracticeService, private jobs: JobsService, private audit: AuditService) {}

  private async nguCanh(): Promise<NguCanh> {
    const [rules, th, pr, lich, tk] = await Promise.all([this.api.rules(), this.theory.config(), this.practice.config(), this.jobs.scheduleConfig(), this.api.tkConfig()]);
    return { rules, sanThoSau: th.earlyAfterDays, soBuoiLt: th.sessions, hangLt: th.enabled ? th.licenses : [], nhacTruoc: lich.classReminder.daysBefore, tuan: { san_tho: pr.tuanSanTho, dat: pr.tuanDat, sa_hinh: pr.tuanSaHinh }, datCanXongSanTho: pr.datCanXongSanTho, lich, hoiTk: tk.enabled };
  }

  async xem(u: AuthUser) {
    const c = await this.nguCanh(), sua = duocChinhTin(u), ad = isAdmin(u);
    return { duoc_sua: sua, la_quan_tri: ad, chung: dieuKienChung(c), nhom: nhomTin(c).map((g) => ({ ...g, tin: g.tin.map((t) => ({ ...t, bat_tat: sua && batTatDuoc(t.ma) })) })),
      o: Object.fromEntries(MA_O.map((k) => { const x = oChinh(k, c); return [k, { ...x, sua: sua && (!x.quanTri || ad) }]; })) };
  }

  /** Số hồ sơ đang trong diện nhận tin nếu đặt ngày này (để hỏi lại trước khi lưu). */
  async tacDong(u: AuthUser, ngayIn: unknown) {
    if (!duocChinhTin(u)) throw new ForbiddenException('Bạn chưa được cấp quyền chỉnh điều kiện gửi tin.');
    const ngay = String(ngayIn ?? '').trim(); if (ngay && !ngayHopLe(ngay)) throw new BadRequestException({ message: 'Ngày không hợp lệ.', loi: { chiGuiTuNgay: 'Ngày không hợp lệ. Chọn lại ngày trên lịch.' } });
    const dem = (tu: string) => this.prisma.student.count({ where: { status: { in: ['Mới tiếp nhận', 'Chờ bổ sung', 'Đã duyệt hồ sơ', ...ACTIVE_FOR_TRAINING] }, ...KHONG_HANG_A, ...(tu ? { createdAt: { gte: dauNgayVN(tu) } } : {}) } });
    const [hien, moi] = await Promise.all([dem((await this.api.rules()).chiGuiTuNgay), dem(ngay)]);
    return { hien_tai: hien, sau_khi_doi: moi };
  }

  /** Lưu CÁC MỤC gửi lên (`o`: mã ô → giá trị, `bat`: loại tin → bật/tắt); mục khác giữ nguyên. Sai ô nào báo đúng ô đó và không lưu gì. */
  async luu(u: AuthUser, body: any) {
    if (!duocChinhTin(u)) throw new ForbiddenException('Bạn chưa được cấp quyền chỉnh điều kiện gửi tin. Nhờ quản trị viên cấp quyền ở trang Nhân viên.');
    const o = body?.o && typeof body.o === 'object' ? (body.o as Record<string, unknown>) : {}, bat = body?.bat && typeof body.bat === 'object' ? (body.bat as Record<string, unknown>) : {};
    for (const k of Object.keys(o)) { if (!MA_O.includes(k)) throw new BadRequestException('Mục cần đổi không có trên trang này.'); if (chiQuanTriO(k) && !isAdmin(u)) throw new ForbiddenException(`Chỉ quản trị viên được đổi "${nhanO(k)}".`); }
    for (const [k, v] of Object.entries(bat)) if (!batTatDuoc(k) || typeof v !== 'boolean') throw new BadRequestException('Loại tin không bật tắt được ở trang này.');
    if (!Object.keys(o).length && !Object.keys(bat).length) throw new BadRequestException('Chưa có gì thay đổi.');
    const doi: any = {}; for (const [k, v] of Object.entries(o)) { if (k === 'chaoGiuNgay') doi.xacNhanLich = { chaoGiuNgay: v }; else doi[k] = v; }
    const loiGoc = loiMocNhac(doi), loi = Object.fromEntries(Object.entries(loiGoc).map(([k, e]) => [Object.keys(DUONG_O).find((x) => DUONG_O[x] === k) ?? k, e]));
    if (Object.keys(loi).length) throw new BadRequestException({ message: cauLoi(loiGoc), loi });
    const truoc = await this.nguCanh(), r: N8nRules = truoc.rules;
    // Ghi qua đúng một đường với Cài đặt: gửi đủ giá trị đang dùng, chỉ thay các mục vừa đổi
    await this.api.saveRules(u, { ...r, sanThoAfterTheoryDays: truoc.sanThoSau, nhacLichTruocNgay: truoc.nhacTruoc, ...doi, loaiBat: bat });
    const sau = await this.nguCanh(), doiGi = [
      ...Object.keys(o).filter((k) => String(oChinh(k, truoc).gia_tri) !== String(oChinh(k, sau).gia_tri)).map((k) => { const f = (x: unknown) => (k === 'chiGuiTuNgay' ? (x ? dmy(String(x)) : 'trống') : `${x} ${donViO(k)}`); return `${nhanO(k)}: ${f(oChinh(k, truoc).gia_tri)} → ${f(oChinh(k, sau).gia_tri)}`; }),
      ...Object.entries(bat).filter(([k, v]) => (r.loaiBat[k] !== false) !== v).map(([k, v]) => `${v ? 'Bật' : 'Tắt'} tin "${tenTin(k)}"`)];
    for (const x of doiGi) await this.audit.log(u, 'config', 'dieu-kien-tin', 0, x.slice(0, 255)).catch(() => undefined);
    return { ...(await this.xem(u)), message: doiGi.length ? `Đã lưu. ${doiGi.join('. ')}. Áp dụng từ lượt gửi tới.` : 'Không có gì thay đổi.' };
  }

  /** Các lần đổi gần nhất trên trang này. */
  async lichSu(u: AuthUser) {
    if (!isOffice(u)) throw new ForbiddenException('Không có quyền.');
    return { items: (await this.prisma.auditLog.findMany({ where: { moduleName: 'dieu-kien-tin' }, orderBy: { id: 'desc' }, take: 10 })).map((x) => ({ luc: gioVN(x.createdAt), nguoi: x.actorName ?? '', gi: x.entityTitle ?? '' })) };
  }
}

@Controller('tin-zalo')
export class TinZaloController {
  constructor(private hv: TinHocVienService, private dk: DieuKienTinService) {}
  @OfficeOnly() @Get('dieu-kien') async dieuKien(@CurrentUser() u: AuthUser) { return { ...(await this.dk.xem(u)), lich_su: (await this.dk.lichSu(u)).items }; }
  @OfficeOnly() @Put('dieu-kien') luu(@CurrentUser() u: AuthUser, @Body() b: any) { return this.dk.luu(u, b); }
  @OfficeOnly() @Post('tac-dong') @HttpCode(200) tacDong(@CurrentUser() u: AuthUser, @Body() b: any) { return this.dk.tacDong(u, b?.ngay); }
  @OfficeOnly() @Get('dang-tam-dung') dangDung(@CurrentUser() u: AuthUser) { return this.hv.dangDung(u); }
  @OfficeOnly() @Get('hoc-vien/:id') xem(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.hv.xem(u, id); }
  @OfficeOnly() @Post('hoc-vien/:id/tam-dung') @HttpCode(200) tamDung(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.hv.tamDung(u, id, b); }
}
