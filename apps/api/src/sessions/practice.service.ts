/** Xếp thực hành sau lý thuyết: danh sách "chờ xếp thực hành", gợi ý giờ rảnh (thầy + xe), xếp buổi, nhắc học viên phần còn thiếu. */
import { NEED_REPLAN_WARNING, isStaleProposal, withoutReplanWarning } from '../common/proposal-stale';
import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, NotFoundException, Param, ParseIntPipe, Post, Put, Query } from '@nestjs/common';
import { xeLabel } from '../common/xe-label';
import { sheetBusySlots } from '../common/sheet-busy'; import { freshGoc, gocRows } from '../common/sheet-goc';
import { eveningOffSlot, gearOk, isAutomatic } from '../common/auto-limits';
import { PrismaService } from '../prisma/prisma.service';
import { ProgressService } from '../common/progress.service';
import { NotifyService } from '../common/notify.service';
import { AuditService } from '../common/audit.service';
import { AdminOnly, CurrentUser, OfficeOnly, StudentOnly } from '../auth/decorators';
import { AuthUser, isAdmin, isOffice, isStudent } from '../auth/access';
import { SettingsService } from '../common/settings.service';
import { INACTIVE_STATUSES, SESSION_CATEGORIES } from '../common/constants';
import { addDays, dateToDb, dbToDate, nowVN } from '../common/time';
import { offRangesOf, sessionConflicts, teacherIssues, vehicleErrors, vehicleTraits } from '../common/rules';
import { PracticeAccess, categoryAllowed, earlyByDays, practiceAccess, theoryFinished } from '../common/theory';
import { createHash } from 'crypto';
import { PLAN_MAX_STUDENTS, PLAN_ORDER, PlanCategory, PlanItem, PlanStudent, DAT_KM_PER_HOUR, planPackage, planLabel, sessionsToPlan } from '../common/practice-plan';
import { isDate, toMinutes } from '../common/time';
import { teacherTitle } from '../common/pickup';
import { sanThoLinkUrl, expDate } from '../common/san-tho-link';
import { daChuyenDat } from '../common/san-tho-dat';
import { jwtSecret } from '../auth/auth.service';
import { Need, PRACTICE_CONFIG_KEY, SAN_THO, SUGGEST_CATEGORIES, groupMax, isGroupCategory, SanThoWant, SuggestCategory, needsMessage, normWant, normalizePracticeConfig, practiceConfigErrors, practiceNeeds, sanThoInfo, sanThoOpen, sanThoText, startTimesFor, suggestSlots } from '../common/practice';
import { SessionsService } from './sessions.service';
import { TheoryService } from './theory.service';
import { needsPickup } from '../common/pickup';
import { paidAmount } from '../common/student-rules';

import { TEACHER_STAFF } from '../common/teacher-staff';
const PROPOSALS_KEY = 'san_tho_proposals';
const PROPOSAL_MAX_COUNT = 6;
type PropCat = 'san_tho' | 'sa_hinh' | 'duong_truong';
const PROP_CATS: PropCat[] = ['san_tho', 'sa_hinh', 'duong_truong'];
const PROP_LABEL: Record<PropCat, string> = { san_tho: 'sân thô', sa_hinh: 'sa hình', duong_truong: 'đường trường (DAT)' };
const catOf = (v: unknown): PropCat => (PROP_CATS as string[]).includes(String(v)) ? v as PropCat : 'san_tho';
/** Khóa lưu đề xuất: sân thô giữ khóa cũ (mã học viên) để không mất đề xuất đang chờ. */
const pkey = (cat: PropCat, id: number) => cat === 'san_tho' ? String(id) : `${cat}:${id}`;
const SYSTEM_USER: AuthUser = { accountId: 0, role: 'admin', entityId: 0, name: 'Hệ thống', username: 'system', superAdmin: true, modulePermissions: null };
export interface SanThoProposal { category?: PropCat; studentId: number; name: string; license: string; createdAt: string; fromDate: string; theoryEnd: string; items: any[]; warnings: string[]; /** buổi đề xuất đã qua mà chưa tự dời được */ needReplan?: boolean; /** ngày bắt đầu cũ khi hệ thống tự dời */ rescheduledFrom?: string }

const dataOf = (s: any): Record<string, any> => (s?.data && typeof s.data === 'object' && !Array.isArray(s.data) ? { ...s.data } : {});
const DONE_STATUSES = [...INACTIVE_STATUSES, 'Đã thi đạt', 'Đã cấp GPLX'];
const dmy = (d: string) => d.split('-').reverse().join('/');
/** Học viên chỉ được học sớm sân thô và sa hình: bỏ các nội dung còn lại khỏi phần cần xếp. */
const restrictNeeds = (needs: Need[], access: PracticeAccess, earlyDat = false): Need[] => (access === 'early' ? needs.filter((n) => n.loai === 'sa_hinh' || (earlyDat && (n.loai === 'duong_truong' || n.loai === 'ban_dem'))) : needs);
const ACTIVE = ['Đang học', 'Chờ thi'];
const BLOCKED_MSG = 'Học viên đang học lý thuyết và chưa được bật học thực hành sớm. Hãy bật ở Chờ xếp thực hành → Học viên đang học lý thuyết.';
const EARLY_MSG = 'Học viên đang học lý thuyết: chỉ xếp được sân thô và sa hình. DAT và các nội dung khác xếp sau khi xong lý thuyết (hoặc bật "Cho học sớm xếp DAT" ở Cài đặt → Sân thô).';
const isCategory = (v: unknown): v is SuggestCategory => (SUGGEST_CATEGORIES as readonly string[]).includes(String(v));

@Injectable()
export class PracticeService {
  constructor(private prisma: PrismaService, private progress: ProgressService, private notify: NotifyService, private audit: AuditService, private sessions: SessionsService, private theory: TheoryService, private settings: SettingsService) {}

  /* ---------- cấu hình sân thô ---------- */
  async config() { return this.sessions.practiceConfig(); }
  /** Buổi thi thử chỉ dành cho học viên mà khóa học có nội dung "Thực hành thi thử" (hạng A, A1). */
  private async thiThuError(studentId: number): Promise<string | null> {
    const has = ((await this.progress.forStudent(studentId))?.items ?? []).some((x: any) => x.row?.loai === 'thi_thu');
    return has ? null : 'Khóa học của học viên không có nội dung Thực hành thi thử (thi thử dành cho hạng A, A1).';
  }
  /** Cài đặt "cho học viên học sớm xếp DAT". */
  private async earlyDatOn() { return (await this.config()).earlyDat; }
  /** Các buổi sân thô sắp tới (chưa điểm danh) kèm học viên đã có và số chỗ còn trống, để thêm học viên vào nhanh. */
  /** Các buổi nhóm sắp tới (thi thử): kể cả buổi mới tạo chưa có học viên, để ghép thêm người. */
  async groupSessions(u: AuthUser, q: Record<string, any>) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const category = isGroupCategory(q?.category) ? String(q.category) : 'thi_thu', today = nowVN().date;
    const rows = await this.sessions.sanThoGroups(this.prisma, { from: today, to: addDays(today, 90) }, category);
    const names = new Map((await this.prisma.student.findMany({ where: { id: { in: [...new Set<number>(rows.flatMap((g: any) => g.members))] } }, select: { id: true, fullName: true } })).map((s) => [s.id, s.fullName]));
    return { category, items: rows.map((g: any) => ({ id: g.id, date: dbToDate(g.date), start: g.startTime, end: g.endTime, teacherId: g.teacherId ?? 0, teacherName: g.teacher?.fullName ?? '', plate: xeLabel(g.vehicle), location: g.location ?? '', members: g.members.map((id: number) => ({ id, name: names.get(id) ?? `#${id}` })) })) };
  }
  /** Mở một buổi nhóm (thi thử) riêng, chưa cần học viên: chọn ngày, giờ, giáo viên, xe (tùy chọn), địa điểm. */
  async groupCreate(u: AuthUser, b: Record<string, any>) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const category = String(b?.category ?? 'thi_thu');
    if (category !== 'thi_thu') throw new BadRequestException('Chỉ mở riêng được buổi thi thử.');
    if (!Number(b?.teacherId)) throw new BadRequestException('Hãy chọn giáo viên cho buổi thi thử.');
    const location = String(b?.location ?? '').trim().slice(0, 1000) || null;
    const ev = await this.sessions.create(u, { classId: null, teacherId: Number(b.teacherId), vehicleId: Number(b?.vehicleId) || null, date: String(b?.date ?? ''), startTime: String(b?.start ?? ''), endTime: String(b?.end ?? ''), type: 'Thực hành', category, content: SESSION_CATEGORIES[category][0], location, participantIds: [], allocationMode: 'individual' });
    return { message: `Đã mở buổi ${SESSION_CATEGORIES[category][0].toLowerCase()} ${dmy(ev.date)} ${ev.start}–${ev.end}. Bây giờ chọn học viên để ghép vào.`, session: ev };
  }
  /** Ghép nhiều học viên vào một buổi nhóm đã có; mỗi người được kiểm tra riêng, báo học viên một tin. */
  async groupJoin(u: AuthUser, b: Record<string, any>) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const sessionId = Number(b?.sessionId) || 0, ids = [...new Set((Array.isArray(b?.studentIds) ? b.studentIds : []).map(Number).filter((n: number) => n > 0))].slice(0, 200) as number[];
    if (!sessionId || !ids.length) throw new BadRequestException('Chưa chọn buổi hoặc học viên.');
    const results: { studentId: number; name: string; ok: boolean; message: string }[] = [], earlyDat = await this.earlyDatOn();
    let last: any = null;
    for (const id of ids) {
      const st = await this.prisma.student.findUnique({ where: { id }, select: { fullName: true, status: true } });
      try {
        if (!st) throw new NotFoundException('Không tìm thấy học viên.');
        if (INACTIVE_STATUSES.includes(st.status)) throw new BadRequestException('Học viên đang bảo lưu/nghỉ.');
        const acc = await this.accessOf(id);
        const cur = await this.prisma.session.findUnique({ where: { id: sessionId }, select: { category: true } });
        if (!cur || !categoryAllowed(acc, cur.category ?? '', earlyDat)) throw new BadRequestException(acc === 'blocked' ? BLOCKED_MSG : EARLY_MSG);
        if (cur.category === 'thi_thu') { const why = await this.thiThuError(id); if (why) throw new BadRequestException(why); }
        last = await this.sessions.joinGroup(u, sessionId, id);
        const msg = `${SESSION_CATEGORIES[last.category ?? 'thi_thu']?.[0] ?? 'Buổi thực hành'} ngày ${dmy(last.date)} ${last.start}–${last.end}${last.teacherName ? ' · ' + teacherTitle(last.teacherName) : ''}${last.vehicleName ? ' · Xe ' + last.vehicleName : ''}${last.location ? ' · ' + last.location : ''} (học nhóm).`;
        await this.notify.send('hoc_vien', id, 'schedule', 'Lịch học thực hành mới', msg, `practice-join-${sessionId}-${id}`).catch(() => false);
        results.push({ studentId: id, name: st.fullName, ok: true, message: 'Đã ghép' });
      } catch (e: any) { results.push({ studentId: id, name: st?.fullName ?? `#${id}`, ok: false, message: String(e?.response?.message ?? e?.message ?? 'Không ghép được') }); }
    }
    const ok = results.filter((r) => r.ok).length, bad = results.filter((r) => !r.ok);
    return { results, okCount: ok, failCount: bad.length, session: last, message: `Đã ghép ${ok}/${ids.length} học viên vào buổi${last ? ` ${dmy(last.date)} ${last.start}–${last.end}` : ''} và đã báo học viên.${bad.length ? ' Chưa ghép được: ' + bad.map((r) => `${r.name} (${r.message})`).join('; ') : ''}` };
  }
  async sanThoGroupsList(u: AuthUser) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const cfg = await this.config(), today = nowVN().date;
    const rows = (await this.sessions.sanThoGroups(this.prisma, { from: today, to: addDays(today, 60) })).filter((g: any) => g.teacherId && g.vehicleId);
    const names = new Map((await this.prisma.student.findMany({ where: { id: { in: [...new Set<number>(rows.flatMap((g: any) => g.members))] } }, select: { id: true, fullName: true } })).map((s) => [s.id, s.fullName]));
    return { max: cfg.sanThoMax, items: rows.map((g: any) => ({ id: g.id, teacherId: g.teacherId, date: dbToDate(g.date), start: g.startTime, end: g.endTime, teacherName: g.teacher?.fullName ?? '', plate: xeLabel(g.vehicle), members: g.members.map((id: number) => ({ id, name: names.get(id) ?? '#' + id })), seatsLeft: Math.max(0, cfg.sanThoMax - g.members.length) })) };
  }
  /** Lịch bận của một thầy trong khoảng ngày (buổi đã xếp, lịch nghỉ, khung nhận dạy đã khai báo) để chọn ngày khác trong cửa sổ lịch. */
  async teacherBusy(u: AuthUser, q: Record<string, any>) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const teacherId = Number(q?.teacherId) || 0, from = isDate(String(q?.from)) ? String(q.from) : nowVN().date, to = isDate(String(q?.to)) ? String(q.to) : addDays(from, 41);
    if (!teacherId) throw new BadRequestException('Chưa chọn thầy.');
    if (to < from || Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000) > 120) throw new BadRequestException('Khoảng ngày không hợp lệ (tối đa 120 ngày).');
    const t = await this.prisma.staff.findUnique({ where: { id: teacherId }, select: { id: true, fullName: true } });
    if (!t) throw new NotFoundException('Không tìm thấy thầy.');
    const [rows, slots] = await Promise.all([
      this.prisma.session.findMany({ where: { teacherId, date: { gte: dateToDb(from), lte: dateToDb(to) } }, orderBy: [{ date: 'asc' }, { startTime: 'asc' }], take: 500, select: { id: true, date: true, startTime: true, endTime: true, category: true, type: true } }),
      this.prisma.teacherSlot.findMany({ where: { teacherId, status: 'approved', dateFrom: { lte: dateToDb(to) }, dateTo: { gte: dateToDb(from) } }, select: { slotType: true, dateFrom: true, dateTo: true, timeFrom: true, timeTo: true, weekdays: true, reason: true } }),
    ]);
    return { teacher: t, from, to,
      sessions: rows.map((r) => ({ id: r.id, date: dbToDate(r.date), start: r.startTime, end: r.endTime, label: SESSION_CATEGORIES[r.category ?? '']?.[0] ?? r.type })),
      off: slots.filter((x) => x.slotType === 'unavailable').map((x) => ({ dateFrom: dbToDate(x.dateFrom), dateTo: dbToDate(x.dateTo), timeFrom: x.timeFrom, timeTo: x.timeTo, weekdays: x.weekdays ?? '', reason: x.reason ?? '' })),
      available: slots.filter((x) => x.slotType === 'available').map((x) => ({ dateFrom: dbToDate(x.dateFrom), dateTo: dbToDate(x.dateTo), timeFrom: x.timeFrom, timeTo: x.timeTo, weekdays: x.weekdays ?? '' })) };
  }

  /** Kiểm tra thử một buổi đề xuất đổi sang ngày/giờ khác (chưa lưu): không cho chọn ngày thầy bận, xe trùng, học viên trùng. */
  async checkSlot(u: AuthUser, b: Record<string, any>) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const category = String(b?.category ?? '');
    if (!(PLAN_ORDER as string[]).includes(category)) throw new BadRequestException('Hạng mục không hợp lệ.');
    const studentIds = (Array.isArray(b?.studentIds) ? b.studentIds : []).map(Number).filter((n: number) => n > 0);
    return this.sessions.dryValidate(u, { classId: null, teacherId: Number(b?.teacherId) || null, vehicleId: Number(b?.vehicleId) || null, date: String(b?.date ?? ''), startTime: String(b?.start ?? ''), endTime: String(b?.end ?? ''), type: 'Thực hành', category, participantIds: studentIds, content: SESSION_CATEGORIES[category]?.[0] ?? '' });
  }

  /** Các buổi thực hành sắp tới (chưa điểm danh) theo hạng mục (sa hình, đường trường…) để chọn lại ngày/thầy/giờ hàng loạt. */
  async practiceSessionsList(u: AuthUser, catsIn: unknown) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const cats = String(catsIn ?? '').split(',').filter((c) => (PLAN_ORDER as string[]).includes(c)), today = nowVN().date;
    const rows = await this.prisma.session.findMany({ where: { type: 'Thực hành', category: { in: cats.length ? cats : ['sa_hinh', 'duong_truong'] }, date: { gte: dateToDb(today), lte: dateToDb(addDays(today, 90)) }, attendance: { none: {} } },
      orderBy: [{ date: 'asc' }, { startTime: 'asc' }], take: 300, include: { participants: true, teacher: { select: { fullName: true } }, vehicle: { select: { plateNumber: true, name: true } }, class: { select: { name: true } } } });
    const ids = [...new Set<number>(rows.flatMap((r: any) => [...(r.studentId ? [r.studentId] : []), ...r.participants.filter((p: any) => p.kind === 'participant').map((p: any) => p.studentId)]))];
    const names = new Map((await this.prisma.student.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true } })).map((x) => [x.id, x.fullName]));
    return { items: rows.map((r: any) => { const mem = [...new Set<number>([...(r.studentId ? [r.studentId] : []), ...r.participants.filter((p: any) => p.kind === 'participant').map((p: any) => p.studentId)])];
      return { id: r.id, category: r.category, label: SESSION_CATEGORIES[r.category]?.[0] ?? r.category, teacherId: r.teacherId, date: dbToDate(r.date), start: r.startTime, end: r.endTime, teacherName: r.teacher?.fullName ?? '', plate: xeLabel(r.vehicle), members: mem.map((id) => ({ id, name: names.get(id) ?? '#' + id })), className: r.class?.name ?? '' }; }) };
  }

  /**
   * Chọn lại ngày (và thầy, giờ) cho các buổi sân thô đã xếp. Mỗi buổi được kiểm tra lại đầy đủ như khi xếp mới
   * (trùng giờ thầy, xe, học viên; thầy hết giấy phép hoặc không dạy hạng này…), nên không thể gây trùng lịch.
   * Các buổi đổi chỗ cho nhau (ví dụ hoán đổi ngày) được thử lại vài lượt để không vướng nhau tạm thời.
   */
  async rescheduleSanTho(u: AuthUser, b: Record<string, any>) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const todo = (Array.isArray(b?.items) ? b.items.slice(0, 60) : []).map((x: any) => ({ id: Number(x?.id) || 0, date: String(x?.date ?? ''), startTime: String(x?.startTime ?? ''), teacherId: Number(x?.teacherId) || 0 })).filter((x: any) => x.id > 0);
    if (!todo.length) throw new BadRequestException('Chưa chọn buổi nào để đổi.');
    const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    const results = new Map<number, { ok: boolean; message: string }>(), changed: any[] = [];
    let pending = [...todo];
    for (let pass = 0; pass < 3 && pending.length; pass++) {
      const next: typeof pending = [];
      for (const it of pending) {
        try {
          const cur = await this.prisma.session.findUnique({ where: { id: it.id }, include: { participants: true } });
          if (!cur || cur.type !== 'Thực hành' || !(PLAN_ORDER as string[]).includes(cur.category ?? '')) throw new BadRequestException('Chỉ đổi được buổi sân thô, sa hình hoặc đường trường.');
          if (await this.prisma.pickupRequest.count({ where: cur.category === 'duong_truong' ? { datSessionId: it.id } : cur.category === SAN_THO ? { sourceId: it.id, datSessionId: { not: null } } : { id: -1 } })) throw new BadRequestException('Buổi này đã ghép đưa rước: gỡ rước ở Chờ xếp rước trước khi đổi ngày giờ.');
          const date = isDate(it.date) ? it.date : dbToDate(cur.date), start = /^\d{2}:\d{2}$/.test(it.startTime) ? it.startTime : cur.startTime;
          const dur = toMinutes(cur.endTime) - toMinutes(cur.startTime), end = hm(toMinutes(start) + dur), teacherId = it.teacherId || cur.teacherId;
          if (toMinutes(start) < 0 || toMinutes(start) + dur > 23 * 60 + 59) throw new BadRequestException('Giờ bắt đầu không hợp lệ.');
          if (date === dbToDate(cur.date) && start === cur.startTime && teacherId === cur.teacherId) { results.set(it.id, { ok: true, message: 'Không đổi' }); continue; }
          const by = (k: string) => cur.participants.filter((p: any) => p.kind === k).map((p: any) => p.studentId as number);
          const members = [...new Set<number>([...(cur.studentId ? [cur.studentId] : []), ...by('participant')])];
          const ev = await this.sessions.update(u, it.id, { classId: cur.classId, teacherId, vehicleId: cur.vehicleId, date, startTime: start, endTime: end, type: cur.type, category: cur.category, content: cur.content, location: cur.location, room: cur.room, km: Number(cur.km), participantIds: members, excludedIds: by('excluded'), guestIds: by('guest'), allocationMode: cur.allocationMode, requestId: cur.requestId });
          results.set(it.id, { ok: true, message: 'Đã đổi' }); changed.push({ ev, members, category: cur.category });
        } catch (e: any) { results.set(it.id, { ok: false, message: String(e?.response?.message ?? e?.message ?? 'Không đổi được') }); next.push(it); }
      }
      if (next.length === pending.length) break;
      pending = next;
    }
    // báo học viên và thầy về lịch mới
    for (const { ev, members, category } of changed) {
      const msg = `${SESSION_CATEGORIES[category ?? SAN_THO]?.[0] ?? 'Buổi thực hành'} đã đổi lịch: ${dmy(ev.date)} ${ev.start}–${ev.end}${ev.teacherName ? ' · ' + teacherTitle(ev.teacherName) : ''}${ev.vehicleName ? ' · Xe ' + ev.vehicleName : ''}.`;
      for (const sid of members) await this.notify.send('hoc_vien', sid, 'schedule', 'Đổi lịch thực hành', msg, `practice-move-${ev.id}-${ev.date}-${ev.start}-${sid}`).catch(() => false);
      if (ev.teacherId) await this.notify.send('giao_vien', ev.teacherId, 'schedule', 'Đổi lịch thực hành', msg, `practice-move-t-${ev.id}-${ev.date}-${ev.start}`).catch(() => false);
    }
    const list = todo.map((x: any) => ({ id: x.id, ...(results.get(x.id) ?? { ok: false, message: 'Không đổi được' }) }));
    const ok = list.filter((x) => x.ok).length;
    if (changed.length) await this.audit.log(u, 'update', 'xep-san-tho', 0, `Đổi lịch ${changed.length} buổi thực hành`);
    return { message: `Đã đổi ${changed.length} buổi thực hành và báo học viên, thầy${ok > changed.length ? ` (${ok - changed.length} buổi không cần đổi)` : ''}${ok < list.length ? `; ${list.length - ok} buổi không đổi được` : ''}.`, okCount: ok, failCount: list.length - ok, results: list };
  }

  async saveConfig(u: AuthUser, b: any) {
    if (!isAdmin(u)) throw new ForbiddenException('Chỉ quản trị viên được đổi cấu hình.');
    const loi = practiceConfigErrors(b); if (loi.length) throw new BadRequestException('Chưa lưu. ' + loi.join(' '));
    const before = await this.config(), cfg = normalizePracticeConfig({ ...before, ...(b ?? {}) });
    await this.settings.set(u, PRACTICE_CONFIG_KEY, cfg);
    await this.audit.log(u, 'config', 'xep-thuc-hanh', 0, 'Cấu hình sân thô');
    if (before.sanThoCanDiemDanh !== cfg.sanThoCanDiemDanh) await this.audit.log(u, 'config', 'xep-thuc-hanh', 0, cfg.sanThoCanDiemDanh ? 'Bật "Sân thô cần điểm danh"' : 'Tắt "Sân thô cần điểm danh" (buổi đã qua tự tính đã học)');
    return { message: `Đã lưu: buổi sân thô tối đa ${cfg.sanThoMax} học viên, thời lượng gợi ý ${cfg.sanThoDuration} phút; ${cfg.sanThoAuto ? 'tự xếp sân thô cho mọi học viên' : 'chỉ xếp sân thô cho người chọn học'}.`, config: cfg };
  }

  /* ---------- học viên có học sân thô không (nhân viên đánh dấu "Miễn sân thô" = want 'no') ---------- */
  private wantOf(s: any): SanThoWant { return normWant(dataOf(s).sanTho?.want); }
  async setWant(u: AuthUser, studentId: number, wantIn: unknown) {
    if (!isOffice(u) && !(isStudent(u) && u.entityId === studentId)) throw new ForbiddenException('Không có quyền.');
    const st = await this.prisma.student.findUnique({ where: { id: studentId }, select: { data: true, fullName: true } });
    if (!st) throw new NotFoundException('Không tìm thấy học viên.');
    const want = normWant(wantIn), data = dataOf(st);
    if (want === 'no' && isStudent(u)) throw new ForbiddenException('Sân thô là phần bắt buộc của khóa học (4 buổi). Cần miễn, bạn liên hệ trung tâm.');
    if (want) data.sanTho = { want, at: new Date().toISOString(), by: isStudent(u) ? 'student' : 'staff' }; else delete data.sanTho;
    await this.prisma.student.update({ where: { id: studentId }, data: { data } });
    await this.audit.log(u, 'update', 'xep-thuc-hanh', studentId, `Sân thô: ${want === 'yes' ? 'có học' : want === 'no' ? 'miễn sân thô' : 'bỏ đánh dấu'}`);
    return { message: want === 'yes' ? `Đã ghi nhận ${st.fullName} học sân thô.` : want === 'no' ? `Đã miễn sân thô cho ${st.fullName}: coi như đủ 4 buổi.` : `Đã bỏ lựa chọn sân thô của ${st.fullName}.`, want };
  }
  /** Tình trạng sân thô của một học viên, cho ô "Miễn sân thô" trong hồ sơ. */
  async sanThoCua(u: AuthUser, studentId: number) {
    if (!isOffice(u)) throw new ForbiddenException('Không có quyền.');
    const st = await this.prisma.student.findUnique({ where: { id: studentId }, select: { data: true } });
    if (!st) throw new NotFoundException('Không tìm thấy học viên.');
    const info = sanThoInfo((await this.progress.forStudent(studentId))?.items ?? []);
    return { co: !!info, text: info ? sanThoText(info) : '', du: !!info?.enough, mien: this.wantOf(st) === 'no', da_chuyen_dat: info ? await daChuyenDat(this.prisma, studentId, st.data) : false };
  }
  /** Thông tin sân thô của chính học viên (trang Sân thô / thẻ trên Tổng quan). */
  async meInfo(u: AuthUser) {
    if (!isStudent(u)) throw new ForbiddenException('Dành cho học viên.');
    const st = await this.prisma.student.findUnique({ where: { id: u.entityId }, select: { data: true } });
    const info = sanThoInfo((await this.progress.forStudent(u.entityId))?.items ?? []), cfg = await this.config(), up = await this.upcoming(u.entityId, SAN_THO);
    return { available: !!info, want: this.wantOf(st), info, text: info ? sanThoText(info) : '', maxPerSession: cfg.sanThoMax, duration: cfg.sanThoDuration, upcoming: up.count, next: up.next };
  }

  /** Học viên đã xong chuỗi lý thuyết theo lịch, còn đang học (Prisma tự lọc theo chi nhánh người xem). */
  /** Học viên tới mốc mời sân thô: đã xong lý thuyết, hoặc đủ `earlyAfterDays` ngày kể từ buổi lý thuyết đầu (tuần học thứ 2). */
  private async sanThoReadyTheory() {
    const cfg = await this.theory.config(), now = nowVN();
    const rows = await this.finishedTheory({}, true);
    return rows.filter((r) => theoryFinished(dataOf(r).theory, now) || earlyByDays(cfg, dataOf(r).theory, now));
  }
  private async finishedTheory(where: Record<string, any> = {}, all = false) {
    const cfg = await this.theory.config(), now = nowVN();
    const rows = await this.prisma.student.findMany({ where: { licenseClass: { in: cfg.licenses }, status: { notIn: DONE_STATUSES }, ...where }, orderBy: { id: 'asc' }, take: 2000, select: { id: true, fullName: true, profileCode: true, licenseClass: true, classId: true, ownerId: true, phone: true, province: true, data: true, class: { select: { name: true } }, owner: { select: { fullName: true } } } });
    return all ? rows : rows.filter((r) => theoryFinished(dataOf(r).theory, now));
  }

  /**
   * Học viên được xếp thực hành: đã xong lý thuyết, hoặc hạng không học lý thuyết cố định, hoặc đang học lý thuyết mà người sắp lịch đã bật học sớm.
   * Kèm `access` (full | early) để biết phải giới hạn hạng mục.
   */
  private async candidates(where: Record<string, any> = {}) {
    const cfg = await this.theory.config(), now = nowVN();
    const rows = await this.prisma.student.findMany({ where: { status: { notIn: DONE_STATUSES }, ...where }, orderBy: { id: 'asc' }, take: 2000, select: { id: true, fullName: true, profileCode: true, licenseClass: true, classId: true, ownerId: true, phone: true, province: true, status: true, data: true, class: { select: { name: true } }, owner: { select: { fullName: true } } } });
    const out: ((typeof rows)[number] & { access: PracticeAccess })[] = [];
    for (const r of rows) {
      const d = dataOf(r), a = practiceAccess(cfg, r.licenseClass, d.theory, d.practiceEarly === true || earlyByDays(cfg, d.theory, now), now);   // học sớm: bật tay, hoặc đủ ngày kể từ buổi lý thuyết đầu (như link học viên tự đặt)
      if (a.access === 'blocked' || a.unscheduled) continue;   // chưa có lịch lý thuyết trong hệ thống: không tự vào danh sách chờ (như trước)
      if ((a.access === 'early' || a.noTheory) && !ACTIVE.includes(r.status)) continue;   // học sớm / hạng không có lý thuyết: phải đang học
      out.push({ ...r, access: a.access });
    }
    return out;
  }
  /** Quyền học thực hành hiện tại của một học viên (kiểm tra ở mọi đường xếp lịch). */
  private async accessOf(studentId: number): Promise<PracticeAccess> {
    const st = await this.prisma.student.findUnique({ where: { id: studentId }, select: { licenseClass: true, status: true, data: true } });
    if (!st) return 'blocked';
    const tc = await this.theory.config(), d = dataOf(st), a = practiceAccess(tc, st.licenseClass, d.theory, d.practiceEarly === true || earlyByDays(tc, d.theory, nowVN()), nowVN());
    if ((a.access === 'early' || a.noTheory) && !ACTIVE.includes(st.status)) return 'blocked';
    return a.access;
  }

  /** Bật / tắt "học thực hành sớm" (sân thô, sa hình) cho học viên đang học lý thuyết. Chỉ người sắp lịch / quản trị. */
  async setEarly(u: AuthUser, studentId: number, on: unknown) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const st = await this.prisma.student.findUnique({ where: { id: studentId }, select: { id: true, fullName: true, licenseClass: true, status: true, data: true } });
    if (!st) throw new NotFoundException('Không tìm thấy học viên.');
    const d = dataOf(st), want = on === true || on === 'true' || on === '1' || on === 1;
    if (want) {
      if (!ACTIVE.includes(st.status)) throw new BadRequestException('Chỉ bật cho học viên đang học.');
      if (!d.theory) throw new BadRequestException('Cần duyệt lịch lý thuyết cho học viên trước (để biết giờ học lý thuyết và tránh xếp trùng giờ).');
      if (theoryFinished(d.theory, nowVN())) throw new BadRequestException('Học viên đã xong lý thuyết, không cần bật học sớm.');
    }
    if ((d.practiceEarly === true) === want) return { message: want ? 'Đã bật học thực hành sớm từ trước.' : 'Đang tắt.', early: want };
    if (want) d.practiceEarly = true; else delete d.practiceEarly;
    await this.prisma.student.update({ where: { id: studentId }, data: { data: d } });
    await this.audit.log(u, 'update', 'xep-thuc-hanh', studentId, want ? 'Cho học thực hành sớm (sân thô, sa hình)' : 'Tắt học thực hành sớm');
    return { message: want ? `Đã cho ${st.fullName} học sân thô và sa hình trong lúc học lý thuyết.` : `Đã tắt học thực hành sớm của ${st.fullName}. Các buổi đã xếp giữ nguyên.`, early: want };
  }

  /** Học viên đang học lý thuyết (chưa xong): để người sắp lịch bật / tắt học thực hành sớm. */
  async theoryStudents(u: AuthUser) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const cfg = await this.theory.config(), now = nowVN();
    if (!cfg.enabled) return { items: [] };
    const rows = await this.prisma.student.findMany({ where: { licenseClass: { in: cfg.licenses }, status: { in: ACTIVE } }, orderBy: { id: 'desc' }, take: 500, select: { id: true, fullName: true, profileCode: true, licenseClass: true, data: true, owner: { select: { fullName: true } } } });
    const items = [];
    for (const r of rows) {
      const d = dataOf(r);
      if (!d.theory || theoryFinished(d.theory, now)) continue;
      items.push({ id: r.id, name: r.fullName, code: r.profileCode ?? '', license: r.licenseClass ?? '', owner: r.owner?.fullName ?? '', theoryEnd: String(d.theory.endDate ?? ''), early: d.practiceEarly === true, upcoming: (await this.upcoming(r.id)).count });
    }
    items.sort((a, b) => a.theoryEnd.localeCompare(b.theoryEnd));
    return { items };
  }

  /** Số buổi thực hành sắp tới đã xếp cho học viên và ngày gần nhất. */
  /** Học viên đang có đề nghị tự đặt sân thô chờ duyệt: không đề xuất/duyệt thêm sân thô để khỏi xếp trùng. */
  private async pendingBooking(studentId: number, cat: PropCat): Promise<boolean> {
    const rows = await this.prisma.request.findMany({ where: { studentId, requestType: 'booking', status: 'pending' }, select: { proposedData: true } });
    return rows.some((r) => (r.proposedData as any)?.hang_muc === cat);
  }

  private async upcoming(studentId: number, category = '', exceptSanTho = false) {
    const today = dateToDb(nowVN().date);
    const where = { type: 'Thực hành', ...(category ? { category } : exceptSanTho ? { NOT: { category: SAN_THO } } : {}), date: { gte: today }, OR: [{ studentId }, { participants: { some: { studentId, kind: 'participant' } } }] };
    const [count, next] = await Promise.all([this.prisma.session.count({ where }), this.prisma.session.findFirst({ where, orderBy: [{ date: 'asc' }, { startTime: 'asc' }], select: { date: true, startTime: true } })]);
    return { count, next: next ? `${dbToDate(next.date)} ${next.startTime}` : '' };
  }

  private async needsOf(studentId: number): Promise<Need[]> { return practiceNeeds((await this.progress.forStudent(studentId))?.items ?? []); }

  /** Danh sách "Chờ xếp thực hành": đã xong lý thuyết, còn thiếu nội dung thực hành bắt buộc. Chưa có buổi sắp tới được đưa lên đầu. */
  async queue(u: AuthUser, q: { mine?: string }) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const rows = await this.candidates(q.mine === '1' ? { ownerId: u.entityId } : {}), earlyDat = await this.earlyDatOn();
    const items = [];
    for (const r of rows) {
      const pr0 = await this.progress.forStudent(r.id), items0 = pr0?.items ?? [], needs = restrictNeeds(practiceNeeds(items0), r.access, earlyDat), st = sanThoInfo(items0), want = this.wantOf(r);
      if (!needs.length && !sanThoOpen(st, want)) continue;
      const upBy = await this.upcomingBy(r.id);   // số buổi sa hình / DAT còn phải xếp (trừ buổi đã xếp sắp tới) để người sắp lịch chọn từng người
      const sa = needs.find((n) => n.loai === 'sa_hinh'), saThem = sa ? undefined : practiceNeeds(items0, ['sa_hinh']).find((n) => n.loai === 'sa_hinh'), dt = needs.find((n) => n.loai === 'duong_truong'), dh = 2;
      const plan = { sa_hinh: sa ? Math.max(0, sa.sessions - (upBy['sa_hinh']?.count ?? 0)) : 0, duong_truong: dt ? Math.max(0, Math.max(Math.ceil((dt.hours - (upBy['duong_truong']?.minutes ?? 0) / 60 - 1e-9) / dh), Math.ceil((dt.km - ((upBy['duong_truong']?.minutes ?? 0) / 60) * DAT_KM_PER_HOUR - 1e-9) / (DAT_KM_PER_HOUR * dh)))) : 0 };
      const up = await this.upcoming(r.id, '', true), upSt = st ? await this.upcoming(r.id, SAN_THO) : { count: 0, next: '' };
      items.push({ id: r.id, name: r.fullName, code: r.profileCode ?? '', license: r.licenseClass ?? '', classId: r.classId, className: r.class?.name ?? '', owner: r.owner?.fullName ?? '', theoryEnd: String(dataOf(r).theory?.endDate ?? ''), access: r.access, early: r.access === 'early', needs, plan, /** Sa hình không bắt buộc: số buổi nhân viên xếp thêm được (mặc định không chọn). */ saHinhThem: saThem ? Math.max(0, saThem.sessions - (upBy['sa_hinh']?.count ?? 0)) : 0, upcoming: up.count, next: up.next,
        sanTho: st ? { text: sanThoText(st), done: st.done, min: st.min, max: st.max, complete: st.complete, want, upcoming: upSt.count, open: sanThoOpen(st, want), /** Được miễn hoặc đã chuyển sang học DAT: không cần xếp thêm sân thô. */ thoi: !!pr0?.sanThoThoi } : null });
    }
    items.sort((a, b) => Number(a.upcoming > 0) - Number(b.upcoming > 0) || a.theoryEnd.localeCompare(b.theoryEnd));
    return { items, mine: q.mine === '1', earlyDat };
  }

  /** Thầy: ưu tiên thầy thực hành của lớp; lớp chưa gán thì lấy mọi thầy dạy thực hành đang làm việc. */
  private async teachersOfClass(cls: { practiceTeacherId: number | null; teachers: { kind: string; staffId: number }[] }) {
    const classTeacherIds = [...new Set([...(cls.practiceTeacherId ? [cls.practiceTeacherId] : []), ...cls.teachers.filter((t) => t.kind === 'th').map((t) => t.staffId)])];
    const staffRows = classTeacherIds.length
      ? await this.prisma.staff.findMany({ where: { id: { in: classTeacherIds } } })
      : await this.prisma.staff.findMany({ where: { AND: [TEACHER_STAFF], workStatus: 'Đang làm việc', OR: [{ teacherType: { in: ['Thực hành', 'Cả hai'] } }, { teacherType: null }] }, orderBy: { fullName: 'asc' } });
    const order = new Map(classTeacherIds.map((id, i) => [id, i]));
    return staffRows.sort((a, b) => (order.get(a.id) ?? 99) - (order.get(b.id) ?? 99)).map((t) => ({ id: t.id, name: t.fullName, role: t.role, workStatus: t.workStatus, teacherType: t.teacherType, specialty: t.specialty, permitExpiry: dbToDate(t.permitExpiry) || null, employmentStart: dbToDate(t.employmentStart) || null, employmentEnd: dbToDate(t.employmentEnd) || null }));
  }
  private async vehiclesAll() {
    return (await this.prisma.vehicle.findMany({ orderBy: { plateNumber: 'asc' } })).map((v) => ({ id: v.id, plateNumber: v.plateNumber, label: xeLabel(v), licenseClass: v.licenseClass, inspectionExpiry: dbToDate(v.inspectionExpiry) || null, insuranceExpiry: dbToDate(v.insuranceExpiry) || null, permitExpiry: dbToDate(v.permitExpiry) || null, trainingOff: dataOf(v).training_off === true, offRanges: offRangesOf(dataOf(v).off_ranges), auto: vehicleTraits(v.vehicleType, v.licenseClass).auto }));
  }

  /** Gợi ý buổi sa hình / DAT trong `days` ngày tới theo lịch rảnh của thầy (thầy thực hành của lớp trước) và xe còn hạn, không trùng lịch. */
  /** `opt.days`: chỉ xét các ngày này (ghép rước bước c); `opt.startTimes`: giờ bắt đầu thử; `opt.limit`: số gợi ý tối đa. */
  async suggest(u: AuthUser, studentId: number, categoryIn: unknown, durationIn: unknown, daysIn: unknown = 14, opt: { days?: string[]; startTimes?: string[]; limit?: number; perDay?: number } = {}) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const category: SuggestCategory = isCategory(categoryIn) ? categoryIn : 'sa_hinh';
    const cfg = await this.config();
    const durationMin = [60, 75, 90, 120, 150, 180, 240].includes(Number(durationIn)) ? Number(durationIn) : isGroupCategory(category) ? cfg.sanThoDuration : 120;
    const nDays = Math.min(31, Math.max(3, Math.trunc(Number(daysIn)) || 14));
    const st = await this.prisma.student.findUnique({ where: { id: studentId }, select: { id: true, fullName: true, classId: true, classJoinedAt: true, licenseClass: true, status: true } });
    if (!st) throw new NotFoundException('Không tìm thấy học viên.');
    const needs = await this.needsOf(studentId), up = await this.upcoming(studentId);
    const items0 = (await this.progress.forStudent(studentId))?.items ?? [], sanTho = sanThoInfo(items0);
    const base = { student: { id: st.id, name: st.fullName, license: st.licenseClass ?? '', classId: st.classId }, category, label: SESSION_CATEGORIES[category][0], durationMin, days: nDays, needs, upcoming: up.count, next: up.next,
      sanTho: sanTho ? { text: sanThoText(sanTho), complete: sanTho.complete } : null, maxPerSession: cfg.sanThoMax, joins: [] as any[] };
    if (INACTIVE_STATUSES.includes(st.status)) return { ...base, suggestions: [], warning: 'Học viên đang bảo lưu/nghỉ.' };
    const acc = await this.accessOf(studentId);
    if (acc === 'blocked') return { ...base, suggestions: [], warning: BLOCKED_MSG };
    if (!categoryAllowed(acc, category, await this.earlyDatOn())) return { ...base, suggestions: [], warning: EARLY_MSG };
    // Lớp là tùy chọn: có lớp thì ưu tiên thầy của lớp; không có thì lấy mọi thầy thực hành đang làm việc và xét theo hạng học viên đăng ký.
    const cls = st.classId ? await this.prisma.class.findUnique({ where: { id: st.classId }, include: { teachers: true } }) : null;
    if (st.classId && !cls) return { ...base, suggestions: [], warning: 'Không tìm thấy lớp của học viên.' };
    const hang = cls?.licenseClass ?? st.licenseClass ?? null;
    const teachers = await this.teachersOfClass(cls ?? { practiceTeacherId: null, teachers: [] }), vehicles = await this.vehiclesAll();
    const today = nowVN().date, days = opt.days?.length ? opt.days : Array.from({ length: nDays }, (_, i) => addDays(today, i + 1));
    const rowsByDay: Record<string, any[]> = {};
    await freshGoc(60_000);   // xe đang dùng theo lịch làm việc chung (chỉ đọc), nếu bật
    for (const d of days) rowsByDay[d] = [...(await this.sessions.dayRows(this.prisma, d)), ...gocRows(d)];
    const slots = teachers.length ? await this.prisma.teacherSlot.findMany({ where: { status: 'approved', teacherId: { in: teachers.map((t) => t.id) }, dateFrom: { lte: dateToDb(days[days.length - 1]) }, dateTo: { gte: dateToDb(days[0]) } } }) : [];
        const noEve = await this.sessions.noEveningTeachers(this.prisma, teachers.map((t) => t.id));
const slotsByTeacherDay: Record<string, any[]> = {};
    for (const t of teachers) { const mine = slots.filter((s) => s.teacherId === t.id).map((s) => ({ slotType: s.slotType, timeFrom: s.timeFrom, timeTo: s.timeTo, dateFrom: dbToDate(s.dateFrom), dateTo: dbToDate(s.dateTo), weekdays: s.weekdays, status: s.status })); for (const d of days) slotsByTeacherDay[`${t.id}|${d}`] = [...(noEve.has(t.id) ? [eveningOffSlot(d)] : []), ...mine, ...sheetBusySlots(t.id, d)]; }   // + thầy bận theo Google Sheet (chỉ khi tự xếp)
    const needNight = category === 'duong_truong' && needs.some((n) => n.loai === 'ban_dem');
    const gear = await this.sessions.gearOf(this.prisma, st.id), needAutoHours = needs.some((n) => n.loai === 'xe_tu_dong');
    const gearVehicles = vehicles.filter((v) => gearOk(gear, isAutomatic(v.auto, v.licenseClass), category, needAutoHours));
    // Sân thô: các buổi nhóm đã có còn chỗ, thầy dạy được hạng của học viên, học viên rảnh giờ đó → gợi ý ghép trước.
    if (isGroupCategory(category)) {
      const cap = groupMax(category, cfg.sanThoMax);
      for (const g of await this.sessions.sanThoGroups(this.prisma, { from: days[0], to: days[days.length - 1] }, category)) {
        if (g.members.includes(st.id) || g.members.length >= cap || !g.teacherId) continue;
        { const gv = vehicles.find((v) => v.id === g.vehicleId); if (gv && !gearOk(gear, isAutomatic(gv.auto, gv.licenseClass), category, needAutoHours)) continue; }
        const tr = await this.prisma.staff.findUnique({ where: { id: g.teacherId } });
        if (!tr || teacherIssues({ id: tr.id, role: tr.role, workStatus: tr.workStatus, teacherType: tr.teacherType, specialty: tr.specialty, permitExpiry: dbToDate(tr.permitExpiry) || null, employmentStart: dbToDate(tr.employmentStart) || null, employmentEnd: dbToDate(tr.employmentEnd) || null }, 'Thực hành', hang, dbToDate(g.date)).length) continue;   // thầy của buổi phải dạy được hạng của học viên
        const d = dbToDate(g.date), rows = (rowsByDay[d] ?? []).filter((x: any) => x.id !== g.id);
        if (sessionConflicts({ classId: cls?.id ?? null, teacherId: null, vehicleId: null, date: d, start: g.startTime, end: g.endTime, studentIds: [st.id] }, rows, new Map([[st.id, { id: st.id, name: st.fullName, classId: st.classId, joinedAt: dbToDate(st.classJoinedAt) || null }]])).length) continue;
        base.joins.push({ sessionId: g.id, date: d, start: g.startTime, end: g.endTime, teacherId: g.teacherId, teacherName: g.teacher?.fullName ?? '', vehicleId: g.vehicleId, plate: xeLabel(g.vehicle), members: g.members.length, seats: Number.isFinite(cap) ? cap - g.members.length : null });
        if (base.joins.length >= 8) break;
      }
    }
    const suggestions = suggestSlots({ vehicleOptional: category === 'thi_thu', days, durationMin, startTimes: opt.startTimes ?? startTimesFor(needNight), classId: cls?.id ?? 0, classHang: hang, student: { id: st.id, name: st.fullName, classId: st.classId, joinedAt: dbToDate(st.classJoinedAt) || null }, teachers, vehicles: gearVehicles, rowsByDay, slotsByTeacherDay, preferAuto: needs.some((n) => n.loai === 'xe_tu_dong'), limit: opt.limit ?? 12, perDay: opt.perDay ?? 2 });
    return { ...base, suggestions, warning: !teachers.length ? 'Chưa có giáo viên thực hành phù hợp.' : !teachers.some((t) => !teacherIssues(t, 'Thực hành', hang, days[0]).length) ? `Chưa có giáo viên nào được khai báo dạy hạng ${hang ?? ''}. Vào hồ sơ giáo viên, mục chuyên môn, thêm mã hạng ${hang ?? ''}.` : !vehicles.length && category !== 'thi_thu' ? 'Chưa có xe tập lái.' : !suggestions.length && category !== 'thi_thu' && !vehicles.some((v) => !vehicleErrors(v, hang, days[0]).length) ? `Chưa có xe tập lái phù hợp hạng ${hang ?? ''} (còn hạn kiểm định, bảo hiểm).` : '' };
  }

  /** Xếp một buổi từ gợi ý (kiểm tra lại đầy đủ quy tắc khi lưu) và báo học viên. */
  async schedule(u: AuthUser, b: Record<string, any>) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const studentId = Number(b.studentId) || 0, category = b.category;
    if (!isCategory(category)) throw new BadRequestException('Hạng mục thực hành không hợp lệ.');
    const st = await this.prisma.student.findUnique({ where: { id: studentId }, select: { id: true, classId: true, fullName: true, data: true } });
    if (!st) throw new NotFoundException('Không tìm thấy học viên.');
    const thuNote = (st.data as any)?.hoSoThu === true ? ' Lưu ý: đây là HỒ SƠ THỬ, buổi này là buổi thật trên lịch giáo viên (có nhãn THỬ).' : '';
    const acc = await this.accessOf(studentId);
    if (!categoryAllowed(acc, category, await this.earlyDatOn())) throw new BadRequestException(acc === 'blocked' ? BLOCKED_MSG : EARLY_MSG);
    const joinId = Number(b.joinSessionId) || 0;
    if (joinId) {
      if (!isGroupCategory(category)) throw new BadRequestException('Chỉ buổi sân thô hoặc thi thử mới ghép nhiều học viên.');
      if (category === 'thi_thu') { const why = await this.thiThuError(studentId); if (why) throw new BadRequestException(why); }
      const ev = await this.sessions.joinGroup(u, joinId, studentId);
      const msg = `${SESSION_CATEGORIES[category][0]} ngày ${dmy(ev.date)} ${ev.start}–${ev.end}${ev.teacherName ? ' · ' + teacherTitle(ev.teacherName) : ''}${ev.vehicleName ? ' · Xe ' + ev.vehicleName : ''}${ev.location ? ' · ' + ev.location : ''} (học nhóm).`;
      await this.notify.send('hoc_vien', studentId, 'schedule', 'Lịch học thực hành mới', msg, `practice-join-${ev.id}-${studentId}`).catch(() => false);
      return { message: `Đã ghép ${st.fullName} vào buổi ${SESSION_CATEGORIES[category][0].toLowerCase()} ${dmy(ev.date)} ${ev.start}–${ev.end} và đã báo học viên.${thuNote}`, session: ev };
    }
    const cls = st.classId ? await this.prisma.class.findUnique({ where: { id: st.classId }, select: { location: true } }) : null;
    const ev = await this.sessions.create(u, { classId: st.classId ?? null, teacherId: Number(b.teacherId) || null, vehicleId: Number(b.vehicleId) || null, date: String(b.date ?? ''), startTime: String(b.start ?? ''), endTime: String(b.end ?? ''), type: 'Thực hành', category, ...(category === 'duong_truong' && String(b.destination ?? '').trim() ? { destination: String(b.destination).trim().slice(0, 100) } : {}), content: SESSION_CATEGORIES[category][0], location: cls?.location ?? null, participantIds: [studentId], allocationMode: 'individual' });
    const msg = `${SESSION_CATEGORIES[category][0]} ngày ${dmy(ev.date)} ${ev.start}–${ev.end}${ev.teacherName ? ' · ' + teacherTitle(ev.teacherName) : ''}${ev.vehicleName ? ' · Xe ' + ev.vehicleName : ''}${ev.location ? ' · ' + ev.location : ''}.`;
    await this.notify.send('hoc_vien', studentId, 'schedule', 'Lịch học thực hành mới', msg, `practice-new-${ev.id}-${studentId}`).catch(() => false);
    return { message: `Đã xếp buổi ${SESSION_CATEGORIES[category][0].toLowerCase()} ${dmy(ev.date)} ${ev.start}–${ev.end} cho ${st.fullName} và đã báo học viên.${thuNote}`, session: ev };
  }

  /** Dòng mời đăng ký giờ SÂN THÔ bằng link riêng (không cần đăng nhập); rỗng nếu học viên không còn đăng ký được sân thô hoặc chưa cấu hình WEB_ORIGIN. */
  private async sanThoLinkLine(studentId: number, studentRow?: any): Promise<string> {
    const st = studentRow ?? await this.prisma.student.findUnique({ where: { id: studentId }, select: { data: true } });
    const pr = await this.progress.forStudent(studentId), info = sanThoInfo(pr?.items ?? []);
    if (!sanThoOpen(info, this.wantOf(st)) || info!.enough || pr?.sanThoThoi) return '';
    const { url, exp } = sanThoLinkUrl(studentId, jwtSecret());
    return url ? `\nĐăng ký giờ sân thô không cần đăng nhập (đến ${expDate(exp).split('-').reverse().join('/')}): ${url}` : '';
  }

  /** Nhắc học viên phần thực hành còn thiếu (mỗi ngày tối đa một lần). */
  async remind(u: AuthUser, studentId: number) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const st = await this.prisma.student.findUnique({ where: { id: studentId }, select: { fullName: true } });
    if (!st) throw new NotFoundException('Không tìm thấy học viên.');
    const needs = await this.needsOf(studentId), up = await this.upcoming(studentId);
    const sent = await this.notify.send('hoc_vien', studentId, 'reminder', 'Nhắc tiến độ thực hành', needsMessage(needs, up.count) + await this.sanThoLinkLine(studentId), `practice-remind-${studentId}-${nowVN().date}`);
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
      const extra = st && !want ? `\nBạn cần học ${st.min} buổi sân thô${st.max > st.min ? ` (tối đa ${st.max} buổi)` : ''} trước khi học đường trường (DAT). Hãy chọn lịch trong ứng dụng hoặc báo trung tâm.` : '';
      if (await this.notify.send('hoc_vien', r.id, 'reminder', 'Hoàn thành lý thuyết — chuẩn bị học thực hành', needsMessage(needs, up.count) + extra + await this.sanThoLinkLine(r.id, r), key).catch(() => false)) n++;
      const staffMsg = `${r.fullName}${r.profileCode ? ' (' + r.profileCode + ')' : ''} đã xong lý thuyết, chờ xếp thực hành. ${needs.map((x) => x.text).join('; ')}.`;
      if (r.ownerId) { if (await this.notify.send('sap_lich', r.ownerId, 'practice_ready', 'Học viên chờ xếp thực hành', staffMsg, key + '-owner').catch(() => false)) n++; }
      else if (await this.notify.send('admin', 0, 'practice_ready', 'Học viên chờ xếp thực hành', staffMsg, key + '-admin').catch(() => false)) n++;
    }
    return n;
  }

  /* ---------- Đề xuất sân thô tự động (người sắp lịch duyệt) ---------- */
  private async proposals(): Promise<Record<string, SanThoProposal>> { return (await this.settings.get<Record<string, SanThoProposal>>(PROPOSALS_KEY, {})) ?? {}; }

  /**
   * Việc nền hằng ngày: tạo ĐỀ XUẤT (chưa lưu lịch) cho từng phần thực hành, mỗi phần một khung riêng, theo thứ tự:
   *  1. Sân thô: học viên xong lý thuyết, còn thiếu buổi, không từ chối, chưa có buổi sắp tới; bắt đầu sau `sanThoProposeDays` ngày.
   *  2. Sa hình: sau khi xong sân thô (hoặc khóa không có / học viên không học sân thô), còn thiếu buổi sa hình.
   *  3. Đường trường (DAT): cùng lúc với sa hình, còn thiếu giờ/km DAT.
   * Không xếp được thì báo người sắp lịch (mỗi tuần một lần). Không tự dời lịch.
   */
  async proposeSanTho(today = nowVN().date): Promise<number> {
    const cfg = await this.config();
    if (!cfg.sanThoPropose) return 0;
    const store = await this.proposals(); let n = 0, changed = false;
    // dọn đề xuất không còn cần (đã có buổi, hết học, đủ phần đó, học viên tự đặt)
    for (const key of Object.keys(store)) {
      const p = store[key], cat = catOf(p.category), sid = p.studentId, st = await this.prisma.student.findUnique({ where: { id: sid }, select: { status: true } });
      const left = await this.leftOf(sid, cat);
      if (!st || DONE_STATUSES.includes(st.status) || !left || (await this.hasUpcoming(sid, cat)) || (await this.pendingBooking(sid, cat))) { delete store[key]; changed = true; }
    }
    if (await this.refreshStale(store, today)) changed = true;
    const week = addDays(today, -((new Date(today + 'T12:00:00Z').getUTCDay() + 6) % 7));   // thứ Hai của tuần này
    const tcfg = await this.theory.config(), nowT = nowVN(), finished = await this.finishedTheory(), sanThoRows = await this.sanThoReadyTheory();
    for (const cat of PROP_CATS) for (const r of cat === SAN_THO ? sanThoRows : finished) {
      const d = dataOf(r), th = d.theory ?? {}, end = String(th.endDate ?? '');
      // Sân thô từ tuần học thứ 2: chưa xong lý thuyết thì mốc là buổi lý thuyết đầu + earlyAfterDays (không cộng thêm "sau khi xong lý thuyết N ngày")
      const thDone = theoryFinished(th, nowT), sanBase = thDone ? end : (isDate(String(th.startDate ?? '')) ? addDays(String(th.startDate), tcfg.earlyAfterDays) : '');
      if (!isDate(end) || store[pkey(cat, r.id)] || d.sanTho?.want === 'no' && cat === SAN_THO) continue;
      if (cat === SAN_THO ? d.sanTho?.proposeOff === true : d.proposeOff?.[cat] === true) continue;
      const left = await this.leftOf(r.id, cat);
      if (!left) continue;
      if (!(await this.prereqDone(r, cat)) || (await this.hasUpcoming(r.id, cat)) || (await this.pendingBooking(r.id, cat))) continue;
      const delay = cat === SAN_THO ? (Number.isInteger(d.sanTho?.delayDays) && d.sanTho.delayDays >= 0 ? d.sanTho.delayDays : cfg.sanThoProposeDays) : 0;
      const sanFrom = cat === SAN_THO && isDate(sanBase) ? (thDone ? addDays(sanBase, delay) : sanBase) : '';
      const from = sanFrom && sanFrom > today ? sanFrom : addDays(today, 1);
      const plan = await this.planPreview(SYSTEM_USER, { studentIds: [r.id], days: 14, only: [cat], ...(cat === SAN_THO ? { sanThoIds: [r.id] } : { counts: { [r.id]: { [cat]: Math.min(PROPOSAL_MAX_COUNT, left) } } }), fromDate: from }).catch(() => null);
      const items = (plan?.items ?? []).filter((x: any) => x.category === cat);
      const owner = r.ownerId ? ['sap_lich', r.ownerId] as const : ['admin', 0] as const, lb = PROP_LABEL[cat];
      const label = `${r.fullName}${r.profileCode ? ' (' + r.profileCode + ')' : ''}`, key = `${cat.replace('_', '-')}-${r.id}-${String(th.enrolledAt ?? end).replace(/[^0-9]/g, '').slice(0, 14)}`;
      if (!items.length) {
        const why = plan?.skipped?.[0]?.reason || (plan?.shortfalls?.length ? 'không còn giờ trống phù hợp (thầy, xe, lịch học viên) trong 14 ngày tới' : 'chưa tìm được giờ phù hợp');
        if (await this.notify.send(owner[0], owner[1], 'practice_ready', `Chưa tự xếp được ${lb}`, `${label} cần xếp ${lb} nhưng hệ thống chưa tự xếp được: ${why}. Hãy xếp tay hoặc bổ sung giờ thầy/xe.`, `${key}-fail-${week}`).catch(() => false)) n++;
        continue;
      }
      const warnings: string[] = [];
      const row = await this.prisma.student.findUnique({ where: { id: r.id }, select: { tuitionTotal: true, data: true } });
      if (row) {
        const a = await this.prisma.payment.aggregate({ where: { studentId: r.id }, _sum: { amount: true }, _count: { _all: true } }), dd = dataOf(row);
        const owe = Number(row.tuitionTotal ?? 0) - paidAmount(dd.openingPaid, Number(a._sum.amount ?? 0), a._count._all, dd.paidLegacy);
        if (owe > 0) warnings.push('Học viên còn nợ học phí — hãy xác nhận trước khi duyệt.');
      }
      store[pkey(cat, r.id)] = { studentId: r.id, category: cat, name: r.fullName, license: r.licenseClass ?? '', createdAt: new Date().toISOString(), fromDate: from, theoryEnd: end, items, warnings }; changed = true;
      const intro = cat === SAN_THO ? `xong lý thuyết ${dmy(end)}` : cat === 'sa_hinh' ? 'đã xong sân thô' : 'đã xong sân thô';
      if (await this.notify.send(owner[0], owner[1], 'practice_ready', `Có đề xuất ${lb} chờ duyệt`, `${label} ${intro}. Hệ thống đề xuất ${items.length} buổi ${lb} từ ${dmy(from)}${warnings.length ? '. ' + warnings.join(' ') : ''}. Vào Chờ xếp để duyệt.`, key + '-propose').catch(() => false)) n++;
    }
    if (changed) await this.settings.set(null, PROPOSALS_KEY, store);
    return n;
  }

  /** Số buổi nhân viên chỉnh được tới: sân thô được tới số buổi tối đa (6) dù hệ thống chỉ đề xuất đủ 4. */
  private async chinhToiDa(studentId: number, cat: PropCat): Promise<number> {
    const left = await this.leftOf(studentId, cat); if (cat !== SAN_THO || !left) return left;
    const i = sanThoInfo((await this.progress.forStudent(studentId))?.items ?? []); return i ? Math.max(left, Math.ceil(i.max - i.done - 1e-9)) : left;
  }

  /** Số buổi còn thiếu của một phần (0/null = không còn cần): sân thô theo số buổi bắt buộc (học thêm là do học viên chọn; miễn hoặc đã chuyển DAT thì thôi); sa hình không bắt buộc thì không tự đề xuất; DAT theo phần thực hành còn thiếu. */
  private async leftOf(studentId: number, cat: PropCat): Promise<number> {
    const pr = await this.progress.forStudent(studentId), items = pr?.items ?? [];
    if (cat === SAN_THO) { const info = sanThoInfo(items); return info && !info.enough && !pr?.sanThoThoi ? Math.max(1, Math.ceil(info.min - info.done - 1e-9)) : 0; }
    const need = practiceNeeds(items).find((x) => x.loai === cat);
    if (!need) return 0;
    if (cat === 'sa_hinh') return need.sessions;
    const dh = 2;   // buổi DAT 2 giờ
    return Math.max(Math.ceil((need.hours - 1e-9) / dh), Math.ceil((need.km - 1e-9) / (DAT_KM_PER_HOUR * dh)), 0);
  }
  /** Điều kiện trước: sa hình sau khi xong sân thô; DAT sau khi xong cả sân thô và sa hình. */
  private async prereqDone(r: any, cat: PropCat): Promise<boolean> {
    if (cat === SAN_THO) return true;
    const d = dataOf(r);
    if (d.sanTho?.want !== 'no' && (await this.leftOf(r.id, SAN_THO)) > 0) return false;
    return true;   // sa hình và DAT xếp song song, không cần xong sa hình mới xếp DAT
  }
  private async hasUpcoming(studentId: number, cat: PropCat): Promise<boolean> {
    return cat === SAN_THO ? (await this.upcoming(studentId, SAN_THO)).count > 0 : ((await this.upcomingBy(studentId))[cat]?.count ?? 0) > 0;
  }

  /**
   * Đề xuất quá hạn (có buổi từ hôm nay trở về trước): tính lại từ ngày mai, cùng số buổi; giữ thầy cũ nếu còn trống, không thì để hệ thống chọn thầy, xe khác.
   * Không tìm được giờ → giữ đề xuất (chỉ còn các buổi chưa qua), đánh dấu "Cần chọn lại" để người sắp lịch chỉnh; nút Duyệt bị chặn.
   * Sửa thẳng `store` truyền vào; trả true nếu có thay đổi (người gọi tự lưu).
   */
  private async refreshStale(store: Record<string, SanThoProposal>, today = nowVN().date): Promise<boolean> {
    let changed = false;
    for (const key of Object.keys(store)) {
      const p = store[key];
      if (!isStaleProposal(p.items, today)) continue;
      const cat = catOf(p.category), left = await this.leftOf(p.studentId, cat);
      if (!left) { delete store[key]; changed = true; continue; }
      const count = Math.min(PROPOSAL_MAX_COUNT, left, Math.max(1, p.items.length)), from = addDays(today, 1);
      const oldTeacher = Number(p.items.find((x: any) => Number(x?.teacherId) > 0)?.teacherId) || 0;
      const tryPlan = async (teacherId: number) => ((await this.planPreview(SYSTEM_USER, { studentIds: [p.studentId], days: 14, only: [cat], ...(cat === SAN_THO ? { sanThoIds: [p.studentId] } : {}), fromDate: from, teacherId: teacherId || undefined, counts: { [p.studentId]: { [cat]: count } } }).catch(() => null))?.items ?? []).filter((x: any) => x.category === cat);
      let items = oldTeacher ? await tryPlan(oldTeacher) : [];
      if (!items.length) items = await tryPlan(0);
      if (items.length) store[key] = { ...p, items, fromDate: from, needReplan: false, rescheduledFrom: p.rescheduledFrom ?? p.fromDate, warnings: withoutReplanWarning(p.warnings) };
      else store[key] = { ...p, items: p.items.filter((x: any) => String(x?.date ?? '') > today), needReplan: true, warnings: [...withoutReplanWarning(p.warnings), NEED_REPLAN_WARNING] };
      changed = true;
    }
    return changed;
  }
  /** Học viên còn nợ học phí (tính lại lúc xem, không dựa vào cảnh báo cũ). */
  private async owesTuition(studentId: number): Promise<boolean> {
    const row = await this.prisma.student.findUnique({ where: { id: studentId }, select: { tuitionTotal: true, data: true } });
    if (!row) return false;
    const a = await this.prisma.payment.aggregate({ where: { studentId }, _sum: { amount: true }, _count: { _all: true } }), dd = dataOf(row);
    return Number(row.tuitionTotal ?? 0) - paidAmount(dd.openingPaid, Number(a._sum.amount ?? 0), a._count._all, dd.paidLegacy) > 0;
  }

  async proposalList(u: AuthUser) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    { const store = await this.proposals(); if (await this.refreshStale(store)) await this.settings.set(null, PROPOSALS_KEY, store); }   // mở trang là dời đề xuất quá hạn
    const today = nowVN().date;
    const order = (p: SanThoProposal) => PROP_CATS.indexOf(catOf(p.category));
    const list = Object.values(await this.proposals()).sort((a, b) => order(a) - order(b) || a.createdAt.localeCompare(b.createdAt));
    // thêm: số buổi chọn được (1 đến tối đa còn thiếu, không quá 6) và các thầy chọn được, để người sắp lịch chỉnh đề xuất
    const items = [];
    for (const p of list) {
      const cat = catOf(p.category), left = await this.chinhToiDa(p.studentId, cat);
      const st = await this.prisma.student.findUnique({ where: { id: p.studentId }, select: { classId: true } });
      const cls = st?.classId ? await this.prisma.class.findUnique({ where: { id: st.classId }, include: { teachers: true } }) : null;
      const teachers = (await this.teachersOfClass(cls ?? { practiceTeacherId: null, teachers: [] })).map((t) => ({ id: t.id, name: t.name }));
      items.push({ ...p, category: cat, label: PROP_LABEL[cat], countMax: Math.min(PROPOSAL_MAX_COUNT, Math.max(left, p.items.length, 1)), teachers, owe: await this.owesTuition(p.studentId), needReplan: !!p.needReplan || isStaleProposal(p.items, today) });
    }
    return { items };
  }
  /**
   * Chỉnh đề xuất: chọn thầy, ngày bắt đầu, số buổi (1 đến tối đa còn thiếu, không quá 6). `save` rỗng = chỉ xem thử; `save` = lưu lại đề xuất.
   * Mặc định (không chọn gì) vẫn là cách hệ thống tự chọn.
   */
  async proposalReplan(u: AuthUser, studentId: number, b: Record<string, any>) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const cat = catOf(b?.category), store = await this.proposals(), p = store[pkey(cat, studentId)];
    if (!p) throw new NotFoundException('Không còn đề xuất cho học viên này (có thể đã được duyệt hoặc xếp tay).');
    const left = await this.leftOf(studentId, cat);
    if (!left) throw new BadRequestException(`Học viên đã đủ phần ${PROP_LABEL[cat]}.`);
    const maxCount = Math.min(PROPOSAL_MAX_COUNT, Math.max(await this.chinhToiDa(studentId, cat), p.items.length));
    const count = b?.count === undefined || b?.count === '' ? p.items.length : Math.trunc(Number(b.count));
    if (!Number.isInteger(count) || count < 1 || count > maxCount) throw new BadRequestException(`Số buổi ${PROP_LABEL[cat]} phải từ 1 đến ${maxCount}.`);
    const fromIn = String(b?.fromDate ?? ''), from = isDate(fromIn) ? fromIn : p.fromDate, teacherId = Number(b?.teacherId) > 0 ? Number(b.teacherId) : 0;
    if (from <= nowVN().date) throw new BadRequestException('Ngày bắt đầu phải từ ngày mai trở đi.');
    const plan = await this.planPreview(SYSTEM_USER, { studentIds: [studentId], days: 21, only: [cat], ...(cat === SAN_THO ? { sanThoIds: [studentId] } : {}), fromDate: from, teacherId: teacherId || undefined, counts: { [studentId]: { [cat]: count } } });
    const items = (plan?.items ?? []).filter((x: any) => x.category === cat), save = b?.save === true || b?.save === '1';
    if (save) {
      if (!items.length) throw new BadRequestException('Không tìm được giờ trống phù hợp với lựa chọn này nên chưa lưu. Hãy đổi thầy hoặc ngày.');
      store[pkey(cat, studentId)] = { ...p, fromDate: from, items, needReplan: false, warnings: withoutReplanWarning(p.warnings) };
      await this.settings.set(null, PROPOSALS_KEY, store);
      await this.audit.log(u, 'update', 'xep-thuc-hanh', studentId, `Chỉnh đề xuất ${PROP_LABEL[cat]}: ${items.length} buổi từ ${dmy(from)}${teacherId ? ', chọn thầy' : ''}`);
    }
    return { items, requested: count, saved: save && items.length > 0,
      message: items.length ? (items.length < count ? `Chỉ xếp được ${items.length}/${count} buổi trong 21 ngày từ ${dmy(from)}.` : `Đã tìm được ${items.length} buổi từ ${dmy(from)}.`) : 'Không tìm được giờ trống phù hợp với lựa chọn này.' };
  }
  /** Duyệt: lưu đúng các buổi đã đề xuất (mỗi buổi kiểm tra lại đầy đủ) và báo học viên, thầy một lượt. */
  async proposalApprove(u: AuthUser, studentId: number, category?: unknown) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const cat = catOf(category), store = await this.proposals(), p = store[pkey(cat, studentId)];
    if (!p) throw new NotFoundException('Không còn đề xuất cho học viên này (có thể đã được duyệt hoặc xếp tay).');
    if (await this.pendingBooking(studentId, cat)) throw new BadRequestException(`Học viên đang có đề nghị tự đặt ${PROP_LABEL[cat]} chờ duyệt. Hãy duyệt hoặc từ chối đề nghị đó trước; nếu học viên vẫn còn thiếu, hệ thống sẽ đề xuất lại ở lần quét sau.`);
    if (p.needReplan || isStaleProposal(p.items, nowVN().date)) throw new BadRequestException(`Đề xuất ${PROP_LABEL[cat]} của ${p.name} có buổi đã qua ngày. Bấm "Chỉnh đề xuất" để chọn lại trước khi duyệt.`);
    const r = await this.planConfirm(u, { items: p.items });
    delete store[pkey(cat, studentId)];
    await this.settings.set(null, PROPOSALS_KEY, store);
    return { ...r, message: r.message + (r.failCount ? ' Buổi không xếp được sẽ được đề xuất lại vào lần quét sau.' : '') };
  }
  /** Duyệt nhiều đề xuất cùng phần (nút "Duyệt tất cả đang lọc"); `onlyNoDebt` = bỏ qua học viên còn nợ học phí. Lỗi của người này không chặn người khác. */
  async proposalApproveMany(u: AuthUser, category: unknown, ids: unknown, onlyNoDebt: boolean) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const cat = catOf(category), list = [...new Set((Array.isArray(ids) ? ids : []).map(Number).filter((x) => x > 0))].slice(0, 100);
    if (!list.length) throw new BadRequestException('Chưa có đề xuất nào để duyệt.');
    const results: { studentId: number; ok: boolean; message: string }[] = [];
    for (const id of list) {
      if (onlyNoDebt && (await this.owesTuition(id))) { results.push({ studentId: id, ok: false, message: 'Còn nợ học phí, bỏ qua (duyệt riêng sau khi xác nhận).' }); continue; }
      try { const r: any = await this.proposalApprove(u, id, cat); results.push({ studentId: id, ok: !r.failCount, message: r.message }); }
      catch (e: any) { results.push({ studentId: id, ok: false, message: String(e?.response?.message ?? e?.message ?? 'Không duyệt được') }); }
    }
    const ok = results.filter((r) => r.ok).length;
    return { results, okCount: ok, failCount: results.length - ok, message: `Đã duyệt ${ok}/${results.length} đề xuất ${PROP_LABEL[cat]}.` };
  }
  /** Bỏ đề xuất; `off` = không đề xuất nữa phần đó cho học viên này. */
  async proposalDismiss(u: AuthUser, studentId: number, off: boolean, category?: unknown) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const cat = catOf(category), store = await this.proposals(); delete store[pkey(cat, studentId)];
    await this.settings.set(null, PROPOSALS_KEY, store);
    if (off) {
      const st = await this.prisma.student.findUnique({ where: { id: studentId }, select: { data: true } });
      if (st) { const d = dataOf(st); if (cat === SAN_THO) d.sanTho = { ...(d.sanTho ?? {}), proposeOff: true }; else d.proposeOff = { ...(d.proposeOff ?? {}), [cat]: true }; await this.prisma.student.update({ where: { id: studentId }, data: { data: d } }); }
    }
    await this.audit.log(u, 'update', 'xep-thuc-hanh', studentId, off ? `Tắt đề xuất ${PROP_LABEL[cat]} tự động` : `Bỏ đề xuất ${PROP_LABEL[cat]}`);
    return { message: off ? `Đã bỏ đề xuất và không đề xuất ${PROP_LABEL[cat]} tự động cho học viên này nữa.` : 'Đã bỏ đề xuất. Hệ thống sẽ đề xuất lại nếu học viên vẫn chưa có buổi.' };
  }
  /** Số ngày chờ riêng cho một học viên (rỗng = theo cài đặt chung). */
  async setProposeDelay(u: AuthUser, studentId: number, daysIn: unknown) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const st = await this.prisma.student.findUnique({ where: { id: studentId }, select: { data: true, fullName: true } });
    if (!st) throw new NotFoundException('Không tìm thấy học viên.');
    const d = dataOf(st), n = daysIn === '' || daysIn == null ? NaN : Math.trunc(Number(daysIn));
    d.sanTho = { ...(d.sanTho ?? {}) };
    if (n >= 0 && n <= 14) d.sanTho.delayDays = n; else delete d.sanTho.delayDays;
    await this.prisma.student.update({ where: { id: studentId }, data: { data: d } });
    return { message: n >= 0 && n <= 14 ? `Sân thô của ${st.fullName} sẽ được đề xuất sau khi xong lý thuyết ${n} ngày.` : `Đã bỏ cài riêng, ${st.fullName} theo cài đặt chung.` };
  }

  /* ---------- Xếp trọn gói + báo một lượt ---------- */

  /** Buổi thực hành đã xếp từ hôm nay trở đi của học viên, theo hạng mục (để không xếp trùng khi xếp trọn gói). */
  private async upcomingBy(studentId: number): Promise<Record<string, { count: number; minutes: number }>> {
    const rows = await this.prisma.session.findMany({ where: { type: 'Thực hành', date: { gte: dateToDb(nowVN().date) }, OR: [{ studentId }, { participants: { some: { studentId, kind: 'participant' } } }] }, select: { category: true, startTime: true, endTime: true, studentId: true, participants: { select: { studentId: true, kind: true } } } });
    const out: Record<string, { count: number; minutes: number }> = {};
    for (const r of rows) { const k = r.category ?? ''; out[k] ??= { count: 0, minutes: 0 }; out[k].count++; const n = k === 'duong_truong' ? new Set([...(r.studentId ? [r.studentId] : []), ...r.participants.filter((p) => p.kind === 'participant').map((p) => p.studentId)]).size : 1; out[k].minutes += Math.max(0, toMinutes(r.endTime) - toMinutes(r.startTime)) / Math.max(1, n); }
    return out;
  }

  /**
   * Xem trước gói thực hành cho nhiều học viên: sân thô (nếu học viên chọn học), sa hình, đường trường. Chỉ đề xuất, không lưu.
   * Phần đã có buổi sắp tới được trừ ra để không xếp trùng.
   */
  async planPreview(u: AuthUser, b: Record<string, any>) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const ids = [...new Set((Array.isArray(b?.studentIds) ? b.studentIds : []).map(Number).filter((n: number) => Number.isInteger(n) && n > 0))].slice(0, PLAN_MAX_STUDENTS) as number[];
    if (!ids.length) throw new BadRequestException('Chưa chọn học viên nào.');
    const nDays = Math.min(31, Math.max(3, Math.trunc(Number(b?.days)) || 14)), cfg = await this.config();
    const sanYes = new Set((Array.isArray(b?.sanThoIds) ? b.sanThoIds : []).map(Number).filter((n: number) => Number.isInteger(n) && n > 0)), sanExplicit = Array.isArray(b?.sanThoIds), sanOpt = new Map<number, { name: string; on: boolean }>();   // người sắp lịch tích "kèm sân thô" ngay ở bước xem trước
    // số buổi do người sắp lịch chọn (counts) và/hoặc chỉ một số hạng mục (only)
    const caps: Record<number, Partial<Record<PlanCategory, number>>> = {};
    if (b?.counts && typeof b.counts === 'object') for (const [k, v] of Object.entries(b.counts as Record<string, any>)) { const sid = Number(k); if (!Number.isInteger(sid) || !v || typeof v !== 'object') continue; caps[sid] = {}; for (const c of PLAN_ORDER) if (v[c] !== undefined && v[c] !== '') caps[sid][c] = Math.min(60, Math.max(0, Math.trunc(Number(v[c])) || 0)); }
    const only = Array.isArray(b?.only) ? (b.only as string[]).filter((c) => (PLAN_ORDER as string[]).includes(c)) as PlanCategory[] : undefined;
    const eligible = new Map((await this.candidates({ id: { in: ids } })).map((r) => [r.id, r]));
    const skipped: { id: number; name: string; reason: string }[] = [];
    const today = nowVN().date, fromIn = String(b?.fromDate ?? ''), first = isDate(fromIn) && fromIn > today ? fromIn : addDays(today, 1), days = Array.from({ length: nDays }, (_, i) => addDays(first, i));
    const shared = { teacherId: Number(b?.teacherId) > 0 ? Number(b.teacherId) : undefined, startTime: /^\d{2}:\d{2}$/.test(String(b?.startTime ?? '')) ? String(b.startTime) : undefined };   // "lịch chung" cho cả nhóm
    const durations = { san_tho: cfg.sanThoDuration, sa_hinh: 120, duong_truong: 120, thi_thu: cfg.sanThoDuration };
    const classes = new Map<number, any>(), teachersOf = new Map<number, any[]>();
    const students: PlanStudent[] = [], names = new Map<number, { name: string; className: string }>();
    for (const id of ids) {
      const r = eligible.get(id);
      if (!r) { const st = await this.prisma.student.findUnique({ where: { id }, select: { fullName: true } }); skipped.push({ id, name: st?.fullName ?? `#${id}`, reason: 'Chưa xong lý thuyết (và chưa được bật học thực hành sớm) hoặc không còn trong danh sách chờ.' }); continue; }
      if (r.classId && !classes.has(r.classId)) {
        const cls = await this.prisma.class.findUnique({ where: { id: r.classId }, include: { teachers: true } });
        if (!cls) { skipped.push({ id, name: r.fullName, reason: 'Không tìm thấy lớp của học viên.' }); continue; }
        classes.set(r.classId, cls); teachersOf.set(r.classId, await this.teachersOfClass(cls));
      }
      const cls = r.classId ? classes.get(r.classId) : null, pr0 = await this.progress.forStudent(id), items0 = pr0?.items ?? [];
      const saChuDong = (caps[id]?.sa_hinh ?? 0) > 0 || (only?.length === 1 && only[0] === 'sa_hinh');   // sa hình không bắt buộc: chỉ xếp khi nhân viên chủ động chọn
      const up = await this.upcomingBy(id), upSan = up[SAN_THO]?.count ?? 0;
      // trừ phần đã có buổi sắp tới
      const needs = restrictNeeds(practiceNeeds(items0, saChuDong ? ['sa_hinh'] : []), r.access, cfg.earlyDat).map((n) => {
        if (n.loai === 'sa_hinh') return { ...n, sessions: Math.max(0, n.sessions - (up['sa_hinh']?.count ?? 0)) };
        if (n.loai === 'thi_thu') return { ...n, sessions: Math.max(0, n.sessions - (up['thi_thu']?.count ?? 0)) };
        if (n.loai === 'duong_truong') { const h = (up['duong_truong']?.minutes ?? 0) / 60; return { ...n, hours: Math.max(0, n.hours - h), km: Math.max(0, n.km - h * DAT_KM_PER_HOUR) }; }
        return n;
      }).filter((n) => n.sessions > 0 || n.km > 0 || n.hours > 0);
      const st = sanThoInfo(items0), want = sanExplicit ? (sanYes.has(id) ? 'yes' : 'no') : (pr0?.sanThoThoi ? 'no' : this.wantOf(r) || (cfg.sanThoAuto ? 'yes' : ''));
      if (st && !st.complete) sanOpt.set(id, { name: r.fullName, on: want === 'yes' });
      const sanThoRemaining = st && want === 'yes' && !st.complete ? Math.max(0, Math.ceil((sanYes.has(id) && caps[id]?.san_tho !== undefined ? Math.max(st.max, st.min) : st.min) - st.done - 1e-9) - upSan) : 0;   // tự chọn số buổi: được xếp tới mức tối đa của khóa
      if (only?.length === 1 && only[0] === 'duong_truong' && r.access === 'early' && !cfg.earlyDat) { skipped.push({ id, name: r.fullName, reason: `Học viên đang học sớm: chỉ xếp được sân thô và sa hình. DAT mở sau khi xong lý thuyết${dataOf(r).theory?.endDate ? ' (' + dmy(String(dataOf(r).theory.endDate)) + ')' : ''}.` }); continue; }
      if (only?.length === 1 && (only[0] === 'sa_hinh' || only[0] === 'duong_truong') && !(only[0] === 'sa_hinh' ? needs.some((n) => n.loai === 'sa_hinh') : needs.some((n) => n.loai === 'duong_truong'))) { skipped.push({ id, name: r.fullName, reason: only[0] === 'sa_hinh' ? 'Không còn buổi sa hình cần xếp (đã đủ hoặc đã có buổi sắp tới).' : 'Không còn buổi DAT cần xếp (đã đủ hoặc đã có buổi sắp tới).' }); continue; }
      if (!sanThoRemaining && needs.length && !needs.some((n) => ['sa_hinh', 'duong_truong', 'ban_dem', 'thi_thu'].includes(n.loai))) { skipped.push({ id, name: r.fullName, reason: `Hạng ${cls?.licenseClass ?? r.licenseClass ?? ''} chỉ còn ${needs.map((n) => n.label).join(', ')} — không có nội dung nào để tự xếp, hãy xếp thủ công.` }); continue; }
      if (!needs.length && !sanThoRemaining) { skipped.push({ id, name: r.fullName, reason: 'Đã có đủ buổi sắp tới cho phần còn thiếu.' }); continue; }
      let teachers = teachersOf.get(r.classId ?? 0);   // học viên không có lớp: mọi thầy thực hành đang làm việc
      if (!teachers) { teachers = await this.teachersOfClass({ practiceTeacherId: null, teachers: [] }); teachersOf.set(0, teachers); }
      students.push({ id, name: r.fullName, classId: r.classId ?? 0, classHang: cls?.licenseClass ?? r.licenseClass ?? null, joinedAt: null, needs, sanThoRemaining, teachers, needsRide: needsPickup(r.province), preferAuto: needs.some((n) => n.loai === 'xe_tu_dong'), gear: await this.sessions.gearOf(this.prisma, id) });
      names.set(id, { name: r.fullName, className: r.class?.name ?? '' });
    }
    const vehicles = await this.vehiclesAll();
    const rowsByDay: Record<string, any[]> = {};
    await freshGoc(60_000);   // xe đang dùng theo lịch làm việc chung (chỉ đọc), nếu bật
    for (const d of days) rowsByDay[d] = [...(await this.sessions.dayRows(this.prisma, d)), ...gocRows(d)];
    const tIds = [...new Set(students.flatMap((s) => s.teachers.map((t) => t.id)))];
    const slots = tIds.length ? await this.prisma.teacherSlot.findMany({ where: { status: 'approved', teacherId: { in: tIds }, dateFrom: { lte: dateToDb(days[days.length - 1]) }, dateTo: { gte: dateToDb(days[0]) } } }) : [];
        const noEve = await this.sessions.noEveningTeachers(this.prisma, tIds);
const slotsByTeacherDay: Record<string, any[]> = {};
    for (const t of tIds) { const mine = slots.filter((s) => s.teacherId === t).map((s) => ({ slotType: s.slotType, timeFrom: s.timeFrom, timeTo: s.timeTo, dateFrom: dbToDate(s.dateFrom), dateTo: dbToDate(s.dateTo), weekdays: s.weekdays, status: s.status })); for (const d of days) slotsByTeacherDay[`${t}|${d}`] = [...(noEve.has(t) ? [eveningOffSlot(d)] : []), ...mine, ...sheetBusySlots(t, d)]; }
    const range = { from: days[0], to: days[days.length - 1] }, groupRows = [
      ...(students.some((s) => s.sanThoRemaining > 0) ? await this.sessions.sanThoGroups(this.prisma, range) : []),
      ...(students.some((s) => s.needs.some((n) => n.loai === 'thi_thu')) ? await this.sessions.sanThoGroups(this.prisma, range, 'thi_thu') : []),
    ];
    const groups = groupRows.length
      ? groupRows.filter((g: any) => g.teacherId && (g.vehicleId || g.category === 'thi_thu')).map((g: any) => ({ category: g.category as PlanCategory, id: g.id, date: dbToDate(g.date), start: g.startTime, end: g.endTime, teacherId: g.teacherId, teacherName: g.teacher?.fullName ?? '', vehicleId: g.vehicleId, plate: xeLabel(g.vehicle), members: g.members as number[] }))
      : [];
    // thầy được chọn cho cả nhóm nhưng không đủ điều kiện dạy hạng của học viên: nói rõ lý do thay vì chỉ báo "thiếu giờ trống"
    if (shared.teacherId) for (const s of students) {
      const t = s.teachers.find((x) => x.id === shared.teacherId);
      const why = !t ? 'không nằm trong danh sách giáo viên của lớp/hạng này' : teacherIssues(t, 'Thực hành', s.classHang, days[0]).join(' ');
      if (why) skipped.push({ id: s.id, name: s.name, reason: `Thầy đã chọn ${t ? t.name : ''} không xếp được: ${why}${t ? ' Vào hồ sơ giáo viên, mục Chuyên môn, tick hạng ' + (s.classHang ?? '') + ' (không điền chữ tự do).' : ''}` });
    }
    const plan = students.length ? planPackage({ students, days, durations, sanThoMax: cfg.sanThoMax, vehicles, rowsByDay, slotsByTeacherDay, groups, caps, only: only?.length ? only : undefined, ...shared }) : { items: [] as PlanItem[], shortfalls: [] };
    return {
      days: nDays, maxPerSession: cfg.sanThoMax, skipped,
      students: students.map((s) => ({ id: s.id, name: s.name, className: names.get(s.id)?.className ?? '', needs: s.needs.map((n) => n.text), sanThoRemaining: s.sanThoRemaining, totals: (({ san_tho, sa_hinh, duong_truong, thi_thu }) => ({ san_tho, sa_hinh, duong_truong, thi_thu }))(sessionsToPlan(s, durations)) })),
      sanThoChoices: [...sanOpt].map(([id, v]) => ({ id, name: v.name, on: v.on })),
      items: plan.items.map((it) => ({ ...it, studentName: names.get(it.studentId)?.name ?? '', label: planLabel[it.category] })),
      shortfalls: plan.shortfalls.map((x) => ({ ...x, studentName: names.get(x.studentId)?.name ?? '', label: planLabel[x.category] })),
    };
  }

  /**
   * Lưu các buổi đã chọn trong gói (mỗi buổi được kiểm tra lại đầy đủ quy tắc như xếp tay) rồi BÁO MỘT LƯỢT:
   * mỗi học viên nhận một tin liệt kê mọi buổi mới; mỗi giáo viên một tin. Học viên không dùng app được đưa vào hàng đợi "Báo khách qua Zalo".
   */
  async planConfirm(u: AuthUser, b: Record<string, any>) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const raw: any[] = Array.isArray(b?.items) ? b.items.slice(0, 400) : [];
    if (!raw.length) throw new BadRequestException('Chưa chọn buổi nào để xếp.');
    const items: (PlanItem & { seats?: number })[] = raw.map((x) => ({ key: String(x?.key ?? ''), studentId: Number(x?.studentId) || 0, category: x?.category, date: String(x?.date ?? ''), start: String(x?.start ?? ''), end: String(x?.end ?? ''), teacherId: Number(x?.teacherId) || 0, teacherName: '', vehicleId: Number(x?.vehicleId) || 0, plate: '', night: false, joinSessionId: Number(x?.joinSessionId) || undefined, group: x?.group ? String(x.group).slice(0, 20) : undefined, seats: Number(x?.seats) || undefined }));
    for (const it of items) if (!it.studentId || !(PLAN_ORDER as string[]).includes(it.category) || !isDate(it.date) || !/^\d{2}:\d{2}$/.test(it.start) || !/^\d{2}:\d{2}$/.test(it.end)) throw new BadRequestException('Dữ liệu gói thực hành không hợp lệ. Hãy xem lại gói rồi thử lại.');
    const results: { key: string; studentId: number; ok: boolean; message: string }[] = [], accessCache = new Map<number, PracticeAccess>(), earlyDatPlan = await this.earlyDatOn();
    const okRows: { it: PlanItem; ev: any }[] = [], groupSession = new Map<string, number>(), students = new Map<number, { fullName: string; classId: number | null; phone: string | null }>(), locations = new Map<number, string | null>();
    for (const it of items) {
      try {
        if (!students.has(it.studentId)) {
          const st = await this.prisma.student.findUnique({ where: { id: it.studentId }, select: { fullName: true, classId: true, phone: true, status: true } });
          if (!st) throw new NotFoundException('Không tìm thấy học viên.');
          if (INACTIVE_STATUSES.includes(st.status)) throw new BadRequestException('Học viên đang bảo lưu/nghỉ.');
          students.set(it.studentId, st);
        }
        const st = students.get(it.studentId)!;
        let acc = accessCache.get(it.studentId); if (!acc) { acc = await this.accessOf(it.studentId); accessCache.set(it.studentId, acc); }
        if (!categoryAllowed(acc, it.category, earlyDatPlan)) throw new BadRequestException(acc === 'blocked' ? BLOCKED_MSG : EARLY_MSG);
        let ev: any;
        const joinId = isGroupCategory(it.category) ? (it.joinSessionId || (it.group ? groupSession.get(it.group) : 0) || 0) : 0;
        if (joinId) ev = await this.sessions.joinGroup(u, joinId, it.studentId);
        else {
          if (isGroupCategory(it.category) && it.group && (it.seats ?? 1) > 1) throw new BadRequestException('Buổi học nhóm chưa tạo được nên chưa ghép được.');
          if (st.classId && !locations.has(st.classId)) locations.set(st.classId, (await this.prisma.class.findUnique({ where: { id: st.classId }, select: { location: true } }))?.location ?? null);
          ev = await this.sessions.create(u, { classId: st.classId || null, teacherId: it.teacherId || null, vehicleId: it.vehicleId || null, date: it.date, startTime: it.start, endTime: it.end, type: 'Thực hành', category: it.category, content: SESSION_CATEGORIES[it.category][0], location: (st.classId ? locations.get(st.classId) : null) ?? null, participantIds: [it.studentId], allocationMode: 'individual' }, { quiet: true });
          if (it.group) groupSession.set(it.group, ev.id);
        }
        okRows.push({ it, ev }); results.push({ key: it.key, studentId: it.studentId, ok: true, message: 'Đã xếp' });
      } catch (e: any) { results.push({ key: it.key, studentId: it.studentId, ok: false, message: String(e?.response?.message ?? e?.message ?? 'Không xếp được') }); }
    }
    // ---- Báo một lượt ----
    const WD = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'], wd = (d: string) => WD[new Date(d + 'T12:00:00Z').getUTCDay()];
    const line = (r: { it: PlanItem; ev: any }, forTeacher = false) => `• ${SESSION_CATEGORIES[r.it.category][0]} ${wd(r.ev.date)} ${dmy(r.ev.date)} ${r.ev.start}–${r.ev.end}${forTeacher ? '' : (r.ev.teacherName ? ' · ' + teacherTitle(r.ev.teacherName) : '')}${forTeacher ? '' : (r.ev.vehicleName ? ' · Xe ' + r.ev.vehicleName : '')}${r.ev.location ? ' · ' + r.ev.location : ''}${isGroupCategory(r.it.category) ? ' (học nhóm)' : ''}`;
    const byStudent = new Map<number, { it: PlanItem; ev: any }[]>(), byTeacher = new Map<number, { it: PlanItem; ev: any }[]>();
    for (const r of okRows) { byStudent.set(r.it.studentId, [...(byStudent.get(r.it.studentId) ?? []), r]); if (r.ev.teacherId) byTeacher.set(r.ev.teacherId, [...(byTeacher.get(r.ev.teacherId) ?? []), r]); }
    const keys = new Map<number, string>(), notified: number[] = [];
    for (const [sid, rows] of byStudent) {
      const sorted = [...rows].sort((a, c) => (a.ev.date + a.ev.start).localeCompare(c.ev.date + c.ev.start)), lines = sorted.map((r) => line(r));
      const key = `practice-plan-${sid}-${createHash('md5').update(lines.join('|')).digest('hex').slice(0, 12)}`;
      keys.set(sid, key);
      if (await this.notify.send('hoc_vien', sid, 'schedule', `Lịch thực hành mới (${rows.length} buổi)`, [`Trung tâm vừa xếp ${rows.length} buổi thực hành cho bạn:`, ...lines].join('\n'), key).catch(() => false)) notified.push(sid);
    }
    for (const [tid, rows] of byTeacher) {
      const lines = [...rows].sort((a, c) => (a.ev.date + a.ev.start).localeCompare(c.ev.date + c.ev.start)).map((r) => `${line(r, true)} · ${students.get(r.it.studentId)?.fullName ?? ''}`);
      await this.notify.send('giao_vien', tid, 'schedule', `Lịch dạy mới (${rows.length} buổi)`, lines.join('\n'), `practice-plan-t-${tid}-${createHash('md5').update(lines.join('|')).digest('hex').slice(0, 12)}`).catch(() => false);
    }
    // học viên chưa tới được qua app / Zalo tự động → đã vào hàng đợi báo tay
    const pending = notified.length ? await this.prisma.zaloTask.findMany({ where: { status: 'pending', studentId: { in: notified } }, select: { studentId: true, items: true } }) : [];
    const manualIds = new Set(pending.filter((t) => (Array.isArray(t.items) ? (t.items as any[]) : []).some((x) => x?.key === keys.get(t.studentId))).map((t) => t.studentId));
    const okCount = okRows.length, failCount = results.length - okCount;
    if (okCount) await this.audit.log(u, 'create', 'xep-thuc-hanh', 0, `Xếp trọn gói ${okCount} buổi cho ${byStudent.size} học viên`);
    return {
      results, okCount, failCount, students: byStudent.size, notified: notified.length - manualIds.size, manual: manualIds.size,
      manualStudents: [...manualIds].map((id) => ({ id, name: students.get(id)?.fullName ?? '', phone: students.get(id)?.phone ?? '' })),
      message: `Đã xếp ${okCount} buổi cho ${byStudent.size} học viên${failCount ? `, ${failCount} buổi không xếp được` : ''}. Đã báo tự động ${notified.length - manualIds.size} học viên${manualIds.size ? `; ${manualIds.size} học viên cần báo tay qua Zalo` : ''}.`,
    };
  }
}

@Controller('practice')
@OfficeOnly()
export class PracticeController {
  constructor(private s: PracticeService) {}
  @Get('teacher-busy') teacherBusy(@CurrentUser() u: AuthUser, @Query() q: any) { return this.s.teacherBusy(u, q); }
  @Post('check-slot') checkSlot(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.checkSlot(u, b); }
  @Get('sessions') practiceSessionsList(@CurrentUser() u: AuthUser, @Query('cats') cats: string) { return this.s.practiceSessionsList(u, cats); }
  @Post('sessions/reschedule') reschedulePractice(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.rescheduleSanTho(u, b); }
  @Post('san-tho-groups/reschedule') rescheduleSanTho(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.rescheduleSanTho(u, b); }
  @Get('group-sessions') groupSessions(@CurrentUser() u: AuthUser, @Query() q: any) { return this.s.groupSessions(u, q); }
  @Post('group-sessions') groupCreate(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.groupCreate(u, b); }
  @Post('group-sessions/join') groupJoin(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.groupJoin(u, b); }
  @Get('san-tho-groups') sanThoGroupsList(@CurrentUser() u: AuthUser) { return this.s.sanThoGroupsList(u); }
  @Get('queue') queue(@CurrentUser() u: AuthUser, @Query() q: any) { return this.s.queue(u, q); }
  @Get('suggest/:id') suggest(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Query() q: any) { return this.s.suggest(u, id, q.loai, q.dur, q.days); }
  @Post('schedule') schedule(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.schedule(u, b); }
  @Post('plan') plan(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.planPreview(u, b); }
  @Get('proposals') proposals(@CurrentUser() u: AuthUser) { return this.s.proposalList(u); }
  @Post('proposals/approve-many') approveMany(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.proposalApproveMany(u, b?.category, b?.studentIds, b?.onlyNoDebt === true || b?.onlyNoDebt === '1'); }
  @Post('proposals/:id/replan') replanProposal(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.s.proposalReplan(u, id, b); }
  @Post('proposals/:id/approve') approveProposal(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.s.proposalApprove(u, id, b?.category); }
  @Post('proposals/:id/dismiss') dismissProposal(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.s.proposalDismiss(u, id, b?.off === true || b?.off === '1', b?.category); }
  @Post('san-tho-delay/:id') delay(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.s.setProposeDelay(u, id, b?.days); }
  @Post('plan/confirm') planConfirm(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.planConfirm(u, b); }
  @Get('theory-students') theoryStudents(@CurrentUser() u: AuthUser) { return this.s.theoryStudents(u); }
  @Post('early/:id') early(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.s.setEarly(u, id, b?.on); }
  @Post('remind/:id') remind(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.remind(u, id); }
  @Get('san-tho/:id') sanThoCua(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.sanThoCua(u, id); }
  @Post('san-tho/:id') want(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.s.setWant(u, id, b?.want); }
  @Get('config') config() { return this.s.config(); }
  @Put('config') @AdminOnly() saveConfig(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.saveConfig(u, b); }
}

/** Học viên: xem tiến độ sân thô và báo muốn học. */
@Controller('practice-me')
@StudentOnly()
export class PracticeMeController {
  constructor(private s: PracticeService) {}
  @Get() info(@CurrentUser() u: AuthUser) { return this.s.meInfo(u); }
  @Post('san-tho') want(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.setWant(u, u.entityId, b?.want); }
}
