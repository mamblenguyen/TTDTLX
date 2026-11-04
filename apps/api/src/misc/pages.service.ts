/** Thông báo + Nhật ký hệ thống (port của views/thong-bao.php và views/nhat-ky.php). */
import { Body, Controller, Delete, Get, Injectable, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { SettingsService } from '../common/settings.service';
import { AuditService } from '../common/audit.service';
import { isEmail, sanitizeText } from '../common/fee-schedule';
import { PrismaService } from '../prisma/prisma.service';
import { Access, CurrentUser, StaffOnly } from '../auth/decorators';
import { AuthUser, isAdmin } from '../auth/access';

const ACTION_LABEL: Record<string, string> = { create: 'Thêm mới', update: 'Cập nhật', delete: 'Xóa' };

@Injectable()
export class PagesService {
  constructor(private prisma: PrismaService, private settings: SettingsService, private auditSvc: AuditService) {}
  /** Điều kiện giới hạn vào thông báo của chính người đăng nhập. */
  private mine(u: AuthUser): any { return isAdmin(u) ? { recipientRole: 'admin' } : { recipientRole: u.role, recipientId: { in: [0, u.entityId] } }; }

  async notices(u: AuthUser) {
    const rows = await this.prisma.notification.findMany({ where: this.mine(u), orderBy: [{ isRead: 'asc' }, { id: 'desc' }], take: 200 });
    return rows.map((r) => ({ id: r.id, type: r.notificationType, title: r.title, message: r.message ?? '', read: r.isRead, at: new Date(r.createdAt.getTime() + 7 * 3600e3).toISOString().slice(0, 16).replace('T', ' ') }));
  }
  async read(u: AuthUser, id: number) { await this.prisma.notification.updateMany({ where: { id, ...this.mine(u) }, data: { isRead: true } }); return { ok: true }; }
  async remove(u: AuthUser, id: number) { await this.prisma.notification.deleteMany({ where: { id, ...this.mine(u) } }); return { ok: true }; }

  /** notify_settings(): giá trị mặc định + đã lưu. */
  async notifySettings() {
    const d: Record<string, any> = { email_enabled: 1, email_delivery_verified: 0, sms_enabled: 0, sms_provider: 'esms', sms_api_key: '', sms_api_secret: '', sms_brandname: '', admin_email: '', zalo_oa_enabled: 0, zalo_oa_token: '', vietqr_bank: '', vietqr_account: '', vietqr_account_name: '', momo_partner_code: '', momo_access_key: '', momo_secret_key: '', zalopay_app_id: '', zalopay_key1: '', zalopay_key2: '' };
    return { ...d, ...((await this.settings.get<Record<string, any>>('dtlx_qldt_notify_settings')) ?? {}) };
  }
  async saveNotifySettings(u: AuthUser, b: Record<string, any>) {
    const t = (k: string) => sanitizeText(b[k]), on = (k: string) => (b[k] ? 1 : 0), email = t('admin_email');
    const v = { email_enabled: on('email_enabled'), email_delivery_verified: on('email_delivery_verified'), admin_email: isEmail(email) ? email : '', sms_enabled: on('sms_enabled'), sms_provider: 'esms', sms_api_key: t('sms_api_key'), sms_api_secret: t('sms_api_secret'), sms_brandname: t('sms_brandname'), zalo_oa_enabled: on('zalo_oa_enabled'), zalo_oa_token: t('zalo_oa_token'), vietqr_bank: t('vietqr_bank'), vietqr_account: t('vietqr_account'), vietqr_account_name: t('vietqr_account_name'), momo_partner_code: t('momo_partner_code'), momo_access_key: t('momo_access_key'), momo_secret_key: t('momo_secret_key'), zalopay_app_id: t('zalopay_app_id'), zalopay_key1: t('zalopay_key1'), zalopay_key2: t('zalopay_key2') };
    await this.settings.set(u, 'dtlx_qldt_notify_settings', v);
    await this.auditSvc.log(u, 'update', 'cai-dat', 0, 'Cài đặt thông báo');
    return { message: 'Đã lưu cài đặt thông báo.' };
  }

  async audit(q: { module?: string; paged?: string }) {
    const module = String(q.module ?? ''), page = Math.max(1, parseInt(String(q.paged ?? '1'), 10) || 1), limit = 50, where = module ? { moduleName: module } : {};
    const [total, rows, mods] = await Promise.all([this.prisma.auditLog.count({ where }), this.prisma.auditLog.findMany({ where, orderBy: { id: 'desc' }, skip: (page - 1) * limit, take: limit }), this.prisma.auditLog.findMany({ distinct: ['moduleName'], select: { moduleName: true }, orderBy: { moduleName: 'asc' } })]);
    return { total, page, limit, module, modules: mods.map((m) => m.moduleName), rows: rows.map((l) => ({ at: new Date(l.createdAt.getTime() + 7 * 3600e3).toISOString().slice(0, 19).replace('T', ' '), actor: l.actorName ?? '', action: ACTION_LABEL[l.actionName] ?? l.actionName, module: l.moduleName, title: l.entityTitle ?? '', id: l.entityId, ip: l.ipAddress ?? '' })) };
  }
}

@Controller()
export class PagesController {
  constructor(private s: PagesService) {}
  @Get('notices') notices(@CurrentUser() u: AuthUser) { return this.s.notices(u); }
  @Post('notices/:id/mark-read') read(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.read(u, id); }
  @Delete('notices/:id') remove(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.remove(u, id); }
  @Get('notify-settings') @StaffOnly() @Access('cai-dat') nsGet() { return this.s.notifySettings(); }
  @Post('notify-settings') @StaffOnly() @Access('cai-dat') nsSave(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.saveNotifySettings(u, b); }
  @Get('audit-page') @StaffOnly() @Access('nhat-ky') audit(@Query() q: any) { return this.s.audit(q); }
}
