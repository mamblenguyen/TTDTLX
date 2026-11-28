/** Xếp thực hành sau lý thuyết: danh sách "chờ xếp thực hành", gợi ý giờ rảnh (thầy + xe), xếp buổi, nhắc học viên phần còn thiếu. */
import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, NotFoundException, Param, ParseIntPipe, Post, Put, Query } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ProgressService } from '../common/progress.service';
import { NotifyService } from '../common/notify.service';
import { AuditService } from '../common/audit.service';
import { AdminOnly, CurrentUser, OfficeOnly, StudentOnly } from '../auth/decorators';
import { AuthUser, isAdmin, isOffice, isStudent } from '../auth/access';
import { SettingsService } from '../common/settings.service';
import { INACTIVE_STATUSES, SESSION_CATEGORIES } from '../common/constants';
import { addDays, dateToDb, dbToDate, nowVN } from '../common/time';
import { sessionConflicts, teacherIssues, vehicleTraits } from '../common/rules';
import { theoryFinished } from '../common/theory';
import { Need, PRACTICE_CONFIG_KEY, SAN_THO, SUGGEST_CATEGORIES, SanThoWant, SuggestCategory, needsMessage, normWant, normalizePracticeConfig, practiceNeeds, sanThoInfo, sanThoOpen, sanThoText, startTimesFor, suggestSlots } from '../common/practice';
import { SessionsService } from './sessions.service';
import { TheoryService } from './theory.service';

const dataOf = (s: any): Record<string, any> => (s?.data && typeof s.data === 'object' && !Array.isArray(s.data) ? { ...s.data } : {});
const DONE_STATUSES = [...INACTIVE_STATUSES, 'Đã thi đạt', 'Đã cấp GPLX'];
const dmy = (d: string) => d.split('-').reverse().join('/');
const isCategory = (v: unknown): v is SuggestCategory => (SUGGEST_CATEGORIES as readonly string[]).includes(String(v));

@Injectable()
export class PracticeService {
  constructor(private prisma: PrismaService, private progress: ProgressService, private notify: NotifyService, private audit: AuditService, private sessions: SessionsService, private theory: TheoryService, private settings: SettingsService) {}

  /* ---------- cấu hình sân thô ---------- */
  async config() { return this.sessions.practiceConfig(); }
  async saveConfig(u: AuthUser, b: any) {
    if (!isAdmin(u)) throw new ForbiddenException('Chỉ quản trị viên được đổi cấu hình.');
    const cfg = normalizePracticeConfig({ ...(await this.config()), ...(b ?? {}) });
    await this.settings.set(u, PRACTICE_CONFIG_KEY, cfg);
    await this.audit.log(u, 'config', 'xep-thuc-hanh', 0, 'Cấu hình sân thô');
    return { message: `Đã lưu: buổi sân thô tối đa ${cfg.sanThoMax} học viên, thời lượng gợi ý ${cfg.sanThoDuration} phút.`, config: cfg };
  }

  /* ---------- học viên có học sân thô (tự chọn) không ---------- */
  private wantOf(s: any): SanThoWant { return normWant(dataOf(s).sanTho?.want); }
  async setWant(u: AuthUser, studentId: number, wantIn: unknown) {
    if (!isOffice(u) && !(isStudent(u) && u.entityId === studentId)) throw new ForbiddenException('Không có quyền.');
    const st = await this.prisma.student.findUnique({ where: { id: studentId }, select: { data: true, fullName: true } });
    if (!st) throw new NotFoundException('Không tìm thấy học viên.');
    const want = normWant(wantIn), data = dataOf(st);
    if (want) data.sanTho = { want, at: new Date().toISOString(), by: isStudent(u) ? 'student' : 'staff' }; else delete data.sanTho;
    await this.prisma.student.update({ where: { id: studentId }, data: { data } });
    await this.audit.log(u, 'update', 'xep-thuc-hanh', studentId, `Sân thô: ${want === 'yes' ? 'có học' : want === 'no' ? 'không học' : 'chưa hỏi'}`);
    return { message: want === 'yes' ? `Đã ghi nhận ${st.fullName} học sân thô.` : want === 'no' ? `Đã ghi nhận ${st.fullName} không học sân thô.` : `Đã bỏ lựa chọn sân thô của ${st.fullName}.`, want };
  }
  /** Thông tin sân thô của chính học viên (trang Sân thô / thẻ trên Tổng quan). */
  async meInfo(u: AuthUser) {
    if (!isStudent(u)) throw new ForbiddenException('Dành cho học viên.');
    const st = await this.prisma.student.findUnique({ where: { id: u.entityId }, select: { data: true } });
    const info = sanThoInfo((await this.progress.forStudent(u.entityId))?.items ?? []), cfg = await this.config(), up = await this.upcoming(u.entityId, SAN_THO);
    return { available: !!info, want: this.wantOf(st), info, text: info ? sanThoText(info) : '', maxPerSession: cfg.sanThoMax, duration: cfg.sanThoDuration, upcoming: up.count, next: up.next };
  }

  /** Học viên đã xong chuỗi lý thuyết theo lịch, còn đang học (Prisma tự lọc theo chi nhánh người xem). */
  private async finishedTheory(where: Record<string, any> = {}) {
    const cfg = await this.theory.config(), now = nowVN();
    const rows = await this.prisma.student.findMany({ where: { licenseClass: { in: cfg.licenses }, status: { notIn: DONE_STATUSES }, ...where }, orderBy: { id: 'asc' }, take: 2000, select: { id: true, fullName: true, profileCode: true, licenseClass: true, classId: true, ownerId: true, phone: true, data: true, class: { select: { name: true } }, owner: { select: { fullName: true } } } });
    return rows.filter((r) => theoryFinished(dataOf(r).theory, now));
  }

  /** Số buổi thực hành sắp tới đã xếp cho học viên và ngày gần nhất. */
  private async upcoming(studentId: number, category = '') {
    const today = dateToDb(nowVN().date);
    const where = { type: 'Thực hành', ...(category ? { category } : {}), date: { gte: today }, OR: [{ studentId }, { participants: { some: { studentId, kind: 'participant' } } }] };
    const [count, next] = await Promise.all([this.prisma.session.count({ where }), this.prisma.session.findFirst({ where, orderBy: [{ date: 'asc' }, { startTime: 'asc' }], select: { date: true, startTime: true } })]);
    return { count, next: next ? `${dbToDate(next.date)} ${next.startTime}` : '' };
  }

  private async needsOf(studentId: number): Promise<Need[]> { return practiceNeeds((await this.progress.forStudent(studentId))?.items ?? []); }

  /** Danh sách "Chờ xếp thực hành": đã xong lý thuyết, còn thiếu nội dung thực hành bắt buộc. Chưa có buổi sắp tới được đưa lên đầu. */
  async queue(u: AuthUser, q: { mine?: string }) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const rows = await this.finishedTheory(q.mine === '1' ? { ownerId: u.entityId } : {});
    const items = [];
    for (const r of rows) {
      const items0 = (await this.progress.forStudent(r.id))?.items ?? [], needs = practiceNeeds(items0), st = sanThoInfo(items0), want = this.wantOf(r);
      if (!needs.length && !sanThoOpen(st, want)) continue;
      const up = await this.upcoming(r.id), upSt = st ? await this.upcoming(r.id, SAN_THO) : { count: 0, next: '' };
      items.push({ id: r.id, name: r.fullName, code: r.profileCode ?? '', license: r.licenseClass ?? '', classId: r.classId, className: r.class?.name ?? '', owner: r.owner?.fullName ?? '', theoryEnd: String(dataOf(r).theory?.endDate ?? ''), needs, upcoming: up.count, next: up.next,
        sanTho: st ? { text: sanThoText(st), done: st.done, min: st.min, max: st.max, complete: st.complete, want, upcoming: upSt.count, open: sanThoOpen(st, want) } : null });
    }
    items.sort((a, b) => Number(a.upcoming > 0) - Number(b.upcoming > 0) || a.theoryEnd.localeCompare(b.theoryEnd));
    return { items, mine: q.mine === '1' };
  }

  /** Gợi ý buổi sa hình / DAT trong `days` ngày tới theo lịch rảnh của thầy (thầy thực hành của lớp trước) và xe còn hạn, không trùng lịch. */
  async suggest(u: AuthUser, studentId: number, categoryIn: unknown, durationIn: unknown, daysIn: unknown = 14) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const category: SuggestCategory = isCategory(categoryIn) ? categoryIn : 'sa_hinh';
    const cfg = await this.config();
    const durationMin = [60, 75, 90, 120, 150, 180, 240].includes(Number(durationIn)) ? Number(durationIn) : category === SAN_THO ? cfg.sanThoDuration : 120;
    const nDays = Math.min(31, Math.max(3, Math.trunc(Number(daysIn)) || 14));
    const st = await this.prisma.student.findUnique({ where: { id: studentId }, select: { id: true, fullName: true, classId: true, classJoinedAt: true, licenseClass: true, status: true } });
    if (!st) throw new NotFoundException('Không tìm thấy học viên.');
    const needs = await this.needsOf(studentId), up = await this.upcoming(studentId);
    const items0 = (await this.progress.forStudent(studentId))?.items ?? [], sanTho = sanThoInfo(items0);
    const base = { student: { id: st.id, name: st.fullName, license: st.licenseClass ?? '', classId: st.classId }, category, label: SESSION_CATEGORIES[category][0], durationMin, days: nDays, needs, upcoming: up.count, next: up.next,
      sanTho: sanTho ? { text: sanThoText(sanTho), complete: sanTho.complete } : null, maxPerSession: cfg.sanThoMax, joins: [] as any[] };
    if (!st.classId) return { ...base, suggestions: [], warning: 'Học viên chưa xếp lớp. Hãy xếp lớp trước khi xếp lịch thực hành.' };
    if (INACTIVE_STATUSES.includes(st.status)) return { ...base, suggestions: [], warning: 'Học viên đang bảo lưu/nghỉ.' };
    const cls = await this.prisma.class.findUnique({ where: { id: st.classId }, include: { teachers: true } });
    if (!cls) return { ...base, suggestions: [], warning: 'Không tìm thấy lớp của học viên.' };
    // Thầy: ưu tiên thầy thực hành của lớp; lớp chưa gán thì lấy mọi thầy dạy thực hành đang làm việc.
    const classTeacherIds = [...new Set([...(cls.practiceTeacherId ? [cls.practiceTeacherId] : []), ...cls.teachers.filter((t) => t.kind === 'th').map((t) => t.staffId)])];
    const staffRows = classTeacherIds.length
      ? await this.prisma.staff.findMany({ where: { id: { in: classTeacherIds } } })
      : await this.prisma.staff.findMany({ where: { role: 'giao_vien', workStatus: 'Đang làm việc', OR: [{ teacherType: { in: ['Thực hành', 'Cả hai'] } }, { teacherType: null }] }, orderBy: { fullName: 'asc' } });
    const order = new Map(classTeacherIds.map((id, i) => [id, i]));
    const teachers = staffRows.sort((a, b) => (order.get(a.id) ?? 99) - (order.get(b.id) ?? 99)).map((t) => ({ id: t.id, name: t.fullName, role: t.role, workStatus: t.workStatus, teacherType: t.teacherType, specialty: t.specialty, permitExpiry: dbToDate(t.permitExpiry) || null, employmentStart: dbToDate(t.employmentStart) || null, employmentEnd: dbToDate(t.employmentEnd) || null }));
    const vehicles = (await this.prisma.vehicle.findMany({ orderBy: { plateNumber: 'asc' } })).map((v) => ({ id: v.id, plateNumber: v.plateNumber, licenseClass: v.licenseClass, inspectionExpiry: dbToDate(v.inspectionExpiry) || null, insuranceExpiry: dbToDate(v.insuranceExpiry) || null, permitExpiry: dbToDate(v.permitExpiry) || null, trainingOff: dataOf(v).training_off === true, auto: vehicleTraits(v.vehicleType, v.licenseClass).auto }));
    const today = nowVN().date, days = Array.from({ length: nDays }, (_, i) => addDays(today, i + 1));
    const rowsByDay: Record<string, any[]> = {};
    for (const d of days) rowsByDay[d] = await this.sessions.dayRows(this.prisma, d);
    const slots = teachers.length ? await this.prisma.teacherSlot.findMany({ where: { status: 'approved', teacherId: { in: teachers.map((t) => t.id) }, dateFrom: { lte: dateToDb(days[days.length - 1]) }, dateTo: { gte: dateToDb(days[0]) } } }) : [];
    const slotsByTeacherDay: Record<string, any[]> = {};
    for (const t of teachers) { const mine = slots.filter((s) => s.teacherId === t.id).map((s) => ({ slotType: s.slotType, timeFrom: s.timeFrom, timeTo: s.timeTo, dateFrom: dbToDate(s.dateFrom), dateTo: dbToDate(s.dateTo), weekdays: s.weekdays, status: s.status })); for (const d of days) slotsByTeacherDay[`${t.id}|${d}`] = mine; }
    const needNight = category === 'duong_truong' && needs.some((n) => n.loai === 'ban_dem');
    // Sân thô: các buổi nhóm đã có còn chỗ, thầy dạy được hạng của học viên, học viên rảnh giờ đó → gợi ý ghép trước.
    if (category === SAN_THO) {
      for (const g of await this.sessions.sanThoGroups(this.prisma, { from: days[0], to: days[days.length - 1] })) {
        if (g.members.includes(st.id) || g.members.length >= cfg.sanThoMax || !g.teacherId) continue;
        const tr = await this.prisma.staff.findUnique({ where: { id: g.teacherId } });
        if (!tr || teacherIssues({ id: tr.id, role: tr.role, workStatus: tr.workStatus, teacherType: tr.teacherType, specialty: tr.specialty, permitExpiry: dbToDate(tr.permitExpiry) || null, employmentStart: dbToDate(tr.employmentStart) || null, employmentEnd: dbToDate(tr.employmentEnd) || null }, 'Thực hành', cls.licenseClass, dbToDate(g.date)).length) continue;   // thầy của buổi phải dạy được hạng của học viên
        const d = dbToDate(g.date), rows = (rowsByDay[d] ?? []).filter((x: any) => x.id !== g.id);
        if (sessionConflicts({ classId: cls.id, teacherId: null, vehicleId: null, date: d, start: g.startTime, end: g.endTime, studentIds: [st.id] }, rows, new Map([[st.id, { id: st.id, name: st.fullName, classId: st.classId, joinedAt: dbToDate(st.classJoinedAt) || null }]])).length) continue;
        base.joins.push({ sessionId: g.id, date: d, start: g.startTime, end: g.endTime, teacherId: g.teacherId, teacherName: g.teacher?.fullName ?? '', vehicleId: g.vehicleId, plate: g.vehicle?.plateNumber ?? '', members: g.members.length, seats: cfg.sanThoMax - g.members.length });
        if (base.joins.length >= 8) break;
      }
    }
    const suggestions = suggestSlots({ days, durationMin, startTimes: startTimesFor(needNight), classId: cls.id, classHang: cls.licenseClass, student: { id: st.id, name: st.fullName, classId: st.classId, joinedAt: dbToDate(st.classJoinedAt) || null }, teachers, vehicles, rowsByDay, slotsByTeacherDay, preferAuto: needs.some((n) => n.loai === 'xe_tu_dong'), limit: 12, perDay: 2 });
    return { ...base, suggestions, warning: !teachers.length ? 'Chưa có giáo viên thực hành phù hợp.' : !vehicles.length ? 'Chưa có xe tập lái.' : '' };
  }

  /** Xếp một buổi từ gợi ý (kiểm tra lại đầy đủ quy tắc khi lưu) và báo học viên. */
  async schedule(u: AuthUser, b: Record<string, any>) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const studentId = Number(b.studentId) || 0, category = b.category;
    if (!isCategory(category)) throw new BadRequestException('Hạng mục thực hành không hợp lệ.');
    const st = await this.prisma.student.findUnique({ where: { id: studentId }, select: { id: true, classId: true, fullName: true } });
    if (!st?.classId) throw new BadRequestException('Học viên chưa xếp lớp.');
    const joinId = Number(b.joinSessionId) || 0;
    if (joinId) {
      if (category !== SAN_THO) throw new BadRequestException('Chỉ buổi sân thô mới ghép nhiều học viên.');
      const ev = await this.sessions.joinGroup(u, joinId, studentId);
      const msg = `${SESSION_CATEGORIES[SAN_THO][0]} ngày ${dmy(ev.date)} ${ev.start}–${ev.end}${ev.teacherName ? ' · Thầy ' + ev.teacherName : ''}${ev.vehicleName ? ' · Xe ' + ev.vehicleName : ''}${ev.location ? ' · ' + ev.location : ''} (học nhóm).`;
      await this.notify.send('hoc_vien', studentId, 'schedule', 'Lịch học thực hành mới', msg, `practice-join-${ev.id}-${studentId}`).catch(() => false);
      return { message: `Đã ghép ${st.fullName} vào buổi sân thô ${dmy(ev.date)} ${ev.start}–${ev.end} và đã báo học viên.`, session: ev };
    }
    const cls = await this.prisma.class.findUnique({ where: { id: st.classId }, select: { location: true } });
    const ev = await this.sessions.create(u, { classId: st.classId, teacherId: Number(b.teacherId) || null, vehicleId: Number(b.vehicleId) || null, date: String(b.date ?? ''), startTime: String(b.start ?? ''), endTime: String(b.end ?? ''), type: 'Thực hành', category, content: SESSION_CATEGORIES[category][0], location: cls?.location ?? null, participantIds: [studentId], allocationMode: 'individual' });
    const msg = `${SESSION_CATEGORIES[category][0]} ngày ${dmy(ev.date)} ${ev.start}–${ev.end}${ev.teacherName ? ' · Thầy ' + ev.teacherName : ''}${ev.vehicleName ? ' · Xe ' + ev.vehicleName : ''}${ev.location ? ' · ' + ev.location : ''}.`;
    await this.notify.send('hoc_vien', studentId, 'schedule', 'Lịch học thực hành mới', msg, `practice-new-${ev.id}-${studentId}`).catch(() => false);
    return { message: `Đã xếp buổi ${SESSION_CATEGORIES[category][0].toLowerCase()} ${dmy(ev.date)} ${ev.start}–${ev.end} cho ${st.fullName} và đã báo học viên.`, session: ev };
  }

  /** Nhắc học viên phần thực hành còn thiếu (mỗi ngày tối đa một lần). */
  async remind(u: AuthUser, studentId: number) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const st = await this.prisma.student.findUnique({ where: { id: studentId }, select: { fullName: true } });
    if (!st) throw new NotFoundException('Không tìm thấy học viên.');
    const needs = await this.needsOf(studentId), up = await this.upcoming(studentId);
    const sent = await this.notify.send('hoc_vien', studentId, 'reminder', 'Nhắc tiến độ thực hành', needsMessage(needs, up.count), `practice-remind-${studentId}-${nowVN().date}`);
    if (sent) await this.audit.log(u, 'update', 'xep-thuc-hanh', studentId, 'Nhắc học viên phần thực hành còn thiếu');
    return { message: sent ? `Đã nhắc ${st.fullName} phần thực hành còn thiếu.` : `Hôm nay đã nhắc ${st.fullName} rồi.` };
  }

  /**
   * Việc nền: học viên vừa xong chuỗi lý thuyết → báo học viên phần thực hành còn thiếu và báo người sắp lịch phụ trách
   * (chưa có người phụ trách thì báo quản trị viên). Mỗi học viên một lần cho mỗi lần xếp lịch lý thuyết.
   */
  async readyNotifications(_today = nowVN().date): Promise<number> {
    let n = 0;
    for (const r of await this.finishedTheory()) {
      const needs = await this.needsOf(r.id);
      if (!needs.length) continue;
      const key = `practice-ready-${r.id}-${String(dataOf(r).theory?.enrolledAt ?? '').replace(/[^0-9]/g, '').slice(0, 14)}`;
      const up = await this.upcoming(r.id);
      const st = sanThoInfo((await this.progress.forStudent(r.id))?.items ?? []), want = this.wantOf(r);
      const extra = st && !want ? `\nBạn có thể học thêm sân thô (tự chọn, ${st.min}${st.max > st.min ? '–' + st.max : ''} buổi) để làm quen xe trước khi học sa hình/đường trường. Hãy báo trung tâm hoặc chọn trong ứng dụng.` : '';
      if (await this.notify.send('hoc_vien', r.id, 'reminder', 'Hoàn thành lý thuyết — chuẩn bị học thực hành', needsMessage(needs, up.count) + extra, key).catch(() => false)) n++;
      const staffMsg = `${r.fullName}${r.profileCode ? ' (' + r.profileCode + ')' : ''} đã xong lý thuyết, chờ xếp thực hành. ${needs.map((x) => x.text).join('; ')}.`;
      if (r.ownerId) { if (await this.notify.send('sap_lich', r.ownerId, 'practice_ready', 'Học viên chờ xếp thực hành', staffMsg, key + '-owner').catch(() => false)) n++; }
      else if (await this.notify.send('admin', 0, 'practice_ready', 'Học viên chờ xếp thực hành', staffMsg, key + '-admin').catch(() => false)) n++;
    }
    return n;
  }
}

@Controller('practice')
@OfficeOnly()
export class PracticeController {
  constructor(private s: PracticeService) {}
  @Get('queue') queue(@CurrentUser() u: AuthUser, @Query() q: any) { return this.s.queue(u, q); }
  @Get('suggest/:id') suggest(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Query() q: any) { return this.s.suggest(u, id, q.loai, q.dur, q.days); }
  @Post('schedule') schedule(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.schedule(u, b); }
  @Post('remind/:id') remind(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.remind(u, id); }
  @Post('san-tho/:id') want(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.s.setWant(u, id, b?.want); }
  @Get('config') config() { return this.s.config(); }
  @Put('config') @AdminOnly() saveConfig(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.saveConfig(u, b); }
}

/** Học viên: xem và chọn có học sân thô (tự chọn) hay không. */
@Controller('practice-me')
@StudentOnly()
export class PracticeMeController {
  constructor(private s: PracticeService) {}
  @Get() info(@CurrentUser() u: AuthUser) { return this.s.meInfo(u); }
  @Post('san-tho') want(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.setWant(u, u.entityId, b?.want); }
}
