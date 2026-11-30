import { BadRequestException, Injectable } from '@nestjs/common';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';
import { existsSync, mkdirSync } from 'fs';
import { readFile, unlink, writeFile } from 'fs/promises';
import { join, resolve } from 'path';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from './settings.service';
import { ScopeService } from './scope.service';
import { AuthUser, canAccess, isAdmin, isOffice, isStudent } from '../auth/access';

const AAD = Buffer.from('dtlx-private-v1');
export const MAX_PRIVATE_BYTES = 15 * 1024 * 1024;
const dir = () => process.env.UPLOAD_DIR || resolve(__dirname, '../../../../uploads/private');

/** Định dạng thật của tệp theo chữ ký đầu tệp (không tin Content-Type do máy khách gửi). */
export function sniffMime(b: Buffer): string | null {
  if (b.length > 4 && b.subarray(0, 4).toString('latin1') === '%PDF') return 'application/pdf';
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.length > 12 && b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

/** Kho tài liệu riêng tư: mã hóa AES-256-GCM (khóa lưu trong cài đặt), ghi ngoài thư mục web, chỉ đọc qua kiểm tra quyền (business-files.php). */
@Injectable()
export class PrivateFilesService {
  private created: string[] = [];
  constructor(private prisma: PrismaService, private settings: SettingsService, private scope: ScopeService) {}

  private async key(): Promise<Buffer> {
    let hex = await this.settings.get<string>('dtlx_private_document_key', '');
    if (!hex) { hex = randomBytes(32).toString('hex'); await this.settings.set(null, 'dtlx_private_document_key', hex); hex = (await this.settings.get<string>('dtlx_private_document_key', hex))!; }
    if (!/^[a-f0-9]{64}$/.test(hex)) throw new BadRequestException('Khóa kho tài liệu không hợp lệ.');
    return Buffer.from(hex, 'hex');
  }

  /** Mã hóa và lưu tệp; trả về id bản ghi private_files. `track` ghi lại tệp vừa tạo để xóa nếu giao dịch bị hủy. */
  async store(db: any, buf: Buffer, name: string, type: string, owner: number, createdBy: number, track?: string[]): Promise<number> {
    if (!(buf.length > 0 && buf.length <= MAX_PRIVATE_BYTES)) throw new BadRequestException('Tệp phải nhỏ hơn hoặc bằng 15 MB.');
    const mime = sniffMime(buf);
    if (type === 'student_photo' && !(mime ?? '').startsWith('image/')) throw new BadRequestException('Ảnh thẻ phải là ảnh hợp lệ.');
    if (!mime) throw new BadRequestException('Chỉ nhận PDF, JPEG, PNG hoặc WebP hợp lệ.');
    const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', await this.key(), iv);
    cipher.setAAD(AAD);
    const enc = Buffer.concat([cipher.update(buf), cipher.final()]), tag = cipher.getAuthTag();
    const d = dir(); if (!existsSync(d)) mkdirSync(d, { recursive: true });
    const storage = randomBytes(24).toString('hex') + '.bin', path = join(d, storage);
    await writeFile(path, Buffer.concat([iv, tag, enc]), { flag: 'wx', mode: 0o600 });
    (track ?? this.created).push(path);
    const original = name.replace(/[^\p{L}\p{N}._ -]/gu, '_').slice(0, 255) || 'tai-lieu';
    const row = await db.privateFile.create({ data: { ownerType: type, ownerId: owner, storageName: storage, originalName: original, mimeType: mime, fileSize: buf.length, checksum: createHash('sha256').update(buf).digest('hex'), createdBy } });
    return row.id;
  }
  async cleanup(paths: string[]) { for (const p of paths) await unlink(p).catch(() => undefined); }

  /** Thông tin chủ tệp (không đọc nội dung) để kiểm tra quyền. */
  meta(id: number) { return this.prisma.privateFile.findUnique({ where: { id }, select: { id: true, ownerType: true, ownerId: true } }); }

  async read(id: number): Promise<{ file: any; data: Buffer } | null> {
    const file = await this.prisma.privateFile.findUnique({ where: { id } });
    if (!file) return null;
    let raw: Buffer; try { raw = await readFile(join(dir(), file.storageName)); } catch { return null; }
    if (raw.length < 28) return null;   // tệp hỏng/cụt: coi như không tìm thấy (không để lỗi 500)
    try {
      const d = createDecipheriv('aes-256-gcm', await this.key(), raw.subarray(0, 12)); d.setAAD(AAD); d.setAuthTag(raw.subarray(12, 28));
      const data = Buffer.concat([d.update(raw.subarray(28)), d.final()]);
      return createHash('sha256').update(data).digest('hex') === file.checksum ? { file, data } : null; // tài liệu bị thay đổi
    } catch { return null; }
  }

  /** private_can_read: quyền đọc theo loại chủ tệp. */
  async canRead(u: AuthUser, file: { ownerType: string; ownerId: number }): Promise<boolean> {
    const t = file.ownerType, id = file.ownerId;
    if (t === 'dat_photo') {   // ảnh phiên chạy DAT: ownerId = mã điểm danh; học viên xem ảnh của mình, giáo viên của buổi, văn phòng theo phạm vi lớp
      const a = await this.prisma.attendance.findUnique({ where: { id }, select: { studentId: true, session: { select: { classId: true, teacherId: true } } } });
      if (!a) return false;
      if (isStudent(u)) return a.studentId === u.entityId;
      if (a.session.teacherId !== null && a.session.teacherId === u.entityId) return true;
      return isOffice(u) || isAdmin(u) ? await this.scope.canSeeClass(u, a.session.classId) : false;
    }
    if (isStudent(u)) return ['student', 'student_photo'].includes(t) && id === u.entityId;
    const studentVisible = async () => { const s = await this.prisma.student.findUnique({ where: { id }, select: { id: true, classId: true } }); return !!s && (await this.scope.canSeeStudent(u, s)); };
    if (t === 'student_photo') return studentVisible();
    if (t === 'student') return (['ho-so-so', 'hop-dong', 'dieu-chinh-dao-tao', 'hoc-phi'].some((m) => canAccess(u, m))) && (await studentVisible());
    if (t === 'teacher') return canAccess(u, 'ho-so-so') && (isAdmin(u) || id === u.entityId);
    if (t === 'vehicle') return canAccess(u, 'chi-phi-xe') || (isAdmin(u) && canAccess(u, 'ho-so-so'));
    if (t === 'finance') return canAccess(u, 'thu-chi');
    if (t === 'rental') return canAccess(u, 'don-thue-xe');
    if (t === 'rental_vehicle') return canAccess(u, 'thue-xe') || canAccess(u, 'don-thue-xe');
    return false;
  }
  isOfficeUser = isOffice;
}
