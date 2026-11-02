import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../common/audit.service';
import { ScopeService } from '../common/scope.service';
import { PrivateFilesService } from '../common/private-files.service';
import { SettingsService } from '../common/settings.service';
import { AuthUser, isOffice } from '../auth/access';
import { teacherDocumentList } from '../common/teacher-rules';
import { Meta, docCatalog, docRequirements, documentList } from '../common/legal-student';
import { dateToDb, dbToDate, isDate, nowVN } from '../common/time';
import { sanitizeTextarea } from '../common/fee-schedule';
import { withNamedLock } from '../common/lock';

const fail = (m: string): never => { throw new BadRequestException(m); };
const dataOf = (s: any): Record<string, any> => (s?.data && typeof s.data === 'object' && !Array.isArray(s.data) ? { ...(s.data as any) } : {});
type FileRow = { id: number; status: string; privateFileId: number; createdAt: string; documentNo: string | null; issueDate: string; expiryDate: string; issuer: string | null };
export interface DocStatus { direct: any | null; files: Record<string, FileRow>; ok: boolean; partial: string; expired: boolean; online: FileRow | null }

/** biz_text / biz_date của bản gốc. */
const bizText = (row: any, key: string, max: number) => { const raw = row?.[key] ?? ''; if (typeof raw === 'object') fail(`Dữ liệu ${key} không hợp lệ.`); const v = sanitizeTextarea(raw); if (v.length > max) fail(`Vui lòng kiểm tra ${key}.`); return v; };
const bizDate = (row: any, key: string) => { const v = bizText(row, key, 10); if (v && !isDate(v)) fail(`Ngày không hợp lệ: ${key}.`); return v; };

@Injectable()
export class StudentDocsService {
  constructor(private prisma: PrismaService, private audit: AuditService, private scope: ScopeService, private files: PrivateFilesService, private settings: SettingsService) {}

  /** legal_direct_verified: bản giấy đã được kiểm tra và chưa hết hạn. */
  private directOk(r: any, today: string) { return !!r && typeof r === 'object' && Object.keys(r).length > 0 && !('verified' in r && !r.verified) && (!r.expiry_date || r.expiry_date >= today); }

  /** legal_document_status('student', id, type, m). */
  async status(db: any, id: number, type: string, m: Meta, owner: 'student' | 'teacher' = 'student'): Promise<DocStatus> {
    const today = nowVN().date;
    const direct = m.nhan_truc_tiep && typeof m.nhan_truc_tiep === 'object' && m.nhan_truc_tiep[type] ? m.nhan_truc_tiep[type] : null;
    const shape = (r: any): FileRow => ({ id: r.id, status: r.status, privateFileId: r.privateFileId, createdAt: r.createdAt ? new Date(r.createdAt).toISOString() : '', documentNo: r.documentNo, issueDate: dbToDate(r.issueDate), expiryDate: dbToDate(r.expiryDate), issuer: r.issuer });
    const fetch = async (docType: string, pendingOnly = false): Promise<FileRow | null> => {
      if (!id) return null;
      const rows = await db.document.findMany({ where: { ownerType: owner, ownerId: id, documentType: docType, status: pendingOnly ? 'pending' : { in: ['valid', 'pending'] } }, orderBy: { id: 'desc' } });
      rows.sort((a: any, b: any) => Number(b.status === 'valid') - Number(a.status === 'valid') || b.id - a.id);
      return rows[0] ? shape(rows[0]) : null;
    };
    const valid = (r: FileRow | null) => !!r && r.status === 'valid' && (!r.expiryDate || r.expiryDate >= today);
    const files: Record<string, FileRow> = {};
    const online = await fetch(type);
    if (online) files['File'] = online;
    if (online && online.status === 'valid') { const p = await fetch(type, true); if (p) files['Bản mới chờ kiểm tra'] = p; }
    let ok = this.directOk(direct, today) || valid(online);
    let partial = '';
    if (type === 'CCCD') {
      const front = await fetch('CCCD - mặt trước'), back = await fetch('CCCD - mặt sau');
      if (front) files['Mặt trước'] = front; if (back) files['Mặt sau'] = back;
      for (const [dt, label] of [['CCCD - mặt trước', 'Mặt trước mới chờ kiểm tra'], ['CCCD - mặt sau', 'Mặt sau mới chờ kiểm tra']] as const) {
        const p = await fetch(dt, true); if (p && !Object.values(files).some((f) => f.id === p.id)) files[label] = p;
      }
      ok = ok || (valid(front) && valid(back));
      if (!ok && !!front !== !!back) partial = front ? 'Thiếu mặt sau' : 'Thiếu mặt trước';
    }
    if (type === 'Ảnh 3×4' && !online && (m.anh_the_private || m.anh_the_id)) {
      ok = true;
      if (m.anh_the_private && Number.isFinite(Number(m.anh_the_private))) files['Ảnh đã lưu'] = { id: 0, status: 'valid', privateFileId: Number(m.anh_the_private), createdAt: '', documentNo: null, issueDate: '', expiryDate: '', issuer: null };
    }
    let expired = !!(direct && direct.expiry_date && direct.expiry_date < today);
    for (const f of Object.values(files)) if (f.status === 'valid' && f.expiryDate && f.expiryDate < today) expired = true;
    if (direct && direct.staff) {
      const st = await db.staff.findUnique({ where: { id: Number(direct.staff) }, select: { fullName: true } });
      (direct as any).staff_name = st?.fullName ?? '';
    }
    return { direct, files, ok, partial, expired, online: Object.values(files)[0] ?? null };
  }

  /** Danh sách giấy tờ + trạng thái (cho bảng "Giấy tờ đã nộp" ở trang chi tiết). */
  async list(db: any, id: number, m: Meta) {
    const cfg = docRequirements(await this.settings.get<Record<string, string[]>>('dtlx_qldt_document_requirements'));
    const out = [];
    for (const d of documentList(m, cfg)) out.push({ ...d, status: await this.status(db, id, d.type, m) });
    return out;
  }
  /** Giấy tờ của hồ sơ giáo viên + trạng thái (teacherDocumentList). */
  async listTeacher(db: any, id: number, m: Meta) {
    const out = [];
    for (const d of teacherDocumentList(m as any)) out.push({ ...d, status: await this.status(db, id, d.type, m, 'teacher') });
    return out;
  }
  /** Danh mục giấy tờ cho form thêm mới (chưa có hồ sơ). */
  newForm() { return this.formList(this.prisma, 0, {}); }
  /** Giấy tờ nhóm "hoc" của danh mục đầy đủ (card Giấy tờ trong form thêm/sửa) + GKSK. */
  async formList(db: any, id: number, m: Meta) {
    const cfg = docRequirements(await this.settings.get<Record<string, string[]>>('dtlx_qldt_document_requirements'));
    const out: any[] = [];
    for (const [type, def] of Object.entries(docCatalog())) if (def.group === 'hoc') out.push({ type, def, required: cfg[type] ?? [], status: id ? await this.status(db, id, type, m) : null });
    return { rows: out, gksk: { required: cfg['Giấy khám sức khỏe'] ?? [], status: id ? await this.status(db, id, 'Giấy khám sức khỏe', m) : null } };
  }

  /**
   * legal_apply_documents: ghi nhận giấy tờ nhận trực tiếp + tải tệp. Gọi TRONG giao dịch (tx).
   * `rows`: { '0': {type, direct, verified, date, document_no, issue_date, expiry_date, issuer}, ... }; `files`: tệp multer (doc_file_<i>, doc_file_<i>_b).
   */
  async apply(tx: any, u: AuthUser, id: number, rows: unknown, files: Express.Multer.File[], created: string[], owner: 'student' | 'teacher' = 'student'): Promise<number> {
    if (rows === undefined || rows === null) return 0;
    if (typeof rows !== 'object') fail('Dữ liệu giấy tờ không hợp lệ.');
    const list = Object.entries(rows as Record<string, any>);
    if (!list.length) return 0;
    if (!isOffice(u)) fail('Chỉ quản lý hoặc Sắp lịch được xác nhận nhận và kiểm tra giấy tờ.');
    const s = owner === 'teacher' ? await tx.staff.findUniqueOrThrow({ where: { id } }) : await tx.student.findUniqueOrThrow({ where: { id } });
    const data = dataOf(s);
    const m: Meta = { ...data, cccd: s.cccd ?? '', hang_dang_ky: s.licenseClass ?? '', gplx_cu_hang: s.currentLicense ?? '', ngay_sinh: dbToDate(s.dob), anh_the_private: s.photoFileId || data.anh_the_private || '' };
    const cfg = docRequirements(await this.settings.get<Record<string, string[]>>('dtlx_qldt_document_requirements'));
    const allowed = (owner === 'teacher' ? teacherDocumentList(teacherMeta(s, data)) : documentList(m, cfg)).map((d) => d.type);
    // Kho tài liệu cho phép nộp cả các loại ẩn theo hạng trong form thêm/sửa (hiện/ẩn bằng JS) – chỉ nhận loại thuộc danh sách của hồ sơ.
    const today = nowVN().date;
    const direct: Record<string, any> = data.nhan_truc_tiep && typeof data.nhan_truc_tiep === 'object' ? { ...data.nhan_truc_tiep } : {};
    const before = JSON.stringify(direct);
    const linked: Record<string, string> = {}, uploads: Record<string, number> = {};
    let changed = 0;
    const fileOf = (field: string) => files.find((f) => f.fieldname === field && f.size > 0);
    const store = async (field: string, docType: string, fileOwner: string, details: any) => {
      const f = fileOf(field)!;
      const fid = await this.files.store(tx, f.buffer, f.originalname || 'tai-lieu', fileOwner, id, u.entityId, created);
      const prev = await tx.document.findMany({ where: { ownerType: owner, ownerId: id, documentType: docType, status: { in: ['valid', 'pending'] } }, orderBy: { id: 'desc' }, select: { id: true } });
      let number = details.document_no, expiry = details.expiry_date || null;
      if (docType === 'Giấy khám sức khỏe') { number = number || String(m.gks_so ?? ''); expiry = expiry || (isDate(String(m.gks_han ?? '')) ? m.gks_han : null); }
      const doc = await tx.document.create({ data: { ownerType: owner, ownerId: id, documentType: docType, documentNo: number || null, issueDate: details.issue_date ? dateToDb(details.issue_date) : null, expiryDate: expiry ? dateToDb(expiry) : null, issuer: details.issuer || null, privateFileId: fid, supersedesId: prev[0]?.id ?? 0, attachmentId: 0, status: 'pending', reviewedBy: 0, reviewNote: '', note: 'Bản số tải từ hồ sơ, chờ kiểm tra' } });
      uploads[docType] = doc.id;
    };
    for (const [key, row] of list) {
      if (!row || typeof row !== 'object') continue;
      const type = String(row.type ?? '');
      if (!allowed.includes(type)) continue;
      const i = key.replace(/\D/g, '');
      const details = { document_no: bizText(row, 'document_no', 100), issue_date: bizDate(row, 'issue_date'), expiry_date: bizDate(row, 'expiry_date'), issuer: bizText(row, 'issuer', 255) };
      if (details.issue_date && details.expiry_date && details.issue_date > details.expiry_date) fail('Ngày hết hạn phải sau ngày cấp.');
      if (row.verified && !row.direct) fail('Cần ghi nhận nhận bản giấy trước khi xác nhận đã kiểm tra.');
      if (row.direct) {
        const date = 'date' in row ? (bizDate(row, 'date') || today) : direct[type]?.date ?? today;
        if (date > today) fail('Ngày nhận giấy tờ không được ở tương lai.');
        const receipt = { ...details, date, verified: row.verified ? 1 : 0 };
        const old = direct[type] ?? {};
        if (Object.keys(receipt).some((k) => (old as any)[k] != (receipt as any)[k])) {
          const same = (old.date ?? '') === date, now = new Date().toISOString();
          direct[type] = { ...receipt, staff: same ? old.staff ?? u.entityId : u.entityId, at: same ? old.at ?? now : now, updated_by: u.entityId, updated_at: now, reviewed_by: row.verified ? u.entityId : 0, reviewed_at: row.verified ? now : null };
          if (row.verified) linked[type] = date;
          changed++;
        }
      } else if (direct[type]) { delete direct[type]; changed++; }
      if (i === '') continue;
      const targets: [string, string][] = type === 'CCCD' ? [[`doc_file_${i}`, 'CCCD - mặt trước'], [`doc_file_${i}_b`, 'CCCD - mặt sau']] : [[`doc_file_${i}`, type]];
      for (const [field, docType] of targets) {
        if (!fileOf(field)) continue;
        await store(field, docType, type === 'Ảnh 3×4' ? 'student_photo' : owner, details);
        changed++;
      }
    }
    const patch: Record<string, any> = {};
    if (JSON.stringify(direct) !== before) patch.nhan_truc_tiep = direct;
    for (const [type, key] of [['Đơn đề nghị học lái xe', 'don_ngay'], ['Bản khai thời gian lái xe an toàn', 'ban_khai_ngay']] as const) if (linked[type] && !m[key]) patch[key] = linked[type];
    if (linked['Bằng tốt nghiệp THCS'] && m.bang_thcs !== 'co') patch.bang_thcs = 'co';
    if (Object.keys(patch).length) await (owner === 'teacher' ? tx.staff : tx.student).update({ where: { id }, data: { data: { ...data, ...patch } } });
    if (changed) await this.audit.log(u, 'documents', 'ho-so-so', id, 'Giấy tờ hồ sơ', { before: JSON.parse(before), after: direct, uploads });
    return changed;
  }

  /** Form "Lưu giấy tờ" ở trang chi tiết (document_intake). */
  async intake(u: AuthUser, id: number, body: any, files: Express.Multer.File[]) {
    if (!isOffice(u)) throw new ForbiddenException('Chỉ tài khoản quản lý hoặc Sắp lịch được cập nhật giấy tờ.');
    const s = await this.prisma.student.findUnique({ where: { id }, select: { classId: true } });
    if (!s || !(await this.scope.canSeeClass(u, s.classId))) fail('Học viên ngoài phạm vi phụ trách.');
    const tok = String(body?.operation_token ?? '');
    const created: string[] = [];
    try {
      const changed = await withNamedLock(this.prisma, 'student-save', async (tx) => {
        if (!/^[a-f0-9]{32}$/.test(tok) || (await tx.businessToken.deleteMany({ where: { token: tok } })).count === 0) fail('Biểu mẫu đã xử lý hoặc hết hạn.');
        return this.apply(tx, u, id, body?.docs, files, created);
      });
      return { changed, message: changed ? 'Đã cập nhật giấy tờ.' : 'Không có thay đổi nào về giấy tờ.' };
    } catch (e) { await this.files.cleanup(created); throw e; }
  }
}

/** Siêu dữ liệu giáo viên theo tên trường gốc (loai_giao_vien, chuyen_mon…) từ hàng staff + data JSON. */
export function teacherMeta(s: any, data: Record<string, any>) {
  return { ...data, loai_giao_vien: s.teacherType ?? '', chuyen_mon: s.specialty ?? '', hang_gplx: s.licenseClasses ?? '', gp_day_so: s.permitNo ?? '', gp_day_han: dbToDate(s.permitExpiry) };
}
