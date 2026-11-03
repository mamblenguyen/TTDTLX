import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, Post, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { AnyFilesInterceptor } from '@nestjs/platform-express';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../common/audit.service';
import { ScopeService } from '../common/scope.service';
import { NotifyService } from '../common/notify.service';
import { PrivateFilesService } from '../common/private-files.service';
import { CurrentUser, StaffOnly } from '../auth/decorators';
import { AuthUser, canAccess, isAdmin, isStudent } from '../auth/access';
import { dateToDb, dbToDate, isDate, nowVN } from '../common/time';
import { sanitizeTextarea, validateSchedule } from '../common/fee-schedule';
import { withNamedLock } from '../common/lock';
import { centsToDecimal, toCents } from '../common/person';
import { paidAmount, studentChanges, studentChecklist } from '../common/student-rules';
import { OP_KINDS, REFUND_METHODS, BRIEF_LABELS, applyBlockers, opFingerprint, parseScheduleLines } from '../common/training-ops';
import { EnrollmentService } from './enrollment.service';
import { StudentFormService } from './student-form.service';

const fail = (m: string): never => { throw new BadRequestException(m); };
const dataOf = (s: any): Record<string, any> => (s?.data && typeof s.data === 'object' && !Array.isArray(s.data) ? { ...s.data } : {});
const text = (b: any, k: string, required: boolean, max: number) => {
  const raw = b?.[k] ?? ''; if (typeof raw === 'object') fail(`Dữ liệu ${k} không hợp lệ.`);
  const v = sanitizeTextarea(raw); if ((required && v === '') || v.length > max) fail(`Vui lòng kiểm tra ${k}.`); return v;
};
const dateIn = (b: any, k: string, required = true) => { const v = text(b, k, required, 10); if (v && !isDate(v)) fail(`Ngày không hợp lệ: ${k}.`); return v; };
const idIn = (b: any, k: string, required = true): number => { const v = b?.[k]; if (!required && (v === undefined || v === '' || v === 0 || v === '0')) return 0; if (typeof v === 'object' || !/^[1-9][0-9]{0,17}$/.test(String(v ?? ''))) fail('Mã đối tượng không hợp lệ: ' + k); return Number(v); };
const stateFp = (s: any) => opFingerprint({ classId: s.classId, licenseClass: s.licenseClass, tuitionTotal: s.tuitionTotal, feeSchedule: s.feeSchedule, status: s.status });

/** Phụ lục / điều chỉnh đào tạo: mọi thay đổi hợp đồng, học phí, trạng thái sau khi vào học đi qua đề nghị rồi mới được duyệt. */
@Injectable()
export class TrainingOpsService {
  constructor(private prisma: PrismaService, private audit: AuditService, private scope: ScopeService, private notify: NotifyService, private files: PrivateFilesService, private enroll: EnrollmentService, private form: StudentFormService) {}

  private module(u: AuthUser, slug = 'dieu-chinh-dao-tao', admin = true) {
    if (isStudent(u) || !canAccess(u, slug) || (admin && !isAdmin(u))) throw new ForbiddenException('Bạn không có quyền thực hiện nghiệp vụ này.');
  }
  private async token(u: AuthUser) { const token = randomBytes(16).toString('hex'); await this.prisma.businessToken.create({ data: { token, actionName: 'training', accountId: u.accountId } }); return token; }
  private async consume(tx: any, b: any) {
    const tok = String(b?.operation_token ?? '');
    if (!/^[a-f0-9]{32}$/.test(tok) || (await tx.businessToken.deleteMany({ where: { token: tok } })).count === 0) fail('Biểu mẫu đã xử lý hoặc hết hạn.');
  }
  private async student(u: AuthUser, db: any, id: number) {
    const s = id ? await db.student.findUnique({ where: { id } }) : null;
    if (!s) fail('Mã đối tượng không hợp lệ: student_id');
    if (!(await this.scope.canSeeClass(u, s.classId))) fail('Học viên ngoài phạm vi phụ trách.');
    return s;
  }

  async overview(u: AuthUser) {
    this.module(u);
    const vis = await this.scope.visibleClassIds(u);
    const students = (await this.prisma.student.findMany({ orderBy: { fullName: 'asc' }, select: { id: true, fullName: true, classId: true } })).filter((s) => vis === null || (s.classId && vis.includes(s.classId)));
    const classes = await this.prisma.class.findMany({ where: vis === null ? {} : { id: { in: vis.length ? vis : [0] } }, orderBy: { name: 'asc' }, select: { id: true, name: true } });
    const ops = await this.prisma.businessOperation.findMany({ where: { kind: { not: 'schedule' } }, orderBy: { id: 'desc' }, take: 200 });
    const stuNames = new Map((await this.prisma.student.findMany({ where: { id: { in: ops.map((o) => o.entityId) } }, select: { id: true, fullName: true } })).map((s) => [s.id, s.fullName]));
    const clsNames = new Map(classes.map((c) => [c.id, c.name]));
    return {
      token: await this.token(u), today: nowVN().date, pending: ops.filter((o) => o.status === 'pending').map((o) => ({ id: o.id, student: stuNames.get(o.entityId) ?? '', kind: o.kind, status: o.status })), students: students.map((s) => ({ id: s.id, name: s.fullName })), classes: classes.map((c) => ({ id: c.id, name: c.name })),
      rows: ops.map((o) => {
        const d: any = o.payload && typeof o.payload === 'object' ? o.payload : {};
        const brief = BRIEF_LABELS.filter(([k]) => d[k] !== undefined && d[k] !== null).map(([k, l]) => `${l}: ${k === 'class_id' ? clsNames.get(Number(d[k])) ?? '' : d[k]}`).join('; ');
        return { id: o.id, student: stuNames.get(o.entityId) ?? '', kind: o.kind, status: o.status, brief, reason: o.reason, fileId: o.privateFileId };
      }),
    };
  }

  /** biz_training_propose */
  async propose(u: AuthUser, b: any, files: Express.Multer.File[]) {
    this.module(u);
    const created: string[] = [];
    try {
      return await withNamedLock(this.prisma, 'student-save', async (tx) => {
        await this.consume(tx, b);
        const sid = idIn(b, 'student_id', false), s = await this.student(u, tx, sid);
        const kind = text(b, 'kind', true, 30), reason = text(b, 'reason', true, 3000);
        if (!(OP_KINDS as readonly string[]).includes(kind)) fail('Loại nghiệp vụ không hợp lệ.');
        const payload: Record<string, any> = { fingerprint: stateFp(s), date: dateIn(b, 'effective_date'), before: { classId: s.classId, licenseClass: s.licenseClass, tuitionTotal: Number(s.tuitionTotal), feeSchedule: s.feeSchedule, status: s.status } };
        if (kind === 'transfer') {
          payload.class_id = idIn(b, 'class_id', false);
          await this.enroll.checkClass(u, tx, payload.class_id, s.licenseClass ?? '', sid);
          if (payload.class_id === (s.classId ?? 0)) fail('Học viên đã ở lớp này.');
        }
        if (kind === 'fee') {
          this.module(u, 'hoc-phi', false);
          const cents = toCents(b.tuition ?? ''); if (!cents.ok) return fail(cents.error);
          payload.tuition = centsToDecimal(cents.value);
          const lines = b.schedule_lines !== undefined ? parseScheduleLines(b.schedule_lines) : null; if (lines && !lines.ok) return fail(lines.error);
          const dates = lines ? lines.dates : b.fee_dates ?? [], amounts = lines ? lines.amounts : b.fee_amounts ?? [];
          const sch = validateSchedule(dates, amounts, Number(payload.tuition)); if (!sch.ok) return fail(sch.error);
          payload.schedule = (sch as any).value;
        }
        if (kind === 'refund') {
          this.module(u, 'hoc-phi', false);
          const cents = toCents(b.amount ?? '', true); if (!cents.ok) return fail(cents.error);
          payload.amount = centsToDecimal(cents.value); payload.reference = text(b, 'reference', true, 100);
          const dup = (await tx.businessOperation.findMany({ where: { entityId: sid, kind: 'refund', status: { in: ['pending', 'applied'] } } })).some((o: any) => o.payload?.reference === payload.reference);
          if (dup) fail('Mã giao dịch hoàn tiền đã có đề nghị/chứng từ.');
          payload.method = text(b, 'method', true, 30); if (!REFUND_METHODS.includes(payload.method)) fail('Hình thức không hợp lệ.');
          if (payload.date > nowVN().date) fail('Chỉ ghi nhận khoản đã thực hoàn, không ở tương lai.');
        }
        if (kind === 'license_handover') { payload.recipient = text(b, 'recipient', true, 255); payload.identity = text(b, 'identity', true, 100); }
        const f = files.find((x) => x.fieldname === 'evidence' && x.size > 0);
        const fileId = f ? await this.files.store(tx, f.buffer, f.originalname || 'bang-chung', 'student', sid, u.entityId, created) : 0;
        const signed = await tx.contract.findFirst({ where: { studentId: sid, status: 'signed' }, select: { id: true } });
        if (signed && ['fee', 'transfer', 'withdraw'].includes(kind)) {
          payload.contract_id = signed.id; payload.addendum_no = text(b, 'addendum_no', true, 100);
          if (!fileId) fail('Cần tải phụ lục/biên bản đã ký trước khi thay đổi hợp đồng.');
          const used = (await tx.businessOperation.findMany({ where: { kind: { in: ['fee', 'transfer', 'withdraw'] }, status: { not: 'rejected' } } })).some((o: any) => o.payload?.addendum_no === payload.addendum_no);
          if (used) fail('Số phụ lục đã được sử dụng.');
        }
        const op = await tx.businessOperation.create({ data: { kind, entityId: sid, payload, reason, privateFileId: fileId, requestedBy: u.entityId } });
        await this.audit.log(u, 'create', 'dieu-chinh-dao-tao', op.id, kind, payload);
        return { id: op.id, message: 'Đã lưu nghiệp vụ.' };
      });
    } catch (e) { await this.files.cleanup(created); throw e; }
  }

  /** biz_training_review */
  async review(u: AuthUser, b: any) {
    this.module(u);
    const decision = text(b, 'decision', true, 20); if (!['approve', 'reject'].includes(decision)) fail('Quyết định không hợp lệ.');
    const approved = decision === 'approve', note = text(b, 'review_note', true, 3000), id = idIn(b, 'operation_id', false);
    return withNamedLock(this.prisma, 'student-save', async (tx) => {
      await this.consume(tx, b);
      const op = id ? await tx.businessOperation.findUnique({ where: { id } }) : null;
      if (!op || op.status !== 'pending') return fail('Đề nghị không còn chờ duyệt.');
      const s = await this.student(u, tx, op.entityId);
      const d: Record<string, any> = op.payload && typeof op.payload === 'object' && !Array.isArray(op.payload) ? { ...(op.payload as any) } : (fail('Nội dung đề nghị không hợp lệ.') as never);
      if (approved) {
        if (d.fingerprint !== stateFp(s)) fail('Hồ sơ đã đổi sau khi lập đề nghị. Hãy từ chối và lập đề nghị mới.');
        const today = nowVN().date;
        if (['fee', 'transfer', 'withdraw'].includes(op.kind)) {
          const signedNow = await tx.contract.findFirst({ where: { studentId: s.id, status: 'signed' }, select: { id: true } });
          if (signedNow && !(signedNow.id === Number(d.contract_id ?? 0) && d.addendum_no && op.privateFileId)) fail('Hợp đồng đã ký sau khi lập đề nghị hoặc thiếu phụ lục; cần lập lại đề nghị.');
        }
        if (d.date > today) fail('Chưa đến ngày hiệu lực.');
        if (['transfer', 'reserve', 'withdraw'].includes(op.kind)) { const msg = await this.form.futureSessionsMessage(tx, s.id, s.classId); if (msg) fail(msg); }
        const sd = dataOf(s), state = s.status as string;
        const payments = await tx.payment.aggregate({ where: { studentId: s.id }, _sum: { amount: true }, _count: { _all: true } });
        const paid = paidAmount(sd.openingPaid, Number(payments._sum.amount ?? 0), payments._count._all, sd.paidLegacy);
        const photo = !!s.photoFileId || !!sd.anh_the_private || !!(sd.nhan_truc_tiep?.['Ảnh 3×4'] && (!('verified' in sd.nhan_truc_tiep['Ảnh 3×4']) || sd.nhan_truc_tiep['Ảnh 3×4'].verified));
        const checklist = studentChecklist({ cccd: s.cccd, dob: dbToDate(s.dob), phone: s.phone, address: s.address, licenseClass: s.licenseClass, foreign: sd.quoc_tich === 'Nước ngoài', residenceNo: sd.cu_tru_so, hasPhoto: photo }, today);
        const recognized = Number((await tx.revenueEntry.aggregate({ where: { sourceKind: 'tuition', entityId: s.id }, _sum: { amount: true } }))._sum.amount ?? 0);
        const refundCents = op.kind === 'refund' ? (toCents(d.amount, true) as any).value ?? 0 : 0;
        const blocker = applyBlockers({ kind: op.kind, state, checklistOk: !Object.values(checklist).includes(false), recognized, newTuition: Number(d.tuition ?? 0), refund: refundCents, paid: Math.round(paid * 100), hasGplx: !!(sd.gplx_so && sd.gplx_ngay_cap), handedOver: !!sd.license_handover });
        const data: any = { ...sd }, patch: any = {};
        if (op.kind === 'transfer') {
          await this.enroll.checkClass(u, tx, Number(d.class_id), s.licenseClass ?? '', s.id);
          if (blocker) fail(blocker);
          const cls = await tx.class.findUnique({ where: { id: Number(d.class_id) } }), cd = dataOf(cls);
          patch.classId = Number(d.class_id); patch.classJoinedAt = dateToDb(d.date);
          data.program_snapshot = Object.fromEntries(['gio_lt', 'gio_th', 'gio_mp', 'km_th'].map((k) => [k, cd[k] ?? null])); data.exam_parts_snapshot = Array.isArray(cd.exam_parts) ? cd.exam_parts : [];
        } else if (op.kind === 'resume') {
          if (state !== 'Bảo lưu') fail(blocker as string);
          if (s.classId) await this.enroll.checkClass(u, tx, s.classId, s.licenseClass ?? '', s.id);
          if (blocker) fail(blocker);
          patch.status = 'Đang học';
        } else {
          if (blocker) fail(blocker);
          if (op.kind === 'reserve') patch.status = 'Bảo lưu';
          else if (op.kind === 'withdraw') { patch.status = 'Nghỉ'; data.contract_lifecycle = { state: 'terminated', date: d.date, operation_id: op.id }; }
          else if (op.kind === 'fee') { this.module(u, 'hoc-phi', false); patch.tuitionTotal = Number(d.tuition); patch.feeSchedule = d.schedule?.length ? d.schedule : null; }
          else if (op.kind === 'refund') {
            this.module(u, 'hoc-phi', false);
            if (sd.openingPaid === undefined || sd.openingPaid === '' || sd.openingPaid === null) data.openingPaid = payments._count._all ? 0 : Math.max(0, Number(sd.paidLegacy) || 0);
            const rec = await tx.payment.create({ data: { receiptCode: `HT-${op.id}-${today.replace(/-/g, '')}`, studentId: s.id, amount: -(refundCents / 100), paidDate: dateToDb(d.date), method: d.method, collectorId: u.entityId, data: { note: `${op.reason}; ${d.reference}`, receipt_kind: 'refund', business_operation_id: op.id } } });
            d.receipt_id = rec.id;
          } else if (op.kind === 'license_handover') data.license_handover = { recipient: d.recipient, identity: d.identity, date: d.date, operation_id: op.id };
        }
        const after = { classId: patch.classId ?? s.classId, licenseClass: s.licenseClass, status: patch.status ?? s.status };
        data.events = [...(Array.isArray(sd.events) ? sd.events : []), { at: new Date().toISOString(), actor: u.entityId, name: s.fullName, reason: op.reason, changes: studentChanges({ classId: s.classId, licenseClass: s.licenseClass, status: s.status }, after) }];
        data.studentRevision = (Number(sd.studentRevision) || 0) + 1;
        await tx.student.update({ where: { id: s.id }, data: { ...patch, data } });
        await this.audit.log(u, 'update', 'hoc-vien', s.id, 'Đào tạo', { before: { classId: s.classId, status: s.status }, after });
        await this.notify.send('hoc_vien', s.id, 'training', 'Đề nghị đào tạo đã được duyệt', op.reason, 'operation-' + op.id);
      }
      const upd = await tx.businessOperation.updateMany({ where: { id, status: 'pending' }, data: { status: approved ? 'applied' : 'rejected', payload: d, reviewedBy: u.entityId, reviewNote: note, reviewedAt: new Date() } });
      if (upd.count !== 1) fail('Không thể chốt trạng thái đề nghị.');
      await this.audit.log(u, 'review', 'dieu-chinh-dao-tao', id, op.kind, { approved, note });
      return { id, message: 'Đã lưu nghiệp vụ.' };
    });
  }
}

@Controller('training-ops')
@StaffOnly()
export class TrainingOpsController {
  constructor(private s: TrainingOpsService) {}
  @Get() overview(@CurrentUser() u: AuthUser) { return this.s.overview(u); }
  @Post('propose') @UseInterceptors(AnyFilesInterceptor({ limits: { fileSize: 15 * 1024 * 1024 } })) propose(@CurrentUser() u: AuthUser, @Body() b: any, @UploadedFiles() f: Express.Multer.File[]) { return this.s.propose(u, b, f ?? []); }
  @Post('review') review(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.review(u, b); }
}
