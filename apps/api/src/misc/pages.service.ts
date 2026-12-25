/** Thông báo + Nhật ký hệ thống (port của views/thong-bao.php và views/nhat-ky.php). */
import { BadRequestException, Body, Controller, Delete, Get, Injectable, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import { SettingsService } from '../common/settings.service';
import { DEFAULT_ZALO_OA_URL, cleanZaloOaUrl } from '../common/zalo-oa-box';
import { AuditService } from '../common/audit.service';
import { NotifyService } from '../common/notify.service';
import { ZALO_DEFAULT_TYPES, zaloTemplateMap } from '../common/notify-delivery';
import { isEmail, sanitizeText } from '../common/fee-schedule';
import { hostname } from 'os';
import { OUTBOUND_KEY, OutboundSwitch, outboundDefault, outboundState, resetOutboundCache } from '../common/outbound-guard';
import { PrismaService } from '../prisma/prisma.service';
import { Access, CurrentUser, StaffOnly } from '../auth/decorators';
import { AuthUser, isAdmin } from '../auth/access';
import { REF_FIELD, RecordChange, fieldLabel } from '../common/change-diff';

const ACTION_LABEL: Record<string, string> = { create: 'Thêm mới', update: 'Cập nhật', delete: 'Xóa' };
const MODEL_LABEL: Record<string, string> = { Student: 'Học viên', Staff: 'Nhân viên', Account: 'Tài khoản', Course: 'Khóa học', Class: 'Lớp', ClassTeacher: 'Giáo viên của lớp', Vehicle: 'Xe', Session: 'Buổi học', SessionParticipant: 'Học viên trong buổi', Attendance: 'Điểm danh', Payment: 'Phiếu thu', Contract: 'Hợp đồng', ExamSession: 'Kỳ thi', ExamResult: 'Kết quả thi', FinanceEntry: 'Thu chi', Obligation: 'Công nợ', RevenueEntry: 'Doanh thu', VehicleCost: 'Chi phí xe', VehicleMaintenance: 'Bảo dưỡng xe', RentalOrder: 'Đơn thuê xe', RentalVehicle: 'Xe cho thuê', Request: 'Yêu cầu', Branch: 'Chi nhánh', Payroll: 'Bảng lương', TeacherSlot: 'Lịch rảnh', PickupRequest: 'Yêu cầu rước', StudentFeedback: 'Nhận xét' };
/** Thiết bị thao tác, rút gọn từ User-Agent: "Chrome · Windows", "Safari · iPhone"… */
export function deviceOf(ua: string | null | undefined): string {
  const s = String(ua ?? ''); if (!s) return '';
  const os = /Windows/i.test(s) ? 'Windows' : /iPhone|iPad|iOS/i.test(s) ? 'iPhone/iPad' : /Android/i.test(s) ? 'Android' : /Mac OS|Macintosh/i.test(s) ? 'Mac' : /Linux/i.test(s) ? 'Linux' : '';
  const br = /Edg\//i.test(s) ? 'Edge' : /OPR\/|Opera/i.test(s) ? 'Opera' : /Zalo/i.test(s) ? 'Zalo' : /Chrome|CriOS/i.test(s) ? 'Chrome' : /Firefox|FxiOS/i.test(s) ? 'Firefox' : /Safari/i.test(s) ? 'Safari' : /curl|node|axios|supertest/i.test(s) ? 'Công cụ' : '';
  return [br, os].filter(Boolean).join(' · ') || s.slice(0, 40);
}

const cleanTypes = (v: unknown) => String(Array.isArray(v) ? v.join(',') : v ?? '').split(',').map((x) => x.trim().toLowerCase().replace(/[^a-z0-9_*]/g, '')).filter(Boolean).join(',');
@Injectable()
export class PagesService {
  constructor(private prisma: PrismaService, private settings: SettingsService, private auditSvc: AuditService, private notify: NotifyService) {}
  /** Điều kiện giới hạn vào thông báo của chính người đăng nhập. */
  private mine(u: AuthUser): any { return isAdmin(u) ? { recipientRole: 'admin' } : { recipientRole: u.role, recipientId: { in: [0, u.entityId] } }; }

  async notices(u: AuthUser) {
    const rows = await this.prisma.notification.findMany({ where: this.mine(u), orderBy: [{ isRead: 'asc' }, { id: 'desc' }], take: 200 });
    return rows.map((r) => ({ id: r.id, type: r.notificationType, title: r.title, message: r.message ?? '', read: r.isRead, at: new Date(r.createdAt.getTime() + 7 * 3600e3).toISOString().slice(0, 16).replace('T', ' ') }));
  }
  async unreadCount(u: AuthUser) { return { count: await this.prisma.notification.count({ where: { ...this.mine(u), isRead: false } }) }; }
  async read(u: AuthUser, id: number) {
    const r = await this.prisma.notification.updateMany({ where: { id, ...this.mine(u) }, data: { isRead: true } });
    if (r.count) await this.prisma.notificationDelivery.updateMany({ where: { notificationId: id, readAt: null }, data: { readAt: new Date() } });   // mở từ app / bấm thông báo đẩy
    return { ok: true };
  }

  /** Tình trạng gửi ra ngoài gần đây (Push / Zalo / báo tay Zalo): tin nào chưa tới, lỗi, hoặc chưa được mở. */
  async deliveries(q: { status?: string; channel?: string }) {
    const where: any = {};
    if (['sent', 'failed', 'no_subscription', 'queued'].includes(String(q.status))) where.status = q.status;
    if (['push', 'zalo', 'zalo_manual'].includes(String(q.channel))) where.channel = q.channel;
    const rows = await this.prisma.notificationDelivery.findMany({ where, orderBy: { id: 'desc' }, take: 100 });
    const ids = (role: string) => [...new Set(rows.filter((r) => (role === 'hoc_vien' ? r.recipientRole === role : r.recipientRole !== 'hoc_vien') && r.recipientId).map((r) => r.recipientId))];
    const names = new Map<string, string>([
      ...(await this.prisma.student.findMany({ where: { id: { in: ids('hoc_vien') } }, select: { id: true, fullName: true } })).map((x) => [`hoc_vien:${x.id}`, x.fullName] as [string, string]),
      ...(await this.prisma.staff.findMany({ where: { id: { in: ids('staff') } }, select: { id: true, fullName: true } })).map((x) => [`staff:${x.id}`, x.fullName] as [string, string]),
    ]);
    const at = (d: Date | null) => (d ? new Date(d.getTime() + 7 * 3600e3).toISOString().slice(0, 16).replace('T', ' ') : '');
    const summary = await this.prisma.notificationDelivery.groupBy({ by: ['channel', 'status'], _count: { _all: true } });
    return {
      summary: summary.map((x) => ({ channel: x.channel, status: x.status, count: x._count._all })),
      rows: rows.map((r) => ({ id: r.id, notificationId: r.notificationId, role: r.recipientRole, name: names.get(`${r.recipientRole === 'hoc_vien' ? 'hoc_vien' : 'staff'}:${r.recipientId}`) ?? (r.recipientId ? `#${r.recipientId}` : 'Tất cả'), type: r.notificationType, channel: r.channel, status: r.status, title: r.title, error: r.error ?? '', devices: r.deviceCount, at: at(r.createdAt), readAt: at(r.readAt) })),
    };
  }
  async remove(u: AuthUser, id: number) { await this.prisma.notification.deleteMany({ where: { id, ...this.mine(u) } }); return { ok: true }; }

  /** Thông tin liên hệ công khai cho mọi người dùng đã đăng nhập (số điện thoại, Zalo, giờ làm việc, địa chỉ trung tâm). */
  async contact() {
    const s: any = await this.notifySettings();
    return { phone: String(s.contact_phone ?? ''), zalo: String(s.contact_zalo ?? ''), hours: String(s.contact_hours ?? ''), address: String(s.contact_address ?? '') };
  }
  /** Gửi thử một kênh (email / Zalo / SMS) tới địa chỉ hoặc số điện thoại nhập vào để kiểm tra cấu hình. */
  async notifyTest(u: AuthUser, b: Record<string, any>) {
    const channel = String(b.channel ?? ''), to = sanitizeText(b.to);
    if (!['email', 'zalo', 'sms'].includes(channel) || !to) throw new BadRequestException('Chọn kênh và nhập email / số điện thoại nhận thử.');
    try { await this.notify.sendTest(channel as any, to); } catch (e: any) { throw new BadRequestException(String(e?.message ?? e).slice(0, 300)); }
    await this.auditSvc.log(u, 'update', 'cai-dat', 0, 'Gửi thử thông báo ' + channel);
    return { message: 'Đã gửi thử qua ' + (channel === 'zalo' ? 'Zalo' : channel === 'sms' ? 'SMS' : 'email') + '. Hãy kiểm tra thiết bị nhận.' };
  }
  /** 30 lần gửi ra ngoài gần nhất (email/SMS/Zalo) từ Nhật ký hệ thống. */
  async notifyLog() {
    const rows = await this.prisma.auditLog.findMany({ where: { moduleName: 'gui-thong-bao' }, orderBy: { id: 'desc' }, take: 30 });
    return rows.map((r) => { const [channel, status] = r.actionName.split(':'); return { id: r.id, channel, status, target: r.actorName ?? '', text: r.entityTitle ?? '', at: new Date(r.createdAt.getTime() + 7 * 3600e3).toISOString().slice(0, 16).replace('T', ' ') }; });
  }

  /** notify_settings(): giá trị mặc định + đã lưu. */
  async notifySettings() {
    const d: Record<string, any> = { email_enabled: 1, email_delivery_verified: 0, sms_enabled: 0, sms_provider: 'esms', sms_api_key: '', sms_api_secret: '', sms_brandname: '', admin_email: '', zalo_oa_enabled: 0, zalo_cs_enabled: 0, zalo_oa_secret: '', zalo_cs_hours: 24, zalo_oa_token: '', zalo_refresh_token: '', zalo_app_id: '', zalo_app_secret: '', zalo_template_id: '', zalo_templates: '', zalo_param_name: 'ten_hoc_vien', zalo_param_title: 'tieu_de', zalo_param_content: 'noi_dung', zalo_dev_mode: 0, zalo_types: ZALO_DEFAULT_TYPES, email_types: '', vietqr_bank: '', vietqr_account: '', push_enabled: 1, push_types: '', contact_phone: '', contact_zalo: '', contact_center_name: '', contact_hours: '', contact_address: '', contact_sa_hinh_place: '', contact_exam_place: '', contact_zalo_oa: DEFAULT_ZALO_OA_URL, vietqr_account_name: '', momo_partner_code: '', momo_access_key: '', momo_secret_key: '', zalopay_app_id: '', zalopay_key1: '', zalopay_key2: '' };
    const st = outboundState(await this.settings.get<OutboundSwitch>(OUTBOUND_KEY));
    return { ...d, ...((await this.settings.get<Record<string, any>>('dtlx_qldt_notify_settings')) ?? {}), outbound_send: st.enabled ? 1 : 0, outbound_locked: st.locked ? 1 : 0, outbound_source: st.source, outbound_default: outboundDefault() ? 1 : 0 };
  }
  async saveNotifySettings(u: AuthUser, b: Record<string, any>) {
    const t = (k: string) => sanitizeText(b[k]), on = (k: string) => (b[k] ? 1 : 0), email = t('admin_email');
    const v = { email_enabled: on('email_enabled'), email_delivery_verified: on('email_delivery_verified'), admin_email: isEmail(email) ? email : '', sms_enabled: on('sms_enabled'), sms_provider: 'esms', sms_api_key: t('sms_api_key'), sms_api_secret: t('sms_api_secret'), sms_brandname: t('sms_brandname'), zalo_oa_enabled: on('zalo_oa_enabled'), zalo_cs_enabled: on('zalo_cs_enabled'), zalo_oa_secret: t('zalo_oa_secret'), zalo_cs_hours: Math.min(168, Math.max(1, parseInt(String(b.zalo_cs_hours ?? '24'), 10) || 24)), zalo_oa_token: t('zalo_oa_token'), zalo_refresh_token: t('zalo_refresh_token'), zalo_app_id: t('zalo_app_id'), zalo_app_secret: t('zalo_app_secret'), zalo_template_id: t('zalo_template_id').replace(/[^0-9]/g, ''), zalo_templates: Object.entries(zaloTemplateMap(String(b.zalo_templates ?? ''))).map(([k, v]) => `${k}=${v}`).join(','), zalo_param_name: t('zalo_param_name').replace(/[^A-Za-z0-9_]/g, '') || 'ten_hoc_vien', zalo_param_title: t('zalo_param_title').replace(/[^A-Za-z0-9_]/g, '') || 'tieu_de', zalo_param_content: t('zalo_param_content').replace(/[^A-Za-z0-9_]/g, '') || 'noi_dung', zalo_dev_mode: on('zalo_dev_mode'), zalo_types: cleanTypes(b.zalo_types) || ZALO_DEFAULT_TYPES, email_types: cleanTypes(b.email_types), vietqr_bank: t('vietqr_bank'), vietqr_account: t('vietqr_account'), push_enabled: on('push_enabled'), push_types: cleanTypes(b.push_types), contact_phone: t('contact_phone').replace(/[^0-9+ .()-]/g, '').slice(0, 30), contact_zalo: t('contact_zalo').slice(0, 200), contact_center_name: t('contact_center_name').slice(0, 100), contact_hours: t('contact_hours').slice(0, 200), contact_address: t('contact_address').slice(0, 300), contact_sa_hinh_place: t('contact_sa_hinh_place').slice(0, 300), contact_exam_place: t('contact_exam_place').slice(0, 300), contact_zalo_oa: cleanZaloOaUrl(b.contact_zalo_oa), vietqr_account_name: t('vietqr_account_name'), momo_partner_code: t('momo_partner_code'), momo_access_key: t('momo_access_key'), momo_secret_key: t('momo_secret_key'), zalopay_app_id: t('zalopay_app_id'), zalopay_key1: t('zalopay_key1'), zalopay_key2: t('zalopay_key2') };
    await this.settings.set(u, 'dtlx_qldt_notify_settings', v);
    // chỉ đổi công tắc khi biểu mẫu Cài đặt có gửi kèm ô này (outbound_present); gọi API không kèm thì giữ nguyên, tránh vô tình tắt gửi thông báo
    if (b.outbound_present !== undefined && !outboundState(null).locked) { await this.settings.set(u, OUTBOUND_KEY, { on: !!b.outbound_send, host: hostname() } satisfies OutboundSwitch); resetOutboundCache(); }
    await this.auditSvc.log(u, 'update', 'cai-dat', 0, 'Cài đặt thông báo');
    return { message: 'Đã lưu cài đặt thông báo.' };
  }

  /** Nhật ký: lần đầu 20 dòng; "Tải thêm" gửi `before` (id dòng cuối đang hiện) và `limit` (10) để lấy các dòng cũ hơn, không bị lệch khi có dòng mới phát sinh. `paged` giữ cho cách gọi cũ. */
  /** Tên người dùng thấy được cho các trường là mã tham chiếu (giáo viên, xe, học viên, lớp…) trong chi tiết thay đổi. */
  private async refNames(rows: { details: unknown }[]): Promise<Record<string, string>> {
    const need: Record<string, Set<number>> = { staff: new Set(), student: new Set(), vehicle: new Set(), class: new Set(), course: new Set(), branch: new Set() };
    for (const r of rows) for (const rc of Array.isArray(r.details) ? (r.details as RecordChange[]) : []) for (const c of rc.changes ?? []) {
      const kind = REF_FIELD[c.field]; if (!kind) continue;
      for (const v of [c.from, c.to]) { const n = Number(v); if (Number.isInteger(n) && n > 0 && need[kind].size < 200) need[kind].add(n); }
    }
    const ids = (k: string) => [...need[k]], out: Record<string, string> = {}, p = this.prisma as any;
    const put = (kind: string, list: { id: number; n: string | null }[]) => { for (const x of list) out[kind + ':' + x.id] = x.n ?? ''; };
    if (ids('staff').length) put('staff', (await p.staff.findMany({ where: { id: { in: ids('staff') } }, select: { id: true, fullName: true } })).map((x: any) => ({ id: x.id, n: x.fullName })));
    if (ids('student').length) put('student', (await p.student.findMany({ where: { id: { in: ids('student') } }, select: { id: true, fullName: true } })).map((x: any) => ({ id: x.id, n: x.fullName })));
    if (ids('vehicle').length) put('vehicle', (await p.vehicle.findMany({ where: { id: { in: ids('vehicle') } }, select: { id: true, plateNumber: true } })).map((x: any) => ({ id: x.id, n: x.plateNumber })));
    if (ids('class').length) put('class', (await p.class.findMany({ where: { id: { in: ids('class') } }, select: { id: true, name: true } })).map((x: any) => ({ id: x.id, n: x.name })));
    if (ids('course').length) put('course', (await p.course.findMany({ where: { id: { in: ids('course') } }, select: { id: true, title: true } })).map((x: any) => ({ id: x.id, n: x.title })));
    if (ids('branch').length) put('branch', (await p.branch.findMany({ where: { id: { in: ids('branch') } }, select: { id: true, name: true } })).map((x: any) => ({ id: x.id, n: x.name })));
    return out;
  }

  async audit(q: { module?: string; entity?: string; paged?: string; before?: string; limit?: string; actor?: string; action?: string; q?: string }) {
    const module = String(q.module ?? ''), page = Math.max(1, parseInt(String(q.paged ?? '1'), 10) || 1), limit = Math.min(100, Math.max(1, parseInt(String(q.limit ?? '20'), 10) || 20));
    const before = parseInt(String(q.before ?? '0'), 10) || 0, entity = parseInt(String(q.entity ?? '0'), 10) || 0, actor = String(q.actor ?? '').trim().slice(0, 100), act = String(q.action ?? '').trim().slice(0, 30), text = String(q.q ?? '').trim().slice(0, 100), base = { ...(module ? { moduleName: module } : {}), ...(module && entity ? { entityId: entity } : {}), ...(actor ? { actorName: { contains: actor } } : {}), ...(act ? { actionName: act } : {}), ...(text ? { entityTitle: { contains: text } } : {}) }, where = before ? { ...base, id: { lt: before } } : base;
    const [total, rows, mods] = await Promise.all([this.prisma.auditLog.count({ where: base }), this.prisma.auditLog.findMany({ where, orderBy: { id: 'desc' }, skip: before ? 0 : (page - 1) * limit, take: limit }), this.prisma.auditLog.findMany({ distinct: ['moduleName'], select: { moduleName: true }, orderBy: { moduleName: 'asc' } })]);
    const lastId = rows.length ? rows[rows.length - 1].id : 0, remaining = lastId ? await this.prisma.auditLog.count({ where: { ...base, id: { lt: lastId } } }) : 0;
    // Tài khoản người thao tác: tên đăng nhập, vai trò, email/SĐT (để biết chính xác ai làm).
    const accIds = [...new Set(rows.map((l) => l.accountId).filter((x) => x > 0))];
    const accs = accIds.length ? await this.prisma.account.findMany({ where: { id: { in: accIds } }, select: { id: true, username: true, role: true, entityId: true } }) : [];
    const staffIds = accs.filter((a) => a.role !== 'hoc_vien').map((a) => a.entityId), stuIds = accs.filter((a) => a.role === 'hoc_vien').map((a) => a.entityId);
    const staffRows = staffIds.length ? await this.prisma.staff.findMany({ where: { id: { in: staffIds } }, select: { id: true, email: true, phone: true } }) : [], stuRows = stuIds.length ? await this.prisma.student.findMany({ where: { id: { in: stuIds } }, select: { id: true, email: true, phone: true } }) : [];
    const ROLE_LABEL: Record<string, string> = { admin: 'Quản trị viên', giao_vien: 'Giáo viên', sap_lich: 'Sắp lịch', hoc_vien: 'Học viên' };
    const who = (id: number) => { const a = accs.find((x) => x.id === id); if (!a) return { username: '', roleLabel: '', contact: '' }; const c = (a.role === 'hoc_vien' ? stuRows : staffRows).find((x) => x.id === a.entityId); return { username: a.username, roleLabel: ROLE_LABEL[a.role] ?? a.role, contact: c?.email || c?.phone || '' }; };
    const names = await this.refNames(rows as any).catch(() => ({} as Record<string, string>));   // tên tham chiếu chỉ để dễ đọc: lỗi thì hiện mã, không làm hỏng trang nhật ký
    const show = (field: string, v: unknown) => { const kind = REF_FIELD[field]; const n = Number(v); return kind && Number.isInteger(n) && n > 0 && names[kind + ':' + n] ? `${names[kind + ':' + n]} (#${n})` : v; };
    return { total, page, limit, remaining, module, actor, action: act, q: text, modules: mods.map((m) => m.moduleName), rows: rows.map((l) => ({ logId: l.id, at: new Date(l.createdAt.getTime() + 7 * 3600e3).toISOString().slice(0, 19).replace('T', ' '), actor: l.actorName ?? '', action: ACTION_LABEL[l.actionName] ?? l.actionName, module: l.moduleName, title: l.entityTitle ?? '', id: l.entityId, ip: l.ipAddress ?? '', device: deviceOf(l.userAgent), userAgent: l.userAgent ?? '', accountId: l.accountId, ...who(l.accountId), actionCode: l.actionName, changes: (Array.isArray(l.details) ? (l.details as unknown as RecordChange[]) : []).map((rc) => ({ model: MODEL_LABEL[rc.model] ?? rc.model, id: rc.id, action: ACTION_LABEL[rc.action] ?? rc.action, items: (rc.changes ?? []).map((c) => ({ field: fieldLabel(c.field), from: show(c.field, c.from), to: show(c.field, c.to) })) })) })) };
  }
}

@Controller()
export class PagesController {
  constructor(private s: PagesService) {}
  @Get('notices') notices(@CurrentUser() u: AuthUser) { return this.s.notices(u); }
  @Get('notices/unread-count') unreadCount(@CurrentUser() u: AuthUser) { return this.s.unreadCount(u); }
  @Post('notices/:id/mark-read') read(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.read(u, id); }
  @Delete('notices/:id') remove(@CurrentUser() u: AuthUser, @Param('id', ParseIntPipe) id: number) { return this.s.remove(u, id); }
  @Get('contact') contactInfo() { return this.s.contact(); }
  @Get('notify-settings') @StaffOnly() @Access('cai-dat') nsGet() { return this.s.notifySettings(); }
  @Post('notify-settings') @StaffOnly() @Access('cai-dat') nsSave(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.saveNotifySettings(u, b); }
  @Post('notify-test') @StaffOnly() @Access('cai-dat') nsTest(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.notifyTest(u, b); }
  @Get('notify-log') @StaffOnly() @Access('cai-dat') nsLog() { return this.s.notifyLog(); }
  @Get('notify-deliveries') @StaffOnly() @Access('cai-dat') nsDeliveries(@Query() q: any) { return this.s.deliveries(q); }
  @Get('audit-page') @StaffOnly() @Access('nhat-ky') audit(@Query() q: any) { return this.s.audit(q); }
}
