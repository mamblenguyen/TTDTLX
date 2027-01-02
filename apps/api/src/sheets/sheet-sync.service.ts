import { BadRequestException, Controller, Get, Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown, Post, Put, Body, Query, Redirect } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../common/settings.service';
import { AdminOnly, Public } from '../auth/decorators';
import { jwtSecret } from '../auth/auth.service';
import { AuthUser } from '../auth/access';
import { CurrentUser } from '../auth/decorators';
import { addDays, dateToDb, dbToDate, nowVN, overlaps, toMinutes, weekdayOf } from '../common/time';
import { DesiredLine, LeaveFound, MarkPlan, Merge, SyncState, SysLeave, TabAnalysis, a1, analyzeTab, colLetters, coversBlock, findLeaves, lineText, normName, periodOf, planLeaveMarks, planTab, sameDesired } from '../common/sheet-plan';
import { NoteState, ghiChuHocVien, notesChanged, planNotes, wantNotes } from '../common/sheet-notes';
import { NOI_O_SELECT, ruocCfg } from '../common/diem-den';
import { noiOCua, viTriDonText } from '../common/noi-o';
import { tinhOf } from '../common/ghep-ruoc';
import { noPickup } from '../common/pickup';
import { BusyItem, setSheetBusy } from '../common/sheet-busy';
import { NotifyService } from '../common/notify.service';
import { createHash } from 'crypto';
import { SheetChangesService } from './sheet-changes.service';
import { TEACHER_STAFF } from '../common/teacher-staff';
import { onSheetKick } from '../common/sheet-kick';
import { createSign } from 'crypto';
import { GoogleSheetsClient, SheetsApi, envCredentials } from './google-sheets.client';
import { openSecret, sealSecret } from '../common/secret-box';
import { AppsScriptClient, ScriptCfg, scriptSecretError, scriptUrlError } from './apps-script.client';
import { AuditService } from '../common/audit.service';
import { OAuthApp, OAuthSheetsClient, OAuthToken, exchangeOAuthCode, oauthAuthUrl, oauthClientIdError, oauthClientSecretError, oauthRedirectUri, revokeOAuthToken, signOAuthState, verifyOAuthState } from './oauth-sheets.client';

const CFG_KEY = 'sheet_sync', STATE_KEY = 'sheet_sync_state', CRED_KEY = 'sheet_sync_cred', SCRIPT_KEY = 'sheet_sync_script', OAUTH_APP_KEY = 'sheet_sync_oauth_app', OAUTH_TOKEN_KEY = 'sheet_sync_oauth_token', BUSY_KEY = 'sheet_busy';
type Method = 'google' | 'script' | 'oauth';
export const LEAVE_REASON = 'NGHỈ (nhập từ Google Sheet LLV)';
export interface LeaveItem { teacher: string; teacherId: number | null; date: string; from: string; to: string; state: 'moi' | 'da_co' | 'khong_khop'; conflicts: { id: number; time: string; what: string }[] }
const WINDOW_BACK = 7, WINDOW_AHEAD = 60, KICK_SETTLE_MS = 300;   // chờ ~0,3 giây để thao tác ghi dữ liệu kịp hoàn tất trước khi đọc lại
export interface SheetStatus { at: string; trigger: string; ok: boolean; written: number; removed: number; conflicts: string[]; error: string; skipped: string; merged?: number; unmerged?: number; marked?: number; /** số ô được ghi / gỡ ghi chú */ noted?: number; leaveAdded?: number; leaveRemoved?: number; busy?: number; pending?: number; dryRun?: boolean; preview?: string[] }
export const tabTitle = (m: number, y: number) => String(process.env.SHEETS_TAB_PATTERN || 'LLV T{M}.{YY}').replace('{M}', String(m)).replace('{MM}', String(m).padStart(2, '0')).replace('{YY}', String(y % 100).padStart(2, '0')).replace('{YYYY}', String(y));

/**
 * Đồng bộ lịch SÂN THÔ sang Google Sheet "LLV" (xem common/sheet-plan.ts). Hệ thống là nơi xếp; sheet chỉ nhận dòng của sân thô,
 * không đụng dòng do người khác nhập. Chạy: ngay sau khi có buổi mới / đổi / hủy (chờ vài giây gom lại) và định kỳ mỗi 2 phút.
 */
@Injectable()
export class SheetSyncService implements OnApplicationBootstrap, OnApplicationShutdown {
  private log = new Logger('SheetSync');
  private google = new GoogleSheetsClient(); private script = new AppsScriptClient(); private oauth = new OAuthSheetsClient(); private oauthErr = '';
  client: SheetsApi = this.google;   // thay được khi kiểm thử; có cấu hình Apps Script thì tự chuyển sang script (xem useCreds)
  private running = false; private dirty = false; private delayMs = 0; private timers: NodeJS.Timeout[] = []; private kickT: NodeJS.Timeout | null = null;
  last: SheetStatus | null = null;
  private busyJson = ''; private pendingRemoval = '';
  constructor(private prisma: PrismaService, private settings: SettingsService, private audit: AuditService, private notify: NotifyService, private changes: SheetChangesService) {}

  onApplicationBootstrap() {
    if (process.env.JOBS_DISABLED === '1' || process.env.NODE_ENV === 'test' || process.env.JEST_WORKER_ID) return;
    onSheetKick(() => this.kick());
    void this.config().then(async (c) => { this.delayMs = c.delayMin * 60_000; if (c.enabled && c.readBusy) await this.loadBusy(); }).catch(() => undefined);
    this.timers.push(setTimeout(() => void this.run('khởi động'), 45_000), setInterval(() => void this.run('định kỳ'), 120_000));
  }
  onApplicationShutdown() { onSheetKick(null); for (const t of this.timers) clearTimeout(t); if (this.kickT) clearTimeout(this.kickT); }
  /** Có thay đổi lịch sân thô: đồng bộ sau `delayMin` phút (0 = ngay, chỉ chờ ~0,3 giây cho dữ liệu kịp lưu). Nhiều thay đổi liên tiếp được gom; đang chạy thì xếp hàng chạy lại ngay sau đó (không bỏ sót). */
  kick() { if (this.running) { this.dirty = true; return; } this.schedule(); }
  private schedule() { if (this.kickT) return; this.kickT = setTimeout(() => { this.kickT = null; void this.run('có thay đổi'); }, Math.max(this.delayMs, KICK_SETTLE_MS)); }
  private afterRun() { if (this.dirty) { this.dirty = false; this.schedule(); } }

  /** Khóa đã nhập ở CMS (lưu mã hóa). Trả null nếu chưa có hoặc không giải mã được (vd đã đổi JWT_SECRET). */
  private async cmsCreds(): Promise<{ client_email: string; private_key: string } | null> {
    const sealed = await this.settings.get<string>(CRED_KEY, null); if (!sealed) return null;
    const plain = openSecret(String(sealed)); if (!plain) return null;
    try { const j = JSON.parse(plain); return j.client_email && j.private_key ? { client_email: String(j.client_email), private_key: String(j.private_key) } : null; } catch { return null; }
  }
  /** Nạp khóa CMS vào client trước mỗi lần dùng (CMS ưu tiên, không có thì dùng biến môi trường). */
  private async useCreds() {
    const sc = await this.scriptCfg(), oa = await this.oauthCfg(), method = await this.methodFor(!!sc, !!oa);
    this.script.set(method === 'script' ? sc : null);
    this.oauth.setOAuth(method === 'oauth' && oa ? oa.app : null, method === 'oauth' && oa ? oa.tok : null);
    const want: SheetsApi = method === 'script' ? this.script : method === 'oauth' ? this.oauth : this.google;
    if (this.client === this.google || this.client === this.script || this.client === this.oauth) this.client = want;   // (client có thể là bản giả khi kiểm thử)
    const c = await this.cmsCreds(); this.google.setCredentials(c);
    return c;
  }

  /** Cách ghi đang dùng: 'google' (khóa tài khoản dịch vụ) hoặc 'script' (Apps Script). Cả hai cấu hình được giữ riêng; chọn ở CMS. Chưa chọn thì: có Apps Script → script, không thì google. */
  private async methodFor(hasScript: boolean, hasOauth: boolean): Promise<Method> {
    const c = ((await this.settings.get<{ method?: string }>(CFG_KEY, null)) ?? {}) as { method?: string };
    if (c.method === 'google') return 'google';
    if (c.method === 'oauth') return hasOauth ? 'oauth' : 'google';
    if (c.method === 'script') return hasScript ? 'script' : 'google';
    return hasScript ? 'script' : hasOauth ? 'oauth' : 'google';   // chưa chọn: dùng cách đã cấu hình
  }
  private async putMethod(u: AuthUser | null, method: Method) {
    const prev = ((await this.settings.get<Record<string, unknown>>(CFG_KEY, null)) ?? {}) as Record<string, unknown>;
    await this.settings.set(u, CFG_KEY, { ...prev, method });
  }
  /** Quản trị chọn cách ghi. Chỉ chọn được cách đã cấu hình. */
  async setMethod(u: AuthUser, raw: unknown) {
    const m = String(raw ?? '');
    if (m !== 'google' && m !== 'script' && m !== 'oauth') throw new BadRequestException('Cách ghi không hợp lệ (google, script hoặc oauth).');
    if (m === 'oauth' && !(await this.oauthCfg())) throw new BadRequestException('Chưa kết nối tài khoản Google (OAuth2) nên chưa chọn được cách này.');
    if (m === 'script' && !(await this.scriptCfg())) throw new BadRequestException('Chưa cấu hình Apps Script nên chưa chọn được cách này.');
    if (m === 'google' && !((await this.cmsCreds()) || envCredentials())) throw new BadRequestException('Chưa có khóa tài khoản dịch vụ Google nên chưa chọn được cách này.');
    await this.putMethod(u, m);
    await this.audit.log(u, 'config', 'dong-bo-google-sheet', 0, 'Chọn cách ghi Google Sheet: ' + (m === 'script' ? 'Apps Script' : m === 'oauth' ? 'OAuth2' : 'khóa tài khoản dịch vụ Google')).catch(() => undefined);
    return this.status();
  }

  // ---- OAuth2: ghi với tư cách một tài khoản Google (quản trị kết nối một lần) ----
  private async oauthApp(): Promise<OAuthApp | null> {
    const sealed = await this.settings.get<string>(OAUTH_APP_KEY, null); if (!sealed) return null;
    const plain = openSecret(String(sealed)); if (!plain) return null;
    try { const j = JSON.parse(plain); return j.clientId && j.clientSecret ? { clientId: String(j.clientId), clientSecret: String(j.clientSecret) } : null; } catch { return null; }
  }
  private async oauthTok(): Promise<OAuthToken | null> {
    const sealed = await this.settings.get<string>(OAUTH_TOKEN_KEY, null); if (!sealed) return null;
    const plain = openSecret(String(sealed)); if (!plain) return null;
    try { const j = JSON.parse(plain); return j.refreshToken ? { refreshToken: String(j.refreshToken), email: String(j.email ?? '') } : null; } catch { return null; }
  }
  private async oauthCfg(): Promise<{ app: OAuthApp; tok: OAuthToken } | null> { const app = await this.oauthApp(), tok = await this.oauthTok(); return app && tok ? { app, tok } : null; }

  async saveOauthApp(u: AuthUser, b: { clientId?: unknown; clientSecret?: unknown }) {
    const clientId = String(b?.clientId ?? '').trim(), clientSecret = String(b?.clientSecret ?? '').trim();
    const e = oauthClientIdError(clientId) || oauthClientSecretError(clientSecret); if (e) throw new BadRequestException(e);
    const prev = await this.oauthApp();
    await this.settings.set(u, OAUTH_APP_KEY, sealSecret(JSON.stringify({ clientId, clientSecret })));
    if (prev && prev.clientId !== clientId) await this.settings.set(u, OAUTH_TOKEN_KEY, '');   // token thuộc ứng dụng OAuth cũ nên không dùng được nữa
    await this.audit.log(u, 'config', 'dong-bo-google-sheet', 0, 'Nhập Client ID/secret OAuth2 cho Google Sheet').catch(() => undefined);
    this.oauthErr = '';
    return this.status();
  }
  /** Bắt đầu kết nối: trả địa chỉ trang đồng ý của Google (state ký, hạn 10 phút). */
  async oauthStart(u: AuthUser) {
    const app = await this.oauthApp(); if (!app) throw new BadRequestException('Hãy lưu Client ID và Client secret trước.');
    const redirectUri = oauthRedirectUri(); if (!redirectUri) throw new BadRequestException('Server chưa cấu hình địa chỉ website (WEB_ORIGIN) nên chưa tạo được địa chỉ quay lại của OAuth2.');
    this.oauthErr = '';
    return { url: oauthAuthUrl(app, redirectUri, signOAuthState(jwtSecret(), u.accountId)), redirectUri };
  }
  /** Google gọi lại sau khi đồng ý (không có phiên đăng nhập, bảo vệ bằng state ký). Trả đường dẫn để chuyển trình duyệt về trang cài đặt. */
  async oauthCallback(q: { code?: string; state?: string; error?: string }): Promise<string> {
    const back = (r: 'ok' | 'loi') => `/admin/cai-dat-san-tho?oauth=${r}`;
    const fail = (m: string) => { this.oauthErr = m; return back('loi'); };
    try {
      if (!verifyOAuthState(jwtSecret(), String(q.state ?? ''))) return fail('Liên kết kết nối đã hết hạn hoặc không hợp lệ. Hãy bấm "Kết nối tài khoản Google" lại.');
      if (q.error) return fail(q.error === 'access_denied' ? 'Bạn đã không cho phép truy cập.' : 'Google báo lỗi: ' + String(q.error).slice(0, 80));
      const code = String(q.code ?? ''), app = await this.oauthApp(), redirectUri = oauthRedirectUri();
      if (!code || !app || !redirectUri) return fail('Thiếu thông tin để hoàn tất kết nối. Hãy thử lại từ đầu.');
      const tok = await exchangeOAuthCode(app, code, redirectUri);
      await this.settings.set(null, OAUTH_TOKEN_KEY, sealSecret(JSON.stringify(tok)));
      await this.putMethod(null, 'oauth');   // vừa kết nối xong thì chuyển sang dùng cách này (đổi lại được)
      await this.audit.log(null, 'config', 'dong-bo-google-sheet', 0, 'Kết nối tài khoản Google (OAuth2) ' + tok.email).catch(() => undefined);
      this.oauthErr = '';
      return back('ok');
    } catch (e: any) { return fail(String(e?.message ?? e)); }
  }
  async oauthDisconnect(u: AuthUser) {
    const t = await this.oauthTok(); if (t) await revokeOAuthToken(t.refreshToken);
    await this.settings.set(u, OAUTH_TOKEN_KEY, '');
    await this.audit.log(u, 'config', 'dong-bo-google-sheet', 0, 'Ngắt kết nối tài khoản Google (OAuth2)').catch(() => undefined);
    this.oauthErr = '';
    return this.status();
  }
  async oauthRemoveApp(u: AuthUser) {
    const t = await this.oauthTok(); if (t) await revokeOAuthToken(t.refreshToken);
    await this.settings.set(u, OAUTH_TOKEN_KEY, ''); await this.settings.set(u, OAUTH_APP_KEY, '');
    await this.audit.log(u, 'config', 'dong-bo-google-sheet', 0, 'Xóa cấu hình OAuth2 Google Sheet').catch(() => undefined);
    this.oauthErr = '';
    return this.status();
  }

  /** Cấu hình Apps Script (địa chỉ + mã bí mật) lưu mã hóa; null nếu chưa có hoặc không giải mã được. */
  private async scriptCfg(): Promise<ScriptCfg | null> {
    const sealed = await this.settings.get<string>(SCRIPT_KEY, null); if (!sealed) return null;
    const plain = openSecret(String(sealed)); if (!plain) return null;
    try { const j = JSON.parse(plain); return j.url && j.secret ? { url: String(j.url), secret: String(j.secret) } : null; } catch { return null; }
  }
  async saveScript(u: AuthUser, b: { url?: unknown; secret?: unknown }) {
    const url = String(b?.url ?? '').trim(), secret = String(b?.secret ?? '').trim();
    const e = scriptUrlError(url) || scriptSecretError(secret); if (e) throw new BadRequestException(e);
    await this.settings.set(u, SCRIPT_KEY, sealSecret(JSON.stringify({ url, secret })));
    await this.audit.log(u, 'config', 'dong-bo-google-sheet', 0, 'Nhập địa chỉ Apps Script để ghi Google Sheet').catch(() => undefined);
    await this.putMethod(u, 'script');   // vừa nhập xong thì chuyển sang dùng cách này (đổi lại được)
    return this.status();
  }
  async removeScript(u: AuthUser) {
    await this.settings.set(u, SCRIPT_KEY, '');
    await this.audit.log(u, 'config', 'dong-bo-google-sheet', 0, 'Xóa cấu hình Apps Script').catch(() => undefined);
    return this.status();
  }

  /** Lưu khóa tài khoản dịch vụ do quản trị dán vào CMS: kiểm tra đúng định dạng, mã hóa rồi mới lưu; không bao giờ trả khóa về trình duyệt. */
  async saveCredentials(u: AuthUser, raw: unknown) {
    let j: any; try { j = JSON.parse(String(raw ?? '').trim()); } catch { throw new BadRequestException('Nội dung không phải JSON. Hãy dán nguyên nội dung file khóa (.json) tải từ Google Cloud.'); }
    const email = String(j?.client_email ?? ''), key = String(j?.private_key ?? '').replace(/\\n/g, '\n');
    if (j?.type && j.type !== 'service_account') throw new BadRequestException('Đây không phải khóa của "tài khoản dịch vụ" (service account).');
    if (!/^[^@\s]+@[^@\s]+\.iam\.gserviceaccount\.com$/.test(email) || !/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(key)) throw new BadRequestException('Thiếu client_email hoặc private_key hợp lệ trong file JSON.');
    try { createSign('RSA-SHA256').update('kiem-tra').sign(key); } catch { throw new BadRequestException('private_key không dùng được (hỏng hoặc sai định dạng). Hãy tải lại file khóa từ Google Cloud.'); }
    await this.settings.set(u, CRED_KEY, sealSecret(JSON.stringify({ client_email: email, private_key: key })));
    await this.audit.log(u, 'config', 'dong-bo-google-sheet', 0, 'Nhập khóa tài khoản dịch vụ Google ' + email).catch(() => undefined);
    await this.putMethod(u, 'google');   // vừa nhập xong thì chuyển sang dùng cách này (đổi lại được)
    await this.useCreds();
    return this.status();
  }
  async removeCredentials(u: AuthUser) {
    await this.settings.set(u, CRED_KEY, '');
    await this.audit.log(u, 'config', 'dong-bo-google-sheet', 0, 'Xóa khóa tài khoản dịch vụ Google').catch(() => undefined);
    await this.useCreds();
    return this.status();
  }

  async config() {
    const c = ((await this.settings.get<{ enabled?: boolean; spreadsheetId?: string; delayMin?: number; autoMerge?: boolean; autoLeave?: boolean; readBusy?: boolean; detectChanges?: boolean }>(CFG_KEY, null)) ?? {}) as { enabled?: boolean; spreadsheetId?: string; delayMin?: number; autoMerge?: boolean; autoLeave?: boolean; readBusy?: boolean; detectChanges?: boolean };
    return { enabled: c.enabled === true, spreadsheetId: String(c.spreadsheetId ?? process.env.SHEETS_SPREADSHEET_ID ?? '').trim(), delayMin: Number.isInteger(c.delayMin) ? (c.delayMin as number) : 0, autoMerge: c.autoMerge !== false, autoLeave: c.autoLeave !== false, readBusy: c.readBusy !== false, detectChanges: c.detectChanges !== false };
  }
  async setConfig(u: AuthUser, b: { enabled?: unknown; spreadsheetId?: unknown; delayMin?: unknown; autoMerge?: unknown; autoLeave?: unknown; readBusy?: unknown; detectChanges?: unknown }) {
    const id = String(b.spreadsheetId ?? '').trim();
    const m = /\/spreadsheets\/d\/([A-Za-z0-9_-]+)/.exec(id), clean = m ? m[1] : id;
    if (clean && !/^[A-Za-z0-9_-]{20,}$/.test(clean)) throw new BadRequestException('ID Google Sheet không hợp lệ (dán đường dẫn hoặc đoạn mã giữa /d/ và /edit).');
    const prev = ((await this.settings.get<{ method?: string; delayMin?: number; autoMerge?: boolean; autoLeave?: boolean; readBusy?: boolean; detectChanges?: boolean }>(CFG_KEY, null)) ?? {}) as { method?: string; delayMin?: number; autoMerge?: boolean; autoLeave?: boolean; readBusy?: boolean; detectChanges?: boolean };
    const flag = (v: unknown, old: boolean | undefined) => (v === undefined || v === null ? old !== false : v === true || v === 'true');
    const autoLeave = flag(b.autoLeave, prev.autoLeave), readBusy = flag(b.readBusy, prev.readBusy), detectChanges = flag(b.detectChanges, prev.detectChanges);
    const autoMerge = b.autoMerge === undefined || b.autoMerge === null ? prev.autoMerge !== false : (b.autoMerge === true || b.autoMerge === 'true');   // giữ nguyên cách ghi đã chọn và độ trễ nếu không gửi lên
    let delayMin = Number.isInteger(prev.delayMin) ? (prev.delayMin as number) : 0;
    if (b.delayMin !== undefined && b.delayMin !== null && b.delayMin !== '') { const n = Number(b.delayMin); if (!Number.isInteger(n) || n < 0 || n > 60) throw new BadRequestException('Độ trễ đồng bộ phải là số phút nguyên từ 0 đến 60 (0 = đồng bộ ngay lập tức).'); delayMin = n; }
    await this.settings.set(u, CFG_KEY, { enabled: b.enabled === true || b.enabled === 'true', spreadsheetId: clean, delayMin, autoMerge, autoLeave, readBusy, detectChanges, ...(prev.method ? { method: prev.method } : {}) });
    this.delayMs = delayMin * 60_000;
    return this.status();
  }
  private async state(): Promise<SyncState> { const s = await this.settings.get<SyncState>(STATE_KEY, null); return s && typeof s === 'object' && s.entries ? s : { entries: {} }; }

  async status() {
    const c = await this.config(), cms = await this.useCreds(), sc = await this.scriptCfg(), app = await this.oauthApp(), tok = await this.oauthTok(), method = await this.methodFor(!!sc, !!(app && tok));
    return { configured: this.client.configured(), method, hasScript: !!sc, hasOauth: !!(app && tok), oauth: { hasApp: !!app, clientId: app?.clientId ?? '', connected: !!(app && tok), email: tok?.email ?? '', redirectUri: oauthRedirectUri(), lastError: this.oauthErr }, delayMin: c.delayMin, autoMerge: c.autoMerge, autoLeave: c.autoLeave, readBusy: c.readBusy, detectChanges: c.detectChanges, pendingChanges: await this.changes.pendingCount(), hasKey: !!cms || !!envCredentials(), keySource: cms ? 'cms' : envCredentials() ? 'env' : '', source: method === 'script' && sc ? 'script' : method === 'oauth' ? 'oauth' : cms ? 'cms' : envCredentials() ? 'env' : '', scriptHost: sc ? new URL(sc.url).hostname : '', serviceEmail: method === 'script' ? this.google.serviceEmail() : this.client.serviceEmail(), enabled: c.enabled, spreadsheetId: c.spreadsheetId, last: this.last, tabPattern: tabTitle(12, 2026).replace('12', '{tháng}').replace('26', '{yy}') };
  }

  /** Kết nối Google trực tiếp (OAuth / tài khoản dịch vụ) để làm việc với một sheet khác. Apps Script chỉ gắn với sheet LLV nên không dùng được. */
  async directClient(): Promise<SheetsApi> {
    await this.useCreds();
    if (this.client === this.script) throw new BadRequestException('Sheet này cần kết nối bằng tài khoản Google (không dùng được Apps Script).');
    if (!this.client.configured()) throw new BadRequestException('Chưa kết nối Google (Cài đặt → Cấu hình sân thô).');
    return this.client;
  }

  /** Kiểm tra kết nối: đọc được sheet và có những tab nào. */
  async check() {
    const c = await this.config(); await this.useCreds();
    if (!this.client.configured()) throw new BadRequestException('Chưa cấu hình cách ghi Google Sheet (địa chỉ Apps Script hoặc khóa tài khoản dịch vụ Google).');
    if (!c.spreadsheetId) throw new BadRequestException('Chưa nhập ID Google Sheet.');
    try { const tabs = await this.client.tabs(c.spreadsheetId); const now = nowVN().date, need = [tabTitle(+now.slice(5, 7), +now.slice(0, 4))]; return { ok: true, tabs: tabs.map((t) => t.title), needTabs: need, hasCurrentTab: tabs.some((t) => t.title === need[0]) }; }
    catch (e: any) { throw new BadRequestException(String(e?.message ?? e)); }
  }

  /** Các dòng sân thô cần có trên sheet (mỗi học viên của mỗi buổi một dòng). */
  async desired(from: string, to: string): Promise<DesiredLine[]> {
    const booked = (await this.prisma.request.findMany({ where: { requestType: 'booking', status: 'approved', dateFrom: { gte: dateToDb(addDays(from, -90)) }, makeupSessionId: { not: null } }, select: { makeupSessionId: true } })).map((r) => r.makeupSessionId!);
    const ss = await this.prisma.session.findMany({ where: { type: 'Thực hành', teacherId: { not: null }, date: { gte: dateToDb(from), lte: dateToDb(to) }, OR: [{ category: 'san_tho' }, { category: { in: ['sa_hinh', 'duong_truong'] }, OR: [{ requestId: { not: null } }, { id: { in: booked } }] }] }, orderBy: [{ date: 'asc' }, { startTime: 'asc' }, { id: 'asc' }], include: { teacher: { select: { id: true, fullName: true } }, vehicle: { select: { plateNumber: true } }, participants: { select: { studentId: true, kind: true } }, datRides: { where: { status: 'da_xep' }, select: { studentId: true, gioDon: true, point: { select: { name: true } } } } } });
    const rcfg = await ruocCfg(this.prisma), ids = [...new Set(ss.flatMap((s) => [...(s.studentId ? [s.studentId] : []), ...s.participants.filter((p) => p.kind === 'participant').map((p) => p.studentId)]))];
    const st = new Map((await this.prisma.student.findMany({ where: { id: { in: ids } }, select: { ...NOI_O_SELECT, fullName: true, dob: true, phone: true, licenseClass: true, pickupSpot: true, pickupLat: true, pickupLng: true, class: { select: { name: true } } } })).map((x) => [x.id, x]));
    const out: DesiredLine[] = [];
    for (const s of ss) {
      const members = [...new Set([...(s.studentId ? [s.studentId] : []), ...s.participants.filter((p) => p.kind === 'participant').map((p) => p.studentId)])];
      for (const sid of members) {
        const x = st.get(sid); if (!x || !s.teacher) continue;
        const dat = s.category === 'duong_truong', ride = s.datRides.find((r) => r.studentId === sid);
        const note = dat ? ghiChuHocVien({ ten: x.fullName, sdt: x.phone, tinh: noiOCua(x, rcfg).tinh, diaChi: x.address, don: ride?.point ? `${ride.point.name} ${ride.gioDon ?? ''}` : noPickup(x.data) ? 'học viên tự đi' : viTriDonText(x) }) : undefined;
        out.push({ ...(note ? { note } : {}), id: `${s.id}:${sid}`, date: dbToDate(s.date), period: periodOf(s.startTime), teacherId: s.teacher.id, teacher: s.teacher.fullName, text: lineText({ start: s.startTime, end: s.endTime, name: x.fullName, dob: x.dob ? dbToDate(x.dob) : '', klass: x.class?.name || x.licenseClass || '', phone: x.phone ?? '', vehicle: s.vehicle?.plateNumber ?? '', category: s.category ?? undefined, destination: dat ? tinhOf(s.destination, rcfg) : undefined }) });
      }
    }
    return out;
  }

  // ---- Nhập lịch nghỉ từ chữ "NGHỈ" trên sheet ----
  private leaveBusy = false;
  /** Đọc các ô NGHỈ trên sheet (từ hôm nay tới +60 ngày) → khung nghỉ của từng thầy, kèm trạng thái và các buổi ĐÃ XẾP trùng (chỉ báo để người sắp lịch tự liên hệ và chỉnh, hệ thống KHÔNG tự đổi hay hủy). */
  private async collectLeaves(): Promise<{ items: LeaveItem[]; unmatched: string[] }> {
    const c = await this.config(); await this.useCreds();
    if (!this.client.configured()) throw new BadRequestException('Chưa cấu hình cách ghi Google Sheet (khóa Google, Apps Script hoặc OAuth2).');
    if (!c.spreadsheetId) throw new BadRequestException('Chưa nhập ID Google Sheet.');
    const today = nowVN().date, to = addDays(today, WINDOW_AHEAD), found: LeaveFound[] = [], months: { y: number; m: number }[] = [];
    for (let d = today; d <= to; d = addDays(d, 1)) { const y = +d.slice(0, 4), m = +d.slice(5, 7); if (!months.some((x) => x.y === y && x.m === m)) months.push({ y, m }); }
    try {
      const tabs = await this.client.tabs(c.spreadsheetId);
      for (const { y, m } of months) { const title = tabTitle(m, y), tab = tabs.find((t) => t.title === title); if (!tab) continue; found.push(...findLeaves(await this.client.values(c.spreadsheetId, title), tab.merges, y, m).filter((x) => x.date >= today && x.date <= to)); }
    } catch (e: any) { throw new BadRequestException(String(e?.message ?? e)); }
    const staff = await this.prisma.staff.findMany({ where: { AND: [TEACHER_STAFF] }, select: { id: true, fullName: true } }), byName = new Map<string, number>();
    for (const s of staff) { const k = normName(s.fullName); if (!byName.has(k)) byName.set(k, s.id); }
    const ids = [...new Set(found.map((f) => byName.get(normName(f.teacher))).filter((x): x is number => x !== undefined))];
    const slots = ids.length ? await this.prisma.teacherSlot.findMany({ where: { teacherId: { in: ids }, slotType: 'unavailable', status: 'approved', dateTo: { gte: dateToDb(today) } } }) : [];
    const sess = ids.length ? await this.prisma.session.findMany({ where: { teacherId: { in: ids }, date: { gte: dateToDb(today), lte: dateToDb(to) }, attendance: { none: {} } }, orderBy: [{ date: 'asc' }, { startTime: 'asc' }], include: { class: { select: { name: true } }, student: { select: { fullName: true } } } }) : [];
    const covered = (tid: number, f: LeaveFound) => slots.some((s) => s.teacherId === tid && dbToDate(s.dateFrom) <= f.date && dbToDate(s.dateTo) >= f.date && (!s.weekdays || s.weekdays.split(',').map(Number).includes(weekdayOf(f.date))) && f.periods.every((p) => coversBlock(s.timeFrom, s.timeTo, p)));
    const unmatched = new Set<string>(), seen = new Set<string>(), items: LeaveItem[] = [];
    for (const f of found) {
      const tid = byName.get(normName(f.teacher)) ?? null, key = `${tid ?? f.teacher}|${f.date}|${f.from}|${f.to}`; if (seen.has(key)) continue; seen.add(key);
      if (tid === null) { unmatched.add(f.teacher); items.push({ teacher: f.teacher, teacherId: null, date: f.date, from: f.from, to: f.to, state: 'khong_khop', conflicts: [] }); continue; }
      items.push({ teacher: f.teacher, teacherId: tid, date: f.date, from: f.from, to: f.to, state: covered(tid, f) ? 'da_co' : 'moi',
        conflicts: sess.filter((s) => s.teacherId === tid && dbToDate(s.date) === f.date && overlaps(toMinutes(f.from), toMinutes(f.to), toMinutes(s.startTime), toMinutes(s.endTime))).map((s) => ({ id: s.id, time: `${s.startTime}–${s.endTime}`, what: s.class?.name || s.student?.fullName || s.type })) });
    }
    return { items, unmatched: [...unmatched] };
  }
  private leaveSummary(items: LeaveItem[]) { return { moi: items.filter((i) => i.state === 'moi').length, da_co: items.filter((i) => i.state === 'da_co').length, khong_khop: items.filter((i) => i.state === 'khong_khop').length, trung_buoi: items.filter((i) => i.state === 'moi').reduce((n, i) => n + i.conflicts.length, 0) }; }
  async leavePreview() { const { items, unmatched } = await this.collectLeaves(); return { items, unmatched, summary: this.leaveSummary(items) }; }
  /** Tạo khung nghỉ ĐÃ DUYỆT cho các ô NGHỈ mới (không trùng khung nghỉ đã có). Không gửi thông báo cho ai; buổi đã xếp trùng chỉ được liệt kê để tự liên hệ và chỉnh. */
  async leaveImport(u: AuthUser) {
    if (this.leaveBusy) throw new BadRequestException('Đang có một lượt nhập lịch nghỉ khác, thử lại sau ít giây.');
    this.leaveBusy = true;
    try {
      const { items, unmatched } = await this.collectLeaves(), todo = items.filter((i) => i.state === 'moi' && i.teacherId !== null);
      if (todo.length) await this.prisma.teacherSlot.createMany({ data: todo.map((i) => ({ teacherId: i.teacherId as number, slotType: 'unavailable', dateFrom: dateToDb(i.date), dateTo: dateToDb(i.date), timeFrom: i.from, timeTo: i.to, weekdays: null, status: 'approved', reason: LEAVE_REASON, createdBy: u.entityId, reviewedBy: u.entityId })) });
      await this.audit.log(u, 'create', 'xin-nghi', 0, `Nhập ${todo.length} lịch nghỉ từ Google Sheet`).catch(() => undefined);
      const after = items.map((i) => (todo.includes(i) ? { ...i, state: 'da_co' as const } : i));
      return { created: todo.length, items: after, createdItems: todo, unmatched, summary: { ...this.leaveSummary(after), tao_moi: todo.length, trung_buoi: todo.reduce((n, i) => n + i.conflicts.length, 0) } };
    } finally { this.leaveBusy = false; }
  }

  // ---- Hai chiều NGHỈ + "bận" theo Sheet ----
  private async loadBusy() { try { const v = await this.settings.get<BusyItem[]>(BUSY_KEY, null); if (Array.isArray(v)) { setSheetBusy(v); this.busyJson = JSON.stringify(v); } } catch { /* không có thì thôi */ } }
  /** Lưu danh sách thầy bận (chỉ ghi vào cơ sở dữ liệu khi có thay đổi) và nạp vào bộ nhớ cho việc tự xếp. */
  private async saveBusy(items: BusyItem[]) {
    const json = JSON.stringify(items); setSheetBusy(items);
    if (json !== this.busyJson) { await this.settings.set(null, BUSY_KEY, items); this.busyJson = json; }
  }
  /** Danh sách thầy đang bận theo Sheet (lần quét gần nhất) để quản trị xem. */
  async busyList() { return { items: (await this.settings.get<BusyItem[]>(BUSY_KEY, null)) ?? [] }; }

  /** Khung nghỉ nhập TRONG HỆ THỐNG (đã duyệt, không phải loại nhập từ Sheet), tách theo ngày trong cửa sổ [today, to]: để ghi NGHỈ lên Sheet. */
  private async systemLeaves(today: string, to: string): Promise<SysLeave[]> {
    const rows = await this.prisma.teacherSlot.findMany({ where: { slotType: 'unavailable', status: 'approved', OR: [{ reason: null }, { reason: { not: LEAVE_REASON } }], dateTo: { gte: dateToDb(today) }, dateFrom: { lte: dateToDb(to) } }, include: { teacher: { select: { fullName: true } } } });
    const out: SysLeave[] = [];
    for (const s of rows) {
      const days = s.weekdays ? s.weekdays.split(',').map(Number) : [], lo = dbToDate(s.dateFrom) > today ? dbToDate(s.dateFrom) : today, hi = dbToDate(s.dateTo) < to ? dbToDate(s.dateTo) : to;
      for (let d = lo; d <= hi; d = addDays(d, 1)) if (!days.length || days.includes(weekdayOf(d))) out.push({ teacherId: s.teacherId, teacher: s.teacher.fullName, date: d, from: s.timeFrom, to: s.timeTo });
    }
    return out;
  }
  private leaveSig(l: SysLeave[]) { return createHash('md5').update(l.map((x) => `${x.teacherId}|${x.date}|${x.from}|${x.to}`).sort().join(';')).digest('hex'); }

  /**
   * Chữ NGHỈ trên Sheet → khung nghỉ trong hệ thống, tự động mỗi lần quét: tạo khung đã duyệt (gắn nhãn LEAVE_REASON) cho ô NGHỈ mới; gỡ khung do chính hệ thống tạo khi ô NGHỈ đã mất.
   * Không bao giờ đụng khung nghỉ do người khác nhập; không gửi thông báo cho thầy/học viên; buổi đã xếp trùng chỉ được báo cho người sắp lịch và quản trị (không tự đổi, không tự hủy).
   * An toàn: chỉ xét tab nhận ra được cấu trúc và thầy có cột trên tab; gỡ hàng loạt (nhiều và quá nửa) chỉ làm khi lần quét kế tiếp vẫn thấy y như vậy.
   */
  private async reconcileLeaves(an: { y: number; m: number; res: TabAnalysis }[], staff: { id: number; fullName: string }[], today: string, to: string) {
    const out = { added: 0, removed: 0, warnings: [] as string[] }, rec = an.filter((x) => x.res.recognized);
    if (!rec.length) return out;
    const byName = new Map<string, number>(), nameOf = new Map<number, string>(); for (const t of staff) { const k = normName(t.fullName); if (!byName.has(k)) byName.set(k, t.id); nameOf.set(t.id, k); }
    const pre = (x: { y: number; m: number }) => `${x.y}-${String(x.m).padStart(2, '0')}-`, recPrefix = new Set(rec.map(pre)), headers = new Set(rec.flatMap((x) => x.res.teachers.map((n) => pre(x) + n)));
    const want = new Map<string, { tid: number; teacher: string; date: string; from: string; to: string; periods: LeaveFound['periods'] }>(), unmatched = new Set<string>();
    for (const x of rec) for (const l of x.res.leaves) {
      if (l.date < today || l.date > to) continue;
      const tid = byName.get(normName(l.teacher)); if (tid === undefined) { unmatched.add(l.teacher); continue; }
      want.set(`${tid}|${l.date}|${l.from}|${l.to}`, { tid, teacher: l.teacher, date: l.date, from: l.from, to: l.to, periods: l.periods });
    }
    if (unmatched.size) out.warnings.push(`Tên cột trên Sheet không khớp thầy nào trong hệ thống (không nhập lịch nghỉ): ${[...unmatched].join(', ')}.`);
    const tagged = await this.prisma.teacherSlot.findMany({ where: { reason: LEAVE_REASON, slotType: 'unavailable', dateTo: { gte: dateToDb(today) } } });
    const slotKey = (x: { teacherId: number; dateFrom: Date; timeFrom: string; timeTo: string }) => `${x.teacherId}|${dbToDate(x.dateFrom)}|${x.timeFrom}|${x.timeTo}`;
    const inWin = tagged.filter((x) => dbToDate(x.dateFrom) === dbToDate(x.dateTo) && dbToDate(x.dateFrom) >= today && dbToDate(x.dateFrom) <= to);
    let gone = inWin.filter((x) => { const d = dbToDate(x.dateFrom); return recPrefix.has(d.slice(0, 8)) && headers.has(d.slice(0, 8) + (nameOf.get(x.teacherId) ?? '\u0000')) && !want.has(slotKey(x)); });
    if (gone.length > 10 && gone.length > inWin.length / 2) {   // gỡ hàng loạt bất thường: có thể do lỗi đọc Sheet → chờ lần quét sau xác nhận
      const sig = gone.map((x) => x.id).sort((p, q) => p - q).join(',');
      if (this.pendingRemoval !== sig) { this.pendingRemoval = sig; out.warnings.push(`Có ${gone.length}/${inWin.length} lịch nghỉ nhập từ Sheet sắp bị gỡ cùng lúc. Để an toàn, chỉ gỡ nếu lần quét kế tiếp vẫn thấy như vậy.`); gone = []; } else this.pendingRemoval = '';
    } else this.pendingRemoval = '';
    if (gone.length) { await this.prisma.teacherSlot.deleteMany({ where: { id: { in: gone.map((x) => x.id) } } }); out.removed = gone.length; }
    const goneIds = new Set(gone.map((x) => x.id)), tids = [...new Set([...want.values()].map((w) => w.tid))];
    const have = tids.length ? (await this.prisma.teacherSlot.findMany({ where: { teacherId: { in: tids }, slotType: 'unavailable', status: 'approved', dateTo: { gte: dateToDb(today) } } })).filter((x) => !goneIds.has(x.id)) : [];
    const covered = (w: { tid: number; date: string; periods: LeaveFound['periods'] }) => have.some((x) => x.teacherId === w.tid && dbToDate(x.dateFrom) <= w.date && dbToDate(x.dateTo) >= w.date && (!x.weekdays || x.weekdays.split(',').map(Number).includes(weekdayOf(w.date))) && w.periods.every((p) => coversBlock(x.timeFrom, x.timeTo, p)));
    const todo = [...want.values()].filter((w) => !covered(w));
    if (todo.length) {
      const sess = await this.prisma.session.findMany({ where: { teacherId: { in: [...new Set(todo.map((w) => w.tid))] }, date: { gte: dateToDb(today), lte: dateToDb(to) }, attendance: { none: {} } }, orderBy: [{ date: 'asc' }, { startTime: 'asc' }], include: { class: { select: { name: true } }, student: { select: { fullName: true } } } });
      for (const w of todo) {
        const slot = await this.prisma.teacherSlot.create({ data: { teacherId: w.tid, slotType: 'unavailable', dateFrom: dateToDb(w.date), dateTo: dateToDb(w.date), timeFrom: w.from, timeTo: w.to, weekdays: null, status: 'approved', reason: LEAVE_REASON } });
        out.added++;
        const clash = sess.filter((x) => x.teacherId === w.tid && dbToDate(x.date) === w.date && overlaps(toMinutes(w.from), toMinutes(w.to), toMinutes(x.startTime), toMinutes(x.endTime)));
        if (clash.length) await this.tellClash(slot.id, w.teacher, w.date, clash.map((x) => `${x.startTime}–${x.endTime} ${x.class?.name || x.student?.fullName || x.type} (buổi #${x.id})`));
      }
    }
    if (out.added || out.removed) await this.audit.log(null, 'update', 'xin-nghi', 0, `Tự động từ Google Sheet: thêm ${out.added}, gỡ ${out.removed} lịch nghỉ`).catch(() => undefined);
    return out;
  }
  /** Báo người sắp lịch và quản trị (trong hệ thống) khi lịch nghỉ nhập từ Sheet trùng buổi ĐÃ xếp. Không báo thầy hay học viên. */
  private async tellClash(slotId: number, teacher: string, date: string, items: string[]) {
    try {
      const title = 'Thầy nghỉ theo Google Sheet, có buổi đã xếp trùng', msg = `${teacher} nghỉ ngày ${date.split('-').reverse().join('/')} (ghi trên Google Sheet) trùng ${items.length} buổi đã xếp: ${items.join('; ')}. Cần liên hệ và chỉnh lịch.`;
      const sl = await this.prisma.staff.findMany({ where: { role: 'sap_lich', workStatus: { not: 'Ngừng công tác' } }, select: { id: true } });
      for (const x of sl) await this.notify.send('sap_lich', x.id, 'leave', title, msg, `sheet-leave-${slotId}-sl${x.id}`);
      await this.notify.send('admin', 0, 'leave', title, msg, `sheet-leave-${slotId}-admin`);
    } catch { /* thông báo lỗi không làm hỏng đồng bộ */ }
  }

  async run(trigger = 'thủ công', dryRun = false): Promise<SheetStatus> {
    const base: SheetStatus = { at: new Date().toISOString(), trigger, ok: true, written: 0, removed: 0, merged: 0, unmerged: 0, marked: 0, noted: 0, leaveAdded: 0, leaveRemoved: 0, busy: 0, conflicts: [], error: '', skipped: '', ...(dryRun ? { dryRun: true, preview: [] } : {}) };
    if (this.running) return { ...base, skipped: 'Đang có một lượt đồng bộ khác đang chạy.' };
    this.running = true;
    try {
      const c = await this.config(); await this.useCreds();
      if (!dryRun && !c.enabled) { setSheetBusy([]); return (this.last = { ...base, skipped: 'Đồng bộ đang tắt.' }); }
      if (!c.spreadsheetId || !this.client.configured()) { if (!dryRun) setSheetBusy([]); return (this.last = { ...base, skipped: 'Chưa cấu hình đủ (khóa Google hoặc ID sheet).' }); }
      const today = nowVN().date, from = addDays(today, -WINDOW_BACK), to = addDays(today, WINDOW_AHEAD);
      let state = await this.state();
      const before = JSON.stringify(state), desired = await this.desired(from, to);
      const sysLeaves = c.autoLeave ? await this.systemLeaves(today, to) : [], markSig = this.leaveSig(sysLeaves), noteSig = createHash('md5').update(desired.filter((d) => d.note).map((d) => `${d.id}|${d.note}`).sort().join(';')).digest('hex');
      if (trigger === 'có thay đổi' && sameDesired(desired, state, from, to) && state.noteSig === noteSig && (!c.autoLeave || state.markSig === markSig)) return { ...base, skipped: 'Không có thay đổi sân thô.' };   // thay đổi không liên quan sân thô/lịch nghỉ: không gọi Google, không đổi "lần chạy gần nhất"
      const staff = await this.prisma.staff.findMany({ where: { AND: [TEACHER_STAFF] }, select: { id: true, fullName: true } }), byName = new Map<string, number>(); for (const t of staff) { const k = normName(t.fullName); if (!byName.has(k)) byName.set(k, t.id); }
      const mine = new Set<string>([...desired.map((d) => d.text), ...Object.values(state.entries).flatMap((v) => v.map((e) => e.text))]);
      const tabs = await this.client.tabs(c.spreadsheetId), layoutOk = c.autoMerge && typeof this.client.layout === 'function';   // client giả/không hỗ trợ thì không tự gộp/tách ô
      const months: { y: number; m: number }[] = [];
      for (let d = from; d <= to; d = addDays(d, 1)) { const y = +d.slice(0, 4), m = +d.slice(5, 7); if (!months.some((x) => x.y === y && x.m === m)) months.push({ y, m }); }
      const analyses: { y: number; m: number; res: TabAnalysis }[] = [], busyItems: BusyItem[] = [];
      let marks = state.marks ?? {}, notes: Record<string, NoteState> = state.notes ?? {}, notesOff = false;
      for (const { y, m } of months) {
        const title = tabTitle(m, y), tab = tabs.find((t) => t.title === title), prefix = `${y}-${String(m).padStart(2, '0')}-`;
        if (!tab) { if (desired.some((d) => d.date.startsWith(prefix))) base.conflicts.push(`Chưa có tab "${title}" trên sheet: các buổi sân thô tháng ${m}/${y} chưa được ghi.`); continue; }
        const grid = await this.client.values(c.spreadsheetId, title), g0 = layoutOk ? grid.map((r) => [...r]) : grid, m0 = layoutOk ? tab.merges.map((x) => ({ ...x })) : tab.merges;
        let plan = planTab({ year: y, month: m, grid, merges: tab.merges, desired, state, from, to, layout: layoutOk }), usedGrid = grid, usedMerges = tab.merges;
        if (layoutOk && (plan.layout.merge.length || plan.layout.unmerge.length) && this.client.probeLayout && !(await this.client.probeLayout(c.spreadsheetId, tab))) {   // Apps Script bản cũ: ghi bình thường, không gộp/tách, báo để dán mã mới
          base.conflicts.push('Apps Script đang dùng là bản cũ, chưa hỗ trợ gộp/tách ô: hãy dán lại mã mới (Cài đặt → Cách ghi → Apps Script) và triển khai phiên bản mới. Tạm thời ghi mà không gộp/tách ô.');
          plan = planTab({ year: y, month: m, grid: g0, merges: m0, desired, state, from, to, layout: false }); usedGrid = g0; usedMerges = m0;
        }
        const mp: MarkPlan | null = c.autoLeave ? planLeaveMarks({ year: y, month: m, grid: usedGrid, merges: usedMerges, leaves: sysLeaves, prev: marks, from: today, to }) : null;   // khung nghỉ trong hệ thống → chữ NGHỈ trên Sheet (chỉ vào ô trống)
        const edits = [...plan.edits, ...(mp?.edits ?? [])], rng = (r: Merge) => `${colLetters(r.c1)}${r.r1 + 1}:${colLetters(r.c2 - 1)}${r.r2}`;
        if (dryRun) { for (const r of plan.layout.unmerge) base.preview!.push(`${title} · tách ô ${rng(r)}`); for (const r of plan.layout.merge) base.preview!.push(`${title} · gộp ô ${rng(r)} (các buổi liên tục của một thầy)`); for (const e of edits.slice(0, 40)) base.preview!.push(`${title} · ô ${a1(title, e.row, e.col).split('!')[1]}: ${e.value === 'NGHỈ' ? 'ghi NGHỈ (khung nghỉ trong hệ thống)' : e.value === '' ? 'gỡ NGHỈ' : e.value.split('\n').filter((l) => /sân thô/i.test(l)).slice(-3).join(' ⏎ ')}`); }
        else {   // tách trước → ghi chữ → gộp sau (gộp sau cùng để không mất chữ ở ô chính)
          if (plan.layout.unmerge.length) await this.client.layout!(c.spreadsheetId, tab, 'unmerge', plan.layout.unmerge);
          if (edits.length) await this.client.write(c.spreadsheetId, title, edits);
          if (plan.layout.merge.length) await this.client.layout!(c.spreadsheetId, tab, 'merge', plan.layout.merge);
        }
        if (this.client.notes && this.client.writeNotes) {   // ghi chú ô buổi DAT: SĐT, tỉnh, địa chỉ, chỗ đón (đọc lại ghi chú đang có trước khi ghi; của người khác thì không đụng)
          const t0 = { year: y, month: m, grid: usedGrid, merges: usedMerges, from, to }, want = wantNotes({ ...t0, desired, entries: plan.state.entries });
          if (want && (notesChanged({ ...t0, want, prev: notes }) || (trigger === 'bấm tay' && want.size))) {
            const current = await this.client.notes(c.spreadsheetId, title);
            if (!current) { notesOff = true; base.conflicts.push('Apps Script đang dùng là bản cũ, chưa hỗ trợ ghi chú ô: hãy dán lại mã mới (Cài đặt → Cách ghi → Apps Script) và triển khai phiên bản mới. Tạm thời chưa ghi SĐT, tỉnh, chỗ đón vào ghi chú.'); }
            else {
              const np = planNotes({ ...t0, want, prev: notes, current });
              if (dryRun) for (const e of np.edits.slice(0, 40)) base.preview!.push(`${title} · ghi chú ô ${a1(title, e.row, e.col).split('!')[1]}: ${e.note ? e.note.replace(/\n+/g, ' ⏎ ') : 'gỡ ghi chú'}`);
              else await this.client.writeNotes(c.spreadsheetId, tab, np.edits);
              notes = np.notes; base.noted! += np.edits.length; base.conflicts.push(...np.conflicts);
            }
          }
        }
        base.merged! += plan.layout.merge.length; base.unmerged! += plan.layout.unmerge.length; base.marked! += (mp?.written ?? 0) + (mp?.cleared ?? 0);
        marks = mp?.marks ?? marks; state = { ...plan.state, marks, notes, ...(notesOff ? {} : { noteSig }), ...(c.autoLeave ? { markSig } : state.markSig ? { markSig: state.markSig } : {}) };
        base.written += plan.written; base.removed += plan.removed; base.conflicts.push(...plan.conflicts, ...(mp?.conflicts ?? []));
        const res = analyzeTab(usedGrid, usedMerges, y, m, mine); analyses.push({ y, m, res });
        if (res.recognized && c.readBusy) for (const b of res.busy) { const tid = byName.get(normName(b.teacher)); if (tid !== undefined && b.date >= today && b.date <= to) busyItems.push({ teacherId: tid, teacher: b.teacher, date: b.date, from: b.from, to: b.to, text: b.text }); }
      }
      if (!dryRun && JSON.stringify(state) !== before) await this.settings.set(null, STATE_KEY, state);
      if (!dryRun && c.autoLeave) { const r = await this.reconcileLeaves(analyses, staff, today, to); base.leaveAdded = r.added; base.leaveRemoved = r.removed; base.conflicts.push(...r.warnings); }
      if (!dryRun && c.detectChanges) { base.pending = (await this.changes.detect({ analyses, entries: state.entries, today, to, staff })).pending; }   // chỉ đọc + ghi danh sách chờ duyệt, không đổi buổi nào
      base.busy = c.readBusy ? busyItems.length : 0;
      if (!dryRun) await this.saveBusy(c.readBusy ? busyItems : []);
      base.conflicts = [...new Set(base.conflicts)];
      if (dryRun) return base;   // xem trước: không ghi sheet, không lưu trạng thái, không đổi "lần chạy gần nhất"
      if (base.written || base.removed || base.leaveAdded || base.leaveRemoved || base.marked || base.noted) this.log.log(`Đồng bộ sheet (${trigger}): ghi ${base.written}, xóa ${base.removed}, NGHỈ lên sheet ${base.marked}, ghi chú ${base.noted}, nghỉ từ sheet +${base.leaveAdded}/-${base.leaveRemoved}, bận ${base.busy}, cảnh báo ${base.conflicts.length}`);
      return (this.last = base);
    } catch (e: any) {
      this.log.warn(`Đồng bộ sheet lỗi: ${e?.message ?? e}`);
      return (this.last = { ...base, ok: false, error: String(e?.message ?? e) });
    } finally { this.running = false; this.afterRun(); }
  }
}

@Controller('sheet-sync')
export class SheetSyncController {
  constructor(private s: SheetSyncService) {}
  @AdminOnly() @Get() status() { return this.s.status(); }
  @AdminOnly() @Put() save(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.setConfig(u, b ?? {}); }
  @AdminOnly() @Put('credentials') saveCred(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.saveCredentials(u, b?.json); }
  @AdminOnly() @Post('credentials/remove') removeCred(@CurrentUser() u: AuthUser) { return this.s.removeCredentials(u); }
  @AdminOnly() @Put('oauth/app') saveOauthApp(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.saveOauthApp(u, b ?? {}); }
  @AdminOnly() @Post('oauth/start') oauthStart(@CurrentUser() u: AuthUser) { return this.s.oauthStart(u); }
  @Public() @Get('oauth/callback') @Redirect() async oauthCallback(@Query() q: { code?: string; state?: string; error?: string }) { return { url: await this.s.oauthCallback(q ?? {}), statusCode: 302 }; }
  @AdminOnly() @Post('oauth/disconnect') oauthDisconnect(@CurrentUser() u: AuthUser) { return this.s.oauthDisconnect(u); }
  @AdminOnly() @Post('oauth/remove') oauthRemove(@CurrentUser() u: AuthUser) { return this.s.oauthRemoveApp(u); }
  @AdminOnly() @Put('method') setMethod(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.setMethod(u, b?.method); }
  @AdminOnly() @Put('script') saveScript(@CurrentUser() u: AuthUser, @Body() b: any) { return this.s.saveScript(u, b ?? {}); }
  @AdminOnly() @Post('script/remove') removeScript(@CurrentUser() u: AuthUser) { return this.s.removeScript(u); }
  @AdminOnly() @Post('test') test() { return this.s.check(); }
  @AdminOnly() @Post('preview') preview() { return this.s.run('xem trước', true); }
  @AdminOnly() @Get('busy') busy() { return this.s.busyList(); }
  @AdminOnly() @Post('leaves/preview') leavePreview() { return this.s.leavePreview(); }
  @AdminOnly() @Post('leaves/import') leaveImport(@CurrentUser() u: AuthUser) { return this.s.leaveImport(u); }
  @AdminOnly() @Post('run') run() { return this.s.run('bấm tay'); }
}
