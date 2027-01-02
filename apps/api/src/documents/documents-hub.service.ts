import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { xeLabel } from '../common/xe-label';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../common/audit.service';
import { ScopeService } from '../common/scope.service';
import { PrivateFilesService } from '../common/private-files.service';
import { AuthUser, canAccess, isAdmin, isStudent } from '../auth/access';
import { dateToDb, dbToDate, isDate, nowVN } from '../common/time';
import { sanitizeTextarea } from '../common/fee-schedule';
import { withNamedLock } from '../common/lock';
import { HUB_DOCUMENT_TYPES, HUB_OWNER_TYPES, reviewBlockers } from '../common/document-hub';

const fail = (m: string): never => { throw new BadRequestException(m); };
const text = (b: any, k: string, required: boolean, max: number) => {
  const raw = b?.[k] ?? ''; if (typeof raw === 'object') fail(`Dữ liệu ${k} không hợp lệ.`);
  const v = sanitizeTextarea(raw); if ((required && v === '') || v.length > max) fail(`Vui lòng kiểm tra ${k}.`); return v;
};
const date = (b: any, k: string) => { const v = text(b, k, false, 10); if (v && !isDate(v)) fail(`Ngày không hợp lệ: ${k}.`); return v; };
const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);

/** Kho hồ sơ số (views/ho-so-so.php + business-files.php): tài liệu của học viên / giáo viên / xe, lưu mã hóa, chờ duyệt. */
@Injectable()
export class DocumentsHubService {
  constructor(private prisma: PrismaService, private audit: AuditService, private scope: ScopeService, private files: PrivateFilesService) {}

  private module(u: AuthUser, admin = false) {
    if (isStudent(u) || !canAccess(u, 'ho-so-so') || (admin && !isAdmin(u))) throw new ForbiddenException('Bạn không có quyền thực hiện nghiệp vụ này.');
  }

  /** Giáo viên chỉ thấy hồ sơ học viên lớp mình và của chính mình. */
  private async scopeWhere(u: AuthUser) {
    const ids = await this.scope.visibleClassIds(u);
    if (ids === null) return {};
    const students = (await this.prisma.student.findMany({ where: { classId: { in: ids.length ? ids : [0] } }, select: { id: true } })).map((s) => s.id);
    return { OR: [{ ownerType: 'student', ownerId: { in: students.length ? students : [0] } }, { ownerType: 'teacher', ownerId: u.entityId }] };
  }

  async operationToken(u: AuthUser) {
    const token = randomBytes(16).toString('hex');
    await this.prisma.businessToken.create({ data: { token, actionName: 'document', accountId: u.accountId } });
    return { token };
  }

  async list(u: AuthUser) {
    this.module(u);
    const rows = await this.prisma.document.findMany({ where: await this.scopeWhere(u), orderBy: { id: 'desc' } });
    const names = await this.ownerNames(rows);
    const today = nowVN().date;
    return {
      isAdmin: isAdmin(u), token: (await this.operationToken(u)).token,
      rows: rows.map((r) => ({ id: r.id, ownerType: r.ownerType, ownerId: r.ownerId, owner: names.get(r.ownerType + ':' + r.ownerId) ?? '', status: r.status, type: r.documentType, no: r.documentNo ?? '', expiry: dbToDate(r.expiryDate), expiring: !!r.expiryDate && dbToDate(r.expiryDate) <= addDays(today, 30), fileId: r.privateFileId })),
      pending: rows.filter((r) => r.status === 'pending').map((r) => ({ id: r.id, type: r.documentType, no: r.documentNo ?? '', status: r.status })),
    };
  }

  private async ownerNames(rows: { ownerType: string; ownerId: number }[]) {
    const pick = (t: string) => [...new Set(rows.filter((r) => r.ownerType === t).map((r) => r.ownerId))];
    const [st, tc, vh] = await Promise.all([
      this.prisma.student.findMany({ where: { id: { in: pick('student') } }, select: { id: true, fullName: true } }),
      this.prisma.staff.findMany({ where: { id: { in: pick('teacher') } }, select: { id: true, fullName: true } }),
      this.prisma.vehicle.findMany({ where: { id: { in: pick('vehicle') } }, select: { id: true, plateNumber: true, name: true } }),
    ]);
    const m = new Map<string, string>();
    st.forEach((s) => m.set('student:' + s.id, s.fullName)); tc.forEach((s) => m.set('teacher:' + s.id, s.fullName)); vh.forEach((s) => m.set('vehicle:' + s.id, xeLabel(s)));
    return m;
  }

  /** Dữ liệu form thêm/sửa: danh sách chủ hồ sơ theo phạm vi + bản ghi đang sửa. */
  async form(u: AuthUser, id: number) {
    this.module(u);
    const doc = id ? await this.getDoc(u, id) : null;
    const sc = await this.scope.visibleClassIds(u);
    const students = await this.prisma.student.findMany({ where: sc === null ? {} : { classId: { in: sc.length ? sc : [0] } }, select: { id: true, fullName: true }, orderBy: { id: 'desc' } });
    const teachers = await this.prisma.staff.findMany({ where: isAdmin(u) ? { role: 'giao_vien' } : { id: u.entityId }, select: { id: true, fullName: true }, orderBy: { id: 'desc' } });
    const vehicles = isAdmin(u) ? await this.prisma.vehicle.findMany({ select: { id: true, plateNumber: true, name: true }, orderBy: { id: 'desc' } }) : [];
    return {
      owners: [
        { type: 'student', label: 'Học viên', items: students.map((s) => ({ value: 'student:' + s.id, name: s.fullName })) },
        { type: 'teacher', label: 'Giáo viên', items: teachers.map((s) => ({ value: 'teacher:' + s.id, name: s.fullName })) },
        ...(isAdmin(u) ? [{ type: 'vehicle', label: 'Xe', items: vehicles.map((s) => ({ value: 'vehicle:' + s.id, name: xeLabel(s) })) }] : []),
      ],
      types: HUB_DOCUMENT_TYPES, token: (await this.operationToken(u)).token,
      doc: doc && { id: doc.id, owner: doc.ownerType + ':' + doc.ownerId, type: doc.documentType, no: doc.documentNo ?? '', issue: dbToDate(doc.issueDate), expiry: dbToDate(doc.expiryDate), issuer: doc.issuer ?? '', note: doc.note ?? '' },
    };
  }

  private async getDoc(u: AuthUser, id: number) {
    const d = await this.prisma.document.findUnique({ where: { id } });
    if (!d) throw new NotFoundException('Không tìm thấy tài liệu.');
    await this.checkOwner(u, d.ownerType, d.ownerId);
    return d;
  }

  /** check_document_owner */
  private async checkOwner(u: AuthUser, type: string, owner: number) {
    if (type === 'student') {
      const s = await this.prisma.student.findUnique({ where: { id: owner }, select: { classId: true } });
      if (!s || !(await this.scope.canSeeClass(u, s.classId))) throw new ForbiddenException('Học viên ngoài phạm vi phụ trách.');
    } else if (type === 'teacher') {
      if (!(isAdmin(u) || owner === u.entityId) || !(await this.prisma.staff.count({ where: { id: owner } }))) throw new ForbiddenException('Chủ hồ sơ ngoài phạm vi.');
    } else if (type === 'vehicle') {
      if (!isAdmin(u) || !(await this.prisma.vehicle.count({ where: { id: owner } }))) throw new ForbiddenException('Chủ hồ sơ ngoài phạm vi.');
    } else fail('Chủ hồ sơ không hợp lệ.');
  }

  /** biz_document_save: luôn tạo bản mới ở trạng thái chờ kiểm tra; bản đang hiệu lực giữ nguyên cho tới khi duyệt. */
  async save(u: AuthUser, b: any, files: Express.Multer.File[]) {
    this.module(u);
    const created: string[] = [];
    try {
      return await withNamedLock(this.prisma, 'student-save', async (tx) => {
        const tok = String(b?.operation_token ?? '');
        if (!/^[a-f0-9]{32}$/.test(tok) || (await tx.businessToken.deleteMany({ where: { token: tok } })).count === 0) fail('Biểu mẫu đã xử lý hoặc hết hạn.');
        const ref = text(b, 'owner_ref', true, 60).split(':'), type = ref[0], owner = Math.max(0, parseInt(ref[1] ?? '0', 10) || 0);
        if (!HUB_OWNER_TYPES.includes(type)) fail('Chủ hồ sơ không hợp lệ.');
        await this.checkOwner(u, type, owner);
        const kind = text(b, 'document_type', true, 80);
        if (!HUB_DOCUMENT_TYPES.includes(kind)) fail('Loại giấy tờ không hợp lệ.');
        const oldId = Math.max(0, parseInt(String(b?.document_id ?? '0'), 10) || 0);
        const old = oldId ? await tx.document.findUnique({ where: { id: oldId } }) : null;
        if (oldId && !(old && old.ownerType === type && old.ownerId === owner && old.documentType === kind && old.status !== 'superseded')) fail('Không được đổi chủ/loại hoặc sửa phiên bản tài liệu đã thay thế.');
        const issued = date(b, 'issue_date'), expiry = date(b, 'expiry_date');
        if (issued && expiry && issued > expiry) fail('Hạn giấy tờ phải sau ngày cấp.');
        const number = text(b, 'document_no', kind === 'Giấy khám sức khỏe', 100);
        if (kind === 'Giấy khám sức khỏe' && !expiry) fail('Cần hạn giấy khám sức khỏe.');
        const f = files.find((x) => x.fieldname === 'attachment' && x.size > 0);
        let fileId = f ? await this.files.store(tx, f.buffer, f.originalname || 'tai-lieu', type, owner, u.entityId, created) : 0;
        if (!fileId && old) fileId = old.privateFileId;
        if (!fileId) fail('Cần tải file scan/PDF.');
        const doc = await tx.document.create({ data: { ownerType: type, ownerId: owner, documentType: kind, documentNo: number || null, issueDate: issued ? dateToDb(issued) : null, expiryDate: expiry ? dateToDb(expiry) : null, issuer: text(b, 'issuer', false, 255) || null, privateFileId: fileId, supersedesId: oldId, attachmentId: 0, status: 'pending', note: text(b, 'note', false, 3000) || null } });
        await this.audit.log(u, oldId ? 'update' : 'create', 'ho-so-so', doc.id, kind, { file_id: fileId, status: 'pending' });
        return { id: doc.id, message: 'Đã lưu tài liệu.' };
      });
    } catch (e) { await this.files.cleanup(created); throw e; }
  }

  /** biz_document_review (chỉ quản trị). */
  async review(u: AuthUser, b: any) {
    this.module(u, true);
    const decision = text(b, 'decision', true, 20); if (!['approve', 'reject'].includes(decision)) fail('Quyết định không hợp lệ.');
    const approved = decision === 'approve', note = text(b, 'review_note', true, 3000);
    const id = parseInt(String(b?.document_id ?? ''), 10); if (!(id > 0)) fail('Mã đối tượng không hợp lệ: document_id');
    return withNamedLock(this.prisma, 'student-save', async (tx) => {
      const tok = String(b?.operation_token ?? '');
      if (!/^[a-f0-9]{32}$/.test(tok) || (await tx.businessToken.deleteMany({ where: { token: tok } })).count === 0) fail('Biểu mẫu đã xử lý hoặc hết hạn.');
      const row = await tx.document.findUnique({ where: { id } });
      if (!row || row.status !== 'pending') return fail('Tài liệu không còn chờ kiểm tra.');
      if (row.ownerType === 'student') await this.checkOwner(u, 'student', row.ownerId);
      const today = nowVN().date;
      const newer = approved ? await tx.document.findFirst({ where: { ownerType: row.ownerType, ownerId: row.ownerId, documentType: row.documentType, status: 'valid', id: { gt: id } }, select: { id: true } }) : null;
      const err = approved ? reviewBlockers({ expiry: dbToDate(row.expiryDate), type: row.documentType, no: row.documentNo ?? '', hasNewerValid: !!newer }, today) : null;
      if (err) fail(err);
      if (approved) await tx.document.updateMany({ where: { ownerType: row.ownerType, ownerId: row.ownerId, documentType: row.documentType, status: 'valid', id: { not: id } }, data: { status: 'superseded' } });
      await tx.document.updateMany({ where: { id, status: 'pending' }, data: { status: approved ? 'valid' : 'rejected', reviewedBy: u.entityId, reviewedAt: new Date(), reviewNote: note } });
      if (approved && row.ownerType === 'student' && ['Giấy khám sức khỏe', 'Ảnh 3×4'].includes(row.documentType)) {
        const s = await tx.student.findUniqueOrThrow({ where: { id: row.ownerId } });
        const data: any = { ...((s.data as any) ?? {}) };
        if (row.documentType === 'Giấy khám sức khỏe') Object.assign(data, { gks_so: row.documentNo ?? '', gks_ngay_cap: dbToDate(row.issueDate), gks_han: dbToDate(row.expiryDate), gks_co_so: row.issuer ?? '' });
        await tx.student.update({ where: { id: row.ownerId }, data: row.documentType === 'Ảnh 3×4' ? { data, photoFileId: row.privateFileId } : { data } });
      }
      await this.audit.log(u, 'review', 'ho-so-so', id, row.documentType, { approved, note });
      return { id, message: approved ? 'Đã duyệt tài liệu.' : 'Đã từ chối tài liệu.' };
    });
  }
}
