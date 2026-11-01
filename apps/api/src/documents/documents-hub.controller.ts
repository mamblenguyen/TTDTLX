import { Body, Controller, Get, Param, ParseIntPipe, Post, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { AnyFilesInterceptor } from '@nestjs/platform-express';
import { CurrentUser, StaffOnly } from '../auth/decorators';
import { AuthUser } from '../auth/access';
import { DocumentsHubService } from './documents-hub.service';

/** Kho hồ sơ số (slug ho-so-so). Quyền module kiểm tra trong service. */
@Controller('documents-hub')
@StaffOnly()
export class DocumentsHubController {
  constructor(private s: DocumentsHubService) {}
  @Get() list(@CurrentUser() u: AuthUser) { return this.s.list(u); }
  @Get('form') formNew(@CurrentUser() u: AuthUser) { return this.s.form(u, 0); }
  @Get(':id/form') form(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.form(u, id); }
  @Post('save') @UseInterceptors(AnyFilesInterceptor({ limits: { fileSize: 15 * 1024 * 1024 } })) save(@CurrentUser() u: AuthUser, @Body() b: any, @UploadedFiles() files: Express.Multer.File[]) { return this.s.save(u, b, files ?? []); }
  @Post('review') review(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.review(u, b); }
}
