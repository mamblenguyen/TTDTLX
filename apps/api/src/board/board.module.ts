import { BadRequestException, Controller, Get, Module, Query, Res } from '@nestjs/common';
import { xeLabel } from '../common/xe-label';
import { Response } from 'express';
import * as ExcelJS from 'exceljs';
import { PrismaService } from '../prisma/prisma.service';
import { SessionsModule } from '../sessions/sessions.module';
import { SessionsService } from '../sessions/sessions.service';
import { Injectable } from '@nestjs/common';
import { CurrentUser, OfficeOnly } from '../auth/decorators';
import { AuthUser } from '../auth/access';
import { dbToDate, dateToDb, isDate, nowVN, toMinutes, weekdayOf, addDays } from '../common/time';

import { TEACHER_STAFF } from '../common/teacher-staff';
/** Lịch tổng 1 ngày: giáo viên theo cột, các buổi, khung nghỉ/rảnh đã duyệt và danh sách xe. */
@Injectable()
export class BoardService {
  constructor(private prisma: PrismaService) {}

  async day(date: string) {
    if (!isDate(date)) throw new BadRequestException('Ngày không hợp lệ.');
    const teachers = await this.prisma.staff.findMany({ where: { AND: [TEACHER_STAFF], workStatus: 'Đang làm việc' }, orderBy: { fullName: 'asc' }, select: { id: true, fullName: true } });
    const known = new Set(teachers.map((t) => t.id));
    const rows = await this.prisma.session.findMany({ where: { date: dateToDb(date) }, include: { class: { select: { name: true } }, vehicle: { select: { plateNumber: true, name: true } }, student: { select: { fullName: true } }, participants: { select: { kind: true, studentId: true } }, attendance: { select: { id: true } } } });
    const sessions = rows.filter((r) => r.teacherId && known.has(r.teacherId)).map((r) => {
      const n = r.participants.filter((p) => p.kind === 'participant').length;
      return { id: r.id, teacher: r.teacherId!, vehicle: r.vehicleId ?? 0, a: toMinutes(r.startTime), b: toMinutes(r.endTime), start: r.startTime, end: r.endTime, type: r.type, content: r.content ?? '',
        who: r.student ? r.student.fullName : n ? `${n} học viên` : `Cả lớp ${r.class?.name ?? ''}`, vehicle_name: xeLabel(r.vehicle), locked: r.attendance.length > 0, students: r.studentId ? [r.studentId] : r.participants.filter((p) => p.kind === 'participant').map((p) => p.studentId) };
    });
    const dow = weekdayOf(date);
    const slots = await this.prisma.teacherSlot.findMany({ where: { status: 'approved', dateFrom: { lte: dateToDb(date) }, dateTo: { gte: dateToDb(date) } } });
    const blocks: any[] = [], windows: Record<number, number[][]> = {};
    for (const s of slots) {
      if (!known.has(s.teacherId) || (s.weekdays && !s.weekdays.split(',').map(Number).includes(dow))) continue;
      const a = toMinutes(s.timeFrom), b = toMinutes(s.timeTo);
      if (s.slotType === 'unavailable') blocks.push({ teacher: s.teacherId, a, b, reason: s.reason ?? '' }); else (windows[s.teacherId] ??= []).push([a, b]);
    }
    const vehicles = (await this.prisma.vehicle.findMany({ orderBy: { plateNumber: 'asc' }, take: 100 })).filter((v) => (v.data as any)?.training_off !== true).map((v) => ({ id: v.id, name: xeLabel(v), hang: (v.licenseClass ?? '').toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean) }));
    return { teachers: teachers.map((t) => ({ id: t.id, name: t.fullName })), sessions, blocks, windows, vehicles, today: nowVN().date, nowMinutes: nowVN().minutes };
  }

  /** Xuất Excel theo bố cục trang tính của trung tâm: giáo viên theo cột; mỗi ngày Sáng/Chiều/Tối + dòng xe; màu theo người sắp lịch. */
  async xlsx(from: string, to: string) {
    if (!isDate(from) || !isDate(to) || from > to || addDays(from, 92) < to) throw new BadRequestException('Khoảng ngày xuất không hợp lệ (tối đa 3 tháng).');
    const teachers = await this.prisma.staff.findMany({ where: { AND: [TEACHER_STAFF], workStatus: 'Đang làm việc' }, orderBy: { fullName: 'asc' } });
    const sessions = await this.prisma.session.findMany({ where: { date: { gte: dateToDb(from), lte: dateToDb(to) } }, orderBy: [{ date: 'asc' }, { startTime: 'asc' }], include: { class: { select: { name: true } }, vehicle: { select: { plateNumber: true } }, student: { include: { owner: { select: { id: true, fullName: true } } } }, participants: true } });
    const leaves = await this.prisma.teacherSlot.findMany({ where: { status: 'approved', slotType: 'unavailable', dateFrom: { lte: dateToDb(to) }, dateTo: { gte: dateToDb(from) } } });
    const ids = teachers.map((t) => t.id); for (const s of sessions) if (s.teacherId && !ids.includes(s.teacherId)) { ids.push(s.teacherId); const t = await this.prisma.staff.findUnique({ where: { id: s.teacherId } }); if (t) teachers.push(t); }
    // Học viên của buổi (flow_session_students): danh sách participants; không có thì học viên đơn của buổi thực hành
    const studentsOf = (s: (typeof sessions)[number]) => { const p = [...new Set(s.participants.filter((x) => x.kind === 'participant').map((x) => x.studentId))]; return p.length ? p : s.studentId ? [s.studentId] : []; };
    const singles = [...new Set(sessions.map(studentsOf).filter((a) => a.length === 1).map((a) => a[0]))];
    const studs = new Map((await this.prisma.student.findMany({ where: { id: { in: singles } }, select: { id: true, fullName: true, dob: true, phone: true, ownerId: true } })).map((x) => [x.id, x]));
    const sched = new Map((await this.prisma.staff.findMany({ where: { role: 'sap_lich', workStatus: 'Đang làm việc' }, select: { id: true, fullName: true } })).map((x) => [x.id, x.fullName]));
    const ownerOf = (s: (typeof sessions)[number]) => { const a = studentsOf(s); const o = a.length === 1 ? studs.get(a[0])?.ownerId : 0; return o && sched.has(o) ? o : 0; };
    const owners = [...new Set(sessions.map(ownerOf).filter(Boolean))].sort((a, b) => a - b).map((id) => [id, sched.get(id)!] as [number, string]);
    const palette = ['FFF2CC', 'F8CBAD', 'BDD7EE', 'C6E0B4', 'E4D2F2', 'FFD966', 'F4B183', '9DC3E6', 'A9D18E', 'D5B8EA', 'F6E1A4', 'FFCCCC'];
    const color = new Map(owners.map(([id], i) => [id, palette[i % palette.length]]));
    const parts: [string, number, number[]][] = [['Sáng', 0, [420, 660]], ['Chiều', 720, [780, 1020]], ['Tối', 1050, [1080, 1260]]];
    const partOf = (m: number) => parts.reduce((acc, p) => (m >= p[1] ? p[0] : acc), 'Sáng');
    const wb = new ExcelJS.Workbook(); const dn = ['', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
    const border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } } as const;
    const months = new Map<string, string[]>();
    for (let d = from; d <= to; d = addDays(d, 1)) { const k = d.slice(0, 7); months.set(k, [...(months.get(k) ?? []), d]); }
    for (const [ym, days] of months) {
      const [y, m] = ym.split('-'); const ws = wb.addWorksheet(`T${+m}-${y}`, { views: [{ state: 'frozen', xSplit: 2, ySplit: 0 }] });
      ws.getColumn(1).width = 12; ws.getColumn(2).width = 8; teachers.forEach((_, i) => (ws.getColumn(3 + i).width = 36));
      ws.getCell('A1').value = `LỊCH TỔNG THÁNG ${+m}/${y}`; ws.getCell('A1').font = { bold: true, size: 14 };
      ws.getCell('A2').value = 'Chú thích màu (theo người sắp lịch phụ trách):'; ws.getCell('A2').font = { bold: true };
      let r = 3; for (const [id, name] of owners) { const c = ws.getCell(r++, 3); c.value = name; c.font = { bold: true }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + color.get(id) } }; c.border = border; }
      ws.getCell(r++, 3).value = 'Chưa gán người phụ trách / cả lớp';
      for (let c = 1; c <= 2 + teachers.length; c++) ws.getCell(r, c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF00E5E5' } }; ws.getRow(r++).height = 6;
      ws.getCell(r, 2).value = 'Buổi'; teachers.forEach((t, i) => (ws.getCell(r, 3 + i).value = t.fullName));
      for (let c = 1; c <= 2 + teachers.length; c++) { const cell = ws.getCell(r, c); cell.font = { bold: true }; cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }; cell.border = border; cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDDEBF7' } }; } r++;
      ws.views = [{ state: 'frozen', xSplit: 2, ySplit: r }];
      teachers.forEach((t, i) => { const c = ws.getCell(r, 3 + i); c.value = t.phone ?? ''; c.alignment = { horizontal: 'center' }; c.font = { size: 9 }; c.border = border; }); r++;
      for (const day of days) {
        const top = r; const dw = weekdayOf(day); const label = `${dn[dw]} (${+day.slice(8)}/${+day.slice(5, 7)})`;
        for (const [pname, , win] of parts) {
          ws.getCell(r, 2).value = pname; ws.getCell(r, 2).alignment = { horizontal: 'center', vertical: 'middle' }; ws.getCell(r, 2).border = border; ws.getCell(r, 2).font = { size: 9 };
          let lines = 3;
          teachers.forEach((t, i) => {
            const list = sessions.filter((s) => dbToDate(s.date) === day && s.teacherId === t.id && partOf(toMinutes(s.startTime)) === pname);
            const lv = leaves.filter((l) => l.teacherId === t.id && dbToDate(l.dateFrom) <= day && dbToDate(l.dateTo) >= day && (!l.weekdays || l.weekdays.split(',').map(Number).includes(dw)) && toMinutes(l.timeFrom) < win[1] && toMinutes(l.timeTo) > win[0]);
            const cell = ws.getCell(r, 3 + i); cell.border = border; cell.alignment = { wrapText: true, vertical: 'middle', horizontal: list.length || !lv.length ? 'left' : 'center' };
            if (list.length) {
              const txt = list.map((s) => { const ids = studentsOf(s), st = ids.length === 1 ? studs.get(ids[0]) : undefined; const dob = st?.dob ? dbToDate(st.dob).split('-').reverse().join('/') : ''; return [`${s.startTime}–${s.endTime}`, st ? st.fullName : ids.length ? `${ids.length} học viên` : 'Cả lớp', dob, s.class?.name ?? '', st?.phone ?? '', s.content || s.type].map((x) => String(x ?? '').trim()).filter(Boolean).join(' - '); }).concat(lv.map((l) => `Nghỉ (${l.timeFrom}–${l.timeTo})`)).join('\n');
              cell.value = txt; lines = Math.max(lines, txt.split('\n').length + Math.floor(txt.length / 38));
              const o = list.map(ownerOf).find(Boolean); if (o) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + color.get(o) } };
            } else if (lv.length) { cell.value = 'NGHỈ ' + lv.map((l) => `${l.timeFrom}–${l.timeTo}`).join(' '); cell.font = { bold: true }; cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9D9D9' } }; }
          });
          ws.getRow(r).height = Math.max(45, 13.5 * lines); r++;
        }
        ws.getCell(r, 2).value = 'Xe'; ws.getCell(r, 2).border = border; ws.getCell(r, 2).font = { size: 9 }; ws.getCell(r, 2).alignment = { horizontal: 'center' };
        teachers.forEach((t, i) => { const c = ws.getCell(r, 3 + i); c.value = [...new Set(sessions.filter((s) => dbToDate(s.date) === day && s.teacherId === t.id && s.vehicle).map((s) => s.vehicle!.plateNumber))].join(', '); c.border = border; c.font = { size: 9 }; c.alignment = { horizontal: 'center', wrapText: true }; });
        ws.getRow(r).height = 18; ws.mergeCells(top, 1, r, 1); const dc = ws.getCell(top, 1); dc.value = label; dc.font = { bold: true }; dc.alignment = { horizontal: 'center', vertical: 'middle' }; dc.border = border; r++;
      }
    }
    return Buffer.from(await wb.xlsx.writeBuffer());
  }
}

@Controller('board') @OfficeOnly()
export class BoardController {
  constructor(private s: BoardService) {}
  @Get() day(@Query('date') date: string) { return this.s.day(date || nowVN().date); }
  @Get('export.xlsx') async xlsx(@Query('from') from: string, @Query('to') to: string, @Res() res: Response) {
    const buf = await this.s.xlsx(from, to);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="lich-tong-${from.replace(/-/g, '')}-${to.replace(/-/g, '')}.xlsx"`);
    res.send(buf);
  }
}
@Module({ imports: [SessionsModule], controllers: [BoardController], providers: [BoardService] })
export class BoardModule {}
