import { Injectable, Logger } from '@nestjs/common';
import { createTransport } from 'nodemailer';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from './settings.service';
import { PushService } from './push.service';
import { outboundAllowed } from './outbound-guard';
import { ZaloQueueService } from './zalo-queue.service';
import { ZaloContactService } from './zalo-contact.service';
import { TestEnvService } from './test-env.service';
import { laHangA } from './pham-vi-gui';
import { tamDungCua } from './tam-dung-tin';
import { nowVN } from './time';
import { CsRequest, csRequest, csText } from './zalo-cs';
import { REASON_LABEL, normChannel, queueReason } from './zalo-queue';
import { NotifySettings, ZALO_DEFAULT_TYPES, ZaloRequest, canEmail, maskTarget, smsRequest, studentCanBeReminded, teacherCanBeReminded, typeAllowed, zaloReady, zaloRequest, zaloTokenExpired } from './notify-delivery';

type Role = 'admin' | 'giao_vien' | 'sap_lich' | 'hoc_vien';

/** Thông báo trong hệ thống (có khóa nguồn để không gửi trùng) + gửi thêm email/SMS theo Cài đặt thông báo. */
@Injectable()
export class NotifyService {
  private log = new Logger('Notify');
  /** Cho test thay đường gửi thật; mặc định gọi SMTP / eSMS. */
  sender: { email: (to: string, subject: string, text: string) => Promise<void>; sms: (body: object) => Promise<void>; zalo?: (req: ZaloRequest) => Promise<void>; zaloCs?: (req: CsRequest) => Promise<void> } = { email: (to, subject, text) => this.smtp(to, subject, text), sms: (body) => this.esms(body), zalo: (req) => this.zns(req), zaloCs: (req) => this.zns(req) };
  constructor(private prisma: PrismaService, private settings: SettingsService, private push: PushService, private zaloQueue: ZaloQueueService, private zaloContacts: ZaloContactService, private testEnv: TestEnvService) {}

  async send(role: Role, id: number, type: string, title: string, message: string, sourceKey: string, opts: { chiApp?: boolean } = {}): Promise<boolean> {
    let notificationId = 0;
    try {
      notificationId = (await this.prisma.notification.create({ data: { recipientRole: role, recipientId: id, notificationType: type, title: title.slice(0, 255), message, sourceKey: sourceKey.slice(0, 191) } })).id;
    } catch (e: any) { if (e?.code !== 'P2002') throw e; return false; /* đã gửi */ }
    // Thông báo trong hệ thống đã lưu; lỗi gửi ngoài không được làm hỏng nghiệp vụ gọi vào.
    await this.deliver(role, id, title, message, type, sourceKey, notificationId, opts.chiApp === true).catch((e) => this.log.warn('Gửi thông báo ra ngoài lỗi: ' + (e?.message ?? e)));
    return true;
  }

  /** Địa chỉ liên hệ của người nhận nếu tài khoản còn hoạt động và hồ sơ còn đủ điều kiện. */
  async contactOf(role: Role, id: number): Promise<{ email: string | null; phone: string | null; name: string } | null> {
    if (role === 'hoc_vien') {
      const s = id ? await this.prisma.student.findUnique({ where: { id }, select: { email: true, phone: true, status: true, fullName: true } }) : null;
      if (!s || !studentCanBeReminded(s.status)) return null;
      if (!(await this.prisma.account.findFirst({ where: { entityId: id, role: 'hoc_vien', active: true }, select: { id: true } }))) return null;
      return { email: s.email, phone: s.phone, name: s.fullName };
    }
    if (!id) return null;
    const st = await this.prisma.staff.findUnique({ where: { id }, select: { email: true, phone: true, workStatus: true, fullName: true } });
    if (!st || !teacherCanBeReminded(st.workStatus)) return null;
    if (!(await this.prisma.account.findFirst({ where: { entityId: id, role: { in: ['admin', 'giao_vien', 'sap_lich'] }, active: true }, select: { id: true } }))) return null;
    return { email: st.email, phone: st.phone, name: st.fullName };
  }

  /** Ghi kết quả gửi ra ngoài vào Nhật ký hệ thống (phân hệ "gui-thong-bao"); địa chỉ nhận được che bớt. */
  private async record(channel: string, status: 'sent' | 'failed', role: Role, id: number, target: string, type: string, title: string, error = '') {
    await this.prisma.auditLog.create({ data: { accountId: 0, actorName: maskTarget(target), actionName: `${channel}:${status}`, moduleName: 'gui-thong-bao', entityId: id, entityTitle: `${role === 'hoc_vien' ? 'Học viên' : 'Nhân sự'} · ${type} · ${title}${error ? ' — LỖI: ' + error : ''}`.slice(0, 255) } }).catch(() => undefined);
  }
  private async attempt(channel: string, role: Role, id: number, target: string, type: string, title: string, fn: () => Promise<void>): Promise<boolean> {
    try { await fn(); await this.record(channel, 'sent', role, id, target, type, title); return true; } catch (e: any) { await this.record(channel, 'failed', role, id, target, type, title, String(e?.message ?? e).slice(0, 160)); this.log.warn(`${channel} lỗi: ${e?.message ?? e}`); return false; }
  }

  /** Gửi ra ngoài: email (SMTP), SMS (eSMS) và Zalo (ZNS theo số điện thoại, chỉ cho học viên). Mỗi kênh độc lập: lỗi một kênh không ảnh hưởng kênh khác. */
  /** Ghi một lần chuyển thông báo ra ngoài (Push / Zalo / báo tay Zalo) để văn phòng biết tin nào chưa tới hoặc chưa được mở. Lỗi ghi không chặn việc gửi. */
  private async track(notificationId: number, role: Role, id: number, type: string, channel: string, status: string, title: string, message: string, sourceKey: string, deviceCount = 0, error = '') {
    await this.prisma.notificationDelivery.create({ data: { notificationId, recipientRole: role, recipientId: id, notificationType: type, channel, status, title: title.slice(0, 255), message, sourceKey: sourceKey.slice(0, 191) || null, deviceCount, error: error.slice(0, 500) || null } })
      .catch((e) => this.log.warn('Không ghi được lần gửi thông báo: ' + (e?.message ?? e)));
  }

  async deliver(role: Role, id: number, title: string, message: string, type = '', sourceKey = '', notificationId = 0, chiApp = false) {
    const s = ((await this.settings.get<NotifySettings>('dtlx_qldt_notify_settings')) ?? {}) as NotifySettings;
    let channel = 'auto';
    // Môi trường thử đang bật: học viên ngoài danh sách hồ sơ thử KHÔNG nhận Zalo, email, SMS và không vào hàng đợi báo Zalo (thông báo trong ứng dụng vẫn tạo; thông báo đẩy chỉ bị chặn nếu bật "chặn cả thông báo đẩy").
    const tenv = role === 'hoc_vien' && id ? await this.testEnv.get() : null, blocked = !!tenv && tenv.enabled && (await this.testEnv.blocks(id)), noPush = blocked && !!tenv?.chanPush;
    let khongZalo = false, tamDung = false;
    if (role === 'hoc_vien' && id) {
      const st = await this.prisma.student.findUnique({ where: { id }, select: { contactChannel: true, licenseClass: true, data: true } });
      tamDung = !!tamDungCua(st?.data, nowVN().date);   // nhân viên đang tạm dừng tin: không gửi Zalo tự động, việc vẫn vào "Cần báo Zalo" để nhân viên biết
      khongZalo = laHangA(st?.licenseClass); channel = normChannel(st?.contactChannel);
      if (khongZalo && channel === 'zalo') channel = 'app';   // hạng A, A1 không gửi Zalo: báo qua ứng dụng
    }
    // Zalo là kênh dự phòng: khách chọn Zalo thì bỏ Push; còn auto/app chỉ gọi ZNS khi Push không tới thiết bị nào.
    const hadPush = channel !== 'zalo' && id > 0 && !noPush && await this.push.hasSubscription(role, id);
    const pushed = channel === 'zalo' || noPush ? 0 : await this.push.notify(role, id, type, title, message, s as any, sourceKey, notificationId);   // thông báo đẩy PWA
    if (channel !== 'zalo' && id && !noPush) await this.track(notificationId, role, id, type, 'push', pushed > 0 ? 'sent' : hadPush ? 'failed' : 'no_subscription', title, message, sourceKey, pushed, pushed > 0 ? '' : hadPush ? 'Thiết bị từ chối hoặc subscription hết hạn.' : 'Chưa đăng ký thông báo đẩy.');
    if (blocked) { await this.track(notificationId, role, id, type, 'moi_truong_thu', 'skipped', title, message, sourceKey, 0, 'Môi trường thử đang bật: không gửi Zalo, email, SMS cho học viên ngoài danh sách hồ sơ thử.'); return; }
    if (chiApp) return;   // nội dung này đã có tin riêng qua Zalo (tin xác nhận lịch): chỉ báo trong ứng dụng, không gửi thêm Zalo, email, SMS
    const wantZalo = !khongZalo && !tamDung && (channel === 'zalo' || (channel === 'auto' && pushed === 0));
    // Học viên đã nhắn OA và còn trong khung: gửi tin tư vấn tự soạn (một tin gộp), không cần mẫu ZNS và không phải báo tay.
    const cs = role === 'hoc_vien' && id > 0 && wantZalo ? await this.sendCs(s, id, type, title, message, sourceKey, notificationId) : false;
    const zns = cs ? { tried: true, sent: true } : await this.deliverExternal(s, role, id, title, message, type, sourceKey, wantZalo, notificationId);
    // Học viên không nhận được qua app/Zalo tự động → để người sắp lịch báo tay (hàng đợi "Cần báo Zalo").
    if (role === 'hoc_vien' && id) await this.queueManualZalo(id, type, title, message, sourceKey, pushed, zns, notificationId).catch((e) => this.log.warn('Hàng đợi báo Zalo lỗi: ' + (e?.message ?? e)));
  }

  /** Tin tư vấn qua OA theo user_id. Trả về true nếu đã gửi; mọi lý do không gửi được đều rơi về ZNS / báo tay. */
  private async sendCs(s: NotifySettings, studentId: number, type: string, title: string, message: string, sourceKey: string, notificationId: number): Promise<boolean> {
    if (!s.zalo_cs_enabled || !s.zalo_oa_token || !this.sender.zaloCs || !typeAllowed(s.zalo_types, type, ZALO_DEFAULT_TYPES)) return false;
    const st = await this.prisma.student.findUnique({ where: { id: studentId }, select: { status: true } });
    if (!st || !studentCanBeReminded(st.status)) return false;
    const c = await this.zaloContacts.usable(studentId);
    if (!c) return false;
    const ok = await this.attempt('zalo', 'hoc_vien', studentId, c.userId, type, title, () => this.sender.zaloCs!(csRequest(c.userId, csText(title, message))));
    await this.track(notificationId, 'hoc_vien', studentId, type, 'zalo', ok ? 'sent' : 'failed', title, message, sourceKey, 0, ok ? 'Tin tư vấn qua OA.' : 'Zalo từ chối tin tư vấn (hết khung hoặc người dùng đã bỏ quan tâm OA).');
    return ok;
  }

  private async queueManualZalo(id: number, type: string, title: string, message: string, sourceKey: string, pushSent: number, zns: { tried: boolean; sent: boolean }, notificationId = 0) {
    const st = await this.prisma.student.findUnique({ where: { id }, select: { contactChannel: true, status: true, phone: true } });
    if (!st || !studentCanBeReminded(st.status)) return;   // thiếu SĐT vẫn vào hàng đợi (nhãn "Thiếu SĐT") để nhân viên biết mà liên hệ
    const acc = await this.prisma.account.findFirst({ where: { entityId: id, role: 'hoc_vien' }, select: { lastLogin: true } });
    const reason = queueReason({ type, channel: normChannel(st.contactChannel), pushSent, lastLogin: acc?.lastLogin ?? null, now: new Date(), znsSent: zns.sent, znsTried: zns.tried });
    if (!reason) return;
    await this.zaloQueue.enqueue(id, reason, { type, title, message, key: sourceKey || `n-${Date.now()}` });
    await this.track(notificationId, 'hoc_vien', id, type, 'zalo_manual', 'queued', title, message, sourceKey, 0, REASON_LABEL[reason]);
  }

  /** Email, SMS và Zalo tự động (ZNS). Trả về ZNS đã thử/đã gửi được hay chưa. */
  private async deliverExternal(s: NotifySettings, role: Role, id: number, title: string, message: string, type: string, sourceKey: string, allowZalo = true, notificationId = 0): Promise<{ tried: boolean; sent: boolean }> {
    const zns = { tried: false, sent: false };
    const wantZalo = allowZalo && role === 'hoc_vien' && zaloReady(s) && typeAllowed(s.zalo_types, type, ZALO_DEFAULT_TYPES);
    if (!s.email_enabled && !s.sms_enabled && !wantZalo) return zns;
    let email: string | null = null, phone: string | null = null, name = '';
    if (role === 'admin' && !id) email = s.admin_email || null;
    else { const c = await this.contactOf(role, id); if (!c) return zns; email = c.email; phone = c.phone; name = c.name; }
    if (typeAllowed(s.email_types, type) && canEmail(s, email)) await this.attempt('email', role, id, email!, type, title, () => this.sender.email(email!, title, message));
    const sms = smsRequest(s, phone, `${title} - ${message}`);
    if (sms) await this.attempt('sms', role, id, String(phone), type, title, () => this.sender.sms(sms));
    if (wantZalo) {
      const z = zaloRequest(s, phone, { name, title, content: message, trackingId: sourceKey || `n-${Date.now()}`, type });
      if (z && this.sender.zalo) {
        zns.tried = true; zns.sent = await this.attempt('zalo', role, id, String(phone), type, title, () => this.sender.zalo!(z));
        await this.track(notificationId, role, id, type, 'zalo', zns.sent ? 'sent' : 'failed', title, message, sourceKey, 0, zns.sent ? '' : 'Zalo OA từ chối gửi (xem Nhật ký gửi thông báo).');
      }
    }
    return zns;
  }

  /** Super admin / Sắp lịch chủ động gửi tin qua Zalo OA (ZNS) cho một người, không qua bộ lọc loại thông báo. Mọi kết quả đều được ghi lại. */
  async sendZaloOa(role: 'hoc_vien' | 'giao_vien', id: number, type: string, title: string, message: string, trackingId: string, notificationId = 0): Promise<{ sent: boolean; reason?: string }> {
    const s = ((await this.settings.get<NotifySettings>('dtlx_qldt_notify_settings')) ?? {}) as NotifySettings;
    if (role === 'hoc_vien' && id && (await this.testEnv.blocks(id))) { await this.track(notificationId, role, id, type, 'zalo', 'failed', title, message, trackingId, 0, 'Môi trường thử đang bật: học viên này không nằm trong danh sách hồ sơ thử.'); return { sent: false, reason: 'Môi trường thử đang bật: học viên này không nằm trong danh sách hồ sơ thử.' }; }
    const fail = async (reason: string) => { await this.track(notificationId, role, id, type, 'zalo', 'failed', title, message, trackingId, 0, reason); return { sent: false, reason }; };
    if (!zaloReady(s)) return fail('Chưa bật hoặc chưa cấu hình Zalo OA.');
    const c = await this.contactOf(role, id);
    if (!c) return fail('Tài khoản không còn hoạt động hoặc hồ sơ không còn đủ điều kiện nhận tin.');
    const z = zaloRequest(s, c.phone, { name: c.name, title, content: message, trackingId, type });
    if (!z || !this.sender.zalo) return fail('Số điện thoại không hợp lệ hoặc chưa có mẫu tin Zalo.');
    if (!(await this.attempt('zalo', role, id, String(c.phone), type, title, () => this.sender.zalo!(z)))) return fail('Zalo OA từ chối gửi (xem Nhật ký gửi thông báo).');
    await this.track(notificationId, role, id, type, 'zalo', 'sent', title, message, trackingId);
    return { sent: true };
  }

  /** Gửi mã xác nhận (đặt lại mật khẩu) trực tiếp, không qua bộ lọc loại thông báo: SMS, rồi Zalo, rồi email; dừng ở kênh đầu tiên gửi được. */
  async sendCode(phone: string | null, email: string | null, name: string, text: string): Promise<boolean> {
    const s = ((await this.settings.get<NotifySettings>('dtlx_qldt_notify_settings')) ?? {}) as NotifySettings, title = 'Mã xác nhận';
    const sms = smsRequest(s, phone, text);
    if (sms) { try { await this.sender.sms(sms); await this.record('sms', 'sent', 'hoc_vien', 0, String(phone), 'otp', title); return true; } catch (e: any) { await this.record('sms', 'failed', 'hoc_vien', 0, String(phone), 'otp', title, String(e?.message ?? e).slice(0, 160)); } }
    const z = zaloRequest(s, phone, { name, title, content: text, trackingId: `otp-${Date.now()}`, type: 'otp' });
    if (z && this.sender.zalo) { try { await this.sender.zalo(z); await this.record('zalo', 'sent', 'hoc_vien', 0, String(phone), 'otp', title); return true; } catch (e: any) { await this.record('zalo', 'failed', 'hoc_vien', 0, String(phone), 'otp', title, String(e?.message ?? e).slice(0, 160)); } }
    if (email && canEmail({ ...s, email_enabled: 1, email_delivery_verified: 1 }, email)) { try { await this.sender.email(email, title, text); await this.record('email', 'sent', 'hoc_vien', 0, email, 'otp', title); return true; } catch (e: any) { await this.record('email', 'failed', 'hoc_vien', 0, email, 'otp', title, String(e?.message ?? e).slice(0, 160)); } }
    return false;
  }

  /** Gửi thử một kênh tới địa chỉ/số điện thoại do quản trị nhập (nút "Gửi thử" ở Cài đặt thông báo). Trả lỗi cụ thể để sửa cấu hình. */
  async sendTest(channel: 'email' | 'zalo' | 'sms', to: string) {
    const s = ((await this.settings.get<NotifySettings>('dtlx_qldt_notify_settings')) ?? {}) as NotifySettings;
    const title = 'Thử gửi thông báo', msg = 'Đây là tin nhắn thử từ hệ thống quản lý đào tạo lái xe.';
    if (channel === 'email') { if (!process.env.SMTP_HOST) throw new Error('Chưa cấu hình SMTP_HOST trong .env của API.'); if (!canEmail({ ...s, email_enabled: 1, email_delivery_verified: 1 }, to)) throw new Error('Địa chỉ email không hợp lệ.'); await this.sender.email(to, title, msg); return; }
    if (channel === 'sms') { const r = smsRequest({ ...s, sms_enabled: 1 }, to, `${title} - ${msg}`); if (!r) throw new Error('Thiếu số điện thoại hoặc API Key/Secret eSMS.'); await this.sender.sms(r); return; }
    const z = zaloRequest({ ...s, zalo_oa_enabled: 1 }, to, { name: 'Học viên thử', title, content: msg, trackingId: `test-${Date.now()}` });
    if (!z) throw new Error('Thiếu access token, Template ID hoặc số điện thoại không hợp lệ.');
    if (!this.sender.zalo) throw new Error('Chưa hỗ trợ Zalo.');
    await this.sender.zalo(z);
  }

  /** SMTP qua biến môi trường SMTP_HOST/PORT/USER/PASS/FROM (không lưu trong DB). */
  private async smtp(to: string, subject: string, text: string) {
    const host = process.env.SMTP_HOST;
    if (!host || !(await outboundAllowed(this.settings))) return;
    const port = Number(process.env.SMTP_PORT || 587);
    const t = createTransport({ host, port, secure: port === 465, auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS ?? '' } : undefined });
    await t.sendMail({ from: process.env.SMTP_FROM || process.env.SMTP_USER, to, subject, text });
  }

  private async esms(body: object) {
    if (!(await outboundAllowed(this.settings))) return;
    const res = await fetch('https://rest.esms.vn/MainService.svc/json/SendMultipleMessage_V4_post_json/', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000) });
    if (!res.ok) throw new Error('eSMS HTTP ' + res.status);
  }

  /** Gọi ZNS; token hết hạn thì làm mới bằng refresh token (OAuth v4) rồi gửi lại một lần. Lỗi của Zalo được ném kèm mã để dễ tra. */
  private async zns(req: { url: string; body: object }, retried = false): Promise<void> {
    if (!(await outboundAllowed(this.settings))) { this.log.warn('Bỏ qua gửi Zalo (máy dev; bật ở Cài đặt › Gửi thông báo ra ngoài).'); return; }
    const s = ((await this.settings.get<NotifySettings>('dtlx_qldt_notify_settings')) ?? {}) as NotifySettings;
    const res = await fetch(req.url, { method: 'POST', headers: { 'content-type': 'application/json', access_token: String(s.zalo_oa_token ?? '') }, body: JSON.stringify(req.body), signal: AbortSignal.timeout(10000) });
    const j: any = await res.json().catch(() => ({}));
    if (res.ok && (j.error === 0 || j.error === undefined)) return;
    const code = Number(j.error);
    if (!retried && zaloTokenExpired(code) && s.zalo_refresh_token && s.zalo_app_id && s.zalo_app_secret) {
      const r = await fetch('https://oauth.zaloapp.com/v4/oa/access_token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', secret_key: s.zalo_app_secret }, body: new URLSearchParams({ refresh_token: s.zalo_refresh_token, app_id: s.zalo_app_id, grant_type: 'refresh_token' }), signal: AbortSignal.timeout(10000) });
      const t: any = await r.json().catch(() => ({}));
      if (t.access_token) { await this.settings.set(null, 'dtlx_qldt_notify_settings', { ...s, zalo_oa_token: t.access_token, zalo_refresh_token: t.refresh_token || s.zalo_refresh_token }); return this.zns(req, true); }
      throw new Error(`Zalo: không làm mới được token (${t.error_name || t.error || r.status}).`);
    }
    throw new Error(`Zalo ${req.url.includes('/oa/message/cs') ? 'tin tư vấn' : 'ZNS'} lỗi ${Number.isFinite(code) ? code : res.status}: ${j.message || res.statusText || 'không rõ'}`);
  }
}
