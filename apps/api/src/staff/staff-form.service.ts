import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, NotFoundException, Param, ParseIntPipe, Post, Query, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { BranchService } from '../common/branch.service';
import { AnyFilesInterceptor } from '@nestjs/platform-express';
import { createHash, randomBytes } from 'crypto';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../common/audit.service';
import { PrivateFilesService } from '../common/private-files.service';
import { StudentDocsService, teacherMeta } from '../students/student-docs.service';
import { CurrentUser, StaffOnly } from '../auth/decorators';
import { AuthUser, canAccess, isAdmin } from '../auth/access';
import { MODULES, SCHEDULER_EXTRA_MODULES } from '../common/constants';
import { dateToDb, dbToDate, isDate, nowVN } from '../common/time';
import { isEmail, sanitizeText, sanitizeTextarea } from '../common/fee-schedule';
import { withNamedLock } from '../common/lock';
import { hashPassword } from '../auth/auth.service';
import { teacherItems } from '../common/teacher-rules';

const fail = (m: string): never => { throw new BadRequestException(m); };
const dataOf = (s: any): Record<string, any> => (s?.data && typeof s.data === 'object' && !Array.isArray(s.data) ? { ...s.data } : {});
const ROLES = ['admin', 'giao_vien', 'sap_lich'];
const WORK = ['Đang làm việc', 'Tạm ngưng', 'Ngừng công tác'];
const TEACHER_TYPES = ['Lý thuyết', 'Thực hành', 'Cả hai'];
const LEVELS = ['Trung cấp', 'Cao đẳng', 'Đại học', 'Thạc sĩ', 'Tiến sĩ', 'Khác'];
const PER_PAGE = 20;

/** Nhân viên / Giáo viên (views/nhan-vien.php + staff-detail.php). Chỉ quản trị có module nhan-vien; thêm/sửa/ngừng chỉ quản trị cấp cao. */
@Injectable()
export class StaffFormService {
  constructor(private prisma: PrismaService, private audit: AuditService, private docs: StudentDocsService, private files: PrivateFilesService, private branches: BranchService) {}

  private guard(u: AuthUser) { if (!canAccess(u, 'nhan-vien')) throw new ForbiddenException('Bạn không có quyền truy cập mục này. Vui lòng liên hệ Quản trị viên cấp cao để được cấp quyền.'); }
  private revisionOf(s: any) {
    const d = dataOf(s);
    return createHash('sha256').update(JSON.stringify([s.fullName, s.role, s.phone, s.email, s.teacherType, s.licenseClasses, s.specialty, s.jobTitle, s.department, s.staffCode, s.permitNo, dbToDate(s.permitExpiry), s.workStatus, dbToDate(s.employmentStart), dbToDate(s.employmentEnd), s.superAdmin, s.modulePermissions, d])).digest('hex');
  }
  private async username(id: number) { return (await this.prisma.account.findFirst({ where: { entityId: id, role: { in: ROLES } }, select: { username: true } }))?.username ?? ''; }

  async list(u: AuthUser, q: { s?: string; paged?: string }) {
    this.guard(u);
    const search = String(q.s ?? '').trim(), page = Math.max(1, parseInt(String(q.paged ?? '1'), 10) || 1);
    const rows = await this.prisma.staff.findMany({ where: search ? { fullName: { contains: search } } : {}, orderBy: { id: 'desc' }, take: PER_PAGE, skip: (page - 1) * PER_PAGE });
    const acc = new Map((await this.prisma.account.findMany({ where: { role: { in: ROLES }, entityId: { in: rows.map((r) => r.id) } }, select: { entityId: true, username: true } })).map((a) => [a.entityId, a.username]));
    const bnames = new Map((await this.branches.all()).map((b) => [b.id, b.name])), defBranch = await this.branches.defaultId();
    return { search, page, hasNext: rows.length === PER_PAGE, me: u.entityId, rows: rows.map((s) => ({ id: s.id, name: s.fullName, username: acc.get(s.id) ?? '', role: s.role, phone: s.phone ?? '', specialty: s.specialty ?? '', branches: (Array.isArray(s.branchIds) && (s.branchIds as any[]).length ? (s.branchIds as any[]).map(Number) : [defBranch]).map((i) => bnames.get(i)).filter(Boolean).join(', ') })) };
  }

  async form(u: AuthUser, id: number) {
    this.guard(u);
    if (!u.superAdmin) throw new ForbiddenException('Chỉ Quản trị viên cấp cao được tạo, sửa hoặc ngừng tài khoản nhân sự.');
    const s = id ? await this.prisma.staff.findUnique({ where: { id } }) : null;
    if (id && !s) throw new NotFoundException('Không tìm thấy tài khoản.');
    const d = dataOf(s), m = teacherMeta(s ?? {}, d);
    return {
      id, revision: s ? this.revisionOf(s) : '', me: u.entityId, branchOptions: (await this.branches.all()).filter((b) => b.status === 'hoat_dong' || (Array.isArray(s?.branchIds) && (s!.branchIds as any[]).map(Number).includes(b.id))).map((b) => ({ id: b.id, name: b.name })), branchIds: Array.isArray(s?.branchIds) && (s!.branchIds as any[]).length ? (s!.branchIds as any[]).map(Number) : [await this.branches.defaultId()], modules: Object.entries(MODULES), isSuper: !!u.superAdmin,
      docs: s ? await this.docs.listTeacher(this.prisma, id, m as any) : await this.docs.listTeacher(this.prisma, 0, {} as any),
      v: { name: s?.fullName ?? '', role: s?.role ?? 'giao_vien', phone: s?.phone ?? '', email: s?.email ?? '', teacherType: s?.teacherType ?? '', license: s?.licenseClasses ?? '', username: s ? await this.username(id) : '', specialty: s?.specialty ?? '', permitNo: s?.permitNo ?? '', permitExpiry: dbToDate(s?.permitExpiry),
        level: d.trinh_do ?? '', major: d.chuyen_nganh ?? '', pedagogy: d.su_pham ?? '', staffCode: s?.staffCode ?? '', department: s?.department ?? '', jobTitle: s?.jobTitle ?? '', start: dbToDate(s?.employmentStart), end: dbToDate(s?.employmentEnd), licenseNo: d.license_no ?? '', licenseExpiry: d.license_expiry ?? '', work: s?.workStatus ?? 'Đang làm việc',
        eveningOk: d.day_toi !== false, superAdmin: !!s?.superAdmin, perms: Array.isArray(s?.modulePermissions) ? (s!.modulePermissions as string[]) : null },
    };
  }

  /** Lưu nhân sự; mọi kiểm tra theo thứ tự của views/nhan-vien.php. */
  async save(u: AuthUser, id: number | null, b: Record<string, any>, files: Express.Multer.File[] = []) {
    this.guard(u);
    if (!u.superAdmin) fail('Chỉ Quản trị viên cấp cao được tạo, sửa hoặc ngừng tài khoản nhân sự.');
    const created: string[] = [];
    try {
      return await withNamedLock(this.prisma, 'staff-accounts', async (tx) => {
        const before: any = id ? await tx.staff.findUnique({ where: { id } }) : null;
        if (id && !before) fail('Hồ sơ nhân sự không hợp lệ.');
        if (before && this.revisionOf(before) !== String(b.staff_revision ?? '')) fail('Hồ sơ đã thay đổi. Vui lòng mở lại trước khi lưu.');
        const bd = dataOf(before);
        const name = sanitizeText(b.ho_ten), username = sanitizeText(b.username), password = String(b.password ?? '');
        if (!name) fail('Vui lòng nhập đầy đủ Họ tên và Tên đăng nhập.');
        if (!id && username !== '' && password.length < 6) fail('Mật khẩu tối thiểu 6 ký tự.');
        const oldUser = id ? await this.username(id) : '';
        if (id && !username && oldUser) fail('Giữ tên đăng nhập hiện tại; ngừng tài khoản bằng trạng thái công tác.');
        if (!username && password !== '') fail('Cần tên đăng nhập khi cấp mật khẩu.');
        if (password !== '' && password.length < 6) fail('Mật khẩu tối thiểu 6 ký tự.');
        const role = ['admin', 'sap_lich'].includes(String(b.vai_tro)) ? String(b.vai_tro) : 'giao_vien';
        const work = WORK.includes(String(b.work_status)) ? String(b.work_status) : 'Đang làm việc';
        if (id && id === u.entityId && (role !== 'admin' || work !== 'Đang làm việc')) fail('Không thể tự hạ vai trò hoặc ngừng tài khoản đang đăng nhập.');
        if (username && (await tx.account.findFirst({ where: { username, NOT: { entityId: id ?? 0, role: { in: ROLES } } }, select: { id: true } }))) fail('Tên đăng nhập đã tồn tại trong hệ thống.');
        for (const k of ['gp_day_han', 'employment_start', 'employment_end', 'license_expiry']) if (b[k] && !isDate(String(b[k]))) fail('Ngày hồ sơ không hợp lệ.');
        const email = String(b.email ?? '').trim();
        if (email && !isEmail(email)) fail('Thư điện tử không hợp lệ.');
        const reason = sanitizeTextarea(b.staff_reason);
        if (before && ((before.workStatus ?? 'Đang làm việc') !== work || before.role !== role) && !reason) fail('Cần lý do thay đổi công tác hoặc vai trò.');
        if (work !== 'Đang làm việc' && id) {
          const today = nowVN().date;
          const classes = await tx.class.findMany({ where: { status: 'Đang mở' }, include: { teachers: true } });
          const busy = classes.filter((c: any) => c.theoryTeacherId === id || c.practiceTeacherId === id || c.teachers.some((t: any) => t.staffId === id)).length;
          const future = await tx.session.count({ where: { teacherId: id, date: { gte: dateToDb(today) } } });
          if (busy || future) fail('Cần bàn giao lớp đang mở và buổi học tương lai trước khi ngừng công tác.');
        }
        const code = sanitizeText(b.staff_code);
        if (code && (await tx.staff.findFirst({ where: { staffCode: code, ...(id ? { id: { not: id } } : {}) }, select: { id: true } }))) fail('Mã nhân sự đã tồn tại.');
        // Trường hồ sơ phụ lưu trong data theo tên gốc
        const data = { ...bd, trinh_do: LEVELS.includes(String(b.trinh_do)) ? String(b.trinh_do) : '', chuyen_nganh: sanitizeText(b.chuyen_nganh), su_pham: sanitizeText(b.su_pham), license_no: sanitizeText(b.license_no), license_expiry: sanitizeText(b.license_expiry) } as Record<string, any>;
        // Ô tick "nhận dạy buổi tối": biểu mẫu gửi kèm cờ để biết ô bỏ tick; gọi không kèm cờ thì giữ giá trị cũ.
        if (b.day_toi_submitted !== undefined) data.day_toi = !!b.day_toi && String(b.day_toi) !== '0';
        const events = Array.isArray(bd.staff_events) ? bd.staff_events : [];
        const row: any = {
          fullName: name.slice(0, 255), role, phone: sanitizeText(b.sdt) || null, email: email ? email.slice(0, 190) : null, teacherType: TEACHER_TYPES.includes(String(b.loai_giao_vien)) ? String(b.loai_giao_vien) : null,
          licenseClasses: sanitizeText(b.hang_gplx) || null, specialty: sanitizeText(b.chuyen_mon) || null, jobTitle: sanitizeText(b.job_title) || null, department: sanitizeText(b.department) || null,
          permitNo: sanitizeText(b.gp_day_so) || null, permitExpiry: b.gp_day_han ? dateToDb(String(b.gp_day_han)) : null, workStatus: work,
          employmentStart: b.employment_start ? dateToDb(String(b.employment_start)) : null, employmentEnd: b.employment_end ? dateToDb(String(b.employment_end)) : null,
        };
        if (code) row.staffCode = code;
        // Chi nhánh làm việc (chỉ quản trị cấp cao sửa — form này đã giới hạn): không tick gì = chi nhánh mặc định.
        if ('chi_nhanh_submitted' in b) {
          const all = await this.branches.all(), ids = [...new Set((Array.isArray(b.chi_nhanh_ids) ? b.chi_nhanh_ids : b.chi_nhanh_ids ? [b.chi_nhanh_ids] : []).map((x: any) => parseInt(String(x), 10) || 0).filter((x: number) => x > 0))];
          if (ids.some((x) => !all.some((br) => br.id === x))) fail('Chi nhánh làm việc không hợp lệ.');
          row.branchIds = ids.length ? (ids as any) : Prisma.DbNull;
        }
        // Chỉ quản trị cấp cao được đổi cấp cao/phân quyền (đã chắc chắn ở trên); không tự bỏ cấp cao của chính mình.
        if (id !== u.entityId) row.superAdmin = !!b.super_admin;
        if ('module_quyen_submitted' in b && role === 'admin') row.modulePermissions = [...new Set((Array.isArray(b.module_quyen) ? b.module_quyen : []).map(String).filter((k: string) => k in MODULES))] as any;
        else if (role === 'sap_lich') {   // Sắp lịch: chỉ nhận thêm các mục xe được cấp (người xếp xe); mục khác đã có sẵn hoặc không áp dụng
          row.modulePermissions = 'module_quyen_submitted' in b ? ([...new Set((Array.isArray(b.module_quyen) ? b.module_quyen : []).map(String).filter((k: string) => SCHEDULER_EXTRA_MODULES.includes(k)))] as any) : (before?.modulePermissions ?? Prisma.DbNull);
        } else if (role !== 'admin') row.modulePermissions = Prisma.DbNull;
        data.staff_events = [...events, { at: new Date().toISOString(), actor: u.entityId, from: before?.workStatus ?? '', to: work, role_from: before?.role ?? '', role_to: role, reason }];
        row.data = data;
        if (before?.superAdmin && (role !== 'admin' || work !== 'Đang làm việc' || row.superAdmin === false)) {
          const others = await tx.staff.count({ where: { id: { not: before.id }, superAdmin: true, role: 'admin', workStatus: 'Đang làm việc' } });
          if (!others) fail('Phải còn ít nhất một quản trị viên cấp cao đang làm việc.');
        }
        const saved = id ? await tx.staff.update({ where: { id }, data: row }) : await tx.staff.create({ data: row });
        if (!code && !saved.staffCode) await tx.staff.update({ where: { id: saved.id }, data: { staffCode: 'NS-' + String(saved.id).padStart(6, '0') } });
        if (b.docs) await this.docs.apply(tx, u, saved.id, b.docs, files, created, 'teacher');
        if (username) {
          const acc = await tx.account.findFirst({ where: { entityId: saved.id, role: { in: ROLES } } });
          if (acc) await tx.account.update({ where: { id: acc.id }, data: { username, role, active: work === 'Đang làm việc', ...(password ? { passwordHash: hashPassword(password) } : {}) } });
          else await tx.account.create({ data: { username, passwordHash: hashPassword(password), role, entityId: saved.id, active: work === 'Đang làm việc' } });
        } else if (id) await tx.account.updateMany({ where: { entityId: saved.id, role: { in: ROLES } }, data: { role, active: work === 'Đang làm việc' } });
        await this.audit.log(u, id ? 'update' : 'create', 'nhan-vien', saved.id, name);
        return { id: saved.id, message: id ? 'Đã cập nhật tài khoản.' : 'Đã thêm tài khoản.' };
      });
    } catch (e) { await this.files.cleanup(created); throw e; }
  }

  private async newToken(u: AuthUser) {
    const token = randomBytes(16).toString('hex');
    await this.prisma.businessToken.create({ data: { token, actionName: 'staff-documents', accountId: u.accountId } });
    return token;
  }

  /** Form "Lưu giấy tờ" ở trang chi tiết nhân sự (legal_documents_post('teacher')). */
  async intake(u: AuthUser, id: number, b: any, files: Express.Multer.File[]) {
    this.guard(u);
    if (!isAdmin(u)) throw new ForbiddenException('Chỉ tài khoản quản lý hoặc Sắp lịch được cập nhật giấy tờ.');
    if (!(await this.prisma.staff.count({ where: { id } }))) throw new NotFoundException('Hồ sơ nhân sự không hợp lệ.');
    const tok = String(b?.operation_token ?? ''), created: string[] = [];
    try {
      const changed = await withNamedLock(this.prisma, 'student-save', async (tx) => {
        if (!/^[a-f0-9]{32}$/.test(tok) || (await tx.businessToken.deleteMany({ where: { token: tok } })).count === 0) fail('Biểu mẫu đã xử lý hoặc hết hạn.');
        return this.docs.apply(tx, u, id, b?.docs, files, created, 'teacher');
      });
      return { changed, message: changed ? 'Đã cập nhật giấy tờ.' : 'Không có thay đổi nào về giấy tờ.' };
    } catch (e) { await this.files.cleanup(created); throw e; }
  }

  /** staff-detail.php */
  async detail(u: AuthUser, id: number) {
    this.guard(u);
    const s = await this.prisma.staff.findUnique({ where: { id } });
    if (!s) throw new NotFoundException('Hồ sơ nhân sự không hợp lệ.');
    const d = dataOf(s), m: any = teacherMeta(s, d);
    const names = new Map((await this.prisma.staff.findMany({ where: { id: { in: [...new Set<number>((d.staff_events ?? []).map((e: any) => Number(e.actor) || 0))] } }, select: { id: true, fullName: true } })).map((x) => [x.id, x.fullName]));
    const bnames = new Map((await this.branches.all()).map((b) => [b.id, b.name]));
    const info: [string, string][] = [['Mã nhân sự', s.staffCode ?? ''], ['Bộ phận', s.department ?? ''], ['Chức danh', s.jobTitle ?? ''], ['Trạng thái công tác', s.workStatus], ['Ngày bắt đầu', dbToDate(s.employmentStart)], ['Ngày kết thúc', dbToDate(s.employmentEnd)], ['Tên đăng nhập', await this.username(id)], ['Loại giáo viên', s.teacherType ?? ''], ['Hạng/chuyên môn được dạy', s.specialty ?? ''], ['Giấy phép dạy thực hành', s.permitNo ?? ''], ['Hạn giấy phép', dbToDate(s.permitExpiry)], ['Số GPLX', d.license_no ?? ''], ['Hạn GPLX', d.license_expiry ?? '']];
    return {
      id, name: s.fullName, role: s.role, phone: s.phone ?? '', email: s.email ?? '', superAdmin: !!s.superAdmin, workStatus: s.workStatus,
      branches: (Array.isArray(s.branchIds) && (s.branchIds as any[]).length ? (s.branchIds as any[]).map(Number) : [await this.branches.defaultId()]).map((i) => (bnames.get(i) ?? '')).filter(Boolean),
      education: { level: d.trinh_do ?? '', major: d.chuyen_nganh ?? '', pedagogy: d.su_pham ?? '' }, info, documents: await this.docs.listTeacher(this.prisma, id, m), operationToken: await this.newToken(u), items: teacherItems({ ...m, trinh_do: d.trinh_do, chuyen_nganh: d.chuyen_nganh, su_pham: d.su_pham, license_expiry: d.license_expiry }, nowVN().date),
      events: [...(d.staff_events ?? [])].reverse().map((e: any) => ({ at: e.at ?? '', actor: names.get(Number(e.actor)) ?? '', from: e.from ?? '', to: e.to ?? '', roleFrom: e.role_from ?? '', roleTo: e.role_to ?? '', reason: e.reason ?? '' })),
    };
  }

  /** Xóa: luôn bị chặn như bản gốc (giữ lịch sử); báo lý do cụ thể trước. */
  async remove(u: AuthUser, id: number) {
    this.guard(u);
    if (!u.superAdmin) fail('Chỉ Quản trị viên cấp cao được tạo, sửa hoặc ngừng tài khoản nhân sự.');
    const s = await this.prisma.staff.findUnique({ where: { id } });
    if (!s) fail('Hồ sơ nhân sự không hợp lệ.');
    if (id === u.entityId) fail('Không thể tự xoá tài khoản đang đăng nhập.');
    const open = (await this.prisma.class.findMany({ where: { status: 'Đang mở' }, include: { teachers: true } })).filter((c) => c.theoryTeacherId === id || c.practiceTeacherId === id || c.teachers.some((t) => t.staffId === id)).length;
    if (open > 0) fail(`Không thể xoá: giáo viên này đang được phân công dạy ${open} lớp đang mở. Vui lòng đổi giáo viên phụ trách ở các lớp đó trước khi xoá.`);
    return fail('Hãy sửa trạng thái công tác thành Ngừng công tác và bàn giao phân công trước; không xóa lịch sử nhân sự.');
  }
}

@Controller('staff-form')
@StaffOnly()
export class StaffFormController {
  constructor(private s: StaffFormService) {}
  @Get() list(@CurrentUser() u: AuthUser, @Query() q: any) { return this.s.list(u, q); }
  @Get('new') formNew(@CurrentUser() u: AuthUser) { return this.s.form(u, 0); }
  @Get(':id/edit') form(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.form(u, id); }
  @Get(':id/detail') detail(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.detail(u, id); }
  @Post('save') @UseInterceptors(AnyFilesInterceptor({ limits: { fileSize: 15 * 1024 * 1024 } })) create(@CurrentUser() u: AuthUser, @Body() b: any, @UploadedFiles() f: Express.Multer.File[]) { return this.s.save(u, null, b, f ?? []); }
  @Post(':id/save') @UseInterceptors(AnyFilesInterceptor({ limits: { fileSize: 15 * 1024 * 1024 } })) update(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any, @UploadedFiles() f: Express.Multer.File[]) { return this.s.save(u, id, b, f ?? []); }
  @Post(':id/documents-intake') @UseInterceptors(AnyFilesInterceptor({ limits: { fileSize: 15 * 1024 * 1024 } })) intake(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any, @UploadedFiles() f: Express.Multer.File[]) { return this.s.intake(u, id, b, f ?? []); }
  @Post(':id/delete') remove(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.remove(u, id); }
}
