import { BadRequestException, Body, Controller, Get, Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown, Post, Put } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../common/settings.service';
import { AuditService } from '../common/audit.service';
import { AdminOnly, CurrentUser } from '../auth/decorators';
import { AuthUser } from '../auth/access';
import { openSecret, sealSecret } from '../common/secret-box';
import { N8nBody, buildN8nBody, hookUrlError } from '../common/n8n-payload';
import { RegistrationEvent, onRegistration } from '../common/hook-bus';
import { sameKey } from '../common/n8n-api';

const CFG_KEY = 'n8n_hook', KEY_KEY = 'n8n_hook_key';
const timeoutMs = () => Number(process.env.N8N_HOOK_TIMEOUT_MS) || 8000;
const backoff = (): number[] => (process.env.N8N_HOOK_BACKOFF_MS ? process.env.N8N_HOOK_BACKOFF_MS.split(',').map(Number) : [2000, 8000]);
const MAX_QUEUE = 200;
export interface HookStatus { at: string; ok: boolean; httpStatus: number; attempts: number; error: string; buoi: number; test?: boolean }

/**
 * Sau khi học viên đăng ký sân thô qua link, gọi webhook n8n (POST JSON, header X-Schedule-Key) để họ báo kết quả cho học viên.
 * Chạy NỀN: lỗi hoặc chậm bên n8n không làm hỏng / chậm đăng ký. Thử lại tối đa 3 lần khi lỗi mạng, quá thời gian, 5xx hoặc 429.
 * Mặc định TẮT; địa chỉ + khóa nhập ở CMS (khóa lưu mã hóa, không bao giờ hiện lại).
 */
@Injectable()
export class N8nHookService implements OnApplicationBootstrap, OnApplicationShutdown {
  private log = new Logger('N8nHook'); private pending = 0; private timers = new Set<NodeJS.Timeout>();
  last: HookStatus | null = null;
  constructor(private prisma: PrismaService, private settings: SettingsService, private audit: AuditService) {}
  onApplicationBootstrap() { onRegistration((e) => void this.deliver(e)); }
  onApplicationShutdown() { onRegistration(null); for (const t of this.timers) clearTimeout(t); }

  private async config() { const c = ((await this.settings.get<{ enabled?: boolean; url?: string; includeStatus?: boolean }>(CFG_KEY, null)) ?? {}) as { enabled?: boolean; url?: string; includeStatus?: boolean }; return { enabled: c.enabled === true, url: String(c.url ?? '').trim(), includeStatus: c.includeStatus !== false }; }
  /** Khóa n8n gửi vào có khớp khóa đã lưu trong CMS không (chưa lưu khóa thì luôn sai). */
  async verifyKey(given: unknown): Promise<boolean> { return sameKey(given, await this.key()); }
  /** Khóa X-Schedule-Key đã lưu (đã giải mã) để các dịch vụ khác gọi webhook n8n; không bao giờ trả ra API. */
  async keyForSend(): Promise<string> { return this.key(); }
  private async key(): Promise<string> { const s = await this.settings.get<string>(KEY_KEY, null); return s ? (openSecret(String(s)) ?? '') : ''; }

  async status() {
    const c = await this.config(), k = await this.key(); let host = ''; try { host = c.url ? new URL(c.url).host : ''; } catch { /* bỏ qua */ }
    return { enabled: c.enabled, url: c.url, host, includeStatus: c.includeStatus, hasKey: !!k, last: this.last };
  }
  async setConfig(u: AuthUser, b: { enabled?: unknown; url?: unknown; includeStatus?: unknown }) {
    const url = String(b.url ?? '').trim();
    if (url) { const err = hookUrlError(url); if (err) throw new BadRequestException(err); }
    const enabled = b.enabled === true || b.enabled === 'true';
    if (enabled && !url) throw new BadRequestException('Nhập địa chỉ webhook trước khi bật.');
    await this.settings.set(u, CFG_KEY, { enabled, url, includeStatus: b.includeStatus !== false && b.includeStatus !== 'false' });
    await this.audit.log(u, 'config', 'bao-n8n', 0, `Báo kết quả đăng ký sang n8n: ${enabled ? 'BẬT' : 'tắt'}${url ? ' · ' + new URL(url).host : ''}`).catch(() => undefined);
    return this.status();
  }
  async saveKey(u: AuthUser, raw: unknown) {
    const k = String(raw ?? '').trim();
    if (k.length < 24 || k.length > 300 || /[\r\n]/.test(k)) throw new BadRequestException('Khóa không hợp lệ (ít nhất 24 ký tự, không xuống dòng).');
    await this.settings.set(u, KEY_KEY, sealSecret(k));
    await this.audit.log(u, 'config', 'bao-n8n', 0, 'Nhập khóa X-Schedule-Key cho n8n').catch(() => undefined);
    return this.status();
  }
  async removeKey(u: AuthUser) { await this.settings.set(u, KEY_KEY, ''); await this.audit.log(u, 'config', 'bao-n8n', 0, 'Xóa khóa n8n').catch(() => undefined); return this.status(); }

  /** Gửi một nội dung mẫu (đánh dấu su_kien = "thu_nghiem") để kiểm tra kết nối; chỉ chạy khi quản trị bấm. */
  async test() {
    const c = await this.config(); if (!c.url) throw new BadRequestException('Chưa nhập địa chỉ webhook.');
    if (!(await this.key())) throw new BadRequestException('Chưa nhập khóa.');
    const body: N8nBody = { ma_link: 'thu-nghiem', sdt: '0000000000', su_kien: 'thu_nghiem', ...(c.includeStatus ? { trang_thai: 'da_xep' as const } : {}), cac_buoi: [{ ngay: '2099-01-01', buoi: 'sang', giao_vien: 'Thử', xe: 'THU-NGHIEM' }] };
    return this.send(c.url, await this.key(), body, true);
  }

  async deliver(e: RegistrationEvent) {
    const c = await this.config(); if (!c.enabled || !c.url) return;
    const key = await this.key(); if (!key) { this.log.warn('Đã bật báo n8n nhưng chưa có khóa: bỏ qua.'); return; }
    if (this.pending >= MAX_QUEUE) { this.log.warn('Hàng chờ gửi n8n đầy: bỏ qua một lượt.'); return; }
    const st = await this.prisma.student.findUnique({ where: { id: e.studentId }, select: { phone: true } });
    const body = buildN8nBody({ token: e.token, phone: st?.phone, results: e.results, includeStatus: c.includeStatus, cat: e.cat }); if (!body) return;
    this.pending++; try { await this.send(c.url, key, body, false); } finally { this.pending--; }
  }

  private async send(url: string, key: string, body: N8nBody, test: boolean): Promise<HookStatus> {
    const waits = backoff(); let attempts = 0, httpStatus = 0, error = '';
    for (let i = 0; i <= waits.length; i++) {
      attempts++;
      try {
        const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-schedule-key': key }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs()), redirect: 'error' });
        httpStatus = r.status; error = r.ok ? '' : `n8n trả HTTP ${r.status}`;
        if (r.ok) break;
        if (r.status < 500 && r.status !== 429) break;   // lỗi do bên mình gửi (sai khóa, sai nội dung…): thử lại cũng vô ích
      } catch (e: any) { error = String(e?.name === 'TimeoutError' ? 'quá thời gian chờ' : e?.message ?? e).slice(0, 120); httpStatus = 0; }
      if (i < waits.length) await new Promise<void>((res) => { const t = setTimeout(() => { this.timers.delete(t); res(); }, waits[i]); t.unref?.(); this.timers.add(t); });
    }
    const out: HookStatus = { at: new Date().toISOString(), ok: !error && httpStatus >= 200 && httpStatus < 300, httpStatus, attempts, error, buoi: body.cac_buoi.length, ...(test ? { test: true } : {}) };
    if (!test) this.last = out; else this.last = out;
    if (!out.ok) this.log.warn(`Gọi n8n lỗi sau ${attempts} lần: ${error}`);
    return out;
  }
}

@Controller('n8n-hook')
export class N8nHookController {
  constructor(private s: N8nHookService) {}
  @AdminOnly() @Get() status() { return this.s.status(); }
  @AdminOnly() @Put() save(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.setConfig(u, b ?? {}); }
  @AdminOnly() @Put('key') key(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.saveKey(u, b?.key); }
  @AdminOnly() @Post('key/remove') removeKey(@CurrentUser() u: AuthUser) { return this.s.removeKey(u); }
  @AdminOnly() @Post('test') test() { return this.s.test(); }
}
