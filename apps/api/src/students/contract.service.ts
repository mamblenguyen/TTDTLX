/** Hợp đồng đào tạo (port của views/hop-dong.php, biz_contract_save, biz_contract_sign, snapshot_contract). */
import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, NotFoundException, Param, ParseIntPipe, Post, Query, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { AnyFilesInterceptor } from '@nestjs/platform-express';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../common/audit.service';
import { ScopeService } from '../common/scope.service';
import { PrivateFilesService } from '../common/private-files.service';
import { CurrentUser } from '../auth/decorators';
import { AuthUser, canAccess, isStudent } from '../auth/access';
import { dateToDb, dbToDate, isDate, nowVN } from '../common/time';
import { sanitizeText } from '../common/fee-schedule';
import { withNamedLock } from '../common/lock';
import { centsToDecimal, toCents } from '../common/person';
import { StudentFormService } from './student-form.service';

const fail = (m: string): never => { throw new BadRequestException(m); };
const dataOf = (s: any): Record<string, any> => (s?.data && typeof s.data === 'object' && !Array.isArray(s.data) ? { ...s.data } : {});
export const STATUSES = ['draft', 'pending', 'signed', 'cancelled'];
export const CENTER = { dia_chi: 'Số 85 đường Xuân Thủy, phường An Bình, thành phố Cần Thơ', dien_thoai: '0918.916.680', dai_dien: 'Nguyễn An Khoa', chuc_vu: 'Giám đốc' };
export const TEMPLATE = 'ĐIỀU 3. QUYỀN VÀ NGHĨA VỤ CỦA BÊN A\n- Tổ chức đào tạo đúng nội dung, thời lượng chương trình đã đăng ký; bố trí giáo viên, xe tập lái, phòng học đảm bảo yêu cầu dạy và học.\n- Cấp chứng chỉ/xác nhận hoàn thành khóa học và lập hồ sơ dự thi sát hạch khi Bên B hoàn thành đầy đủ chương trình và nghĩa vụ học phí.\n- Có quyền tạm dừng đào tạo nếu Bên B vi phạm nội quy hoặc chưa hoàn thành nghĩa vụ học phí theo thỏa thuận.\n\nĐIỀU 4. QUYỀN VÀ NGHĨA VỤ CỦA BÊN B\n- Tham gia học tập đầy đủ, đúng lịch, chấp hành nội quy học tập và các quy định về an toàn giao thông trong quá trình thực hành.\n- Đóng học phí đầy đủ, đúng tiến độ theo Điều 2.\n- Được quyền yêu cầu Bên A bố trí học bù nếu nghỉ học có lý do chính đáng, theo quy định nội bộ của Bên A.\n- Có quyền bảo lưu kết quả học tập hoặc chấm dứt hợp đồng trước thời hạn theo thỏa thuận giữa hai bên; phần học phí hoàn trả (nếu có) căn cứ trên phần chương trình chưa sử dụng.\n\nĐIỀU 5. ĐIỀU KHOẢN CHUNG\nHợp đồng có hiệu lực kể từ ngày ký. Mọi sửa đổi, bổ sung phải được hai bên thống nhất bằng văn bản. Tranh chấp phát sinh (nếu có) được hai bên giải quyết trên tinh thần thương lượng; trường hợp không thống nhất được sẽ đưa ra cơ quan có thẩm quyền giải quyết theo quy định pháp luật.\nHợp đồng được lập thành 02 bản, mỗi bên giữ 01 bản có giá trị pháp lý như nhau.';

/** Kiểm tra chữ ký là PNG thật: tiêu đề PNG, kích thước 120–2000 × 40–2000, dưới 500 KB. */
export function validSignature(sig: unknown): string | null {
  if (typeof sig !== 'string' || sig.length >= 500000 || !sig.startsWith('data:image/png;base64,')) return 'Chữ ký không hợp lệ.';
  const b = Buffer.from(sig.slice(22), 'base64');
  if (!b.length || b.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' || b.length < 24 || b.subarray(12, 16).toString('latin1') !== 'IHDR') return 'Chữ ký phải là ảnh PNG hợp lệ.';
  const w = b.readUInt32BE(16), h = b.readUInt32BE(20);
  return w >= 120 && h >= 40 && w <= 2000 && h <= 2000 ? null : 'Chữ ký phải là ảnh PNG hợp lệ.';
}

@Injectable()
export class ContractService {
  constructor(private prisma: PrismaService, private audit: AuditService, private scope: ScopeService, private files: PrivateFilesService, private form: StudentFormService) {}
  private async token(u: AuthUser) { const token = randomBytes(16).toString('hex'); await this.prisma.businessToken.create({ data: { token, actionName: 'contract', accountId: u.accountId } }); return token; }
  private async consume(tx: any, b: any) { const t = String(b?.operation_token ?? ''); if (!/^[a-f0-9]{32}$/.test(t) || (await tx.businessToken.deleteMany({ where: { token: t } })).count === 0) fail('Biểu mẫu đã xử lý hoặc hết hạn.'); }
  private staff(u: AuthUser) { if (isStudent(u) || !canAccess(u, 'hop-dong')) throw new ForbiddenException('Bạn không có quyền thực hiện nghiệp vụ này.'); }
  private async canSee(u: AuthUser, c: { studentId: number }) {
    if (isStudent(u)) return c.studentId === u.entityId;
    if (!canAccess(u, 'hop-dong')) return false; // nhân viên cần quyền module Hợp đồng
    const s = await this.prisma.student.findUnique({ where: { id: c.studentId }, select: { classId: true } });
    return !!s && (await this.scope.canSeeClass(u, s.classId));
  }

  async list(u: AuthUser) {
    if (!isStudent(u) && !canAccess(u, 'hop-dong')) throw new ForbiddenException('Bạn không có quyền truy cập mục này.');
    let where: any = {};
    if (isStudent(u)) where = { studentId: u.entityId };
    else { const vis = await this.scope.visibleClassIds(u); if (vis !== null) where = { studentId: { in: (await this.prisma.student.findMany({ where: { classId: { in: vis.length ? vis : [0] } }, select: { id: true } })).map((s) => s.id) } }; }
    const rows = await this.prisma.contract.findMany({ where, orderBy: { id: 'desc' } });
    const names = new Map((await this.prisma.student.findMany({ where: { id: { in: rows.map((r) => r.studentId) } }, select: { id: true, fullName: true } })).map((s) => [s.id, s.fullName]));
    return { student: isStudent(u), rows: rows.map((r) => ({ id: r.id, no: r.contractNo, student: names.get(r.studentId) ?? '', amount: Number(r.tuitionAmount), status: r.status, signed: !!r.signatureData })) };
  }

  async formData(u: AuthUser, id: number) {
    this.staff(u);
    const row = id ? await this.prisma.contract.findUnique({ where: { id } }) : null;
    if (id && (!row || !(await this.canSee(u, row)))) throw new NotFoundException('Không tìm thấy hợp đồng.');
    if (row && (row.status === 'signed' || row.signatureData)) fail('Hợp đồng đã ký được khóa để bảo toàn nội dung.');
    const vis = await this.scope.visibleClassIds(u);
    const students = await this.prisma.student.findMany({ where: vis === null ? {} : { classId: { in: vis.length ? vis : [0] } }, orderBy: { fullName: 'asc' }, select: { id: true, fullName: true, tuitionTotal: true } });
    const today = nowVN().date, stamp = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 19).replace(/[-:T]/g, '').replace(/^(\d{8})(\d{6})$/, '$1-$2');
    return { token: await this.token(u), template: TEMPLATE, today, students: students.map((s) => ({ id: s.id, name: s.fullName, fee: Number(s.tuitionTotal) })), row: row ? { id: row.id, studentId: row.studentId, no: row.contractNo, signedDate: dbToDate(row.signedDate), amount: Number(row.tuitionAmount), status: row.status, terms: row.terms ?? '' } : null, defaultNo: 'HĐ-' + stamp };
  }

  async save(u: AuthUser, b: Record<string, any>, files: Express.Multer.File[]) {
    this.staff(u);
    const id = await withNamedLock(this.prisma, 'student-save', async (tx) => {
      await this.consume(tx, b);
      const cid = Number(b.contract_id) || 0, sid = Number(b.student_id) || 0;
      const s = sid ? await tx.student.findUnique({ where: { id: sid } }) : null;
      if (!s || !(await this.scope.canSeeClass(u, s.classId))) fail('Học viên không hợp lệ hoặc ngoài phạm vi phụ trách.');
      const old = cid ? await tx.contract.findUnique({ where: { id: cid } }) : null;
      if (cid && !(old && old.studentId === sid && old.status !== 'signed' && !old.signatureData)) fail('Hợp đồng đã ký hoặc không thuộc hồ sơ này.');
      const status = sanitizeText(b.status); if (!STATUSES.includes(status)) fail('Trạng thái hợp đồng không hợp lệ.');
      const no = sanitizeText(b.contract_no).slice(0, 100); if (!no) fail('Vui lòng kiểm tra contract_no.');
      const feeC = toCents(String(b.tuition_amount ?? '0') || '0') as any; if (!feeC.ok) fail(feeC.error);
      if (feeC.value !== Math.round(Number(s!.tuitionTotal) * 100)) fail('Giá trị hợp đồng không khớp học phí.');
      if (await tx.contract.findFirst({ where: { contractNo: no, id: { not: cid } } })) fail('Số hợp đồng đã tồn tại.');
      const date = String(b.signed_date ?? ''); if (date && !isDate(date)) fail('Ngày không hợp lệ: signed_date.'); if (date && date > nowVN().date) fail('Ngày ký không được ở tương lai.');
      const created: string[] = [], f = files.find((x) => x.fieldname === 'attachment' && x.size > 0);
      try {
        let file = f ? await this.files.store(tx, f.buffer, f.originalname || 'hop-dong', 'student', sid, u.entityId, created) : old?.privateFileId ?? 0;
        if (status === 'signed') {
          if (!(date && (file || old?.attachmentId))) fail('Ký giấy cần ngày ký và file hợp đồng đã ký.');
          if (await tx.contract.findFirst({ where: { studentId: sid, status: 'signed', id: { not: cid } } })) fail('Lần ghi danh đã có hợp đồng ký. Dùng phụ lục để thay đổi.');
        }
        const terms = String(b.terms ?? ''); if (terms.length > 100000) fail('Điều khoản không hợp lệ.');
        const row = { studentId: sid, contractNo: no, signedDate: date ? dateToDb(date) : null, tuitionAmount: centsToDecimal(feeC.value), status, privateFileId: file, terms };
        const c = cid ? await tx.contract.update({ where: { id: cid }, data: row }) : await tx.contract.create({ data: row });
        if (status === 'signed') await this.snapshot(tx, c.id, s!);
        await this.audit.log(u, cid ? 'update' : 'create', 'hop-dong', c.id, no, row); return c.id as number;
      } catch (e) { await this.files.cleanup(created); throw e; }
    });
    return { id, message: 'Đã lưu nghiệp vụ.' };
  }

  /** snapshot_contract(): chốt dữ liệu hồ sơ, lớp, chương trình tại thời điểm ký. */
  private async snapshot(db: any, id: number, s: any) {
    const fresh = await db.student.findUnique({ where: { id: s.id }, include: { class: true } });
    const d = dataOf(fresh);
    d['contract_snapshot_' + id] = { meta: this.form.metaOf(fresh), name: fresh.fullName, class_name: fresh.class?.name ?? '', program: await this.program(db, fresh), center: CENTER, at: new Date().toISOString() };
    await db.student.update({ where: { id: s.id }, data: { data: d } });
  }
  /** training_program(): giờ học theo chương trình (bản chốt → lớp → khóa học khớp hạng). */
  private async program(db: any, s: any) {
    const snap = dataOf(s).program_snapshot; if (snap && typeof snap === 'object') return snap;
    const nul = (v: any) => (v === '' || v === undefined || v === null ? null : v);
    if (s.classId) { const c = s.class ?? await db.class.findUnique({ where: { id: s.classId } }), d = dataOf(c); return { gio_lt: nul(d.gio_lt), gio_th: nul(d.gio_th), gio_mp: nul(d.gio_mp), km_th: nul(d.km_th) }; }
    const k = s.licenseClass ? await db.course.findFirst({ where: { licenseClass: s.licenseClass, status: 'publish' } }) : null;
    return k ? { gio_lt: nul(Number(k.hoursTheory) || null), gio_th: nul(Number(k.hoursPractice) || null), gio_mp: nul(Number(k.hoursSimulation) || null), km_th: nul(Number(k.kmPractice) || null) } : { gio_lt: null, gio_th: null, gio_mp: null, km_th: null };
  }

  async sign(u: AuthUser, b: Record<string, any>) {
    if (!isStudent(u)) fail('Chỉ học viên ký hợp đồng của mình.');
    await withNamedLock(this.prisma, 'student-save', async (tx) => {
      await this.consume(tx, b);
      const id = Number(b.contract_id) || 0, c = id ? await tx.contract.findFirst({ where: { id, studentId: u.entityId } }) : null;
      if (!c || !['draft', 'pending'].includes(c.status) || c.signatureData) fail('Hợp đồng không ở trạng thái có thể ký.');
      const s = await tx.student.findUnique({ where: { id: u.entityId } });
      if (Math.round(Number(c!.tuitionAmount) * 100) !== Math.round(Number(s!.tuitionTotal) * 100)) fail('Học phí đã thay đổi, cần đối soát hợp đồng.');
      if (await tx.contract.findFirst({ where: { studentId: u.entityId, status: 'signed' } })) fail('Lần ghi danh đã có hợp đồng được ký.');
      const bad = validSignature(b.signature_data); if (bad) fail(bad);
      await this.snapshot(tx, id, s);
      await tx.contract.update({ where: { id }, data: { signatureData: b.signature_data, signedDate: dateToDb(nowVN().date), status: 'signed' } });
      await this.audit.log(u, 'update', 'hop-dong', id, c!.contractNo, { status: 'signed', student: u.entityId });
    });
    return { message: 'Đã ghi nhận chữ ký.' };
  }

  async remove(u: AuthUser, id: number) {
    this.staff(u);
    const c = await this.prisma.contract.findUnique({ where: { id } });
    if (!c || !(await this.canSee(u, c))) throw new NotFoundException('Không tìm thấy hợp đồng.');
    if (c.status === 'signed' || c.signatureData) fail('Hợp đồng đã ký được khóa để bảo toàn nội dung.');
    await this.prisma.contract.delete({ where: { id } }); await this.audit.log(u, 'delete', 'hop-dong', id, c.contractNo);
    return { message: 'Đã xóa hợp đồng.' };
  }

  /** Dữ liệu in hợp đồng (action=xem). */
  async view(u: AuthUser, id: number, siteName: string) {
    const r = await this.prisma.contract.findUnique({ where: { id } });
    if (!r || !(await this.canSee(u, r))) throw new ForbiddenException('Bạn không có quyền xem hợp đồng này.');
    const s = await this.prisma.student.findUnique({ where: { id: r.studentId }, include: { class: true } });
    const snap = dataOf(s)['contract_snapshot_' + id], live = this.form.metaOf(s);
    const m: any = snap?.meta ?? live, fees = Array.isArray(snap ? snap.meta?.fee_schedule : s?.feeSchedule) ? (snap ? snap.meta.fee_schedule : s!.feeSchedule) : [];
    return { id, no: r.contractNo, status: r.status, signedDate: dbToDate(r.signedDate), amount: Number(r.tuitionAmount), terms: r.terms ?? '', signature: r.signatureData ?? '', file: r.privateFileId || 0, canEdit: !isStudent(u) && r.status !== 'signed' && !r.signatureData, canSign: isStudent(u) && !r.signatureData && ['draft', 'pending'].includes(r.status), token: await this.token(u),
      center: { ten: snap?.center?.ten ?? siteName, ...(snap?.center ?? CENTER) }, name: snap?.name ?? s!.fullName, className: snap?.class_name ?? s?.class?.name ?? '', program: snap?.program ?? (await this.program(this.prisma, s)),
      b: { ngay_sinh: m.ngay_sinh ?? '', cccd: m.cccd ?? '', cccd_ngay_cap: m.cccd_ngay_cap ?? '', cccd_noi_cap: m.cccd_noi_cap ?? '', dia_chi: m.dia_chi ?? '', sdt: m.sdt ?? '', hang: m.hang_dang_ky ?? '' }, fees };
  }
}

@Controller('contracts')
export class ContractController {
  constructor(private s: ContractService) {}
  @Get() list(@CurrentUser() u: AuthUser) { return this.s.list(u); }
  @Get('form') form(@CurrentUser() u: AuthUser, @Query('id') id?: string) { return this.s.formData(u, Number(id) || 0); }
  @Get('view/:id') view(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Query('site') site?: string) { return this.s.view(u, id, site || ''); }
  @Post('save') @UseInterceptors(AnyFilesInterceptor({ limits: { fileSize: 15 * 1024 * 1024 } })) save(@CurrentUser() u: AuthUser, @Body() b: any, @UploadedFiles() f: Express.Multer.File[]) { return this.s.save(u, b, f ?? []); }
  @Post('sign') sign(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.sign(u, b); }
  @Post('delete') del(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.remove(u, Number(b.id) || 0); }
}
