/** Đơn trực tuyến + Duyệt đơn (port của views/yeu-cau.php, views/thanh-toan.php, biz_booking_create/review, reschedule.php — đổi buổi cùng bài học giữa các lớp). */
import { DAT_CAT, ganDiemDen } from '../common/diem-den';
import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, Post, Query, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { xeLabel } from '../common/xe-label';
import { AnyFilesInterceptor } from '@nestjs/platform-express';
import { createHash, randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../common/audit.service';
import { NotifyService } from '../common/notify.service';
import { ScopeService } from '../common/scope.service';
import { PrivateFilesService } from '../common/private-files.service';
import { CurrentUser, StaffOnly } from '../auth/decorators';
import { AuthUser, canAccess, isAdmin, isScheduler, isStudent } from '../auth/access';
import { dateToDb, dbToDate, isDate, isHM, nowVN } from '../common/time';
import { sanitizeText, sanitizeTextarea, scheduleBalance } from '../common/fee-schedule';
import { withNamedLock } from '../common/lock';
import { paidAmount } from '../common/student-rules';
import { eligible, RowSession, teacherIssues, sessionConflicts } from '../common/rules';
import { hoursBetween } from '../common/attendance';
import { paymentOptions, paymentQuote, paymentAllocation, receiptCode, fmt } from '../common/payment';
import { EXTRA_FEE_TYPES } from '../common/extra-fees';
import { centsToDecimal, toCents } from '../common/person';
import { SessionsService } from '../sessions/sessions.service';
import { Proposal, advance, canReviewStage, canonicalStage, isSlotProposal, kindOf, legacyStage, newProposal, normalize, stageLabel } from '../common/proposal';
import { HocPhiService } from '../finance/hoc-phi.service';
import { SettingsService } from '../common/settings.service';

import { TEACHER_STAFF } from '../common/teacher-staff';
const fail = (m: string): never => { throw new BadRequestException(m); };
const TYPES = ['leave', 'makeup', 'reserve', 'booking', 'reschedule'];
export const TYPE_LABEL: Record<string, string> = { leave: 'Xin nghỉ', makeup: 'Học bù', reserve: 'Bảo lưu', booking: 'Đăng ký lịch học', reschedule: 'Đề nghị đổi lịch học', payment: 'Xác nhận thanh toán' };
const SESSION_TYPES = ['Lý thuyết', 'Thực hành', 'Mô phỏng', 'Thi'];
const dataOf = (s: any): Record<string, any> => (s?.data && typeof s.data === 'object' && !Array.isArray(s.data) ? { ...s.data } : {});
const INC = { participants: true, attendance: { select: { studentId: true } }, class: true, teacher: { select: { fullName: true } } } as const;
const norm = (s: unknown) => String(s ?? '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

/** reschedule_lesson(): khóa "cùng bài học" (loại + nội dung chuẩn hóa). Rỗng nếu buổi không có nội dung. */
export const lessonKey = (type: string, content?: string | null) => { const t = norm(content); return t ? createHash('sha256').update(JSON.stringify([type, 'text:' + t, ''])).digest('hex') : ''; };

@Injectable()
export class RequestsService {
  constructor(private prisma: PrismaService, private audit: AuditService, private notify: NotifyService, private scope: ScopeService, private files: PrivateFilesService, private sessions: SessionsService, private hocPhi: HocPhiService, private settings: SettingsService) {}
  private async token(u: AuthUser) { const token = randomBytes(16).toString('hex'); await this.prisma.businessToken.create({ data: { token, actionName: 'request', accountId: u.accountId } }); return token; }
  private async consume(tx: any, b: any) { const t = String(b?.operation_token ?? ''); if (!/^[a-f0-9]{32}$/.test(t) || (await tx.businessToken.deleteMany({ where: { token: t } })).count === 0) fail('Biểu mẫu đã xử lý hoặc hết hạn.'); return t; }
  private rowOf(s: any): RowSession { const by = (k: string) => s.participants.filter((p: any) => p.kind === k).map((p: any) => p.studentId); return { id: s.id, label: '', date: dbToDate(s.date), classId: s.classId, teacherId: s.teacherId, vehicleId: s.vehicleId, start: s.startTime, end: s.endTime, room: s.room, studentId: s.studentId, participants: by('participant'), excluded: by('excluded'), guests: by('guest'), attended: s.attendance.map((a: any) => a.studentId) }; }
  private visibleTo(s: any, st: any) { return eligible(this.rowOf(s), { id: st.id, name: st.fullName, classId: st.classId, joinedAt: dbToDate(st.classJoinedAt) || null }); }
  private label(s: any) { return `${dbToDate(s.date)} · ${s.startTime}–${s.endTime} · ${s.class?.name ?? ''} · ${s.content ?? ''} · GV: ${s.teacher?.fullName ?? ''}`; }
  private revision(s: any) { return createHash('sha256').update(JSON.stringify([s.classId, dbToDate(s.date), s.startTime, s.endTime, s.teacherId, s.vehicleId, s.type, s.location, lessonKey(s.type, s.content), Number(s.km), s.class?.courseId, s.class?.licenseClass])).digest('hex'); }
  private srcRevision(s: any) { return createHash('sha256').update(JSON.stringify([s.classId, dbToDate(s.date), s.startTime, s.endTime, s.teacherId, s.vehicleId, s.type, s.location])).digest('hex'); }
  private exchangeOf(r: any): Proposal | null { return kindOf(r.proposedData) === 'swap' ? normalize(r.proposedData) : null; }
  private statusText(r: any) {
    const sb = r.proposedData as any;
    if (r.status === 'pending' && isSlotProposal(sb)) { const n = normalize(sb)!; return stageLabel(n.kind, n.approval_stage) ?? 'Chờ duyệt'; }
    const p = this.exchangeOf(r);
    if (!p || r.status !== 'pending') return ({ pending: 'Chờ duyệt', approved: 'Đã duyệt', rejected: 'Từ chối', infeasible: 'Không thể thực hiện', withdrawn: 'Đã rút', cancelled: 'Đã hủy' } as any)[r.status] ?? r.status;
    return stageLabel('swap', p.approval_stage) ?? 'Chờ duyệt';
  }

  /* ---------------- đổi buổi cùng bài học ---------------- */
  private async futureSessions(db: any, st: any) {
    const rows = await db.session.findMany({ where: { date: { gte: dateToDb(nowVN().date) }, OR: [{ classId: st.classId ?? -1 }, { participants: { some: { studentId: st.id, kind: 'guest' } } }] }, orderBy: [{ date: 'asc' }, { startTime: 'asc' }], include: INC });
    const now = this.nowStr();
    return rows.filter((s: any) => this.visibleTo(s, st) && !s.attendance.length && `${dbToDate(s.date)} ${s.startTime}` > now);
  }
  private nowStr() { const n = nowVN(); return `${n.date} ${String(Math.floor(n.minutes / 60)).padStart(2, '0')}:${String(n.minutes % 60).padStart(2, '0')}`; }
  private async capacity(db: any, s: any) {
    const limit = Math.max(0, Number(s.class?.capacity) || 0);
    const classCount = await db.student.count({ where: { classId: s.classId ?? -1, status: { notIn: ['Nghỉ', 'Lưu trữ'] } } });
    const roster = (await db.student.findMany({ where: { OR: [{ classId: s.classId ?? -1 }, { id: { in: s.participants.filter((p: any) => p.kind === 'guest').map((p: any) => p.studentId) } }] }, select: { id: true, fullName: true, classId: true, classJoinedAt: true } })).filter((x: any) => this.visibleTo(s, x));
    const guests = roster.filter((x: any) => x.classId !== s.classId).length, count = classCount + guests;
    return { limit, count, sessionCount: roster.length, remaining: Math.max(0, Math.min(limit - count, limit - roster.length)) };
  }
  /** reschedule_pair(): mọi điều kiện của việc đổi từ buổi gốc sang buổi nhận (kiểm tra lúc gửi và cả hai lượt duyệt). */
  private async pair(db: any, st: any, sourceId: number, targetId: number, checkConflicts = true) {
    const [a, b] = await Promise.all([db.session.findUnique({ where: { id: sourceId }, include: INC }), db.session.findUnique({ where: { id: targetId }, include: INC })]);
    if (!a || !b) fail('Mã đối tượng không hợp lệ: session.');
    if (sourceId === targetId) fail('Chọn buổi khác buổi gốc.');
    if (!this.visibleTo(a, st)) fail('Bạn không còn thuộc buổi học muốn đổi.');
    const now = this.nowStr();
    for (const s of [a, b]) {
      if (!(hoursBetween(s.startTime, s.endTime) > 0 && `${dbToDate(s.date)} ${s.startTime}` > now && !s.attendance.length)) fail('Buổi đã bắt đầu, đã điểm danh hoặc thiếu giờ hợp lệ.');
      if (!s.class || s.class.status !== 'Đang mở') fail('Lớp đã kết thúc hoặc ngừng nhận học viên.');
      const t = s.teacherId ? await db.staff.findUnique({ where: { id: s.teacherId } }) : null;
      const issues = teacherIssues(t && { id: t.id, role: t.role, workStatus: t.workStatus, teacherType: t.teacherType, specialty: t.specialty, permitExpiry: dbToDate(t.permitExpiry) || null, employmentStart: dbToDate(t.employmentStart) || null, employmentEnd: dbToDate(t.employmentEnd) || null }, s.type === 'Thực hành' ? 'Thực hành' : 'Lý thuyết', s.class.licenseClass, dbToDate(s.date));
      if (issues.length) fail(issues.join(' '));
    }
    const joined = dbToDate(st.classJoinedAt); if (joined && dbToDate(b.date) < joined) fail('Buổi thay thế diễn ra trước ngày học viên tham gia lớp.');
    if (a.classId === b.classId) fail('Chọn buổi ở lớp khác.');
    if (!(a.class.licenseClass && a.class.licenseClass === b.class.licenseClass && a.class.courseId === b.class.courseId)) fail('Buổi thay thế không cùng hạng/chương trình đào tạo.');
    const lesson = lessonKey(a.type, a.content); if (!(lesson && lesson === lessonKey(b.type, b.content))) fail('Buổi thay thế không cùng bài học.');
    if (this.visibleTo(b, st)) fail('Học viên đã có trong buổi thay thế.');
    if (!(hoursBetween(b.startTime, b.endTime) >= hoursBetween(a.startTime, a.endTime) && (a.type !== 'Thực hành' || Number(b.km) >= Number(a.km)))) fail('Buổi thay thế thiếu thời lượng hoặc km của bài học gốc.');
    const cap = await this.capacity(db, b); if (!(cap.remaining > 0)) fail('Buổi thay thế đã đủ sĩ số hoặc chưa cấu hình sĩ số tối đa.');
    if (checkConflicts) for (const p of await this.futureSessions(db, st)) { if (p.id === sourceId) continue; if (dbToDate(p.date) === dbToDate(b.date) && p.startTime < b.endTime && p.endTime > b.startTime) fail('Buổi thay thế trùng lịch học khác của học viên.'); }
    return { a, b, cap };
  }

  /** Dữ liệu trang Đơn trực tuyến. */
  async page(u: AuthUser) {
    const student = isStudent(u), st = student ? await this.prisma.student.findUnique({ where: { id: u.entityId } }) : null;
    let where: any = {};
    if (student) where = { studentId: u.entityId };
    else {
      if (isScheduler(u)) throw new ForbiddenException('Bạn không có quyền truy cập mục này.');
      const vis = await this.scope.visibleClassIds(u); if (vis !== null) where = { student: { classId: { in: vis.length ? vis : [0] } } };
      if (!canAccess(u, 'hoc-phi')) where = { ...where, requestType: { not: 'payment' } }; // yêu cầu xác nhận thanh toán chỉ dành cho người có quyền Học phí
    }
    const rows = await this.prisma.request.findMany({ where, orderBy: { id: 'desc' }, include: { student: { select: { fullName: true } } } });
    const out: any = { student, admin: isAdmin(u), token: await this.token(u), today: nowVN().date, types: TYPES.map((k) => [k, TYPE_LABEL[k]]), sessionTypes: SESSION_TYPES,
      rows: rows.map((r) => ({ id: r.id, student: r.student.fullName, type: TYPE_LABEL[r.requestType] ?? r.requestType, kind: r.requestType, from: dbToDate(r.dateFrom), to: dbToDate(r.dateTo), at: new Date(r.createdAt.getTime() + 7 * 3600e3).toISOString().slice(0, 16).replace('T', ' '), reason: r.reason ?? '', proof: r.attachmentId || 0, status: r.status, statusText: this.statusText(r), note: r.adminNote ?? '' })) };
    if (st) {
      const sources = await this.futureSessions(this.prisma, st), pool = await this.prisma.session.findMany({ where: { date: { gte: dateToDb(nowVN().date) } }, orderBy: [{ date: 'asc' }, { startTime: 'asc' }], include: INC });
      const choices: Record<number, { id: number; label: string }[]> = {};
      for (const s of sources) {
        const key = lessonKey(s.type, s.content); choices[s.id] = [];
        if (!key) continue;
        for (const p of pool) {
          if (p.id === s.id || lessonKey(p.type, p.content) !== key || p.classId === s.classId) continue;
          try { const r = await this.pair(this.prisma, st, s.id, p.id); choices[s.id].push({ id: p.id, label: this.label(p) + ' · Còn ' + r.cap.remaining + '/' + r.cap.limit + ' chỗ' }); } catch { /* không phù hợp */ }
        }
      }
      out.sources = sources.map((s: any) => ({ id: s.id, label: this.label(s) })); out.choices = choices;
    }
    return out;
  }

  async create(u: AuthUser, b: Record<string, any>) {
    if (!isStudent(u)) fail('Chỉ học viên gửi yêu cầu này.');
    const kind = sanitizeText(b.request_type); if (!TYPES.includes(kind)) fail('Loại yêu cầu không hợp lệ.');
    const id = await withNamedLock(this.prisma, 'calendar-write', async (tx) => {
      const tok = await this.consume(tx, b), st = await tx.student.findUnique({ where: { id: u.entityId } }), today = nowVN().date;
      if (!st) fail('Không tìm thấy hồ sơ học viên.');
      if (kind === 'reschedule') {
        const src = Number(b.source_session_id) || 0, tgt = Number(b.target_session_id) || 0; if (!src || !tgt) fail('Mã đối tượng không hợp lệ: ' + (src ? 'target_session_id' : 'source_session_id'));
        const p = await this.pair(tx, st, src, tgt);
        for (const r of await tx.request.findMany({ where: { studentId: st.id, requestType: 'reschedule', status: 'pending' } })) if ((r.proposedData as any)?.source_session_id === src) fail('Buổi học này đã có yêu cầu đổi đang chờ duyệt.');
        const proposal = newProposal('swap', { source_session_id: src, target_session_id: tgt, source_revision: this.revision(p.a), target_revision: this.revision(p.b), source_teacher: p.a.teacherId, target_teacher: p.b.teacherId, ngay: dbToDate(p.b.date), gio_bat_dau: p.b.startTime, gio_ket_thuc: p.b.endTime, loai: p.b.type }, new Date().toISOString());
        const reason = sanitizeText(b.reason).slice(0, 3000) || 'Đề nghị đổi sang buổi cùng bài học đã chọn.';
        const r = await tx.request.create({ data: { studentId: st.id, requestType: 'reschedule', dateFrom: p.b.date, dateTo: p.b.date, reason, status: 'pending', proposedData: proposal, operationToken: tok } });
        await this.audit.log(u, 'create', 'yeu-cau', r.id, 'Yêu cầu đổi lịch', proposal);
        if (p.a.teacherId) await this.notify.send('giao_vien', p.a.teacherId, 'request', 'Đổi lịch chờ giáo viên buổi gốc duyệt', `${st.fullName} đề nghị chuyển: ${this.label(p.a)} → ${this.label(p.b)}`, `exchange-${r.id}-source`);
        return r.id as number;
      }
      const from = String(b.date_from ?? ''); if (!isDate(from)) fail('Ngày không hợp lệ: date_from.');
      const to = String(b.date_to ?? '') || from; if (!isDate(to)) fail('Ngày không hợp lệ: date_to.'); if (from > to) fail('Khoảng ngày không hợp lệ.');
      let proposal: any = {};
      if (['booking', 'makeup'].includes(kind)) {
        const s = sanitizeText(b.time_from), e = sanitizeText(b.time_to), type = sanitizeText(b.session_type);
        if (!st!.classId || from < today) fail('Cần có lớp và chọn ngày từ hôm nay.');
        if (!isHM(s) || !isHM(e)) fail('Giờ yêu cầu không hợp lệ.');
        if (!(s < e && SESSION_TYPES.includes(type))) fail('Khung giờ/loại buổi không hợp lệ.');
        if (!(`${from} ${s}` > this.nowStr())) fail('Chọn thời gian học chưa bắt đầu.');
        proposal = { ngay: from, gio_bat_dau: s, gio_ket_thuc: e, loai: type, lop_id: st!.classId };
      }
      const reason = sanitizeText(b.reason); if (!reason) fail('Vui lòng kiểm tra reason.');
      const r = await tx.request.create({ data: { studentId: st!.id, requestType: kind, dateFrom: dateToDb(from), dateTo: dateToDb(to), reason: reason.slice(0, 3000), status: 'pending', proposedData: proposal, operationToken: tok } });
      await this.audit.log(u, 'create', 'yeu-cau', r.id, TYPE_LABEL[kind]); return r.id as number;
    });
    return { id, message: 'Đã gửi yêu cầu.' };
  }

  /* ---------------- Duyệt đơn (lich-nghiep-vu) ---------------- */
  private canReviewExchange(u: AuthUser, r: any, p: Proposal | null) {
    if (!p || isStudent(u) || !canAccess(u, 'lich-nghiep-vu')) return false;
    return canReviewStage(p, r.status === 'pending', { admin: isAdmin(u), scheduler: false, teacher: u.role === 'giao_vien', staffId: u.entityId });
  }
  async inbox(u: AuthUser) {
    if (isStudent(u) || !canAccess(u, 'lich-nghiep-vu')) throw new ForbiddenException('Bạn không có quyền truy cập mục này. Vui lòng liên hệ Quản trị viên cấp cao để được cấp quyền.');
    const admin = isAdmin(u), all = await this.prisma.request.findMany({ where: { requestType: { not: 'payment' } }, orderBy: { id: 'desc' }, take: 200, include: { student: { select: { fullName: true } } } });
    const lab = async (id: number) => { const s = await this.prisma.session.findUnique({ where: { id }, include: INC }); return s ? this.label(s) : ''; };
    const names = new Map((await this.prisma.staff.findMany({ select: { id: true, fullName: true } })).map((s) => [s.id, s.fullName]));
    const exchanges = [], manual = [], preview: Record<number, any> = {};
    for (const r of all) {
      const p = this.exchangeOf(r);
      if (p) {
        if (!(admin || [p.source_teacher, p.target_teacher].includes(u.entityId))) continue;
        exchanges.push({ id: r.id, student: r.student.fullName, source: await lab(p.source_session_id), target: await lab(p.target_session_id), reason: r.reason ?? '', status: this.statusText(r), stage: legacyStage(p.approval_stage), canReview: this.canReviewExchange(u, r, p), rejected: r.status === 'rejected' ? r.adminNote ?? '' : '',
          approvals: (p.approvals ?? []).map((a: any) => `${a.stage === 'admin' ? 'Quản trị viên' : a.stage === 'teacher_source' ? 'Giáo viên buổi gốc' : 'Giáo viên buổi nhận'}: ${names.get(a.teacher_id) ?? ''} · ${a.at}${a.note ? ' · ' + a.note : ''}`) });
        continue;
      }
      if (isSlotProposal(r.proposedData)) continue;
      if (!admin) continue;
      const pr: any = r.proposedData ?? {}, src = Number(pr.source_session_id) || 0;
      manual.push([r.id, r.student.fullName, r.requestType, dbToDate(r.dateFrom), r.status, r.makeupSessionId ?? 0, r.reason ?? '', [pr.ngay, pr.gio_bat_dau ? `${pr.gio_bat_dau} – ${pr.gio_ket_thuc ?? ''}` : '', pr.loai, src ? 'Đổi buổi #' + src : ''].filter(Boolean).join(' · ')]);
      if (r.status === 'pending') preview[r.id] = { kind: r.requestType, student: r.student.fullName, requested: [pr.ngay, pr.gio_bat_dau ? `${pr.gio_bat_dau} – ${pr.gio_ket_thuc ?? ''}` : '', pr.loai].filter(Boolean).join(' · '), reason: r.reason ?? '' };
    }
    let sessions: any[] = [], teachers: any[] = [], vehicles: any[] = [];
    if (admin) {
      sessions = (await this.prisma.session.findMany({ where: { date: { gte: dateToDb(nowVN().date) } }, orderBy: [{ date: 'asc' }, { startTime: 'asc' }], include: INC })).map((s) => ({ id: s.id, label: `${s.class?.name ?? ''} · ${dbToDate(s.date)} ${s.startTime}–${s.endTime} · ${s.type} · ${s.teacher?.fullName ?? ''}` }));
      teachers = (await this.prisma.staff.findMany({ where: { AND: [TEACHER_STAFF] }, orderBy: { fullName: 'asc' }, select: { id: true, fullName: true } })).map((t) => ({ id: t.id, name: t.fullName }));
      vehicles = (await this.prisma.vehicle.findMany({ orderBy: { plateNumber: 'asc' }, select: { id: true, plateNumber: true, name: true } })).map((v) => ({ id: v.id, name: xeLabel(v) }));
    }
    return { admin, token: await this.token(u), exchanges, manual, preview, sessions, teachers, vehicles, types: SESSION_TYPES, today: nowVN().date };
  }

  async review(u: AuthUser, b: Record<string, any>) {
    if (isStudent(u) || !canAccess(u, 'lich-nghiep-vu')) fail('Bạn không có quyền thực hiện nghiệp vụ này.');
    const id = Number(b.request_id) || 0, d = sanitizeText(b.decision); if (!['approve', 'reject'].includes(d)) fail('Quyết định không hợp lệ.');
    const approved = d === 'approve';
    let notice: [number, string, string] | null = null, ntf: [string, number, string, string, string][] = [];
    await withNamedLock(this.prisma, 'calendar-write', async (tx) => {
      await this.consume(tx, b);
      const r = id ? await tx.request.findUnique({ where: { id } }) : null; if (!r) fail('Đơn đã xử lý hoặc là xác nhận thanh toán.');
      const st = await tx.student.findUnique({ where: { id: r!.studentId } });
      if (!st || !(await this.scope.canSeeClass(u, st.classId))) fail('Học viên ngoài phạm vi phụ trách.');
      const p = this.exchangeOf(r);
      if (p) return this.reviewExchange(tx, u, r, p, st, approved, b, ntf);
      if (!isAdmin(u)) fail('Chỉ quản trị viên duyệt đơn.');
      if (r!.status !== 'pending' || r!.requestType === 'payment') fail('Đơn đã xử lý hoặc là xác nhận thanh toán.');
      const note = sanitizeTextarea(b.admin_note).trim(); if (!approved && !note) fail('Vui lòng kiểm tra admin_note.');
      let session = 0; const pr: any = r!.proposedData ?? {};
      if (approved && ['booking', 'makeup'].includes(r!.requestType)) {
        if (!['Đang học', 'Chờ thi'].includes(st.status)) fail('Học viên chưa ở trạng thái tham gia đào tạo.');
        const sid = Number(b.session_id) || 0;
        if (sid) {
          const s = await tx.session.findUnique({ where: { id: sid }, include: INC });
          if (!s || s.classId !== st.classId || `${dbToDate(s.date)} ${s.startTime}` <= this.nowStr()) fail('Buổi học không đúng lớp hoặc đã qua.');
          if (s.attendance.length) fail('Buổi đã có điểm danh không thể thêm học viên.');
          const parts = s.participants.filter((x: any) => x.kind === 'participant');
          if (parts.length && !parts.some((x: any) => x.studentId === st.id)) await tx.sessionParticipant.create({ data: { sessionId: sid, studentId: st.id, kind: 'participant' } });
          await tx.sessionParticipant.deleteMany({ where: { sessionId: sid, studentId: st.id, kind: 'excluded' } });
          session = sid;
        } else {
          const date = String(b.session_date || pr.ngay || ''), s = String(b.time_from || pr.gio_bat_dau || ''), e = String(b.time_to || pr.gio_ket_thuc || ''), type = String(b.session_type || pr.loai || '');
          if (!isDate(date)) fail('Ngày không hợp lệ: session_date.'); if (!(isHM(s) && isHM(e))) fail('Vui lòng kiểm tra time_from.');
          if (`${date} ${s}` <= this.nowStr()) fail('Chọn buổi học chưa bắt đầu.');
          const input: any = { classId: st.classId, teacherId: Number(b.teacher_id) || 0, vehicleId: Number(b.vehicle_id) || 0, date, startTime: s, endTime: e, type, location: sanitizeText(b.location), content: 'Duyệt yêu cầu #' + id, km: 0, participantIds: [st.id], allocationMode: 'individual', category: type === 'Thực hành' ? sanitizeText(b.category) : '' };
          const v = await this.sessions.validate(tx, u, input);
          const created = await tx.session.create({ data: { ...v.data, requestId: id, participants: { create: v.participants } } }); session = created.id;
          if (created.category === DAT_CAT) await ganDiemDen(tx, { ids: [created.id] });
        }
      }
      if (approved && r!.requestType === 'reserve') {
        if (!['Đang học', 'Chờ thi'].includes(st.status)) fail('Hồ sơ không ở trạng thái có thể bảo lưu.');
        const dd = dataOf(st); dd.events = [...(Array.isArray(dd.events) ? dd.events : []), { at: new Date().toISOString(), actor: u.entityId, name: st.fullName, reason: r!.reason ?? '', changes: { 'Trạng thái': { from: st.status, to: 'Bảo lưu' } } }]; dd.student_revision = (Number(dd.student_revision) || 0) + 1;
        await tx.student.update({ where: { id: st.id }, data: { status: 'Bảo lưu', data: dd } });
      }
      const upd = await tx.request.updateMany({ where: { id, status: 'pending' }, data: { status: approved ? 'approved' : 'rejected', makeupSessionId: session || null, adminNote: note, handledBy: u.entityId } });
      if (upd.count !== 1) fail('Không thể chốt đơn.');
      await this.audit.log(u, 'update', 'yeu-cau', id, 'Yêu cầu', { approved, session_id: session });
      ntf.push(['hoc_vien', st.id, 'Yêu cầu đã được ' + (approved ? 'duyệt' : 'từ chối'), `${note} ${session ? 'Buổi học #' + session : ''}`.trim(), 'request-review-' + id]);
    });
    for (const [role, rid, title, msg, key] of ntf) await this.notify.send(role as any, rid, 'request', title, msg, key);
    void notice;
    return { message: 'Đã lưu nghiệp vụ.' };
  }

  private async reviewExchange(tx: any, u: AuthUser, r: any, p: Proposal, st: any, approved: boolean, b: any, ntf: any[]) {
    if (!this.canReviewExchange(u, r, p)) fail('Bạn không phải giáo viên đang đến lượt duyệt hoặc đơn đã xử lý.');
    if (canonicalStage(b.approval_stage) !== p.approval_stage) fail('Lượt duyệt đã thay đổi. Hãy tải lại trang.');
    const note = sanitizeTextarea(b.admin_note).trim(); if (!approved && !note) fail('Vui lòng kiểm tra admin_note.');
    let status = 'pending', session = 0; const np: Proposal = { ...p, approvals: [...p.approvals], history: [...p.history] };
    let pr: any = null;
    if (approved) {
      pr = await this.pair(tx, st, p.source_session_id, p.target_session_id);
      if (this.revision(pr.a) !== p.source_revision || this.revision(pr.b) !== p.target_revision) fail('Buổi học đã thay đổi sau khi gửi đơn. Cần từ chối và gửi lại để đối chiếu.');
      if (pr.a.teacherId !== p.source_teacher || pr.b.teacherId !== p.target_teacher) fail('Phân công giáo viên đã thay đổi.');
    }
    const out = advance(np, { approve: approved, admin: isAdmin(u), staffId: u.entityId, accountId: u.accountId, note, now: new Date().toISOString().slice(0, 19).replace('T', ' ') });
    if (out.kind === 'rejected') status = 'rejected';
    else if (out.kind === 'next') {
      if (p.target_teacher) ntf.push(['giao_vien', p.target_teacher, 'Đổi lịch chờ giáo viên buổi nhận duyệt', `${st.fullName} · ${this.label(pr.b)}`, `exchange-${r.id}-target`]);
    } else {
      if (!['Đang học', 'Chờ thi'].includes(st.status)) fail('Hồ sơ cần được duyệt và ở trạng thái đang học/chờ thi trước khi đổi buổi.');
      await tx.sessionParticipant.upsert({ where: { sessionId_studentId_kind: { sessionId: p.source_session_id, studentId: st.id, kind: 'excluded' } }, create: { sessionId: p.source_session_id, studentId: st.id, kind: 'excluded' }, update: {} });
      await tx.sessionParticipant.upsert({ where: { sessionId_studentId_kind: { sessionId: p.target_session_id, studentId: st.id, kind: 'guest' } }, create: { sessionId: p.target_session_id, studentId: st.id, kind: 'guest' }, update: {} });
      if (pr.b.participants.some((x: any) => x.kind === 'participant')) await tx.sessionParticipant.upsert({ where: { sessionId_studentId_kind: { sessionId: p.target_session_id, studentId: st.id, kind: 'participant' } }, create: { sessionId: p.target_session_id, studentId: st.id, kind: 'participant' }, update: {} });
      await tx.sessionParticipant.deleteMany({ where: { sessionId: p.target_session_id, studentId: st.id, kind: 'excluded' } });
      np.approval_stage = 'complete'; status = 'approved'; session = p.target_session_id;
      await this.audit.log(u, 'update', 'yeu-cau', p.source_session_id, 'Đổi lịch học', { student_id: st.id, target_session_id: p.target_session_id, approvals: np.approvals });
    }
    const upd = await tx.request.updateMany({ where: { id: r.id, status: 'pending' }, data: { status, proposedData: np, makeupSessionId: session || null, adminNote: note, handledBy: u.entityId } });
    if (upd.count !== 1) fail('Không thể lưu lượt duyệt.');
    await this.audit.log(u, 'update', 'yeu-cau', r.id, 'Duyệt đổi lịch', { status, proposal: np });
    ntf.push(['hoc_vien', st.id, 'Cập nhật yêu cầu đổi lịch', status === 'pending' ? 'Giáo viên buổi gốc đã duyệt; đang chờ giáo viên buổi nhận.' : status === 'approved' ? 'Đã chuyển sang buổi đã chọn.' : 'Yêu cầu đã bị từ chối. ' + note, `exchange-${r.id}-${legacyStage(np.approval_stage)}`]);
  }

  /* ---------------- xác nhận thanh toán (học viên gửi, quản trị duyệt) ---------------- */
  async payPage(u: AuthUser) {
    if (!isStudent(u)) throw new ForbiddenException('Dành cho học viên.');
    const st = await this.prisma.student.findUnique({ where: { id: u.entityId } }); if (!st) throw new ForbiddenException('Không tìm thấy hồ sơ.');
    const d = dataOf(st), a = await this.prisma.payment.aggregate({ where: { studentId: st.id }, _sum: { amount: true }, _count: { _all: true } });
    const paid = paidAmount(d.openingPaid, Number(a._sum.amount ?? 0), a._count._all, d.paidLegacy), total = Number(st.tuitionTotal), today = nowVN().date;
    const options = await this.hocPhi.optionsForStudent(st, today), cfg: any = (await this.settings.get<Record<string, any>>('dtlx_qldt_notify_settings')) ?? {};
    return { token: await this.token(u), total, paid, debt: Math.max(0, total - paid), code: st.profileCode ?? '', name: st.fullName, schedule: scheduleBalance(Array.isArray(st.feeSchedule) ? (st.feeSchedule as any) : [], paid, today), options, selected: st.id, bank: cfg.vietqr_bank ?? '', account: cfg.vietqr_account ?? '', holder: cfg.vietqr_account_name ?? '' };
  }
  async payConfirm(u: AuthUser, b: Record<string, any>, files: Express.Multer.File[]) {
    if (!isStudent(u)) fail('Dành cho học viên.');
    await withNamedLock(this.prisma, 'student-save', async (tx) => {
      const tok = await this.consume(tx, b), st = await tx.student.findUnique({ where: { id: u.entityId } }), today = nowVN().date;
      const quote = paymentQuote(await this.hocPhi.optionsForStudent(st, today, tx), b); if ('error' in quote) fail(quote.error);
      const q = quote as Exclude<typeof quote, { error: string }>, ref = sanitizeText(b.reference);
      const created: string[] = [], f = files.find((x) => x.fieldname === 'payment_proof' && x.size > 0);
      try {
        const fid = f ? await this.files.store(tx, f.buffer, f.originalname || 'xac-nhan', 'student', st.id, 0, created) : 0, note = `${q.label} — Xác nhận chuyển khoản ${fmt(q.amount)} VNĐ${ref ? ' · Mã GD: ' + ref : ''}`;
        const r = await tx.request.create({ data: { studentId: st.id, requestType: 'payment', reason: note, paymentAmount: q.amount, attachmentId: fid || null, status: 'pending', proposedData: { payment_choice: q }, operationToken: tok } });
        await this.notify.send('admin', 0, 'payment', 'Học viên xác nhận thanh toán', `${st.fullName}: ${note}`, 'payment-request-' + r.id);
      } catch (e) { await this.files.cleanup(created); throw e; }
    });
    return { message: 'Đã gửi xác nhận thanh toán. Trung tâm sẽ đối soát trước khi ghi nhận đã thu tiền.' };
  }
  /** Duyệt / từ chối đơn xác nhận thanh toán (action=handle). */
  async handlePayment(u: AuthUser, b: Record<string, any>) {
    if (!isAdmin(u)) fail('Chỉ quản trị viên duyệt đơn.');
    const id = Number(b.id) || 0, status = b.status === 'approved' ? 'approved' : 'rejected', note = sanitizeTextarea(b.admin_note);
    let sid = 0;
    await withNamedLock(this.prisma, 'student-save', async (tx) => {
      const r = id ? await tx.request.findUnique({ where: { id } }) : null; if (!r) fail('Không tìm thấy đơn.');
      const st = await tx.student.findUnique({ where: { id: r!.studentId } }); if (!st || !(await this.scope.canSeeClass(u, st.classId))) fail('Học viên ngoài phạm vi phụ trách.'); sid = st!.id;
      if (r!.requestType !== 'payment') fail('Duyệt đơn lịch học/học bù/bảo lưu tại Duyệt lịch để liên kết buổi chính thức.');
      if (!canAccess(u, 'hoc-phi')) fail('Bạn không có quyền thực hiện nghiệp vụ này.');
      if (r!.status !== 'pending') fail('Đơn thanh toán đã xử lý; không được duyệt lại hoặc đổi trạng thái.');
      if (status === 'approved') await this.hocPhi.approveRequest(tx, u, r, st, note);
      else await tx.request.update({ where: { id }, data: { status, adminNote: note, handledBy: u.entityId } });
    });
    await this.notify.send('hoc_vien', sid, 'request', 'Yêu cầu của bạn đã được ' + (status === 'approved' ? 'duyệt' : 'từ chối'), note || 'Không có ghi chú thêm.', `request-${id}-${status}`);
    return { message: 'Đã xử lý yêu cầu.' };
  }
}

@Controller()
export class RequestsController {
  constructor(private s: RequestsService) {}
  @Get('requests-page') page(@CurrentUser() u: AuthUser) { return this.s.page(u); }
  @Post('requests-create') create(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.create(u, b); }
  @Post('requests-handle') handle(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.handlePayment(u, b); }
  @Get('requests-inbox') @StaffOnly() inbox(@CurrentUser() u: AuthUser) { return this.s.inbox(u); }
  @Post('requests-review') @StaffOnly() review(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.review(u, b); }
  @Get('pay-page') pay(@CurrentUser() u: AuthUser) { return this.s.payPage(u); }
  @Post('pay-confirm') @UseInterceptors(AnyFilesInterceptor({ limits: { fileSize: 15 * 1024 * 1024 } })) payConfirm(@CurrentUser() u: AuthUser, @Body() b: any, @UploadedFiles() f: Express.Multer.File[]) { return this.s.payConfirm(u, b, f ?? []); }
}
