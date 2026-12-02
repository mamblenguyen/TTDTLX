/** Cổng thông tin học viên (port của views/hoc-vien-portal.php) + chọn lần ghi danh (views/chon-ghi-danh.php). */
import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, Post } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ProgressService } from '../common/progress.service';
import { AuditService } from '../common/audit.service';
import { CurrentUser, StudentOnly } from '../auth/decorators';
import { AuthUser, isStudent } from '../auth/access';
import { addDays, dbToDate, nowVN } from '../common/time';
import { itemPercent, itemText } from '../common/progress-view';
import { SessionsService } from '../sessions/sessions.service';
import { PickupService } from '../sessions/pickup.service';
import { EnrollmentService } from './enrollment.service';
import { StudentFormService } from './student-form.service';

const PARTS = ['ly_thuyet', 'mo_phong', 'sa_hinh', 'duong_truong'];

const UNIT_LABEL: Record<string, string> = { buoi: 'buổi', gio: 'giờ', km: 'km', ngay: 'ngày' };

@Injectable()
export class PortalService {
  constructor(private prisma: PrismaService, private progress: ProgressService, private sessions: SessionsService, private form: StudentFormService, private enroll: EnrollmentService, private audit: AuditService, private pickup: PickupService) {}

  async home(u: AuthUser) {
    if (!isStudent(u)) throw new ForbiddenException('Dành cho học viên.');
    const s = await this.prisma.student.findUnique({ where: { id: u.entityId }, include: { class: { select: { name: true } } } });
    if (!s) throw new ForbiddenException('Không tìm thấy hồ sơ học viên.');
    const d = ((s.data as any) ?? {}) as Record<string, any>, today = nowVN().date;
    const enrollments = (await this.enroll.enrollmentsOf(this.prisma, s)).map((e: any) => ({ id: e.id, label: `${e.profileCode ?? ''} — ${e.licenseClass ?? ''}` }));
    const fees = (await this.form.detail(u, s.id)).fees;
    const upcoming = (await this.sessions.list(u, { from: today, to: addDays(today, 365) })).slice(0, 10).map((x) => ({ id: x.id, date: x.date, start: x.start, end: x.end, content: `${x.type} · ${x.content ?? ''}`, teacher: x.teacherName || '—', location: x.location || '—' }));
    // buổi sân thô / cảm ứng của học viên ở tỉnh: kèm thông tin rước (đã ghép buổi DAT nào, điểm đón, thầy đón) ngay trong lịch
    const pkRows = upcoming.length ? await this.prisma.session.findMany({ where: { id: { in: upcoming.map((x) => x.id) } }, select: { id: true, type: true, category: true, date: true, studentId: true, participants: { select: { kind: true, studentId: true } } } }) : [];
    const pkInfo = await this.pickup.infoFor(u, pkRows).catch(() => new Map());
    for (const x of upcoming as any[]) { const p = pkInfo.get(x.id); if (p?.source?.length) x.pickup = p.source[0]; }
    const feedback = (await this.prisma.studentFeedback.findMany({ where: { studentId: s.id }, orderBy: { id: 'desc' }, take: 5 })).map((f) => ({ date: dbToDate(f.feedbackDate), status: f.completionStatus ?? '', content: f.content }));
    const prog = await this.progress.forStudent(s.id);
    const results = (await this.prisma.examResult.findMany({ where: { studentId: s.id }, orderBy: [{ attemptNo: 'asc' }, { id: 'asc' }] })).map((r) => { const m = (r.data as any) ?? {}; return { attempt: r.attemptNo, cells: [...PARTS.map((k) => (m[k] === 'dat' ? 'Đạt' : 'Không đạt')), r.overallResult === 'dat' ? 'Đạt' : 'Không đạt'] }; });
    const pending = await this.prisma.request.count({ where: { studentId: s.id, status: 'pending' } });
    return { enrollments, selected: s.id, csrfNeeded: enrollments.length > 1, code: s.profileCode ?? '', license: s.licenseClass ?? '', status: s.status, debt: Math.max(0, fees.total - fees.paid), name: s.fullName, className: s.class?.name ?? 'Chưa xếp lớp', gks: d.gks_han ? 'Có hạn đến ' + d.gks_han : 'Chưa cập nhật',
      upcoming, feedback, progress: (prog?.items ?? []).map((p) => { const need = Number(p.row.so_luong), hn = Number(p.row.gio_kem), left = Math.max(0, need - p.value), hl = Math.max(0, hn - p.hours), n = (v: number) => String(Math.round(v * 100) / 100).replace('.', ','); return { name: p.row.ten + (p.row.bat_buoc ? '' : ' (tự chọn)'), required: !!p.row.bat_buoc, text: p.tracked ? itemText(p) : 'Theo dõi ngoài hệ thống', pct: p.tracked ? itemPercent(p) : null, remain: !p.tracked ? '' : !p.row.bat_buoc ? 'Tự chọn' : (left > 0 || hl > 0) ? 'Còn thiếu ' + [left > 0 ? n(left) + ' ' + (UNIT_LABEL[p.row.don_vi] ?? p.row.don_vi) : '', hl > 0 ? n(hl) + ' giờ' : ''].filter(Boolean).join(' · ') : 'Đã đủ' }; }), fees, results, pending };
  }

  /** Học viên chuyển sang lần ghi danh khác của chính mình (cùng person_id). */
  async choose(u: AuthUser, b: { enrollment_id?: any }) {
    if (!isStudent(u)) throw new ForbiddenException('Không thể chuyển hồ sơ.');
    const id = Number(b.enrollment_id) || 0, cur = await this.prisma.student.findUnique({ where: { id: u.entityId } });
    if (!cur || !(await this.enroll.enrollmentsOf(this.prisma, cur)).some((e: any) => e.id === id)) throw new BadRequestException('Hồ sơ không thuộc tài khoản này.');
    await this.prisma.account.update({ where: { id: u.accountId }, data: { entityId: id } });
    await this.audit.log(u, 'update', 'chon-ghi-danh', id, 'Chọn lần ghi danh');
    return { ok: true };
  }
}

@Controller('portal')
@StudentOnly()
export class PortalController {
  constructor(private s: PortalService) {}
  @Get() home(@CurrentUser() u: AuthUser) { return this.s.home(u); }
  @Post('enrollment') choose(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.choose(u, b); }
}
