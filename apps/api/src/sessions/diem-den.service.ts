import { BadRequestException, Body, Controller, Get, Injectable, Logger, NotFoundException, OnApplicationBootstrap, Post } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../common/settings.service';
import { AuditService } from '../common/audit.service';
import { CurrentUser, OfficeOnly } from '../auth/decorators';
import { AuthUser } from '../auth/access';
import { withNamedLock } from '../common/lock';
import { kickSheetSync } from '../common/sheet-kick';
import { DoiDiemDen, GanKetQua, NOI_O_SELECT, ganDiemDen, ruocCfg } from '../common/diem-den';
import { TINH_KHAC, docTinhNoiO, noiOCua } from '../common/noi-o';
import { needsPickup, noPickup } from '../common/pickup';

export const GAN_LAI_KEY = 'diem_den_gan_lai';
/** Kết quả lượt gán lại điểm đến MỘT LẦN khi lên bản mới; `an` = nhân viên đã kiểm tra và ẩn khỏi trang Lịch. */
export interface GanLai { at: string; doi: DoiDiemDen[]; daGhepRuoc: number; an?: boolean }

/** Tỉnh nơi ở của học viên và điểm đến buổi DAT: trang "Học viên chưa xác nhận tỉnh nơi ở", gán lại một lần cho buổi đã đặt, danh sách buổi vừa đổi. */
@Injectable()
export class DiemDenService implements OnApplicationBootstrap {
  private log = new Logger('DiemDen');
  constructor(private prisma: PrismaService, private settings: SettingsService, private audit: AuditService) {}
  onApplicationBootstrap() {
    if (process.env.JOBS_DISABLED === '1' || process.env.NODE_ENV === 'test' || process.env.JEST_WORKER_ID) return;
    setTimeout(() => void this.ganLaiMotLan().catch((e) => this.log.error('Gán lại điểm đến DAT lỗi: ' + (e as Error).message)), 20_000);
  }

  /** Gán lại điểm đến cho các buổi DAT đã đặt trước bản này (đang Cần Thơ, chưa sửa tay). Chỉ chạy một lần; không báo học viên, thầy. */
  async ganLaiMotLan(): Promise<GanLai> {
    return withNamedLock(this.prisma, 'calendar-write', async (tx) => {
      const cu = await this.settings.get<GanLai>(GAN_LAI_KEY, null); if (cu) return cu;
      const r = await ganDiemDen(tx, { chuaGan: true }), out: GanLai = { at: new Date().toISOString(), ...r };
      await this.settings.set(null, GAN_LAI_KEY, out);
      await this.audit.log(null, 'update', 'lich-hoc', 0, `Gán lại điểm đến DAT theo tỉnh nơi ở: đổi ${r.doi.length} buổi, giữ nguyên ${r.daGhepRuoc} buổi đã ghép rước`).catch(() => undefined);
      if (r.doi.length) kickSheetSync();
      return out;
    });
  }
  async vuaDoi() { const r = await this.settings.get<GanLai>(GAN_LAI_KEY, null); return { at: r?.at ?? null, an: r?.an === true, da_ghep_ruoc: r?.daGhepRuoc ?? 0, items: r && !r.an ? r.doi : [] }; }
  async an(u: AuthUser) { const r = await this.settings.get<GanLai>(GAN_LAI_KEY, null); if (r) await this.settings.set(u, GAN_LAI_KEY, { ...r, an: true }); return { ok: true }; }

  /** Hồ sơ Đang học chưa xác nhận tỉnh nơi ở, kèm tỉnh gợi ý từ địa chỉ. */
  async chuaXacNhan() {
    const cfg = await ruocCfg(this.prisma);
    const rows = await this.prisma.student.findMany({ where: { status: 'Đang học', OR: [{ homeProvince: null }, { homeProvince: '' }] }, orderBy: { id: 'desc' }, take: 1000, select: { ...NOI_O_SELECT, fullName: true, phone: true, profileCode: true, licenseClass: true } });
    return { tinh: [...cfg.tinhDiemDen, TINH_KHAC], mac_dinh: cfg.diemDenMacDinh,
      items: rows.map((s) => ({ id: s.id, ma_ho_so: s.profileCode ?? '', ho_ten: s.fullName, sdt: s.phone ?? '', hang: s.licenseClass ?? '', dia_chi: s.address ?? '', noi_dang_ky: needsPickup(s.province) ? String(s.province).trim() : '', khong_ruoc: noPickup(s.data), goi_y: noiOCua(s, cfg).goiY })) };
  }
  async xacNhan(u: AuthUser, id: number, tinhIn: unknown) {
    const cfg = await ruocCfg(this.prisma), tinh = docTinhNoiO(tinhIn, cfg);
    if (!tinh) throw new BadRequestException('Chọn tỉnh nơi ở của học viên.');
    const s = await this.prisma.student.findUnique({ where: { id }, select: { id: true, fullName: true, homeProvince: true } });
    if (!s) throw new NotFoundException('Không tìm thấy học viên.');
    await this.prisma.student.update({ where: { id }, data: { homeProvince: tinh } });
    await this.audit.log(u, 'update', 'hoc-vien', id, `${s.fullName}: xác nhận tỉnh nơi ở ${tinh}`).catch(() => undefined);
    const r = await this.capNhat([id]);
    return { ok: true, tinh_noi_o: tinh, buoi_doi: r.doi.length };
  }
  /** Hồ sơ vừa đổi tỉnh nơi ở / nơi đăng ký / rước: các buổi DAT sắp tới tự gán theo học viên này được tính lại (buổi sửa tay giữ nguyên). */
  async capNhat(studentIds: number[]): Promise<GanKetQua> { return capNhatDiemDen(this.prisma, { studentIds }); }
}
/** Tính lại điểm đến các buổi tự gán trong khóa ghi lịch, rồi báo đồng bộ sheet (tỉnh, địa chỉ, chỗ đón cũng nằm trên sheet). */
export async function capNhatDiemDen(prisma: any, where: { studentIds?: number[]; tatCa?: boolean }): Promise<GanKetQua> {
  const r = await withNamedLock(prisma, 'calendar-write', (tx) => ganDiemDen(tx, where));
  kickSheetSync();
  return r;
}

@Controller('diem-den')
@OfficeOnly()
export class DiemDenController {
  constructor(private s: DiemDenService) {}
  @Get('vua-doi') vuaDoi() { return this.s.vuaDoi(); }
  @Post('an') an(@CurrentUser() u: AuthUser) { return this.s.an(u); }
  @Get('chua-xac-nhan') chua() { return this.s.chuaXacNhan(); }
  @Post('xac-nhan') xacNhan(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.xacNhan(u, Number(b?.id) || 0, b?.tinh); }
}
