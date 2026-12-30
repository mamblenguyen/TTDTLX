import { emitHoSoMoi } from '../common/hook-bus';
import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, NotFoundException, Post, Query } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../common/audit.service';
import { ScopeService } from '../common/scope.service';
import { ProgressService } from '../common/progress.service';
import { CurrentUser, StaffOnly } from '../auth/decorators';
import { AuthUser, canAccess, isAdmin, isStudent } from '../auth/access';
import { dateToDb, dbToDate, nowVN } from '../common/time';
import { withNamedLock } from '../common/lock';
import { IDENTITY_KEYS, centsToDecimal, toCents, validatePerson } from '../common/person';
import { sanitizeText } from '../common/fee-schedule';

const fail = (m: string): never => { throw new BadRequestException(m); };
const dataOf = (s: any): Record<string, any> => (s?.data && typeof s.data === 'object' && !Array.isArray(s.data) ? { ...s.data } : {});
const text = (b: any, k: string, required: boolean, max: number) => {
  const raw = b?.[k] ?? ''; if (typeof raw === 'object') fail(`Dữ liệu ${k} không hợp lệ.`);
  const v = sanitizeText(raw); if ((required && v === '') || v.length > max) fail(`Vui lòng kiểm tra ${k}.`); return v;
};
const idOf = (b: any, k: string): number => { const v = b?.[k]; if (v === undefined || v === '' || v === 0 || v === '0') return 0; if (typeof v === 'object' || !/^[1-9][0-9]{0,17}$/.test(String(v))) fail('Mã đối tượng không hợp lệ: ' + k); return Number(v); };

/** Ghi danh thêm khóa + hồ sơ cá nhân dùng chung (business-enrollment.php, views/business-screen.php mục ghi-danh). Chỉ admin có module ghi-danh. */
@Injectable()
export class EnrollmentService {
  constructor(private prisma: PrismaService, private audit: AuditService, private scope: ScopeService, private progress: ProgressService) {}

  private guard(u: AuthUser, extra?: string) {
    if (isStudent(u) || !canAccess(u, 'ghi-danh') || !isAdmin(u) || (extra && !canAccess(u, extra))) throw new ForbiddenException('Bạn không có quyền thực hiện nghiệp vụ này.');
  }
  private async token(u: AuthUser) { const token = randomBytes(16).toString('hex'); await this.prisma.businessToken.create({ data: { token, actionName: 'enrollment', accountId: u.accountId } }); return token; }
  private async visibleStudent(u: AuthUser, db: any, id: number) {
    const s = id ? await db.student.findUnique({ where: { id } }) : null;
    if (!s) fail('Mã đối tượng không hợp lệ: student_id');
    if (!(await this.scope.canSeeClass(u, s.classId))) fail('Học viên ngoài phạm vi phụ trách.');
    return s;
  }

  /** Các lần ghi danh cùng một người (theo person_id), mới nhất trước. */
  async enrollmentsOf(db: any, student: any) {
    const pid = Number(dataOf(student).person_id) || 0;
    if (!pid) return [student];
    const all = await db.student.findMany({ orderBy: { id: 'desc' } });
    return all.filter((s: any) => Number(dataOf(s).person_id) === pid);
  }

  async overview(u: AuthUser, selected: number) {
    this.guard(u);
    const options = (await this.prisma.student.findMany({ orderBy: { fullName: 'asc' }, select: { id: true, fullName: true, classId: true } }));
    const vis = await this.scope.visibleClassIds(u);
    const students = options.filter((s) => vis === null || (s.classId && vis.includes(s.classId))).map((s) => ({ id: s.id, name: s.fullName }));
    const courses = (await this.prisma.course.findMany({ where: { status: 'publish' }, orderBy: { title: 'asc' }, select: { id: true, title: true } }));
    const classes = (await this.prisma.class.findMany({ where: vis === null ? {} : { id: { in: vis.length ? vis : [0] } }, orderBy: { name: 'asc' }, select: { id: true, name: true } }));
    const out: any = { students, courses: courses.map((c) => ({ id: c.id, name: c.title })), classes: classes.map((c) => ({ id: c.id, name: c.name })), token: await this.token(u), selected: 0 };
    if (!selected) {
      out.profiles = (await this.prisma.student.findMany({ orderBy: { id: 'desc' }, take: 200 })).map((s) => ({ id: s.id, code: s.profileCode ?? '', name: s.fullName, license: s.licenseClass ?? '', status: s.status }));
      return out;
    }
    const s = await this.visibleStudent(u, this.prisma, selected);
    const list = await this.enrollmentsOf(this.prisma, s);
    const names = new Map((await this.prisma.class.findMany({ where: { id: { in: list.map((x: any) => x.classId).filter(Boolean) } }, select: { id: true, name: true } })).map((c) => [c.id, c.name]));
    const paid = new Map<number, number>();
    for (const x of list) { const a = await this.prisma.payment.aggregate({ where: { studentId: x.id }, _sum: { amount: true } }); const d = dataOf(x); paid.set(x.id, (Number(d.openingPaid) || 0) + Number(a._sum.amount ?? 0)); }
    out.selected = selected;
    out.enrollments = list.map((x: any) => ({ id: x.id, code: x.profileCode ?? '', license: x.licenseClass ?? '', className: x.classId ? names.get(x.classId) ?? '' : '', status: x.status, tuition: Number(x.tuitionTotal), paid: paid.get(x.id) ?? 0 }));
    out.person = { name: s.fullName, values: { cccd: s.cccd ?? '', gioi_tinh: s.gender ?? '', ngay_sinh: dbToDate(s.dob), cccd_ngay_cap: dbToDate(s.cccdIssuedAt), cccd_noi_cap: s.cccdIssuedPlace ?? '', sdt: s.phone ?? '', email: s.email ?? '', dia_chi: s.address ?? '', emergency_name: s.emergencyName ?? '', emergency_phone: s.emergencyPhone ?? '' } };
    return out;
  }

  /** person_attach: gắn hồ sơ gốc với một dòng people theo CCCD (không tự gộp hồ sơ khác). */
  private async attach(tx: any, s: any): Promise<number> {
    const d = dataOf(s), pid = Number(d.person_id) || 0;
    if (pid) { if (!(await tx.person.findUnique({ where: { id: pid } }))) fail('Không tìm thấy hồ sơ cá nhân.'); return pid; }
    const cccd = s.cccd ?? '';
    if (!/^[0-9]{12}$/.test(cccd)) fail('Cần CCCD 12 chữ số trước khi ghi danh thêm.');
    const ex = await tx.person.findUnique({ where: { cccd } });
    if (ex && ex.primaryStudentId !== s.id) fail('CCCD đã liên kết một hồ sơ khác. Cần đối soát, không tự gộp.');
    const person = ex ?? await tx.person.create({ data: { primaryStudentId: s.id, cccd, fullName: s.fullName, data: this.identityOf(s) } });
    await tx.student.update({ where: { id: s.id }, data: { data: { ...d, person_id: person.id } } });
    return person.id;
  }
  private identityOf(s: any): Record<string, string> {
    return { cccd: s.cccd ?? '', gioi_tinh: s.gender ?? '', ngay_sinh: dbToDate(s.dob), cccd_ngay_cap: dbToDate(s.cccdIssuedAt), cccd_noi_cap: s.cccdIssuedPlace ?? '', sdt: s.phone ?? '', email: s.email ?? '', dia_chi: s.address ?? '', emergency_name: s.emergencyName ?? '', emergency_phone: s.emergencyPhone ?? '' };
  }

  private async consume(tx: any, b: any) {
    const tok = String(b?.operation_token ?? '');
    if (!/^[a-f0-9]{32}$/.test(tok) || (await tx.businessToken.deleteMany({ where: { token: tok } })).count === 0) fail('Biểu mẫu đã xử lý hoặc hết hạn.');
  }

  /** biz_class: kiểm tra lớp khi xếp (phạm vi, hạng, đang mở, còn chỗ). */
  async checkClass(u: AuthUser, tx: any, classId: number, license: string, exclude = 0) {
    const c = classId ? await tx.class.findUnique({ where: { id: classId } }) : null;
    if (!c) fail('Mã đối tượng không hợp lệ: class_id');
    if (!(await this.scope.canSeeClass(u, classId))) fail('Lớp ngoài phạm vi quản lý.');
    if ((c.licenseClass ?? '') !== license) fail('Hạng của lớp không khớp hồ sơ.');
    if (c.status !== 'Đang mở') fail('Lớp đã kết thúc.');
    const count = await tx.student.count({ where: { classId, id: { not: exclude }, status: { notIn: ['Nghỉ', 'Lưu trữ'] } } });
    if (!(c.capacity > 0 && count < c.capacity)) fail('Lớp chưa có giới hạn sĩ số hoặc đã đủ chỗ.');
  }

  /** biz_enroll: lần ghi danh mới cho người đã có hồ sơ (công nợ, hợp đồng, tiến độ riêng). */
  async enroll(u: AuthUser, b: any) {
    this.guard(u, 'hoc-phi');
    const r = await withNamedLock(this.prisma, 'student-save', async (tx) => {
      await this.consume(tx, b);
      const source = await this.visibleStudent(u, tx, idOf(b, 'student_id'));
      const person = await this.attach(tx, source);
      const courseId = idOf(b, 'course_id');
      const course = courseId ? await tx.course.findUnique({ where: { id: courseId } }) : null;
      if (!course) fail('Mã đối tượng không hợp lệ: course_id');
      const license = String(course.licenseClass ?? '');
      if (license === '') fail('Khóa học chưa có hạng.');
      const classId = idOf(b, 'class_id');
      if (classId) await this.checkClass(u, tx, classId, license);
      const code = text(b, 'profile_code', false, 100);
      if (code && (await tx.student.findFirst({ where: { profileCode: code }, select: { id: true } }))) fail('Mã ghi danh đã tồn tại.');
      const fee = toCents(b?.tuition ?? '0'); if (!fee.ok) return fail(fee.error);
      const sd = dataOf(source);
      const docs = Array.isArray(course.documentRequirements) ? course.documentRequirements : ['CCCD', 'Giấy khám sức khỏe'];
      const data: Record<string, any> = { ...Object.fromEntries(['gks_so', 'gks_ngay_cap', 'gks_co_so', 'gks_han', 'anh_the_id', 'anh_the_private'].filter((k) => k in sd).map((k) => [k, sd[k]])), person_id: person, opening_paid: '0', document_policy: docs, intake_staff: u.entityId, source: text(b, 'source', false, 100), studentRevision: 1, events: [] };
      const created = await tx.student.create({ data: {
        fullName: source.fullName, cccd: source.cccd, gender: source.gender, dob: source.dob, cccdIssuedAt: source.cccdIssuedAt, cccdIssuedPlace: source.cccdIssuedPlace, phone: source.phone, email: source.email, address: source.address, homeProvince: source.homeProvince, pickupSpot: source.pickupSpot, pickupLat: source.pickupLat, pickupLng: source.pickupLng, pickupSpotAt: source.pickupSpotAt,
        emergencyName: source.emergencyName, emergencyPhone: source.emergencyPhone, photoFileId: source.photoFileId, courseId, licenseClass: license, currentLicense: source.currentLicense ?? null, classId: classId || null, status: 'Mới tiếp nhận',
        tuitionTotal: centsToDecimal(fee.value), intakeDate: dateToDb(nowVN().date), data,
      } });
      await tx.student.update({ where: { id: created.id }, data: { profileCode: code || 'HV-' + String(created.id).padStart(6, '0') } });
      const rows = await this.progress.curriculumFor({ curriculumSnapshot: null, courseId, currentLicense: source.currentLicense ?? null, classId: classId || null });
      if (rows.length) await tx.student.update({ where: { id: created.id }, data: { curriculumSnapshot: { rows, takenAt: new Date().toISOString(), courseId, from: '', by: u.entityId } } });
      await this.audit.log(u, 'create', 'ghi-danh', created.id, source.fullName);
      return { id: created.id, message: 'Đã lưu nghiệp vụ.' };
    });
    emitHoSoMoi(r.id);   // lần ghi danh mới là một hồ sơ mới: báo n8n sau khi đã lưu xong
    return r;
  }

  /** biz_person_update: sửa thông tin cá nhân dùng chung và đồng bộ sang mọi lần ghi danh. */
  async personUpdate(u: AuthUser, b: any) {
    this.guard(u);
    return withNamedLock(this.prisma, 'student-save', async (tx) => {
      await this.consume(tx, b);
      const sid = idOf(b, 'student_id');
      const s = await this.visibleStudent(u, tx, sid);
      const personId = await this.attach(tx, s);
      const v = validatePerson(b, nowVN().date); if (!v.ok) return fail(v.error);
      const members = await this.enrollmentsOf(tx, await tx.student.findUniqueOrThrow({ where: { id: s.id } }));
      const dup = await tx.student.findFirst({ where: { cccd: v.value.data.cccd, id: { notIn: members.map((m: any) => m.id) } }, select: { id: true } });
      if (dup) fail('CCCD thuộc một hồ sơ cá nhân khác.');
      const before = await tx.person.findUnique({ where: { id: personId } });
      const d = v.value.data;
      await tx.person.update({ where: { id: personId }, data: { cccd: d.cccd, fullName: v.value.name, data: d } });
      for (const m of members) await tx.student.update({ where: { id: m.id }, data: {
        fullName: v.value.name, cccd: d.cccd, gender: d.gioi_tinh || null, dob: d.ngay_sinh ? dateToDb(d.ngay_sinh) : null, cccdIssuedAt: d.cccd_ngay_cap ? dateToDb(d.cccd_ngay_cap) : null, cccdIssuedPlace: d.cccd_noi_cap || null,
        phone: d.sdt || null, email: d.email || null, address: d.dia_chi || null, emergencyName: d.emergency_name || null, emergencyPhone: d.emergency_phone || null } });
      await this.audit.log(u, 'update', 'ghi-danh', personId, 'Hồ sơ cá nhân', { before, after: { name: v.value.name, data: d } });
      return { id: personId, message: 'Đã lưu nghiệp vụ.' };
    });
  }
}

@Controller('enrollment')
@StaffOnly()
export class EnrollmentController {
  constructor(private s: EnrollmentService) {}
  @Get() overview(@CurrentUser() u: AuthUser, @Query('student_id') sid?: string) { return this.s.overview(u, Math.max(0, parseInt(String(sid ?? '0'), 10) || 0)); }
  @Post('enroll') enroll(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.enroll(u, b); }
  @Post('person-update') person(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.personUpdate(u, b); }
}

export { IDENTITY_KEYS };
