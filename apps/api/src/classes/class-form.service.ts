import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, NotFoundException, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ScopeService } from '../common/scope.service';
import { AuditService } from '../common/audit.service';
import { CurrentUser, StaffOnly } from '../auth/decorators';
import { AuthUser, isAdmin, isOffice, isScheduler } from '../auth/access';
import { addDays, dateToDb, dbToDate, isDate, nowVN } from '../common/time';
import { sanitizeText } from '../common/fee-schedule';
import { withNamedLock } from '../common/lock';
import { BranchService } from '../common/branch.service';
import { NotifyService } from '../common/notify.service';
import { LinkKhoaService } from '../common/link-khoa.service';
import { cauLink } from '../common/link-khoa';
import { SettingsService } from '../common/settings.service';
import { KhoaInfo, coMoc, khoaErrors, khoaKhac, khoaOf, normalizeKhoa } from '../common/khoa-info';
import { HoSoKhop, gopNhan, khopDong, parseDanhSach } from '../common/khoa-import';
import { emitKhaiGiang } from '../common/hook-bus';
import { SCHOOLS_KEY, normalizeSchools } from '../common/schools';
import { normalizeN8nRules } from '../common/n8n-jobs';
import { INACTIVE_STATUSES } from '../common/constants';
import { studentChanges } from '../common/student-rules';
import { EXAM_PARTS, REQ_KEYS, classTeacherIds, normalizeTeacherPick, teacherIssues, teacherNames, validateClass } from '../common/class-rules';

import { TEACHER_STAFF } from '../common/teacher-staff';
const fail = (m: string): never => { throw new BadRequestException(m); };
const dataOf = (c: any): Record<string, any> => (c?.data && typeof c.data === 'object' && !Array.isArray(c.data) ? { ...c.data } : {});
const PER_PAGE = 20;

/** Lớp học theo views/lop-hoc.php: danh sách có tìm kiếm + phân trang, form thêm/sửa, lưu có đầy đủ kiểm tra. */
@Injectable()
export class ClassFormService {
  constructor(private prisma: PrismaService, private scope: ScopeService, private audit: AuditService, private branches: BranchService, private notify: NotifyService, private settings: SettingsService, private linkKhoa: LinkKhoaService) {}

  /** Giáo viên chỉ sửa được lớp mình được phân công. */
  private async teacherCanEdit(u: AuthUser, id: number) {
    if (u.role !== 'giao_vien' || !u.entityId) return false;
    const c = await this.prisma.class.findUnique({ where: { id }, include: { teachers: true } });
    if (!c) return false;
    return classTeacherIds(c.teachers, { lt: c.theoryTeacherId, th: c.practiceTeacherId }).includes(u.entityId) || Number(dataOf(c).giao_vien_id) === u.entityId;
  }

  async list(u: AuthUser, q: { s?: string; paged?: string; hang?: string }) {
    const vis = await this.scope.visibleClassIds(u);
    const search = String(q.s ?? '').trim();
    const where: any = { ...(vis !== null ? { id: { in: vis.length ? vis : [0] } } : {}), ...(search ? { name: { contains: search } } : {}) };
    const hangs = String(q.hang ?? '').toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);   // chọn nhiều hạng: B,C,D
    if (hangs.length) where.licenseClass = { in: hangs };
    const page = Math.max(1, parseInt(String(q.paged ?? '1'), 10) || 1);
    const [total, rows] = await Promise.all([this.prisma.class.count({ where }), this.prisma.class.findMany({ where, orderBy: { id: 'desc' }, take: PER_PAGE, skip: (page - 1) * PER_PAGE, include: { teachers: { include: { staff: { select: { fullName: true } } } }, _count: { select: { students: true } } } })]);
    const out = [];
    const schools = normalizeSchools(await this.settings.get(SCHOOLS_KEY, null)), thieu = rows.length ? await this.linkKhoa.chuaTruong({ classIds: rows.filter((c) => (c.status || 'Đang mở') === 'Đang mở').map((c) => c.id) }) : [];
    const bmap = new Map((await this.branches.all()).map((b) => [b.id, b.name]));
    const defId = await this.branches.defaultId();
    for (const c of rows) {
      const names = (k: string) => c.teachers.filter((t) => t.kind === k).map((t) => t.staff.fullName);
      const extra = await this.defaultNames(c);
      out.push({ id: c.id, branch: bmap.get(c.branchId || defId) ?? '', name: c.name, license: c.licenseClass ?? '', teachers: teacherNames([...new Set([...extra.lt, ...names('lt')])], [...new Set([...extra.th, ...names('th')])]), students: c._count.students, capacity: c.capacity, start: dbToDate(c.startDate), status: c.status || 'Đang mở', truong: schools.find((x) => x.id === khoaOf(dataOf(c)).truongId)?.name ?? '', thieuTruong: thieu.filter((x) => x.classId === c.id).length, canEdit: isOffice(u) || (await this.teacherCanEdit(u, c.id)) });
    }
    return { isAdmin: isAdmin(u), canCreate: isOffice(u), total, page, perPage: PER_PAGE, search, rows: out };
  }
  private async defaultNames(c: { theoryTeacherId: number | null; practiceTeacherId: number | null }) {
    const ids = [c.theoryTeacherId, c.practiceTeacherId].filter((x): x is number => !!x);
    const m = new Map((await this.prisma.staff.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true } })).map((s) => [s.id, s.fullName]));
    return { lt: c.theoryTeacherId && m.get(c.theoryTeacherId) ? [m.get(c.theoryTeacherId)!] : [], th: c.practiceTeacherId && m.get(c.practiceTeacherId) ? [m.get(c.practiceTeacherId)!] : [] };
  }

  /** Dữ liệu vẽ form thêm/sửa. */
  async form(u: AuthUser, id: number) {
    if (!id && !isOffice(u)) throw new ForbiddenException('Không có quyền.');
    let c: any = null;
    if (id) {
      c = await this.prisma.class.findUnique({ where: { id }, include: { teachers: true } });
      if (!c) throw new NotFoundException('Không tìm thấy lớp học.');
      if (!isOffice(u) && !(await this.teacherCanEdit(u, id))) throw new ForbiddenException('Giáo viên chỉ sửa được lớp mình được phân công.');
    }
    const courses = await this.prisma.course.findMany({ where: { status: { in: ['publish', 'draft'] } }, orderBy: { title: 'asc' }, take: 100, select: { id: true, title: true, licenseClass: true, curriculum: true } });
    const teachers = await this.prisma.staff.findMany({ where: { AND: [TEACHER_STAFF] }, orderBy: { fullName: 'asc' }, select: { id: true, fullName: true } });
    const d = dataOf(c);
    // Lớp mới: điền sẵn khóa học của lớp tạo gần nhất và ngày khai giảng = thứ Hai tới, để người dùng gần như chỉ cần chọn học viên.
    let defCourse = 0, defStart = '';
    if (!c) {
      const last = await this.prisma.class.findFirst({ where: { courseId: { not: null } }, orderBy: { id: 'desc' }, select: { courseId: true } });
      defCourse = last?.courseId && courses.some((k) => k.id === last.courseId) ? last.courseId : (courses.length === 1 ? courses[0].id : 0);
      const t = nowVN().date, dow = new Date(t + 'T12:00:00Z').getUTCDay();   // 0 = Chủ nhật
      defStart = addDays(t, ((8 - dow) % 7) || 7);
    }
    const classNames = (await this.prisma.class.findMany({ select: { name: true }, take: 3000 })).map((x) => x.name);
    const sel = (k: 'lt' | 'th') => (c ? classTeacherIds(c.teachers, { lt: c.theoryTeacherId, th: c.practiceTeacherId }, k) : []);
    const known = new Set(teachers.map((t) => t.id));
    const extra = [...new Set([...sel('lt'), ...sel('th')])].filter((x) => !known.has(x));
    const more = extra.length ? await this.prisma.staff.findMany({ where: { id: { in: extra } }, select: { id: true, fullName: true } }) : [];
    return {
      classNames, id, isAdmin: isAdmin(u), canAssign: isOffice(u),   // quản trị và Sắp lịch xếp / gỡ học viên được cả khi tạo lớp lẫn lớp có sẵn
      khoa: khoaOf(d), truongs: normalizeSchools(await this.settings.get(SCHOOLS_KEY, null)).map((s) => ({ id: s.id, name: s.name, coLink: !!s.link })), tinKhaiGiangBat: normalizeN8nRules(await this.settings.get('n8n_rules', null)).loaiBat.thong_bao_khoa === true,
      studentsOnly: !!id && isScheduler(u),   // Sắp lịch mở lớp có sẵn: xếp / gỡ học viên và sửa thông tin khóa, không sửa phần còn lại
      values: c ? { name: c.name, courseId: c.courseId ?? 0, license: c.licenseClass ?? '', location: c.location ?? '', start: dbToDate(c.startDate), end: dbToDate(c.endDate), capacity: c.capacity || 30, status: c.status || 'Đang mở', parts: Array.isArray(d.exam_parts) ? d.exam_parts : EXAM_PARTS.map(([k]) => k), req: Object.fromEntries(REQ_KEYS.map((k) => [k, Number(d[k]) || 0])) } : { name: '', courseId: defCourse, license: '', location: '', start: defStart, end: '', capacity: 30, status: 'Đang mở', parts: EXAM_PARTS.map(([k]) => k), req: Object.fromEntries(REQ_KEYS.map((k) => [k, 0])) },
      branch: c ? c.branchId || (await this.branches.defaultId()) : (await this.branches.options(u)).current, branchOptions: (await this.branches.options(u)).branches,
      candidates: isOffice(u) ? await this.candidates(id) : [],
      owners: isOffice(u) ? await this.owners() : [], defaultOwner: isScheduler(u) ? u.entityId : 0,
      examParts: EXAM_PARTS, teachers: [...teachers, ...more], selected: { lt: sel('lt'), th: sel('th') }, defaults: { lt: c?.theoryTeacherId ?? 0, th: c?.practiceTeacherId ?? 0 },
      courses: courses.map((k) => ({ id: k.id, title: k.title, license: k.licenseClass, curriculum: Array.isArray(k.curriculum) ? k.curriculum : [] })),
    };
  }

  /** Người sắp lịch (người phụ trách hồ sơ) để lọc danh sách học viên khi xếp lớp. */
  private async owners() {
    const rows = await this.prisma.staff.findMany({ where: { role: 'sap_lich', workStatus: { not: 'Ngừng công tác' } }, orderBy: { fullName: 'asc' }, select: { id: true, fullName: true } });
    return rows.map((r) => ({ id: r.id, name: r.fullName }));
  }

  /** Học viên có thể xếp vào lớp (xếp từ MỚI đến CŨ): chưa nghỉ/lưu trữ và chưa thuộc lớp nào (hoặc đang ở lớp này). Bộ lọc hạng/khóa/chi nhánh/người sắp lịch làm ở trình duyệt; chi nhánh chỉ để lọc, không ràng buộc việc xếp lớp. */
  private async candidates(classId: number) {
    const defId = await this.branches.defaultId();
    const rows = await this.prisma.student.findMany({ where: { status: { notIn: ['Nghỉ', 'Lưu trữ'] }, OR: [{ classId: null }, ...(classId ? [{ classId }] : [])] }, orderBy: { id: 'desc' }, take: 5000, select: { id: true, fullName: true, phone: true, licenseClass: true, courseId: true, branchId: true, classId: true, ownerId: true, cccd: true, data: true } });
    // Học viên đã có điểm danh trong lớp này thì không gỡ khỏi lớp được (sẽ làm sai tiến độ học)
    const attended = new Set<number>(classId ? (await this.prisma.attendance.findMany({ where: { session: { classId } }, select: { studentId: true }, distinct: ['studentId'] })).map((a) => a.studentId) : []);
    return rows.map((s) => ({ id: s.id, name: s.fullName, phone: s.phone ?? '', license: s.licenseClass ?? '', course: s.courseId ?? 0, branch: s.branchId || defId, owner: s.ownerId ?? 0, cccd: s.cccd ?? '', inClass: s.classId === classId && !!classId, locked: s.classId === classId && !!classId && attended.has(s.id), nhan: Array.isArray(dataOf(s).nhan) ? dataOf(s).nhan.map(String) : [], uuTien: dataOf(s).uuTien === true }));
  }

  /** Dữ kiện giáo viên dùng để kiểm tra chuyên môn / giấy phép / thời gian công tác. */
  private factsOf(s: any) {
    return { exists: !!s, type: s?.teacherType ?? '', workStatus: s?.workStatus ?? '', start: dbToDate(s?.employmentStart), end: dbToDate(s?.employmentEnd), permitExpiry: dbToDate(s?.permitExpiry), licenseExpiry: String(dataOf(s).license_expiry ?? ''), specialty: s?.specialty ?? '' };
  }

  /** Giáo viên có thể gắn vào lớp (còn làm việc và trong thời gian công tác tại ngày khai giảng; không phân lý thuyết / thực hành) và lý do của những người bị loại. Dùng cho nút "Chọn tất cả giáo viên phù hợp". */
  async eligibleTeachers(u: AuthUser, q: { kind?: string; license?: string; date?: string }) {
    if (!isOffice(u)) throw new ForbiddenException('Không có quyền.');
    const license = sanitizeText(q.license ?? ''), date = isDate(String(q.date ?? '')) ? String(q.date) : nowVN().date;
    const rows: any[] = await this.prisma.staff.findMany({ where: { AND: [TEACHER_STAFF] }, orderBy: { fullName: 'asc' } });
    const eligible: number[] = [], skipped: { id: number; name: string; reasons: string[] }[] = [];
    for (const t of rows) {
      const issues = teacherIssues({ ...this.factsOf(t), type: '' }, 'Lý thuyết', license, date);
      if (issues.length) skipped.push({ id: t.id, name: t.fullName, reasons: issues }); else eligible.push(t.id);
    }
    return { eligible, skipped };
  }

  /** Lưu lớp (thêm: id=null). Mọi kiểm tra theo thứ tự của views/lop-hoc.php. */
  async save(u: AuthUser, id: number | null, b: Record<string, any>) {
    if (!id && !isOffice(u)) throw new ForbiddenException('Không có quyền.');
    if (id && !isOffice(u) && !(await this.teacherCanEdit(u, id))) fail('Giáo viên chỉ sửa được lớp mình được phân công.');
    if (id && isScheduler(u)) return this.saveStudentsOnly(u, id, b);   // Sắp lịch: xếp / gỡ học viên và sửa thông tin khóa, phần còn lại của lớp giữ nguyên
    const name = sanitizeText(b.ten_lop);
    if (!name) fail('Vui lòng nhập Tên lớp.');
    const gone: { id: number; name: string }[] = [];
    const res = await withNamedLock(this.prisma, 'calendar-write', async (tx) => {
      const before: any = id ? await tx.class.findUnique({ where: { id }, include: { teachers: true } }) : null;
      if (id && !before) fail('Lớp không hợp lệ.');
      const body: Record<string, any> = { ...b };
      const bd = dataOf(before);
      if (before && !isAdmin(u)) { // giáo viên: khóa học và phân công do quản lý quyết định
        body.course_id = before.courseId ?? 0;
        body.gv_lt_ids = before.teachers.filter((t: any) => t.kind === 'lt').map((t: any) => t.staffId); body.gv_th_ids = before.teachers.filter((t: any) => t.kind === 'th').map((t: any) => t.staffId);
        body.gv_lt_id = before.theoryTeacherId ?? 0; body.gv_th_id = before.practiceTeacherId ?? 0;
      }
      // Một danh sách giáo viên chung cho lớp (không phân lý thuyết / thực hành): danh sách tick và người mặc định áp dụng cho cả hai loại buổi.
      if (body.gv_th_ids !== undefined && body.gv_lt_ids === undefined) { body.gv_lt_ids = body.gv_th_ids; body.gv_lt_id = body.gv_th_id; }
      if (before && isAdmin(u) && body.gv_lt_ids === undefined && body.gv_lt_id === undefined) { // form không còn ô giáo viên lý thuyết: giữ nguyên giá trị cũ
        body.gv_lt_ids = before.teachers.filter((t: any) => t.kind === 'lt').map((t: any) => t.staffId); body.gv_lt_id = before.theoryTeacherId ?? 0;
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
      const staffAll: any[] = await tx.staff.findMany({ where: { AND: [TEACHER_STAFF] } });
      const byId = new Map<number, any>(staffAll.map((s) => [s.id as number, s]));
      const pickLt = normalizeTeacherPick(body.gv_lt_ids, body.gv_lt_id, new Set(byId.keys())), pickTh = normalizeTeacherPick(body.gv_th_ids, body.gv_th_id, new Set(byId.keys()));
      for (const [ids, kind] of [[pickLt.ids, 'Lý thuyết'], [pickTh.ids, 'Thực hành']] as const) for (const t of ids) {
        const s: any = byId.get(t);
        const issues = teacherIssues({ ...this.factsOf(s), type: '' }, 'Lý thuyết', v.grade, v.from || today);   // gắn vào lớp không xét chuyên môn / giấy phép; các điều đó kiểm tra khi xếp từng buổi
        if (issues.length) fail(`${s?.fullName ? s.fullName + ': ' : ''}${issues.join(' ')}`);   // nêu rõ giáo viên nào chưa phù hợp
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
      // Thông tin khóa (trường, ngày mốc, tháng thi): chỉ quản trị / sắp lịch; form không gửi các ô này (vd. giáo viên) thì giữ nguyên.
      const khoa = isOffice(u) ? await this.khoaTuForm(khoaOf(bd), body) : khoaOf(bd);
      const data = { ...bd, khoa, exam_parts: v.parts, curriculum_mode: legacyHours ? Number(bd.curriculum_mode) || 0 : 1, ...v.req, giao_vien_id: Math.max(0, parseInt(String(body.giao_vien_id ?? bd.giao_vien_id ?? '0'), 10) || 0) };
      const row = { name: name.slice(0, 255), licenseClass: v.grade, courseId, location: sanitizeText(body.san_tap) || null, startDate: dateToDb(v.from), endDate: v.to ? dateToDb(v.to) : null, capacity: v.size, status: v.status, theoryTeacherId: pickLt.def || null, practiceTeacherId: pickTh.def || null, data,
        branchId: before && !String(body.chi_nhanh ?? '') ? before.branchId : await this.branches.pick(body.chi_nhanh, before?.branchId ?? 0) };
      const saved = id ? await tx.class.update({ where: { id }, data: row }) : await tx.class.create({ data: row });
      await tx.classTeacher.deleteMany({ where: { classId: saved.id } });
      const rows = [...pickLt.ids.map((staffId) => ({ classId: saved.id, staffId, kind: 'lt' })), ...pickTh.ids.map((staffId) => ({ classId: saved.id, staffId, kind: 'th' }))];
      if (rows.length) await tx.classTeacher.createMany({ data: rows });
      const removed = id && isAdmin(u) ? await this.removeStudents(tx, u, saved, body.go_hoc_vien_ids, today, gone) : 0;
      const assigned = isAdmin(u) || !id ? await this.assignStudents(tx, u, saved, body.hoc_vien_ids, v.size, today) : 0;
      await this.audit.log(u, id ? 'update' : 'create', 'lop-hoc', saved.id, name);
      return { id: saved.id, message: (id ? 'Đã cập nhật lớp học' : 'Đã thêm lớp học') + this.studentTail(assigned, removed) };
    });
    return this.sauKhiLuu(res, gone);
  }

  /** Sau khi lưu: báo người bị gỡ, gửi link học online cho học viên đã biết trường; thêm câu cho nhân viên biết việc gửi link. */
  private async sauKhiLuu<T extends { id: number; message: string }>(res: T, gone: { id: number; name: string }[]): Promise<T> {
    const link = await this.linkTail(res.id, gone.map((g) => g.id));
    await this.tellRemoved(res.id, gone);
    return { ...res, message: res.message + link };
  }
  private async linkTail(classId: number, them: number[] = []): Promise<string> { return cauLink(await this.linkKhoa.doiChieuKhoa(classId, them)) + (await this.linkKhoa.nhacTruong(classId)); }

  /** Thông tin khóa từ form; ô nào form không gửi thì giữ giá trị cũ. Sai thì báo lỗi, không lưu gì. */
  private async khoaTuForm(cu: KhoaInfo, b: Record<string, any>): Promise<KhoaInfo> {
    const o = { truongId: 'khoa_truong_id', ltOnline: 'khoa_lt_online', datTu: 'khoa_dat_tu', thiThang: 'khoa_thi_thang', thiTn: 'khoa_thi_tn', thiSh: 'khoa_thi_sh', ghiChu: 'khoa_ghi_chu' } as const;
    if (!Object.values(o).some((k) => k in b)) return cu;
    const inp = Object.fromEntries(Object.entries(o).map(([k, f]) => [k, f in b ? b[f] : cu[k as keyof typeof o]]));
    const errs = khoaErrors(inp, normalizeSchools(await this.settings.get(SCHOOLS_KEY, null)));
    if (errs.length) fail(errs.join(' '));
    const moi = normalizeKhoa({ ...cu, ...inp });
    return khoaKhac(cu, moi) ? { ...moi, suaLuc: new Date().toISOString() } : moi;
  }

  private studentTail(assigned: number, removed: number): string {
    const parts = [assigned ? `xếp ${assigned} học viên vào lớp` : '', removed ? `gỡ ${removed} học viên khỏi lớp` : ''].filter(Boolean);
    return parts.length ? ' và ' + parts.join(', ') + '.' : '.';
  }

  /** Sắp lịch mở lớp có sẵn: xếp thêm / gỡ học viên và sửa thông tin khóa (trường, ngày, ghi chú); tên lớp, khóa học, giáo viên giữ nguyên. */
  private async saveStudentsOnly(u: AuthUser, id: number, b: Record<string, any>) {
    const gone: { id: number; name: string }[] = [];
    const res = await withNamedLock(this.prisma, 'calendar-write', async (tx) => {
      const cls: any = await tx.class.findUnique({ where: { id } });
      if (!cls) return fail('Lớp không hợp lệ.');
      const today = nowVN().date;
      const removed = await this.removeStudents(tx, u, cls, b.go_hoc_vien_ids, today, gone);
      const assigned = await this.assignStudents(tx, u, cls, b.hoc_vien_ids, cls.capacity, today);
      const cu = khoaOf(cls.data), khoa = await this.khoaTuForm(cu, b), doi = khoaKhac(cu, khoa);
      if (doi) await tx.class.update({ where: { id }, data: { data: { ...dataOf(cls), khoa } } });
      if (assigned || removed || doi) await this.audit.log(u, 'update', 'lop-hoc', cls.id, cls.name + (doi ? ' (sửa thông tin khóa)' : ''));
      return { id: cls.id, message: (doi ? 'Đã cập nhật thông tin khóa' : 'Đã cập nhật danh sách học viên của lớp') + this.studentTail(assigned, removed) };
    });
    return this.sauKhiLuu(res, gone);
  }

  /** Báo cho học viên vừa bị gỡ khỏi lớp (sau khi lưu thành công), để họ không bất ngờ khi lịch học biến mất. */
  private async tellRemoved(classId: number, gone: { id: number; name: string }[]) {
    if (!gone.length) return;
    const c = await this.prisma.class.findUnique({ where: { id: classId }, select: { name: true } });
    for (const s of gone) await this.notify.send('hoc_vien', s.id, 'schedule', `Bạn không còn thuộc lớp ${c?.name ?? ''}`, `Trung tâm đã gỡ bạn khỏi lớp ${c?.name ?? ''} nên lịch học của lớp này không còn hiển thị. Vui lòng liên hệ trung tâm hoặc người phụ trách hồ sơ nếu cần xếp lớp khác.`, `class-remove-${classId}-${s.id}-${Date.now()}`).catch(() => false);
  }

  /** Gỡ học viên khỏi lớp (quản trị, Sắp lịch). Chặn khi học viên đã có điểm danh trong lớp (làm sai tiến độ) hoặc còn buổi sắp tới xếp riêng cho học viên. Không cần lý do. */
  private async removeStudents(tx: any, u: AuthUser, cls: any, raw: unknown, today: string, gone: { id: number; name: string }[]): Promise<number> {
    const ids = [...new Set((Array.isArray(raw) ? raw : raw === undefined || raw === '' ? [] : [raw]).map((x: any) => parseInt(String(x), 10) || 0).filter((x: number) => x > 0))];
    if (!ids.length) return 0;
    const students: any[] = await tx.student.findMany({ where: { id: { in: ids }, classId: cls.id } });
    if (students.length !== ids.length) fail('Có học viên không còn thuộc lớp này. Hãy tải lại trang rồi thử lại.');
    const attended = new Set<number>((await tx.attendance.findMany({ where: { studentId: { in: ids }, session: { classId: cls.id } }, select: { studentId: true }, distinct: ['studentId'] })).map((a: any) => a.studentId));
    if (attended.size) fail(`Không gỡ được ${students.filter((s) => attended.has(s.id)).map((s) => s.fullName).join(', ')}: đã có điểm danh trong lớp này, gỡ sẽ làm sai tiến độ học. Nếu học viên đã nghỉ học, hãy đổi trạng thái ở hồ sơ học viên.`);
    for (const s of students) {
      const own = await tx.session.count({ where: { classId: cls.id, studentId: s.id, date: { gte: dateToDb(today) } } });
      if (own) fail(`Không gỡ được ${s.fullName}: còn ${own} buổi sắp tới xếp riêng cho học viên này. Hãy hủy hoặc đổi các buổi đó trước.`);
    }
    for (const s of students) {
      await tx.sessionParticipant.deleteMany({ where: { studentId: s.id, session: { classId: cls.id, date: { gte: dateToDb(today) } } } });   // bỏ khỏi danh sách tham gia các buổi sắp tới của lớp
      const d = dataOf(s);
      d.events = [...(Array.isArray(d.events) ? d.events : []), { at: new Date().toISOString(), actor: u.entityId, name: s.fullName, reason: 'Gỡ khỏi lớp từ form lớp học', changes: studentChanges({ classId: s.classId, licenseClass: s.licenseClass, status: s.status }, { classId: null, licenseClass: s.licenseClass, status: s.status }) }];
      d.studentRevision = (Number(d.studentRevision) || 0) + 1;
      await tx.student.update({ where: { id: s.id }, data: { classId: null, classJoinedAt: null, data: d } });
      await this.audit.log(u, 'update', 'hoc-vien', s.id, s.fullName, { class_id: null, reason: 'Gỡ khỏi lớp từ form lớp học' });
      gone.push({ id: s.id, name: s.fullName });
    }
    return students.length;
  }

  /** Xếp học viên vào lớp ngay trong form lớp (quản trị hoặc Sắp lịch). Vi phạm bất kỳ điều kiện nào → báo lỗi nêu tên và lý do, không lưu gì (giao dịch bị hủy). */
  private async assignStudents(tx: any, u: AuthUser, cls: any, raw: unknown, capacity: number, today: string): Promise<number> {
    const ids = [...new Set((Array.isArray(raw) ? raw : raw === undefined || raw === '' ? [] : [raw]).map((x: any) => parseInt(String(x), 10) || 0).filter((x: number) => x > 0))];
    if (!ids.length) return 0;
    const students: any[] = await tx.student.findMany({ where: { id: { in: ids } } });
    const byId = new Map<number, any>(students.map((s) => [s.id, s]));
    const toAdd: any[] = [];
    for (const id of ids) {
      const s = byId.get(id);
      if (!s) return fail('Hồ sơ học viên không hợp lệ hoặc ngoài phạm vi quyền của bạn.');
      if (s.classId === cls.id) continue; // đã trong lớp: giữ nguyên (chuyển lớp làm ở hồ sơ học viên)
      const why = (m: string) => fail(`Học viên ${s.fullName}: ${m}`);
      if (['Nghỉ', 'Lưu trữ'].includes(s.status)) why(`đang ở trạng thái ${s.status}, không xếp lớp được.`);
      if ((s.licenseClass ?? '') !== (cls.licenseClass ?? '')) why(`hạng ${s.licenseClass || 'chưa chọn'} khác hạng ${cls.licenseClass || ''} của lớp.`);
      if (s.courseId && cls.courseId && s.courseId !== cls.courseId) why('thuộc khóa học khác với khóa của lớp.');
      if (s.classId) why('đã thuộc một lớp khác (chuyển lớp thực hiện ở hồ sơ học viên).');
      toAdd.push(s);
    }
    if (!toAdd.length) return 0;
    const current = await tx.student.count({ where: { classId: cls.id, status: { notIn: ['Nghỉ', 'Lưu trữ'] } } });
    if (capacity > 0 && current + toAdd.length > capacity) fail(`Sĩ số vượt mức tối đa ${capacity}: lớp đang có ${current} học viên, chọn thêm ${toAdd.length}.`);
    for (const s of toAdd) {
      const d = dataOf(s);
      d.events = [...(Array.isArray(d.events) ? d.events : []), { at: new Date().toISOString(), actor: u.entityId, name: s.fullName, reason: 'Xếp lớp từ form lớp học', changes: studentChanges({ classId: s.classId, licenseClass: s.licenseClass, status: s.status }, { classId: cls.id, licenseClass: s.licenseClass, status: s.status }) }];
      d.studentRevision = (Number(d.studentRevision) || 0) + 1;
      await tx.student.update({ where: { id: s.id }, data: { classId: cls.id, courseId: s.courseId ?? cls.courseId ?? null, classJoinedAt: dateToDb(today), data: d } });
      await this.audit.log(u, 'update', 'hoc-vien', s.id, s.fullName, { class_id: cls.id, reason: 'Xếp lớp từ form lớp học' });
    }
    return toAdd.length;
  }

  /**
   * Bấm "Gửi tin khai giảng": tăng đợt của khóa; mỗi học viên đang học trong lớp có một việc `thong_bao_khoa` mới trong API 1
   * (mã việc có số đợt nên gửi lại được). Gửi cho người CHƯA nhận, không tăng đợt: xem KhoaTinService. Tin gồm ngày lý thuyết online, ngày chạy DAT, tháng thi, link + tài khoản treo giờ.
   */
  async guiTinKhoa(u: AuthUser, id: number) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch được gửi tin khai giảng.');
    const c = await this.prisma.class.findUnique({ where: { id }, select: { id: true, name: true, data: true, status: true } });
    if (!c) throw new NotFoundException('Không tìm thấy lớp học.');
    if (!(await this.scope.canSeeClass(u, id))) throw new ForbiddenException('Lớp ngoài phạm vi quản lý.');
    const k = khoaOf(c.data);
    if (!coMoc(k)) fail('Hãy nhập ít nhất một ngày mốc của khóa (lý thuyết online, chạy DAT hoặc ngày thi) và lưu lớp trước khi gửi.');
    const n = await this.prisma.student.count({ where: { classId: id, status: { notIn: INACTIVE_STATUSES } } });
    if (!n) fail('Lớp chưa có học viên đang học để gửi tin.');
    const next = { ...khoaOf(c.data), dot: k.dot + 1, guiLuc: new Date().toISOString() }, d = dataOf(c);
    await this.prisma.class.update({ where: { id }, data: { data: { ...d, khoa: next } as any } });
    await this.audit.log(u, 'update', 'lop-hoc', id, `Gửi tin khai giảng đợt ${next.dot} cho ${n} học viên`);
    const rules = normalizeN8nRules(await this.settings.get('n8n_rules', null)), on = rules.loaiBat.thong_bao_khoa === true, ngay = on && !!rules.xacNhanLich.webhookKhoa;
    if (ngay) emitKhaiGiang(id);   // gửi ngay qua webhook (chạy nền)
    return { ok: true, dot: next.dot, soHocVien: n, loaiTinBat: on, guiNgay: ngay, message: `Đã tạo tin khai giảng đợt ${next.dot} cho ${n} học viên của lớp ${c.name}. ` + (ngay ? 'Đang gửi ngay qua webhook n8n; việc nào chưa gửi được sẽ vào danh sách việc lúc 8h05.' : 'n8n nhận ở lần lấy việc kế tiếp.') + (on ? '' : ' Lưu ý: loại tin "Tin khai giảng khóa" đang TẮT ở Mốc nhắc việc cho n8n; bật lên thì n8n mới nhận được.') };
  }

  /**
   * Nhập danh sách học viên của khóa (dán từ Excel / Google Sheet): khớp với hồ sơ (CCCD > SĐT > họ tên + ngày sinh), xếp vào lớp và ghi nhãn / ưu tiên.
   * `apply` không bật = chỉ xem trước (không ghi gì).
   */
  async nhapDanhSach(u: AuthUser, id: number, body: any) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch được nhập danh sách lớp.');
    const cls = await this.prisma.class.findUnique({ where: { id } });
    if (!cls) throw new NotFoundException('Không tìm thấy lớp học.');
    if (!(await this.scope.canSeeClass(u, id))) throw new ForbiddenException('Lớp ngoài phạm vi quản lý.');
    const rows = parseDanhSach(String(body?.text ?? '').slice(0, 300000));
    if (!rows.length) fail('Không đọc được dòng học viên nào. Hãy dán cột họ tên (kèm ngày sinh nếu có) từ Excel.');
    if (rows.length > 500) fail('Mỗi lần nhập tối đa 500 dòng.');
    const apply = body?.apply === true || body?.apply === 'true';
    const all = await this.prisma.student.findMany({ where: { status: { notIn: ['Nghỉ', 'Lưu trữ'] } }, select: { id: true, fullName: true, dob: true, cccd: true, phone: true, licenseClass: true, courseId: true, classId: true }, take: 30000 });
    const byId = new Map(all.map((s) => [s.id, s]));
    const ho: HoSoKhop[] = all.map((s) => ({ id: s.id, ten: s.fullName, ngaySinh: dbToDate(s.dob) || '', cccd: s.cccd ?? '', sdt: s.phone ?? '', trongLop: s.classId === id, lopKhac: !!s.classId && s.classId !== id }));
    const seen = new Set<number>(), items = rows.map((r) => {
      const m = khopDong(r, ho), base = { dong: r.dong, ten: r.ten, uuTien: r.uuTien, nhan: r.nhan };
      if (m.kieu === 'khong_thay') return { ...base, trangThai: 'khong_thay', hoSoId: 0, hoSo: '' };
      if (m.kieu === 'nhieu') return { ...base, trangThai: 'nhieu', hoSoId: 0, hoSo: `${m.ids.length} hồ sơ trùng, cần ngày sinh hoặc CCCD` };
      const s = byId.get(m.id)!, hs = { hoSoId: s.id, hoSo: s.fullName };
      if (m.kieu === 'lop_khac') return { ...base, trangThai: 'lop_khac', ...hs };
      if (seen.has(s.id)) return { ...base, trangThai: 'trung', ...hs };
      seen.add(s.id);
      if (m.trongLop) return { ...base, trangThai: 'da_trong_lop', ...hs };
      if ((s.licenseClass ?? '') !== (cls.licenseClass ?? '')) return { ...base, trangThai: 'sai_hang', ...hs };
      if (s.courseId && cls.courseId && s.courseId !== cls.courseId) return { ...base, trangThai: 'sai_khoa_hoc', ...hs };
      return { ...base, trangThai: 'xep_moi', ...hs };
    });
    const dem = (t: string) => items.filter((x) => x.trangThai === t).length, tongKet = { xepMoi: dem('xep_moi'), daTrongLop: dem('da_trong_lop'), khongXep: items.length - dem('xep_moi') - dem('da_trong_lop') };
    if (!apply) return { items, tongKet, applied: false, message: `Đọc được ${items.length} dòng: ${tongKet.xepMoi} học viên sẽ được xếp mới, ${tongKet.daTrongLop} đã trong lớp, ${tongKet.khongXep} dòng không xếp được.` };
    const rowOf = new Map(items.filter((x) => x.hoSoId && ['xep_moi', 'da_trong_lop'].includes(x.trangThai)).map((x) => [x.hoSoId, x]));
    await withNamedLock(this.prisma, 'calendar-write', async (tx) => {
      const today = nowVN().date, fresh: any = await tx.class.findUnique({ where: { id } });
      await this.assignStudents(tx, u, fresh, items.filter((x) => x.trangThai === 'xep_moi').map((x) => x.hoSoId), fresh.capacity, today);
      for (const [sid, x] of rowOf) {
        if (!x.nhan.length && !x.uuTien) continue;
        const s: any = await tx.student.findUnique({ where: { id: sid } }); if (!s) continue;
        const d = dataOf(s), nhan = gopNhan(d.nhan, x.nhan);
        if (JSON.stringify(nhan) === JSON.stringify(d.nhan ?? []) && (!x.uuTien || d.uuTien === true)) continue;
        d.nhan = nhan; if (x.uuTien) d.uuTien = true;
        await tx.student.update({ where: { id: sid }, data: { data: d } });
      }
    });
    await this.audit.log(u, 'update', 'lop-hoc', id, `Nhập danh sách: xếp ${tongKet.xepMoi} học viên mới, ${tongKet.daTrongLop} đã trong lớp`);
    return { items, tongKet, applied: true, message: `Đã xếp ${tongKet.xepMoi} học viên vào lớp ${cls.name}${tongKet.khongXep ? `; ${tongKet.khongXep} dòng chưa xếp được (xem chi tiết bên dưới)` : ''}.` + (await this.linkTail(id)) };
  }

  /** Sửa nhãn và cờ ưu tiên của một học viên trong lớp. */
  async suaNhan(u: AuthUser, id: number, body: any) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch được sửa nhãn.');
    if (!(await this.scope.canSeeClass(u, id))) throw new ForbiddenException('Lớp ngoài phạm vi quản lý.');
    const sid = parseInt(String(body?.studentId ?? '0'), 10) || 0, s: any = sid ? await this.prisma.student.findFirst({ where: { id: sid, classId: id } }) : null;
    if (!s) fail('Học viên không thuộc lớp này.');
    const nhan = gopNhan([], String(body?.nhan ?? '').split(/[,;\n]/).map((x) => x.trim()).filter(Boolean)), d = dataOf(s);
    d.nhan = nhan; if (body?.uuTien === true || body?.uuTien === 'true') d.uuTien = true; else delete d.uuTien;
    await this.prisma.student.update({ where: { id: sid }, data: { data: d } });
    await this.audit.log(u, 'update', 'hoc-vien', sid, s.fullName, { nhan, uuTien: d.uuTien === true });
    return { ok: true, nhan, uuTien: d.uuTien === true };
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
  @Get('eligible-teachers') eligible(@CurrentUser() u: AuthUser, @Query() q: any) { return this.s.eligibleTeachers(u, q); }
  @Get(':id') form(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.form(u, id); }
  @Post('save') create(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.save(u, null, b); }
  @Post(':id/save') update(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.s.save(u, id, b); }
  @Post(':id/nhap-danh-sach') nhapDanhSach(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.s.nhapDanhSach(u, id, b); }
  @Post(':id/nhan-hoc-vien') suaNhan(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.s.suaNhan(u, id, b); }
  @Post(':id/gui-tin-khoa') guiTinKhoa(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.guiTinKhoa(u, id); }
  @Post(':id/delete') remove(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.remove(u, id); }
}
