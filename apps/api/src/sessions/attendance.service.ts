/** Điểm danh + bảng buổi học (port của views/lich-hoc.php, attendance-ui.php, biz_attendance_save). */
import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, NotFoundException, Param, ParseIntPipe, Post, Query, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { AnyFilesInterceptor } from '@nestjs/platform-express';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { ScopeService } from '../common/scope.service';
import { AuditService } from '../common/audit.service';
import { NotifyService } from '../common/notify.service';
import { PushService } from '../common/push.service';
import { CurrentUser, StaffOnly } from '../auth/decorators';
import { AuthUser, canAccess, isAdmin, isOffice, isScheduler } from '../auth/access';
import { dateToDb, dbToDate, isDate, nowVN, toMinutes } from '../common/time';
import { sanitizeTextarea, sanitizeText } from '../common/fee-schedule';
import { DAT_MAX_HOURS, DAT_MAX_PHOTOS, RESULT_OPTIONS, attendanceDefaults, hoursBetween, isDatSession, rosterRevision, sessionEnded, validateAttendance } from '../common/attendance';
import { PrivateFilesService, sniffMime } from '../common/private-files.service';
import { eligible, RowSession } from '../common/rules';
import { withNamedLock } from '../common/lock';
import { pad } from '../common/time';
import { sessionRevision } from './calendar.service';

const fail = (m: string): never => { throw new BadRequestException(m); };
const LIMIT = 20;
const nowHM = () => { const n = nowVN(); return { date: n.date, time: `${pad(Math.floor(n.minutes / 60))}:${pad(n.minutes % 60)}` }; };
const INC = { participants: true, attendance: true, class: { select: { name: true } }, teacher: { select: { fullName: true } } } as const;

@Injectable()
export class AttendanceService {
  constructor(private prisma: PrismaService, private scope: ScopeService, private audit: AuditService, private notify: NotifyService, private push: PushService, private files: PrivateFilesService) {}

  /** Ảnh phiên chạy DAT: chỉ nhận ảnh (JPEG/PNG/WebP), gom theo học viên từ các trường `photos[<id học viên>]`. */
  private photosOf(files: Express.Multer.File[] | undefined): Map<number, Express.Multer.File[]> {
    const out = new Map<number, Express.Multer.File[]>();
    for (const f of files ?? []) {
      const m = /^photos\[(\d+)\]$/.exec(f.fieldname);
      if (!m) continue;
      if (!(sniffMime(f.buffer) ?? '').startsWith('image/')) fail('Ảnh phiên chạy DAT phải là ảnh JPEG, PNG hoặc WebP hợp lệ.');
      out.set(Number(m[1]), [...(out.get(Number(m[1])) ?? []), f]);
    }
    return out;
  }
  private async photoMap(attendanceIds: number[]) {
    const rows = attendanceIds.length ? await this.prisma.privateFile.findMany({ where: { ownerType: 'dat_photo', ownerId: { in: attendanceIds } }, orderBy: { id: 'asc' }, select: { id: true, ownerId: true, originalName: true } }) : [];
    const m = new Map<number, { id: number; name: string }[]>();
    for (const r of rows) m.set(r.ownerId, [...(m.get(r.ownerId) ?? []), { id: r.id, name: r.originalName }]);
    return m;
  }

  private module(u: AuthUser) { if (!canAccess(u, 'lich-nghiep-vu') && !isScheduler(u)) throw new ForbiddenException('Bạn không có quyền truy cập mục này. Vui lòng liên hệ Quản trị viên cấp cao để được cấp quyền.'); }
  private async token(u: AuthUser) { const token = randomBytes(16).toString('hex'); await this.prisma.businessToken.create({ data: { token, actionName: 'attendance', accountId: u.accountId } }); return token; }
  private async canEdit(u: AuthUser, s: { classId: number | null; teacherId: number | null }) { if (s.classId === null && s.teacherId !== null && s.teacherId === u.entityId) return true; /* buổi lý thuyết chung không thuộc lớp nào */ return (await this.scope.canSeeClass(u, s.classId)) && (isOffice(u) || s.teacherId === u.entityId); }
  private rowOf(s: any): RowSession { const by = (k: string) => s.participants.filter((p: any) => p.kind === k).map((p: any) => p.studentId); return { id: s.id, label: '', date: dbToDate(s.date), classId: s.classId, teacherId: s.teacherId, vehicleId: s.vehicleId, start: s.startTime, end: s.endTime, room: s.room, studentId: s.studentId, participants: by('participant'), excluded: by('excluded'), guests: by('guest'), attended: s.attendance.map((a: any) => a.studentId) }; }

  /** attendance_members(): học viên của lớp (+ đã điểm danh + khách) còn đủ điều kiện của buổi. */
  private async members(db: any, s: any) {
    const row = this.rowOf(s);
    const ids = new Set<number>([...row.attended, ...row.guests, ...row.participants, ...(row.studentId ? [row.studentId] : [])]);
    const cands = await db.student.findMany({ where: { OR: [{ classId: s.classId ?? -1 }, { id: { in: [...ids] } }] }, orderBy: { fullName: 'asc' }, select: { id: true, fullName: true, classId: true, classJoinedAt: true } });
    return cands.filter((st: any) => eligible(row, { id: st.id, name: st.fullName, classId: st.classId, joinedAt: dbToDate(st.classJoinedAt) || null }));
  }

  /** Học viên của một buổi (dùng cho nhắc lịch tự động). */
  async membersOf(sessionId: number) {
    const s = await this.prisma.session.findUnique({ where: { id: sessionId }, include: INC });
    return s ? this.members(this.prisma, s) : [];
  }

  /** Bảng "Điểm danh" (lich-hoc?bang=1): danh sách buổi, lọc lớp, ẩn buổi đã qua, phân trang. */
  async table(u: AuthUser, q: { lop?: string; an_da_qua?: string; paged?: string; /** Chỉ các buổi của một ngày (YYYY-MM-DD). */ ngay?: string }) {
    const vis = await this.scope.visibleClassIds(u), lop = Number(q.lop) || 0, hide = q.an_da_qua === '1', page = Math.max(1, parseInt(String(q.paged ?? '1'), 10) || 1);
    const today = nowVN().date, hm = nowHM().time;
    const and: any[] = [];
    if (vis !== null) and.push({ OR: [{ classId: { in: vis.length ? vis : [0] } }, ...(isOffice(u) ? [] : [{ classId: null }])] });   // giáo viên vẫn thấy buổi thực hành không thuộc lớp do mình dạy (đã lọc theo giáo viên bên dưới)
    if (!isOffice(u)) and.push({ teacherId: u.entityId });   // giáo viên chỉ thấy buổi do chính mình dạy
    if (lop) and.push({ classId: lop });
    if (isDate(String(q.ngay ?? ''))) and.push({ date: dateToDb(String(q.ngay)) });
    if (hide) and.push({ OR: [{ date: { gt: dateToDb(today) } }, { date: dateToDb(today), endTime: { gt: hm } }] });
    const where = and.length ? { AND: and } : {};
    const [total, rows, classes] = await Promise.all([
      this.prisma.session.count({ where }),
      this.prisma.session.findMany({ where, orderBy: [{ date: 'asc' }, { startTime: 'asc' }, { id: 'asc' }], skip: (page - 1) * LIMIT, take: LIMIT, include: INC }),
      this.prisma.class.findMany({ where: vis === null ? {} : { id: { in: vis.length ? vis : [0] } }, orderBy: { name: 'asc' }, select: { id: true, name: true } }),
    ]);
    const canSendZalo = (isAdmin(u) && u.superAdmin) || isScheduler(u);
    const out = [];
    for (const r of rows) {
      let noPush = 0;
      if (canSendZalo) {
        const members = await this.members(this.prisma, r);
        const targets: { role: 'hoc_vien' | 'giao_vien'; id: number }[] = [
          ...(r.teacherId ? [{ role: 'giao_vien' as const, id: r.teacherId }] : []),
          ...members.map((m: any) => ({ role: 'hoc_vien' as const, id: m.id })),
        ];
        const states = await Promise.all(targets.map((t) => this.push.hasSubscription(t.role, t.id)));
        noPush = states.filter((x) => !x).length;
      }
      out.push({ id: r.id, date: dbToDate(r.date), start: r.startTime, end: r.endTime, className: r.class?.name ?? '', type: r.type || 'Lý thuyết', content: r.content ?? '', noPush });
    }
    return { total, page, limit: LIMIT, lop, hide, classes, canSendZalo, rows: out };
  }

  /** Super admin/Sắp lịch chủ động gửi lịch qua Zalo OA cho người chưa đăng ký Web Push. */
  async sendSessionZalo(u: AuthUser, id: number) {
    if (!((isAdmin(u) && u.superAdmin) || isScheduler(u))) throw new ForbiddenException('Chỉ Quản trị viên cấp cao hoặc Sắp lịch được gửi Zalo OA.');
    const s = await this.prisma.session.findUnique({ where: { id }, include: INC });
    if (!s || !(await this.scope.canSeeClass(u, s.classId))) throw new NotFoundException('Buổi học không tồn tại hoặc ngoài phạm vi phụ trách.');
    const members = await this.members(this.prisma, s);
    const targets: { role: 'hoc_vien' | 'giao_vien'; id: number; name: string }[] = [
      ...(s.teacherId ? [{ role: 'giao_vien' as const, id: s.teacherId, name: s.teacher?.fullName ?? 'Giáo viên' }] : []),
      ...members.map((m: any) => ({ role: 'hoc_vien' as const, id: m.id, name: m.fullName })),
    ];
    const missing: typeof targets = [];
    for (const t of targets) if (!(await this.push.hasSubscription(t.role, t.id))) missing.push(t);
    if (!missing.length) return { sent: 0, failed: 0, message: 'Tất cả học viên và giáo viên của buổi này đã bật thông báo đẩy.' };
    const date = dbToDate(s.date), title = 'Thông báo lịch học', message = `${s.class?.name ?? 'Buổi học'} · ${date} ${s.startTime}–${s.endTime} · ${s.type}`;
    let sent = 0; const errors: string[] = [];
    for (const t of missing) {
      const r = await this.notify.sendZaloOa(t.role, t.id, 'schedule', title, message, `manual-session-${id}-${t.role}-${t.id}-${Date.now()}`);
      if (r.sent) sent++; else errors.push(`${t.name}: ${r.reason ?? 'không gửi được'}`);
    }
    await this.audit.log(u, 'update', 'lich-hoc', id, `Gửi Zalo OA lịch học: thành công ${sent}, lỗi ${errors.length}`);
    return { sent, failed: errors.length, errors, message: `Đã gửi Zalo OA cho ${sent}/${missing.length} người chưa bật thông báo đẩy.${errors.length ? ' Có ' + errors.length + ' người gửi lỗi.' : ''}` };
  }

  /** Danh sách buổi cho ô chọn (khi chưa chọn session_id). */
  async picker(u: AuthUser) {
    this.module(u);
    const rows = await this.prisma.session.findMany({ orderBy: [{ date: 'asc' }, { id: 'asc' }], include: INC, take: 1000 });
    const out = [];
    for (const s of rows) if (await this.canEdit(u, s)) out.push({ id: s.id, label: `${s.class?.name ?? ''} · ${dbToDate(s.date)} ${s.startTime}–${s.endTime} · ${s.type} · ${s.attendance.length ? 'Đã điểm danh' : 'Chưa điểm danh'}` });
    return out;
  }

  async screen(u: AuthUser, id: number) {
    this.module(u);
    const s = await this.prisma.session.findUnique({ where: { id }, include: { ...INC, student: { select: { id: true } } } });
    if (!s || !(await this.canEdit(u, s))) throw new ForbiddenException('Buổi học không hợp lệ hoặc ngoài phạm vi phụ trách.');
    const members = await this.members(this.prisma, s);
    const now = nowHM(), lite = { type: s.type, date: dbToDate(s.date), start: s.startTime, end: s.endTime, km: Number(s.km), category: s.category };
    const validTime = hoursBetween(lite.start, lite.end) > 0 && isDate(lite.date);
    const ended = sessionEnded(lite, now), has = s.attendance.length > 0;
    const parts = s.participants.filter((p) => p.kind === 'participant');
    const individual = s.type === 'Thực hành' && (!!s.studentId || parts.length > 0);
    const att = new Map(s.attendance.map((a) => [a.studentId, a]));
    const dat = isDatSession(lite), photos = dat ? await this.photoMap(s.attendance.map((a) => a.id)) : new Map<number, { id: number; name: string }[]>();
    const parts2 = { p: parts.map((p) => p.studentId).sort((a, b) => a - b), x: s.participants.filter((p) => p.kind === 'excluded').map((p) => p.studentId).sort((a, b) => a - b), g: s.participants.filter((p) => p.kind === 'guest').map((p) => p.studentId).sort((a, b) => a - b) };
    return {
      token: await this.token(u), revision: sessionRevision(s, parts2), rosterRevision: rosterRevision(members.map((m: any) => m.id)),
      type: s.type, date: lite.date, start: s.startTime, end: s.endTime, duration: Math.round(hoursBetween(lite.start, lite.end) * 100) / 100, teacher: s.teacher?.fullName ?? '',
      title: s.class?.name ?? '', info: `${lite.date} · ${s.startTime}–${s.endTime} · ${s.type} · Giáo viên: ${s.teacher?.fullName ?? ''}`,
      memberCount: members.length, has, validTime, ended, editable: ended && (!has || isAdmin(u)), individual, resultOptions: RESULT_OPTIONS, dat, maxPhotos: DAT_MAX_PHOTOS, maxHours: dat ? DAT_MAX_HOURS : 0, canAddPhotos: dat && ended && has,
      sessionKm: Number(s.km) || 0,
      members: members.map((m: any) => {
        const a = att.get(m.id);
        const d = attendanceDefaults(lite, members.length, a ? { hours: Number(a.hours), km: Number(a.distanceKm) } : null, has);
        return { id: m.id, name: m.fullName, status: a?.attendanceStatus === 'vang' ? 'vang' : 'co_mat', hours: d.hours, km: d.km, night: a?.nightHours == null ? '' : Number(a.nightHours), result: a?.result ?? '', note: a?.note ?? '', photos: a ? (photos.get(a.id) ?? []) : [] };
      }),
    };
  }

  async save(u: AuthUser, b: Record<string, any>, files?: Express.Multer.File[]) {
    this.module(u);
    const photos = this.photosOf(files), created: string[] = [];
    try { return await this.saveInner(u, b, photos, created); } catch (e) { await this.files.cleanup(created); throw e; }
  }

  private async saveInner(u: AuthUser, b: Record<string, any>, photos: Map<number, Express.Multer.File[]>, created: string[]) {
    const sid = Number(b.session_id) || 0, tok = String(b.operation_token ?? '');
    if (!/^[a-f0-9]{32}$/.test(tok)) fail('Biểu mẫu đã xử lý hoặc hết hạn.');
    const result = await withNamedLock(this.prisma, 'calendar-write', async (tx) => {
      if ((await tx.businessToken.deleteMany({ where: { token: tok } })).count === 0) fail('Biểu mẫu đã xử lý hoặc hết hạn.');
      const s = sid ? await tx.session.findUnique({ where: { id: sid }, include: INC }) : null;
      if (!s || !(await this.canEdit(u, s))) fail('Buổi học ngoài phạm vi phụ trách.');
      const ses = s as any;
      const has = ses.attendance.length > 0;
      const reason = sanitizeTextarea(b.reason).trim() || (has ? '' : 'Xác nhận điểm danh theo danh sách buổi học.');
      if (has && !reason) fail('Vui lòng kiểm tra reason.');
      const parts = (k: string) => ses.participants.filter((p: any) => p.kind === k).map((p: any) => p.studentId).sort((a: number, c: number) => a - c);
      if (String(b.revision ?? '') !== sessionRevision(ses, { p: parts('participant'), x: parts('excluded'), g: parts('guest') })) fail('Điểm danh đã đổi; vui lòng tải lại.');
      const members = await this.members(tx, ses);
      if (b.roster_revision !== undefined && String(b.roster_revision) !== rosterRevision(members.map((m: any) => m.id))) fail('Danh sách học viên đã thay đổi. Hãy tải lại danh sách trước khi điểm danh.');
      const att = (b.attendance && typeof b.attendance === 'object') ? b.attendance : {}, hrs = b.hours ?? {}, kms = b.kms ?? {}, nights = b.night && typeof b.night === 'object' ? b.night : null;
      const entries = Object.keys(att).map((k) => ({ id: Number(k), status: String(att[k]), hours: String(hrs[k] ?? ''), km: String(kms[k] ?? ''), ...(nights ? { night: String(nights[k] ?? '') } : {}) }));
      const row = this.rowOf(ses), allowed = new Set(members.map((m: any) => m.id));
      const old = ses.attendance.map((a: any) => a.studentId);
      const lite = { type: ses.type, date: dbToDate(ses.date), start: ses.startTime, end: ses.endTime, km: Number(ses.km), category: ses.category };
      const v = validateAttendance(lite, nowHM(), entries, old, (id) => {
        if (!id) return 'Mã đối tượng không hợp lệ.';
        if (row.excluded.includes(id)) return 'Học viên đã đổi sang buổi khác.';
        if (!allowed.has(id) && !old.includes(id)) return row.participants.length && !row.participants.includes(id) ? 'Học viên không thuộc danh sách học bù.' : 'Học viên không thuộc buổi này.';
        return null;
      });
      if ('error' in v) fail(v.error);
      const rows = (v as Exclude<typeof v, { error: string }>).rows;
      if (has && !isAdmin(u)) fail('Điểm danh đã ghi cần quản trị viên điều chỉnh và nêu lý do.');
      const individual = ses.type === 'Thực hành' && (!!ses.studentId || row.participants.length > 0);
      const results = b.ket_qua ?? {}, notes = b.nhan_xet ?? {};
      for (const [id, r] of rows) {
        let result: string | null = null, note: string | null = null;
        if (individual && r.status === 'co_mat') {
          result = String(results[id] ?? '');
          if (!RESULT_OPTIONS.some(([k]) => k === result)) fail(`Giáo viên cần nhập kết quả thực hành cho học viên ${members.find((m: any) => m.id === id)?.fullName ?? ''}.`);
          note = sanitizeText(notes[id] ?? '').slice(0, 300);
        }
        const data = { attendanceStatus: r.status, hours: r.status === 'co_mat' ? r.hours : 0, distanceKm: r.status === 'co_mat' ? r.km : 0, nightHours: isDatSession(lite) && r.status === 'co_mat' ? r.night : null, result, note, checkedAt: new Date() };
        const saved = await tx.attendance.upsert({ where: { sessionId_studentId: { sessionId: sid, studentId: id } }, create: { sessionId: sid, studentId: id, ...data }, update: data });
        if (isDatSession(lite) && r.status === 'co_mat') {
          // Báo cáo DAT phải có ảnh phiên chạy (ảnh từ thiết bị giám sát) để đối chiếu giờ và km.
          const mine = photos.get(id) ?? [], before = await tx.privateFile.count({ where: { ownerType: 'dat_photo', ownerId: saved.id } });
          if (before + mine.length === 0) fail(`Cần tải ít nhất một ảnh phiên chạy DAT cho học viên ${members.find((m: any) => m.id === id)?.fullName ?? ''}.`);
          if (before + mine.length > DAT_MAX_PHOTOS) fail(`Mỗi học viên tối đa ${DAT_MAX_PHOTOS} ảnh cho một buổi DAT.`);
          for (const f of mine) await this.files.store(tx, f.buffer, f.originalname, 'dat_photo', saved.id, u.accountId, created);
        }
      }
      await tx.session.update({ where: { id: sid }, data: { completed: true, allocationMode: 'individual', data: { ...((ses.data as any) ?? {}), attendance_reason: reason } } });
      await this.audit.log(u, 'update', 'diem-danh', sid, 'Điểm danh', { before: Object.fromEntries(ses.attendance.map((a: any) => [a.studentId, a.attendanceStatus])), after: Object.fromEntries([...rows].map(([k, r]) => [k, r.status])), reason });
      // Dạy lố giờ đã xếp (chỉ DAT): vẫn lưu theo giờ thực tế; nếu phần lố đè lên buổi khác của thầy, xe hoặc học viên thì báo người sắp lịch.
      const over: { studentId: number; hours: number; planned: number; from: string; to: string; clash: string[] }[] = [];
      if (isDatSession(lite)) {
        const planned = hoursBetween(lite.start, lite.end);
        for (const [id, r] of rows) {
          if (r.status !== 'co_mat' || r.hours <= planned + 0.001) continue;
          const endMin = Math.min(23 * 60 + 59, toMinutes(lite.start) + Math.round(r.hours * 60)), to = `${pad(Math.floor(endMin / 60))}:${pad(endMin % 60)}`;
          const others = await tx.session.findMany({ where: { id: { not: sid }, date: ses.date, startTime: { lt: to }, endTime: { gt: lite.end }, OR: [{ teacherId: ses.teacherId ?? -1 }, { vehicleId: ses.vehicleId ?? -1 }, { studentId: id }, { participants: { some: { studentId: id, kind: 'participant' } } }] }, select: { startTime: true, endTime: true, class: { select: { name: true } } } });
          over.push({ studentId: id, hours: r.hours, planned, from: lite.end, to, clash: others.map((o: any) => `${o.class?.name ?? 'buổi khác'} ${o.startTime}–${o.endTime}`) });
        }
      }
      return { over, teacherName: ses.teacher?.fullName ?? '', sid, changed: [...rows].filter(([id, r]) => ses.attendance.find((a: any) => a.studentId === id)?.attendanceStatus !== r.status), date: lite.date, name: ses.class?.name ?? '' };
    });
    for (const [id, r] of result.changed) await this.notify.send('hoc_vien', id, 'attendance', r.status === 'vang' ? 'Thông báo vắng học' : 'Đã ghi nhận có mặt', `${result.name} — ${result.date} · ${result.date} · ${r.status === 'vang' ? 'Vắng. Liên hệ trung tâm nếu cần học bù.' : 'Có mặt.'}`, `attendance-${result.sid}-${id}-${randomBytes(4).toString('hex')}`);
    for (const o of result.over) {
      if (!o.clash.length) continue;   // lố giờ nhưng không đè buổi nào: chỉ ghi nhận, không làm phiền
      const st = await this.prisma.student.findUnique({ where: { id: o.studentId }, select: { fullName: true, ownerId: true } });
      const msg = `Buổi DAT ${result.date} của ${st?.fullName ?? 'học viên'} dạy ${o.hours} giờ (đã xếp ${o.planned} giờ), lố tới ${o.to} và đè lên: ${o.clash.join('; ')}. Hãy kiểm tra và đổi lịch các buổi bị ảnh hưởng.`;
      const key = `dat-over-${result.sid}-${o.studentId}`;
      await this.notify.send('admin', 0, 'schedule', 'Buổi DAT dạy lố giờ, đè lịch khác', msg, key + '-admin').catch(() => false);
      if (st?.ownerId) await this.notify.send('sap_lich', st.ownerId, 'schedule', 'Buổi DAT dạy lố giờ, đè lịch khác', msg, key + '-owner').catch(() => false);
    }
    return { message: 'Đã lưu nghiệp vụ.', session_id: result.sid };
  }

  /** Bổ sung ảnh phiên chạy DAT cho học viên đã được điểm danh có mặt (không đổi giờ/km). Giáo viên của buổi hoặc quản trị/sắp lịch. */
  async addPhotos(u: AuthUser, b: Record<string, any>, files?: Express.Multer.File[]) {
    this.module(u);
    const sid = Number(b.session_id) || 0, studentId = Number(b.student_id) || 0, created: string[] = [];
    const s = sid ? await this.prisma.session.findUnique({ where: { id: sid }, include: INC }) : null;
    if (!s || !(await this.canEdit(u, s))) throw new ForbiddenException('Buổi học không hợp lệ hoặc ngoài phạm vi phụ trách.');
    if (!isDatSession(s)) fail('Chỉ buổi chạy DAT mới có ảnh phiên chạy.');
    const a = s.attendance.find((x) => x.studentId === studentId);
    if (!a || a.attendanceStatus !== 'co_mat') fail('Học viên chưa được điểm danh có mặt ở buổi này.');
    const mine = this.photosOf((files ?? []).map((f) => ({ ...f, fieldname: `photos[${studentId}]` }) as Express.Multer.File)).get(studentId) ?? [];
    if (!mine.length) fail('Chưa chọn ảnh.');
    try {
      await this.prisma.$transaction(async (tx) => {
        const before = await tx.privateFile.count({ where: { ownerType: 'dat_photo', ownerId: a!.id } });
        if (before + mine.length > DAT_MAX_PHOTOS) fail(`Mỗi học viên tối đa ${DAT_MAX_PHOTOS} ảnh cho một buổi DAT.`);
        for (const f of mine) await this.files.store(tx, f.buffer, f.originalname, 'dat_photo', a!.id, u.accountId, created);
      });
    } catch (e) { await this.files.cleanup(created); throw e; }
    await this.audit.log(u, 'update', 'diem-danh', sid, `Bổ sung ${mine.length} ảnh phiên chạy DAT`);
    return { message: `Đã tải ${mine.length} ảnh.`, session_id: sid };
  }
}

@Controller('attendance')
@StaffOnly()
export class AttendanceController {
  constructor(private s: AttendanceService) {}
  @Get('table') table(@CurrentUser() u: AuthUser, @Query() q: any) { return this.s.table(u, q); }
  @Get('picker') picker(@CurrentUser() u: AuthUser) { return this.s.picker(u); }
  @Get('session/:id') screen(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.screen(u, id); }
  @Post('session/:id/zalo-oa') sendZalo(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.sendSessionZalo(u, id); }
  @Post('save') @UseInterceptors(AnyFilesInterceptor({ limits: { fileSize: 15 * 1024 * 1024, files: 60 } })) save(@CurrentUser() u: AuthUser, @Body() b: any, @UploadedFiles() files: Express.Multer.File[]) { return this.s.save(u, b, files); }
  @Post('photos') @UseInterceptors(AnyFilesInterceptor({ limits: { fileSize: 15 * 1024 * 1024, files: 10 } })) photos(@CurrentUser() u: AuthUser, @Body() b: any, @UploadedFiles() files: Express.Multer.File[]) { return this.s.addPhotos(u, b, files); }
}
