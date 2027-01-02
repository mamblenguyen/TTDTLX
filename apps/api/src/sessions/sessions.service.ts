import { lessonEndsOf } from './pickup-info';
import { DAT_CAT, SRC_TAY, datChoThay, ganDiemDen } from '../common/diem-den';
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Gear, studentGear, teachesEvening } from '../common/auto-limits';
import { sheetBusySlots } from '../common/sheet-busy';
import { PrismaService } from '../prisma/prisma.service';
import { ScopeService } from '../common/scope.service';
import { AuditService } from '../common/audit.service';
import { NotifyService } from '../common/notify.service';
import { SettingsService } from '../common/settings.service';
import { PRACTICE_CONFIG_KEY, PracticeConfig, SAN_THO, canJoinSession, normalizePracticeConfig } from '../common/practice';
import { AuthUser, isAdmin, isOffice, isStudent } from '../auth/access';
import { withNamedLock } from '../common/lock';
import { ACTIVE_FOR_TRAINING, INACTIVE_STATUSES, PRACTICE_CATEGORIES, SESSION_CATEGORIES, SESSION_LOCK, SESSION_TYPES } from '../common/constants';
import { Candidate, RowSession, SlotLite, StudentCtx, availabilityErrors, categoryOf, sessionConflicts, simulationCategory, offRangesOf, teacherIssues, vehicleErrors } from '../common/rules';
import { dateToDb, dbToDate, isDate, isHM, nowVN, toMinutes } from '../common/time';
import { intOrNull, str } from '../common/util';
import { norm } from '../common/time';
import { LichEvent, emitLich, snapOf } from '../common/lich-bus';

type Db = any;

export interface SessionInput {
  classId?: number | null; teacherId?: number | null; vehicleId?: number | null; date: string; startTime: string; endTime: string; type: string;
  category?: string | null; content?: string | null; location?: string | null; room?: string | null; km?: number;
  /** Điểm đến (tỉnh) của buổi DAT; undefined = giữ nguyên khi sửa (các thao tác kéo / ghép thêm học viên không gửi trường này). */
  destination?: string | null;
  studentId?: number | null; participantIds?: number[]; excludedIds?: number[]; guestIds?: number[]; requestId?: number | null; allocationMode?: string | null;
}

/** Dùng nội bộ để thoát giao dịch sau khi kiểm tra thử (không ghi). */
class DryRunDone extends Error {}

@Injectable()
export class SessionsService {
  constructor(private prisma: PrismaService, private scope: ScopeService, private audit: AuditService, private notify: NotifyService, private settings: SettingsService) {}

  async practiceConfig(): Promise<PracticeConfig> { return normalizePracticeConfig(await this.settings.get(PRACTICE_CONFIG_KEY, null)); }

  /** Buổi sân thô chưa điểm danh trong khoảng ngày (kèm danh sách học viên), để ghép thêm người. */
  async sanThoGroups(db: Db, where: { from: string; to: string; teacherId?: number; vehicleId?: number; start?: string; end?: string }, category: string = SAN_THO) {
    const rows = await db.session.findMany({ where: { type: 'Thực hành', category, date: { gte: dateToDb(where.from), lte: dateToDb(where.to) }, attendance: { none: {} },
      ...(where.teacherId ? { teacherId: where.teacherId } : {}), ...(where.vehicleId ? { vehicleId: where.vehicleId } : {}), ...(where.start ? { startTime: where.start } : {}), ...(where.end ? { endTime: where.end } : {}) },
      orderBy: [{ date: 'asc' }, { startTime: 'asc' }], include: { participants: true, teacher: { select: { fullName: true } }, vehicle: { select: { plateNumber: true, name: true } }, class: { select: { licenseClass: true } } } });
    return rows.map((r: any) => ({ ...r, members: [...new Set<number>([...(r.studentId ? [r.studentId] : []), ...r.participants.filter((p: any) => p.kind === 'participant').map((p: any) => p.studentId)])] }));
  }

  /**
   * Ghép học viên vào buổi sân thô đã có (trong giao dịch đang mở): kiểm tra lại toàn bộ quy tắc của buổi với danh sách mới
   * (trùng lịch, giới hạn số học viên…). Học viên khác lớp được thêm như "khách" của buổi.
   */
  async joinGroupTx(tx: Db, u: AuthUser, sessionId: number, studentId: number) {
    const cur = await tx.session.findUnique({ where: { id: sessionId }, include: { participants: true } });
    if (!cur || cur.type !== 'Thực hành' || !canJoinSession(cur.category)) throw new BadRequestException('Không tìm thấy buổi học nhóm.');
    if (await tx.attendance.count({ where: { sessionId } })) throw new BadRequestException('Buổi đã điểm danh, không ghép thêm được.');
    if (this.isPast(dbToDate(cur.date), cur.startTime)) throw new BadRequestException('Buổi học nhóm đã bắt đầu hoặc đã qua.');
    const by = (k: string) => cur.participants.filter((p: any) => p.kind === k).map((p: any) => p.studentId as number);
    const members = [...new Set<number>([...(cur.studentId ? [cur.studentId] : []), ...by('participant')])];
    if (members.includes(studentId)) throw new BadRequestException('Học viên đã có trong buổi này.');
    const st = await tx.student.findUnique({ where: { id: studentId }, select: { classId: true } });
    const guests = [...by('guest'), ...(st && cur.classId && st.classId !== cur.classId ? [studentId] : [])];   // buổi chưa gắn lớp: không ai là khách
    if (cur.category === DAT_CAT) await ganDiemDen(tx, { ids: [sessionId] });   // ghi nhận điểm đến theo người thứ nhất TRƯỚC khi thêm người thứ hai
    const v = await this.validate(tx, u, { classId: cur.classId, teacherId: cur.teacherId, vehicleId: cur.vehicleId, date: dbToDate(cur.date), startTime: cur.startTime, endTime: cur.endTime, type: cur.type, category: cur.category, content: cur.content, location: cur.location, room: cur.room, km: Number(cur.km), participantIds: [...members, studentId], excludedIds: by('excluded'), guestIds: guests, allocationMode: cur.allocationMode, requestId: cur.requestId }, sessionId);
    await tx.sessionParticipant.deleteMany({ where: { sessionId } });
    await tx.session.update({ where: { id: sessionId }, data: { ...v.data, participants: { create: v.participants } } });
    return sessionId;
  }
  async joinGroup(u: AuthUser, sessionId: number, studentId: number) {
    await this.withLock((tx) => this.joinGroupTx(tx, u, sessionId, studentId));
    await this.audit.log(u, 'update', 'lich-hoc', sessionId, `Ghép học viên #${studentId} vào buổi học nhóm`);
    return this.get(u, sessionId);
  }

  /** Chạy trong giao dịch có khóa toàn cục để hai người không xếp trùng cùng lúc (tương đương GET_LOCK của bản cũ). */
  async withLock<T>(fn: (tx: Db) => Promise<T>): Promise<T> {
    return withNamedLock(this.prisma, SESSION_LOCK.replace(/^dtlx-/, ''), fn);
  }

  /** Như slotsOf, kèm các khung thầy BẬN theo Google Sheet: chỉ dùng cho việc TỰ XẾP (đặt giờ, link đăng ký, xếp trọn gói), không dùng khi người sắp lịch xếp tay. */
  async slotsOfAuto(db: Db, teacherId: number, date: string): Promise<SlotLite[]> { return [...(await this.slotsOf(db, teacherId, date)), ...sheetBusySlots(teacherId, date)]; }

  /** Khóa ghép DAT: chỉ học viên cùng hạng VÀ cùng loại số mới học chung một buổi. */
  async datKeyOf(db: Db, studentId: number): Promise<string> {
    const st = await db.student.findUnique({ where: { id: studentId }, select: { licenseClass: true, classId: true } });
    const cls = st?.classId ? await db.class.findUnique({ where: { id: st.classId }, select: { licenseClass: true } }) : null;
    return `${cls?.licenseClass ?? st?.licenseClass ?? ''}|${(await this.gearOf(db, studentId)) ?? ''}`;
  }

  /** Loại số học viên đăng ký học: theo khóa học của hồ sơ (không có thì khóa của lớp) và hạng. */
  async gearOf(db: Db, studentId: number): Promise<Gear> {
    const st = await db.student.findUnique({ where: { id: studentId }, select: { courseId: true, classId: true, licenseClass: true } });
    if (!st) return null;
    const cls = st.classId ? await db.class.findUnique({ where: { id: st.classId }, select: { courseId: true, licenseClass: true } }) : null;
    const courseId = st.courseId ?? cls?.courseId ?? null;
    const course = courseId ? await db.course.findUnique({ where: { id: courseId }, select: { title: true } }) : null;
    return studentGear(cls?.licenseClass ?? st.licenseClass, course?.title);
  }
  /** Những thầy KHÔNG nhận dạy buổi tối (chỉ dùng khi hệ thống tự chọn). */
  async noEveningTeachers(db: Db, ids: number[]): Promise<Set<number>> {
    const rows = ids.length ? await db.staff.findMany({ where: { id: { in: ids } }, select: { id: true, data: true } }) : [];
    return new Set(rows.filter((r: any) => !teachesEvening(r.data)).map((r: any) => r.id as number));
  }

  slotsOf(db: Db, teacherId: number, date: string): Promise<SlotLite[]> {
    return db.teacherSlot.findMany({ where: { teacherId, status: 'approved', dateFrom: { lte: dateToDb(date) }, dateTo: { gte: dateToDb(date) } } })
      .then((rows: any[]) => rows.map((s) => ({ slotType: s.slotType, timeFrom: s.timeFrom, timeTo: s.timeTo, dateFrom: dbToDate(s.dateFrom), dateTo: dbToDate(s.dateTo), weekdays: s.weekdays, status: s.status })));
  }

  /**
   * Quét các buổi từ `fromDate` trở đi và liệt kê mọi trường hợp TRÙNG GIỜ: cùng giáo viên, cùng xe, hoặc cùng một học viên ở hai buổi.
   * Dùng làm lưới an toàn sau khi xếp hàng loạt; kết quả rỗng nghĩa là lịch không có chỗ nào trùng.
   */
  async findConflicts(fromDate: string, limit = 50): Promise<string[]> {
    const rows = await this.prisma.session.findMany({ where: { date: { gte: dateToDb(fromDate) } }, include: { participants: true, teacher: { select: { fullName: true } }, vehicle: { select: { plateNumber: true } } }, orderBy: [{ date: 'asc' }, { startTime: 'asc' }] });
    const members = (r: any): number[] => [...new Set<number>([...(r.studentId ? [r.studentId] : []), ...r.participants.filter((p: any) => p.kind === 'participant' || p.kind === 'guest' || p.kind === 'confirmed').map((p: any) => p.studentId)])];
    const byDay = new Map<string, any[]>(); for (const r of rows) { const k = dbToDate(r.date); byDay.set(k, [...(byDay.get(k) ?? []), r]); }
    const out: string[] = [], label = (r: any) => `#${r.id} ${r.startTime}–${r.endTime}`;
    for (const [day, list] of byDay) for (let i = 0; i < list.length && out.length < limit; i++) for (let j = i + 1; j < list.length && out.length < limit; j++) {
      const a = list[i], b = list[j];
      if (!(toMinutes(a.startTime) < toMinutes(b.endTime) && toMinutes(b.startTime) < toMinutes(a.endTime))) continue;
      const d = day.split('-').reverse().join('/');
      if (a.teacherId && a.teacherId === b.teacherId) out.push(`Giáo viên ${a.teacher?.fullName ?? a.teacherId} bị trùng giờ ngày ${d}: buổi ${label(a)} và ${label(b)}.`);
      if (a.vehicleId && a.vehicleId === b.vehicleId) out.push(`Xe ${a.vehicle?.plateNumber ?? a.vehicleId} bị trùng giờ ngày ${d}: buổi ${label(a)} và ${label(b)}.`);
      const ma = members(a), shared = members(b).filter((x) => ma.includes(x));
      if (shared.length) out.push(`Học viên #${shared[0]} có hai buổi trùng giờ ngày ${d}: ${label(a)} và ${label(b)}.`);
    }
    return out;
  }

  /** Các buổi trong ngày dưới dạng RowSession (để kiểm tra xung đột). */
  async dayRows(db: Db, date: string, excludeId = 0): Promise<RowSession[]> {
    const rows = await db.session.findMany({ where: { date: dateToDb(date), ...(excludeId ? { id: { not: excludeId } } : {}) }, include: { participants: true, attendance: { select: { studentId: true } }, class: { select: { name: true } } } });
    return rows.map((r: any) => ({
      id: r.id, dat: r.type === 'Thực hành' && r.category === 'duong_truong', label: `${r.class?.name ?? 'buổi #' + r.id} ${r.startTime}–${r.endTime}`, date, classId: r.classId, teacherId: r.teacherId, vehicleId: r.vehicleId, start: r.startTime, end: r.endTime, room: r.room,
      studentId: r.studentId, participants: r.participants.filter((p: any) => p.kind === 'participant').map((p: any) => p.studentId), excluded: r.participants.filter((p: any) => p.kind === 'excluded').map((p: any) => p.studentId),
      guests: r.participants.filter((p: any) => p.kind === 'guest').map((p: any) => p.studentId), attended: r.attendance.map((a: any) => a.studentId),
    }));
  }

  async studentsCtx(db: Db, ids: number[]): Promise<Map<number, StudentCtx>> {
    const rows = ids.length ? await db.student.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true, classId: true, classJoinedAt: true } }) : [];
    return new Map(rows.map((s: any) => [s.id, { id: s.id, name: s.fullName, classId: s.classId, joinedAt: dbToDate(s.classJoinedAt) || null }]));
  }

  /** Kiểm tra toàn bộ quy tắc rồi trả về dữ liệu đã chuẩn hóa (hoặc ném lỗi tiếng Việt). */
  /** `relax.noVehicle`: cho phép buổi thực hành chưa có xe (buổi nhập từ Google Sheet, dòng trên Sheet không ghi biển số). Mọi quy tắc khác vẫn áp dụng. */
  async validate(db: Db, u: AuthUser, input: SessionInput, existingId = 0, relax: { noVehicle?: boolean } = {}) {
    if (isStudent(u)) throw new ForbiddenException('Bạn không có quyền xếp lịch.');
    const date = input.date, start = input.startTime, end = input.endTime, type = input.type;
    if (!isDate(date)) throw new BadRequestException('Ngày học không hợp lệ.');
    if (!isHM(start) || !isHM(end)) throw new BadRequestException('Cần nhập đầy đủ giờ bắt đầu và kết thúc hợp lệ (24 giờ, HH:MM).');
    if (start >= end) throw new BadRequestException('Giờ kết thúc phải sau giờ bắt đầu, trong cùng ngày.');
    if (!(SESSION_TYPES as readonly string[]).includes(type)) throw new BadRequestException('Loại buổi học không hợp lệ.');
    const classId = intOrNull(input.classId);
    const cls = classId ? await db.class.findUnique({ where: { id: classId } }) : null;
    // Lớp là tùy chọn với buổi thực hành (xếp riêng cho học viên); các loại buổi khác vẫn phải thuộc một lớp.
    if (classId ? !cls : type !== 'Thực hành') throw new BadRequestException('Lớp không hợp lệ hoặc ngoài phạm vi phụ trách.');
    if (classId && !(await this.scope.canSeeClass(u, classId))) throw new ForbiddenException('Lớp không hợp lệ hoặc ngoài phạm vi phụ trách.');
    // Hạng để kiểm tra thầy / xe: hạng của lớp; không có lớp thì lấy hạng học viên đăng ký.
    // Mọi học viên trong buổi đều phải hợp thầy và xe: kiểm tra theo TỪNG hạng (không chỉ hạng của người đầu tiên) khi buổi không gắn lớp.
    const ids0 = [...(input.participantIds ?? []), ...(input.studentId ? [input.studentId] : [])].map(Number).filter((n) => n > 0);
    const hangs: (string | null)[] = cls ? [cls.licenseClass ?? null] : [...new Set((await db.student.findMany({ where: { id: { in: ids0 } }, select: { licenseClass: true } })).map((r: any) => (r.licenseClass ?? null) as string | null))];
    if (!hangs.length) hangs.push(null);
    const teacherId = intOrNull(input.teacherId);
    if (!teacherId) throw new BadRequestException('Cần chọn giáo viên hợp lệ.');
    if (!isOffice(u) && teacherId !== u.entityId) throw new ForbiddenException('Giáo viên chỉ được xếp lịch dạy của chính mình trong lớp phụ trách.');
    const t = await db.staff.findUnique({ where: { id: teacherId } });
    const kind = type === 'Thực hành' ? 'Thực hành' : 'Lý thuyết';
    const issues = [...new Set(hangs.flatMap((hang) => teacherIssues(t && { id: t.id, role: t.role, workStatus: t.workStatus, teacherType: t.teacherType, specialty: t.specialty, permitExpiry: dbToDate(t.permitExpiry) || null, employmentStart: dbToDate(t.employmentStart) || null, employmentEnd: dbToDate(t.employmentEnd) || null }, kind, hang, date)))];
    if (issues.length) throw new BadRequestException(issues.join(' '));
    const av = availabilityErrors(await this.slotsOf(db, teacherId, date), date, start, end);
    if (av.length) throw new BadRequestException(av.join(' '));
    // học viên / hạng mục
    let studentIds = [...new Set([...(input.participantIds ?? []), ...(input.studentId ? [input.studentId] : [])].map(Number).filter((n) => n > 0))];
    const excluded = (input.excludedIds ?? []).map(Number).filter((n) => n > 0), guests = (input.guestIds ?? []).map(Number).filter((n) => n > 0);
    let category = str(input.category, 40) ?? '';
    let vehicleId = intOrNull(input.vehicleId);
    if (type === 'Thực hành') {
      if (!studentIds.length && input.category !== 'thi_thu') throw new BadRequestException('Buổi thực hành cần chọn ít nhất một học viên.');   // buổi thi thử được tạo trước, thêm học viên sau
      if (!category) throw new BadRequestException('Chọn hạng mục thực hành (sa hình, đường trường DAT hoặc thi thử).');
      if (!(PRACTICE_CATEGORIES as readonly string[]).includes(category)) throw new BadRequestException('Buổi thực hành chỉ thuộc sa hình, đường trường (DAT) hoặc thi thử.');
      if (!vehicleId && category !== 'thi_thu' && !relax.noVehicle) throw new BadRequestException('Buổi thực hành cần chọn xe tập lái.');
      if (vehicleId) {
      const v = await db.vehicle.findUnique({ where: { id: vehicleId } });
      const ve = [...new Set(hangs.flatMap((hang) => vehicleErrors(v && { plateNumber: v.plateNumber, licenseClass: v.licenseClass, inspectionExpiry: dbToDate(v.inspectionExpiry) || null, insuranceExpiry: dbToDate(v.insuranceExpiry) || null, permitExpiry: dbToDate(v.permitExpiry) || null, trainingOff: (v.data as any)?.training_off === true, offRanges: offRangesOf((v.data as any)?.off_ranges) }, hang, date, input.startTime, input.endTime)))];
      if (ve.length) throw new BadRequestException(ve.join(' '));
      }
    } else {
      if (category && SESSION_CATEGORIES[category]?.[1] !== type) throw new BadRequestException('Hạng mục không phù hợp loại buổi học.');
      category = category || (type === 'Mô phỏng' ? simulationCategory(input.content) : type === 'Lý thuyết' ? 'ly_thuyet' : 'thi');
      if (type !== 'Thực hành' && vehicleId) vehicleId = vehicleId; // xe không bắt buộc
    }
    if (category && SESSION_CATEGORIES[category]?.[1] !== type) throw new BadRequestException('Hạng mục không phù hợp loại buổi học.');
    const students = await this.studentsCtx(db, [...studentIds, ...excluded, ...guests]);
    for (const id of studentIds) {
      const s = await db.student.findUnique({ where: { id }, select: { fullName: true, classId: true, status: true } });
      if (!s) throw new BadRequestException('Học viên không hợp lệ.');
      if (classId && !guests.includes(id) && s.classId !== classId) throw new BadRequestException(`Học viên ${s.fullName} không thuộc lớp đã chọn.`);
      if (INACTIVE_STATUSES.includes(s.status)) throw new BadRequestException(`Học viên ${s.fullName} đang bảo lưu/nghỉ/đã lưu trữ.`);
    }
    if (category === SAN_THO && studentIds.length > (await this.practiceConfig()).sanThoMax) throw new BadRequestException(`Buổi sân thô tối đa ${(await this.practiceConfig()).sanThoMax} học viên.`);
    const cand: Candidate = { classId, teacherId, vehicleId, date, start, end, room: type === 'Thực hành' ? '' : str(input.room, 100), studentIds: type === 'Thực hành' ? studentIds : studentIds };
    const conflicts = sessionConflicts(cand, await this.dayRows(db, date, existingId), students);
    if (conflicts.length) throw new BadRequestException(conflicts.join(' '));
    return {
      data: { classId, teacherId, vehicleId, studentId: type === 'Thực hành' && studentIds.length === 1 ? studentIds[0] : null, date: dateToDb(date), startTime: start, endTime: end, type, category: category || null,
        content: str(input.content, 1000), location: str(input.location, 1000) ?? cls?.location ?? null, ...(input.destination !== undefined && category === 'duong_truong' ? await this.destData(db, existingId, str(input.destination, 100) ?? null) : {}), room: cand.room || null, km: Number(input.km ?? 0) || 0, allocationMode: input.allocationMode ?? (type === 'Thực hành' ? 'individual' : null), requestId: input.requestId ?? null },
      participants: [...studentIds.map((id) => ({ studentId: id, kind: 'participant' })), ...excluded.map((id) => ({ studentId: id, kind: 'excluded' })), ...guests.map((id) => ({ studentId: id, kind: 'guest' }))],
    };
  }

  /** Điểm đến do nhân viên gửi lên: chọn một tỉnh = "tay" (không tự gán đè); để trống = tự động; gửi lại đúng giá trị đang có = giữ nguyên nguồn. */
  private async destData(db: Db, existingId: number, den: string | null): Promise<{ destination: string | null; destinationSrc?: string | null }> {
    if (!den) return { destination: null, destinationSrc: null };
    const cur = existingId ? await db.session.findUnique({ where: { id: existingId }, select: { destination: true } }) : null;
    return cur && String(cur.destination ?? '') === den ? { destination: den } : { destination: den, destinationSrc: SRC_TAY };
  }

  /** Kiểm tra thử một buổi (chưa lưu): trả lỗi nếu trùng thầy, xe, học viên, ngoài khung dạy, thầy không đủ điều kiện… */
  async dryValidate(u: AuthUser, input: SessionInput, relax: { noVehicle?: boolean } = {}): Promise<{ ok: boolean; message: string }> {
    if (isDate(String(input.date)) && isHM(String(input.startTime)) && this.isPast(String(input.date), String(input.startTime))) return { ok: false, message: 'Không thể xếp vào thời điểm đã qua.' };
    try { await this.validate(this.prisma as any, u, input, 0, relax); return { ok: true, message: '' }; }
    catch (e: any) { return { ok: false, message: String(e?.response?.message ?? e?.message ?? 'Không xếp được') }; }
  }

  private async hasAttendance(db: Db, id: number) { return (await db.attendance.count({ where: { sessionId: id } })) > 0; }

  /** Giờ bắt đầu đã qua (giờ Việt Nam) thì không xếp mới và không đổi sang mốc đó. */
  private isPast(date: string, start: string) { const n = nowVN(); return date < n.date || (date === n.date && toMinutes(start) < n.minutes); }

  /** `quiet`: không báo giáo viên từng buổi (nơi gọi sẽ gửi một tin tổng hợp, vd. xếp trọn gói). */
  /** allowPast: chỉ dùng cho nhập lịch đã học từ Google Sheet (quản trị); mọi quy tắc khác vẫn kiểm tra. */
  async create(u: AuthUser, input: SessionInput, opts: { quiet?: boolean; noVehicle?: boolean; allowPast?: boolean } = {}) {
    if (!opts.allowPast && isDate(String(input.date)) && isHM(String(input.startTime)) && this.isPast(String(input.date), String(input.startTime))) throw new BadRequestException('Không thể xếp lịch vào thời điểm đã qua. Hãy chọn ngày giờ từ hiện tại trở đi.');
    const id = await this.withLock(async (tx) => {
      const v = await this.validate(tx, u, input, 0, { noVehicle: opts.noVehicle });
      const s = await tx.session.create({ data: { ...v.data, participants: { create: v.participants } } });
      if (s.category === DAT_CAT) await ganDiemDen(tx, { ids: [s.id] });   // điểm đến theo tỉnh nơi ở của học viên
      return s.id;
    });
    await this.audit.log(u, 'create', 'lich-hoc', id);
    if (!opts.quiet) { const dd = await datChoThay(this.prisma, id).catch(() => ''); await this.notifyTeacher(input.teacherId!, 'Lịch dạy mới', `Buổi ${input.type} ngày ${input.date} ${input.startTime}–${input.endTime}${dd ? '. ' + dd : ''}`, `ses-${id}-new`); }
    return this.get(u, id);
  }

  /**
   * Nhập lịch học thực hành từ Google Sheet LLV (chỉ quản trị): buổi đã qua và buổi chưa có xe vẫn nhập được, KHÔNG gửi thông báo cho ai.
   * Mọi quy tắc khác vẫn kiểm tra (trùng lịch thầy / học viên, hạng, giờ làm…). Đã có buổi cùng ngày, giờ bắt đầu, cùng hạng mục của học viên thì bỏ qua (không tạo trùng).
   * dryRun: chỉ kiểm tra, không ghi.
   */
  async importFromSheet(u: AuthUser, body: any) {
    const items: any[] = Array.isArray(body?.items) ? body.items.slice(0, 200) : [], dryRun = body?.dryRun === true, out: any[] = [];
    for (const [i, it] of items.entries()) {
      const ids = [...new Set((Array.isArray(it?.studentIds) ? it.studentIds : []).map(Number).filter((n: number) => n > 0))] as number[];
      const input: SessionInput = { teacherId: Number(it?.teacherId) || 0, vehicleId: Number(it?.vehicleId) || 0, date: String(it?.date ?? ''), startTime: String(it?.startTime ?? ''), endTime: String(it?.endTime ?? ''),
        type: 'Thực hành', category: String(it?.category ?? ''), participantIds: ids, content: String(it?.content ?? 'Nhập từ Google Sheet (LLV)').slice(0, 1000), location: it?.location ? String(it.location).slice(0, 1000) : null, allocationMode: 'individual' };
      const row = { i, date: input.date, start: input.startTime, studentIds: ids, category: input.category };
      if (!ids.length || !isDate(input.date) || !isHM(input.startTime) || !isHM(input.endTime) || !['san_tho', 'duong_truong', 'sa_hinh', 'thi_thu'].includes(String(input.category))) { out.push({ ...row, ok: false, message: 'Thiếu học viên, ngày giờ hoặc hạng mục (san_tho, duong_truong, sa_hinh, thi_thu).' }); continue; }
      const dup = await this.prisma.session.findFirst({ where: { date: dateToDb(input.date), startTime: input.startTime, category: input.category, OR: [{ studentId: { in: ids } }, { participants: { some: { studentId: { in: ids }, kind: 'participant' } } }] }, select: { id: true } });
      if (dup) { out.push({ ...row, ok: true, skipped: true, sessionId: dup.id, message: 'Đã có buổi này, bỏ qua.' }); continue; }
      if (dryRun) {
        try { await this.withLock(async (tx) => { await this.validate(tx, u, input, 0, { noVehicle: true }); throw new DryRunDone(); }); }
        catch (e: any) { if (e instanceof DryRunDone) { out.push({ ...row, ok: true, message: 'Hợp lệ (chưa ghi).' }); continue; } out.push({ ...row, ok: false, message: String(e?.message ?? e) }); continue; }
      }
      try { const s: any = await this.create(u, input, { quiet: true, noVehicle: true, allowPast: true }); out.push({ ...row, ok: true, sessionId: s.id, message: 'Đã tạo.' }); }
      catch (e: any) { out.push({ ...row, ok: false, message: String(e?.message ?? e) }); }
    }
    return { dryRun, created: out.filter((x) => x.ok && x.sessionId && !x.skipped).length, results: out };
  }

  async update(u: AuthUser, id: number, input: SessionInput, relax: { noVehicle?: boolean } = {}) {
    let ev: LichEvent | null = null;
    await this.withLock(async (tx) => {
      const cur = await tx.session.findUnique({ where: { id } });
      if (!cur) throw new NotFoundException('Không tìm thấy buổi học.');
      if (!isOffice(u) && cur.teacherId !== u.entityId) throw new ForbiddenException('Buổi học không hợp lệ hoặc ngoài phạm vi phụ trách.');
      if (await this.hasAttendance(tx, id)) throw new BadRequestException('Buổi đã điểm danh: không đổi hoặc hủy trực tiếp để giữ chính xác tiến độ.');
      const curDate = dbToDate(cur.date), moved = String(input.date) !== curDate || String(input.startTime) !== cur.startTime || String(input.endTime) !== cur.endTime;
      if (moved) {
        if (this.isPast(curDate, cur.startTime)) throw new BadRequestException('Buổi học đã diễn ra, không thể đổi ngày giờ.');
        if (isDate(String(input.date)) && isHM(String(input.startTime)) && this.isPast(String(input.date), String(input.startTime))) throw new BadRequestException('Không thể đổi lịch sang thời điểm đã qua. Hãy chọn ngày giờ từ hiện tại trở đi.');
      }
      const v = await this.validate(tx, u, input, id, relax);
      if (moved) { const ps = await tx.sessionParticipant.findMany({ where: { sessionId: id, kind: { in: ['participant', 'guest'] } }, select: { studentId: true } }); const sids = [...new Set<number>([...(cur.studentId ? [cur.studentId] : []), ...ps.map((p: any) => p.studentId)])]; if (sids.length) ev = { suKien: 'doi', studentIds: sids, nguon: 'nhan_vien', cu: snapOf(cur) }; }
      await tx.sessionParticipant.deleteMany({ where: { sessionId: id } });
      await tx.session.update({ where: { id }, data: { ...v.data, requestId: v.data.requestId ?? cur.requestId, participants: { create: v.participants } } });
      if (v.data.category === DAT_CAT) await ganDiemDen(tx, { ids: [id] });   // sửa/kéo lịch không làm mất liên kết với đơn đăng ký (sheet LLV dựa vào đó)
    });
    await this.audit.log(u, 'update', 'lich-hoc', id);
    if (ev) { const after = await this.prisma.session.findUnique({ where: { id } }); if (after) emitLich({ ...(ev as LichEvent), moi: snapOf(after) }); }   // tin xác nhận đổi lịch (nếu bật)
    return this.get(u, id);
  }

  /** quiet: nơi gọi (Lịch) tự gửi thông báo theo lớp và học viên nên không báo thêm lần nữa. */
  /** khongBao: không báo học viên (thông báo app + tin xác nhận Zalo); thầy vẫn được báo. */
  async remove(u: AuthUser, id: number, opts: { quiet?: boolean; khongBao?: boolean } = {}) {
    let gone: any = null;
    await this.withLock(async (tx) => {
      const cur = await tx.session.findUnique({ where: { id } });
      if (!cur) throw new NotFoundException('Không tìm thấy buổi học.');
      if (!isOffice(u) && cur.teacherId !== u.entityId) throw new ForbiddenException('Không có quyền hủy buổi này.');
      if (await this.hasAttendance(tx, id)) throw new BadRequestException('Buổi đã điểm danh không thể hủy.');
      const ps = await tx.sessionParticipant.findMany({ where: { sessionId: id, kind: { in: ['participant', 'guest'] } }, select: { studentId: true } });
      gone = { ...cur, students: [...new Set<number>([...(cur.studentId ? [cur.studentId] : []), ...ps.map((p: any) => p.studentId)])] };
      await tx.session.delete({ where: { id } });
    });
    await this.audit.log(u, 'delete', 'lich-hoc', id);
    // báo học viên và thầy của buổi vừa hủy (trước đây hủy qua đường này không báo ai)
    if (gone && !opts.quiet) {
      const msg = `Buổi ${SESSION_CATEGORIES[gone.category ?? '']?.[0] ?? gone.type} ngày ${dbToDate(gone.date).split('-').reverse().join('/')} ${gone.startTime}–${gone.endTime} đã được hủy.`, key = `session-cancel-${id}`;
      if (!opts.khongBao) for (const sid of gone.students) await this.notify.send('hoc_vien', sid, 'schedule', 'Lịch học đã hủy', msg, `${key}-${sid}`).catch(() => false);
      if (gone.teacherId) await this.notify.send('giao_vien', gone.teacherId, 'schedule', 'Lịch học đã hủy', msg, `${key}-t`).catch(() => false);
    }
    if (gone?.students?.length) emitLich({ suKien: 'huy', studentIds: gone.students, nguon: 'nhan_vien', cu: snapOf(gone), ...(opts.khongBao ? { khongBao: true } : {}) });   // tin xác nhận hủy (nếu bật) và gỡ tin lịch cũ
    return { ok: true };
  }

  private async notifyTeacher(teacherId: number, title: string, msg: string, key: string) { await this.notify.send('giao_vien', teacherId, 'schedule', title, msg, key); }

  /** Sự kiện cho lịch: lọc theo vai trò (văn phòng tất cả, giáo viên buổi của mình/lớp mình, học viên buổi của mình). */
  async list(u: AuthUser, q: { from: string; to: string; teacherId?: string; classId?: string; vehicleId?: string; type?: string }) {
    if (!isDate(q.from) || !isDate(q.to)) throw new BadRequestException('Khoảng ngày không hợp lệ.');
    const where: any = { date: { gte: dateToDb(q.from), lte: dateToDb(q.to) } };
    if (q.teacherId) where.teacherId = Number(q.teacherId); if (q.classId) where.classId = Number(q.classId); if (q.vehicleId) where.vehicleId = Number(q.vehicleId); if (q.type) where.type = q.type;
    const and: any[] = [];
    if (isStudent(u)) {
      const me = await this.prisma.student.findUnique({ where: { id: u.entityId }, select: { classId: true } });
      and.push({ OR: [{ studentId: u.entityId }, { participants: { some: { studentId: u.entityId, kind: { in: ['participant', 'guest'] } } } }, { classId: me?.classId ?? -1, studentId: null, participants: { none: { kind: 'participant' } } }] });
      and.push({ participants: { none: { studentId: u.entityId, kind: 'excluded' } } });
    } else if (!isOffice(u)) {
      and.push({ teacherId: u.entityId });   // giáo viên chỉ thấy buổi do chính mình dạy (không thấy buổi của thầy khác trong cùng lớp)
    }
    const rows = await this.prisma.session.findMany({ where: { ...where, ...(and.length ? { AND: and } : {}) }, orderBy: [{ date: 'asc' }, { startTime: 'asc' }],
      include: { class: { select: { name: true } }, teacher: { select: { fullName: true } }, vehicle: { select: { plateNumber: true, name: true } }, student: { select: { fullName: true } }, participants: { include: { student: { select: { fullName: true } } } }, attendance: { select: { id: true } } } });
    const leBy = isStudent(u) ? await lessonEndsOf(this.prisma, rows.filter((r) => r.category === 'duong_truong')) : new Map();   // học viên: buổi DAT có rước hiện giờ học thật
    return rows.map((r) => ({
      id: r.id, date: dbToDate(r.date), start: r.startTime, end: leBy.get(r.id)?.ket_thuc ?? r.endTime, type: r.type, category: r.category, content: r.content ?? '', location: r.location ?? '', destination: r.destination ?? '', room: r.room ?? '', km: Number(r.km),
      classId: r.classId, className: r.class?.name ?? (!r.classId && (r.data as any)?.theory ? (r.content || 'Lý thuyết') : ''), teacherId: r.teacherId, teacherName: r.teacher?.fullName ?? '', vehicleId: r.vehicleId, vehicleName: r.vehicle ? r.vehicle.plateNumber : '',
      studentId: r.studentId, studentName: r.student?.fullName ?? '', participants: r.participants.filter((p) => p.kind === 'participant').map((p) => ({ id: p.studentId, name: p.student.fullName })),
      locked: r.attendance.length > 0, editable: (isOffice(u) || r.teacherId === u.entityId) && !(!r.classId && (r.data as any)?.theory),
    }));
  }
  async get(u: AuthUser, id: number) {
    const s = await this.prisma.session.findUnique({ where: { id }, select: { date: true } });
    if (!s) throw new NotFoundException('Không tìm thấy buổi học.');
    const d = dbToDate(s.date);
    const ev = (await this.list(u, { from: d, to: d })).find((e) => e.id === id);
    if (!ev) throw new ForbiddenException('Không có quyền xem buổi này.');
    return ev;
  }

  /** Điểm danh: giáo viên của buổi hoặc văn phòng. status: co_mat | vang | tre …; giờ tính theo thời lượng buổi khi có mặt. */
  async attendance(u: AuthUser, id: number, entries: { studentId: number; status: string; km?: number; result?: string; note?: string }[]) {
    const s = await this.prisma.session.findUnique({ where: { id }, include: { participants: true, class: { include: { students: { select: { id: true, status: true } } } } } });
    if (!s) throw new NotFoundException('Không tìm thấy buổi học.');
    if (!isOffice(u) && s.teacherId !== u.entityId) throw new ForbiddenException('Không có quyền điểm danh buổi này.');
    const nowD = nowVN();
    if (isDate(dbToDate(s.date)) && dbToDate(s.date) > nowD.date) throw new BadRequestException('Chưa đến ngày học, chưa điểm danh được.');
    const hours = Math.max(0, (toMinutes(s.endTime) - toMinutes(s.startTime)) / 60);
    const allowed = new Set([...s.participants.filter((p) => p.kind !== 'excluded').map((p) => p.studentId), ...(s.studentId ? [s.studentId] : []), ...(!s.studentId && !s.participants.some((p) => p.kind === 'participant') ? s.class?.students.map((x) => x.id) ?? [] : [])]);
    const STATUS = ['co_mat', 'vang', 'vang_co_phep', 'tre'];
    // Buổi chạy DAT phải có báo cáo kèm ảnh phiên chạy: ghi có mặt chỉ qua màn Điểm danh (lich-nghiep-vu), không đi đường tắt này.
    if (s.type === 'Thực hành' && s.category === 'duong_truong' && entries.some((e) => e.status === 'co_mat')) throw new BadRequestException('Buổi chạy DAT cần báo cáo giờ, km, giờ chạy tối và ảnh phiên chạy: hãy dùng màn Điểm danh buổi học.');
    for (const e of entries) {
      if (!allowed.has(e.studentId)) throw new BadRequestException('Học viên không thuộc buổi học này.');
      if (!STATUS.includes(e.status)) throw new BadRequestException('Trạng thái điểm danh không hợp lệ.');
      const present = e.status === 'co_mat';
      await this.prisma.attendance.upsert({ where: { sessionId_studentId: { sessionId: id, studentId: e.studentId } },
        create: { sessionId: id, studentId: e.studentId, attendanceStatus: e.status, hours: present ? hours : 0, distanceKm: present ? Math.max(0, Number(e.km ?? s.km ?? 0)) : 0, result: str(e.result, 30), note: str(e.note, 2000), checkedAt: new Date() },
        update: { attendanceStatus: e.status, hours: present ? hours : 0, distanceKm: present ? Math.max(0, Number(e.km ?? s.km ?? 0)) : 0, result: str(e.result, 30), note: str(e.note, 2000), checkedAt: new Date() } });
    }
    await this.audit.log(u, 'attendance', 'diem-danh', id);
    return this.prisma.attendance.findMany({ where: { sessionId: id } });
  }
  async attendanceOf(u: AuthUser, id: number) {
    const s = await this.prisma.session.findUnique({ where: { id }, select: { teacherId: true, studentId: true, classId: true, participants: true, startTime: true, endTime: true } });
    if (!s) throw new NotFoundException('Không tìm thấy buổi học.');
    if (!isOffice(u) && s.teacherId !== u.entityId) throw new ForbiddenException('Không có quyền xem điểm danh buổi này.');
    const ids = new Set<number>([...(s.studentId ? [s.studentId] : []), ...s.participants.filter((p) => p.kind === 'participant').map((p) => p.studentId)]);
    let roster = ids.size ? await this.prisma.student.findMany({ where: { id: { in: [...ids] } }, select: { id: true, fullName: true } })
      : await this.prisma.student.findMany({ where: { classId: s.classId ?? -1, status: { notIn: INACTIVE_STATUSES } }, select: { id: true, fullName: true } });
    const ex = new Set(s.participants.filter((p) => p.kind === 'excluded').map((p) => p.studentId)); roster = roster.filter((r) => !ex.has(r.id));
    const att = await this.prisma.attendance.findMany({ where: { sessionId: id } });
    return roster.map((r) => ({ studentId: r.id, name: r.fullName, attendance: att.find((a) => a.studentId === r.id) ?? null }));
  }
}
