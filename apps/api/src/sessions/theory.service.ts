/** Lịch lý thuyết cố định: tự xếp 6 buổi liên tiếp khi học viên chọn online/trực tiếp, xác nhận tham gia, gửi Zalo kèm link học. */
import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, HttpException, Injectable, NotFoundException, Param, ParseIntPipe, Post, Put, Query } from '@nestjs/common';
import { publicOrigin } from '../common/tin-text';
import { randomBytes } from 'crypto';
import { zaloOaFollowUrl } from '../common/zalo-oa-box';
import { PrismaService } from '../prisma/prisma.service';
import { sanitizeText } from '../common/fee-schedule';
import { dayFull } from '../common/schedule-change';
import { SettingsService } from '../common/settings.service';
import { AuditService } from '../common/audit.service';
import { NotifyService } from '../common/notify.service';
import { AdminOnly, CurrentUser, Public, OfficeOnly, StaffOnly, StudentOnly } from '../auth/decorators';
import { AuthUser, isAdmin, isOffice, isStudent } from '../auth/access';
import { INACTIVE_STATUSES } from '../common/constants';
import { addDays, dateToDb, dbToDate, isDate, isHM, nowVN, overlaps, toMinutes, weekdayOf } from '../common/time';
import { SessSnap, emitLich, snapKey, snapOf } from '../common/lich-bus';
import { zaloChatLink } from '../common/zalo-queue';
import { BranchService } from '../common/branch.service';
import { isoWeekKey, isoWeekday } from '../common/notify-delivery';
import { normalizeN8nRules } from '../common/n8n-jobs';
import { TEST_ENV_KEY, normalizeTestEnv } from '../common/test-env';
import { duocGuiZalo } from '../common/pham-vi-gui';
import { DEFAULT_THEORY, MODE_LABEL, WEEKDAY_LABEL, THEORY_MODES, TheoryConfig, modeWithSchedule, TheoryMode, confirmState, isTheoryMode, normalizeTheoryConfig, theoryConfigErrors, theoryDates, theoryFinished, theoryLicenseOk, theoryMessage, makeConfirmToken, parseConfirmToken, verifyConfirmToken } from '../common/theory';
import { jwtSecret } from '../auth/auth.service';
import { SCHOOLS_KEY, normalizeSchools, treoGioLink } from '../common/schools';
import { truongCuaKhoa } from '../common/khoa-info';
import { SessionsService } from './sessions.service';

import { TEACHER_STAFF } from '../common/teacher-staff';
export const THEORY_KEY = 'theory_schedule';
const dataOf = (s: any): Record<string, any> => (s?.data && typeof s.data === 'object' && !Array.isArray(s.data) ? { ...s.data } : {});
const isTheorySession = (s: { type: string; classId: number | null; data: any }) => s.type === 'Lý thuyết' && s.classId === null && dataOf(s).theory === true;
const placeOf = (m: TheoryMode, cfg: TheoryConfig) => (m === 'online' ? (cfg.online.joinUrl || 'Học online') : (cfg.offline.place || ''));

/** Lịch lý thuyết hiện có của một học viên (rút gọn cho tin chào hồ sơ mới). */
export interface LichLyThuyet { conLai: number; /** Ngày buổi cuối (kể cả đã qua). */ cuoi: string; tiep: { ngay: string; bat_dau: string; ket_thuc: string; hinh_thuc: 'online' | 'truc_tiep'; link_hoc: string; dia_diem: string } | null }

@Injectable()
export class TheoryService {
  constructor(private prisma: PrismaService, private settings: SettingsService, private audit: AuditService, private notify: NotifyService, private sessions: SessionsService, private branches: BranchService) {}

  /** Gốc địa chỉ công khai của trang web (WEB_ORIGIN); rỗng nếu chưa cấu hình. */
  private webOrigin() { return publicOrigin(); }
  private confirmUrlFrom(studentId: number, enrolledAt: unknown): string {
    const base = this.webOrigin();
    return base && enrolledAt ? `${base}/admin/xac-nhan-ly-thuyet?t=${makeConfirmToken(studentId, String(enrolledAt), jwtSecret())}` : '';
  }
  /** Link xác nhận tham gia (không cần đăng nhập) của học viên đã được xếp lịch; rỗng nếu chưa có lịch hoặc chưa cấu hình WEB_ORIGIN. */
  async confirmUrl(studentId: number): Promise<string> {
    const st = await this.prisma.student.findUnique({ where: { id: studentId }, select: { data: true } });
    return this.confirmUrlFrom(studentId, dataOf(st).theory?.enrolledAt);
  }

  async config(): Promise<TheoryConfig> { return normalizeTheoryConfig(await this.settings.get(THEORY_KEY, DEFAULT_THEORY)); }

  /** Thông tin học online 120 giờ cho một học viên: link theo trường của khóa, rồi trường trong hồ sơ, rồi link chung ở cài đặt lý thuyết. */
  async lmsFor(cfg: TheoryConfig, st: { classId: number | null; data: unknown } | null) { return { ...cfg.lms, url: treoGioLink(normalizeSchools(await this.settings.get(SCHOOLS_KEY, null)), await truongCuaKhoa(this.prisma, st?.classId), st?.data, cfg.lms.url).link }; }

  /** Giáo viên lý thuyết: theo cấu hình, nếu chưa chọn thì lấy giáo viên lý thuyết đang làm việc (mặc định thầy lý thuyết duy nhất của trường). */
  async teacherFor(cfg: TheoryConfig): Promise<{ id: number; name: string } | null> {
    if (cfg.teacherId) {
      const t = await this.prisma.staff.findUnique({ where: { id: cfg.teacherId }, select: { id: true, fullName: true, role: true } });
      if (t && ['giao_vien', 'admin'].includes(t.role)) return { id: t.id, name: t.fullName };
    }
    const t = await this.prisma.staff.findFirst({ where: { AND: [TEACHER_STAFF], workStatus: 'Đang làm việc', OR: [{ teacherType: { in: ['Lý thuyết', 'Cả hai'] } }, { teacherType: null }] }, orderBy: { id: 'asc' }, select: { id: true, fullName: true } });
    return t ? { id: t.id, name: t.fullName } : null;
  }

  async configView() {
    const cfg = await this.config();
    const teachers = await this.prisma.staff.findMany({ where: { AND: [TEACHER_STAFF], workStatus: 'Đang làm việc', OR: [{ teacherType: { in: ['Lý thuyết', 'Cả hai'] } }, { teacherType: null }] }, orderBy: { fullName: 'asc' }, select: { id: true, fullName: true, teacherType: true } });
    return { config: cfg, teacher: await this.teacherFor(cfg), teachers: teachers.map((t) => ({ id: t.id, name: t.fullName, type: t.teacherType ?? '' })) };
  }

  /** Mốc "tự mở học sân thô/sa hình sau N ngày": chỉnh từ thẻ "Mốc nhắc việc cho n8n" (một nơi duy nhất cho mốc mở và mốc mời sân thô). */
  async setEarlyAfterDays(u: AuthUser, days: number) {
    const cfg = normalizeTheoryConfig({ ...(await this.config()), earlyAfterDays: days });
    await this.settings.set(u, THEORY_KEY, cfg);
    return cfg.earlyAfterDays;
  }

  async saveConfig(u: AuthUser, body: any) {
    if (!isAdmin(u)) throw new ForbiddenException('Chỉ quản trị viên được đổi lịch lý thuyết.');
    const errs = theoryConfigErrors(body);
    if (errs.length) throw new BadRequestException(errs.join(' '));
    const cfg = normalizeTheoryConfig({ ...(await this.config()), ...body }); // trường không gửi (vd. danh sách hạng) giữ nguyên
    await this.settings.set(u, THEORY_KEY, cfg);
    const synced = await this.syncFuture(cfg);
    await this.audit.log(u, 'update', 'cai-dat-ly-thuyet', 0, 'Lịch lý thuyết');
    return { message: `Đã lưu lịch lý thuyết.${synced ? ` Đã cập nhật giờ/địa điểm/giáo viên cho ${synced} buổi chưa diễn ra.` : ''} Ngày học của người đã được xếp lịch giữ nguyên; thứ trong tuần mới áp dụng cho học viên đăng ký sau.`, ...(await this.configView()) };
  }

  /** Áp giờ, địa điểm, giáo viên mới cho các buổi lý thuyết chưa diễn ra và chưa điểm danh (không đổi ngày). */
  private async syncFuture(cfg: TheoryConfig) {
    const today = nowVN().date, teacher = await this.teacherFor(cfg);
    const rows = await this.prisma.session.findMany({ where: { classId: null, type: 'Lý thuyết', date: { gte: dateToDb(today) }, attendance: { none: {} } } });
    let n = 0;
    for (const s of rows.filter(isTheorySession)) {
      const m = dataOf(s).mode as TheoryMode;
      if (!isTheoryMode(m)) continue;
      await this.prisma.session.update({ where: { id: s.id }, data: { startTime: cfg[m].start, endTime: cfg[m].end, location: placeOf(m, cfg) || null, teacherId: teacher?.id ?? null } });
      n++;
    }
    return n;
  }

  /** Xem trước các ngày sẽ được xếp (không lưu). */
  async preview(mode: unknown) {
    if (!isTheoryMode(mode)) throw new BadRequestException('Hình thức học lý thuyết không hợp lệ.');
    const cfg = await this.config(), now = nowVN(), m = cfg[mode];
    return { mode, label: MODE_LABEL[mode], start: m.start, end: m.end, dates: theoryDates(now.date, now.minutes, m, cfg.sessions, cfg.leadHours) };
  }

  /**
   * Xếp (hoặc xếp lại) lịch lý thuyết của học viên. Buổi chung theo ngày: chưa có thì tạo, có rồi thì thêm học viên vào.
   * Chạy lại cùng hình thức không tạo trùng. Đổi hình thức: bỏ các buổi chưa diễn ra, xếp lại số buổi còn thiếu.
   */
  async enroll(u: AuthUser, studentId: number, modeIn: unknown, opts: { notify?: boolean; leadHours?: number; batDau?: string } = {}) {
    if (!isTheoryMode(modeIn)) throw new BadRequestException('Hình thức học lý thuyết không hợp lệ.');
    const mode: TheoryMode = modeIn, cfg = await this.config();
    if (!cfg.enabled) throw new BadRequestException('Chưa bật lịch lý thuyết cố định.');
    const st = await this.prisma.student.findUnique({ where: { id: studentId } });
    if (!st) throw new NotFoundException('Không tìm thấy học viên.');
    if (!theoryLicenseOk(cfg, st.licenseClass)) throw new BadRequestException(`Hạng ${st.licenseClass || '(chưa chọn)'} không học lý thuyết theo lịch cố định.`);
    if (INACTIVE_STATUSES.includes(st.status)) throw new BadRequestException('Học viên đang bảo lưu/nghỉ/đã lưu trữ.');
    const teacher = await this.teacherFor(cfg), m = cfg[mode], now = nowVN();
    // "Buổi đầu": văn phòng chọn ngày buổi đầu (có thể là buổi đã học, vd 24/12); xếp đủ số buổi liên tiếp từ ngày đó, buổi đã qua tính là đã học.
    const batDau = String(opts.batDau ?? '').trim();
    if (batDau) {
      if (!isDate(batDau)) throw new BadRequestException('Ngày buổi đầu không hợp lệ (dạng yyyy-mm-dd).');
      if (batDau < addDays(now.date, -90) || batDau > addDays(now.date, 90)) throw new BadRequestException('Ngày buổi đầu phải trong khoảng 90 ngày quanh hôm nay.');
      if (weekdayOf(batDau) !== m.weekday) throw new BadRequestException(`Buổi đầu phải rơi vào ${WEEKDAY_LABEL[m.weekday]} (lịch ${MODE_LABEL[mode].toLowerCase()} cố định).`);
    }
    const out = await this.sessions.withLock(async (tx) => {
      const fresh = await tx.student.findUniqueOrThrow({ where: { id: studentId }, select: { data: true } });
      const cur = dataOf(fresh).theory as { mode?: string } | undefined;
      const mine = (await tx.sessionParticipant.findMany({ where: { studentId, kind: 'guest', session: { type: 'Lý thuyết', classId: null } }, include: { session: true } })).filter((p: any) => isTheorySession(p.session));
      const begun = (s: any) => dbToDate(s.date) < now.date || (dbToDate(s.date) === now.date && toMinutes(s.startTime) <= now.minutes);
      const past = mine.filter((p: any) => begun(p.session)), future = mine.filter((p: any) => !begun(p.session));
      if (!batDau && cur?.mode === mode && (future.length || past.length >= cfg.sessions)) return { changed: false as const };
      const remaining = cfg.sessions - past.length;
      if (!batDau && remaining <= 0) throw new BadRequestException('Học viên đã đủ số buổi lý thuyết theo lịch.');
      if (batDau) {   // "Buổi đầu" phải thật sự là buổi đầu: đã học buổi nào trước ngày đó thì lịch sẽ thừa buổi
        const truoc = past.map((p: any) => dbToDate(p.session.date)).filter((d: string) => d < batDau).sort()[0];
        if (truoc) throw new BadRequestException(`Học viên đã có buổi lý thuyết ngày ${truoc.split('-').reverse().join('/')}, trước ngày buổi đầu vừa chọn. Hãy chọn buổi đầu từ ngày đó trở về trước.`);
      }
      const cuDs = future.map((p: any) => snapOf(p.session)).sort((a: SessSnap, b: SessSnap) => snapKey(a).localeCompare(snapKey(b)));   // các buổi sắp tới của lịch cũ (để báo đổi lịch)
      if (future.length) {
        const ids = future.map((p: any) => p.sessionId as number);
        await tx.sessionParticipant.deleteMany({ where: { studentId, sessionId: { in: ids }, kind: { in: ['guest', 'confirmed'] } } });
        for (const id of ids) if ((await tx.sessionParticipant.count({ where: { sessionId: id, kind: 'guest' } })) === 0 && (await tx.attendance.count({ where: { sessionId: id } })) === 0) await tx.session.delete({ where: { id } });
      }
      const havePast = new Set(past.map((p: any) => dbToDate(p.session.date)));
      const dates = batDau ? Array.from({ length: cfg.sessions }, (_, i) => addDays(batDau, 7 * i)).filter((d) => !havePast.has(d)).slice(0, Math.max(0, remaining)) : theoryDates(now.date, now.minutes, m, remaining, opts.leadHours ?? cfg.leadHours);
      // Không xếp lý thuyết đè lên buổi thực hành đã có của học viên (học thực hành sớm): báo rõ để dời buổi thực hành trước.
      const clash = await tx.session.findMany({ where: { type: 'Thực hành', date: { in: dates.map((x: string) => dateToDb(x)) }, OR: [{ studentId }, { participants: { some: { studentId, kind: 'participant' } } }] }, select: { date: true, startTime: true, endTime: true } });
      const hit = clash.find((c: any) => toMinutes(c.startTime) < toMinutes(m.end) && toMinutes(m.start) < toMinutes(c.endTime));
      if (hit) throw new BadRequestException(`Học viên có buổi thực hành ${hit.startTime}–${hit.endTime} ngày ${dbToDate(hit.date).split('-').reverse().join('/')} trùng giờ học lý thuyết. Hãy dời buổi thực hành đó trước rồi xếp lý thuyết.`);
      for (const date of dates) {
        const sid = await this.ensureSession(tx, date, mode, m.start, m.end, teacher?.id ?? null, placeOf(mode, cfg) || null);
        await tx.sessionParticipant.createMany({ data: [{ sessionId: sid, studentId, kind: 'guest' }], skipDuplicates: true });
      }
      const all = [...past.map((p: any) => dbToDate(p.session.date)), ...dates].sort();
      const data = dataOf(fresh);
      data.theory = { mode, startDate: all[0], endDate: all[all.length - 1], endTime: m.end, count: cfg.sessions, enrolledAt: new Date().toISOString() };
      delete data.theoryChoice; // đã duyệt và xếp lịch
      await tx.student.update({ where: { id: studentId }, data: { data } });
      return { changed: true as const, dates: all, cuDs };
    });
    if (!out.changed) return { changed: false, ...(await this.planOf(studentId)) };
    await this.audit.log(u, 'update', 'ly-thuyet', studentId, `Xếp ${out.dates.length} buổi lý thuyết (${MODE_LABEL[mode]})${batDau ? `, buổi đầu ${batDau.split('-').reverse().join('/')}` : ''}`);
    if (opts.notify !== false) await this.baoLichMoi(studentId, out.cuDs).catch(() => undefined);
    return { changed: true, ...(await this.planOf(studentId)) };
  }

  /**
   * Báo học viên sau khi xếp / xếp lại lịch lý thuyết: đúng MỘT tin Zalo cho mỗi lần đổi.
   * - lịch sắp tới không đổi gì, hoặc mọi buổi đã qua: không báo;
   * - buổi gần nhất đổi (ngày, giờ hoặc hình thức) và tin xác nhận tới được học viên: gửi tin xác nhận "đổi" kèm toàn bộ buổi mới, tin "Lịch học lý thuyết" chỉ hiện trong ứng dụng;
   * - còn lại (xếp lần đầu, chỉ thêm buổi, chưa có Zalo ID…): tin "Lịch học lý thuyết" như thường, chỉ gồm buổi chưa diễn ra.
   */
  private async baoLichMoi(studentId: number, cuDs: SessSnap[]) {
    const now = nowVN(), cfg = await this.config();
    const moiDs = (await this.prisma.session.findMany({ where: { type: 'Lý thuyết', classId: null, date: { gte: dateToDb(now.date) }, participants: { some: { studentId, kind: 'guest' } } }, orderBy: [{ date: 'asc' }, { startTime: 'asc' }] }))
      .filter((s) => isTheorySession(s) && !(dbToDate(s.date) === now.date && toMinutes(s.startTime) <= now.minutes)).map(snapOf);
    const key = (s: SessSnap) => `${snapKey(s)} ${s.online}`, tin = await this.lichConLai(studentId);
    if (!tin || !moiDs.length || moiDs.map(key).join('|') === cuDs.map(key).join('|')) return;
    const doi = cuDs.length > 0 && key(moiDs[0]) !== key(cuDs[0]), quaXacNhan = doi && (await this.xacNhanDoiToiDuoc(studentId));
    // Không gửi được tin xác nhận thì sự kiện chỉ dùng để gỡ tin của buổi cũ (khongBao), học viên nhận tin "Lịch học lý thuyết"
    if (cuDs.length) emitLich({ suKien: 'doi', studentIds: [studentId], nguon: 'nhan_vien', cu: cuDs[0], moi: moiDs[0], moiDs, linkHoc: cfg.online.joinUrl, ...(quaXacNhan ? {} : { khongBao: true }) });
    await this.notify.send('hoc_vien', studentId, 'schedule', tin.title, tin.message, `theory-${studentId}-${Date.now()}`, { chiApp: quaXacNhan });
  }

  /** Buổi chung của một ngày/hình thức/giờ: chưa có thì tạo. */
  private async ensureSession(tx: any, date: string, mode: TheoryMode, start: string, end: string, teacherId: number | null, location: string | null): Promise<number> {
    // Mỗi ngày/hình thức/giờ chỉ MỘT buổi chung cho mọi học viên (mọi chi nhánh): một thầy, một link.
    const found = (await tx.session.findMany({ where: { classId: null, type: 'Lý thuyết', date: dateToDb(date), startTime: start } })).find((x: any) => isTheorySession(x) && dataOf(x).mode === mode);
    if (found) return found.id;
    return (await tx.session.create({ data: { classId: null, branchId: 0, teacherId, date: dateToDb(date), startTime: start, endTime: end, type: 'Lý thuyết', category: 'ly_thuyet', content: `Lý thuyết ${mode === 'online' ? 'online' : 'trực tiếp'}`, location, data: { theory: true, mode } } })).id;
  }

  /**
   * Tin lịch lý thuyết làm mới theo hệ thống: chỉ các buổi CHƯA diễn ra, giờ đúng giờ của từng buổi.
   * null = học viên có lịch nhưng mọi buổi đã qua (tin cũ nên bỏ); undefined = không có lịch lý thuyết trong hệ thống (giữ tin cũ).
   */
  async lichConLai(studentId: number): Promise<{ title: string; message: string } | null | undefined> {
    const plan = await this.planOf(studentId);
    if (!plan.mode || !plan.sessions.length) return undefined;
    const cfg = await this.config(), st = await this.prisma.student.findUnique({ where: { id: studentId }, select: { cccd: true, classId: true, data: true } }), now = nowVN();
    const future = plan.sessions.filter((s: any) => s.date > now.date || (s.date === now.date && toMinutes(s.end) > now.minutes));
    if (!future.length) return null;
    const th = dataOf(st).theory ?? null;
    return theoryMessage(plan.mode, future.map((s: any) => ({ date: s.date, start: s.start, end: s.end })), cfg[plan.mode], this.confirmUrlFrom(studentId, th?.enrolledAt), await this.lmsFor(cfg, st), st?.cccd, { numbers: future.map((s: any) => s.no), conLai: future.length < plan.sessions.length });
  }

  /** Học viên nào đã có ít nhất một buổi lý thuyết trong hệ thống (kể cả đã qua): số buổi chưa diễn ra và buổi gần nhất. Không có trong kết quả = chưa có lịch. */
  async lichTom(studentIds: number[]): Promise<Map<number, LichLyThuyet>> {
    const out = new Map<number, LichLyThuyet>(); if (!studentIds.length) return out;
    const cfg = await this.config(), now = nowVN();
    const parts = (await this.prisma.sessionParticipant.findMany({ where: { studentId: { in: studentIds }, kind: 'guest', session: { type: 'Lý thuyết', classId: null } }, select: { studentId: true, session: true } })).filter((p) => isTheorySession(p.session))
      .sort((a, b) => (dbToDate(a.session.date) + a.session.startTime).localeCompare(dbToDate(b.session.date) + b.session.startTime));
    for (const { studentId, session: s } of parts) {
      const date = dbToDate(s.date), x = out.get(studentId) ?? { conLai: 0, tiep: null, cuoi: date }; out.set(studentId, x); x.cuoi = date;   // đã xếp theo ngày: dòng sau cùng là buổi cuối
      if (date < now.date || (date === now.date && toMinutes(s.endTime) <= now.minutes)) continue;
      x.conLai++;
      if (!x.tiep) { const d = dataOf(s), online = d.mode !== 'offline'; x.tiep = { ngay: date, bat_dau: s.startTime, ket_thuc: s.endTime, hinh_thuc: online ? 'online' : 'truc_tiep', link_hoc: online ? String(d.joinUrl || cfg.online.joinUrl || '') : '', dia_diem: online ? '' : (s.location || cfg.offline.place) }; }
    }
    return out;
  }

  /**
   * Tin xác nhận "đổi lịch" (xac_nhan_lich) có tới được học viên này qua n8n không: loại tin và mục "Đổi buổi" đang bật, môi trường thử cho phép,
   * và kênh gửi được (kênh chỉ OA thì học viên phải có Zalo ID đang quan tâm OA).
   */
  private async xacNhanDoiToiDuoc(studentId: number): Promise<boolean> {
    const r = normalizeN8nRules(await this.settings.get('n8n_rules', null));
    if (!r.loaiBat.xac_nhan_lich || !r.xacNhanLich.doi ) return false;
    const st = await this.prisma.student.findUnique({ where: { id: studentId }, select: { id: true, licenseClass: true, createdAt: true, data: true } });
    if (!st || !duocGuiZalo(st, normalizeTestEnv(await this.settings.get(TEST_ENV_KEY, null)), r.chiGuiTuNgay)) return false;
    return (r.kenhGui.xac_nhan_lich ?? 'chi_oa_bo_qua') !== 'chi_oa_bo_qua' || (await this.prisma.zaloContact.count({ where: { studentId, following: true } })) > 0;
  }

  /** Lịch lý thuyết của một học viên (kèm link học, trạng thái xác nhận). */
  async planOf(studentId: number) {
    const cfg = await this.config(), now = nowVN();
    const st = await this.prisma.student.findUnique({ where: { id: studentId }, select: { id: true, fullName: true, phone: true, cccd: true, licenseClass: true, classId: true, data: true } });
    if (!st) throw new NotFoundException('Không tìm thấy học viên.');
    const th = dataOf(st).theory ?? null;
    const parts = await this.prisma.sessionParticipant.findMany({ where: { studentId, kind: { in: ['guest', 'confirmed'] }, session: { type: 'Lý thuyết', classId: null } }, include: { session: { include: { teacher: { select: { fullName: true } }, attendance: { where: { studentId }, select: { attendanceStatus: true } } } } } });
    const confirmed = new Set(parts.filter((p) => p.kind === 'confirmed').map((p) => p.sessionId));
    const rows = parts.filter((p) => p.kind === 'guest' && isTheorySession(p.session)).map((p) => p.session).sort((a, b) => (dbToDate(a.date) + a.startTime).localeCompare(dbToDate(b.date) + b.startTime));
    const sessions = rows.map((s, i) => {
      const d = dataOf(s), mode = (isTheoryMode(d.mode) ? d.mode : 'online') as TheoryMode, date = dbToDate(s.date), state = confirmState(date, s.startTime, now);
      const attended = s.attendance[0]?.attendanceStatus === 'co_mat', done = confirmed.has(s.id) || attended;
      return { id: s.id, no: i + 1, date, start: s.startTime, end: s.endTime, mode, modeLabel: MODE_LABEL[mode], teacher: s.teacher?.fullName ?? '', place: mode === 'offline' ? (s.location || cfg.offline.place) : '', joinUrl: mode === 'online' ? String(d.joinUrl || cfg.online.joinUrl || '') : '', passcode: mode === 'online' ? String(d.passcode || cfg.online.passcode || '') : '', confirmed: done, absent: !done && state === 'closed', state, canConfirm: !done && state === 'open' };
    });
    const mode: TheoryMode | null = isTheoryMode(th?.mode) ? th.mode : null;
    const pend = dataOf(st).theoryChoice, pendingMode: TheoryMode | null = !mode && isTheoryMode(pend?.mode) ? pend.mode : null;
    const msg = mode && sessions.length ? theoryMessage(mode, sessions, cfg[mode], this.confirmUrlFrom(studentId, th?.enrolledAt), await this.lmsFor(cfg, st), st.cccd) : null;
    const text = msg ? `Chào ${st.fullName}, trung tâm xin gửi lịch học lý thuyết của anh/chị:\n${msg.message}` : '';
    return { enabled: cfg.enabled, eligible: theoryLicenseOk(cfg, st.licenseClass), pendingMode, pendingLabel: pendingMode ? MODE_LABEL[pendingMode] : '', modes: { online: modeWithSchedule('online', cfg.online), offline: modeWithSchedule('offline', cfg.offline) }, mode, modeLabel: mode ? MODE_LABEL[mode] : '', total: cfg.sessions, finished: theoryFinished(th, now), confirmedCount: sessions.filter((s) => s.confirmed).length, sessions, zalo: { text, link: zaloChatLink(st.phone), phone: st.phone ?? '' } };
  }

  /**
   * Ghi nhận hình thức học lý thuyết học viên (hoặc nhân viên) chọn. CHƯA xếp lịch: văn phòng duyệt (ngày nào cũng được), lúc đó mới xếp.
   * Học viên đã được xếp lịch mà đổi hình thức thì chỉ văn phòng làm được và xếp lại ngay. mode rỗng = bỏ lựa chọn đang chờ.
   */
  async choose(u: AuthUser, studentId: number, modeIn: unknown) {
    const cfg = await this.config();
    const st = await this.prisma.student.findUnique({ where: { id: studentId }, select: { data: true, licenseClass: true, status: true } });
    if (!st) throw new NotFoundException('Không tìm thấy học viên.');
    const data = dataOf(st), cur = data.theory?.mode as string | undefined;
    if (modeIn === '' || modeIn === null || modeIn === undefined) {
      if (data.theoryChoice) { delete data.theoryChoice; await this.prisma.student.update({ where: { id: studentId }, data: { data } }); }
      return { pending: false, changed: false, ...(await this.planOf(studentId)) };
    }
    if (!isTheoryMode(modeIn)) throw new BadRequestException('Hình thức học lý thuyết không hợp lệ.');
    if (!cfg.enabled) throw new BadRequestException('Chưa bật lịch lý thuyết cố định.');
    if (!theoryLicenseOk(cfg, st.licenseClass)) throw new BadRequestException(`Hạng ${st.licenseClass || '(chưa chọn)'} không học lý thuyết theo lịch cố định.`);
    if (cur) {
      if (cur === modeIn) return { pending: false, changed: false, ...(await this.planOf(studentId)) };
      if (!isOffice(u)) throw new BadRequestException('Bạn đã được xếp lịch lý thuyết. Muốn đổi hình thức hãy liên hệ trung tâm.');
      return { pending: false, ...(await this.enroll(u, studentId, modeIn)) };
    }
    // Tùy chọn (mặc định tắt): chọn xong là xếp lịch và báo ngay, bỏ qua bước duyệt của văn phòng. Bật ở Cài đặt → Lịch lý thuyết.
    if (cfg.autoApprove) return { pending: false, ...(await this.enroll(u, studentId, modeIn)) };
    if (data.theoryChoice?.mode !== modeIn) {
      data.theoryChoice = { mode: modeIn, at: new Date().toISOString(), by: isStudent(u) ? 'student' : 'staff' };
      await this.prisma.student.update({ where: { id: studentId }, data: { data } });
      await this.audit.log(u, 'update', 'ly-thuyet', studentId, `Chọn học lý thuyết ${MODE_LABEL[modeIn].toLowerCase()} (chờ duyệt)`);
    }
    return { pending: true, changed: false, ...(await this.planOf(studentId)) };
  }

  /** Học viên đúng hạng, đang học, chưa được xếp lịch lý thuyết. Trong request, Prisma tự lọc theo chi nhánh của người xem; job nền thấy tất cả. */
  private async pendingRows(cfg: TheoryConfig) {
    const rows = await this.prisma.student.findMany({ where: { licenseClass: { in: cfg.licenses }, status: { notIn: [...INACTIVE_STATUSES, 'Đã thi đạt', 'Đã cấp GPLX'] }, participants: { none: { kind: 'guest', session: { type: 'Lý thuyết', classId: null } } } }, orderBy: [{ intakeDate: 'asc' }, { id: 'asc' }], take: 1000, select: { id: true, fullName: true, phone: true, licenseClass: true, profileCode: true, status: true, intakeDate: true, branchId: true, data: true } });
    return rows.filter((r) => !dataOf(r).theory);
  }

  /** Danh sách chờ duyệt (theo chi nhánh người xem), kèm lựa chọn nếu đã chọn. */
  async pending() {
    const cfg = await this.config(), now = nowVN();
    const bnames = new Map((await this.branches.all()).map((b) => [b.id, b.name])), def = await this.branches.defaultId();
    const items = (await this.pendingRows(cfg)).map((r) => { const c = dataOf(r).theoryChoice; return { id: r.id, name: r.fullName, phone: r.phone ?? '', license: r.licenseClass ?? '', code: r.profileCode ?? '', status: r.status, registered: dbToDate(r.intakeDate), branch: bnames.get(r.branchId || def) ?? '', choice: isTheoryMode(c?.mode) ? c.mode : '', by: c?.by ?? '', zalo: zaloChatLink(r.phone) }; });
    const preview: Record<string, { label: string; first: string; last: string }> = {};
    for (const m of THEORY_MODES) { const d = theoryDates(now.date, now.minutes, cfg[m], cfg.sessions, cfg.leadHours); preview[m] = { label: modeWithSchedule(m, cfg[m]), first: d[0] ?? '', last: d[d.length - 1] ?? '' }; }
    return { enabled: cfg.enabled, total: cfg.sessions, multiBranch: bnames.size > 1, preview, items };
  }

  /**
   * Nhắc văn phòng duyệt lịch lý thuyết vào sáng thứ Hai (mỗi người một thông báo mỗi tuần, đếm theo chi nhánh người đó phụ trách).
   * Chạy từ job nền; chạy lại hoặc chạy bù trong tuần không gửi trùng.
   */
  async mondayReminders(today: string, weekday = 1): Promise<number> {
    if (isoWeekday(today) !== weekday) return 0;
    const cfg = await this.config();
    if (!cfg.enabled) return 0;
    const rows = await this.pendingRows(cfg);
    if (!rows.length) return 0;
    const def = await this.branches.defaultId(), week = isoWeekKey(today);
    const staff = await this.prisma.staff.findMany({ where: { role: { in: ['admin', 'sap_lich'] }, workStatus: 'Đang làm việc' }, select: { id: true, role: true, superAdmin: true, branchIds: true } });
    let n = 0;
    for (const s of staff) {
      const mine: number[] | null = s.role === 'admin' && s.superAdmin ? null : (Array.isArray(s.branchIds) && s.branchIds.length ? (s.branchIds as any[]).map(Number) : [def]);
      const own = rows.filter((r) => mine === null || mine.includes(r.branchId || def));
      if (!own.length) continue;
      const chosen = own.filter((r) => isTheoryMode(dataOf(r).theoryChoice?.mode)).length;
      const msg = `Có ${own.length} học viên đang chờ xếp lịch lý thuyết (${chosen} đã chọn hình thức, ${own.length - chosen} chưa chọn). Vào Học viên → Duyệt lịch lý thuyết để chốt và xếp lịch tuần này.`;
      if (await this.notify.send(s.role as 'admin' | 'sap_lich', s.id, 'theory_approval', 'Đến lượt duyệt lịch lý thuyết', msg, `theory-approve-${week}-${s.role}-${s.id}`)) n++;
    }
    return n;
  }

  /** Duyệt: xếp lịch cho các học viên đã chốt hình thức (một lần mỗi tuần). Lỗi của người này không chặn người khác. */
  async approve(u: AuthUser, entries: { studentId?: unknown; mode?: unknown }[]) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch được duyệt lịch lý thuyết.');
    if (!Array.isArray(entries) || !entries.length) throw new BadRequestException('Chưa chọn học viên nào.');
    const results: { studentId: number; ok: boolean; message: string }[] = [];
    for (const e of entries.slice(0, 200)) {
      const studentId = Number(e?.studentId) || 0;
      try { const r = await this.enroll(u, studentId, e?.mode, { batDau: String((e as any)?.batDau ?? '') }); results.push({ studentId, ok: true, message: r.changed ? `Đã xếp ${r.sessions.length} buổi` : 'Giữ nguyên lịch' }); }
      catch (err: any) { results.push({ studentId, ok: false, message: String(err?.response?.message ?? err?.message ?? 'Không xếp được') }); }
    }
    return { results, okCount: results.filter((r) => r.ok).length, failCount: results.filter((r) => !r.ok).length };
  }

  /** Ghi nhận học viên tham gia một buổi (chỉ khi đang trong khung giờ xác nhận). */
  private async markJoined(studentId: number, s: { id: number; date: Date; startTime: string }) {
    const state = confirmState(dbToDate(s.date), s.startTime, nowVN());
    if (state === 'closed') throw new BadRequestException('Buổi học đã kết thúc, không thể xác nhận.');
    await this.prisma.sessionParticipant.createMany({ data: [{ sessionId: s.id, studentId, kind: 'confirmed' }], skipDuplicates: true });
  }

  /** Học viên bấm "Xác nhận tham gia" buổi lý thuyết (giáo viên không cần điểm danh). */
  async confirm(u: AuthUser, sessionId: number) {
    if (!isStudent(u)) throw new ForbiddenException('Dành cho học viên.');
    const s = await this.prisma.session.findUnique({ where: { id: sessionId }, include: { participants: { where: { studentId: u.entityId } } } });
    if (!s || !isTheorySession(s) || !s.participants.some((p) => p.kind === 'guest')) throw new NotFoundException('Không tìm thấy buổi lý thuyết của bạn.');
    await this.markJoined(u.entityId, s);
    return { message: 'Đã xác nhận tham gia.', ...(await this.planOf(u.entityId)) };
  }

  /* ---------- Trang xác nhận công khai (link gửi qua Zalo, không cần đăng nhập) ---------- */
  private async studentByToken(token: string) {
    const bad = () => new NotFoundException('Liên kết không hợp lệ hoặc đã hết hạn.');
    const parsed = parseConfirmToken(token);
    if (!parsed) throw bad();
    const st = await this.prisma.student.findUnique({ where: { id: parsed.studentId }, select: { id: true, fullName: true, status: true, data: true } });
    const th = dataOf(st).theory;
    if (!st || !verifyConfirmToken(parsed, th?.enrolledAt, jwtSecret()) || INACTIVE_STATUSES.includes(st.status)) throw bad();
    // Qua ngày cuối của chuỗi buổi thì link hết hạn.
    if (th.endDate && th.endDate < nowVN().date) throw bad();
    return st;
  }

  /** Buổi cần hiển thị trên trang xác nhận: buổi đang mở xác nhận, nếu không có thì buổi sắp tới gần nhất. */
  private async joinTarget(studentId: number) {
    const cfg = await this.config(), now = nowVN();
    const parts = await this.prisma.sessionParticipant.findMany({ where: { studentId, kind: { in: ['guest', 'confirmed'] }, session: { type: 'Lý thuyết', classId: null } }, include: { session: true } });
    const confirmed = new Set(parts.filter((p) => p.kind === 'confirmed').map((p) => p.sessionId));
    const rows = parts.filter((p) => p.kind === 'guest' && isTheorySession(p.session)).map((p) => p.session).sort((a, b) => (dbToDate(a.date) + a.startTime).localeCompare(dbToDate(b.date) + b.startTime));
    const open = rows.find((r) => confirmState(dbToDate(r.date), r.startTime, now) === 'open');
    const target = open ?? null; // buổi gần nhất chưa qua ngày học
    const view = (r: (typeof rows)[number]) => {
      const mode = (isTheoryMode(dataOf(r).mode) ? dataOf(r).mode : 'online') as TheoryMode;
      return { id: r.id, date: dbToDate(r.date), start: r.startTime, end: r.endTime, modeLabel: MODE_LABEL[mode], place: mode === 'offline' ? (r.location || cfg.offline.place) : '', joinUrl: mode === 'online' ? String(dataOf(r).joinUrl || cfg.online.joinUrl || '') : '', passcode: mode === 'online' ? String(dataOf(r).passcode || cfg.online.passcode || '') : '', done: confirmed.has(r.id) };
    };
    return { target, open: !!open, view: target ? view(target) : null };
  }

  async publicInfo(token: string) {
    const st = await this.studentByToken(token), t = await this.joinTarget(st.id);
    const last = st.fullName.trim().split(/\s+/).pop() ?? '';
    const state = !t.view ? 'none' : t.view.done ? 'confirmed' : 'open';
    return { name: last, state, session: t.view, zalo_oa: await zaloOaFollowUrl(this.prisma, this.settings, st.id) };
  }

  async publicConfirm(token: string) {
    const st = await this.studentByToken(token), t = await this.joinTarget(st.id);
    if (!t.target || !t.open) throw new BadRequestException('Hiện không có buổi lý thuyết nào sắp diễn ra để xác nhận.');
    if (!t.view?.done) await this.markJoined(st.id, t.target);
    return { ...(await this.publicInfo(token)), message: 'Đã xác nhận tham gia. Chúc bạn học tốt!' };
  }

  /** Văn phòng xác nhận hộ (hoặc bỏ xác nhận) cho học viên trong buổi đã/đang diễn ra, vd. học viên nhắn Zalo báo có học. */
  async staffConfirm(u: AuthUser, sessionId: number, studentId: number, on: boolean) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch được xác nhận hộ học viên.');
    const s = await this.theorySessionOf(sessionId);
    if (!(await this.prisma.sessionParticipant.count({ where: { sessionId, studentId, kind: 'guest' } }))) throw new NotFoundException('Học viên không thuộc buổi này.');
    if (on) await this.prisma.sessionParticipant.createMany({ data: [{ sessionId, studentId, kind: 'confirmed' }], skipDuplicates: true });
    else {
      if (await this.prisma.attendance.count({ where: { sessionId, studentId, attendanceStatus: 'co_mat' } })) throw new BadRequestException('Giáo viên đã điểm danh có mặt, không bỏ xác nhận được.');
      await this.prisma.sessionParticipant.deleteMany({ where: { sessionId, studentId, kind: 'confirmed' } });
    }
    await this.audit.log(u, 'update', 'ly-thuyet', studentId, `${on ? 'Xác nhận hộ' : 'Bỏ xác nhận'} tham gia buổi lý thuyết #${sessionId}`);
    return this.roster(u, sessionId);
  }

  /** Văn phòng soạn tin Zalo (kèm link học / địa chỉ) để gửi tay cho học viên không dùng app. */
  async zalo(u: AuthUser, studentId: number) {
    const p = await this.planOf(studentId);
    if (!p.zalo.text) throw new BadRequestException('Học viên chưa được xếp lịch lý thuyết.');
    await this.audit.log(u, 'update', 'ly-thuyet', studentId, 'Soạn tin Zalo lịch lý thuyết');
    return p.zalo;
  }

  /** Cập nhật mốc đầu/cuối chuỗi buổi của các học viên sau khi một buổi bị dời hoặc hủy. */
  async refreshPlans(studentIds: number[]) {
    for (const studentId of studentIds) {
      const st = await this.prisma.student.findUnique({ where: { id: studentId }, select: { data: true } });
      const data = dataOf(st);
      if (!data.theory) continue;
      const rows = (await this.prisma.sessionParticipant.findMany({ where: { studentId, kind: 'guest', session: { type: 'Lý thuyết', classId: null } }, include: { session: true } })).filter((p) => isTheorySession(p.session)).map((p) => p.session).sort((a, b) => (dbToDate(a.date) + a.startTime).localeCompare(dbToDate(b.date) + b.startTime));
      if (!rows.length) continue;
      const last = rows[rows.length - 1];
      data.theory = { ...data.theory, startDate: dbToDate(rows[0].date), endDate: dbToDate(last.date), endTime: last.endTime };
      await this.prisma.student.update({ where: { id: studentId }, data: { data } });
    }
  }

  /** Sửa / dời / hủy một buổi lý thuyết chung từ lịch (văn phòng, super admin). Báo học viên trong buổi và giáo viên. */
  async writeFromCalendar(u: AuthUser, action: 'save' | 'move' | 'delete', before: any, b: Record<string, any>): Promise<number> {
    const bad = (m: string, code = 'conflict'): never => { throw new HttpException({ message: m, code }, 409); };
    if (!isOffice(u)) throw new HttpException({ message: 'Chỉ quản trị viên hoặc Sắp lịch được sửa buổi lý thuyết chung.', code: 'forbidden' }, 403);
    const id = before.id as number, guests = (before.participants as any[]).filter((p) => p.kind === 'guest').map((p) => p.studentId as number);
    const when = (d: string, s: string, e: string) => `${dayFull(d)}, ${s}–${e}`;
    const oldWhen = when(dbToDate(before.date), before.startTime, before.endTime);
    const rand = () => randomBytes(6).toString('hex');
    const tell = async (title: string, msg: string, teacherIds: (number | null)[]) => {
      const key = `calendar-${id}-${rand()}`;
      for (const sid of guests) await this.notify.send('hoc_vien', sid, 'schedule', title, msg, `${key}-hv-${sid}`).catch(() => false);
      for (const t of [...new Set(teacherIds.filter(Boolean))] as number[]) await this.notify.send('giao_vien', t, 'schedule', title, msg, `${key}-gv-${t}`).catch(() => false);
    };
    if (action === 'delete') {
      await this.prisma.session.delete({ where: { id } });
      await this.refreshPlans(guests);
      await this.audit.log(u, 'delete', 'lich-hoc', id, 'Hủy buổi lý thuyết chung');
      await tell('Lịch học đã hủy', `Buổi lý thuyết ${oldWhen} đã được hủy. Văn phòng sẽ báo lịch học bù nếu cần.`, [before.teacherId]);
      return id;
    }
    const move = action === 'move', cur = { date: dbToDate(before.date), start: before.startTime as string, end: before.endTime as string };
    const date = sanitizeText(move ? (b.ngay ?? cur.date) : b.ngay), start = sanitizeText(move ? (b.gio_bat_dau ?? cur.start) : b.gio_bat_dau), end = sanitizeText(move ? (b.gio_ket_thuc ?? cur.end) : b.gio_ket_thuc);
    if (!isDate(date)) bad('Ngày học không hợp lệ.', 'date');
    if (!isHM(start) || !isHM(end)) bad('Cần nhập giờ bắt đầu và kết thúc hợp lệ (HH:MM).', 'time');
    if (start >= end) bad('Giờ kết thúc phải sau giờ bắt đầu, trong cùng ngày.', 'time');
    const changedTime = date !== cur.date || start !== cur.start || end !== cur.end, now = nowVN();
    if (changedTime && (date < now.date || (date === now.date && toMinutes(start) < now.minutes))) bad('Không thể đổi lịch sang thời điểm đã qua. Hãy chọn ngày giờ từ hiện tại trở đi.', 'time');
    const teacherId = move ? before.teacherId : (Number(b.giao_vien_id) || before.teacherId);
    if (teacherId) {
      const t = await this.prisma.staff.findUnique({ where: { id: teacherId }, select: { role: true, workStatus: true, teacherType: true } });
      if (t && t.teacherType && !['Lý thuyết', 'Cả hai'].includes(t.teacherType)) bad('Giáo viên này chỉ dạy thực hành, hãy chọn giáo viên dạy lý thuyết.', 'teacher');
      if (!t || !['giao_vien', 'admin'].includes(t.role)) bad('Giáo viên không hợp lệ.', 'teacher');
      if (t && t.workStatus && t.workStatus !== 'Đang làm việc') bad('Giáo viên đang tạm ngưng/ngừng công tác.', 'teacher');
      const others = await this.prisma.session.findMany({ where: { date: dateToDb(date), teacherId, id: { not: id } }, select: { startTime: true, endTime: true } });
      if (others.some((o) => overlaps(toMinutes(start), toMinutes(end), toMinutes(o.startTime), toMinutes(o.endTime)))) bad('Giáo viên đã có lịch trùng giờ này.');
    }
    const str = (v: unknown, max: number, fallback: string | null) => (v === undefined ? fallback : sanitizeText(v).slice(0, max) || null);
    const data = { date: dateToDb(date), startTime: start, endTime: end, teacherId: teacherId || null, content: move ? before.content : str(b.noi_dung, 1000, before.content), location: move ? before.location : str(b.san_tap, 1000, before.location), room: move ? before.room : str(b.phong, 100, before.room) };
    await this.prisma.session.update({ where: { id }, data });
    await this.refreshPlans(guests);
    await this.audit.log(u, 'update', 'lich-hoc', id, 'Sửa buổi lý thuyết chung');
    const mode = dataOf(before).mode === 'offline' ? 'trực tiếp' : 'online';
    const msg = `Buổi lý thuyết ${mode}: ${when(date, start, end)}${data.location ? '. ' + (mode === 'online' ? 'Link/địa điểm: ' : 'Địa điểm: ') + data.location : ''}.${changedTime ? ` Lịch cũ: ${oldWhen}. Vui lòng sắp xếp thời gian học đúng lịch mới.` : ''}`;
    await tell('Lịch học đã thay đổi', msg, [before.teacherId, teacherId]);
    return id;
  }

  private async theorySessionOf(sessionId: number) {
    const s = await this.prisma.session.findUnique({ where: { id: sessionId } });
    if (!s || !isTheorySession(s)) throw new NotFoundException('Không tìm thấy buổi lý thuyết.');
    return s;
  }

  /** Học viên có thể thêm vào buổi (đúng hạng, đang học, chưa có trong buổi); tìm theo tên / số điện thoại / mã hồ sơ. */
  async candidates(sessionId: number, q: unknown) {
    await this.theorySessionOf(sessionId);
    const cfg = await this.config(), term = String(q ?? '').trim().slice(0, 60);
    const rows = await this.prisma.student.findMany({
      where: { licenseClass: { in: cfg.licenses }, status: { notIn: INACTIVE_STATUSES }, participants: { none: { sessionId, kind: 'guest' } }, ...(term ? { OR: [{ fullName: { contains: term } }, { phone: { contains: term } }, { profileCode: { contains: term } }] } : {}) },
      orderBy: { id: 'desc' }, take: 30, select: { id: true, fullName: true, phone: true, licenseClass: true, profileCode: true, data: true },
    });
    return rows.map((r) => ({ id: r.id, name: r.fullName, phone: r.phone ?? '', license: r.licenseClass ?? '', code: r.profileCode ?? '', hasPlan: !!dataOf(r).theory }));
  }

  /**
   * Thêm học viên vào buổi. Mặc định (học viên mới) xếp luôn chuỗi buổi hằng tuần từ buổi này cho đủ số buổi và báo học viên;
   * `onlyThis` chỉ thêm vào đúng buổi này (học bù / học thêm), không đổi chuỗi của học viên.
   */
  async addStudent(u: AuthUser, sessionId: number, studentId: number, onlyThis: boolean) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch được thêm học viên.');
    const cfg = await this.config(), now = nowVN();
    const st = await this.prisma.student.findUnique({ where: { id: studentId } });
    if (!st) throw new NotFoundException('Không tìm thấy học viên.');
    if (!theoryLicenseOk(cfg, st.licenseClass)) throw new BadRequestException(`Hạng ${st.licenseClass || '(chưa chọn)'} không học lý thuyết theo lịch cố định.`);
    if (INACTIVE_STATUSES.includes(st.status)) throw new BadRequestException('Học viên đang bảo lưu/nghỉ/đã lưu trữ.');
    const out = await this.sessions.withLock(async (tx) => {
      const s = await tx.session.findUnique({ where: { id: sessionId } });
      if (!s || !isTheorySession(s)) throw new NotFoundException('Không tìm thấy buổi lý thuyết.');
      const mode = dataOf(s).mode as TheoryMode, date = dbToDate(s.date);
      if (date < now.date || (date === now.date && toMinutes(s.startTime) <= now.minutes)) throw new BadRequestException('Buổi học đã bắt đầu hoặc đã qua, không thêm học viên được.');
      if (onlyThis) {
        await tx.sessionParticipant.createMany({ data: [{ sessionId, studentId, kind: 'guest' }], skipDuplicates: true });
        return { dates: [date], mode, plan: false as const, start: s.startTime, end: s.endTime };
      }
      const has = await tx.sessionParticipant.count({ where: { studentId, kind: 'guest', session: { type: 'Lý thuyết', classId: null } } });
      if (has) throw new BadRequestException('Học viên đã có lịch lý thuyết. Chọn "chỉ thêm vào buổi này" (học bù) hoặc đổi hình thức trong hồ sơ học viên.');
      const dates = Array.from({ length: cfg.sessions }, (_, i) => addDays(date, 7 * i));
      for (const d of dates) {
        const sid = d === date ? sessionId : await this.ensureSession(tx, d, mode, s.startTime, s.endTime, s.teacherId, s.location);
        await tx.sessionParticipant.createMany({ data: [{ sessionId: sid, studentId, kind: 'guest' }], skipDuplicates: true });
      }
      const fresh = await tx.student.findUniqueOrThrow({ where: { id: studentId }, select: { data: true } }), data = dataOf(fresh);
      data.theory = { mode, startDate: dates[0], endDate: dates[dates.length - 1], endTime: s.endTime, count: cfg.sessions, enrolledAt: new Date().toISOString() };
      delete data.theoryChoice;
      await tx.student.update({ where: { id: studentId }, data: { data } });
      return { dates, mode, plan: true as const, start: s.startTime, end: s.endTime };
    });
    if (onlyThis) await this.refreshPlans([studentId]);   // buổi học bù có thể là buổi cuối mới: ngày mở sân thô tính theo buổi cuối
    await this.audit.log(u, 'update', 'ly-thuyet', studentId, `Thêm vào buổi lý thuyết #${sessionId}${onlyThis ? ' (chỉ buổi này)' : ` (xếp ${out.dates.length} buổi)`}`);
    const msg = theoryMessage(out.mode, out.dates.map((d) => ({ date: d, start: out.start, end: out.end })), cfg[out.mode], await this.confirmUrl(studentId), await this.lmsFor(cfg, st), st?.cccd);
    await this.notify.send('hoc_vien', studentId, 'schedule', out.plan ? msg.title : 'Bạn được thêm vào buổi lý thuyết', msg.message, `theory-${studentId}-${out.plan ? '' : sessionId + '-'}${Date.now()}`).catch(() => false);
    return this.roster(u, sessionId);
  }

  /** Bỏ học viên khỏi một buổi (chưa điểm danh). */
  async removeStudent(u: AuthUser, sessionId: number, studentId: number) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch được bỏ học viên khỏi buổi.');
    await this.theorySessionOf(sessionId);
    if (await this.prisma.attendance.count({ where: { sessionId, studentId } })) throw new BadRequestException('Học viên đã được điểm danh buổi này, không bỏ ra được.');
    await this.prisma.sessionParticipant.deleteMany({ where: { sessionId, studentId, kind: { in: ['guest', 'confirmed'] } } });
    await this.refreshPlans([studentId]);
    await this.audit.log(u, 'update', 'ly-thuyet', studentId, `Bỏ khỏi buổi lý thuyết #${sessionId}`);
    return this.roster(u, sessionId);
  }

  /** Danh sách học viên của một buổi chung kèm trạng thái xác nhận (giáo viên/văn phòng xem). */
  async roster(u: AuthUser, sessionId: number) {
    const s = await this.prisma.session.findUnique({ where: { id: sessionId }, include: { participants: { include: { student: { select: { fullName: true, phone: true } } } }, attendance: true } });
    if (!s || !isTheorySession(s)) throw new NotFoundException('Không tìm thấy buổi lý thuyết.');
    if (!isOffice(u) && s.teacherId !== u.entityId) throw new ForbiddenException('Không có quyền xem buổi này.');
    const conf = new Set(s.participants.filter((p) => p.kind === 'confirmed').map((p) => p.studentId));
    return { id: s.id, date: dbToDate(s.date), start: s.startTime, end: s.endTime, mode: dataOf(s).mode, canManage: isOffice(u), students: s.participants.filter((p) => p.kind === 'guest').map((p) => ({ id: p.studentId, name: p.student.fullName, confirmed: conf.has(p.studentId) || s.attendance.some((a) => a.studentId === p.studentId && a.attendanceStatus === 'co_mat') })) };
  }
}

@Controller('theory')
export class TheoryController {
  constructor(private s: TheoryService) {}
  @Get('config') @StaffOnly() config() { return this.s.configView(); }
  @Put('config') @AdminOnly() save(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.saveConfig(u, b); }
  @Get('preview') preview(@Query('mode') mode: string) { return this.s.preview(mode); }
  @Get('me') @StudentOnly() me(@CurrentUser() u: AuthUser) { return this.s.planOf(u.entityId); }
  @Post('me/enroll') @StudentOnly() meEnroll(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.choose(u, u.entityId, b?.mode); }
  @Get('pending') @OfficeOnly() pending() { return this.s.pending(); }
  @Post('approve') @OfficeOnly() approve(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.approve(u, b?.items); }
  @Post('sessions/:id/confirm') @StudentOnly() confirm(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.confirm(u, id); }
  @Public() @Get('c/:token') publicInfo(@Param('token') token: string) { return this.s.publicInfo(token); }
  @Public() @Post('c/:token') publicConfirm(@Param('token') token: string) { return this.s.publicConfirm(token); }
  @Post('sessions/:id/students/:sid/confirm') @OfficeOnly() staffConfirm(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Param('sid', ParseIntPipe) sid: number, @Body() b: any) { return this.s.staffConfirm(u, id, sid, b?.on === true || b?.on === '1'); }
  @Get('sessions/:id') @StaffOnly() roster(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.roster(u, id); }
  @Get('sessions/:id/candidates') @OfficeOnly() candidates(@Param('id', ParseIntPipe) id: number, @Query('q') q: string) { return this.s.candidates(id, q); }
  @Post('sessions/:id/students') @OfficeOnly() addStudent(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.s.addStudent(u, id, Number(b?.studentId) || 0, b?.onlyThis === true || b?.onlyThis === '1'); }
  @Delete('sessions/:id/students/:sid') @OfficeOnly() removeStudent(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Param('sid', ParseIntPipe) sid: number) { return this.s.removeStudent(u, id, sid); }
  @Get('students/:id') @OfficeOnly() plan(@Param('id', ParseIntPipe) id: number) { return this.s.planOf(id); }
  @Post('students/:id/choose') @OfficeOnly() choose(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.s.choose(u, id, b?.mode); }
  @Post('students/:id/enroll') @OfficeOnly() enroll(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.s.enroll(u, id, b?.mode, { batDau: String(b?.batDau ?? '') }); }
  @Post('students/:id/zalo') @OfficeOnly() zalo(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.zalo(u, id); }
}
