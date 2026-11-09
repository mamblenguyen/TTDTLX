import { Injectable, Logger } from '@nestjs/common';
import { createTransport } from 'nodemailer';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from './settings.service';
import { NotifySettings, canEmail, smsRequest, studentCanBeReminded, teacherCanBeReminded } from './notify-delivery';

type Role = 'admin' | 'giao_vien' | 'sap_lich' | 'hoc_vien';

/** Thông báo trong hệ thống (có khóa nguồn để không gửi trùng) + gửi thêm email/SMS theo Cài đặt thông báo. */
@Injectable()
export class NotifyService {
  private log = new Logger('Notify');
  /** Cho test thay đường gửi thật; mặc định gọi SMTP / eSMS. */
  sender: { email: (to: string, subject: string, text: string) => Promise<void>; sms: (body: object) => Promise<void> } = { email: (to, subject, text) => this.smtp(to, subject, text), sms: (body) => this.esms(body) };
  constructor(private prisma: PrismaService, private settings: SettingsService) {}

  async send(role: Role, id: number, type: string, title: string, message: string, sourceKey: string): Promise<boolean> {
    try {
      await this.prisma.notification.create({ data: { recipientRole: role, recipientId: id, notificationType: type, title: title.slice(0, 255), message, sourceKey: sourceKey.slice(0, 191) } });
    } catch (e: any) { if (e?.code !== 'P2002') throw e; return false; /* đã gửi */ }
    // Thông báo trong hệ thống đã lưu; lỗi gửi ngoài không được làm hỏng nghiệp vụ gọi vào.
    await this.deliver(role, id, title, message).catch((e) => this.log.warn('Gửi email/SMS lỗi: ' + (e?.message ?? e)));
    return true;
  }

  /** Địa chỉ liên hệ của người nhận nếu tài khoản còn hoạt động và hồ sơ còn đủ điều kiện. */
  async contactOf(role: Role, id: number): Promise<{ email: string | null; phone: string | null } | null> {
    if (role === 'hoc_vien') {
      const s = id ? await this.prisma.student.findUnique({ where: { id }, select: { email: true, phone: true, status: true } }) : null;
      if (!s || !studentCanBeReminded(s.status)) return null;
      if (!(await this.prisma.account.findFirst({ where: { entityId: id, role: 'hoc_vien', active: true }, select: { id: true } }))) return null;
      return { email: s.email, phone: s.phone };
    }
    if (!id) return null;
    const st = await this.prisma.staff.findUnique({ where: { id }, select: { email: true, phone: true, workStatus: true } });
    if (!st || !teacherCanBeReminded(st.workStatus)) return null;
    if (!(await this.prisma.account.findFirst({ where: { entityId: id, role: { in: ['admin', 'giao_vien', 'sap_lich'] }, active: true }, select: { id: true } }))) return null;
    return { email: st.email, phone: st.phone };
  }

  async deliver(role: Role, id: number, title: string, message: string) {
    const s = ((await this.settings.get<NotifySettings>('dtlx_qldt_notify_settings')) ?? {}) as NotifySettings;
    if (!s.email_enabled && !s.sms_enabled) return;
    let email: string | null = null, phone: string | null = null;
    if (role === 'admin' && !id) email = s.admin_email || null;
    else { const c = await this.contactOf(role, id); if (!c) return; email = c.email; phone = c.phone; }
    if (canEmail(s, email)) await this.sender.email(email!, title, message);
    const sms = smsRequest(s, phone, `${title} - ${message}`);
    if (sms) await this.sender.sms(sms);
  }

  /** SMTP qua biến môi trường SMTP_HOST/PORT/USER/PASS/FROM (không lưu trong DB). */
  private async smtp(to: string, subject: string, text: string) {
    const host = process.env.SMTP_HOST;
    if (!host) return;
    const port = Number(process.env.SMTP_PORT || 587);
    const t = createTransport({ host, port, secure: port === 465, auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS ?? '' } : undefined });
    await t.sendMail({ from: process.env.SMTP_FROM || process.env.SMTP_USER, to, subject, text });
  }

  private async esms(body: object) {
    const res = await fetch('https://rest.esms.vn/MainService.svc/json/SendMultipleMessage_V4_post_json/', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000) });
    if (!res.ok) throw new Error('eSMS HTTP ' + res.status);
  }
}
