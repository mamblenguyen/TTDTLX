/**
 * Rước học viên ở tỉnh khi tập sân thô / cảm ứng / thi.
 * Yêu cầu rước tự sinh từ lịch của học viên có "tỉnh"; người sắp lịch ghép vào một buổi DAT CÓ SẴN trong đúng ngày
 * (kéo dài buổi DAT thêm thời gian đi rước, khóa thầy + xe). Không tạo chuyến riêng, không tự dời buổi DAT đã báo học viên.
 */
import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, NotFoundException, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { createHash } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { NotifyService } from '../common/notify.service';
import { AuditService } from '../common/audit.service';
import { CurrentUser, OfficeOnly } from '../auth/decorators';
import { AuthUser, isOffice } from '../auth/access';
import { INACTIVE_STATUSES } from '../common/constants';
import { dateToDb, dbToDate, nowVN, toMinutes } from '../common/time';
import { availabilityErrors } from '../common/rules';
import { PICKUP_DEFAULT, PICKUP_KIND_LABEL, PickupKind, PickupLine, extraError, needsPickup, normExtra, pickupKindOfSession, shiftEnd, studentPickupMessage, teacherPickupMessage } from '../common/pickup';
import { SessionsService } from './sessions.service';

const DONE_STATUSES = [...INACTIVE_STATUSES, 'Đã thi đạt', 'Đã cấp GPLX'];
const DAT = 'duong_truong';
const overlaps = (a1: number, a2: number, b1: number, b2: number) => a1 < b2 && b1 < a2;

@Injectable()
export class PickupService {
  constructor(private prisma: PrismaService, private notify: NotifyService, private audit: AuditService, private sessions: SessionsService) {}

  /** Đồng bộ yêu cầu rước theo lịch sân thô / cảm ứng / thi sắp tới của học viên ở tỉnh. Buổi bị hủy thì yêu cầu chờ xếp tự biến mất. */
  async sync(): Promise<void> {
    const today = nowVN().date, td = dateToDb(today);
    const students = (await this.prisma.student.findMany({ where: { province: { not: null }, status: { notIn: DONE_STATUSES } }, select: { id: true, classId: true, province: true } })).filter((s) => needsPickup(s.province));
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

  /** Buổi DAT có sẵn (đã có thầy + xe) trong ngày, chưa điểm danh và chưa bắt đầu. */
  private async datOf(date: string, db: any = this.prisma) {
    const now = nowVN();
    const rows = await db.session.findMany({
      where: { date: dateToDb(date), type: 'Thực hành', category: DAT, teacherId: { not: null }, vehicleId: { not: null }, attendance: { none: {} } },
      include: { teacher: { select: { fullName: true } }, vehicle: { select: { plateNumber: true } }, participants: { where: { kind: 'participant' }, include: { student: { select: { fullName: true } } } }, student: { select: { fullName: true } }, pickups: { select: { id: true } } },
      orderBy: { startTime: 'asc' },
    });
    return rows.filter((r: any) => date > now.date || toMinutes(r.startTime) > now.minutes);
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
    const datCount = new Map<string, number>();
    for (const d of new Set(rows.filter((r) => !r.datSessionId).map((r) => dbToDate(r.date)))) datCount.set(d, (await this.datOf(d)).length);
    const items = rows.map((r) => {
      const date = dbToDate(r.date), planned = !!r.datSessionId, ds = r.datSession;
      return {
        id: r.id, studentId: r.studentId, name: r.student.fullName, phone: r.student.phone ?? '', province: r.student.province ?? '', className: r.student.class?.name ?? '',
        address: r.address ?? r.student.address ?? '', kind: r.kind, kindLabel: PICKUP_KIND_LABEL[r.kind as PickupKind] ?? r.kind, label: r.label, date, daysLeft: Math.round((Date.parse(date) - Date.parse(today)) / 86_400_000),
        planned, extraMinutes: r.extraMinutes, noDat: !planned && !datCount.get(date),
        dat: ds ? { sessionId: ds.id, date: dbToDate(ds.date), start: ds.startTime, end: ds.endTime, teacherName: ds.teacher?.fullName ?? '', plate: ds.vehicle?.plateNumber ?? '' } : null,
        broken: planned && !!ds && dbToDate(ds.date) !== date,   // buổi DAT đã bị đổi sang ngày khác sau khi ghép → cần xếp lại
      };
    });
    return { items, pending: items.filter((i) => !i.planned).length, noDat: items.filter((i) => i.noDat).length, broken: items.filter((i) => i.broken).length };
  }

  /** Các buổi DAT có sẵn trong ngày có thể ghép rước, kèm lý do nếu không ghép được. */
  async candidates(u: AuthUser, id: number, extraIn?: unknown) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const req = await this.prisma.pickupRequest.findUnique({ where: { id }, include: { student: { select: { fullName: true, phone: true, address: true, province: true } } } });
    if (!req) throw new NotFoundException('Không tìm thấy yêu cầu rước.');
    const date = dbToDate(req.date), extra = extraIn === undefined || extraIn === '' ? (req.extraMinutes || PICKUP_DEFAULT) : normExtra(extraIn);
    const dats = await this.datOf(date);
    const day = await this.sessions.dayRows(this.prisma, date);
    const slotCache = new Map<number, any[]>();
    const items = [];
    for (const d of dats) {
      const reasons: string[] = [];
      const newEnd = shiftEnd(d.startTime, d.endTime, extra);
      if (!newEnd) reasons.push('Kéo dài sẽ vượt 23:59.');
      else {
        const s = toMinutes(d.startTime), e = toMinutes(newEnd);
        for (const r of day) {
          if (r.id === d.id) continue;
          const rs = toMinutes(r.start), re = toMinutes(r.end);
          if (!overlaps(s, e, rs, re)) continue;
          if (r.teacherId === d.teacherId) reasons.push(`Thầy trùng lịch tại ${r.label}.`);
          if (r.vehicleId === d.vehicleId) reasons.push(`Xe trùng lịch tại ${r.label}.`);
        }
        if (!slotCache.has(d.teacherId)) slotCache.set(d.teacherId, await this.sessions.slotsOf(this.prisma, d.teacherId, date));
        reasons.push(...availabilityErrors(slotCache.get(d.teacherId)!, date, d.startTime, newEnd));
      }
      const others = await this.prisma.pickupRequest.findMany({ where: { datSessionId: d.id }, include: { student: { select: { province: true } } } });
      items.push({
        sessionId: d.id, start: d.startTime, end: d.endTime, newEnd: newEnd ?? '', teacherName: d.teacher?.fullName ?? '', plate: d.vehicle?.plateNumber ?? '',
        students: [...new Set([d.student?.fullName, ...d.participants.map((p: any) => p.student?.fullName)].filter(Boolean))], pickups: others.length,
        sameProvince: others.some((o) => (o.student.province ?? '') === (req.student.province ?? '')), ok: [...new Set(reasons)].length === 0, reasons: [...new Set(reasons)],
      });
    }
    items.sort((a, b) => Number(b.ok) - Number(a.ok) || Number(b.sameProvince) - Number(a.sameProvince) || a.start.localeCompare(b.start));
    return { request: { id: req.id, name: req.student.fullName, phone: req.student.phone ?? '', province: req.student.province ?? '', kindLabel: PICKUP_KIND_LABEL[req.kind as PickupKind] ?? req.kind, label: req.label, date, address: req.address ?? req.student.address ?? '', planned: !!req.datSessionId }, extra, items };
  }

  private async notifyAll(dsId: number, studentId: number, req: { kind: PickupKind; date: string; address: string; extra: number }) {
    const ds = await this.prisma.session.findUnique({ where: { id: dsId }, include: { teacher: { select: { fullName: true } } } });
    if (!ds) return;
    const m = studentPickupMessage({ kind: req.kind, date: req.date, teacherName: ds.teacher?.fullName ?? '', address: req.address, extra: req.extra, start: ds.startTime });
    await this.notify.send('hoc_vien', studentId, 'schedule', m.title, m.message, `pickup-s-${studentId}-${dsId}-${createHash('md5').update(m.message).digest('hex').slice(0, 10)}`).catch(() => false);
    await this.notifyTeacher(dsId);
  }
  /** Tin gộp cho thầy: toàn bộ học viên đang được rước trong buổi DAT. */
  private async notifyTeacher(dsId: number) {
    const ds = await this.prisma.session.findUnique({ where: { id: dsId }, include: { pickups: { include: { student: { select: { fullName: true, phone: true } } }, orderBy: { id: 'asc' } } } });
    if (!ds?.teacherId || !ds.pickups.length) return;
    const lines: PickupLine[] = ds.pickups.map((p) => ({ studentName: p.student.fullName, kind: p.kind as PickupKind, address: p.address ?? '', phone: p.student.phone ?? '' }));
    const m = teacherPickupMessage(dbToDate(ds.date), ds.startTime, ds.endTime, lines);
    await this.notify.send('giao_vien', ds.teacherId, 'schedule', m.title, m.message, `pickup-t-${dsId}-${createHash('md5').update(m.message).digest('hex').slice(0, 10)}`).catch(() => false);
  }

  /** Ghép yêu cầu rước vào một buổi DAT có sẵn: kéo dài buổi, báo học viên và thầy. */
  async assign(u: AuthUser, id: number, b: Record<string, any>, opts: { quiet?: boolean } = {}) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ quản trị viên hoặc Sắp lịch.');
    const extra = normExtra(b?.extraMinutes), dsId = Number(b?.datSessionId) || 0, bad = extraError(extra);
    if (bad) throw new BadRequestException(bad);
    if (!dsId) throw new BadRequestException('Hãy chọn buổi DAT để ghép.');
    const out = await this.sessions.withLock(async (tx) => {
      const req = await tx.pickupRequest.findUnique({ where: { id }, include: { student: { select: { fullName: true, address: true } } } });
      if (!req) throw new NotFoundException('Không tìm thấy yêu cầu rước.');
      if (req.datSessionId) throw new BadRequestException('Yêu cầu này đã được ghép vào một buổi DAT. Hãy gỡ trước khi ghép lại.');
      const address = String(b?.address ?? '').replace(/\s+/g, ' ').trim().slice(0, 500) || req.address || req.student.address || '';
      if (!address) throw new BadRequestException('Cần nhập điểm đón (địa chỉ) của học viên để báo cho thầy.');
      const date = dbToDate(req.date), ds = (await this.datOf(date, tx)).find((x: any) => x.id === dsId);
      if (!ds) throw new BadRequestException('Chỉ ghép được vào buổi DAT có sẵn trong đúng ngày, đã có thầy và xe, chưa điểm danh và chưa bắt đầu.');
      const newEnd = shiftEnd(ds.startTime, ds.endTime, extra);
      if (!newEnd) throw new BadRequestException('Kéo dài buổi DAT sẽ vượt 23:59.');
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
      return { kind: req.kind as PickupKind, date, address, studentId: req.studentId, name: req.student.fullName, dsId: ds.id, newEnd };
    });
    await this.audit.log(u, 'update', 'xep-ruoc', id, `Ghép rước ${out.name} vào buổi DAT #${out.dsId} (+${extra} phút)`);
    if (!opts.quiet) await this.notifyAll(out.dsId, out.studentId, { kind: out.kind, date: out.date, address: out.address, extra });
    return { message: `Đã ghép rước ${out.name} vào buổi DAT, giờ kết thúc mới ${out.newEnd}.${opts.quiet ? '' : ' Đã báo học viên và thầy.'}`, ...out };
  }

  /**
   * Sau khi xếp gói thực hành: tự ghép rước cho các yêu cầu của học viên vừa được xếp, khi đã có điểm đón và có buổi DAT cùng ngày ghép được.
   * KHÔNG báo riêng: trả về các dòng điểm đón để gộp vào đúng một tin cho học viên; thầy nhận một tin gộp cho mỗi buổi DAT.
   * Phần không tự ghép được (thiếu điểm đón, chưa có DAT trong ngày) giữ nguyên ở "Chờ xếp rước" và "Việc hôm nay".
   */
  async autoAssign(u: AuthUser, studentIds: number[], extra = PICKUP_DEFAULT): Promise<{ lines: Map<number, string[]>; assigned: number; pending: number }> {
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
        const out: any = await this.assign(u, r.id, { datSessionId: pick.sessionId, extraMinutes: extra, address }, { quiet: true });
        assigned++; dsIds.add(out.dsId);
        const d = String(out.date).split('-').reverse().join('/');
        lines.set(r.studentId, [...(lines.get(r.studentId) ?? []), `• Rước đi ${PICKUP_KIND_LABEL[out.kind as PickupKind].toLowerCase()} ngày ${d} · điểm đón: ${address}`]);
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
