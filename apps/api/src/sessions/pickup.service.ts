/**
 * Rước học viên ở tỉnh khi tập sân thô / cảm ứng / thi.
 * Mỗi buổi học sinh 2 yêu cầu: chặng đi (đón lên trung tâm) và chặng về (chở về tỉnh sau buổi học; thi chưa có chặng về).
 * Người sắp lịch ghép từng chặng vào một buổi DAT CÓ SẴN (kéo dài giờ thầy bận thêm thời gian đi rước, khóa thầy + xe):
 *  a) buổi DAT có điểm đến = tỉnh của học viên;  b) buổi DAT chưa chốt điểm đến (tuyến mở) → ghép thì đặt điểm đến = tỉnh của học viên.
 * Bước c (xếp DAT mới kèm ghép) ở pickup-route.service.ts. Hệ thống không tự đổi tuyến, không tự tạo buổi; chỉ bước a được tự ghép.
 * Mọi thay đổi lịch (từ bất kỳ đâu) → refresh(): so ảnh chụp chuyến lúc ghép, gỡ ghép + báo đúng khi buổi DAT / buổi học bị hủy, dời; báo sửa khi đổi thầy, xe, giờ đón.
 */
import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, NotFoundException, OnApplicationBootstrap, OnApplicationShutdown, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { xeLabel } from '../common/xe-label';
import { createHash } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { NotifyService } from '../common/notify.service';
import { AuditService } from '../common/audit.service';
import { ProgressService } from '../common/progress.service';
import { CurrentUser, OfficeOnly } from '../auth/decorators';
import { AuthUser, isOffice, isStudent } from '../auth/access';
import { INACTIVE_STATUSES } from '../common/constants';
import { addDays, dateToDb, dbToDate, nowVN, toMinutes } from '../common/time';
import { availabilityErrors } from '../common/rules';
import { sheetBusySlots } from '../common/sheet-busy';
import { CAU_CHUA_DOI_CHIEU, freshGoc, gocRows } from '../common/sheet-goc';
import { practiceNeeds } from '../common/practice';
import { DAT_KM_PER_HOUR } from '../common/practice-plan';
import {
  ARRIVE_BUFFER, NO_VEHICLE_REASON, PICKUP_KIND_LABEL, PickupChieu, PickupKind, PickupLine, chieuOf, extraError, needsPickup, noPickup, normExtra, oneWayMinutes,
  pairingErrors, pickupKindOfSession, sameProvince, shiftEnd, studentPickupMessage, studentReturnMessage, suggestExtra, teacherPickupMessage,
} from '../common/pickup';
import { SessionsService } from './sessions.service';
import { PickupRideInfo, RideSnap, legTimes, pickupCode, pickupRideInfos, snapOf } from './pickup-info';
import { emitRuoc } from '../common/ruoc-bus';
import { emitLich, snapOf as sessSnap } from '../common/lich-bus';
import { withoutBranchFilter } from '../common/request-context';

const DONE_STATUSES = [...INACTIVE_STATUSES, 'Đã thi đạt', 'Đã cấp GPLX'];
const DAT = 'duong_truong';
/** Số ngày nhìn lại (tính cả ngày học) khi chọn buổi DAT để rước chặng đi. */
export const PICKUP_LOOKBACK_DAYS = 28;
/** Buổi DAT bắt đầu từ giờ này là buổi tối (ưu tiên chặng về cho học viên còn thiếu giờ ban đêm). */
export const NIGHT_FROM = 18 * 60;
const overlaps = (a1: number, a2: number, b1: number, b2: number) => a1 < b2 && b1 < a2;
const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const dmy = (d: string) => d.split('-').reverse().join('/');
const SIM_ID = 1_000_000_000;

/** Trạng thái phụ của một yêu cầu rước (cột meta). */
export interface PickupMeta {
  /** Học viên đã bấm / nhắn "đã nhận" (ISO). */ daNhan?: string;
  /** Học viên xin đổi điểm đón / giờ đón. */ xinDoi?: { loai: 'diem_don' | 'gio'; noiDung: string; luc: string };
  /** Học viên tự đi (chặng đi) / tự về (chặng về): không ghép, không báo. */ tuLo?: boolean;
  /** Chặng về: học viên chọn về vào ngày hôm sau. */ veHomSau?: boolean;
  /** Đã gửi W1 hỏi về hôm sau (ISO). */ hoiVeSauAt?: string;
  /** Chuyến đã ghép bị hủy / dời: cần ghép lại (lý do). */ canGhepLai?: string;
}
export const metaOf = (m: unknown): PickupMeta => (m && typeof m === 'object' && !Array.isArray(m) ? { ...(m as PickupMeta) } : {});
const snapOfRow = (r: unknown): (RideSnap & { label?: string }) | null => (r && typeof r === 'object' && (r as any).dsId ? (r as any) : null);

/** Bộ nhớ đệm khi đánh giá nhiều yêu cầu / khung giờ trong một lần (tra ngày có xe, nhãn "Có xe đưa đón"). */
export interface EvalCache { dats: Map<string, any[]>; day: Map<string, any[]>; slot: Map<string, any[]>; needs: Map<number, { km: number; night: number }> }
export const newEvalCache = (): EvalCache => ({ dats: new Map(), day: new Map(), slot: new Map(), needs: new Map() });
/** Một yêu cầu rước (thật hoặc giả định – dùng cho cảnh báo lúc đặt buổi và tra "ngày nào có xe"). */
export interface ReqLike { id: number; studentId: number; province: string; kind: PickupKind; chieu: PickupChieu; learnDate: string; learnStart: string | null; learnEnd: string | null; veHomSau?: boolean }
export interface Candidate {
  sessionId: number; date: string; sameDay: boolean; daysBefore: number; start: string; end: string; newEnd: string; extra: number;
  pickupAt: string; arriveAt: string; dropAt: string; learnAt: string; learnEnd: string; oneWay: number; teacherName: string; plate: string; /** Biển số kèm tên thường gọi, chỉ cho màn hình nhân viên. */ xe: string; students: string[]; pickups: number;
  sameProvince: boolean; noVehicle: boolean; mode: 'a' | 'b' | null; destination: string; night: boolean; nightFit: boolean; kmShort: boolean; ok: boolean; reasons: string[]; warnings: string[]; /** Thầy hoặc xe có lịch khác trên Google Sheet trong khung đã kéo dài. */ sheetBan: boolean;
}

@Injectable()
export class PickupService implements OnApplicationBootstrap, OnApplicationShutdown {
  private timer: NodeJS.Timeout | null = null;
  private running: Promise<void> | null = null;
  constructor(private prisma: PrismaService, private notify: NotifyService, private audit: AuditService, private sessions: SessionsService, private progress: ProgressService) {}

  onApplicationBootstrap() {
    // Mỗi 30 phút: đối chiếu chuyến rước với lịch (an toàn cho thay đổi ngoài request) và gửi câu hỏi "về hôm sau" khi tới giờ.
    if (process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => void this.refresh().then(() => this.askReturnNextDay()).catch(() => undefined), 30 * 60_000); this.timer.unref?.();
  }
  onApplicationShutdown() { if (this.timer) clearInterval(this.timer); }

  /* ===================================================================== yêu cầu rước theo lịch ===================================================================== */

  /** Buổi học cần rước của học viên tỉnh (từ hôm nay): khóa studentId|kind|sourceId. */
  private async wantedMap(from = nowVN().date) {
    const td = dateToDb(from);
    const students = (await this.prisma.student.findMany({ where: { province: { not: null }, status: { notIn: DONE_STATUSES } }, select: { id: true, classId: true, province: true, data: true } })).filter((s) => needsPickup(s.province) && !noPickup(s.data));
    const ids = students.map((s) => s.id), idSet = new Set(ids), wanted = new Map<string, { studentId: number; kind: PickupKind; sourceId: number; date: string; label: string }>();
    if (!ids.length) return wanted;
    const classIds = [...new Set(students.map((s) => s.classId).filter((x): x is number => !!x))];
    const rows = await this.prisma.session.findMany({
      where: { date: { gte: td }, OR: [{ category: 'san_tho' }, { type: 'Mô phỏng', category: { in: ['cam_ung', 'cam_ung_duong_truong'] } }] },
      include: { participants: { where: { kind: 'participant' }, select: { studentId: true } } },
    });
    for (const r of rows) {
      const kind = pickupKindOfSession({ type: r.type, category: r.category });
      if (!kind) continue;
      const members = r.studentId ? [r.studentId] : r.participants.length ? r.participants.map((p) => p.studentId) : r.classId && classIds.includes(r.classId) ? students.filter((s) => s.classId === r.classId).map((s) => s.id) : [];
      for (const sid of members) if (idSet.has(sid)) wanted.set(`${sid}|${kind}|${r.id}`, { studentId: sid, kind, sourceId: r.id, date: dbToDate(r.date), label: `${PICKUP_KIND_LABEL[kind]} ${r.startTime}–${r.endTime}` });
    }
    const results = await this.prisma.examResult.findMany({ where: { studentId: { in: ids } }, select: { studentId: true, examSessionId: true, overallResult: true } });
    const open = results.filter((x) => !String(x.overallResult ?? '').trim());
    const exams = open.length ? await this.prisma.examSession.findMany({ where: { id: { in: [...new Set(open.map((x) => x.examSessionId))] }, examDate: { gte: td } } }) : [];
    const examById = new Map(exams.map((e) => [e.id, e]));
    for (const x of open) { const e = examById.get(x.examSessionId); if (e?.examDate) wanted.set(`${x.studentId}|thi|${e.id}`, { studentId: x.studentId, kind: 'thi', sourceId: e.id, date: dbToDate(e.examDate), label: `Thi${e.location ? ' · ' + e.location : ''}`.slice(0, 160) }); }
    return wanted;
  }

  /** Giữ tên cũ cho nơi gọi sẵn có. */
  async sync(): Promise<void> { await this.refresh(); }

  /**
   * Đồng bộ yêu cầu rước theo lịch + đối chiếu các chuyến đã ghép. Gọi sau mọi thay đổi lịch (interceptor), khi mở trang và định kỳ.
   * - tạo yêu cầu đi / về cho buổi mới; buổi bị hủy: xóa yêu cầu chưa ghép, gỡ + báo hủy yêu cầu đã ghép;
   * - buổi học đổi ngày / giờ, buổi DAT bị xóa / dời: gỡ ghép, W1 da_huy (gửi chậm ~1 phút, sau tin xác nhận đổi buổi), cờ "cần ghép lại";
   * - buổi DAT đổi thầy / xe hoặc giờ đón đổi: W1 da_sua, báo thầy danh sách rước mới.
   */
  async refresh(): Promise<void> {
    if (this.running) { await this.running.catch(() => undefined); }
    const job = withoutBranchFilter(() => this.refreshNow());
    this.running = job.finally(() => { if (this.running === job) this.running = null; });
    await job;
  }

  private async refreshNow(): Promise<void> {
    const today = nowVN().date, wanted = await this.wantedMap(addDays(today, -1));   // từ hôm qua: chặng về hôm sau của buổi học hôm qua vẫn còn
    const existing = await this.prisma.pickupRequest.findMany({ where: { date: { gte: dateToDb(addDays(today, -1)) } } });
    const key4 = (sid: number, kind: string, src: number, chieu: string) => `${sid}|${kind}|${src}|${chieu}`;
    const have = new Set(existing.map((e) => key4(e.studentId, e.kind, e.sourceId, chieuOf(e.chieu))));
    const fresh: any[] = [];
    for (const w of wanted.values()) {
      if (w.date < today) continue;
      if (!have.has(key4(w.studentId, w.kind, w.sourceId, 'di'))) fresh.push({ studentId: w.studentId, kind: w.kind, sourceId: w.sourceId, date: dateToDb(w.date), label: w.label, chieu: 'di' });
      if (w.kind !== 'thi' && !have.has(key4(w.studentId, w.kind, w.sourceId, 've'))) fresh.push({ studentId: w.studentId, kind: w.kind, sourceId: w.sourceId, date: dateToDb(w.date), label: w.label, chieu: 've' });
    }
    if (fresh.length) await this.prisma.pickupRequest.createMany({ data: fresh, skipDuplicates: true });

    const touched = new Set<number>();
    for (const e of existing) {
      const w = wanted.get(`${e.studentId}|${e.kind}|${e.sourceId}`), snap = snapOfRow(e.ride), past = dbToDate(e.date) < today && !(chieuOf(e.chieu) === 've' && metaOf(e.meta).veHomSau);
      if (!e.datSessionId && !snap) {   // chưa ghép
        if (past) continue;
        if (!w) await this.prisma.pickupRequest.delete({ where: { id: e.id } }).catch(() => undefined);
        else if (dbToDate(e.date) !== w.date || e.label !== w.label) await this.prisma.pickupRequest.update({ where: { id: e.id }, data: { date: dateToDb(w.date), label: w.label } });
        continue;
      }
      if (e.datSessionId && !snap) { await this.saveSnap(e.id, e.label); continue; }   // ghép trước bản này: chụp lại, không báo gì
      if (snap && snap.info.ngayDon < today) continue;   // chuyến đã qua: giữ nguyên lịch sử
      if (!e.datSessionId) {   // buổi DAT đã bị xóa
        if (!w) { emitRuoc({ hanhDong: 'da_huy', info: snap!.info, delayMs: 60_000 }); await this.prisma.pickupRequest.delete({ where: { id: e.id } }).catch(() => undefined); continue; }
        await this.prisma.pickupRequest.update({ where: { id: e.id }, data: { ride: null as any, extraMinutes: 0, meta: { ...metaOf(e.meta), canGhepLai: 'Chuyến rước bị hủy, cần ghép lại', daNhan: undefined, xinDoi: undefined } as any, ...(w.date !== dbToDate(e.date) || w.label !== e.label ? { date: dateToDb(w.date), label: w.label } : {}) } });
        emitRuoc({ hanhDong: 'da_huy', info: snap!.info, delayMs: 60_000 });
        continue;
      }
      if (!w) { await this.releaseOne(e.id, 'nguon_huy'); touched.add(snap!.dsId); continue; }   // buổi học bị hủy
      if (w.date !== snap!.info.ngayHoc || (snap!.label && w.label !== snap!.label)) {
        await this.prisma.pickupRequest.update({ where: { id: e.id }, data: { date: dateToDb(w.date), label: w.label } });
        await this.releaseOne(e.id, 'nguon_doi'); touched.add(snap!.dsId); continue;
      }
      const ds = await this.prisma.session.findUnique({ where: { id: e.datSessionId }, select: { id: true, date: true, startTime: true, teacherId: true, vehicleId: true } });
      if (!ds) continue;
      if (dbToDate(ds.date) !== snap!.date || ds.startTime !== snap!.start) { await this.releaseOne(e.id, 'dat_doi'); touched.add(ds.id); continue; }
      if (ds.teacherId !== snap!.teacherId || ds.vehicleId !== snap!.vehicleId) touched.add(ds.id);
    }
    // Buổi DAT có thay đổi (gỡ bớt người, đổi thầy / xe…): báo sửa cho người còn lại khi giờ đón / thầy / xe đổi; báo thầy danh sách mới.
    for (const dsId of touched) await this.syncDat(dsId, true);
  }

  /** Chụp lại chuyến của một yêu cầu đã ghép (sau khi ghép / báo sửa). */
  private async saveSnap(id: number, label?: string) {
    const info = (await pickupRideInfos(this.prisma, { id }))[0];
    if (!info) return null;
    const ds = await this.prisma.session.findUnique({ where: { id: info.datSessionId }, select: { id: true, date: true, startTime: true, teacherId: true, vehicleId: true } });
    if (!ds) return null;
    const lbl = label ?? (await this.prisma.pickupRequest.findUnique({ where: { id }, select: { label: true } }))?.label ?? '';
    await this.prisma.pickupRequest.update({ where: { id }, data: { ride: { ...snapOf(ds, info), label: lbl } as any } });
    return info;
  }

  /**
   * Sau khi buổi DAT đổi (ghép / gỡ một người, đổi thầy, xe): người còn lại có giờ đón / thầy / xe khác ảnh chụp → W1 da_sua (+ chụp lại).
   * `teacher`: báo thầy danh sách rước mới (nếu còn người).
   */
  private async syncDat(dsId: number, teacher: boolean) {
    let changed = false;
    for (const x of await pickupRideInfos(this.prisma, { datSessionId: dsId })) {
      const row = await this.prisma.pickupRequest.findUnique({ where: { id: x.id }, select: { ride: true, label: true } }), snap = snapOfRow(row?.ride);
      const ds = await this.prisma.session.findUnique({ where: { id: dsId }, select: { id: true, date: true, startTime: true, teacherId: true, vehicleId: true } });
      if (!ds) return;
      const was = snap?.info;
      const diff = !was || was.gioDon !== x.gioDon || was.gioVe !== x.gioVe || was.gioTra !== x.gioTra || was.giaoVien !== x.giaoVien || was.sdtGiaoVien !== x.sdtGiaoVien || was.xe !== x.xe || snap!.teacherId !== ds.teacherId || snap!.vehicleId !== ds.vehicleId;
      if (!diff) continue;
      changed = true;
      await this.prisma.pickupRequest.update({ where: { id: x.id }, data: { ride: { ...snapOf(ds, x), label: row?.label ?? '' } as any } });
      if (was) emitRuoc({ hanhDong: 'da_sua', info: x });
    }
    if (teacher && changed) await this.notifyTeacher(dsId);
  }

  /**
   * Gỡ một chuyến đã ghép (không qua người dùng): trả lại giờ buổi DAT, W1 da_huy (gửi chậm ~1 phút), báo thầy.
   * nguon_huy: buổi học bị hủy → xóa luôn yêu cầu. nguon_doi / dat_doi: giữ yêu cầu, cờ "cần ghép lại". khong_can: học viên tự đi / tự về.
   */
  private async releaseOne(id: number, why: 'nguon_huy' | 'nguon_doi' | 'dat_doi' | 'khong_can', opts: { delay?: boolean } = {}) {
    const row = await this.prisma.pickupRequest.findUnique({ where: { id }, include: { student: { select: { fullName: true } } } });
    if (!row) return;
    const snap = snapOfRow(row.ride), info = (row.datSessionId ? (await pickupRideInfos(this.prisma, { id }))[0] : null) ?? snap?.info ?? null;
    let dsInfo: { teacherId: number | null; date: string; id: number } | null = null;
    await this.sessions.withLock(async (tx) => {
      const r = await tx.pickupRequest.findUnique({ where: { id }, include: { datSession: { include: { attendance: { select: { id: true } } } } } });
      if (!r) return;
      if (r.datSession && !r.datSession.attendance.length) {
        const back = shiftEnd(r.datSession.startTime, r.datSession.endTime, -r.extraMinutes);
        if (back) await tx.session.update({ where: { id: r.datSession.id }, data: { endTime: back } });
        dsInfo = { teacherId: r.datSession.teacherId, date: dbToDate(r.datSession.date), id: r.datSession.id };
      }
      const meta = metaOf(r.meta); delete meta.daNhan; delete meta.xinDoi;
      if (why === 'nguon_huy') { await tx.pickupRequest.delete({ where: { id } }); return; }
      if (why === 'khong_can') meta.tuLo = true;
      else meta.canGhepLai = why === 'nguon_doi' ? 'Buổi học đổi ngày / giờ, cần ghép lại rước' : 'Buổi DAT đổi giờ hoặc bị hủy, cần ghép lại rước';
      await tx.pickupRequest.update({ where: { id }, data: { datSessionId: null, extraMinutes: 0, ride: null as any, meta: meta as any } });
    });
    if (info) emitRuoc({ hanhDong: 'da_huy', info, ...(opts.delay === false ? {} : { delayMs: 60_000 }) });
    const d = dsInfo as { teacherId: number | null; date: string; id: number } | null;
    if (d?.teacherId) await this.notify.send('giao_vien', d.teacherId, 'schedule', 'Hủy một học viên cần rước', `${row.student.fullName} không còn cần ${row.chieu === 've' ? 'chở về' : 'rước'} trong buổi DAT ngày ${dmy(d.date)}. Giờ kết thúc buổi đã được trả về như cũ.`, `pickup-x-${id}-${Date.now()}`).catch(() => false);
  }

  /* ===================================================================== lịch, danh sách ===================================================================== */

  /** Buổi DAT có sẵn (đã có thầy) trong khoảng ngày, chưa điểm danh và chưa bắt đầu. `withNoVehicle`: lấy cả buổi chưa gắn xe (để hiện nhãn "Thiếu xe"). */
  private async datBetween(from: string, to: string, db: any = this.prisma, withNoVehicle = false) {
    const now = nowVN();
    const rows = await db.session.findMany({
      where: { date: { gte: dateToDb(from), lte: dateToDb(to) }, type: 'Thực hành', category: DAT, teacherId: { not: null }, ...(withNoVehicle ? {} : { vehicleId: { not: null } }), attendance: { none: {} } },
      include: { teacher: { select: { fullName: true } }, vehicle: { select: { plateNumber: true, name: true } }, participants: { where: { kind: 'participant' }, include: { student: { select: { fullName: true } } } }, student: { select: { fullName: true } }, pickups: { include: { student: { select: { province: true } } }, orderBy: { id: 'asc' } } },
      orderBy: [{ date: 'asc' }, { startTime: 'asc' }],
    });
    return rows.filter((r: any) => dbToDate(r.date) > now.date || toMinutes(r.startTime) > now.minutes);
  }
  /** Học viên đang chạy DAT trong buổi (người lái chính + học viên tham gia). */
  private driversOf(d: any): number[] { return [...new Set<number>([...(d.studentId ? [d.studentId] : []), ...(d.participants ?? []).map((p: any) => p.studentId)].filter((x) => x > 0))]; }
  /** Ngày đầu của lịch: hôm nay, hoặc PICKUP_LOOKBACK_DAYS - 1 ngày trước ngày học nếu ngày học còn xa. */
  private windowFrom(learnDate: string): string {
    const today = nowVN().date, from = addDays(learnDate, -(PICKUP_LOOKBACK_DAYS - 1));
    return from > today ? from : today;
  }
  /** Ngày của buổi DAT chở về: ngày học, hoặc hôm sau nếu học viên chọn về hôm sau. */
  private returnDate(r: { learnDate: string; veHomSau?: boolean }) { return r.veHomSau ? addDays(r.learnDate, 1) : r.learnDate; }

  /** Giờ bắt đầu / kết thúc buổi học được rước tới (thi: không có giờ cụ thể). */
  private async learnOf(req: { kind: string; sourceId: number }): Promise<{ start: string | null; end: string | null }> {
    if (req.kind !== 'san_tho' && req.kind !== 'cam_ung') return { start: null, end: null };
    const s = await this.prisma.session.findUnique({ where: { id: req.sourceId }, select: { startTime: true, endTime: true } });
    return { start: s?.startTime ?? null, end: s?.endTime ?? null };
  }

  /**
   * Thông tin rước gắn vào các buổi để hiện thẳng trên lịch: buổi DAT – danh sách người thầy phải rước / chở về; buổi sân thô / cảm ứng – học viên tỉnh,
   * đã ghép buổi DAT nào (hoặc còn chờ). Học viên chỉ thấy thông tin rước của chính mình.
   */
  async infoFor(u: AuthUser, rows: any[]): Promise<Map<number, { pickups: any[]; source: any[] }>> {
    const out = new Map<number, { pickups: any[]; source: any[] }>(), slot = (id: number) => { let x = out.get(id); if (!x) { x = { pickups: [], source: [] }; out.set(id, x); } return x; };
    const ids = rows.map((r) => r.id as number), me = isStudent(u) ? u.entityId : 0;
    if (!ids.length) return out;
    const kindOf = new Map<number, PickupKind | null>(rows.map((r) => [r.id, r.type === 'Thực hành' || r.type === 'Mô phỏng' ? pickupKindOfSession({ type: r.type, category: r.category }) : null]));
    const reqs = await this.prisma.pickupRequest.findMany({ where: { OR: [{ datSessionId: { in: ids } }, { sourceId: { in: ids }, kind: { in: ['san_tho', 'cam_ung'] } }] }, include: { student: { select: { fullName: true, phone: true, address: true, province: true } }, datSession: { include: { teacher: { select: { fullName: true } }, vehicle: { select: { plateNumber: true, name: true } }, pickups: { include: { student: { select: { province: true } } } } } } } });
    const timeOf = new Map<number, ReturnType<ReturnType<typeof legTimes>['get']>>();
    for (const r of reqs) if (r.datSession && !timeOf.has(r.id)) { const t = legTimes(r.datSession); for (const [k, v] of t) timeOf.set(k, v); }
    const srcIds = [...new Set(reqs.filter((r) => r.kind === 'san_tho' || r.kind === 'cam_ung').map((r) => r.sourceId))];
    const learnOf = new Map((srcIds.length ? await this.prisma.session.findMany({ where: { id: { in: srcIds } }, select: { id: true, startTime: true } }) : []).map((x) => [x.id, x.startTime]));
    const have = new Set<string>();
    for (const r of reqs) {
      if (me && r.studentId !== me) continue;
      const ds = r.datSession, t = timeOf.get(r.id), chieu = chieuOf(r.chieu), meta = metaOf(r.meta);
      if (chieu === 've' && !ds && !(r.datSessionId && ids.includes(r.datSessionId))) { if (ids.includes(r.sourceId)) have.add(r.sourceId + ':' + r.studentId); continue; }   // chặng về chưa ghép: không hiện thêm dòng trên lịch
      const item = { id: r.id, studentId: r.studentId, name: r.student.fullName, phone: r.student.phone ?? '', address: r.address ?? r.student.address ?? '', kind: r.kind, kindLabel: PICKUP_KIND_LABEL[r.kind as PickupKind] ?? r.kind, chieu, extra: r.extraMinutes, date: dbToDate(r.date), planned: !!ds, tuLo: !!meta.tuLo,
        ...(t ? { arriveAt: t.gioVe, pickupAt: t.gioDon, dropAt: t.gioTra, learnAt: ds && dbToDate(ds.date) === dbToDate(r.date) && chieu === 'di' ? learnOf.get(r.sourceId) ?? '' : '' } : { arriveAt: '', pickupAt: '', dropAt: '', learnAt: learnOf.get(r.sourceId) ?? '' }),
        dat: ds ? { sessionId: ds.id, date: dbToDate(ds.date), start: ds.startTime, end: ds.endTime, teacherName: ds.teacher?.fullName ?? '', plate: isStudent(u) ? ds.vehicle?.plateNumber ?? '' : xeLabel(ds.vehicle) } : null };
      if (r.datSessionId && ids.includes(r.datSessionId) && !me) slot(r.datSessionId).pickups.push(item);
      if (ids.includes(r.sourceId) && (r.kind === 'san_tho' || r.kind === 'cam_ung')) { slot(r.sourceId).source.push(item); have.add(r.sourceId + ':' + r.studentId); }
    }
    // học viên ở tỉnh có buổi sân thô / cảm ứng nhưng chưa có yêu cầu rước: vẫn báo "cần rước, đang chờ xếp"
    const need = rows.filter((r) => kindOf.get(r.id)), sids = [...new Set<number>(need.flatMap((r) => [...(r.studentId ? [r.studentId] : []), ...(r.participants ?? []).filter((p: any) => p.kind === 'participant').map((p: any) => p.studentId)]))].filter((id) => !me || id === me);
    if (need.length && sids.length) {
      const st = new Map((await this.prisma.student.findMany({ where: { id: { in: sids } }, select: { id: true, fullName: true, phone: true, address: true, province: true, data: true } })).map((x) => [x.id, x]));
      for (const r of need) for (const id of new Set<number>([...(r.studentId ? [r.studentId] : []), ...(r.participants ?? []).filter((p: any) => p.kind === 'participant').map((p: any) => p.studentId)])) {
        const x = st.get(id); if (!x || !needsPickup(x.province) || noPickup(x.data) || have.has(r.id + ':' + id) || (me && id !== me)) continue;
        slot(r.id).source.push({ id: 0, studentId: id, name: x.fullName, phone: x.phone ?? '', address: x.address ?? '', kind: kindOf.get(r.id), kindLabel: PICKUP_KIND_LABEL[kindOf.get(r.id) as PickupKind] ?? '', chieu: 'di', extra: 0, date: dbToDate(r.date), planned: false, tuLo: false, dat: null });
      }
    }
    return out;
  }

  async list(u: AuthUser, q: { mine?: string } = {}) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    await this.refresh();
    const today = nowVN().date;
    const rows = await this.prisma.pickupRequest.findMany({
      where: { date: { gte: dateToDb(today) }, ...(q.mine === '1' ? { student: { ownerId: u.entityId } } : {}) },
      orderBy: [{ date: 'asc' }, { sourceId: 'asc' }, { chieu: 'asc' }, { id: 'asc' }],
      include: { student: { select: { fullName: true, phone: true, address: true, province: true, class: { select: { name: true } } } }, datSession: { include: { teacher: { select: { fullName: true } }, vehicle: { select: { plateNumber: true, name: true } }, participants: { where: { kind: 'participant' }, select: { studentId: true } } } } },
    });
    // Mỗi chặng chờ ghép: đề xuất buổi DAT tốt nhất (bước a trước b), số buổi DAT có xe và thiếu xe.
    const propose = new Map<number, { best: Candidate | null; withVehicle: number; noVehicle: number }>();
    for (const r of rows.filter((x) => !x.datSessionId && !metaOf(x.meta).tuLo)) {
      const c = await this.candidates(u, r.id).catch(() => null);
      const items: Candidate[] = c?.items ?? [];
      propose.set(r.id, { best: items.find((x) => x.ok && !x.kmShort) ?? items.find((x) => x.ok) ?? null, withVehicle: items.filter((x) => !x.noVehicle && x.mode).length, noVehicle: items.filter((x) => x.noVehicle).length });
    }
    const slotCache = new Map<string, any[]>();
    const items = [];
    for (const r of rows) {
      const date = dbToDate(r.date), planned = !!r.datSessionId, ds = r.datSession, meta = metaOf(r.meta), chieu = chieuOf(r.chieu);
      let teacherOff = false;
      if (planned && ds?.teacherId) {
        const k = `${ds.teacherId}|${dbToDate(ds.date)}`;
        if (!slotCache.has(k)) slotCache.set(k, await this.sessions.slotsOf(this.prisma, ds.teacherId, dbToDate(ds.date)));
        teacherOff = availabilityErrors(slotCache.get(k)!, dbToDate(ds.date), ds.startTime, ds.endTime).length > 0;
      }
      const invalidOwn = planned && !!ds && ((ds.studentId ?? 0) === r.studentId || ds.participants.some((p) => p.studentId === r.studentId));
      const p = propose.get(r.id), b = p?.best ?? null, hocHomSau = chieu === 've' && !planned && !meta.tuLo ? await this.nextDayLesson(r.studentId, date) : '';
      items.push({
        id: r.id, studentId: r.studentId, name: r.student.fullName, phone: r.student.phone ?? '', province: r.student.province ?? '', className: r.student.class?.name ?? '', chieu, code: pickupCode(r.id),
        address: r.address ?? r.student.address ?? '', kind: r.kind, kindLabel: PICKUP_KIND_LABEL[r.kind as PickupKind] ?? r.kind, label: r.label, date, daysLeft: Math.round((Date.parse(date) - Date.parse(today)) / 86_400_000),
        planned, extraMinutes: r.extraMinutes, noDat: !planned && !meta.tuLo && !b, noVehicleDat: planned ? 0 : p?.noVehicle ?? 0,
        proposal: b ? { sessionId: b.sessionId, date: b.date, sameDay: b.sameDay, daysBefore: b.daysBefore, start: b.start, end: b.end, newEnd: b.newEnd, extra: b.extra, pickupAt: b.pickupAt, arriveAt: b.arriveAt, dropAt: b.dropAt, learnAt: b.learnAt, teacherName: b.teacherName, plate: b.xe, students: b.students, mode: b.mode, destination: b.destination, night: b.night, kmShort: b.kmShort } : null,
        dat: ds ? { sessionId: ds.id, date: dbToDate(ds.date), start: ds.startTime, end: ds.endTime, teacherName: ds.teacher?.fullName ?? '', plate: xeLabel(ds.vehicle), destination: ds.destination ?? '' } : null,
        broken: planned && !!ds && chieu === 'di' && dbToDate(ds.date) > date,   // buổi DAT bị dời sang SAU ngày học của học viên → cần xếp lại
        teacherOff, invalidOwn, tuLo: !!meta.tuLo, veHomSau: !!meta.veHomSau, daNhan: meta.daNhan ?? '', xinDoi: meta.xinDoi ?? null, canGhepLai: meta.canGhepLai ?? '', hoiVeSau: meta.hoiVeSauAt ?? '', hocHomSau,
      });
    }
    const act = items.filter((i) => !i.tuLo);
    return {
      items, pending: act.filter((i) => !i.planned && i.chieu === 'di').length, pendingReturn: act.filter((i) => !i.planned && i.chieu === 've').length,
      noDat: act.filter((i) => i.noDat && i.chieu === 'di').length, broken: items.filter((i) => i.broken).length, teacherOff: items.filter((i) => i.teacherOff).length, invalidOwn: items.filter((i) => i.invalidOwn).length,
      regroup: act.filter((i) => i.canGhepLai && !i.planned).length, xinDoi: items.filter((i) => i.xinDoi).length,
    };
  }

  /* ===================================================================== đánh giá buổi DAT cho một chặng ===================================================================== */

  /** Buổi học của học viên vào ngày hôm sau (cảm ứng, sân thô, sa hình, thi, lý thuyết trực tiếp…): gợi ý cho học viên ở lại, về hôm sau. '' = không có. */
  async nextDayLesson(studentId: number, date: string): Promise<string> {
    const d = addDays(date, 1), st = await this.prisma.student.findUnique({ where: { id: studentId }, select: { classId: true } });
    const rows = await this.prisma.session.findMany({ where: { date: dateToDb(d), OR: [{ studentId }, { participants: { some: { studentId, kind: { in: ['participant', 'guest'] } } } }, ...(st?.classId ? [{ classId: st.classId, studentId: null, participants: { none: { kind: 'participant' } } }] : [])], NOT: { participants: { some: { studentId, kind: 'excluded' } } } }, orderBy: { startTime: 'asc' }, select: { type: true, category: true, startTime: true, data: true } });
    const s = rows.find((x) => !(x.type === 'Lý thuyết' && String((x.data as any)?.mode ?? '') === 'online'));   // lý thuyết online học ở nhà: không cần ở lại
    if (s) return `${s.type === 'Lý thuyết' ? 'Lý thuyết' : s.type === 'Mô phỏng' ? 'Cảm ứng' : s.category === 'san_tho' ? 'Sân thô' : s.category === 'sa_hinh' ? 'Sa hình' : s.category === 'duong_truong' ? 'DAT' : s.type} ${s.startTime}`;
    const exIds = (await this.prisma.examSession.findMany({ where: { examDate: dateToDb(d) }, select: { id: true } })).map((e) => e.id);
    const ex = exIds.length ? (await this.prisma.examResult.findMany({ where: { studentId, examSessionId: { in: exIds } }, select: { overallResult: true } })).some((x) => !String(x.overallResult ?? '').trim()) : false;
    return ex ? 'Thi' : '';
  }
  /** Lý do thầy / xe không rảnh trong khung [start, end] của một ngày (kiểm tra trước khi xếp DAT mới kèm ghép). */
  async windowErrors(teacherId: number, vehicleId: number | null, date: string, start: string, end: string, excludeId = 0): Promise<string[]> {
    const s = toMinutes(start), e = toMinutes(end), out: string[] = [];
    for (const x of await this.sessions.dayRows(this.prisma, date, excludeId)) {
      if (!overlaps(s, e, toMinutes(x.start), toMinutes(x.end))) continue;
      if (x.teacherId === teacherId) out.push(`Thầy trùng lịch tại ${x.label}.`);
      if (vehicleId && x.vehicleId === vehicleId) out.push(`Xe trùng lịch tại ${x.label}.`);
    }
    out.push(...availabilityErrors(await this.sessions.slotsOf(this.prisma, teacherId, date), date, start, end));
    return [...new Set(out)];
  }
  /** Km DAT còn thiếu và giờ ban đêm còn thiếu của từng học viên (cache theo lần gọi). */
  async needOf(cache: Map<number, { km: number; night: number }>, studentId: number) {
    if (!cache.has(studentId)) {
      const items = (await this.progress.forStudent(studentId).catch(() => null))?.items ?? [], needs = practiceNeeds(items);
      const tracked = items.some((p: any) => p.row?.loai === 'duong_truong' && p.tracked);   // chưa theo dõi km (chưa có chương trình) → không coi là gần đủ km
      cache.set(studentId, { km: tracked ? needs.find((n) => n.loai === 'duong_truong')?.km ?? 0 : Number.POSITIVE_INFINITY, night: needs.find((n) => n.loai === 'ban_dem')?.hours ?? 0 });
    }
    return cache.get(studentId)!;
  }
  /** Km khứ hồi ước tính tới tỉnh (40 km/giờ). */
  routeKm(province: unknown) { return Math.round((oneWayMinutes(province) / 60) * DAT_KM_PER_HOUR * 2); }

  /**
   * Đánh giá mọi buổi DAT có thể chở một chặng: bước a (điểm đến = tỉnh) / b (tuyến mở), lý do không được, cảnh báo (học viên DAT gần đủ km).
   * Chặng đi: buổi DAT từ windowFrom tới ngày học, phải về tới trung tâm trước giờ học ≥ 15 phút nếu cùng ngày.
   * Chặng về: buổi DAT đúng ngày học (hoặc hôm sau), xuất phát không sớm hơn giờ học xong; ưu tiên DAT tối khi học viên DAT còn thiếu giờ đêm.
   */
  async evaluate(r: ReqLike, o: { extra?: number | null; cache?: EvalCache } = {}): Promise<Candidate[]> {
    if (r.chieu === 've' && r.kind === 'thi') return [];
    const c = o.cache ?? newEvalCache(), range = async (from: string, to: string) => { const k = `${from}|${to}`; if (!c.dats.has(k)) c.dats.set(k, await this.datBetween(from, to, this.prisma, true)); return c.dats.get(k)!; };
    const dats = r.chieu === 've' ? await range(this.returnDate(r), this.returnDate(r)) : r.learnDate < this.windowFrom(r.learnDate) ? [] : await range(this.windowFrom(r.learnDate), r.learnDate);
    const dayCache = c.day, slotCache = c.slot, needs = c.needs, items: Candidate[] = [];
    const routeKm = this.routeKm(r.province);
    for (const d of dats) {
      const reasons: string[] = [], warnings: string[] = []; let sheetBan = false;
      const others = (d.pickups as any[]).filter((p) => p.id !== r.id);
      const effDest = String(d.destination ?? '').trim() || String(others[0]?.student?.province ?? '').trim();
      const mode: Candidate['mode'] = !effDest ? 'b' : sameProvince(effDest, r.province) ? 'a' : null;
      const noVehicle = !d.vehicleId, dDate = dbToDate(d.date), sameDay = dDate === r.learnDate;
      if (!mode) reasons.push(`Buổi DAT đi tuyến ${effDest}.`);
      if (noVehicle) reasons.push(NO_VEHICLE_REASON);
      reasons.push(...pairingErrors({ studentId: r.studentId, province: r.province, driverIds: this.driversOf(d), others: others.map((x) => ({ studentId: x.studentId, province: x.student?.province })) }));
      const sameLeg = others.some((x) => chieuOf(x.chieu) === r.chieu && sameProvince(x.student?.province, r.province));
      const extra = o.extra ?? suggestExtra(r.province, sameLeg);
      const newEnd = shiftEnd(d.startTime, d.endTime, extra);
      const sim = newEnd ? legTimes({ endTime: newEnd, pickups: [...others.map((x) => ({ id: x.id, chieu: x.chieu, extraMinutes: x.extraMinutes, student: { province: x.student?.province ?? null } })), { id: SIM_ID, chieu: r.chieu, extraMinutes: extra, student: { province: r.province } }] }).get(SIM_ID) ?? null : null;
      if (!newEnd) reasons.push('Kéo dài sẽ vượt 23:59.');
      else if (!noVehicle) {
        if (r.chieu === 'di' && sameDay && r.learnStart && sim && toMinutes(sim.gioVe) + ARRIVE_BUFFER > toMinutes(r.learnStart)) reasons.push(`Học viên về tới trung tâm lúc ${sim.gioVe}, quá sát hoặc sau giờ học ${r.learnStart} (cần về trước ít nhất ${ARRIVE_BUFFER} phút).`);
        if (r.chieu === 've' && dDate === r.learnDate && r.learnEnd && sim && toMinutes(sim.gioDon) < toMinutes(r.learnEnd)) reasons.push(`Xe xuất phát lúc ${sim.gioDon}, trước khi học viên học xong (${r.learnEnd}).`);
        const s = toMinutes(d.startTime), e = toMinutes(newEnd);
        if (!dayCache.has(dDate)) dayCache.set(dDate, await this.sessions.dayRows(this.prisma, dDate));
        for (const x of dayCache.get(dDate)!) {
          if (x.id === d.id || !overlaps(s, e, toMinutes(x.start), toMinutes(x.end))) continue;
          if (x.teacherId === d.teacherId) reasons.push(`Thầy trùng lịch tại ${x.label}.`);
          if (d.vehicleId && x.vehicleId === d.vehicleId) reasons.push(`Xe trùng lịch tại ${x.label}.`);
        }
        const sk = `${d.teacherId}|${dDate}`;
        if (!slotCache.has(sk)) slotCache.set(sk, await this.sessions.slotsOf(this.prisma, d.teacherId, dDate));
        reasons.push(...availabilityErrors(slotCache.get(sk)!, dDate, d.startTime, newEnd));
        // Lịch trên Google Sheet: nhân viên chỉ được nhắc; học viên tự chọn qua link thì không được ghép (xem assign onlyA)
        sheetBan = availabilityErrors(sheetBusySlots(d.teacherId, dDate), dDate, d.startTime, newEnd).length > 0 || gocRows(dDate).some((x) => x.vehicleId === d.vehicleId && overlaps(s, e, toMinutes(x.start), toMinutes(x.end)));
        if (sheetBan) warnings.push('Thầy hoặc xe có lịch khác trên Google Sheet trong khung giờ này.');
      }
      const drivers = this.driversOf(d);
      let kmShort = false, nightFit = false;
      for (const sid of drivers) { const n = await this.needOf(needs, sid); if (n.km < routeKm) kmShort = true; if (n.night > 0) nightFit = true; }
      if (mode === 'b' && kmShort && drivers.length) warnings.push(`Học viên DAT gần đủ km (tuyến ${r.province} khoảng ${routeKm} km khứ hồi).`);
      const night = toMinutes(d.startTime) >= NIGHT_FROM;
      const uniq = [...new Set(reasons)];
      items.push({
        sessionId: d.id, date: dDate, sameDay, daysBefore: Math.round((Date.parse(r.learnDate) - Date.parse(dDate)) / 86_400_000), start: d.startTime, end: d.endTime, newEnd: newEnd ?? '', extra,
        pickupAt: sim?.gioDon ?? '', arriveAt: sim?.gioVe ?? '', dropAt: sim?.gioTra ?? '', learnAt: sameDay && r.chieu === 'di' ? r.learnStart ?? '' : '', learnEnd: r.learnEnd ?? '', oneWay: oneWayMinutes(r.province),
        teacherName: d.teacher?.fullName ?? '', plate: d.vehicle?.plateNumber ?? '', xe: xeLabel(d.vehicle), students: [...new Set([d.student?.fullName, ...d.participants.map((p: any) => p.student?.fullName)].filter(Boolean))] as string[], pickups: others.length,
        sameProvince: others.some((x) => sameProvince(x.student?.province, r.province)), noVehicle, mode, destination: String(d.destination ?? '').trim(), night, nightFit: night && nightFit, kmShort: mode === 'b' && kmShort && drivers.length > 0,
        ok: uniq.length === 0, reasons: uniq, warnings, sheetBan,
      });
    }
    const modeRank = (m: Candidate['mode']) => (m === 'a' ? 0 : m === 'b' ? 1 : 2);
    // chặng đi: cùng ngày học trước (a rồi b), rồi các ngày trước ngày học gần nhất; chặng về: a rồi b, ưu tiên DAT tối cho học viên còn thiếu giờ đêm
    items.sort((a, b) => Number(b.ok) - Number(a.ok)
      || (r.chieu === 've' ? modeRank(a.mode) - modeRank(b.mode) || Number(a.kmShort) - Number(b.kmShort) || Number(b.nightFit) - Number(a.nightFit) || a.date.localeCompare(b.date) || a.start.localeCompare(b.start)
        : Number(b.sameDay) - Number(a.sameDay) || modeRank(a.mode) - modeRank(b.mode) || Number(a.kmShort) - Number(b.kmShort) || Number(b.sameProvince) - Number(a.sameProvince) || b.date.localeCompare(a.date) || a.start.localeCompare(b.start)));
    return items;
  }

  /** Yêu cầu rước → ReqLike. */
  async reqLike(id: number): Promise<{ req: any; like: ReqLike }> {
    const req = await this.prisma.pickupRequest.findUnique({ where: { id }, include: { student: { select: { fullName: true, phone: true, address: true, province: true } } } });
    if (!req) throw new NotFoundException('Không tìm thấy yêu cầu rước.');
    const l = await this.learnOf(req);
    return { req, like: { id: req.id, studentId: req.studentId, province: req.student.province ?? '', kind: req.kind as PickupKind, chieu: chieuOf(req.chieu), learnDate: dbToDate(req.date), learnStart: l.start, learnEnd: l.end, veHomSau: !!metaOf(req.meta).veHomSau } };
  }

  /** Các buổi DAT có thể ghép cho một chặng, kèm lý do nếu không ghép được. */
  async candidates(u: AuthUser, id: number, extraIn?: unknown) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const { req, like } = await this.reqLike(id);
    const explicit = extraIn === undefined || extraIn === '' ? null : normExtra(extraIn);
    const items = await this.evaluate(like, { extra: explicit });
    const meta = metaOf(req.meta);
    return {
      request: { id: req.id, code: pickupCode(req.id), name: req.student.fullName, phone: req.student.phone ?? '', province: req.student.province ?? '', kindLabel: PICKUP_KIND_LABEL[req.kind as PickupKind] ?? req.kind, label: req.label, date: like.learnDate, chieu: like.chieu,
        address: req.address ?? req.student.address ?? '', planned: !!req.datSessionId, learnStart: like.learnStart ?? '', learnEnd: like.learnEnd ?? '', veHomSau: !!meta.veHomSau, returnDate: like.chieu === 've' ? this.returnDate(like) : '' },
      extra: explicit, lookbackDays: PICKUP_LOOKBACK_DAYS, from: like.chieu === 've' ? this.returnDate(like) : this.windowFrom(like.learnDate), items,
    };
  }

  /* ===================================================================== ghép / gỡ ===================================================================== */

  private async notifyStudent(id: number) {
    const x = (await pickupRideInfos(this.prisma, { id }))[0];
    if (!x) return;
    const m = x.chieu === 've'
      ? studentReturnMessage({ kind: x.kind, date: x.ngayDon, teacherName: x.giaoVien, address: x.diaChi, departAt: x.gioDon, dropAt: x.gioTra, plate: x.xe })
      : studentPickupMessage({ kind: x.kind, date: x.ngayHoc, teacherName: x.giaoVien, address: x.diaChi, extra: 0, start: '', pickupAt: x.gioDon, learnAt: x.ngayDon === x.ngayHoc ? (await this.learnOf({ kind: x.kind, sourceId: x.sourceId })).start ?? undefined : undefined, datDate: x.ngayDon });
    await this.notify.send('hoc_vien', x.studentId, 'schedule', m.title, m.message, `pickup-s-${x.studentId}-${x.datSessionId}-${createHash('md5').update(m.message).digest('hex').slice(0, 10)}`).catch(() => false);
  }
  /** Tin gộp cho thầy: toàn bộ học viên cần rước / chở về trong buổi DAT. */
  async notifyTeacher(dsId: number) {
    const ds = await this.prisma.session.findUnique({ where: { id: dsId }, include: { pickups: { include: { student: { select: { fullName: true, phone: true, province: true } } }, orderBy: { id: 'asc' } } } });
    if (!ds?.teacherId || !ds.pickups.length) return;
    const times = legTimes(ds);
    const srcIds = ds.pickups.filter((p) => p.kind === 'san_tho' || p.kind === 'cam_ung').map((p) => p.sourceId);
    const learnOf = new Map((srcIds.length ? await this.prisma.session.findMany({ where: { id: { in: srcIds } }, select: { id: true, startTime: true } }) : []).map((x) => [x.id, x.startTime]));
    const lines: PickupLine[] = [...ds.pickups].sort((a, b) => Number(chieuOf(a.chieu) === 've') - Number(chieuOf(b.chieu) === 've') || a.id - b.id).map((p) => {
      const early = dbToDate(p.date) !== dbToDate(ds.date), t = times.get(p.id)!, ve = chieuOf(p.chieu) === 've';
      return { studentName: p.student.fullName, kind: p.kind as PickupKind, address: p.address ?? '', phone: p.student.phone ?? '', pickupAt: t.gioDon, learnAt: ve || early ? '' : learnOf.get(p.sourceId) ?? '', learnDate: !ve && early ? dbToDate(p.date) : undefined, chieu: ve ? 've' : 'di', dropAt: t.gioTra };
    });
    const m = teacherPickupMessage(dbToDate(ds.date), ds.startTime, ds.endTime, lines);
    const msg = ds.destination ? `${m.message}\nTuyến: ${ds.destination}.` : m.message;
    await this.notify.send('giao_vien', ds.teacherId, 'schedule', m.title, msg, `pickup-t-${dsId}-${createHash('md5').update(msg).digest('hex').slice(0, 10)}`).catch(() => false);
  }

  /**
   * Ghép một chặng vào một buổi DAT có sẵn: kéo dài giờ thầy bận, báo học viên và thầy. Buổi DAT tuyến mở (bước b): đặt điểm đến = tỉnh của học viên
   * và báo học viên DAT tuyến mới (giờ học của họ không đổi).
   */
  async assign(u: AuthUser, id: number, b: Record<string, any>, opts: { quiet?: boolean; onlyA?: boolean } = {}) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const explicit = b?.extraMinutes === undefined || b?.extraMinutes === '' || b?.extraMinutes === null ? null : normExtra(b.extraMinutes), dsId = Number(b?.datSessionId) || 0, bad = explicit === null ? null : extraError(explicit);
    if (bad) throw new BadRequestException(bad);
    if (!dsId) throw new BadRequestException('Hãy chọn buổi DAT để ghép.');
    const { req, like } = await this.reqLike(id);
    if (req.datSessionId) throw new BadRequestException('Yêu cầu này đã được ghép vào một buổi DAT. Hãy gỡ trước khi ghép lại.');
    if (metaOf(req.meta).tuLo) throw new BadRequestException(like.chieu === 've' ? 'Học viên đã báo tự về.' : 'Học viên đã báo tự đi, không cần rước.');
    if (like.chieu === 've' && like.kind === 'thi') throw new BadRequestException('Chặng về chưa áp dụng cho buổi thi.');
    const address = String(b?.address ?? '').replace(/\s+/g, ' ').trim().slice(0, 500) || req.address || req.student.address || '';
    if (!address) throw new BadRequestException(`Cần nhập ${like.chieu === 've' ? 'điểm trả' : 'điểm đón'} (địa chỉ) của học viên để báo cho thầy.`);
    if (!(await freshGoc(20_000)) && opts.onlyA) throw new BadRequestException(CAU_CHUA_DOI_CHIEU);
    const before = await this.prisma.session.findUnique({ where: { id: dsId } });
    const out = await this.sessions.withLock(async (tx) => {
      const cand = (await this.evaluate(like, { extra: explicit })).find((c) => c.sessionId === dsId);
      if (!cand) throw new BadRequestException(like.chieu === 've'
        ? 'Chặng về chỉ ghép được vào buổi DAT đúng ngày học (hoặc hôm sau nếu học viên chọn về hôm sau), đã có thầy và xe, chưa điểm danh và chưa bắt đầu.'
        : `Chỉ ghép được vào buổi DAT có sẵn từ hôm nay đến ngày học của học viên (tối đa ${PICKUP_LOOKBACK_DAYS} ngày trước), đã có thầy và xe, chưa điểm danh và chưa bắt đầu.`);
      if (!cand.ok) throw new BadRequestException(cand.reasons.join(' '));
      if (opts.onlyA && cand.sheetBan) throw new BadRequestException('Buổi này đã hết chỗ. Bạn chọn buổi khác nhé.');
      if (opts.onlyA && cand.mode !== 'a') throw new BadRequestException('Buổi DAT chưa chốt tuyến: cần nhân viên đặt tuyến.');
      const ds = await tx.session.findUnique({ where: { id: dsId } });
      const setRoute = cand.mode === 'b' && !String(ds.destination ?? '').trim();
      await tx.session.update({ where: { id: dsId }, data: { endTime: cand.newEnd, ...(setRoute ? { destination: String(like.province).trim().slice(0, 100), destinationSrc: 'tay' } : {}) } });
      const meta = metaOf(req.meta); delete meta.canGhepLai; delete meta.daNhan; delete meta.xinDoi;
      await tx.pickupRequest.update({ where: { id }, data: { datSessionId: dsId, extraMinutes: cand.extra, address, meta: meta as any } });
      return { cand, setRoute };
    });
    await this.audit.log(u, 'update', 'xep-ruoc', id, `Ghép ${like.chieu === 've' ? 'chở về' : 'rước'} ${req.student.fullName} vào buổi DAT #${dsId} (+${out.cand.extra} phút)${out.setRoute ? `, đặt tuyến ${like.province}` : ''}`);
    const info = await this.saveSnap(id, req.label);
    if (info) emitRuoc({ hanhDong: 'da_xep', info });   // W1 báo học viên (nếu bật loại tin ghép rước)
    if (out.setRoute && before) {   // báo học viên DAT tuyến mới (giờ học không đổi)
      const after = await this.prisma.session.findUnique({ where: { id: dsId }, include: { participants: { where: { kind: 'participant' }, select: { studentId: true } } } });
      const drivers = after ? this.driversOf(after) : [];
      if (after && drivers.length) emitLich({ suKien: 'doi', studentIds: drivers, nguon: 'nhan_vien', cu: { ...sessSnap(before), diemDen: '' }, moi: { ...sessSnap(after), diemDen: after.destination ?? '' }, lyDo: 'doi_tuyen' });
      for (const sid of drivers) await this.notify.send('hoc_vien', sid, 'schedule', 'Tuyến buổi DAT', `Buổi DAT ${dmy(dbToDate(after!.date))} ${after!.startTime} sẽ chạy tuyến ${after!.destination}. Giờ học của bạn không đổi.`, `dat-route-${dsId}-${sid}-${after!.destination}`).catch(() => false);
    }
    await this.syncDat(dsId, false);
    if (!opts.quiet) { await this.notifyStudent(id); await this.notifyTeacher(dsId); }
    return { message: `Đã ghép ${like.chieu === 've' ? 'chở về' : 'rước'} ${req.student.fullName} vào buổi DAT${out.setRoute ? `, đặt tuyến ${like.province}` : ''}, giờ thầy bận tới ${out.cand.newEnd}.${opts.quiet ? '' : ' Đã báo học viên và thầy.'}`,
      kind: like.kind, chieu: like.chieu, date: like.learnDate, datDate: out.cand.date, address, studentId: req.studentId, name: req.student.fullName, dsId, newEnd: out.cand.newEnd, extra: out.cand.extra, pickupAt: out.cand.pickupAt, learnAt: out.cand.learnAt, dropAt: out.cand.dropAt, setRoute: out.setRoute };
  }

  /**
   * Nhân viên bấm "Ghép rước tự động" / "Chạy tự động": ghép CHẶNG ĐI có điểm đón vào buổi DAT đúng tuyến (a) hoặc tuyến mở mà học viên DAT còn đủ km (b, đặt tuyến luôn).
   * KHÔNG báo riêng: trả về các dòng để gộp vào một tin cho học viên; thầy nhận một tin gộp cho mỗi buổi DAT. Chặng về và bước c: nhân viên tự bấm từng chuyến.
   */
  async autoAssign(u: AuthUser, studentIds: number[], extra?: number): Promise<{ lines: Map<number, string[]>; assigned: number; pending: number }> {
    const lines = new Map<number, string[]>(); let assigned = 0, pending = 0;
    const ids = [...new Set(studentIds.filter((x) => x > 0))];
    if (!ids.length) return { lines, assigned, pending };
    await this.refresh();
    const reqs = await this.prisma.pickupRequest.findMany({ where: { studentId: { in: ids }, chieu: 'di', datSessionId: null, date: { gte: dateToDb(nowVN().date) } }, include: { student: { select: { address: true } } }, orderBy: [{ date: 'asc' }, { id: 'asc' }] });
    const dsIds = new Set<number>();
    for (const r of reqs) {
      if (metaOf(r.meta).tuLo) continue;
      const address = (r.address || r.student.address || '').trim();
      if (!address) { pending++; continue; }
      try {
        // nhân viên bấm (ghép tự động / chạy tự động): buổi đã đúng tuyến, hoặc tuyến mở khi học viên DAT còn đủ km (đặt tuyến luôn)
        const pick = (await this.candidates(u, r.id, extra)).items.find((c) => c.ok && !c.sheetBan && (c.mode === 'a' || (c.mode === 'b' && !c.kmShort)));
        if (!pick) { pending++; continue; }
        const out: any = await this.assign(u, r.id, { datSessionId: pick.sessionId, extraMinutes: pick.extra, address }, { quiet: true });
        assigned++; dsIds.add(out.dsId);
        lines.set(r.studentId, [...(lines.get(r.studentId) ?? []), `• Rước đi ${PICKUP_KIND_LABEL[out.kind as PickupKind].toLowerCase()} ngày ${dmy(out.date)}${out.datDate !== out.date ? ` (thầy đón trước, ngày ${dmy(out.datDate)})` : ''} · điểm đón: ${address}${out.pickupAt ? ` · dự kiến đón khoảng ${out.pickupAt}${out.learnAt ? `, học ${out.learnAt}` : ''}` : ''}`]);
      } catch { pending++; }
    }
    for (const dsId of dsIds) await this.notifyTeacher(dsId);
    return { lines, assigned, pending };
  }

  /** "Ghép rước tự động" cho mọi học viên tỉnh (nhân viên bấm): chặng đi, bước a hoặc b. */
  async assignAll(u: AuthUser) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    await this.refresh();
    const pending = await this.prisma.pickupRequest.findMany({ where: { chieu: 'di', datSessionId: null, date: { gte: dateToDb(nowVN().date) } }, select: { studentId: true } });
    const r = await this.autoAssign(u, [...new Set(pending.map((x) => x.studentId))]);
    for (const [sid, ls] of r.lines) {
      const msg = ['Trung tâm sẽ rước bạn:', ...ls, 'Vui lòng giữ điện thoại, thầy sẽ liên hệ khi đến.'].join('\n');
      await this.notify.send('hoc_vien', sid, 'schedule', 'Lịch rước học viên', msg, `pickup-all-${sid}-${createHash('md5').update(msg).digest('hex').slice(0, 10)}`).catch(() => false);
    }
    if (r.assigned) await this.audit.log(u, 'update', 'xep-ruoc', 0, `Ghép rước tự động ${r.assigned} lượt`);
    return { assigned: r.assigned, pending: r.pending, message: r.assigned || r.pending ? `Đã ghép rước ${r.assigned} lượt, đã báo học viên và thầy.${r.pending ? ` Còn ${r.pending} yêu cầu cần xử lý tay (thiếu điểm đón, chưa có buổi DAT đúng tuyến, hoặc cần đặt tuyến / xếp DAT mới).` : ''}` : 'Không có yêu cầu rước nào chờ ghép.' };
  }

  /** Nhân viên gỡ ghép: trả lại giờ kết thúc của buổi DAT, báo học viên (W1 da_huy ngay) và thầy. */
  async cancel(u: AuthUser, id: number) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const req = await this.prisma.pickupRequest.findUnique({ where: { id }, include: { student: { select: { fullName: true } }, datSession: { include: { attendance: { select: { id: true } } } } } });
    if (!req) throw new NotFoundException('Không tìm thấy yêu cầu rước.');
    if (!req.datSessionId || !req.datSession) throw new BadRequestException('Yêu cầu này chưa được ghép vào buổi DAT nào.');
    if (req.datSession.attendance.length) throw new BadRequestException('Buổi DAT đã điểm danh, không gỡ được.');
    const dsId = req.datSessionId, info = (await pickupRideInfos(this.prisma, { id }))[0];
    await this.sessions.withLock(async (tx) => {
      const r = await tx.pickupRequest.findUnique({ where: { id }, include: { datSession: true } });
      if (!r?.datSession) return;
      const back = shiftEnd(r.datSession.startTime, r.datSession.endTime, -r.extraMinutes);
      if (back) await tx.session.update({ where: { id: r.datSession.id }, data: { endTime: back } });
      const meta = metaOf(r.meta); delete meta.daNhan; delete meta.xinDoi;
      await tx.pickupRequest.update({ where: { id }, data: { datSessionId: null, extraMinutes: 0, ride: null as any, meta: meta as any } });
    });
    await this.audit.log(u, 'update', 'xep-ruoc', id, `Gỡ ${chieuOf(req.chieu) === 've' ? 'chở về' : 'rước'} ${req.student.fullName} khỏi buổi DAT #${dsId}`);
    if (info) emitRuoc({ hanhDong: 'da_huy', info });
    await this.syncDat(dsId, false);   // gỡ một người làm đổi giờ đón của người còn lại
    if (req.datSession.teacherId) await this.notify.send('giao_vien', req.datSession.teacherId, 'schedule', 'Hủy một học viên cần rước', `${req.student.fullName} không còn cần ${chieuOf(req.chieu) === 've' ? 'chở về' : 'rước'} trong buổi DAT ngày ${dmy(dbToDate(req.datSession.date))}. Giờ kết thúc buổi đã được trả về như cũ.`, `pickup-x-${id}-${Date.now()}`).catch(() => false);
    return { message: `Đã gỡ ${chieuOf(req.chieu) === 've' ? 'chở về' : 'rước'} ${req.student.fullName} khỏi buổi DAT.` };
  }

  /* ===================================================================== học viên trả lời (n8n / nhân viên) ===================================================================== */

  /** Học viên tự đi / tự về cho một buổi (chieu: di | ve | ca_hai): gỡ chặng đã ghép (W1 da_huy), không ghép lại. Nhân viên bỏ cờ bằng `undo`. */
  async optOut(studentId: number, kind: PickupKind, sourceId: number, chieu: 'di' | 've' | 'ca_hai', undo = false) {
    await this.refresh();
    const rows = await this.prisma.pickupRequest.findMany({ where: { studentId, kind, sourceId, ...(chieu === 'ca_hai' ? {} : { chieu }) } });
    const done: PickupChieu[] = [];
    for (const r of rows) {
      if (undo) { const m = metaOf(r.meta); delete m.tuLo; await this.prisma.pickupRequest.update({ where: { id: r.id }, data: { meta: m as any } }); done.push(chieuOf(r.chieu)); continue; }
      if (r.datSessionId) { await this.releaseOne(r.id, 'khong_can', { delay: false }); if (r.datSessionId) await this.syncDat(r.datSessionId, true); }
      else { const m = metaOf(r.meta); m.tuLo = true; delete m.canGhepLai; await this.prisma.pickupRequest.update({ where: { id: r.id }, data: { meta: m as any } }); }
      done.push(chieuOf(r.chieu));
    }
    return done;
  }

  /** Học viên chọn về hôm sau / tự về cho chặng về của một buổi. */
  async returnChoice(returnId: number, choice: 've_hom_sau' | 'tu_ve'): Promise<{ ok: boolean; ngayVe: string | null; ly_do?: string }> {
    const r = await this.prisma.pickupRequest.findUnique({ where: { id: returnId } });
    if (!r || chieuOf(r.chieu) !== 've') return { ok: false, ngayVe: null, ly_do: 'Không tìm thấy chặng về của buổi này.' };
    if (r.datSessionId) return { ok: false, ngayVe: null, ly_do: 'Chặng về đã được ghép, không đổi được. Liên hệ trung tâm nếu cần.' };
    const m = metaOf(r.meta);
    if (choice === 'tu_ve') { m.tuLo = true; delete m.veHomSau; } else { m.veHomSau = true; delete m.tuLo; }
    await this.prisma.pickupRequest.update({ where: { id: returnId }, data: { meta: m as any } });
    return { ok: true, ngayVe: choice === 've_hom_sau' ? addDays(dbToDate(r.date), 1) : null };
  }

  /** Học viên trả lời tin xếp rước (R4 với mã XR-…): dong_y | doi_diem_don | doi_gio | khong_di. */
  async studentReply(id: number, studentId: number, traLoi: string, lyDo: string): Promise<{ ok: boolean; trang_thai: string; ma_loi?: string; ly_do?: string }> {
    const r = await this.prisma.pickupRequest.findUnique({ where: { id }, include: { student: { select: { fullName: true, ownerId: true } } } });
    if (!r || r.studentId !== studentId) return { ok: false, trang_thai: '', ma_loi: 'khong_tim_thay', ly_do: 'Không tìm thấy chuyến rước này.' };
    const m = metaOf(r.meta), now = new Date().toISOString();
    if (traLoi === 'khong_di') { await this.optOut(r.studentId, r.kind as PickupKind, r.sourceId, chieuOf(r.chieu)); return { ok: true, trang_thai: chieuOf(r.chieu) === 've' ? 'tu_ve' : 'tu_di' }; }
    if (!r.datSessionId) return { ok: false, trang_thai: 'cho_ghep', ma_loi: 'khong_doi_duoc', ly_do: 'Chuyến rước chưa được xếp.' };
    if (traLoi === 'dong_y') m.daNhan = now;
    else {
      m.xinDoi = { loai: traLoi === 'doi_gio' ? 'gio' : 'diem_don', noiDung: lyDo.slice(0, 300), luc: now };
      if (r.student.ownerId) await this.notify.send('sap_lich', r.student.ownerId, 'schedule', traLoi === 'doi_gio' ? 'Học viên xin đổi giờ đón' : 'Học viên xin đổi điểm đón', `${r.student.fullName} xin đổi ${traLoi === 'doi_gio' ? 'giờ đón' : 'điểm đón'} (${pickupCode(r.id)})${lyDo ? ': ' + lyDo : ''}. Xem trang Chờ xếp rước.`, `xr-xin-doi-${r.id}-${Date.now()}`).catch(() => false);
    }
    await this.prisma.pickupRequest.update({ where: { id }, data: { meta: m as any } });
    return { ok: true, trang_thai: 'da_xep' };
  }

  /** Nhân viên xử lý xong yêu cầu đổi của học viên. */
  async clearRequest(u: AuthUser, id: number) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const r = await this.prisma.pickupRequest.findUnique({ where: { id } }); if (!r) throw new NotFoundException('Không tìm thấy yêu cầu rước.');
    const m = metaOf(r.meta); delete m.xinDoi; delete m.canGhepLai;
    await this.prisma.pickupRequest.update({ where: { id }, data: { meta: m as any } });
    return { message: 'Đã bỏ cờ.' };
  }
  /** Nhân viên đặt / bỏ "tự đi" / "tự về" / "về hôm sau" cho một chặng. */
  async setFlag(u: AuthUser, id: number, b: Record<string, any>) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const r = await this.prisma.pickupRequest.findUnique({ where: { id } }); if (!r) throw new NotFoundException('Không tìm thấy yêu cầu rước.');
    if (b?.tuLo !== undefined) { await this.optOut(r.studentId, r.kind as PickupKind, r.sourceId, chieuOf(r.chieu), !b.tuLo); return { message: b.tuLo ? 'Đã ghi học viên tự lo, không ghép.' : 'Đã bỏ "tự lo".' }; }
    if (b?.veHomSau !== undefined) { if (r.datSessionId) throw new BadRequestException('Gỡ chặng về trước khi đổi ngày về.'); const m = metaOf(r.meta); if (b.veHomSau) m.veHomSau = true; else delete m.veHomSau; await this.prisma.pickupRequest.update({ where: { id }, data: { meta: m as any } }); return { message: b.veHomSau ? 'Chặng về chuyển sang ngày hôm sau.' : 'Chặng về trong ngày học.' }; }
    throw new BadRequestException('Không có thay đổi.');
  }

  /**
   * Câu hỏi "về hôm sau": chặng về của ngày học mai chưa ghép, chưa có buổi DAT nào chở được, chưa hỏi → W1 kieu hoi_ve_sau (mỗi chặng một lần).
   * Gửi từ 16:00 hôm trước; buổi đặt sau mốc đó (hoặc học ngay hôm nay) thì gửi ngay ở lần kiểm tra kế tiếp.
   */
  async askReturnNextDay(onlyStudentId = 0, force = false): Promise<number> {
    const now = nowVN(), tomorrow = addDays(now.date, 1);
    const dates = force || now.minutes >= 16 * 60 ? [now.date, tomorrow] : [now.date];
    const rows = await this.prisma.pickupRequest.findMany({ where: { chieu: 've', datSessionId: null, date: { in: dates.map(dateToDb) }, ...(onlyStudentId ? { studentId: onlyStudentId } : {}) } });
    let sent = 0;
    for (const r of rows) {
      const m = metaOf(r.meta);
      if (m.tuLo || m.veHomSau || m.hoiVeSauAt) continue;
      const { like } = await this.reqLike(r.id);
      if ((await this.evaluate(like)).some((c) => c.ok)) continue;
      m.hoiVeSauAt = new Date().toISOString();
      await this.prisma.pickupRequest.update({ where: { id: r.id }, data: { meta: m as any } });
      const di = await this.prisma.pickupRequest.findFirst({ where: { studentId: r.studentId, kind: r.kind, sourceId: r.sourceId, chieu: 'di' }, select: { id: true, datSessionId: true } });
      emitRuoc({ hanhDong: 'hoi', hoi: { returnId: r.id, diId: di?.datSessionId ? di.id : 0, studentId: r.studentId, kind: r.kind as PickupKind, sourceId: r.sourceId, ngayHoc: like.learnDate, batDau: like.learnStart ?? '', ketThuc: like.learnEnd ?? '', homSauCoHoc: await this.nextDayLesson(r.studentId, like.learnDate) } });
      sent++;
    }
    return sent;
  }
}

@Controller('pickup')
@OfficeOnly()
export class PickupController {
  constructor(private s: PickupService) {}
  @Get('queue') queue(@CurrentUser() u: AuthUser, @Query() q: any) { return this.s.list(u, q); }
  @Get(':id/candidates') candidates(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Query('extra') extra?: string) { return this.s.candidates(u, id, extra); }
  @Post('assign-all') assignAll(@CurrentUser() u: AuthUser) { return this.s.assignAll(u); }
  @Post(':id/assign') assign(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.s.assign(u, id, b); }
  @Post(':id/cancel') cancel(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.cancel(u, id); }
  @Post(':id/flag') flag(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.s.setFlag(u, id, b); }
  @Post(':id/clear') clear(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.clearRequest(u, id); }
}
