/** Công cụ: xuất CSV/PDF, sao lưu mã hóa, phục hồi, đặt lại dữ liệu test (port của views/cong-cu.php, restore.php, dat-lai-du-lieu.php). */
import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, NotFoundException, Param, ParseIntPipe, Post, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';
import { existsSync, mkdirSync } from 'fs';
import { readFile, writeFile } from 'fs/promises';
import { dirname, join, resolve } from 'path';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../common/audit.service';
import { Access, AdminOnly, CurrentUser, StaffOnly } from '../auth/decorators';
import { AuthUser } from '../auth/access';
import { dbToDate } from '../common/time';
import { withNamedLock } from '../common/lock';
import { paidAmount } from '../common/student-rules';

const AAD = Buffer.from('dtlx-backup-v1');
const fail = (m: string): never => { throw new BadRequestException(m); };
const uploadsDir = () => process.env.UPLOAD_DIR || resolve(__dirname, '../../../../uploads/private');
const backupDir = () => join(dirname(uploadsDir()), 'backups');
const SKIP = ['_prisma_migrations', 'backups'];

export const csvCell = (v: unknown) => { const s = String(v ?? ''); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
export const csvLine = (a: unknown[]) => a.map(csvCell).join(',') + '\r\n';
const sizeFormat = (n: number) => (n >= 1048576 ? (n / 1048576).toFixed(2).replace('.', ',') + ' MB' : n >= 1024 ? (n / 1024).toFixed(2).replace('.', ',') + ' KB' : n + ' B');
const sqlDate = (d: Date) => d.toISOString().slice(0, 23).replace('T', ' ');

/** Định nghĩa kế hoạch xóa dữ liệu test: bảng => điều kiện WHERE (1=1 = xóa hết). */
export const resetTables = (keep: number[]): Record<string, string> => {
  const k = keep.length ? keep.map(Number).join(',') : '0';
  return { students: '1=1', classes: '1=1', class_teachers: '1=1', sessions: '1=1', session_participants: '1=1', attendance: '1=1', payments: '1=1', exam_sessions: '1=1', exam_results: '1=1', contracts: '1=1', documents: '1=1', notifications: '1=1', requests: '1=1', feedback: '1=1', qr_tokens: '1=1', people: '1=1', business_operations: '1=1', private_files: '1=1',
    teacher_slots: `teacher_id NOT IN (${k})`, payroll: `teacher_id NOT IN (${k})`, staff: `id NOT IN (${k})`, accounts: `NOT (role<>'hoc_vien' AND entity_id IN (${k}))`, finance_entries: '(student_id>0 OR class_id>0)', revenue_entries: 'class_id>0', obligations: 'class_id>0' };
};
export const RESET_PHRASE = 'XOA DU LIEU TEST';

@Injectable()
export class ToolsService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}
  private raw = (sql: string, ...p: any[]) => this.prisma.$queryRawUnsafe<any[]>(sql, ...p);

  async home() {
    const backups = (await this.prisma.backup.findMany({ orderBy: { id: 'desc' } })).map((b) => ({ id: b.id, name: b.fileName, at: new Date(b.createdAt.getTime() + 7 * 3600e3).toISOString().slice(0, 19).replace('T', ' '), size: sizeFormat(b.fileSize), checksum: (b.checksum ?? '').slice(0, 16) }));
    const versions = (await this.prisma.dataVersion.findMany({ orderBy: { id: 'desc' }, take: 100 })).map((v) => ({ at: new Date(v.createdAt.getTime() + 7 * 3600e3).toISOString().slice(0, 19).replace('T', ' '), module: v.moduleName, id: v.entityId, action: v.actionName, account: v.accountId }));
    return { backups, versions };
  }

  async csv(type: string): Promise<{ name: string; body: string }> {
    const stamp = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 19).replace(/[-:T]/g, '').replace(/^(\d{8})(\d{6})$/, '$1-$2');
    let out = '﻿';
    if (type === 'payments') {
      out += csvLine(['Phiếu', 'Ngày', 'Học viên', 'Số tiền', 'Hình thức', 'Người thu']);
      for (const r of await this.prisma.payment.findMany({ orderBy: { paidDate: 'asc' }, include: { student: { select: { fullName: true } }, collector: { select: { fullName: true } } } })) out += csvLine([r.receiptCode, dbToDate(r.paidDate), r.student.fullName, Number(r.amount), r.method ?? '', r.collector?.fullName ?? '']);
    } else if (type === 'results') {
      out += csvLine(['Đợt thi', 'Học viên', 'Kết quả', 'Lần thi']);
      const sess = new Map((await this.prisma.examSession.findMany()).map((e) => [e.id, `${dbToDate(e.examDate)} ${e.location ?? ''}`.trim()]));
      for (const r of await this.prisma.examResult.findMany()) out += csvLine([sess.get(r.examSessionId) ?? '', (await this.prisma.student.findUnique({ where: { id: r.studentId }, select: { fullName: true } }))?.fullName ?? '', r.overallResult ?? '', r.attemptNo]);
    } else {
      type = 'students';
      out += csvLine(['Mã hồ sơ', 'Họ tên', 'Hạng', 'Lớp', 'Trạng thái', 'CCCD', 'SĐT', 'Tổng học phí', 'Đã đóng']);
      for (const s of await this.prisma.student.findMany({ orderBy: { id: 'asc' }, include: { class: { select: { name: true } } } })) {
        const a = await this.prisma.payment.aggregate({ where: { studentId: s.id }, _sum: { amount: true }, _count: { _all: true } }), d = (s.data as any) ?? {};
        out += csvLine([s.profileCode ?? '', s.fullName, s.licenseClass ?? '', s.class?.name ?? '', s.status, s.cccd ?? '', s.phone ?? '', Number(s.tuitionTotal), paidAmount(d.openingPaid, Number(a._sum.amount ?? 0), a._count._all, d.paidLegacy)]);
      }
    }
    return { name: `qldt-${type}-${stamp}.csv`, body: out };
  }

  async pdfRows() { return (await this.prisma.student.findMany({ orderBy: { id: 'asc' }, include: { class: { select: { name: true } } } })).map((s) => ({ code: s.profileCode ?? '', name: s.fullName, license: s.licenseClass ?? '', className: s.class?.name ?? '', status: s.status })); }

  /* ---------------- sao lưu / phục hồi ---------------- */
  private async tableMeta() {
    const rows = await this.raw(`SELECT TABLE_NAME AS t, COLUMN_NAME AS c, DATA_TYPE AS d FROM information_schema.columns WHERE table_schema = DATABASE() ORDER BY TABLE_NAME, ORDINAL_POSITION`);
    const m = new Map<string, { c: string; d: string }[]>();
    for (const r of rows) if (!SKIP.includes(r.t)) m.set(r.t, [...(m.get(r.t) ?? []), { c: r.c, d: String(r.d).toLowerCase() }]);
    return m;
  }
  private plain(v: any): any {
    if (v === null || v === undefined) return null;
    if (v instanceof Date) return { $d: sqlDate(v) };
    if (typeof v === 'bigint') return Number(v);
    if (Buffer.isBuffer(v)) return { $b: v.toString('base64') };
    if (typeof v === 'object' && typeof (v as any).toFixed === 'function') return String(v);
    return v;
  }
  private revive(v: any, type: string): any {
    if (v === null || v === undefined) return null;
    if (typeof v === 'object' && '$d' in v) return v.$d;
    if (typeof v === 'object' && '$b' in v) return Buffer.from(v.$b, 'base64');
    if (type === 'json') return JSON.stringify(v);
    if (typeof v === 'object') return JSON.stringify(v);
    return v;
  }

  /** build_backup(): chụp toàn bộ bảng + tệp riêng tư, mã hóa AES-256-GCM, ghi vào bảng backups. */
  async buildBackup(u: AuthUser | null, label = '') {
    const meta = await this.tableMeta(), payload: any = { version: '4.0.0', created_at: new Date().toISOString(), tables: {}, private_storage: {} };
    for (const [t] of meta) payload.tables[t] = (await this.raw(`SELECT * FROM \`${t}\``)).map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, this.plain(v)])));
    for (const f of payload.tables.private_files ?? []) {
      const p = join(uploadsDir(), String(f.storage_name));
      if (!existsSync(p)) fail('Kho tài liệu thiếu file; chưa tạo sao lưu.');
      payload.private_storage[f.storage_name] = (await readFile(p)).toString('base64');
    }
    const json = JSON.stringify(payload), key = randomBytes(32), iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', key, iv); c.setAAD(AAD);
    const enc = Buffer.concat([c.update(json, 'utf8'), c.final()]), tag = c.getAuthTag();
    mkdirSync(backupDir(), { recursive: true });
    const path = join(backupDir(), 'backup-' + randomBytes(24).toString('hex') + '.bin'), bytes = Buffer.concat([iv, tag, enc]);
    await writeFile(path, bytes, { mode: 0o600 });
    const stamp = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 19).replace(/[-:T]/g, '').replace(/^(\d{8})(\d{6})$/, '$1-$2');
    const row = await this.prisma.backup.create({ data: { fileName: `qldt-backup-${stamp}${label}.json`, filePath: path, fileSize: Buffer.byteLength(json), checksum: createHash('sha256').update(bytes).digest('hex'), keyMaterial: key.toString('hex'), createdBy: u?.entityId ?? 0 } });
    return row.id;
  }

  async download(id: number): Promise<{ name: string; body: string }> {
    const b = await this.prisma.backup.findUnique({ where: { id } });
    if (!b || !existsSync(b.filePath)) throw new NotFoundException('Bản sao lưu không tồn tại hoặc checksum không hợp lệ.');
    const raw = await readFile(b.filePath);
    if (createHash('sha256').update(raw).digest('hex') !== b.checksum) throw new NotFoundException('Bản sao lưu không tồn tại hoặc checksum không hợp lệ.');
    if (!b.keyMaterial || !/^[a-f0-9]{64}$/.test(b.keyMaterial)) fail('File sao lưu không hợp lệ.');
    try { const d = createDecipheriv('aes-256-gcm', Buffer.from(b.keyMaterial!, 'hex'), raw.subarray(0, 12)); d.setAAD(AAD); d.setAuthTag(raw.subarray(12, 28)); return { name: b.fileName, body: Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8') }; }
    catch { fail('Không giải mã được sao lưu.'); }
    return { name: '', body: '' };
  }

  /** restore_backup(): luôn sao lưu bản hiện tại trước, rồi thay dữ liệu trong một giao dịch. */
  async restore(u: AuthUser, confirm: string, file: Buffer | undefined) {
    if (confirm !== 'PHUC-HOI') fail('Chuỗi xác nhận không đúng.');
    let payload: any = null; try { payload = file ? JSON.parse(file.toString('utf8')) : null; } catch { /* sai định dạng */ }
    if (!payload || !payload.tables || !payload.version) fail('File sao lưu không hợp lệ.');
    const meta = await this.tableMeta();
    for (const t of Object.keys(payload.tables)) if (!SKIP.includes(t) && !meta.has(t)) fail(`File sao lưu có bảng không hợp lệ: ${t}.`);
    const before = await this.buildBackup(u, '-truoc-phuc-hoi');
    await withNamedLock(this.prisma, 'calendar-write', async (tx) => {
      await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS=0');
      try {
        for (const [t, cols] of meta) {
          await tx.$executeRawUnsafe(`DELETE FROM \`${t}\``);
          const rows: any[] = payload.tables[t] ?? [];
          for (let i = 0; i < rows.length; i += 200) {
            const chunk = rows.slice(i, i + 200), names = cols.filter((c) => c.c in chunk[0]);
            if (!names.length) continue;
            const sql = `INSERT INTO \`${t}\` (${names.map((c) => '`' + c.c + '`').join(',')}) VALUES ${chunk.map(() => '(' + names.map(() => '?').join(',') + ')').join(',')}`;
            await tx.$executeRawUnsafe(sql, ...chunk.flatMap((r) => names.map((c) => this.revive(r[c.c], c.d))));
          }
        }
      } finally { await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS=1'); }
    });
    mkdirSync(uploadsDir(), { recursive: true });
    for (const [name, b64] of Object.entries<string>(payload.private_storage ?? {})) if (/^[A-Za-z0-9._-]+$/.test(name)) await writeFile(join(uploadsDir(), name), Buffer.from(b64, 'base64'), { mode: 0o600 });
    await this.audit.log(u, 'update', 'cong-cu', before, 'Phục hồi dữ liệu');
    return { message: 'Đã phục hồi dữ liệu.' };
  }

  /* ---------------- đặt lại dữ liệu test ---------------- */
  async resetPlan() {
    const keep = (await this.prisma.staff.findMany({ where: { superAdmin: true }, select: { id: true, fullName: true } }));
    const keepFallback = keep.length ? keep : await this.prisma.staff.findMany({ where: { role: 'admin' }, select: { id: true, fullName: true } });
    const ids = keepFallback.map((k) => k.id), tables = resetTables(ids), counts: Record<string, number> = {};
    for (const [t, where] of Object.entries(tables)) counts[t] = Number((await this.raw(`SELECT COUNT(*) AS n FROM \`${t}\` WHERE ${where}`))[0].n);
    const staffTotal = await this.prisma.staff.count();
    return { keep: keepFallback.map((k) => k.fullName), keepIds: ids, tables, counts, labels: { students: counts.students, staff: Math.max(0, staffTotal - ids.length), classes: counts.classes, sessions: counts.sessions, payments: counts.payments, exam_sessions: counts.exam_sessions, exam_results: counts.exam_results } };
  }
  async resetRun(u: AuthUser, confirm: string) {
    if (!u.superAdmin) throw new ForbiddenException('Chỉ quản trị cấp cao dùng công cụ này.');
    if (confirm !== RESET_PHRASE) fail('Chưa gõ đúng cụm xác nhận.');
    const plan = await this.resetPlan();
    if (!plan.keepIds.length) fail('Không tìm thấy tài khoản quản trị cấp cao để giữ lại.');
    if (!plan.keepIds.includes(u.entityId)) fail('Tài khoản đang đăng nhập phải nằm trong danh sách được giữ.');
    const dir = join(dirname(uploadsDir()), 'reset-backup-' + new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 19).replace(/[-:T]/g, '').replace(/^(\d{8})(\d{6})$/, '$1-$2'));
    mkdirSync(dir, { recursive: true });
    const dump: any = { at: new Date().toISOString(), keep_staff: plan.keepIds, tables: {} };
    for (const [t, where] of Object.entries(plan.tables)) dump.tables[t] = (await this.raw(`SELECT * FROM \`${t}\` WHERE ${where}`)).map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, this.plain(v)])));
    const body = JSON.stringify(dump); if (body.length <= 10) fail('Tệp sao lưu rỗng.');
    await writeFile(join(dir, 'backup.json'), body, { mode: 0o600 });
    await withNamedLock(this.prisma, 'student-save', async (tx) => {
      await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS=0');
      try { for (const [t, where] of Object.entries(plan.tables)) await tx.$executeRawUnsafe(`DELETE FROM \`${t}\` WHERE ${where}`); } finally { await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS=1'); }
    });
    await this.audit.log(u, 'delete', 'dat-lai-du-lieu', 0, 'Đặt lại dữ liệu test', { deleted_counts: plan.counts, backup: dir.split(/[\\/]/).pop(), kept_staff: plan.keepIds });
    return { message: 'Đã xóa dữ liệu test. Bản sao lưu: ' + dir.split(/[\\/]/).pop() + '/backup.json' };
  }
}

@Controller('tools')
@StaffOnly()
export class ToolsController {
  constructor(private s: ToolsService) {}
  @Get() @Access('cong-cu') home() { return this.s.home(); }
  @Get('csv') @Access('cong-cu') async csv(@Query('type') type: string, @Res() res: any) { const f = await this.s.csv(type); res.setHeader('Content-Type', 'text/csv; charset=UTF-8'); res.setHeader('Content-Disposition', `attachment; filename="${f.name}"`); res.send(f.body); }
  @Get('pdf') @Access('cong-cu') pdf() { return this.s.pdfRows(); }
  @Post('backup') @AdminOnly() @Access('cong-cu') async backup(@CurrentUser() u: AuthUser) { return { id: await this.s.buildBackup(u) }; }
  @Get('download/:id') @AdminOnly() @Access('cong-cu') async download(@Param('id', ParseIntPipe) id: number, @Res() res: any) { const f = await this.s.download(id); res.setHeader('Content-Type', 'application/json'); res.setHeader('Content-Disposition', `attachment; filename="${f.name}"`); res.send(f.body); }
  @Post('restore') @AdminOnly() @Access('cong-cu') @UseInterceptors(FileInterceptor('backup_file', { limits: { fileSize: 200 * 1024 * 1024 } })) restore(@CurrentUser() u: AuthUser, @Body() b: any, @UploadedFile() f?: Express.Multer.File) { return this.s.restore(u, String(b.confirm_text ?? ''), f?.buffer); }
  @Get('reset-plan') resetPlan(@CurrentUser() u: AuthUser) { if (!u.superAdmin) throw new ForbiddenException('Chỉ quản trị cấp cao dùng công cụ này.'); return this.s.resetPlan(); }
  @Post('reset') reset(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.resetRun(u, String(b.confirm ?? '')); }
}
