/** Kỳ thi sát hạch chính thức (port của views/sat-hach.php + biz_exam_create / biz_exam_results). */
import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, NotFoundException, Param, ParseIntPipe, Post, Query, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { AnyFilesInterceptor } from '@nestjs/platform-express';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../common/audit.service';
import { ScopeService } from '../common/scope.service';
import { PrivateFilesService } from '../common/private-files.service';
import { Access, CurrentUser, StaffOnly } from '../auth/decorators';
import { AuthUser } from '../auth/access';
import { dateToDb, dbToDate, isDate, nowVN } from '../common/time';
import { sanitizeText } from '../common/fee-schedule';
import { withNamedLock } from '../common/lock';
import { EXAM_PARTS } from '../common/class-rules';
import { StudentFormService } from './student-form.service';
import { SettingsService } from '../common/settings.service';
import { paidAmount } from '../common/student-rules';
import { EXAM_EXCLUDED_STATUSES, EXAM_POLICY_KEY, ExamPolicy, debtOf, examIssues, normalizeExamPolicy } from '../common/exam-policy';
import { AdminOnly } from '../auth/decorators';
import { Put } from '@nestjs/common';

const fail = (m: string): never => { throw new BadRequestException(m); };
const dataOf = (s: any): Record<string, any> => (s?.data && typeof s.data === 'object' && !Array.isArray(s.data) ? { ...s.data } : {});
const ALL = Object.fromEntries(EXAM_PARTS) as Record<string, string>;
const RESULT = ['dat', 'khong_dat', 'vang'];

@Injectable()
export class ExamService {
  constructor(private prisma: PrismaService, private audit: AuditService, private scope: ScopeService, private files: PrivateFilesService, private form: StudentFormService, private settings: SettingsService) {}
  private async token(u: AuthUser) { const token = randomBytes(16).toString('hex'); await this.prisma.businessToken.create({ data: { token, actionName: 'exam', accountId: u.accountId } }); return token; }
  private async consume(tx: any, tok: string) { if (!/^[a-f0-9]{32}$/.test(tok) || (await tx.businessToken.deleteMany({ where: { token: tok } })).count === 0) fail('Biểu mẫu đã xử lý hoặc hết hạn.'); }
  private async visibleStudents(u: AuthUser) { const vis = await this.scope.visibleClassIds(u); return this.prisma.student.findMany({ where: vis === null ? {} : { classId: { in: vis.length ? vis : [0] } }, orderBy: { fullName: 'asc' }, select: { id: true, fullName: true } }); }
  /** biz_exam_parts: phần thi của học viên (bản chốt → lớp → tất cả). */
  private async partsOf(db: any, s: any): Promise<string[]> {
    const snap = dataOf(s).exam_parts_snapshot; if (Array.isArray(snap) && snap.length) return Object.keys(ALL).filter((k) => snap.includes(k));
    const cls = s.classId ? await db.class.findUnique({ where: { id: s.classId } }) : null, cp = dataOf(cls).exam_parts;
    return Array.isArray(cp) && cp.length ? Object.keys(ALL).filter((k) => cp.includes(k)) : Object.keys(ALL);
  }
  private title = (e: any) => `Sát hạch ${dbToDate(e.examDate)} - ${e.location ?? ''}`;

  async list(u: AuthUser) {
    const vis = new Set((await this.visibleStudents(u)).map((s) => s.id)), all = await this.scope.visibleClassIds(u) === null;
    const exams = await this.prisma.examSession.findMany({ orderBy: [{ examDate: 'desc' }, { id: 'desc' }] });
    const out = [];
    for (const e of exams) {
      const rows = await this.prisma.examResult.findMany({ where: { examSessionId: e.id }, orderBy: [{ studentId: 'asc' }, { attemptNo: 'asc' }] });
      const names = new Map((await this.prisma.student.findMany({ where: { id: { in: rows.map((r) => r.studentId) } }, select: { id: true, fullName: true } })).map((s) => [s.id, s.fullName]));
      const parts: string[] = (e.data as any)?.exam_parts ?? Object.keys(ALL);
      out.push({ id: e.id, title: this.title(e), results: rows.filter((r) => all || vis.has(r.studentId)).map((r) => { const m = (r.data as any) ?? {}; return { student: names.get(r.studentId) ?? '', attempt: r.attemptNo, candidate: m.candidate_no || '—', summary: ((m.exam_parts ?? parts) as string[]).map((p) => `${ALL[p] ?? p}: ${m[p] || '—'}`).join('; '), overall: r.overallResult === 'dat' ? 'Đạt' : 'Không đạt', file: m.evidence_file || 0 }; }) });
    }
    return out;
  }

  /** Điều kiện học phí khi lập đợt thi (cài đặt ở trang Sát hạch): không xét / cảnh báo / chặn. */
  async policy(): Promise<ExamPolicy> { return normalizeExamPolicy(await this.settings.get(EXAM_POLICY_KEY, null)); }
  async savePolicy(u: AuthUser, body: any) {
    const p = normalizeExamPolicy(body);
    await this.settings.set(u, EXAM_POLICY_KEY, p);
    await this.audit.log(u, 'config', 'sat-hach', 0, 'Điều kiện dự thi: học phí còn nợ ' + p.debt).catch(() => undefined);
    return p;
  }
  /** Học phí còn nợ của học viên (tổng học phí trừ số đã thu). */
  private async debtOfStudent(s: any): Promise<number> {
    const a = await this.prisma.payment.aggregate({ where: { studentId: s.id }, _sum: { amount: true }, _count: { _all: true } }), d = dataOf(s);
    return debtOf(Number(s.tuitionTotal), paidAmount(d.openingPaid, Number(a._sum.amount ?? 0), a._count._all, d.paidLegacy));
  }

  /** Danh sách chọn dự thi: mỗi học viên kèm đủ điều kiện hay chưa, lý do thiếu và lưu ý học phí. */
  async createForm(u: AuthUser) {
    const vis = await this.scope.visibleClassIds(u), policy = await this.policy();
    const students = await this.prisma.student.findMany({ where: { ...(vis === null ? {} : { classId: { in: vis.length ? vis : [0] } }), status: { notIn: EXAM_EXCLUDED_STATUSES } }, orderBy: { fullName: 'asc' }, include: { class: { select: { name: true } } } });
    const out: any[] = [];
    for (let i = 0; i < students.length; i += 8) {
      out.push(...(await Promise.all(students.slice(i, i + 8).map(async (s) => {
        const e = await this.form.eligibilityOf(s), debt = await this.debtOfStudent(s), iss = examIssues(policy, e, debt);
        return { id: s.id, name: s.fullName, code: s.profileCode ?? '', license: s.licenseClass ?? '', className: s.class?.name ?? '', status: s.status, ready: iss.blockers.length === 0, reasons: iss.blockers, warnings: iss.warnings };
      }))));
    }
    out.sort((a, b) => Number(b.ready) - Number(a.ready) || a.name.localeCompare(b.name, 'vi'));
    return { token: await this.token(u), policy, students: out };
  }

  async create(u: AuthUser, b: Record<string, any>) {
    const policy = await this.policy();
    const date = String(b.ngay_thi ?? ''), place = sanitizeText(b.dia_diem).slice(0, 255);
    if (!isDate(date)) fail('Ngày không hợp lệ: ngay_thi.');
    if (!place) fail('Vui lòng kiểm tra dia_diem.');
    const raw = b.hoc_vien_ids; if (raw !== undefined && !Array.isArray(raw)) fail('Danh sách học viên không hợp lệ.');
    const ids = [...new Set((raw ?? []).map((x: any) => Math.trunc(Number(x))).filter((n: number) => n > 0))] as number[];
    if (!ids.length) fail('Cần chọn học viên dự thi.');
    // R13 (tùy chọn): loại thi, giờ, điểm đón, giấy tờ mang theo — n8n dùng để báo lịch thi.
    const extra: Record<string, any> = {};
    if (b.loai_thi === 'tot_nghiep' || b.loai_thi === 'sat_hach') extra.loai_thi = b.loai_thi;
    if (/^\d{2}:\d{2}$/.test(String(b.gio ?? ''))) extra.gio = String(b.gio);
    const dd = sanitizeText(b.diem_don ?? '').slice(0, 255); if (dd) extra.diem_don = dd;
    const gt = (Array.isArray(b.giay_to_mang_theo) ? b.giay_to_mang_theo : String(b.giay_to_mang_theo ?? '').split(/[,;\n]/)).map((x: unknown) => sanitizeText(x).slice(0, 80)).filter(Boolean).slice(0, 10); if (gt.length) extra.giay_to_mang_theo = gt;
    const id = await withNamedLock(this.prisma, 'student-save', async (tx) => {
      await this.consume(tx, String(b.operation_token ?? ''));
      let parts: string[] | null = null;
      const problems: string[] = [], warns: string[] = [];
      for (const sid of ids) {
        const s = await tx.student.findUnique({ where: { id: sid } });
        if (!s || !(await this.scope.canSeeClass(u, s.classId))) fail('Học viên không hợp lệ hoặc ngoài phạm vi phụ trách.');
        const iss = examIssues(policy, await this.form.eligibilityOf(s), await this.debtOfStudent(s));   // gom lỗi của TẤT CẢ học viên rồi báo một lượt
        if (iss.blockers.length) problems.push(`${s!.fullName}: ${iss.blockers.join('; ')}`);
        if (iss.warnings.length) warns.push(`${s!.fullName}: ${iss.warnings.join('; ')}`);
        const p = await this.partsOf(tx, s); if (parts === null) parts = p; if (p.join() !== parts.join()) fail('Tạo các đợt riêng cho chương trình có phần thi khác nhau.');
      }
      if (problems.length) fail(problems.join('\n'));
      const ex = await tx.examSession.create({ data: { examDate: dateToDb(date), location: place, data: { hoc_vien_ids: ids, exam_parts: parts, ...extra } } });
      await this.audit.log(u, 'create', 'sat-hach', ex.id, `Sát hạch ${date} - ${place}`);
      return { id: ex.id, warns };
    });
    return { id: id.id, message: 'Đã lưu nghiệp vụ.' + (id.warns.length ? ' Lưu ý học phí: ' + id.warns.join(' | ') : '') };
  }

  async resultsForm(u: AuthUser, id: number) {
    const e = await this.prisma.examSession.findUnique({ where: { id } });
    if (!e) throw new NotFoundException('Không tìm thấy đợt thi.');
    const vis = await this.visibleStudents(u), visIds = new Set(vis.map((s) => s.id)), all = (await this.scope.visibleClassIds(u)) === null, d = (e.data as any) ?? {};
    const members = ((d.hoc_vien_ids ?? []) as number[]).filter((s) => all || visIds.has(s));
    const names = new Map((await this.prisma.student.findMany({ where: { id: { in: members } }, select: { id: true, fullName: true } })).map((s) => [s.id, s.fullName]));
    const parts: string[] = Array.isArray(d.exam_parts) && d.exam_parts.length ? d.exam_parts : Object.keys(ALL);
    return { token: await this.token(u), title: this.title(e), id, students: members.map((s) => ({ id: s, name: names.get(s) ?? '' })), parts: parts.map((p) => [p, ALL[p] ?? p]) };
  }

  async saveResults(u: AuthUser, b: Record<string, any>, files: Express.Multer.File[]) {
    const exId = Number(b.exam_id) || 0, today = nowVN().date;
    const saved = await withNamedLock(this.prisma, 'student-save', async (tx) => {
      await this.consume(tx, String(b.operation_token ?? ''));
      const e = exId ? await tx.examSession.findUnique({ where: { id: exId } }) : null; if (!e) fail('Mã đối tượng không hợp lệ: exam_id');
      const date = dbToDate(e!.examDate), d = (e!.data as any) ?? {}, members: number[] = d.hoc_vien_ids ?? [];
      if (!isDate(date) || date > today) fail('Chưa đến ngày thi.');
      const parts: string[] = Array.isArray(d.exam_parts) && d.exam_parts.length ? d.exam_parts : Object.keys(ALL);
      const results = b.ket_qua && typeof b.ket_qua === 'object' ? b.ket_qua : {}; if (!Object.keys(results).length) fail('Cần nhập kết quả.');
      const created: string[] = [], out: number[] = [];
      try {
        for (const [k, data] of Object.entries<any>(results)) {
          const sid = Number(k); const s = sid ? await tx.student.findUnique({ where: { id: sid } }) : null;
          if (!s || !(await this.scope.canSeeClass(u, s.classId))) fail('Học viên không hợp lệ hoặc ngoài phạm vi phụ trách.');
          if (!members.includes(sid) || typeof data !== 'object') fail('Học viên không thuộc đợt thi.');
          const a = String(data.lan_thi ?? ''); if (!/^[1-9][0-9]{0,2}$/.test(a)) fail('Lần thi không hợp lệ.');
          const attempt = Number(a), last = await tx.examResult.findFirst({ where: { studentId: sid }, orderBy: [{ attemptNo: 'desc' }, { id: 'desc' }] });
          if (last) { if (last.overallResult === 'dat') fail('Hồ sơ đã thi đạt; không lập thi lại để ghi đè kết quả đạt.'); if (attempt !== last.attemptNo + 1) fail('Lần thi lại phải tiếp nối lịch sử đã ghi.'); }
          if (await tx.examResult.findFirst({ where: { examSessionId: exId, studentId: sid, attemptNo: attempt } })) fail('Kết quả lần thi này đã ghi. Không ghi đè lịch sử.');
          const meta: Record<string, any> = { lan_thi: attempt, dot_thi_id: exId, hoc_vien_id: sid, exam_parts: parts, exam_date: date, candidate_no: sanitizeText(data.candidate_no).slice(0, 100) };
          let all = true; const scores: Record<string, number> = {};
          for (const p of parts) {
            if (!ALL[p] || !RESULT.includes(String(data[p] ?? ''))) fail('Nhập đầy đủ từng phần kết quả.');
            meta[p] = data[p]; if (data[p] !== 'dat') all = false;
            const sc = data.scores?.[p] ?? ''; if (sc !== '') { const n = Number(sc); if (typeof sc === 'object' || !Number.isFinite(n) || n < 0 || n > 100) fail('Điểm từng phần phải từ 0–100.'); scores[p] = n; }
          }
          meta.scores = scores; meta.ket_qua_chung = all ? 'dat' : 'khong_dat';
          const f = files.find((x) => x.fieldname === 'evidence_' + sid && x.size > 0);
          meta.evidence_file = f ? await this.files.store(tx, f.buffer, f.originalname || 'ket-qua', 'student', sid, u.entityId, created) : 0;
          const r = await tx.examResult.create({ data: { examSessionId: exId, studentId: sid, overallResult: meta.ket_qua_chung, attemptNo: attempt, data: meta } });
          if (all && s!.status !== 'Đã cấp GPLX') await tx.student.update({ where: { id: sid }, data: { status: 'Đã thi đạt' } });
          await this.audit.log(u, 'create', 'sat-hach', r.id, `Kết quả ${s!.fullName} - lần ${attempt}`, meta); out.push(r.id);
        }
      } catch (e) { await this.files.cleanup(created); throw e; }
      return out;
    });
    return { ids: saved, message: 'Đã lưu nghiệp vụ.' };
  }
}

@Controller('sat-hach')
@StaffOnly()
@Access('sat-hach')
export class ExamController {
  constructor(private s: ExamService) {}
  @Get() list(@CurrentUser() u: AuthUser) { return this.s.list(u); }
  @Get('form') form(@CurrentUser() u: AuthUser) { return this.s.createForm(u); }
  @Get('policy') policy() { return this.s.policy(); }
  @Put('policy') @AdminOnly() savePolicy(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.savePolicy(u, b); }
  @Post('create') create(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.create(u, b); }
  @Get('results-form/:id') resultsForm(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.resultsForm(u, id); }
  @Post('results') @UseInterceptors(AnyFilesInterceptor({ limits: { fileSize: 15 * 1024 * 1024 } })) results(@CurrentUser() u: AuthUser, @Body() b: any, @UploadedFiles() f: Express.Multer.File[]) { return this.s.saveResults(u, b, f ?? []); }
}
