/**
 * Rước học viên ở tỉnh khi tập sân thô / cảm ứng / thi.
 * Yêu cầu rước tự sinh từ lịch của học viên có "tỉnh"; người sắp lịch ghép vào một buổi DAT CÓ SẴN từ hôm nay đến ngày học của học viên
 * (kéo dài buổi DAT thêm thời gian đi rước, khóa thầy + xe). Không tạo chuyến riêng, không tự dời buổi DAT đã báo học viên.
 */
import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, NotFoundException, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { createHash } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { NotifyService } from '../common/notify.service';
import { AuditService } from '../common/audit.service';
import { CurrentUser, OfficeOnly } from '../auth/decorators';
import { AuthUser, isOffice, isStudent } from '../auth/access';
import { INACTIVE_STATUSES } from '../common/constants';
import { dateToDb, dbToDate, nowVN, toMinutes } from '../common/time';
import { availabilityErrors } from '../common/rules';
import { NO_VEHICLE_REASON, pairingErrors, sameProvince, noPickup, ARRIVE_BUFFER, PICKUP_KIND_LABEL, oneWayMinutes, pickupTiming, suggestExtra, PickupKind, PickupLine, extraError, needsPickup, normExtra, pickupKindOfSession, shiftEnd, studentPickupMessage, teacherPickupMessage } from '../common/pickup';
import { SessionsService } from './sessions.service';
import { pickupRideInfos } from './pickup-info';
import { emitRuoc } from '../common/ruoc-bus';

const DONE_STATUSES = [...INACTIVE_STATUSES, 'Đã thi đạt', 'Đã cấp GPLX'];
const DAT = 'duong_truong';
/** Số ngày nhìn lại (tính cả ngày học) khi chọn buổi DAT để rước. */
export const PICKUP_LOOKBACK_DAYS = 28;
const overlaps = (a1: number, a2: number, b1: number, b2: number) => a1 < b2 && b1 < a2;

@Injectable()
export class PickupService {
  constructor(private prisma: PrismaService, private notify: NotifyService, private audit: AuditService, private sessions: SessionsService) {}

  /** Đồng bộ yêu cầu rước theo lịch sân thô / cảm ứng / thi sắp tới của học viên ở tỉnh. Buổi bị hủy thì yêu cầu chờ xếp tự biến mất. */
  async sync(): Promise<void> {
    const today = nowVN().date, td = dateToDb(today);
    const students = (await this.prisma.student.findMany({ where: { province: { not: null }, status: { notIn: DONE_STATUSES } }, select: { id: true, classId: true, province: true, data: true } })).filter((s) => needsPickup(s.province) && !noPickup(s.data));
    const ids = students.map((s) => s.id), idSet = new Set(ids), wanted = new Map<string, { studentId: number; kind: PickupKind; sourceId: number; date: string; label: string }>();
    const keyOf = (sid: number, kind: string, src: number) => `${sid}|${kind}|${src}`;
    if (ids.length) {
      const classIds = [...new Set(students.map((s) => s.classId).filter((x): x is number => !!x))];
      const rows = await this.prisma.session.findMany({
        where: { date: { gte: td }, OR: [{ category: 'san_tho' }, { type: 'Mô phỏng', category: { in: ['cam_ung', 'cam_ung_duong_truong'] } }] },
        include: { participants: { where: { kind: 'participant' }, select: { studentId: true } } },
      });
      for (const r of rows) {
        const kind = pickupKindOfSession({ type: r.type, category: r.category });
        if (!kind) continue;
        const members = r.studentId ? [r.studentId] : r.participants.length ? r.participants.map((p) => p.studentId) : r.classId && classIds.includes(r.classId) ? students.filter((s) => s.classId === r.classId).map((s) => s.id) : [];
        for (const sid of members) if (idSet.has(sid)) wanted.set(keyOf(sid, kind, r.id), { studentId: sid, kind, sourceId: r.id, date: dbToDate(r.date), label: `${PICKUP_KIND_LABEL[kind]} ${r.startTime}–${r.endTime}` });
      }
      const results = await this.prisma.examResult.findMany({ where: { studentId: { in: ids } }, select: { studentId: true, examSessionId: true, overallResult: true } });
      const open = results.filter((x) => !String(x.overallResult ?? '').trim());
      const exams = open.length ? await this.prisma.examSession.findMany({ where: { id: { in: [...new Set(open.map((x) => x.examSessionId))] }, examDate: { gte: td } } }) : [];
      const examById = new Map(exams.map((e) => [e.id, e]));
      for (const x of open) { const e = examById.get(x.examSessionId); if (e?.examDate) wanted.set(keyOf(x.studentId, 'thi', e.id), { studentId: x.studentId, kind: 'thi', sourceId: e.id, date: dbToDate(e.examDate), label: `Thi${e.location ? ' · ' + e.location : ''}`.slice(0, 160) }); }
    }
    const existing = await this.prisma.pickupRequest.findMany({ where: { date: { gte: td } } });
    const have = new Set(existing.map((e) => keyOf(e.studentId, e.kind, e.sourceId)));
    const fresh = [...wanted.entries()].filter(([k]) => !have.has(k)).map(([, v]) => ({ studentId: v.studentId, kind: v.kind, sourceId: v.sourceId, date: dateToDb(v.date), label: v.label }));
    if (fresh.length) await this.prisma.pickupRequest.createMany({ data: fresh, skipDuplicates: true });
    for (const e of existing) {
      const w = wanted.get(keyOf(e.studentId, e.kind, e.sourceId));
      if (!w) { if (!e.datSessionId) await this.prisma.pickupRequest.delete({ where: { id: e.id } }).catch(() => undefined); continue; }
      if (dbToDate(e.date) !== w.date || e.label !== w.label) await this.prisma.pickupRequest.update({ where: { id: e.id }, data: { date: dateToDb(w.date), label: w.label } });
    }
  }

  /** Buổi DAT có sẵn (đã có thầy + xe) trong khoảng ngày [from, to], chưa điểm danh và chưa bắt đầu. `withNoVehicle`: lấy cả buổi chưa gắn xe (để hiện nhãn "Thiếu xe"). */
  private async datBetween(from: string, to: string, db: any = this.prisma, withNoVehicle = false) {
    const now = nowVN();
    const rows = await db.session.findMany({
      where: { date: { gte: dateToDb(from), lte: dateToDb(to) }, type: 'Thực hành', category: DAT, teacherId: { not: null }, ...(withNoVehicle ? {} : { vehicleId: { not: null } }), attendance: { none: {} } },
      include: { teacher: { select: { fullName: true } }, vehicle: { select: { plateNumber: true } }, participants: { where: { kind: 'participant' }, include: { student: { select: { fullName: true } } } }, student: { select: { fullName: true } }, pickups: { select: { id: true } } },
      orderBy: [{ date: 'asc' }, { startTime: 'asc' }],
    });
    return rows.filter((r: any) => dbToDate(r.date) > now.date || toMinutes(r.startTime) > now.minutes);
  }
  /**
   * Các buổi DAT có thể rước cho một yêu cầu: từ hôm nay đến NGÀY HỌC của học viên (buổi DAT cùng ngày phải kịp về trước giờ học;
   * buổi DAT các ngày trước đó thì học viên đã ở trung tâm từ trước). Chỉ nhìn lại tối đa PICKUP_LOOKBACK_DAYS ngày.
   */
  private datForRequest(learnDate: string, db: any = this.prisma, withNoVehicle = false) {
    const from = this.windowFrom(learnDate);
    return learnDate < from ? Promise.resolve([] as any[]) : this.datBetween(from, learnDate, db, withNoVehicle);
  }
  /** Học viên đang chạy DAT trong buổi (người lái chính + học viên tham gia). */
  private driversOf(d: any): number[] { return [...new Set<number>([...(d.studentId ? [d.studentId] : []), ...(d.participants ?? []).map((p: any) => p.studentId)].filter((x) => x > 0))]; }
  /** Ngày đầu của lịch: hôm nay, hoặc PICKUP_LOOKBACK_DAYS - 1 ngày trước ngày học nếu ngày học còn xa. */
  private windowFrom(learnDate: string): string {
    const today = nowVN().date, back = new Date(learnDate + 'T12:00:00Z'); back.setUTCDate(back.getUTCDate() - (PICKUP_LOOKBACK_DAYS - 1));
    const from = back.toISOString().slice(0, 10);
    return from > today ? from : today;
  }

  /**
   * Thông tin rước gắn vào các buổi để hiện thẳng trên lịch (thầy, học viên không cần mở thông báo):
   * - buổi DAT: danh sách học viên thầy phải đi rước (tên, SĐT, điểm đón, thời gian cộng thêm);
   * - buổi sân thô / cảm ứng: học viên ở tỉnh cần rước, đã ghép vào buổi DAT nào (hoặc còn chờ xếp).
   * Học viên chỉ thấy thông tin rước của chính mình.
   */
  async infoFor(u: AuthUser, rows: any[]): Promise<Map<number, { pickups: any[]; source: any[] }>> {
    const out = new Map<number, { pickups: any[]; source: any[] }>(), slot = (id: number) => { let x = out.get(id); if (!x) { x = { pickups: [], source: [] }; out.set(id, x); } return x; };
    const ids = rows.map((r) => r.id as number), me = isStudent(u) ? u.entityId : 0;
    if (!ids.length) return out;
    const kindOf = new Map<number, PickupKind | null>(rows.map((r) => [r.id, r.type === 'Thực hành' || r.type === 'Mô phỏng' ? pickupKindOfSession({ type: r.type, category: r.category }) : null]));
    const reqs = await this.prisma.pickupRequest.findMany({ where: { OR: [{ datSessionId: { in: ids } }, { sourceId: { in: ids }, kind: { in: ['san_tho', 'cam_ung'] } }] }, include: { student: { select: { fullName: true, phone: true, address: true, province: true } }, datSession: { include: { teacher: { select: { fullName: true } }, vehicle: { select: { plateNumber: true } } } } } });
    // giờ đón: tính từ giờ kết thúc gốc của buổi DAT, cộng dần thời gian rước từng học viên theo thứ tự ghép; mốc là giờ học của học viên
    const dsIds = [...new Set(reqs.map((r) => r.datSessionId).filter((x): x is number => !!x))];
    const allOfDat = dsIds.length ? await this.prisma.pickupRequest.findMany({ where: { datSessionId: { in: dsIds } }, select: { id: true, extraMinutes: true, datSessionId: true }, orderBy: { id: 'asc' } }) : [];
    const arrive = new Map<number, string>();
    for (const dsId of dsIds) {
      const ds = reqs.find((r) => r.datSessionId === dsId)!.datSession!, mine = allOfDat.filter((p) => p.datSessionId === dsId);
      let t = toMinutes(ds.endTime) - mine.reduce((n, p) => n + p.extraMinutes, 0);
      for (const p of mine) { t += p.extraMinutes; arrive.set(p.id, `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`); }
    }
    const srcIds = [...new Set(reqs.filter((r) => r.kind === 'san_tho' || r.kind === 'cam_ung').map((r) => r.sourceId))];
    const learnOf = new Map((srcIds.length ? await this.prisma.session.findMany({ where: { id: { in: srcIds } }, select: { id: true, startTime: true } }) : []).map((x) => [x.id, x.startTime]));
    const have = new Set<string>();
    for (const r of reqs) {
      if (me && r.studentId !== me) continue;
      const ds = r.datSession, item = { id: r.id, studentId: r.studentId, name: r.student.fullName, phone: r.student.phone ?? '', address: r.address ?? r.student.address ?? '', kind: r.kind, kindLabel: PICKUP_KIND_LABEL[r.kind as PickupKind] ?? r.kind, extra: r.extraMinutes, date: dbToDate(r.date), planned: !!ds, ...(arrive.get(r.id) ? (() => { const t = pickupTiming(arrive.get(r.id)!, r.student.province, ds && dbToDate(ds.date) === dbToDate(r.date) ? learnOf.get(r.sourceId) ?? null : null); return { arriveAt: t.arriveAt, pickupAt: t.pickupAt, learnAt: t.learnAt }; })() : { arriveAt: '', pickupAt: '', learnAt: learnOf.get(r.sourceId) ?? '' }),
        dat: ds ? { sessionId: ds.id, date: dbToDate(ds.date), start: ds.startTime, end: ds.endTime, teacherName: ds.teacher?.fullName ?? '', plate: ds.vehicle?.plateNumber ?? '' } : null };
      if (r.datSessionId && ids.includes(r.datSessionId) && !me) slot(r.datSessionId).pickups.push(item);
      if (ids.includes(r.sourceId) && (r.kind === 'san_tho' || r.kind === 'cam_ung')) { slot(r.sourceId).source.push(item); have.add(r.sourceId + ':' + r.studentId); }
    }
    // học viên ở tỉnh có buổi sân thô / cảm ứng nhưng chưa có yêu cầu rước (người sắp lịch chưa mở Chờ xếp rước): vẫn báo "cần rước, đang chờ xếp"
    const need = rows.filter((r) => kindOf.get(r.id)), sids = [...new Set<number>(need.flatMap((r) => [...(r.studentId ? [r.studentId] : []), ...(r.participants ?? []).filter((p: any) => p.kind === 'participant').map((p: any) => p.studentId)]))].filter((id) => !me || id === me);
    if (need.length && sids.length) {
      const st = new Map((await this.prisma.student.findMany({ where: { id: { in: sids } }, select: { id: true, fullName: true, phone: true, address: true, province: true } })).map((x) => [x.id, x]));
      for (const r of need) for (const id of new Set<number>([...(r.studentId ? [r.studentId] : []), ...(r.participants ?? []).filter((p: any) => p.kind === 'participant').map((p: any) => p.studentId)])) {
        const x = st.get(id); if (!x || !needsPickup(x.province) || have.has(r.id + ':' + id) || (me && id !== me)) continue;
        slot(r.id).source.push({ id: 0, studentId: id, name: x.fullName, phone: x.phone ?? '', address: x.address ?? '', kind: kindOf.get(r.id), kindLabel: PICKUP_KIND_LABEL[kindOf.get(r.id) as PickupKind] ?? '', extra: 0, date: dbToDate(r.date), planned: false, dat: null });
      }
    }
    return out;
  }

  async list(u: AuthUser, q: { mine?: string } = {}) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    await this.sync();
    const today = nowVN().date;
    const rows = await this.prisma.pickupRequest.findMany({
      where: { date: { gte: dateToDb(today) }, ...(q.mine === '1' ? { student: { ownerId: u.entityId } } : {}) },
      orderBy: [{ date: 'asc' }, { id: 'asc' }],
      include: { student: { select: { fullName: true, phone: true, address: true, province: true, class: { select: { name: true } } } }, datSession: { include: { teacher: { select: { fullName: true } }, vehicle: { select: { plateNumber: true } } } } },
    });
    // Mỗi yêu cầu chờ ghép: đề xuất buổi DAT tốt nhất (ưu tiên cùng ngày học, rồi ngày gần ngày học nhất), số buổi DAT có xe và số buổi thiếu xe.
    const propose = new Map<number, { best: any; withVehicle: number; noVehicle: number }>();
    for (const r of rows.filter((x) => !x.datSessionId)) {
      const c = await this.candidates(u, r.id).catch(() => null);
      const items = c?.items ?? [];
      propose.set(r.id, { best: items.find((x: any) => x.ok) ?? null, withVehicle: items.filter((x: any) => !x.noVehicle).length, noVehicle: items.filter((x: any) => x.noVehicle).length });
    }
    const items = rows.map((r) => {
      const date = dbToDate(r.date), planned = !!r.datSessionId, ds = r.datSession;
      return {
        id: r.id, studentId: r.studentId, name: r.student.fullName, phone: r.student.phone ?? '', province: r.student.province ?? '', className: r.student.class?.name ?? '',
        address: r.address ?? r.student.address ?? '', kind: r.kind, kindLabel: PICKUP_KIND_LABEL[r.kind as PickupKind] ?? r.kind, label: r.label, date, daysLeft: Math.round((Date.parse(date) - Date.parse(today)) / 86_400_000),
        planned, extraMinutes: r.extraMinutes, noDat: !planned && !propose.get(r.id)?.withVehicle, noVehicleDat: planned ? 0 : propose.get(r.id)?.noVehicle ?? 0,
        proposal: (() => { const b = propose.get(r.id)?.best; return b ? { sessionId: b.sessionId, date: b.date, sameDay: b.sameDay, daysBefore: b.daysBefore, start: b.start, end: b.end, newEnd: b.newEnd, extra: b.extra, pickupAt: b.pickupAt, arriveAt: b.arriveAt, learnAt: b.learnAt, teacherName: b.teacherName, plate: b.plate, students: b.students } : null; })(),
        dat: ds ? { sessionId: ds.id, date: dbToDate(ds.date), start: ds.startTime, end: ds.endTime, teacherName: ds.teacher?.fullName ?? '', plate: ds.vehicle?.plateNumber ?? '' } : null,
        broken: planned && !!ds && dbToDate(ds.date) > date,   // buổi DAT bị dời sang SAU ngày học của học viên → cần xếp lại
      };
    });
    return { items, pending: items.filter((i) => !i.planned).length, noDat: items.filter((i) => i.noDat).length, broken: items.filter((i) => i.broken).length };
  }

  /** Giờ bắt đầu buổi sân thô / cảm ứng của học viên: mốc học viên phải về tới trung tâm trước (thi thì không có giờ cụ thể). */
  private async learnStartOf(req: { kind: string; sourceId: number }): Promise<string | null> {
    if (req.kind !== 'san_tho' && req.kind !== 'cam_ung') return null;
    return (await this.prisma.session.findUnique({ where: { id: req.sourceId }, select: { startTime: true } }))?.startTime ?? null;
  }

  /** Các buổi DAT có sẵn trong ngày có thể ghép rước, kèm lý do nếu không ghép được. */
  async candidates(u: AuthUser, id: number, extraIn?: unknown) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const req = await this.prisma.pickupRequest.findUnique({ where: { id }, include: { student: { select: { fullName: true, phone: true, address: true, province: true } } } });
    if (!req) throw new NotFoundException('Không tìm thấy yêu cầu rước.');
    const date = dbToDate(req.date), explicit = extraIn === undefined || extraIn === '' ? null : normExtra(extraIn), learnStart = await this.learnStartOf(req);
    const dats = await this.datForRequest(date, this.prisma, true);
    const dayCache = new Map<string, any[]>(), slotCache = new Map<string, any[]>();
    const items = [];
    for (const d of dats) {
      const reasons: string[] = [];
      const others = await this.prisma.pickupRequest.findMany({ where: { datSessionId: d.id }, include: { student: { select: { province: true } } } });
      // thời gian đi rước: người nhập tay thì theo người nhập, không thì gợi ý theo quãng đường tới tỉnh (cùng tỉnh đã có trong buổi thì chỉ thêm điểm dừng)
      const extra = explicit ?? suggestExtra(req.student.province, others.some((o) => sameProvince(o.student.province, req.student.province)));
      const dDate = dbToDate(d.date), sameDay = dDate === date;
      const newEnd = shiftEnd(d.startTime, d.endTime, extra);
      const timing = newEnd ? pickupTiming(newEnd, req.student.province, sameDay ? learnStart : null) : null;   // ngày trước ngày học: không cần kịp giờ học
      const noVehicle = !d.vehicleId;
      if (noVehicle) reasons.push(NO_VEHICLE_REASON);
      reasons.push(...pairingErrors({ studentId: req.studentId, province: req.student.province, driverIds: this.driversOf(d), others: others.map((o) => ({ studentId: o.studentId, province: o.student.province })) }));
      if (!newEnd) reasons.push('Kéo dài sẽ vượt 23:59.');
      else if (!noVehicle) {
        if (timing?.late) reasons.push(`Học viên về tới trung tâm lúc ${timing.arriveAt}, quá sát hoặc sau giờ học ${timing.learnAt} (cần về trước ít nhất ${ARRIVE_BUFFER} phút).`);
        const s = toMinutes(d.startTime), e = toMinutes(newEnd);
        if (!dayCache.has(dDate)) dayCache.set(dDate, await this.sessions.dayRows(this.prisma, dDate));
        for (const r of dayCache.get(dDate)!) {
          if (r.id === d.id) continue;
          const rs = toMinutes(r.start), re = toMinutes(r.end);
          if (!overlaps(s, e, rs, re)) continue;
          if (r.teacherId === d.teacherId) reasons.push(`Thầy trùng lịch tại ${r.label}.`);
          if (d.vehicleId && r.vehicleId === d.vehicleId) reasons.push(`Xe trùng lịch tại ${r.label}.`);
        }
        const sk = `${d.teacherId}|${dDate}`;
        if (!slotCache.has(sk)) slotCache.set(sk, await this.sessions.slotsOf(this.prisma, d.teacherId, dDate));
        reasons.push(...availabilityErrors(slotCache.get(sk)!, dDate, d.startTime, newEnd));
      }
      items.push({
        sessionId: d.id, date: dDate, sameDay, daysBefore: Math.round((Date.parse(date) - Date.parse(dDate)) / 86_400_000), start: d.startTime, end: d.endTime, newEnd: newEnd ?? '', extra, pickupAt: timing?.pickupAt ?? '', arriveAt: timing?.arriveAt ?? '', learnAt: sameDay ? learnStart ?? '' : '', oneWay: oneWayMinutes(req.student.province), teacherName: d.teacher?.fullName ?? '', plate: d.vehicle?.plateNumber ?? '',
        students: [...new Set([d.student?.fullName, ...d.participants.map((p: any) => p.student?.fullName)].filter(Boolean))], pickups: others.length,
        sameProvince: others.some((o) => sameProvince(o.student.province, req.student.province)), noVehicle, ok: [...new Set(reasons)].length === 0, reasons: [...new Set(reasons)],
      });
    }
    items.sort((a, b) => Number(b.ok) - Number(a.ok) || Number(b.sameDay) - Number(a.sameDay) || Number(b.sameProvince) - Number(a.sameProvince) || b.date.localeCompare(a.date) || a.start.localeCompare(b.start));
    return { request: { id: req.id, name: req.student.fullName, phone: req.student.phone ?? '', province: req.student.province ?? '', kindLabel: PICKUP_KIND_LABEL[req.kind as PickupKind] ?? req.kind, label: req.label, date, address: req.address ?? req.student.address ?? '', planned: !!req.datSessionId }, extra: explicit, lookbackDays: PICKUP_LOOKBACK_DAYS, from: this.windowFrom(date), items };
  }

  private async notifyAll(dsId: number, studentId: number, req: { kind: PickupKind; date: string; address: string; extra: number; pickupAt?: string; learnAt?: string; datDate?: string }) {
    const ds = await this.prisma.session.findUnique({ where: { id: dsId }, include: { teacher: { select: { fullName: true } } } });
    if (!ds) return;
    const m = studentPickupMessage({ kind: req.kind, date: req.date, teacherName: ds.teacher?.fullName ?? '', address: req.address, extra: req.extra, start: ds.startTime, pickupAt: req.pickupAt, learnAt: req.learnAt, datDate: req.datDate });
    await this.notify.send('hoc_vien', studentId, 'schedule', m.title, m.message, `pickup-s-${studentId}-${dsId}-${createHash('md5').update(m.message).digest('hex').slice(0, 10)}`).catch(() => false);
    await this.notifyTeacher(dsId);
  }
  /** Tin gộp cho thầy: toàn bộ học viên đang được rước trong buổi DAT. */
  private async notifyTeacher(dsId: number) {
    const ds = await this.prisma.session.findUnique({ where: { id: dsId }, include: { pickups: { include: { student: { select: { fullName: true, phone: true, province: true } } }, orderBy: { id: 'asc' } } } });
    if (!ds?.teacherId || !ds.pickups.length) return;
    // giờ đón từng học viên: từ giờ kết thúc gốc của buổi DAT, cộng dần thời gian rước theo thứ tự ghép
    let t = toMinutes(ds.endTime) - ds.pickups.reduce((n, p) => n + p.extraMinutes, 0);
    const srcIds = ds.pickups.filter((p) => p.kind === 'san_tho' || p.kind === 'cam_ung').map((p) => p.sourceId);
    const learnOf = new Map((srcIds.length ? await this.prisma.session.findMany({ where: { id: { in: srcIds } }, select: { id: true, startTime: true } }) : []).map((x) => [x.id, x.startTime]));
    const lines: PickupLine[] = ds.pickups.map((p) => {
      const early = dbToDate(p.date) !== dbToDate(ds.date);   // rước trước ngày học: không so với giờ học
      t += p.extraMinutes; const tm = pickupTiming(`${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`, p.student.province, early ? null : learnOf.get(p.sourceId) ?? null);
      return { studentName: p.student.fullName, kind: p.kind as PickupKind, address: p.address ?? '', phone: p.student.phone ?? '', pickupAt: tm.pickupAt, learnAt: tm.learnAt, learnDate: early ? dbToDate(p.date) : undefined };
    });
    const m = teacherPickupMessage(dbToDate(ds.date), ds.startTime, ds.endTime, lines);
    await this.notify.send('giao_vien', ds.teacherId, 'schedule', m.title, m.message, `pickup-t-${dsId}-${createHash('md5').update(m.message).digest('hex').slice(0, 10)}`).catch(() => false);
  }

  /** Ghép yêu cầu rước vào một buổi DAT có sẵn: kéo dài buổi, báo học viên và thầy. */
  async assign(u: AuthUser, id: number, b: Record<string, any>, opts: { quiet?: boolean } = {}) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const explicit = b?.extraMinutes === undefined || b?.extraMinutes === '' || b?.extraMinutes === null ? null : normExtra(b.extraMinutes), dsId = Number(b?.datSessionId) || 0, bad = explicit === null ? null : extraError(explicit);
    if (bad) throw new BadRequestException(bad);
    if (!dsId) throw new BadRequestException('Hãy chọn buổi DAT để ghép.');
    const out = await this.sessions.withLock(async (tx) => {
      const req = await tx.pickupRequest.findUnique({ where: { id }, include: { student: { select: { fullName: true, address: true, province: true } } } });
      if (!req) throw new NotFoundException('Không tìm thấy yêu cầu rước.');
      if (req.datSessionId) throw new BadRequestException('Yêu cầu này đã được ghép vào một buổi DAT. Hãy gỡ trước khi ghép lại.');
      const address = String(b?.address ?? '').replace(/\s+/g, ' ').trim().slice(0, 500) || req.address || req.student.address || '';
      if (!address) throw new BadRequestException('Cần nhập điểm đón (địa chỉ) của học viên để báo cho thầy.');
      const learnDate = dbToDate(req.date), ds = (await this.datForRequest(learnDate, tx)).find((x: any) => x.id === dsId);
      if (!ds && (await this.datForRequest(learnDate, tx, true)).some((x: any) => x.id === dsId)) throw new BadRequestException(NO_VEHICLE_REASON);
      if (!ds) throw new BadRequestException(`Chỉ ghép được vào buổi DAT có sẵn từ hôm nay đến ngày học của học viên (tối đa ${PICKUP_LOOKBACK_DAYS} ngày trước), đã có thầy và xe, chưa điểm danh và chưa bắt đầu.`);
      const date = dbToDate(ds.date), sameDay = date === learnDate;
      const others = await tx.pickupRequest.findMany({ where: { datSessionId: ds.id }, include: { student: { select: { province: true } } } });
      const pe = pairingErrors({ studentId: req.studentId, province: req.student.province, driverIds: this.driversOf(ds), others: others.map((o: any) => ({ studentId: o.studentId, province: o.student.province })) });
      if (pe.length) throw new BadRequestException(pe.join(' '));
      const extra = explicit ?? suggestExtra(req.student.province, others.some((o: any) => sameProvince(o.student.province, req.student.province)));
      const bad2 = extraError(extra); if (bad2) throw new BadRequestException(bad2);
      const newEnd = shiftEnd(ds.startTime, ds.endTime, extra);
      if (!newEnd) throw new BadRequestException('Kéo dài buổi DAT sẽ vượt 23:59.');
      const timing = pickupTiming(newEnd, req.student.province, sameDay ? await this.learnStartOf(req) : null);
      if (timing.late) throw new BadRequestException(`Học viên về tới trung tâm lúc ${timing.arriveAt}, quá sát hoặc sau giờ học ${timing.learnAt} (cần về trước ít nhất ${ARRIVE_BUFFER} phút). Chọn buổi DAT sớm hơn hoặc rút ngắn thời gian rước.`);
      const s = toMinutes(ds.startTime), e = toMinutes(newEnd), errors: string[] = [];
      for (const r of await this.sessions.dayRows(tx, date, ds.id)) {
        if (!overlaps(s, e, toMinutes(r.start), toMinutes(r.end))) continue;
        if (r.teacherId === ds.teacherId) errors.push(`Thầy trùng lịch tại ${r.label}.`);
        if (r.vehicleId === ds.vehicleId) errors.push(`Xe trùng lịch tại ${r.label}.`);
      }
      errors.push(...availabilityErrors(await this.sessions.slotsOf(tx, ds.teacherId, date), date, ds.startTime, newEnd));
      if (errors.length) throw new BadRequestException([...new Set(errors)].join(' '));
      await tx.session.update({ where: { id: ds.id }, data: { endTime: newEnd } });
      await tx.pickupRequest.update({ where: { id }, data: { datSessionId: ds.id, extraMinutes: extra, address } });
      return { kind: req.kind as PickupKind, date: learnDate, datDate: date, address, studentId: req.studentId, name: req.student.fullName, dsId: ds.id, newEnd, extra, pickupAt: timing.pickupAt, learnAt: timing.learnAt };
    });
    await this.audit.log(u, 'update', 'xep-ruoc', id, `Ghép rước ${out.name} vào buổi DAT #${out.dsId} (+${out.extra} phút)`);
    const info = (await pickupRideInfos(this.prisma, { id }))[0]; if (info) emitRuoc({ hanhDong: 'da_xep', info });   // W1 báo học viên (nếu bật loại tin ghép rước)
    if (!opts.quiet) await this.notifyAll(out.dsId, out.studentId, { kind: out.kind, date: out.date, address: out.address, extra: out.extra, pickupAt: out.pickupAt, learnAt: out.learnAt, datDate: out.datDate });
    return { message: `Đã ghép rước ${out.name} vào buổi DAT, giờ kết thúc mới ${out.newEnd}.${opts.quiet ? '' : ' Đã báo học viên và thầy.'}`, ...out };
  }

  /**
   * Sau khi xếp gói thực hành: tự ghép rước cho các yêu cầu của học viên vừa được xếp, khi đã có điểm đón và có buổi DAT cùng ngày ghép được.
   * KHÔNG báo riêng: trả về các dòng điểm đón để gộp vào đúng một tin cho học viên; thầy nhận một tin gộp cho mỗi buổi DAT.
   * Phần không tự ghép được (thiếu điểm đón, chưa có DAT trong ngày) giữ nguyên ở "Chờ xếp rước" và "Việc hôm nay".
   */
  async autoAssign(u: AuthUser, studentIds: number[], extra?: number): Promise<{ lines: Map<number, string[]>; assigned: number; pending: number }> {
    const lines = new Map<number, string[]>(); let assigned = 0, pending = 0;
    const ids = [...new Set(studentIds.filter((x) => x > 0))];
    if (!ids.length) return { lines, assigned, pending };
    await this.sync();
    const reqs = await this.prisma.pickupRequest.findMany({ where: { studentId: { in: ids }, datSessionId: null, date: { gte: dateToDb(nowVN().date) } }, include: { student: { select: { address: true } } }, orderBy: [{ date: 'asc' }, { id: 'asc' }] });
    const dsIds = new Set<number>();
    for (const r of reqs) {
      const address = (r.address || r.student.address || '').trim();
      if (!address) { pending++; continue; }
      try {
        const pick = (await this.candidates(u, r.id, extra)).items.find((c) => c.ok);
        if (!pick) { pending++; continue; }
        const out: any = await this.assign(u, r.id, { datSessionId: pick.sessionId, extraMinutes: pick.extra, address }, { quiet: true });
        assigned++; dsIds.add(out.dsId);
        const d = String(out.date).split('-').reverse().join('/');
        const dd = String(out.datDate).split('-').reverse().join('/');
        lines.set(r.studentId, [...(lines.get(r.studentId) ?? []), `• Rước đi ${PICKUP_KIND_LABEL[out.kind as PickupKind].toLowerCase()} ngày ${d}${out.datDate !== out.date ? ` (thầy đón trước, ngày ${dd})` : ''} · điểm đón: ${address}${out.pickupAt ? ` · dự kiến đón khoảng ${out.pickupAt}${out.learnAt ? `, học ${out.learnAt}` : ''}` : ''}`]);
      } catch { pending++; }
    }
    for (const dsId of dsIds) await this.notifyTeacher(dsId);
    return { lines, assigned, pending };
  }

  /**
   * Bước "sắp lịch rước từ lịch chạy DAT" cho mọi học viên ở tỉnh trong một lần bấm: ghép các yêu cầu đã có điểm đón và có buổi DAT cùng ngày ghép được.
   * Mỗi học viên nhận MỘT tin liệt kê các lượt rước; mỗi thầy một tin cho mỗi buổi DAT. Phần còn lại giữ nguyên để xử lý tay.
   */
  async assignAll(u: AuthUser) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    await this.sync();
    const pending = await this.prisma.pickupRequest.findMany({ where: { datSessionId: null, date: { gte: dateToDb(nowVN().date) } }, select: { studentId: true } });
    const r = await this.autoAssign(u, [...new Set(pending.map((x) => x.studentId))]);
    for (const [sid, ls] of r.lines) {
      const msg = ['Trung tâm sẽ rước bạn:', ...ls, 'Vui lòng giữ điện thoại, thầy sẽ liên hệ khi đến.'].join('\n');
      await this.notify.send('hoc_vien', sid, 'schedule', 'Lịch rước học viên', msg, `pickup-all-${sid}-${createHash('md5').update(msg).digest('hex').slice(0, 10)}`).catch(() => false);
    }
    if (r.assigned) await this.audit.log(u, 'update', 'xep-ruoc', 0, `Ghép rước tự động ${r.assigned} lượt`);
    return { assigned: r.assigned, pending: r.pending, message: r.assigned || r.pending ? `Đã ghép rước ${r.assigned} lượt, đã báo học viên và thầy.${r.pending ? ` Còn ${r.pending} yêu cầu cần xử lý tay (thiếu điểm đón hoặc chưa có buổi DAT ghép được trong ngày).` : ''}` : 'Không có yêu cầu rước nào chờ ghép.' };
  }

  /** Gỡ ghép: trả lại giờ kết thúc của buổi DAT và báo thầy. */
  async cancel(u: AuthUser, id: number) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const cur = await this.prisma.pickupRequest.findUnique({ where: { id }, select: { datSessionId: true } });
    const before = cur?.datSessionId ? await pickupRideInfos(this.prisma, { datSessionId: cur.datSessionId }) : [];   // giờ đón trước khi gỡ (để báo hủy và báo đổi giờ cho người còn lại)
    const out = await this.sessions.withLock(async (tx) => {
      const req = await tx.pickupRequest.findUnique({ where: { id }, include: { student: { select: { fullName: true } }, datSession: { include: { attendance: { select: { id: true } } } } } });
      if (!req) throw new NotFoundException('Không tìm thấy yêu cầu rước.');
      if (!req.datSessionId || !req.datSession) throw new BadRequestException('Yêu cầu này chưa được ghép vào buổi DAT nào.');
      if (req.datSession.attendance.length) throw new BadRequestException('Buổi DAT đã điểm danh, không gỡ được.');
      const back = shiftEnd(req.datSession.startTime, req.datSession.endTime, -req.extraMinutes);
      if (back) await tx.session.update({ where: { id: req.datSessionId }, data: { endTime: back } });
      await tx.pickupRequest.update({ where: { id }, data: { datSessionId: null, extraMinutes: 0 } });
      return { name: req.student.fullName, dsId: req.datSessionId, teacherId: req.datSession.teacherId, date: dbToDate(req.datSession.date) };
    });
    await this.audit.log(u, 'update', 'xep-ruoc', id, `Gỡ rước ${out.name} khỏi buổi DAT #${out.dsId}`);
    const gone = before.find((x) => x.id === id); if (gone) emitRuoc({ hanhDong: 'da_huy', info: gone });
    for (const x of await pickupRideInfos(this.prisma, { datSessionId: out.dsId })) { const b = before.find((y) => y.id === x.id); if (b && (b.gioDon !== x.gioDon || b.gioVe !== x.gioVe)) emitRuoc({ hanhDong: 'da_sua', info: x }); }   // gỡ một người làm đổi giờ đón của người còn lại
    if (out.teacherId) await this.notify.send('giao_vien', out.teacherId, 'schedule', 'Hủy một học viên cần rước', `${out.name} không còn cần rước trong buổi DAT ngày ${out.date.split('-').reverse().join('/')}. Giờ kết thúc buổi đã được trả về như cũ.`, `pickup-x-${id}-${Date.now()}`).catch(() => false);
    return { message: `Đã gỡ rước ${out.name} khỏi buổi DAT.` };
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
}
