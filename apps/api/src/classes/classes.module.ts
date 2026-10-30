import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Injectable, Module, NotFoundException, Param, ParseIntPipe, Patch, Post, Query } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ScopeService } from '../common/scope.service';
import { AuditService } from '../common/audit.service';
import { Access, AdminOnly, CurrentUser, StaffOnly } from '../auth/decorators';
import { AuthUser, canAccess, isAdmin } from '../auth/access';
import { dateOrNull, intOrNull, reqStr, str } from '../common/util';
import { dbToDate } from '../common/time';
import { LICENSE_CLASSES } from '../common/constants';

@Injectable()
export class ClassesService {
  constructor(private prisma: PrismaService, private scope: ScopeService, private audit: AuditService) {}

  async list(u: AuthUser, q: any) {
    const vis = await this.scope.visibleClassIds(u);
    const where: any = { ...(vis !== null ? { id: { in: vis.length ? vis : [0] } } : {}), ...(q.status ? { status: String(q.status) } : {}) };
    const rows = await this.prisma.class.findMany({ where, orderBy: { id: 'desc' }, include: { course: { select: { title: true } }, theoryTeacher: { select: { fullName: true } }, practiceTeacher: { select: { fullName: true } }, teachers: true, _count: { select: { students: true } } } });
    return rows.map((c) => ({ id: c.id, name: c.name, licenseClass: c.licenseClass, status: c.status, capacity: c.capacity, studentCount: c._count.students, course: c.course?.title ?? null, startDate: dbToDate(c.startDate), endDate: dbToDate(c.endDate), location: c.location, theoryTeacherId: c.theoryTeacherId, practiceTeacherId: c.practiceTeacherId, theoryTeacher: c.theoryTeacher?.fullName ?? null, practiceTeacher: c.practiceTeacher?.fullName ?? null, theoryTeacherIds: c.teachers.filter((t) => t.kind === 'lt').map((t) => t.staffId), practiceTeacherIds: c.teachers.filter((t) => t.kind === 'th').map((t) => t.staffId) }));
  }
  async get(u: AuthUser, id: number) {
    if (!(await this.scope.canSeeClass(u, id))) throw new ForbiddenException('Lớp ngoài phạm vi.');
    const l = (await this.list(u, {})).find((c) => c.id === id); if (!l) throw new NotFoundException('Không tìm thấy lớp.'); return l;
  }
  /** Kiểm tra liên kết và ràng buộc của lớp trước khi ghi (before = lớp hiện có khi sửa). */
  private async check(d: any, body: any, before: any | null) {
    const get = (k: string) => (k in d ? d[k] : before?.[k] ?? null);
    const start = get('startDate'), end = get('endDate');
    if (start && end && end < start) throw new BadRequestException('Ngày bế giảng phải sau ngày khai giảng.');
    if (!['Đang mở', 'Đã kết thúc', 'Tạm dừng'].includes(get('status') ?? 'Đang mở')) throw new BadRequestException('Trạng thái lớp không hợp lệ.');
    if (d.courseId) { const c = await this.prisma.course.findUnique({ where: { id: d.courseId } }); if (!c) throw new BadRequestException('Khóa học không tồn tại.'); const lic = get('licenseClass'); if (lic && c.licenseClass !== lic) throw new BadRequestException(`Hạng của lớp (${lic}) không khớp hạng của khóa học (${c.licenseClass}).`); }
    const ids = [d.theoryTeacherId, d.practiceTeacherId, ...(Array.isArray(body.theoryTeacherIds) ? body.theoryTeacherIds : []), ...(Array.isArray(body.practiceTeacherIds) ? body.practiceTeacherIds : [])].map(Number).filter((n) => n > 0);
    if (ids.length) { const ok = await this.prisma.staff.count({ where: { id: { in: [...new Set(ids)] }, role: 'giao_vien' } }); if (ok !== new Set(ids).size) throw new BadRequestException('Giáo viên được chọn không hợp lệ (phải là nhân sự vai trò giáo viên).'); }
    if (before && 'capacity' in d && d.capacity > 0) { const n = await this.prisma.student.count({ where: { classId: before.id, status: { notIn: ['Nghỉ', 'Lưu trữ'] } } }); if (d.capacity < n) throw new BadRequestException(`Lớp đang có ${n} học viên, không thể đặt sĩ số tối đa thấp hơn.`); }
  }
  private async data(body: any, isNew: boolean) {
    const d: any = {};
    if (isNew || 'name' in body) d.name = reqStr(body.name, 'tên lớp');
    if ('licenseClass' in body) { d.licenseClass = str(body.licenseClass, 20); if (d.licenseClass && !LICENSE_CLASSES.includes(d.licenseClass)) throw new BadRequestException('Hạng đào tạo không hợp lệ.'); }
    for (const k of ['courseId', 'theoryTeacherId', 'practiceTeacherId']) if (k in body) d[k] = intOrNull(body[k]);
    if ('status' in body) d.status = str(body.status, 50) ?? 'Đang mở';
    if ('capacity' in body) d.capacity = Math.max(0, Math.floor(Number(body.capacity) || 0));
    if ('startDate' in body) d.startDate = dateOrNull(body.startDate, 'Ngày khai giảng');
    if ('endDate' in body) d.endDate = dateOrNull(body.endDate, 'Ngày kết thúc');
    if ('location' in body) d.location = str(body.location, 1000);
    return d;
  }
  private async syncTeachers(classId: number, body: any) {
    for (const [key, kind] of [['theoryTeacherIds', 'lt'], ['practiceTeacherIds', 'th']] as const) {
      if (!Array.isArray(body[key])) continue;
      await this.prisma.classTeacher.deleteMany({ where: { classId, kind } });
      const ids = [...new Set(body[key].map(Number).filter((n: number) => n > 0))] as number[];
      if (ids.length) await this.prisma.classTeacher.createMany({ data: ids.map((staffId) => ({ classId, staffId, kind })) });
    }
  }
  async create(u: AuthUser, body: any) {
    if (!isAdmin(u)) throw new ForbiddenException('Chỉ quản trị viên được thêm lớp.');
    const data = await this.data(body, true); await this.check(data, body, null);
    const c = await this.prisma.class.create({ data });
    await this.syncTeachers(c.id, body); await this.audit.log(u, 'create', 'lop-hoc', c.id, c.name); return this.get(u, c.id);
  }
  async update(u: AuthUser, id: number, body: any) {
    const can = isAdmin(u) || (u.role === 'giao_vien' && (await this.scope.canSeeClass(u, id)));
    if (!can) throw new ForbiddenException('Giáo viên chỉ sửa được lớp mình được phân công.');
    // Giáo viên chỉ cập nhật địa điểm và trạng thái; khóa học, giáo viên, sĩ số, ngày do quản trị quyết định.
    if (!isAdmin(u)) body = Object.fromEntries(['location', 'status'].filter((k) => k in body).map((k) => [k, body[k]]));
    const before = await this.prisma.class.findUnique({ where: { id } }); if (!before) throw new NotFoundException('Không tìm thấy lớp.');
    const data = await this.data(body, false); await this.check(data, body, before);
    await this.prisma.class.update({ where: { id }, data });
    if (isAdmin(u)) await this.syncTeachers(id, body);
    await this.audit.log(u, 'update', 'lop-hoc', id); return this.get(u, id);
  }
  async remove(u: AuthUser, id: number) {
    if ((await this.prisma.student.count({ where: { classId: id } })) || (await this.prisma.session.count({ where: { classId: id } }))) throw new BadRequestException('Lớp còn học viên hoặc buổi học, không thể xóa.');
    await this.prisma.class.delete({ where: { id } }); await this.audit.log(u, 'delete', 'lop-hoc', id); return { ok: true };
  }
}

@Controller('classes') @StaffOnly()
export class ClassesController {
  constructor(private s: ClassesService) {}
  @Get() list(@CurrentUser() u: AuthUser, @Query() q: any) { return this.s.list(u, q); }
  @Get(':id') get(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.get(u, id); }
  @Post() create(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.create(u, b); }
  @Patch(':id') update(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.s.update(u, id, b); }
  @Delete(':id') @AdminOnly() remove(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.remove(u, id); }
}

@Module({ controllers: [ClassesController], providers: [ClassesService], exports: [ClassesService] })
export class ClassesModule {}
