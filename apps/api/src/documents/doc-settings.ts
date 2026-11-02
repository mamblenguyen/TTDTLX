import { Body, Controller, ForbiddenException, Get, Injectable, Post } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../common/settings.service';
import { AuditService } from '../common/audit.service';
import { CurrentUser, StaffOnly } from '../auth/decorators';
import { AuthUser, canAccess, isAdmin } from '../auth/access';
import { docCatalog, docRequirements } from '../common/legal-student';
import { configColumns, configSave } from '../common/doc-config';

const KEY = 'dtlx_qldt_document_requirements';

@Injectable()
export class DocSettingsService {
  constructor(private prisma: PrismaService, private settings: SettingsService, private audit: AuditService) {}

  private guard(u: AuthUser) { if (!canAccess(u, 'cai-dat')) throw new ForbiddenException('Bạn không có quyền thực hiện nghiệp vụ này.'); }
  private async columns() { return configColumns((await this.prisma.course.findMany({ where: { status: 'publish' }, select: { licenseClass: true } })).map((c) => c.licenseClass)); }

  async get(u: AuthUser) {
    this.guard(u);
    return { admin: isAdmin(u), columns: await this.columns(), config: docRequirements(await this.settings.get(KEY)), catalog: Object.entries(docCatalog()).map(([type, d]) => ({ type, ...d })) };
  }

  async save(u: AuthUser, b: any) {
    this.guard(u);
    if (!isAdmin(u)) throw new ForbiddenException('Chỉ quản trị viên được thay đổi cấu hình giấy tờ.');
    const current = docRequirements(await this.settings.get(KEY)), reset = !!b?.reset;
    const next = configSave(current, b?.req, await this.columns(), reset);
    await this.settings.set(u, KEY, next);
    await this.audit.log(u, 'config', 'cai-dat-giay-to', 0, 'Cài đặt giấy tờ', { before: current, after: next });
    return { message: reset ? 'Đã khôi phục cấu hình giấy tờ mặc định.' : 'Đã lưu cấu hình giấy tờ theo hạng.' };
  }
}

@Controller('settings/documents')
@StaffOnly()
export class DocSettingsController {
  constructor(private s: DocSettingsService) {}
  @Get() get(@CurrentUser() u: AuthUser) { return this.s.get(u); }
  @Post() save(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.save(u, b); }
}
