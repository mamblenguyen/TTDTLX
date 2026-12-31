import { BadRequestException, Body, Controller, Get, HttpCode, Injectable, NotFoundException, Param, ParseIntPipe, Post } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../common/settings.service';
import { AuditService } from '../common/audit.service';
import { ScopeService } from '../common/scope.service';
import { TestEnvService } from '../common/test-env.service';
import { CurrentUser, OfficeOnly } from '../auth/decorators';
import { AuthUser } from '../auth/access';
import { INACTIVE_STATUSES } from '../common/constants';
import { withNamedLock } from '../common/lock';
import { emitKhaiGiang } from '../common/hook-bus';
import { hvIdOf } from '../common/n8n-api';
import { THONG_BAO_KHOA_JOB } from '../common/n8n-jobs';
import { coMoc, khoaOf } from '../common/khoa-info';
import { daXongTin, trangThaiTinKhoa } from '../common/khoa-tin';
import { lyDoKhongGui } from '../common/pham-vi-gui';
import { N8nKhoaService } from './n8n-khoa.service';

const LOI_TAT = 'Tin khai giảng đang tắt nên chưa gửi được. Quản trị viên bật ở trang Tin Zalo tự động.';

/** Khung "Tin khai giảng" ở trang Lớp học: xem trước tin của từng học viên, ai đã nhận, gửi cho người chưa nhận hoặc gửi lại cả lớp. */
@Injectable()
export class KhoaTinService {
  constructor(private prisma: PrismaService, private settings: SettingsService, private audit: AuditService, private scope: ScopeService, private testEnv: TestEnvService, private khoa: N8nKhoaService) {}

  private async lop(u: AuthUser, id: number) {
    const c = await this.prisma.class.findUnique({ where: { id }, select: { id: true, name: true, status: true, data: true } });
    if (!c || !(await this.scope.canSeeClass(u, id))) throw new NotFoundException('Không tìm thấy lớp học.');
    return { ...c, k: khoaOf(c.data) };
  }
  private ma(studentId: number, classId: number, dot: number) { return `${THONG_BAO_KHOA_JOB}:${hvIdOf(studentId)}:${classId}-${dot}`; }

  /** Chỉ đọc. */
  async xem(u: AuthUser, id: number) {
    const c = await this.lop(u, id), n = await this.khoa.nguon(), env = await this.testEnv.get(), loaiBat = n.rules.loaiBat[THONG_BAO_KHOA_JOB] === true;
    const sts = await this.prisma.student.findMany({ where: { classId: id, status: { notIn: INACTIVE_STATUSES } }, select: { id: true, fullName: true, phone: true, cccd: true, licenseClass: true, createdAt: true, data: true }, orderBy: { id: 'asc' } });
    const ids = sts.map((s) => s.id), codes = c.k.dot ? ids.map((x) => this.ma(x, id, c.k.dot)) : [];
    const [jobs, guis, thes, oa] = await Promise.all([
      this.prisma.n8nJob.findMany({ where: { jobCode: { in: codes } } }), this.prisma.xacNhanLich.findMany({ where: { maViec: { in: codes } }, select: { maViec: true, status: true } }),
      codes.length ? this.prisma.zaloTask.findMany({ where: { studentId: { in: ids } }, orderBy: { id: 'asc' }, select: { studentId: true, status: true, items: true, doneAt: true } }) : Promise.resolve([]),
      this.prisma.zaloContact.findMany({ where: { studentId: { in: ids }, following: true }, select: { studentId: true } }),
    ]);
    const jobBy = new Map(jobs.map((j) => [j.jobCode, j])), guiBy = new Map(guis.map((g) => [g.maViec, g.status])), coOa = new Set(oa.map((z) => z.studentId));
    const theBy = new Map<string, { status: string; doneAt: Date | null }>();
    for (const t of thes) for (const x of Array.isArray(t.items) ? (t.items as any[]) : []) { const k = String(x?.key ?? ''); if (k.startsWith('n8n-viec-')) theBy.set(k.slice(9), t); }
    const hoc_vien = sts.map((s) => {
      const ma = this.ma(s.id, id, c.k.dot), job = jobBy.get(ma) ?? null, the = theBy.get(ma), soan = this.khoa.soan(s, c, n);
      const t = trangThaiTinKhoa({ dot: c.k.dot, chan: lyDoKhongGui(s, env, n.rules.chiGuiTuNgay), job, gui: guiBy.get(ma) ?? '', the: the?.status ?? '', loaiBat });
      const luc = t.tt === 'da_bao_tay' && the?.doneAt ? the.doneAt : job && ['da_nhan', 'da_bao_tay', 'loi'].includes(t.tt) ? job.sentAt : null;
      const thieu = [!s.cccd ? 'Chưa có số CCCD nên tin không có tài khoản học' : '', !s.phone && !coOa.has(s.id) ? 'Chưa có số điện thoại' : '', !soan.link ? 'Chưa có link học online' : ''].filter(Boolean);
      return { id: s.id, ten: s.fullName, sdt: s.phone ?? '', ...t, luc: luc ? luc.toISOString() : '', tin: soan.tin, thieu };
    });
    const dem = (...tt: string[]) => hoc_vien.filter((x) => tt.includes(x.tt)).length;
    return { dot: c.k.dot, gui_luc: c.k.guiLuc, da_doi: c.k.dot > 0 && !!c.k.suaLuc && c.k.suaLuc > c.k.guiLuc, loai_tin_bat: loaiBat, gui_ngay: loaiBat && !!n.rules.xacNhanLich.webhookKhoa, kem_mat_khau: !!n.matKhau, co_moc: coMoc(c.k), dang_mo: c.status === 'Đang mở',
      tong: hoc_vien.length, da_nhan: dem('da_nhan', 'da_bao_tay'), can_bao_tay: dem('can_bao_tay'), khong_gui: dem('khong_gui'), chua_nhan: dem('chua_gui', 'cho_gui', 'loi'), dang_gui: dem('dang_gui'), hoc_vien };
  }

  /**
   * cho = 'chua_nhan': lần đầu thì mở đợt 1; các lần sau giữ nguyên đợt, chỉ gửi (lại) cho người chưa nhận, người đã nhận không nhận thêm.
   * cho = 'ca_lop': mở đợt mới, mọi học viên nhận lại. `hoc_vien`: chỉ gửi lại cho một người bị lỗi.
   */
  // Khóa 'calendar-write' là khóa của việc lưu lớp: sửa ngày và bấm gửi cùng lúc không đè nhau
  async gui(u: AuthUser, id: number, b: any) {
    const cho = b?.cho === 'ca_lop' ? 'ca_lop' : 'chua_nhan', mot = Math.trunc(Number(b?.hoc_vien)) || 0;
    const r = await withNamedLock(this.prisma, 'calendar-write', async () => {
      const c = await this.lop(u, id), x = await this.xem(u, id);
      if (!x.dang_mo) throw new BadRequestException('Lớp đã kết thúc nên không gửi tin khai giảng.');
      if (!x.loai_tin_bat) throw new BadRequestException(LOI_TAT);
      if (!x.co_moc) throw new BadRequestException('Hãy nhập ít nhất một ngày của khóa rồi bấm Lưu trước khi gửi.');
      const guiDuoc = x.hoc_vien.filter((s) => s.tt !== 'khong_gui');
      const lay = cho === 'ca_lop' ? guiDuoc : guiDuoc.filter((s) => ['chua_gui', 'cho_gui', 'loi'].includes(s.tt) && (!mot || s.id === mot));
      if (!lay.length) throw new BadRequestException(!x.tong ? 'Lớp chưa có học viên đang học để gửi tin.' : cho === 'ca_lop' || !x.dot ? 'Lớp không có học viên nào hệ thống gửi tin được.' : mot ? 'Học viên này không cần gửi lại.' : 'Không còn học viên nào chưa nhận tin.');
      if (cho === 'ca_lop' || !x.dot) {
        const data = c.data && typeof c.data === 'object' && !Array.isArray(c.data) ? (c.data as Record<string, any>) : {};
        await this.prisma.class.update({ where: { id }, data: { data: { ...data, khoa: { ...c.k, dot: c.k.dot + 1, guiLuc: new Date().toISOString() } } as any } });
      } else {
        // Gỡ kết quả lỗi của lần trước để việc được trả ra lại; người đã nhận, đang gửi hoặc nhân viên đang lo thì không đụng tới
        const codes = lay.map((s) => this.ma(s.id, id, x.dot));
        await this.prisma.$transaction([this.prisma.n8nJob.deleteMany({ where: { jobCode: { in: codes }, ok: false } }), this.prisma.xacNhanLich.deleteMany({ where: { maViec: { in: codes }, status: { in: ['api1', 'xong'] } } })]);
      }
      await this.audit.log(u, 'update', 'lop-hoc', id, `Gửi tin khai giảng ${cho === 'ca_lop' ? 'cho cả lớp' : 'cho người chưa nhận'}: ${lay.length} học viên`);
      return { ten: c.name, so: lay.length, ngay: x.gui_ngay };
    });
    if (r.ngay) emitKhaiGiang(id);
    return { ok: true, so_hoc_vien: r.so, gui_ngay: r.ngay, message: r.ngay ? `Đang gửi tin khai giảng cho ${r.so} học viên của lớp ${r.ten}.` : `Đã ghi nhận. ${r.so} học viên của lớp ${r.ten} sẽ nhận tin vào khoảng 8h05 sáng tới.` };
  }

  /** Nhân viên đã tự nhắn / gọi học viên này: tính là đã báo, hệ thống không gửi thêm trong đợt này. */
  async daBao(u: AuthUser, id: number, studentId: number) {
    const s = await withNamedLock(this.prisma, 'calendar-write', async () => {
      const x = await this.xem(u, id), hv = x.hoc_vien.find((y) => y.id === studentId);
      if (!hv) throw new BadRequestException('Học viên không thuộc lớp này.');
      if (!x.dot) throw new BadRequestException('Lớp chưa gửi tin khai giảng lần nào.');
      if (daXongTin(hv.tt)) throw new BadRequestException(hv.tt === 'can_bao_tay' ? 'Tin này đang ở trang Cần báo Zalo, hãy bấm "Đã báo" ở đó.' : 'Học viên này đã nhận tin.');
      const jobCode = this.ma(studentId, id, x.dot), d = { studentId, kind: THONG_BAO_KHOA_JOB, channel: 'gui_tay', ok: true, error: '', sentAt: new Date() };
      await this.prisma.n8nJob.upsert({ where: { jobCode }, create: { jobCode, ...d }, update: d });
      await this.prisma.xacNhanLich.updateMany({ where: { maViec: jobCode }, data: { status: 'xong' } });
      await this.audit.log(u, 'update', 'hoc-vien', studentId, `${hv.ten}: đã báo tay tin khai giảng`);
      return hv;
    });
    return { ok: true, message: `Đã ghi nhận đã báo cho ${s.ten}.` };
  }
}

@Controller('class-form')
export class KhoaTinController {
  constructor(private s: KhoaTinService) {}
  @OfficeOnly() @Get(':id/tin-khoa') xem(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.xem(u, id); }
  @OfficeOnly() @Post(':id/tin-khoa') @HttpCode(200) gui(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.s.gui(u, id, b); }
  @OfficeOnly() @Post(':id/tin-khoa/da-bao') @HttpCode(200) daBao(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.s.daBao(u, id, Math.trunc(Number(b?.hoc_vien)) || 0); }
}
