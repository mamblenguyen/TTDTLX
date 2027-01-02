/** Theo dõi tiến độ học (port của views/tien-do.php + flow_render_progress_detail). */
import { Controller, ForbiddenException, Get, Injectable, NotFoundException, Param, ParseIntPipe } from '@nestjs/common';
import { xeLabel } from '../common/xe-label';
import { PrismaService } from '../prisma/prisma.service';
import { ScopeService } from '../common/scope.service';
import { ProgressService } from '../common/progress.service';
import { CurrentUser, StaffOnly } from '../auth/decorators';
import { AuthUser, isStudent } from '../auth/access';
import { dateToDb, dbToDate, nowVN } from '../common/time';
import { overallPercent } from '../common/progress';
import { findItem, itemPercent, itemStatus, itemText, mandatoryCount } from '../common/progress-view';
import { flowNum } from '../common/teacher-load';
import { RESULT_OPTIONS } from '../common/attendance';
import { eligible, RowSession } from '../common/rules';
import { categoryOf, categoryLabel } from '../common/rules';
import { SettingsService } from '../common/settings.service';
import { SCHOOLS_KEY, normalizeSchools, truongCuaHocVien } from '../common/schools';
import { truongCuaKhoa } from '../common/khoa-info';
import { StudentFormService } from './student-form.service';

const bar = (it: any) => (it ? { pct: itemPercent(it), text: itemText(it) } : null);

@Injectable()
export class TienDoService {
  constructor(private prisma: PrismaService, private scope: ScopeService, private progress: ProgressService, private form: StudentFormService, private settings: SettingsService) {}

  async list(u: AuthUser) {
    const vis = await this.scope.visibleClassIds(u);
    const students = await this.prisma.student.findMany({ where: vis === null ? {} : { classId: { in: vis.length ? vis : [0] } }, orderBy: { fullName: 'asc' }, include: { class: { select: { name: true } } } });
    const rows = [];
    for (const s of students) {
      const e = await this.form.eligibilityOf(s), items = e.prog?.items ?? [], hasRows = !!e.prog?.rows.length;
      rows.push({ id: s.id, name: s.fullName, code: s.profileCode ?? '', license: s.licenseClass ?? '', className: s.class?.name ?? 'Chưa xếp lớp', overall: overallPercent(items), badge: hasRows ? mandatoryCount(items) : null, lt: bar(findItem(items, 'ly_thuyet')), dat: bar(findItem(items, 'duong_truong')), profileOk: e.profileOk, ready: e.ready, status: s.status, tk: String(((s.data as any) ?? {}).tkTreoGio?.trang_thai ?? '') });
    }
    return { rows };
  }

  async detail(u: AuthUser, id: number) {
    const s = await this.prisma.student.findUnique({ where: { id }, include: { class: { select: { name: true } } } });
    if (!s) throw new NotFoundException('Không tìm thấy học viên.');
    if (!(await this.scope.canSeeStudent(u, s))) throw new ForbiddenException('Không tìm thấy học viên hoặc bạn không có quyền thao tác hồ sơ này.');
    const e = await this.form.eligibilityOf(s), items = e.prog?.items ?? [];
    const att = await this.prisma.attendance.findMany({ where: { studentId: id }, orderBy: [{ session: { date: 'desc' } }, { sessionId: 'desc' }], take: 200, include: { session: { include: { teacher: { select: { fullName: true } }, vehicle: { select: { plateNumber: true, name: true } } } } } });
    const tenXe = (v: { plateNumber: string; name: string | null } | null) => (isStudent(u) ? v?.plateNumber : xeLabel(v)) || '—';
    const label = (x: any) => categoryLabel(categoryOf(x.type, x.content, x.category)) || x.content || x.type;
    const done = att.map((a) => ({ id: a.sessionId, date: dbToDate(a.session.date), start: a.session.startTime, end: a.session.endTime, label: label(a.session), teacher: a.session.teacher?.fullName || '—', vehicle: tenXe(a.session.vehicle), present: a.attendanceStatus === 'co_mat',
      hours: flowNum(Number(a.hours)), km: Number(a.distanceKm) > 0 ? flowNum(Number(a.distanceKm)) : '', result: ((RESULT_OPTIONS.find(([k]) => k === a.result)?.[1] ?? '') + (a.note ? ' — ' + a.note : '')) || '—' }));
    const attended = new Set(att.map((a) => a.sessionId));
    const up = await this.prisma.session.findMany({ where: { OR: [{ studentId: id }, { participants: { some: { studentId: id } } }, ...(s.classId ? [{ classId: s.classId }] : [])], date: { gte: dateToDb(nowVN().date) } }, orderBy: [{ date: 'asc' }, { id: 'asc' }], take: 200, include: { participants: true, attendance: { select: { studentId: true } }, teacher: { select: { fullName: true } }, vehicle: { select: { plateNumber: true, name: true } } } });
    const upcoming = [];
    for (const r of up) {
      const by = (k: string) => r.participants.filter((p) => p.kind === k).map((p) => p.studentId);
      const row: RowSession = { id: r.id, label: '', date: dbToDate(r.date), classId: r.classId, teacherId: r.teacherId, vehicleId: r.vehicleId, start: r.startTime, end: r.endTime, room: r.room, studentId: r.studentId, participants: by('participant'), excluded: by('excluded'), guests: by('guest'), attended: r.attendance.map((a) => a.studentId) };
      if (attended.has(r.id) || !eligible(row, { id, name: s.fullName, classId: s.classId, joinedAt: dbToDate(s.classJoinedAt) || null })) continue;
      upcoming.push({ id: r.id, date: dbToDate(r.date), start: r.startTime, end: r.endTime, label: label(r), teacher: r.teacher?.fullName || '—', vehicle: tenXe(r.vehicle) });
      if (upcoming.length >= 30) break;
    }
    return {
      id, name: s.fullName, info: `${s.profileCode ?? ''} · Hạng ${s.licenseClass ?? ''}${s.class?.name ? ' · Lớp ' + s.class.name : ''}${s.currentLicense ? ' · Nâng từ hạng ' + s.currentLicense : ''}`, hasRows: !!e.prog?.rows.length,
      overall: overallPercent(items), ready: e.ready, reasons: e.reasons, status: s.status,
      treoGio: ((s as any).data as any)?.treoGio ?? null,   // học viên tự báo qua tin nhắn, chờ xác nhận
      treoGioBatDau: String(((s as any).data as any)?.treoGioBatDau ?? ''),   // ngày bắt đầu học treo giờ (nhân viên ghi theo sheet hồ sơ)
      coTruong: !!truongCuaHocVien(normalizeSchools(await this.settings.get(SCHOOLS_KEY, null)), await truongCuaKhoa(this.prisma, s.classId), s.data),   // đã biết trường (khóa hoặc hồ sơ)
      tk: ((s as any).data as any)?.tkTreoGio ?? null,   // tài khoản học treo giờ trên website của Bộ: da_co / chua_co (cần cấp) / da_cap
      online: (() => { const o = items.find((p: any) => p.row.loai === 'ly_thuyet_online'); return o ? { required: Number(o.row.so_luong), hours: Number(o.value), done: !!o.ok } : null; })(),
      items: items.map((p) => ({ name: p.row.ten, required: !!p.row.bat_buoc, note: p.row.ghi_chu ?? '', tracked: p.tracked, text: p.tracked ? itemText(p) : 'Theo dõi ngoài hệ thống', pct: p.tracked ? itemPercent(p) : null, status: itemStatus(p) })),
      done, upcoming,
    };
  }
}

@Controller('tien-do')
@StaffOnly()
export class TienDoController {
  constructor(private s: TienDoService) {}
  @Get() list(@CurrentUser() u: AuthUser) { return this.s.list(u); }
  @Get(':id') detail(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.detail(u, id); }
}
