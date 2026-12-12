import { BadRequestException, Controller, Get, Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown, Post, Put, Body, Query, Redirect } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../common/settings.service';
import { AdminOnly, Public } from '../auth/decorators';
import { jwtSecret } from '../auth/auth.service';
import { AuthUser } from '../auth/access';
import { CurrentUser } from '../auth/decorators';
import { addDays, dateToDb, dbToDate, nowVN, overlaps, toMinutes, weekdayOf } from '../common/time';
import { DesiredLine, LeaveFound, Merge, SyncState, a1, colLetters, findLeaves, lineText, normName, periodOf, planTab, sameDesired } from '../common/sheet-plan';
import { TEACHER_STAFF } from '../common/teacher-staff';
import { onSheetKick } from '../common/sheet-kick';
import { createSign } from 'crypto';
import { GoogleSheetsClient, SheetsApi, envCredentials } from './google-sheets.client';
import { openSecret, sealSecret } from '../common/secret-box';
import { AppsScriptClient, ScriptCfg, scriptSecretError, scriptUrlError } from './apps-script.client';
import { AuditService } from '../common/audit.service';
import { OAuthApp, OAuthSheetsClient, OAuthToken, exchangeOAuthCode, oauthAuthUrl, oauthClientIdError, oauthClientSecretError, oauthRedirectUri, revokeOAuthToken, signOAuthState, verifyOAuthState } from './oauth-sheets.client';

const CFG_KEY = 'sheet_sync', STATE_KEY = 'sheet_sync_state', CRED_KEY = 'sheet_sync_cred', SCRIPT_KEY = 'sheet_sync_script', OAUTH_APP_KEY = 'sheet_sync_oauth_app', OAUTH_TOKEN_KEY = 'sheet_sync_oauth_token';
type Method = 'google' | 'script' | 'oauth';
export const LEAVE_REASON = 'NGHỈ (nhập từ Google Sheet LLV)';
export interface LeaveItem { teacher: string; teacherId: number | null; date: string; from: string; to: string; state: 'moi' | 'da_co' | 'khong_khop'; conflicts: { id: number; time: string; what: string }[] }
const WINDOW_BACK = 7, WINDOW_AHEAD = 60, KICK_SETTLE_MS = 300;   // chờ ~0,3 giây để thao tác ghi dữ liệu kịp hoàn tất trước khi đọc lại
export interface SheetStatus { at: string; trigger: string; ok: boolean; written: number; removed: number; conflicts: string[]; error: string; skipped: string; merged?: number; unmerged?: number; dryRun?: boolean; preview?: string[] }
const tabTitle = (m: number, y: number) => String(process.env.SHEETS_TAB_PATTERN || 'LLV T{M}.{YY}').replace('{M}', String(m)).replace('{MM}', String(m).padStart(2, '0')).replace('{YY}', String(y % 100).padStart(2, '0')).replace('{YYYY}', String(y));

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
  constructor(private prisma: PrismaService, private settings: SettingsService, private audit: AuditService) {}

  onApplicationBootstrap() {
    if (process.env.JOBS_DISABLED === '1' || process.env.NODE_ENV === 'test' || process.env.JEST_WORKER_ID) return;
    onSheetKick(() => this.kick());
    void this.config().then((c) => { this.delayMs = c.delayMin * 60_000; }).catch(() => undefined);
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
    const c = ((await this.settings.get<{ enabled?: boolean; spreadsheetId?: string; delayMin?: number; autoMerge?: boolean }>(CFG_KEY, null)) ?? {}) as { enabled?: boolean; spreadsheetId?: string; delayMin?: number; autoMerge?: boolean };
    return { enabled: c.enabled === true, spreadsheetId: String(c.spreadsheetId ?? process.env.SHEETS_SPREADSHEET_ID ?? '').trim(), delayMin: Number.isInteger(c.delayMin) ? (c.delayMin as number) : 0, autoMerge: c.autoMerge !== false };
  }
  async setConfig(u: AuthUser, b: { enabled?: unknown; spreadsheetId?: unknown; delayMin?: unknown; autoMerge?: unknown }) {
    const id = String(b.spreadsheetId ?? '').trim();
    const m = /\/spreadsheets\/d\/([A-Za-z0-9_-]+)/.exec(id), clean = m ? m[1] : id;
    if (clean && !/^[A-Za-z0-9_-]{20,}$/.test(clean)) throw new BadRequestException('ID Google Sheet không hợp lệ (dán đường dẫn hoặc đoạn mã giữa /d/ và /edit).');
    const prev = ((await this.settings.get<{ method?: string; delayMin?: number; autoMerge?: boolean }>(CFG_KEY, null)) ?? {}) as { method?: string; delayMin?: number; autoMerge?: boolean };
    const autoMerge = b.autoMerge === undefined || b.autoMerge === null ? prev.autoMerge !== false : (b.autoMerge === true || b.autoMerge === 'true');   // giữ nguyên cách ghi đã chọn và độ trễ nếu không gửi lên
    let delayMin = Number.isInteger(prev.delayMin) ? (prev.delayMin as number) : 0;
    if (b.delayMin !== undefined && b.delayMin !== null && b.delayMin !== '') { const n = Number(b.delayMin); if (!Number.isInteger(n) || n < 0 || n > 60) throw new BadRequestException('Độ trễ đồng bộ phải là số phút nguyên từ 0 đến 60 (0 = đồng bộ ngay lập tức).'); delayMin = n; }
    await this.settings.set(u, CFG_KEY, { enabled: b.enabled === true || b.enabled === 'true', spreadsheetId: clean, delayMin, autoMerge, ...(prev.method ? { method: prev.method } : {}) });
    this.delayMs = delayMin * 60_000;
    return this.status();
  }
  private async state(): Promise<SyncState> { const s = await this.settings.get<SyncState>(STATE_KEY, null); return s && typeof s === 'object' && s.entries ? s : { entries: {} }; }

  async status() {
    const c = await this.config(), cms = await this.useCreds(), sc = await this.scriptCfg(), app = await this.oauthApp(), tok = await this.oauthTok(), method = await this.methodFor(!!sc, !!(app && tok));
    return { configured: this.client.configured(), method, hasScript: !!sc, hasOauth: !!(app && tok), oauth: { hasApp: !!app, clientId: app?.clientId ?? '', connected: !!(app && tok), email: tok?.email ?? '', redirectUri: oauthRedirectUri(), lastError: this.oauthErr }, delayMin: c.delayMin, autoMerge: c.autoMerge, hasKey: !!cms || !!envCredentials(), keySource: cms ? 'cms' : envCredentials() ? 'env' : '', source: method === 'script' && sc ? 'script' : method === 'oauth' ? 'oauth' : cms ? 'cms' : envCredentials() ? 'env' : '', scriptHost: sc ? new URL(sc.url).hostname : '', serviceEmail: method === 'script' ? this.google.serviceEmail() : this.client.serviceEmail(), enabled: c.enabled, spreadsheetId: c.spreadsheetId, last: this.last, tabPattern: tabTitle(12, 2026).replace('12', '{tháng}').replace('26', '{yy}') };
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
    const ss = await this.prisma.session.findMany({ where: { type: 'Thực hành', category: 'san_tho', teacherId: { not: null }, date: { gte: dateToDb(from), lte: dateToDb(to) } }, orderBy: [{ date: 'asc' }, { startTime: 'asc' }, { id: 'asc' }], include: { teacher: { select: { id: true, fullName: true } }, vehicle: { select: { plateNumber: true } }, participants: { select: { studentId: true, kind: true } } } });
    const ids = [...new Set(ss.flatMap((s) => [...(s.studentId ? [s.studentId] : []), ...s.participants.filter((p) => p.kind === 'participant').map((p) => p.studentId)]))];
    const st = new Map((await this.prisma.student.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true, dob: true, phone: true, licenseClass: true, class: { select: { name: true } } } })).map((x) => [x.id, x]));
    const out: DesiredLine[] = [];
    for (const s of ss) {
      const members = [...new Set([...(s.studentId ? [s.studentId] : []), ...s.participants.filter((p) => p.kind === 'participant').map((p) => p.studentId)])];
      for (const sid of members) {
        const x = st.get(sid); if (!x || !s.teacher) continue;
        out.push({ id: `${s.id}:${sid}`, date: dbToDate(s.date), period: periodOf(s.startTime), teacherId: s.teacher.id, teacher: s.teacher.fullName, text: lineText({ start: s.startTime, end: s.endTime, name: x.fullName, dob: x.dob ? dbToDate(x.dob) : '', klass: x.class?.name || x.licenseClass || '', phone: x.phone ?? '', vehicle: s.vehicle?.plateNumber ?? '' }) });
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
    const slots = ids.length ? await this.prisma.teacherSlot.findMany({ where: { teacherId: { in: ids }, slotType: 'unavailable', status: { in: ['approved', 'pending'] }, dateTo: { gte: dateToDb(today) } } }) : [];
    const sess = ids.length ? await this.prisma.session.findMany({ where: { teacherId: { in: ids }, date: { gte: dateToDb(today), lte: dateToDb(to) }, attendance: { none: {} } }, orderBy: [{ date: 'asc' }, { startTime: 'asc' }], include: { class: { select: { name: true } }, student: { select: { fullName: true } } } }) : [];
    const covered = (tid: number, f: LeaveFound) => slots.some((s) => s.teacherId === tid && dbToDate(s.dateFrom) <= f.date && dbToDate(s.dateTo) >= f.date && (!s.weekdays || s.weekdays.split(',').map(Number).includes(weekdayOf(f.date))) && toMinutes(s.timeFrom) <= toMinutes(f.from) && toMinutes(s.timeTo) >= toMinutes(f.to));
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

  async run(trigger = 'thủ công', dryRun = false): Promise<SheetStatus> {
    const base: SheetStatus = { at: new Date().toISOString(), trigger, ok: true, written: 0, removed: 0, merged: 0, unmerged: 0, conflicts: [], error: '', skipped: '', ...(dryRun ? { dryRun: true, preview: [] } : {}) };
    if (this.running) return { ...base, skipped: 'Đang có một lượt đồng bộ khác đang chạy.' };
    this.running = true;
    try {
      const c = await this.config(); await this.useCreds();
      if (!dryRun && !c.enabled) return (this.last = { ...base, skipped: 'Đồng bộ đang tắt.' });
      if (!c.spreadsheetId || !this.client.configured()) return (this.last = { ...base, skipped: 'Chưa cấu hình đủ (khóa Google hoặc ID sheet).' });
      const today = nowVN().date, from = addDays(today, -WINDOW_BACK), to = addDays(today, WINDOW_AHEAD);
      let state = await this.state();
      const before = JSON.stringify(state), desired = await this.desired(from, to);
      if (trigger === 'có thay đổi' && sameDesired(desired, state, from, to)) return { ...base, skipped: 'Không có thay đổi sân thô.' };   // thay đổi không liên quan sân thô: không gọi Google, không đổi "lần chạy gần nhất"
      const tabs = await this.client.tabs(c.spreadsheetId), layoutOk = c.autoMerge && typeof this.client.layout === 'function';   // client giả/không hỗ trợ thì không tự gộp/tách ô
      const months: { y: number; m: number }[] = [];
      for (let d = from; d <= to; d = addDays(d, 1)) { const y = +d.slice(0, 4), m = +d.slice(5, 7); if (!months.some((x) => x.y === y && x.m === m)) months.push({ y, m }); }
      for (const { y, m } of months) {
        const title = tabTitle(m, y), tab = tabs.find((t) => t.title === title), prefix = `${y}-${String(m).padStart(2, '0')}-`;
        if (!tab) { if (desired.some((d) => d.date.startsWith(prefix))) base.conflicts.push(`Chưa có tab "${title}" trên sheet: các buổi sân thô tháng ${m}/${y} chưa được ghi.`); continue; }
        const grid = await this.client.values(c.spreadsheetId, title), g0 = layoutOk ? grid.map((r) => [...r]) : grid, m0 = layoutOk ? tab.merges.map((x) => ({ ...x })) : tab.merges;
        let plan = planTab({ year: y, month: m, grid, merges: tab.merges, desired, state, from, to, layout: layoutOk });
        if (layoutOk && (plan.layout.merge.length || plan.layout.unmerge.length) && this.client.probeLayout && !(await this.client.probeLayout(c.spreadsheetId, tab))) {   // Apps Script bản cũ: ghi bình thường, không gộp/tách, báo để dán mã mới
          base.conflicts.push('Apps Script đang dùng là bản cũ, chưa hỗ trợ gộp/tách ô: hãy dán lại mã mới (Cài đặt → Cách ghi → Apps Script) và triển khai phiên bản mới. Tạm thời ghi mà không gộp/tách ô.');
          plan = planTab({ year: y, month: m, grid: g0, merges: m0, desired, state, from, to, layout: false });
        }
        const rng = (r: Merge) => `${colLetters(r.c1)}${r.r1 + 1}:${colLetters(r.c2 - 1)}${r.r2}`;
        if (dryRun) { for (const r of plan.layout.unmerge) base.preview!.push(`${title} · tách ô ${rng(r)}`); for (const r of plan.layout.merge) base.preview!.push(`${title} · gộp ô ${rng(r)} (các buổi liên tục của một thầy)`); for (const e of plan.edits.slice(0, 40)) base.preview!.push(`${title} · ô ${a1(title, e.row, e.col).split('!')[1]}: ${e.value.split('\n').filter((l) => /sân thô/i.test(l)).slice(-3).join(' ⏎ ')}`); }
        else {   // tách trước → ghi chữ → gộp sau (gộp sau cùng để không mất chữ ở ô chính)
          if (plan.layout.unmerge.length) await this.client.layout!(c.spreadsheetId, tab, 'unmerge', plan.layout.unmerge);
          if (plan.edits.length) await this.client.write(c.spreadsheetId, title, plan.edits);
          if (plan.layout.merge.length) await this.client.layout!(c.spreadsheetId, tab, 'merge', plan.layout.merge);
        }
        base.merged! += plan.layout.merge.length; base.unmerged! += plan.layout.unmerge.length;
        state = plan.state; base.written += plan.written; base.removed += plan.removed; base.conflicts.push(...plan.conflicts);
      }
      if (!dryRun && JSON.stringify(state) !== before) await this.settings.set(null, STATE_KEY, state);
      base.conflicts = [...new Set(base.conflicts)];
      if (dryRun) return base;   // xem trước: không ghi sheet, không lưu trạng thái, không đổi "lần chạy gần nhất"
      if (base.written || base.removed) this.log.log(`Đồng bộ sheet (${trigger}): ghi ${base.written}, xóa ${base.removed}, cảnh báo ${base.conflicts.length}`);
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
  @AdminOnly() @Post('leaves/preview') leavePreview() { return this.s.leavePreview(); }
  @AdminOnly() @Post('leaves/import') leaveImport(@CurrentUser() u: AuthUser) { return this.s.leaveImport(u); }
  @AdminOnly() @Post('run') run() { return this.s.run('bấm tay'); }
}
