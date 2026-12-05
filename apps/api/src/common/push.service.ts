import { BadRequestException, Body, Controller, Get, Injectable, Logger, Post } from '@nestjs/common';
import * as webpush from 'web-push';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from './settings.service';
import { CurrentUser } from '../auth/decorators';
import { AuthUser } from '../auth/access';
import { typeAllowed } from './notify-delivery';
import { outboundAllowed } from './outbound-guard';

interface Sub { endpoint: string; keys: { p256dh: string; auth: string }; at: number }
export interface PushPayload { title: string; body: string; url: string; tag?: string; notificationId?: number }

/** Chỉ gửi tới các dịch vụ đẩy thông báo của trình duyệt (chống giả mạo địa chỉ để máy chủ gọi ra ngoài tùy ý – SSRF). */
const ALLOWED_HOSTS = /(^|\.)(googleapis\.com|push\.services\.mozilla\.com|mozilla\.com|push\.apple\.com|notify\.windows\.com|windows\.com)$/i;
/**
 * Định danh người gửi (claim "sub") trong khóa VAPID. Apple (iPhone/iPad) từ chối thông báo nếu "sub" không hợp lệ, nên ưu tiên:
 * VAPID_SUBJECT, rồi địa chỉ trang web thật (SITE_ADDRESS, dạng https://tên-miền), rồi thư SMTP_FROM, cuối cùng mới là địa chỉ mẫu.
 */
export function vapidSubject(env: Record<string, string | undefined> = process.env): string {
  const own = (env.VAPID_SUBJECT ?? '').trim();
  if (/^(mailto:[^\s@]+@[^\s@]+\.[^\s@]+|https:\/\/[^\s/]+\.[^\s/]+.*)$/i.test(own)) return own;
  const site = (env.SITE_ADDRESS ?? '').trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
  if (site && site !== 'localhost' && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(site)) return 'https://' + site;
  const from = (env.SMTP_FROM ?? '').replace(/^.*</, '').replace(/>.*$/, '').trim();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(from)) return 'mailto:' + from;
  return 'mailto:admin@example.com';
}
export function endpointAllowed(endpoint: string): boolean {
  let u: URL; try { u = new URL(endpoint); } catch { return false; }
  if (u.protocol !== 'https:' || endpoint.length > 600) return false;
  const extra = (process.env.PUSH_ENDPOINT_ALLOW ?? '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
  return ALLOWED_HOSTS.test(u.hostname) || extra.includes(u.hostname.toLowerCase());
}

/** Đường dẫn mở khi bấm thông báo, theo loại. */
export function pushUrlFor(role: string, type: string, tag = ''): string {
  if (role === 'hoc_vien' && /^theory-/.test(tag)) return '/admin/ly-thuyet';   // lịch / nhắc lý thuyết: mở trang có nút Xác nhận tham gia
  if (['schedule', 'reminder', 'attendance'].includes(type)) return '/admin/lich-ca-nhan';
  if (type === 'practice_ready') return '/admin/xep-thuc-hanh';           // học viên xong lý thuyết, chờ xếp thực hành
  if (type === 'theory_approval') return '/admin/duyet-ly-thuyet';        // nhắc văn phòng duyệt lịch lý thuyết sáng thứ Hai
  if (type === 'leave') return '/admin/xin-nghi';                           // đơn xin nghỉ / lịch rảnh (gửi, duyệt, từ chối)
  if (role === 'hoc_vien') return type === 'request' ? '/admin/yeu-cau' : ['debt', 'installment', 'payment'].includes(type) ? '/admin/thanh-toan' : '/admin/thong-bao';
  if (type === 'request') return '/admin/dang-ky-lich';                    // đề nghị đặt/đổi giờ chờ duyệt (giáo viên, sắp lịch, quản lý)
  if (role === 'admin' && type === 'payment') return '/admin/yeu-cau';      // học viên xác nhận thanh toán
  return '/admin/thong-bao';
}

/** Thông báo đẩy (Web Push / VAPID) cho ứng dụng PWA. Đăng ký lưu theo từng người (khóa riêng) để không phình dữ liệu. */
@Injectable()
export class PushService {
  private log = new Logger('Push');
  private vapidReady: Promise<{ publicKey: string; privateKey: string }> | null = null;
  constructor(private prisma: PrismaService, private settings: SettingsService) {}

  private vapid() {
    if (!this.vapidReady) {
      this.vapidReady = (async () => {
        let k = await this.settings.get<{ publicKey: string; privateKey: string }>('dtlx_push_vapid');
        if (!k?.publicKey || !k?.privateKey) { k = webpush.generateVAPIDKeys(); await this.settings.set(null, 'dtlx_push_vapid', k); }
        webpush.setVapidDetails(vapidSubject(), k.publicKey, k.privateKey);
        return k;
      })().catch((e) => { this.vapidReady = null; throw e; });
    }
    return this.vapidReady;
  }
  private keyOf = (role: string, id: number) => `push:${role}:${id}`;
  private async subsOf(role: string, id: number): Promise<Sub[]> { const v = await this.settings.get<Sub[]>(this.keyOf(role, id)); return Array.isArray(v) ? v : []; }

  /** Dùng cho màn hình nghiệp vụ: người này hiện có ít nhất một thiết bị đăng ký Web Push. */
  async hasSubscription(role: string, id: number): Promise<boolean> { return id > 0 && (await this.subsOf(role, id)).length > 0; }

  async publicKey() { return (await this.vapid()).publicKey; }
  async status(u: AuthUser) { return { subscribed: (await this.subsOf(u.role, u.entityId)).length > 0 }; }

  async subscribe(u: AuthUser, b: any) {
    const endpoint = String(b?.endpoint ?? ''), p256dh = String(b?.keys?.p256dh ?? ''), auth = String(b?.keys?.auth ?? '');
    if (!endpointAllowed(endpoint)) throw new BadRequestException('Trình duyệt này không được hỗ trợ nhận thông báo đẩy.');
    if (!/^[A-Za-z0-9_-]{20,200}$/.test(p256dh) || !/^[A-Za-z0-9_-]{8,100}$/.test(auth)) throw new BadRequestException('Thông tin đăng ký không hợp lệ.');
    const subs = (await this.subsOf(u.role, u.entityId)).filter((s) => s.endpoint !== endpoint);
    subs.push({ endpoint, keys: { p256dh, auth }, at: Date.now() });
    await this.settings.set(u, this.keyOf(u.role, u.entityId), subs.slice(-5));   // tối đa 5 thiết bị mỗi người
    return { ok: true };
  }
  async unsubscribe(u: AuthUser, b: any) {
    const endpoint = String(b?.endpoint ?? '');
    const subs = await this.subsOf(u.role, u.entityId), keep = endpoint ? subs.filter((s) => s.endpoint !== endpoint) : [];
    if (keep.length !== subs.length) await this.settings.set(u, this.keyOf(u.role, u.entityId), keep);
    return { ok: true };
  }

  /** Gửi tới mọi thiết bị của một người; địa chỉ hết hạn (404/410) bị xóa. Trả về số thiết bị gửi được. */
  async sendTo(role: string, id: number, p: PushPayload): Promise<number> {
    const subs = await this.subsOf(role, id);
    if (!subs.length) return 0;
    if (!(await outboundAllowed(this.settings))) { this.log.warn(`Bỏ qua đẩy thông báo tới ${role}:${id} (máy dev; bật ở Cài đặt › Gửi thông báo ra ngoài).`); return 0; }
    await this.vapid();
    const body = JSON.stringify({ title: p.title.slice(0, 80), body: p.body.slice(0, 160), url: p.url, tag: p.tag, notificationId: p.notificationId || 0 });
    const dead = new Set<string>(); let ok = 0;
    await Promise.all(subs.map(async (s) => {
      try { await webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, body, { TTL: 86400, timeout: 8000 }); ok++; }
      catch (e: any) { if (e?.statusCode === 404 || e?.statusCode === 410) dead.add(s.endpoint); else this.log.warn(`Đẩy thông báo lỗi (${e?.statusCode ?? e?.message})${e?.body ? ': ' + String(e.body).slice(0, 120) : ''} tới ${new URL(s.endpoint).host}.`); }
    }));
    if (dead.size) await this.settings.set(null, this.keyOf(role, id), subs.filter((s) => !dead.has(s.endpoint)));
    return ok;
  }

  /** Mọi quản trị viên có đăng ký (thông báo dành cho "quản trị" chung, id = 0). */
  async sendToAdmins(p: PushPayload): Promise<number> {
    const rows = await this.prisma.dataVersion.findMany({ where: { moduleName: { startsWith: 'option:push:admin:' } }, select: { moduleName: true }, distinct: ['moduleName'] });
    let n = 0;
    for (const r of rows) { const id = Number(r.moduleName.split(':').pop()); if (id > 0) n += await this.sendTo('admin', id, p); }
    return n;
  }

  /** Gọi từ NotifyService: gửi đẩy theo Cài đặt (bật/tắt, loại thông báo). Không bao giờ ném lỗi; trả về số thiết bị gửi được. */
  async notify(role: string, id: number, type: string, title: string, message: string, s: { push_enabled?: any; push_types?: string }, tag = '', notificationId = 0): Promise<number> {
    if (s.push_enabled !== undefined && !Number(s.push_enabled) && s.push_enabled !== true) return 0;
    if (!typeAllowed(s.push_types, type)) return 0;
    const p = { title, body: message, url: pushUrlFor(role, type, tag), tag: tag || undefined, notificationId };
    try { if (role === 'admin' && !id) return await this.sendToAdmins(p); if (id) return await this.sendTo(role, id, p); } catch (e: any) { this.log.warn('Không đẩy được thông báo: ' + (e?.message ?? e)); }
    return 0;
  }
}

@Controller('push')
export class PushController {
  constructor(private s: PushService) {}
  @Get('key') async key() { return { key: await this.s.publicKey() }; }
  @Get('status') status(@CurrentUser() u: AuthUser) { return this.s.status(u); }
  @Post('subscribe') subscribe(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.subscribe(u, b?.subscription ?? b); }
  @Post('unsubscribe') unsubscribe(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.unsubscribe(u, b); }
  @Post('test') async test(@CurrentUser() u: AuthUser) {
    const n = await this.s.sendTo(u.role, u.entityId, { title: 'Thông báo thử', body: 'Bạn sẽ nhận thông báo từ hệ thống trên thiết bị này.', url: '/admin/thong-bao', tag: 'test' });
    return { sent: n, message: n ? 'Đã gửi thông báo thử tới thiết bị của bạn.' : 'Chưa có thiết bị nào đăng ký nhận thông báo.' };
  }
}
