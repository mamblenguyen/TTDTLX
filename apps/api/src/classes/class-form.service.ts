import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, NotFoundException, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ScopeService } from '../common/scope.service';
import { AuditService } from '../common/audit.service';
import { CurrentUser, StaffOnly } from '../auth/decorators';
import { AuthUser, isAdmin } from '../auth/access';
import { dateToDb, dbToDate, nowVN } from '../common/time';
import { sanitizeText } from '../common/fee-schedule';
import { withNamedLock } from '../common/lock';
import { EXAM_PARTS, REQ_KEYS, classTeacherIds, normalizeTeacherPick, teacherIssues, teacherNames, validateClass } from '../common/class-rules';

const fail = (m: string): never => { throw new BadRequestException(m); };
const dataOf = (c: any): Record<string, any> => (c?.data && typeof c.data === 'object' && !Array.isArray(c.data) ? { ...c.data } : {});
const PER_PAGE = 50;

/** Lớp học theo views/lop-hoc.php: danh sách có tìm kiếm + phân trang, form thêm/sửa, lưu có đầy đủ kiểm tra. */
@Injectable()
export class ClassFormService {
  constructor(private prisma: PrismaService, private scope: ScopeService, private audit: AuditService) {}

  /** Giáo viên chỉ sửa được lớp mình được phân công. */
  private async teacherCanEdit(u: AuthUser, id: number) {
    if (u.role !== 'giao_vien' || !u.entityId) return false;
    const c = await this.prisma.class.findUnique({ where: { id }, include: { teachers: true } });
    if (!c) return false;
    return classTeacherIds(c.teachers, { lt: c.theoryTeacherId, th: c.practiceTeacherId }).includes(u.entityId) || Number(dataOf(c).giao_vien_id) === u.entityId;
  }

  async list(u: AuthUser, q: { s?: string; paged?: string }) {
    const vis = await this.scope.visibleClassIds(u);
    const search = String(q.s ?? '').trim();
    const where: any = { ...(vis !== null ? { id: { in: vis.length ? vis : [0] } } : {}), ...(search ? { name: { contains: search } } : {}) };
    const page = Math.max(1, parseInt(String(q.paged ?? '1'), 10) || 1);
    const [total, rows] = await Promise.all([this.prisma.class.count({ where }), this.prisma.class.findMany({ where, orderBy: { id: 'desc' }, take: PER_PAGE, skip: (page - 1) * PER_PAGE, include: { teachers: { include: { staff: { select: { fullName: true } } } }, _count: { select: { students: true } } } })]);
    const out = [];
    for (const c of rows) {
      const names = (k: string) => c.teachers.filter((t) => t.kind === k).map((t) => t.staff.fullName);
      const extra = await this.defaultNames(c);
      out.push({ id: c.id, name: c.name, license: c.licenseClass ?? '', teachers: teacherNames([...new Set([...extra.lt, ...names('lt')])], [...new Set([...extra.th, ...names('th')])]), students: c._count.students, capacity: c.capacity, start: dbToDate(c.startDate), status: c.status || 'Đang mở', canEdit: isAdmin(u) || (await this.teacherCanEdit(u, c.id)) });
    }
    return { isAdmin: isAdmin(u), total, page, perPage: PER_PAGE, search, rows: out };
  }
  private async defaultNames(c: { theoryTeacherId: number | null; practiceTeacherId: number | null }) {
    const ids = [c.theoryTeacherId, c.practiceTeacherId].filter((x): x is number => !!x);
    const m = new Map((await this.prisma.staff.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true } })).map((s) => [s.id, s.fullName]));
    return { lt: c.theoryTeacherId && m.get(c.theoryTeacherId) ? [m.get(c.theoryTeacherId)!] : [], th: c.practiceTeacherId && m.get(c.practiceTeacherId) ? [m.get(c.practiceTeacherId)!] : [] };
  }

  /** Dữ liệu vẽ form thêm/sửa. */
  async form(u: AuthUser, id: number) {
    if (!id && !isAdmin(u)) throw new ForbiddenException('Không có quyền.');
    let c: any = null;
    if (id) {
      c = await this.prisma.class.findUnique({ where: { id }, include: { teachers: true } });
      if (!c) throw new NotFoundException('Không tìm thấy lớp học.');
      if (!isAdmin(u) && !(await this.teacherCanEdit(u, id))) throw new ForbiddenException('Giáo viên chỉ sửa được lớp mình được phân công.');
    }
    const courses = await this.prisma.course.findMany({ where: { status: { in: ['publish', 'draft'] } }, orderBy: { title: 'asc' }, take: 100, select: { id: true, title: true, licenseClass: true, curriculum: true } });
    const teachers = await this.prisma.staff.findMany({ where: { role: 'giao_vien', teacherType: { in: ['Lý thuyết', 'Thực hành', 'Cả hai'] } }, orderBy: { fullName: 'asc' }, select: { id: true, fullName: true } });
    const d = dataOf(c);
    const sel = (k: 'lt' | 'th') => (c ? classTeacherIds(c.teachers, { lt: c.theoryTeacherId, th: c.practiceTeacherId }, k) : []);
    const known = new Set(teachers.map((t) => t.id));
    const extra = [...new Set([...sel('lt'), ...sel('th')])].filter((x) => !known.has(x));
    const more = extra.length ? await this.prisma.staff.findMany({ where: { id: { in: extra } }, select: { id: true, fullName: true } }) : [];
    return {
      id, isAdmin: isAdmin(u),
      values: c ? { name: c.name, courseId: c.courseId ?? 0, license: c.licenseClass ?? '', location: c.location ?? '', start: dbToDate(c.startDate), end: dbToDate(c.endDate), capacity: c.capacity || 30, status: c.status || 'Đang mở', parts: Array.isArray(d.exam_parts) ? d.exam_parts : EXAM_PARTS.map(([k]) => k), req: Object.fromEntries(REQ_KEYS.map((k) => [k, Number(d[k]) || 0])) } : { name: '', courseId: 0, license: '', location: '', start: '', end: '', capacity: 30, status: 'Đang mở', parts: EXAM_PARTS.map(([k]) => k), req: Object.fromEntries(REQ_KEYS.map((k) => [k, 0])) },
      examParts: EXAM_PARTS, teachers: [...teachers, ...more], selected: { lt: sel('lt'), th: sel('th') }, defaults: { lt: c?.theoryTeacherId ?? 0, th: c?.practiceTeacherId ?? 0 },
      courses: courses.map((k) => ({ id: k.id, title: k.title, license: k.licenseClass, curriculum: Array.isArray(k.curriculum) ? k.curriculum : [] })),
    };
  }

  /** Lưu lớp (thêm: id=null). Mọi kiểm tra theo thứ tự của views/lop-hoc.php. */
  async save(u: AuthUser, id: number | null, b: Record<string, any>) {
    if (!id && !isAdmin(u)) throw new ForbiddenException('Không có quyền.');
    if (id && !isAdmin(u) && !(await this.teacherCanEdit(u, id))) fail('Giáo viên chỉ sửa được lớp mình được phân công.');
    const name = sanitizeText(b.ten_lop);
    if (!name) fail('Vui lòng nhập Tên lớp.');
    return withNamedLock(this.prisma, 'calendar-write', async (tx) => {
      const before: any = id ? await tx.class.findUnique({ where: { id }, include: { teachers: true } }) : null;
      if (id && !before) fail('Lớp không hợp lệ.');
      const body: Record<string, any> = { ...b };
      const bd = dataOf(before);
      if (before && !isAdmin(u)) { // giáo viên: khóa học và phân công do quản lý quyết định
        body.course_id = before.courseId ?? 0;
        body.gv_lt_ids = before.teachers.filter((t: any) => t.kind === 'lt').map((t: any) => t.staffId); body.gv_th_ids = before.teachers.filter((t: any) => t.kind === 'th').map((t: any) => t.staffId);
        body.gv_lt_id = before.theoryTeacherId ?? 0; body.gv_th_id = before.practiceTeacherId ?? 0;
      }
      const courseId = Math.max(0, parseInt(String(body.course_id ?? '0'), 10) || 0);
      const course: any = courseId ? await tx.course.findUnique({ where: { id: courseId }, select: { licenseClass: true } }) : null;
      const open: { licenseClass: string }[] = await tx.course.findMany({ where: { status: 'publish' }, select: { licenseClass: true } });
      const today = nowVN().date;
      let existing = null;
      if (before) {
        const statuses = ['Đã duyệt hồ sơ', 'Đang học', 'Bảo lưu', 'Chờ thi', 'Đã thi đạt', 'Đã cấp GPLX'];
        const [students, inTraining, signed] = await Promise.all([
          tx.student.count({ where: { classId: id!, status: { notIn: ['Nghỉ', 'Lưu trữ'] } } }),
          tx.student.count({ where: { classId: id!, status: { in: statuses } } }),
          tx.contract.count({ where: { status: 'signed', studentId: { in: ((await tx.student.findMany({ where: { classId: id! }, select: { id: true } })) as { id: number }[]).map((s) => s.id) } } }),
        ]);
        existing = { grade: before.licenseClass ?? '', students, inTraining, signed, req: Object.fromEntries(REQ_KEYS.map((k) => [k, Number(bd[k]) || 0])), parts: Array.isArray(bd.exam_parts) ? bd.exam_parts : [] };
      }
      const r = validateClass({ ...body, exam_parts: Array.isArray(body.exam_parts) ? body.exam_parts : undefined }, { openLicenses: open.map((o) => o.licenseClass), courseLicense: course?.licenseClass || null, existing });
      if (!r.ok) return fail(r.error);
      const v = r.value;
      // Giáo viên được tick: kiểm tra chuyên môn / hạn giấy phép tại ngày khai giảng
      const staffAll: any[] = await tx.staff.findMany({ where: { role: 'giao_vien' } });
      const byId = new Map<number, any>(staffAll.map((s) => [s.id as number, s]));
      const pickLt = normalizeTeacherPick(body.gv_lt_ids, body.gv_lt_id, new Set(byId.keys())), pickTh = normalizeTeacherPick(body.gv_th_ids, body.gv_th_id, new Set(byId.keys()));
      for (const [ids, kind] of [[pickLt.ids, 'Lý thuyết'], [pickTh.ids, 'Thực hành']] as const) for (const t of ids) {
        const s: any = byId.get(t);
        const issues = teacherIssues({ exists: !!s, type: s?.teacherType ?? '', workStatus: s?.workStatus ?? '', start: dbToDate(s?.employmentStart), end: dbToDate(s?.employmentEnd), permitExpiry: dbToDate(s?.permitExpiry), licenseExpiry: String(dataOf(s).license_expiry ?? ''), specialty: s?.specialty ?? '' }, kind, v.grade, v.from || today);
        if (issues.length) fail(issues.join(' '));
      }
      if (before) { // gỡ giáo viên khỏi lớp khi còn buổi sắp tới
        const old = classTeacherIds(before.teachers, { lt: before.theoryTeacherId, th: before.practiceTeacherId });
        const next = new Set<number>([...(Array.isArray(body.gv_lt_ids) ? body.gv_lt_ids : []), ...(Array.isArray(body.gv_th_ids) ? body.gv_th_ids : [])].map((x: any) => Math.abs(parseInt(String(x), 10)) || 0));
        const msgs: string[] = [];
        for (const t of old.filter((x) => !next.has(x))) {
          const n = await tx.session.count({ where: { classId: id!, teacherId: t, date: { gte: dateToDb(today) } } });
          if (n) msgs.push(`${byId.get(t)?.fullName ?? (await tx.staff.findUnique({ where: { id: t }, select: { fullName: true } }))?.fullName ?? ''} còn ${n} buổi sắp tới của lớp này; hãy đổi giáo viên các buổi đó trước khi gỡ khỏi lớp.`);
        }
        if (msgs.length) fail(msgs.join(' '));
      }
      const legacyHours = !!before && Math.max(...REQ_KEYS.map((k) => Number(bd[k]) || 0)) > 0;
      const data = { ...bd, exam_parts: v.parts, curriculum_mode: legacyHours ? Number(bd.curriculum_mode) || 0 : 1, ...v.req, giao_vien_id: Math.max(0, parseInt(String(body.giao_vien_id ?? bd.giao_vien_id ?? '0'), 10) || 0) };
      const row = { name: name.slice(0, 255), licenseClass: v.grade, courseId, location: sanitizeText(body.san_tap) || null, startDate: dateToDb(v.from), endDate: v.to ? dateToDb(v.to) : null, capacity: v.size, status: v.status, theoryTeacherId: pickLt.def || null, practiceTeacherId: pickTh.def || null, data };
      const saved = id ? await tx.class.update({ where: { id }, data: row }) : await tx.class.create({ data: row });
      await tx.classTeacher.deleteMany({ where: { classId: saved.id } });
      const rows = [...pickLt.ids.map((staffId) => ({ classId: saved.id, staffId, kind: 'lt' })), ...pickTh.ids.map((staffId) => ({ classId: saved.id, staffId, kind: 'th' }))];
      if (rows.length) await tx.classTeacher.createMany({ data: rows });
      await this.audit.log(u, id ? 'update' : 'create', 'lop-hoc', saved.id, name);
      return { id: saved.id, message: id ? 'Đã cập nhật lớp học.' : 'Đã thêm lớp học.' };
    });
  }

  async remove(u: AuthUser, id: number) {
    if (!isAdmin(u)) throw new ForbiddenException('Không có quyền.');
    const c = await this.prisma.class.findUnique({ where: { id } });
    if (!c) throw new BadRequestException('Lớp không hợp lệ.');
    if ((await this.prisma.student.count({ where: { classId: id } })) || (await this.prisma.session.count({ where: { classId: id } }))) throw new BadRequestException('Lớp còn học viên hoặc buổi học, không thể xóa.');
    await this.prisma.class.delete({ where: { id } });
    await this.audit.log(u, 'delete', 'lop-hoc', id, c.name);
    return { message: 'Đã xoá lớp học.' };
  }
}

@Controller('class-form')
@StaffOnly()
export class ClassFormController {
  constructor(private s: ClassFormService) {}
  @Get() list(@CurrentUser() u: AuthUser, @Query() q: any) { return this.s.list(u, q); }
  @Get('new') formNew(@CurrentUser() u: AuthUser) { return this.s.form(u, 0); }
  @Get(':id') form(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.form(u, id); }
  @Post('save') create(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.save(u, null, b); }
  @Post(':id/save') update(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.s.save(u, id, b); }
  @Post(':id/delete') remove(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.remove(u, id); }
}
