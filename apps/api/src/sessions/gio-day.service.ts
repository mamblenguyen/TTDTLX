/** Giờ dạy giáo viên (port của views/gio-day.php): xem theo ngày / tuần / tháng + lịch tuần từng giáo viên. */
import { Controller, ForbiddenException, Get, Injectable, Query } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CurrentUser } from '../auth/decorators';
import { AuthUser, isOffice, isStudent } from '../auth/access';
import { addDays, dateToDb, dbToDate, isDate, nowVN, toMinutes } from '../common/time';
import { DAY_END, DAY_START, LoadSession, addMonth, buildGrid, cellRowspan, monday, monthEnd, monthStart, offDays } from '../common/teacher-load';

import { TEACHER_STAFF } from '../common/teacher-staff';
@Injectable()
export class GioDayService {
  constructor(private prisma: PrismaService) {}

  private async slotsOf(teacherIds: number[], from: string, to: string) {
    const rows = await this.prisma.teacherSlot.findMany({ where: { teacherId: { in: teacherIds }, status: 'approved', dateFrom: { lte: dateToDb(to) }, dateTo: { gte: dateToDb(from) } } });
    const by = new Map<number, any[]>();
    for (const s of rows) by.set(s.teacherId, [...(by.get(s.teacherId) ?? []), { slotType: s.slotType, timeFrom: s.timeFrom, timeTo: s.timeTo, dateFrom: dbToDate(s.dateFrom), dateTo: dbToDate(s.dateTo), weekdays: s.weekdays, status: s.status }]);
    return by;
  }
  private cols(days: string[], sessions: LoadSession[], slots: any[]) {
    const grid = buildGrid(days, sessions, slots), out: Record<string, { h: number; span: number; cell: any }[]> = {};
    for (const d of days) { out[d] = []; for (let h = DAY_START; h < DAY_END; h++) { const span = cellRowspan(grid[d], h); if (span) out[d].push({ h, span, cell: grid[d][h] }); } }
    return out;
  }

  async view(u: AuthUser, q: { che_do?: string; ngay?: string; gv?: string; tuan?: string }) {
    if (isStudent(u)) throw new ForbiddenException('Bạn không có quyền.');
    const admin = isOffice(u), today = nowVN().date;
    const all = (await this.prisma.staff.findMany({ where: { AND: [TEACHER_STAFF], OR: [{ workStatus: 'Đang làm việc' }, { workStatus: '' }] }, orderBy: { fullName: 'asc' }, select: { id: true, fullName: true } })).map((t) => ({ id: t.id, name: t.fullName }));
    const visible = admin ? all : all.filter((t) => t.id === u.entityId);
    const mode = ['ngay', 'tuan', 'thang'].includes(String(q.che_do)) ? String(q.che_do) : 'ngay';
    const date = isDate(String(q.ngay ?? '')) ? String(q.ngay) : today;
    let from = date, to = date, prev = addDays(date, -1), next = addDays(date, 1);
    if (mode === 'tuan') { from = monday(date); to = addDays(from, 6); prev = addDays(date, -7); next = addDays(date, 7); }
    else if (mode === 'thang') { from = monthStart(date); to = monthEnd(date); prev = addMonth(date, -1); next = addMonth(date, 1); }
    let gv = admin ? Number(q.gv) || 0 : u.entityId;
    if (!visible.some((t) => t.id === gv)) gv = visible[0]?.id ?? 0;
    const mon = monday(isDate(String(q.tuan ?? '')) ? String(q.tuan) : today);
    const ids = visible.map((t) => t.id);
    const rows = ids.length ? await this.prisma.session.findMany({ where: { teacherId: { in: ids }, date: { gte: dateToDb(from < mon ? from : mon), lte: dateToDb(addDays(mon, 6) > to ? addDays(mon, 6) : to) } }, orderBy: [{ date: 'asc' }, { startTime: 'asc' }], include: { class: { select: { name: true } } } }) : [];
    const sessionsOf = (tid: number): LoadSession[] => rows.filter((r) => r.teacherId === tid).map((r) => ({ id: r.id, date: dbToDate(r.date), start: r.startTime, end: r.endTime, type: r.type, className: r.class?.name ?? '' }));
    const slots = await this.slotsOf(ids, from < mon ? from : mon, addDays(mon, 6) > to ? addDays(mon, 6) : to);
    const range: Record<number, Record<string, any[]>> = {}, off: Record<number, string[]> = {};
    for (const t of visible) {
      const by: Record<string, any[]> = {};
      for (const s of sessionsOf(t.id)) if (s.date >= from && s.date <= to) (by[s.date] ??= []).push({ id: s.id, start: s.start, end: s.end, type: s.type, class: s.className });
      range[t.id] = by; off[t.id] = [...offDays(slots.get(t.id) ?? [], from, to)];
    }
    const dayCols: Record<number, any[]> = {};
    if (mode === 'ngay') for (const t of visible) dayCols[t.id] = this.cols([date], sessionsOf(t.id), slots.get(t.id) ?? [])[date];
    const wk = (by => { for (const s of sessionsOf(gv)) if (s.date >= mon && s.date <= addDays(mon, 6)) (by[s.date] ??= []).push({ id: s.id, start: s.start, end: s.end, type: s.type, class: s.className }); return by; })({} as Record<string, any[]>);
    const week = gv ? { range: wk, off: [...offDays(slots.get(gv) ?? [], mon, addDays(mon, 6))], days: Array.from({ length: 7 }, (_, i) => addDays(mon, i)), cols: this.cols(Array.from({ length: 7 }, (_, i) => addDays(mon, i)), sessionsOf(gv), slots.get(gv) ?? []) } : null;
    return { admin, today, mode, date, from, to, prev, next, gv, monday: mon, hourStart: DAY_START, hourEnd: DAY_END, teachers: visible, range, off, dayCols, week, durations: Object.fromEntries(visible.map((t) => [t.id, Object.values(range[t.id]).flat().reduce((a: number, s: any) => a + Math.max(0, toMinutes(s.end) - toMinutes(s.start)), 0)])) };
  }
}

@Controller('gio-day')
export class GioDayController {
  constructor(private s: GioDayService) {}
  @Get() view(@CurrentUser() u: AuthUser, @Query() q: any) { return this.s.view(u, q); }
}
