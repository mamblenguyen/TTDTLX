import { Body, Controller, Delete, ForbiddenException, Get, HttpCode, NotFoundException, Param, ParseIntPipe, Patch, Post, Query, Res, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { AnyFilesInterceptor } from '@nestjs/platform-express';
import { Response } from 'express';
import { StudentsService } from './students.service';
import { StudentFormService } from './student-form.service';
import { StudentDocsService } from './student-docs.service';
import { ExamReadinessService } from './exam-readiness.service';
import { PrivateFilesService } from '../common/private-files.service';
import { CurrentUser, OfficeOnly, StaffOnly } from '../auth/decorators';
import { AuthUser } from '../auth/access';

@Controller('students')
export class StudentFormController {
  constructor(private f: StudentFormService, private d: StudentDocsService) {}
  @Post('operation-token') @OfficeOnly() token(@CurrentUser() u: AuthUser) { return this.f.operationToken(u); }
  @Get('doc-form') @OfficeOnly() docForm() { return this.d.newForm(); }
  @Post('kiem-trung') @HttpCode(200) @OfficeOnly() kiemTrung(@CurrentUser() u: AuthUser, @Body() b: any) { return this.f.kiemTrung(u, b ?? {}); }
  @Get(':id/form') @OfficeOnly() form(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.f.formValues(u, id); }
  @Get(':id/detail') @StaffOnly() detail(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.f.detail(u, id); }
  @Post(':id/cho-thi') @OfficeOnly() choThi(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.f.markReadyForExam(u, id); }
  @Post('du-giay-to') @OfficeOnly() docsMany(@CurrentUser() u: AuthUser, @Body() b: any) { return this.f.setDocsCompleteMany(u, b?.ids, b?.on); }
  @Post('ho-so-thu') @OfficeOnly() thuMany(@CurrentUser() u: AuthUser, @Body() b: any) { return this.f.setHoSoThu(u, b?.ids, b?.on); }
  @Get('can-vao-hoc') @OfficeOnly() canVaoHoc(@CurrentUser() u: AuthUser) { return this.f.canVaoHoc(u); }
  @Post(':id/vao-hoc') @HttpCode(200) @OfficeOnly() vaoHoc(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.f.vaoHoc(u, id); }
  @Post(':id/bang-ve') @OfficeOnly() bangVe(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.f.setBangVe(u, id, b); }
  @Post(':id/du-giay-to') @OfficeOnly() docsOne(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.f.setDocsComplete(u, id, b?.on); }
  @Post(':id/treo-gio-bat-dau') @OfficeOnly() treoGioBatDau(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.f.setTreoGioBatDau(u, id, b?.ngay); }
  @Post(':id/tk-treo-gio') @OfficeOnly() tkTreoGio(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.f.setTkTreoGio(u, id, b?.on); }
  @Post(':id/online-done') @OfficeOnly() onlineDone(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.f.markOnlineDone(u, id, b?.on); }
  @Post(':id/online-info') @OfficeOnly() onlineInfo(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.f.sendOnlineInfo(u, id); }
  @Post(':id/online-hours') @OfficeOnly() online(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.f.setOnlineHours(u, id, b); }
  @Get(':id/print') @StaffOnly() print(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.f.printData(u, id); }
  @Post('save') @OfficeOnly() @UseInterceptors(AnyFilesInterceptor({ limits: { fileSize: 15 * 1024 * 1024 } })) create(@CurrentUser() u: AuthUser, @Body() b: any, @UploadedFiles() files: Express.Multer.File[]) { return this.f.save(u, null, b, files); }
  @Post(':id/save') @OfficeOnly() @UseInterceptors(AnyFilesInterceptor({ limits: { fileSize: 15 * 1024 * 1024 } })) update(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any, @UploadedFiles() files: Express.Multer.File[]) { return this.f.save(u, id, b, files); }
  @Post(':id/documents-intake') @OfficeOnly() @UseInterceptors(AnyFilesInterceptor({ limits: { fileSize: 15 * 1024 * 1024 } })) intake(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any, @UploadedFiles() files: Express.Multer.File[]) { return this.d.intake(u, id, b, files); }
}

@Controller('students')
@StaffOnly()
export class StudentsController {
  constructor(private s: StudentsService, private ready: ExamReadinessService) {}
  @Get() list(@CurrentUser() u: AuthUser, @Query() q: any) { return this.ready.list(u, q); }
  @Get('options') @OfficeOnly() options(@CurrentUser() u: AuthUser) { return this.s.options(u); }
  @Get(':id') get(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.get(u, id); }
  @Post() create(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.create(u, b); }
  @Post('bulk-owner') bulk(@CurrentUser() u: AuthUser, @Body() b: { ids: number[]; ownerId?: number | null }) { return this.s.bulkOwner(u, b.ids ?? [], b.ownerId ?? null); }
  @Patch(':id') update(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.s.update(u, id, b); }
  @Post(':id/archive') archiveWithReason(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() b: any) { return this.s.archiveWithReason(u, id, b); }
  @Delete(':id') archive(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.archive(u, id); }
}

/** Phát tệp đã giải mã sau khi kiểm tra quyền đọc (trang tep-ho-so của bản gốc). */
@Controller('private-files')
export class PrivateFilesController {
  constructor(private p: PrivateFilesService) {}
  @Get(':id') async get(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number, @Query('inline') inline: string, @Res() res: Response) {
    const meta = await this.p.meta(id);
    if (!meta || !(await this.p.canRead(u, meta))) throw new ForbiddenException('Không có quyền tải tài liệu.');
    const r = await this.p.read(id);
    if (!r) throw new NotFoundException('Không tìm thấy tài liệu.');
    // Giống tep-ho-so.php: tải xuống (attachment), chỉ hiện trực tiếp khi inline=1 và là ảnh; CSP sandbox.
    res.setHeader('Content-Type', r.file.mimeType); res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Cache-Control', 'no-cache, must-revalidate, max-age=0');
    res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
    res.setHeader('Content-Disposition', `${inline && r.file.mimeType.startsWith('image/') ? 'inline' : 'attachment'}; filename="document"; filename*=UTF-8''${encodeURIComponent(r.file.originalName)}`);
    res.setHeader('Content-Length', String(r.data.length));
    res.send(r.data);
  }
}
