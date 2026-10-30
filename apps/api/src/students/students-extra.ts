import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Injectable, NotFoundException, Param, ParseIntPipe, Patch, Post, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Response } from 'express';
import { createHash, randomUUID } from 'crypto';
import { existsSync, mkdirSync } from 'fs';
import { readFile, writeFile } from 'fs/promises';
import { join, resolve } from 'path';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../common/audit.service';
import { ProgressService } from '../common/progress.service';
import { Prisma } from '@prisma/client';
import { CurrentUser } from '../auth/decorators';
import { AuthUser, canAccess, isAdmin, isScheduler, isStudent } from '../auth/access';
import { DocRequirement, DocLite, DOC_TYPES, checklist, cleanDocRequirements, effectiveRequirements, legalWarnings } from '../common/documents';
import { loadLegalRules } from '../common/legal-rules';
import { dateOrNull, intOrNull, str } from '../common/util';
import { dbToDate, nowVN } from '../common/time';
import { StudentsService } from './students.service';

/** Mặc định khi khóa học chưa cấu hình giấy tờ (chỉnh ở trang "Cài đặt giấy tờ"). */
export const DEFAULT_REQUIREMENTS: DocRequirement[] = [
  { type: 'cccd', label: DOC_TYPES.cccd, required: true }, { type: 'anh', label: DOC_TYPES.anh, required: true }, { type: 'gksk', label: DOC_TYPES.gksk, required: true },
];
const MAX_BYTES = 8 * 1024 * 1024;
const uploadDir = () => process.env.UPLOAD_DIR || resolve(__dirname, '../../../../uploads/private');
/** Nhận dạng định dạng thật bằng chữ ký đầu file (không tin Content-Type do máy khách gửi). */
export function sniffMime(b: Buffer): { mime: string; ext: string } | null {
  if (b.length > 4 && b.subarray(0, 4).toString('latin1') === '%PDF') return { mime: 'application/pdf', ext: '.pdf' };
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: 'image/jpeg', ext: '.jpg' };
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: 'image/png', ext: '.png' };
  return null;
}

@Injectable()
export class StudentExtraService {
  constructor(private prisma: PrismaService, private audit: AuditService, private progress: ProgressService, private students: StudentsService) {}

  /** Quyền với giấy tờ: Quản trị cần module "ho-so-so"; Sắp lịch chỉ với học viên mình phụ trách; học viên chỉ đọc của chính mình. */
  private async access(u: AuthUser, studentId: number, write: boolean) {
    const s = await this.prisma.student.findUnique({ where: { id: studentId } });
    if (!s) throw new NotFoundException('Không tìm thấy học viên.');
    const ok = isStudent(u) ? !write && u.entityId === studentId : isAdmin(u) ? canAccess(u, 'ho-so-so') : isScheduler(u) ? s.ownerId === u.entityId : false;
    if (!ok) throw new ForbiddenException('Bạn không có quyền với giấy tờ của học viên này.');
    return s;
  }

  private async requirementsFor(s: { courseId: number | null; classId: number | null; licenseClass: string | null }) {
    let courseId = s.courseId;
    if (!courseId && s.classId) courseId = (await this.prisma.class.findUnique({ where: { id: s.classId }, select: { courseId: true } }))?.courseId ?? null;
    const course = courseId ? await this.prisma.course.findUnique({ where: { id: courseId }, select: { documentRequirements: true } }) : null;
    const configured = course?.documentRequirements;
    const base = Array.isArray(configured) ? cleanDocRequirements(configured) : DEFAULT_REQUIREMENTS;
    const rules = loadLegalRules();
    return { reqs: effectiveRequirements(base, s.licenseClass ? rules?.rules?.[s.licenseClass] : undefined), rules };
  }

  private shape(d: any) {
    return { id: d.id, type: d.documentType, label: DOC_TYPES[d.documentType] ?? d.documentType, documentNo: d.documentNo, issueDate: dbToDate(d.issueDate), expiryDate: dbToDate(d.expiryDate), issuer: d.issuer, status: d.status, note: d.note, reviewNote: d.reviewNote, hasFile: d.privateFileId > 0, supersedesId: d.supersedesId, createdAt: d.createdAt };
  }

  /** Giấy tờ + danh sách kiểm tra + cảnh báo của một học viên. */
  async overview(u: AuthUser, studentId: number) {
    const s = await this.access(u, studentId, false);
    const docs = await this.prisma.document.findMany({ where: { ownerType: 'student', ownerId: studentId, status: { not: 'removed' } }, orderBy: { id: 'desc' } });
    const { reqs, rules } = await this.requirementsFor(s);
    const items = checklist(reqs, docs.map((d) => ({ id: d.id, type: d.documentType, status: d.status, issueDate: dbToDate(d.issueDate) || null, expiryDate: dbToDate(d.expiryDate) || null }) as DocLite), nowVN().date);
    const warnings = legalWarnings({ licenseClass: s.licenseClass, dob: dbToDate(s.dob) || null, currentLicense: s.currentLicense, safeDrivingYears: (s.data as any)?.nam_lai_xe_an_toan !== undefined && (s.data as any)?.nam_lai_xe_an_toan !== '' ? Number((s.data as any).nam_lai_xe_an_toan) : (s.data as any)?.safeDrivingYears ?? null }, rules, items, nowVN().date);
    return { checklist: items, documents: docs.map((d) => this.shape(d)), warnings, rules: { configured: !!rules && Object.values(rules.rules).some((r) => r.minAge || r.requiredDocuments?.length || r.requiresCurrentLicense?.length), status: rules?._meta?.status ?? null } };
  }

  async upload(u: AuthUser, studentId: number, file: Express.Multer.File | undefined, b: any) {
    const s = await this.access(u, studentId, true);
    if (!file?.buffer?.length) throw new BadRequestException('Chọn tệp giấy tờ (PDF, JPG hoặc PNG).');
    if (file.size > MAX_BYTES) throw new BadRequestException('Tệp quá lớn (tối đa 8 MB).');
    const kind = sniffMime(file.buffer);
    if (!kind) throw new BadRequestException('Chỉ nhận tệp PDF, JPG hoặc PNG.');
    const type = String(b.type ?? '').trim().toLowerCase().replace(/[^a-z0-9_]+/g, '_').slice(0, 40);
    if (!type) throw new BadRequestException('Chọn loại giấy tờ.');
    const issue = dateOrNull(b.issueDate, 'Ngày cấp'), expiry = dateOrNull(b.expiryDate, 'Ngày hết hạn');
    if (issue && expiry && expiry < issue) throw new BadRequestException('Ngày hết hạn phải sau ngày cấp.');
    const dir = uploadDir(); if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    const storageName = randomUUID() + kind.ext;
    await writeFile(join(dir, storageName), file.buffer, { flag: 'wx' });
    const original = (file.originalname || 'giay-to' + kind.ext).replace(/[\\/\r\n"]/g, '_').slice(0, 200);
    const id = await this.prisma.$transaction(async (tx) => {
      const pf = await tx.privateFile.create({ data: { ownerType: 'student', ownerId: studentId, storageName, originalName: original, mimeType: kind.mime, fileSize: file.size, checksum: createHash('sha256').update(file.buffer).digest('hex'), createdBy: u.accountId } });
      const prev = await tx.document.findFirst({ where: { ownerType: 'student', ownerId: studentId, documentType: type, status: { notIn: ['superseded', 'removed'] } }, orderBy: { id: 'desc' } });
      if (prev) await tx.document.update({ where: { id: prev.id }, data: { status: 'superseded' } });
      const d = await tx.document.create({ data: { ownerType: 'student', ownerId: studentId, documentType: type, documentNo: str(b.documentNo, 100), issueDate: issue, expiryDate: expiry, issuer: str(b.issuer, 255), note: str(b.note, 2000), privateFileId: pf.id, supersedesId: prev?.id ?? 0, status: isAdmin(u) ? 'valid' : 'pending', reviewedBy: isAdmin(u) ? u.entityId : 0, reviewedAt: isAdmin(u) ? new Date() : null } });
      return d.id;
    });
    await this.audit.log(u, 'upload', 'ho-so-so', id, `${s.fullName}: ${type}`);
    return this.overview(u, studentId);
  }

  private async docFor(u: AuthUser, docId: number, write: boolean) {
    const d = await this.prisma.document.findUnique({ where: { id: docId } });
    if (!d || d.ownerType !== 'student') throw new NotFoundException('Không tìm thấy giấy tờ.');
    await this.access(u, d.ownerId, write);
    return d;
  }

  async file(u: AuthUser, docId: number, res: Response) {
    const d = await this.docFor(u, docId, false);
    const pf = d.privateFileId ? await this.prisma.privateFile.findUnique({ where: { id: d.privateFileId } }) : null;
    if (!pf) throw new NotFoundException('Giấy tờ chưa có tệp đính kèm.');
    let buf: Buffer; try { buf = await readFile(join(uploadDir(), pf.storageName)); } catch { throw new NotFoundException('Không tìm thấy tệp trên máy chủ.'); }
    res.setHeader('Content-Type', pf.mimeType); res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(pf.originalName)}`);
    res.send(buf);
  }

  /** Duyệt/từ chối giấy tờ do Sắp lịch nộp (chỉ Quản trị có module hồ sơ số). */
  async review(u: AuthUser, docId: number, b: { status?: string; note?: string }) {
    if (!isAdmin(u)) throw new ForbiddenException('Chỉ quản trị viên duyệt giấy tờ.');
    const d = await this.docFor(u, docId, true);
    if (!['valid', 'rejected'].includes(String(b.status))) throw new BadRequestException('Trạng thái duyệt không hợp lệ.');
    if (b.status === 'rejected' && !str(b.note, 1000)) throw new BadRequestException('Cần ghi lý do từ chối.');
    if (['superseded', 'removed'].includes(d.status)) throw new BadRequestException('Giấy tờ này không còn hiệu lực để duyệt.');
    await this.prisma.document.update({ where: { id: docId }, data: { status: b.status, reviewNote: str(b.note, 1000), reviewedBy: u.entityId, reviewedAt: new Date() } });
    await this.audit.log(u, 'review', 'ho-so-so', docId, b.status);
    return this.overview(u, d.ownerId);
  }

  async remove(u: AuthUser, docId: number) {
    if (!isAdmin(u)) throw new ForbiddenException('Chỉ quản trị viên gỡ giấy tờ.');
    const d = await this.docFor(u, docId, true);
    await this.prisma.document.update({ where: { id: docId }, data: { status: 'removed' } });
    await this.audit.log(u, 'remove', 'ho-so-so', docId);
    return this.overview(u, d.ownerId);
  }

  /* ---------- ghi danh / chuyển lớp / snapshot lộ trình (chỉ quản trị) ---------- */
  async snapshot(u: AuthUser, studentId: number, keep: boolean) {
    if (!isAdmin(u)) throw new ForbiddenException('Chỉ quản trị viên chốt lộ trình học.');
    const s = await this.prisma.student.findUnique({ where: { id: studentId } });
    if (!s) throw new NotFoundException('Không tìm thấy học viên.');
    if (!keep) { await this.prisma.student.update({ where: { id: studentId }, data: { curriculumSnapshot: Prisma.DbNull } }); await this.audit.log(u, 'snapshot-clear', 'hoc-vien', studentId); return { snapshot: null }; }
    const rows = await this.progress.curriculumFor({ ...s, curriculumSnapshot: null });
    if (!rows.length) throw new BadRequestException('Khóa học của học viên chưa có nội dung học để chốt.');
    const snap = { rows, takenAt: new Date().toISOString(), courseId: s.courseId, by: u.entityId };
    await this.prisma.student.update({ where: { id: studentId }, data: { curriculumSnapshot: snap as any } });
    await this.audit.log(u, 'snapshot', 'hoc-vien', studentId, s.fullName);
    return { snapshot: snap };
  }

  /** Ghi danh vào lớp / chuyển lớp / rút khỏi lớp. Lịch sử lưu trong data.enrollments. */
  async enroll(u: AuthUser, studentId: number, b: { classId?: number | null; reason?: string; resnapshot?: boolean; status?: string }) {
    if (!isAdmin(u)) throw new ForbiddenException('Chỉ quản trị viên được ghi danh hoặc chuyển lớp.');
    const s = await this.prisma.student.findUnique({ where: { id: studentId } });
    if (!s) throw new NotFoundException('Không tìm thấy học viên.');
    const to = intOrNull(b.classId);
    if ((to ?? null) === (s.classId ?? null)) throw new BadRequestException('Học viên đã ở lớp này.');
    const reason = str(b.reason, 500);
    if ((s.classId || !to) && !reason) throw new BadRequestException('Cần ghi lý do khi chuyển lớp hoặc rút khỏi lớp.');
    const patch: any = { classId: to };
    if (b.status) patch.status = b.status;
    if (to) { const c = await this.prisma.class.findUnique({ where: { id: to }, select: { courseId: true } }); if (c?.courseId && c.courseId !== s.courseId) patch.courseId = c.courseId; }
    await this.students.update(u, studentId, patch);
    const after = await this.prisma.student.findUniqueOrThrow({ where: { id: studentId } });
    const data: any = after.data && typeof after.data === 'object' && !Array.isArray(after.data) ? { ...(after.data as any) } : {};
    data.enrollments = [...(Array.isArray(data.enrollments) ? data.enrollments : []), { at: new Date().toISOString(), from: s.classId, to, reason, by: u.entityId }];
    await this.prisma.student.update({ where: { id: studentId }, data: { data } });
    if (to && (!after.curriculumSnapshot || b.resnapshot)) await this.snapshot(u, studentId, true).catch(() => undefined);
    await this.audit.log(u, to ? (s.classId ? 'transfer' : 'enroll') : 'unenroll', 'ghi-danh', studentId, s.fullName);
    return this.students.get(u, studentId);
  }
}

@Controller()
export class StudentExtraController {
  constructor(private s: StudentExtraService) {}
  @Get('students/:id/documents') docs(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.overview(u, id); }
  @Post('students/:id/documents') @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_BYTES, files: 1 } }))
  upload(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @UploadedFile() file: Express.Multer.File, @Body() b: any) { return this.s.upload(u, id, file, b); }
  @Get('documents/:docId/file') file(@CurrentUser() u: AuthUser, @Param('docId', ParseIntPipe) d: number, @Res() res: Response) { return this.s.file(u, d, res); }
  @Patch('documents/:docId') review(@CurrentUser() u: AuthUser, @Param('docId', ParseIntPipe) d: number, @Body() b: any) { return this.s.review(u, d, b); }
  @Delete('documents/:docId') remove(@CurrentUser() u: AuthUser, @Param('docId', ParseIntPipe) d: number) { return this.s.remove(u, d); }
  @Post('students/:id/enroll') enroll(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.s.enroll(u, id, b); }
  @Post('students/:id/snapshot') snap(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.s.snapshot(u, id, b?.clear ? false : true); }
}
