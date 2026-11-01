# Vá API cho Bước 1d (chạy một lần): nối giấy tờ vào lưu hồ sơ / chi tiết / form, thêm endpoint, đăng ký provider.
import os
root = os.path.join(os.path.dirname(__file__), '..', 'apps', 'api', 'src')
def rd(p): return open(os.path.join(root, p), encoding='utf-8').read()
def wr(p, s): open(os.path.join(root, p), 'w', encoding='utf-8').write(s)

s = rd('students/student-form.service.ts')
s = s.replace("import { StudentsService } from './students.service';", "import { StudentsService } from './students.service';\nimport { StudentDocsService } from './student-docs.service';\nimport { PrivateFilesService } from '../common/private-files.service';", 1)
s = s.replace("private students: StudentsService, private settings: SettingsService) {}", "private students: StudentsService, private settings: SettingsService, private docs: StudentDocsService, private pfiles: PrivateFilesService) {}")
# save(u, id, b, files)
s = s.replace("  async save(u: AuthUser, id: number | null, b: Record<string, any>) {\n    if (!isOffice(u)) throw new ForbiddenException('Không có quyền.');", "  async save(u: AuthUser, id: number | null, b: Record<string, any>, files: Express.Multer.File[] = []) {\n    if (!isOffice(u)) throw new ForbiddenException('Không có quyền.');\n    const created: string[] = [];")
s = s.replace("      // TODO(Bước 1c): docs[] – giấy tờ nộp trực tiếp / tải tệp.\n", "      if (b.docs !== undefined && b.docs !== null && typeof b.docs !== 'object') fail('Danh sách giấy tờ không hợp lệ.');\n")
s = s.replace("      return { id: saved.id };\n    });", "      if (b.docs) await this.docs.apply(tx, u, saved.id, b.docs, files, created);\n      return { id: saved.id };\n    }).catch(async (e) => { await this.pfiles.cleanup(created); throw e; });")
# formValues + detail: thêm dữ liệu giấy tờ
s = s.replace("    return { values: v, revision: this.students.revisionOf(s), paid, hasPassword: !!acc };", "    const m = this.metaOf(s);\n    return { values: v, revision: this.students.revisionOf(s), paid, hasPassword: !!acc, docForm: await this.docs.formList(this.prisma, id, m) };")
s = s.replace("      checklist, items, isNew: isNewMeta(m, created), upgrade: upgradeNeed(m) !== null,", "      checklist, items, isNew: isNewMeta(m, created), upgrade: upgradeNeed(m) !== null, documents: await this.docs.list(this.prisma, id, m), operationToken: (await this.operationToken(u)).token,")
wr('students/student-form.service.ts', s)

s = rd('students/students.controller.ts')
s = s.replace("import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Query } from '@nestjs/common';", "import { Body, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, ParseIntPipe, Patch, Post, Query, Res, UploadedFiles, UseInterceptors } from '@nestjs/common';\nimport { AnyFilesInterceptor } from '@nestjs/platform-express';\nimport { Response } from 'express';")
s = s.replace("import { StudentFormService } from './student-form.service';", "import { StudentFormService } from './student-form.service';\nimport { StudentDocsService } from './student-docs.service';\nimport { PrivateFilesService } from '../common/private-files.service';")
s = s.replace("  constructor(private f: StudentFormService) {}", "  constructor(private f: StudentFormService, private d: StudentDocsService) {}")
s = s.replace("  @Post('save') @OfficeOnly() create(@CurrentUser() u: AuthUser, @Body() b: any) { return this.f.save(u, null, b); }", "  @Post('save') @OfficeOnly() @UseInterceptors(AnyFilesInterceptor({ limits: { fileSize: 15 * 1024 * 1024 } })) create(@CurrentUser() u: AuthUser, @Body() b: any, @UploadedFiles() files: Express.Multer.File[]) { return this.f.save(u, null, b, files); }")
s = s.replace("  @Post(':id/save') @OfficeOnly() update(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.f.save(u, id, b); }", "  @Post(':id/save') @OfficeOnly() @UseInterceptors(AnyFilesInterceptor({ limits: { fileSize: 15 * 1024 * 1024 } })) update(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any, @UploadedFiles() files: Express.Multer.File[]) { return this.f.save(u, id, b, files); }\n  @Post(':id/documents-intake') @OfficeOnly() @UseInterceptors(AnyFilesInterceptor({ limits: { fileSize: 15 * 1024 * 1024 } })) intake(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any, @UploadedFiles() files: Express.Multer.File[]) { return this.d.intake(u, id, b, files); }")
s += """
/** Phát tệp đã giải mã sau khi kiểm tra quyền đọc (trang tep-ho-so của bản gốc). */
@Controller('private-files')
export class PrivateFilesController {
  constructor(private p: PrivateFilesService) {}
  @Get(':id') async get(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Res() res: Response) {
    const r = await this.p.read(id);
    if (!r) throw new NotFoundException('Không tìm thấy tệp.');
    if (!(await this.p.canRead(u, r.file))) throw new ForbiddenException('Bạn không có quyền xem tệp này.');
    res.setHeader('Content-Type', r.file.mimeType); res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(r.file.originalName)}`);
    res.send(r.data);
  }
}
"""
wr('students/students.controller.ts', s)

s = rd('app.module.ts')
s = s.replace("import { StudentFormController, StudentsController } from './students/students.controller';", "import { PrivateFilesController, StudentFormController, StudentsController } from './students/students.controller';\nimport { StudentDocsService } from './students/student-docs.service';")
s = s.replace("controllers: [StudentFormController, StudentsController, StudentExtraController],\n  providers: [StudentsService, StudentExtraService, StudentFormService],", "controllers: [StudentFormController, StudentsController, StudentExtraController, PrivateFilesController],\n  providers: [StudentsService, StudentExtraService, StudentFormService, StudentDocsService],")
wr('app.module.ts', s)

s = rd('common/common.module.ts')
s = s.replace("import { SettingsService } from './settings.service';", "import { SettingsService } from './settings.service';\nimport { PrivateFilesService } from './private-files.service';")
s = s.replace("ProgressService, SettingsService], exports: [ScopeService, AuditService, NotifyService, ProgressService, SettingsService]", "ProgressService, SettingsService, PrivateFilesService], exports: [ScopeService, AuditService, NotifyService, ProgressService, SettingsService, PrivateFilesService]")
wr('common/common.module.ts', s)
print('ok')
