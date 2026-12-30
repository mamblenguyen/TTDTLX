import { emitHoSoMoi } from '../common/hook-bus';
import { BadRequestException, Body, Controller, ForbiddenException, HttpCode, Injectable, Post } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../common/audit.service';
import { BranchService } from '../common/branch.service';
import { NotifyService } from '../common/notify.service';
import { CurrentUser, OfficeOnly, Public } from '../auth/decorators';
import { AuthUser, isOffice } from '../auth/access';
import { dateToDb, nowVN } from '../common/time';
import { LICENSE_CLASSES } from '../common/constants';
import { normalizePhone, sanitizeText } from '../common/fee-schedule';
import { IMPORT_MAX_ROWS, markDuplicates, parseStudentImport, phoneKey } from '../common/student-import';
import { StudentFormService } from './student-form.service';
import { ruocCfg } from '../common/diem-den';
import { docTinhNoiO, goiYTinh } from '../common/noi-o';

const REG_MODULE = 'dang-ky-online', REG_PER_HOUR = 60;

/** Nhập nhiều học viên từ danh sách dán vào: xem trước (báo lỗi, trùng) rồi tạo; mỗi dòng đi qua đúng luồng "Thêm học viên" nên đủ kiểm tra và nhật ký. */
@Injectable()
export class StudentImportService {
  constructor(private prisma: PrismaService, private form: StudentFormService, private audit: AuditService) {}

  private async existing() {
    const rows = await this.prisma.student.findMany({ where: { status: { not: 'Lưu trữ' } }, select: { phone: true, cccd: true } });
    return { phones: new Set(rows.map((r) => phoneKey(r.phone ?? '')).filter(Boolean)), cccd: new Set(rows.map((r) => r.cccd ?? '').filter(Boolean)) };
  }

  async preview(u: AuthUser, text: unknown) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const parsed = parseStudentImport(String(text ?? ''));
    if (!parsed.rows.length) throw new BadRequestException('Chưa có dòng nào. Hãy dán danh sách học viên (mỗi dòng một người: Họ tên, Số điện thoại, Hạng).');
    const ex = await this.existing(), cfg = await ruocCfg(this.prisma);
    // Có cột "Tỉnh nơi ở" khớp danh sách → đã xác nhận; không thì gợi ý theo địa chỉ (hoặc chữ ở cột tỉnh), đánh dấu cần xác nhận
    const rows = markDuplicates(parsed.rows, ex.phones, ex.cccd).map((r) => { const chon = docTinhNoiO(r.province, cfg) || ''; return { ...r, tinh_noi_o: chon || goiYTinh([r.address, r.province].filter(Boolean).join(', '), cfg), can_xac_nhan_tinh: !chon }; });
    const ok = rows.filter((r) => !r.errors.length && !r.dup).length;
    return { rows, ok, bad: rows.filter((r) => r.errors.length).length, dup: rows.filter((r) => !r.errors.length && r.dup).length, truncated: parsed.truncated, max: IMPORT_MAX_ROWS, header: parsed.header };
  }

  /** Tạo các dòng hợp lệ và không trùng. `start`: vào thẳng "Đang học" (coi như hồ sơ đã đủ) cho dòng có số điện thoại và hạng; còn lại ở "Mới tiếp nhận". */
  async commit(u: AuthUser, text: unknown, start: boolean) {
    const pv = await this.preview(u, text);
    const results: { line: number; name: string; ok: boolean; message: string }[] = [];
    let created = 0, started = 0;
    for (const r of pv.rows) {
      if (r.errors.length) { results.push({ line: r.line, name: r.name, ok: false, message: r.errors.join('; ') }); continue; }
      if (r.dup) { results.push({ line: r.line, name: r.name, ok: false, message: r.dup }); continue; }
      const go = start && !!r.phone && !!r.license;
      try {
        const token = randomBytes(16).toString('hex');
        await this.prisma.businessToken.create({ data: { token, actionName: 'student-create', accountId: u.accountId } });
        await this.form.save(u, null, { operation_token: token, ho_ten: r.name, sdt: r.phone, hang_dang_ky: r.license, cccd: r.cccd, email: r.email, ghi_chu: r.note, dia_chi: r.address || (r.can_xac_nhan_tinh ? r.province : ''), tinh_noi_o: r.can_xac_nhan_tinh ? '' : r.tinh_noi_o, source: 'nhap-hang-loat', trang_thai: go ? 'Đang học' : 'Mới tiếp nhận', ho_so_du_f: '1', ho_so_du: go ? '1' : '' }, [], { choXacNhanTinh: true });
        created++; if (go) started++;
        results.push({ line: r.line, name: r.name, ok: true, message: (go ? 'Đã tạo, đang học' : 'Đã tạo, mới tiếp nhận') + (r.can_xac_nhan_tinh ? ', cần xác nhận tỉnh nơi ở' : '') });
      } catch (e: any) { results.push({ line: r.line, name: r.name, ok: false, message: String(e?.response?.message ?? e?.message ?? 'Không tạo được') }); }
    }
    if (created) await this.audit.log(u, 'create', 'hoc-vien', 0, `Nhập nhiều học viên: ${created} hồ sơ`);
    const failed = results.length - created;
    return { created, started, failed, results, message: created ? `Đã tạo ${created} học viên${started ? ` (${started} vào học ngay)` : ''}${failed ? `, ${failed} dòng bỏ qua` : ''}.` : 'Không tạo được học viên nào. Xem lý do ở từng dòng.' };
  }
}

@Controller('students-import')
@OfficeOnly()
export class StudentImportController {
  constructor(private s: StudentImportService) {}
  @Post('preview') @HttpCode(200) preview(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.preview(u, b?.text); }
  @Post('commit') @HttpCode(200) commit(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.commit(u, b?.text, b?.start === true || b?.start === '1'); }
}

/** Học viên tự đăng ký qua biểu mẫu công khai: tạo hồ sơ "Mới tiếp nhận" (số điện thoại đã có sẵn để gắn Zalo), báo văn phòng. Có chống spam. */
@Injectable()
export class PublicRegisterService {
  constructor(private prisma: PrismaService, private branches: BranchService, private notify: NotifyService) {}
  async register(b: Record<string, any>) {
    const OK = { ok: true, message: 'Đã nhận đăng ký. Trung tâm sẽ liên hệ với bạn qua số điện thoại vừa nhập trong thời gian sớm nhất.' };
    if (String(b?.hp ?? '').trim() !== '') return OK;   // ô bẫy dành cho robot: trả về như thành công nhưng không tạo gì
    const name = sanitizeText(b?.name).slice(0, 120), phone = normalizePhone(b?.phone);
    if (name.length < 2) throw new BadRequestException('Vui lòng nhập họ và tên.');
    if (!phone) throw new BadRequestException('Vui lòng nhập số điện thoại hợp lệ (9–15 chữ số).');
    const license = sanitizeText(b?.license).toUpperCase().replace(/\s+/g, '');
    if (license && !LICENSE_CLASSES.includes(license)) throw new BadRequestException('Hạng bằng không hợp lệ.');
    const since = new Date(Date.now() - 3600_000);
    if ((await this.prisma.auditLog.count({ where: { moduleName: REG_MODULE, createdAt: { gte: since } } })) >= REG_PER_HOUR) throw new BadRequestException('Hệ thống đang nhận nhiều đăng ký cùng lúc. Vui lòng thử lại sau ít phút hoặc gọi trực tiếp cho trung tâm.');
    const key = phoneKey(phone);
    if (key && (await this.prisma.student.findFirst({ where: { phone: { contains: key }, status: { not: 'Lưu trữ' } }, select: { id: true } }))) return OK;   // đã có hồ sơ: không tạo trùng, không tiết lộ
    const note = sanitizeText(b?.note).slice(0, 500), today = nowVN().date, branchId = await this.branches.pick(b?.branch);
    const s = await this.prisma.student.create({ data: { fullName: name, phone, licenseClass: license || null, status: 'Mới tiếp nhận', intakeDate: dateToDb(today), note: note || null, branchId, data: { source: 'dang-ky-online', ho_so_du: false, studentRevision: 1, events: [{ at: new Date().toISOString(), actor: 0, name, reason: 'Học viên tự đăng ký trực tuyến', changes: [] }] } } });
    await this.prisma.student.update({ where: { id: s.id }, data: { profileCode: 'HV-' + String(s.id).padStart(6, '0') } });
    await this.prisma.auditLog.create({ data: { accountId: 0, actorName: 'Đăng ký trực tuyến', actionName: 'create', moduleName: REG_MODULE, entityId: s.id, entityTitle: name.slice(0, 255) } }).catch(() => undefined);
    emitHoSoMoi(s.id);   // báo n8n gửi tin chào ngay (chạy nền)
    // báo văn phòng: quản trị chung + các Sắp lịch của chi nhánh
    const title = 'Học viên mới đăng ký trực tuyến', msg = `${name} (${phone})${license ? ' · hạng ' + license : ''} vừa tự đăng ký. Mở Học viên → Mới tiếp nhận để liên hệ và tick "Hồ sơ đã đủ".`;
    await this.notify.send('admin', 0, 'new_student', title, msg, `public-reg-${s.id}-admin`).catch(() => false);
    const def = await this.branches.defaultId();
    for (const st of await this.prisma.staff.findMany({ where: { role: 'sap_lich', workStatus: 'Đang làm việc' }, select: { id: true, branchIds: true }, take: 50 })) {
      const mine = Array.isArray(st.branchIds) && st.branchIds.length ? (st.branchIds as any[]).map(Number) : [def];
      if (mine.includes(branchId) || (branchId === 0 && mine.includes(def))) await this.notify.send('sap_lich', st.id, 'new_student', title, msg, `public-reg-${s.id}-${st.id}`).catch(() => false);
    }
    return OK;
  }
}

@Controller('public')
export class PublicRegisterController {
  constructor(private s: PublicRegisterService) {}
  @Public() @Post('register') @HttpCode(200) register(@Body() b: any) { return this.s.register(b); }
}
