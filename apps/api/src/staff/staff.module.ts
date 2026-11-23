import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, Module, NotFoundException, Param, ParseIntPipe, Patch, Post, Query } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../common/audit.service';
import { Access, CurrentUser, StaffOnly } from '../auth/decorators';
import { AuthUser, canAccess, isAdmin } from '../auth/access';
import { Prisma } from '@prisma/client';
import { dateOrNull, reqStr, str } from '../common/util';
import { dbToDate } from '../common/time';
import { MODULES } from '../common/constants';
import { hashPassword } from '../auth/auth.service';
import { BranchService } from '../common/branch.service';

const ROLES_OK = ['admin', 'giao_vien', 'sap_lich'];
const WORK = ['Đang làm việc', 'Tạm ngưng', 'Ngừng công tác'];
const out = (s: any, username?: string | null) => ({ ...s, permitExpiry: dbToDate(s.permitExpiry), employmentStart: dbToDate(s.employmentStart), employmentEnd: dbToDate(s.employmentEnd), username: username ?? null });

@Injectable()
export class StaffService {
  constructor(private prisma: PrismaService, private audit: AuditService, private branches: BranchService) {}
  /** Danh sách nhân sự (chọn giáo viên, người sắp lịch…). */
  async list(u: AuthUser, q: any) {
    const full = canAccess(u, 'nhan-vien');
    const rows = await this.prisma.staff.findMany({ where: { ...(q.role ? { role: String(q.role) } : {}), ...(q.active === '1' ? { workStatus: 'Đang làm việc' } : {}) }, orderBy: { fullName: 'asc' } });
    const acc = await this.prisma.account.findMany({ where: { role: { in: ROLES_OK }, entityId: { in: rows.map((r) => r.id) } }, select: { entityId: true, username: true } });
    const m = new Map(acc.map((a) => [a.entityId, a.username]));
    if (!full) return rows.map((s) => ({ id: s.id, fullName: s.fullName, role: s.role, teacherType: s.teacherType, specialty: s.specialty, licenseClasses: s.licenseClasses, workStatus: s.workStatus }));
    const names = new Map((await this.branches.all()).map((b) => [b.id, b.name])), def = await this.branches.defaultId();
    return rows.map((s) => { const ids = Array.isArray(s.branchIds) && (s.branchIds as any[]).length ? (s.branchIds as any[]).map(Number) : [def]; return { ...out(s, m.get(s.id)), branchNames: ids.map((i) => names.get(i)).filter(Boolean) }; });
  }
  /** Danh mục module để cấp quyền (chỉ quản trị cấp cao). */
  modules(u: AuthUser) { if (!u.superAdmin) throw new ForbiddenException('Chỉ quản trị viên cấp cao được xem danh mục quyền module.'); return Object.entries(MODULES).map(([slug, label]) => ({ slug, label })); }
  async get(id: number) { const s = await this.prisma.staff.findUnique({ where: { id } }); if (!s) throw new NotFoundException('Không tìm thấy nhân sự.'); const a = await this.prisma.account.findFirst({ where: { entityId: id, role: { in: ROLES_OK } } }); return out(s, a?.username); }
  async save(u: AuthUser, id: number | null, b: any) {
    const before = id ? await this.prisma.staff.findUnique({ where: { id } }) : null;
    if (id && !before) throw new NotFoundException('Không tìm thấy nhân sự.');
    const d: any = {};
    if (!id || 'fullName' in b) d.fullName = reqStr(b.fullName, 'họ tên');
    const role = 'role' in b ? String(b.role) : before?.role ?? 'giao_vien';
    if (!ROLES_OK.includes(role)) throw new BadRequestException('Vai trò không hợp lệ.');
    const work = 'workStatus' in b ? String(b.workStatus) : before?.workStatus ?? 'Đang làm việc';
    if (!WORK.includes(work)) throw new BadRequestException('Trạng thái công tác không hợp lệ.');
    if (id === u.entityId && (role !== 'admin' || work !== 'Đang làm việc')) throw new BadRequestException('Không thể tự hạ vai trò hoặc ngừng tài khoản đang đăng nhập.');
    if (before && (before.role !== role || before.workStatus !== work) && !str(b.reason, 500)) throw new BadRequestException('Cần lý do thay đổi công tác hoặc vai trò.');
    if (work !== 'Đang làm việc' && id) {
      const future = await this.prisma.session.count({ where: { teacherId: id, date: { gte: dateOrNull(new Date().toISOString().slice(0, 10))! } } });
      if (future) throw new BadRequestException('Cần bàn giao buổi học tương lai trước khi ngừng công tác.');
    }
    Object.assign(d, { role, workStatus: work });
    for (const k of ['phone', 'email', 'teacherType', 'licenseClasses', 'specialty', 'jobTitle', 'department', 'permitNo', 'staffCode']) if (k in b) d[k] = str(b[k], 190);
    for (const k of ['permitExpiry', 'employmentStart', 'employmentEnd']) if (k in b) d[k] = dateOrNull(b[k]);
    if (d.email && !/^\S+@\S+\.\S+$/.test(d.email)) throw new BadRequestException('Thư điện tử không hợp lệ.');
    if (d.staffCode && (await this.prisma.staff.count({ where: { staffCode: d.staffCode, id: { not: id ?? undefined } } }))) throw new BadRequestException('Mã nhân sự đã tồn tại.');
    if ('modulePermissions' in b) {
      if (!(u.superAdmin)) throw new ForbiddenException('Chỉ quản trị viên cấp cao được cấp quyền module.');
      d.modulePermissions = role === 'admin' && Array.isArray(b.modulePermissions) ? [...new Set<string>(b.modulePermissions.filter((m: string) => m in MODULES))] : Prisma.DbNull;
    }
    if ('superAdmin' in b && u.superAdmin) d.superAdmin = !!b.superAdmin;
    // Luôn còn ít nhất một quản trị cấp cao đang làm việc (tránh tự khóa toàn hệ thống).
    if (before?.superAdmin && (role !== 'admin' || work !== 'Đang làm việc' || d.superAdmin === false)) {
      const others = await this.prisma.staff.count({ where: { id: { not: before.id }, superAdmin: true, role: 'admin', workStatus: 'Đang làm việc' } });
      if (!others) throw new BadRequestException('Phải còn ít nhất một quản trị viên cấp cao đang làm việc.');
    }
    const username = str(b.username, 100); const password = str(b.password, 200);
    if (password && password.length < 6) throw new BadRequestException('Mật khẩu tối thiểu 6 ký tự.');
    if (!id && username && !password) throw new BadRequestException('Cần mật khẩu khi cấp tên đăng nhập.');
    const row = id ? await this.prisma.staff.update({ where: { id }, data: d }) : await this.prisma.staff.create({ data: d });
    if (username) {
      const existing = await this.prisma.account.findFirst({ where: { entityId: row.id, role: { in: ROLES_OK } } });
      const clash = await this.prisma.account.findFirst({ where: { username, NOT: existing ? { id: existing.id } : undefined } });
      if (clash) throw new BadRequestException('Tên đăng nhập đã tồn tại trong hệ thống.');
      if (existing) await this.prisma.account.update({ where: { id: existing.id }, data: { username, role, active: work === 'Đang làm việc', ...(password ? { passwordHash: hashPassword(password) } : {}) } });
      else await this.prisma.account.create({ data: { username, passwordHash: hashPassword(password!), role, entityId: row.id } });
    } else if (before) await this.prisma.account.updateMany({ where: { entityId: row.id, role: { in: ROLES_OK } }, data: { role, active: work === 'Đang làm việc' } });
    await this.audit.log(u, id ? 'update' : 'create', 'nhan-vien', row.id, row.fullName);
    return this.get(row.id);
  }
}
@Controller('staff') @StaffOnly()
export class StaffController {
  constructor(private s: StaffService) {}
  @Get() list(@CurrentUser() u: AuthUser, @Query() q: any) { return this.s.list(u, q); }
  @Get('modules') modules(@CurrentUser() u: AuthUser) { return this.s.modules(u); }
  @Get(':id') @Access('nhan-vien') get(@Param('id', ParseIntPipe) id: number) { return this.s.get(id); }
  @Post() @Access('nhan-vien') create(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.save(u, null, b); }
  @Patch(':id') @Access('nhan-vien') update(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.s.save(u, id, b); }
}
@Module({ controllers: [StaffController], providers: [StaffService], exports: [StaffService] })
export class StaffModule {}
