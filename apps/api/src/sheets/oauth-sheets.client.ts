import { createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { GoogleSheetsClient } from './google-sheets.client';

/**
 * Ghi Google Sheet với tư cách MỘT TÀI KHOẢN GOOGLE (OAuth2, quyền "offline"): quản trị bấm "Kết nối tài khoản Google" một lần, hệ thống giữ token làm mới
 * (mã hóa) và tự lấy token truy cập khi cần. Không cần khóa tài khoản dịch vụ. Chỉ xin quyền Google Sheets (và email để hiển thị tài khoản đã kết nối).
 */
export interface OAuthApp { clientId: string; clientSecret: string }
export interface OAuthToken { refreshToken: string; email: string }

export const OAUTH_CALLBACK_PATH = '/api/sheet-sync/oauth/callback';
const SCOPE = 'openid email https://www.googleapis.com/auth/spreadsheets';
const authUrlBase = () => process.env.GOOGLE_OAUTH_AUTH_URL || 'https://accounts.google.com/o/oauth2/v2/auth';
const tokenUrl = () => process.env.GOOGLE_OAUTH_TOKEN_URL || 'https://oauth2.googleapis.com/token';
const revokeUrl = () => process.env.GOOGLE_OAUTH_REVOKE_URL || 'https://oauth2.googleapis.com/revoke';

export const oauthClientIdError = (s: string) => /^[0-9]+-[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(s) ? '' : 'Client ID không đúng. Phải có dạng 123456-abc….apps.googleusercontent.com (lấy ở Google Cloud → Clients).';
export const oauthClientSecretError = (s: string) => /^[\x21-\x7e]{10,200}$/.test(s) ? '' : 'Client secret không hợp lệ (10–200 ký tự, không có khoảng trắng).';

/** Địa chỉ Google sẽ gọi lại sau khi đồng ý: <WEB_ORIGIN>/api/sheet-sync/oauth/callback (phải khai đúng y như vậy ở Google Cloud). Rỗng nếu chưa có WEB_ORIGIN. */
export function oauthRedirectUri(origin = String(process.env.WEB_ORIGIN || '')): string {
  const o = origin.split(',')[0].trim().replace(/\/+$/, '');
  return /^https?:\/\/[^\s/]+$/.test(o) ? o + OAUTH_CALLBACK_PATH : '';
}

/** "state" chống giả mạo: ký HMAC, có hạn 10 phút, chỉ do quản trị đang đăng nhập tạo ra. */
export function signOAuthState(secret: string, uid: number, now = Date.now()): string {
  const body = Buffer.from(JSON.stringify({ u: uid, e: now + 10 * 60_000, n: randomBytes(8).toString('hex') })).toString('base64url');
  return `${body}.${createHmac('sha256', secret).update(body).digest('base64url')}`;
}
export function verifyOAuthState(secret: string, state: string, now = Date.now()): { uid: number } | null {
  const [body, sig] = String(state ?? '').split('.'); if (!body || !sig) return null;
  const want = createHmac('sha256', secret).update(body).digest('base64url');
  if (sig.length !== want.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return null;
  try { const j = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); return typeof j.u === 'number' && typeof j.e === 'number' && j.e > now ? { uid: j.u } : null; } catch { return null; }
}

export function oauthAuthUrl(app: OAuthApp, redirectUri: string, state: string): string {
  const q = new URLSearchParams({ client_id: app.clientId, redirect_uri: redirectUri, response_type: 'code', scope: SCOPE, access_type: 'offline', prompt: 'consent', state });
  return `${authUrlBase()}?${q}`;
}

async function postForm(url: string, body: Record<string, string>): Promise<{ ok: boolean; status: number; j: any }> {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body), signal: AbortSignal.timeout(20_000) });
  return { ok: r.ok, status: r.status, j: await r.json().catch(() => ({})) };
}
const googleError = (j: any) => String(j?.error_description || j?.error || '');

/** Đổi mã Google trả về lấy token làm mới + email tài khoản đã đồng ý. */
export async function exchangeOAuthCode(app: OAuthApp, code: string, redirectUri: string): Promise<OAuthToken> {
  let r; try { r = await postForm(tokenUrl(), { code, client_id: app.clientId, client_secret: app.clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code' }); } catch (e: any) { throw new Error(`Không gọi được Google: ${e?.cause?.code || e?.message || e}`); }
  if (!r.ok) throw new Error(r.j?.error === 'invalid_client' ? 'Client ID hoặc Client secret không đúng.' : r.j?.error === 'redirect_uri_mismatch' ? 'Địa chỉ quay lại không khớp với khai báo ở Google Cloud.' : `Google từ chối: ${googleError(r.j) || r.status}`);
  if (!r.j.refresh_token) throw new Error('Google không trả token làm mới. Hãy gỡ quyền của ứng dụng này trong tài khoản Google (myaccount.google.com → Bảo mật → Truy cập của bên thứ ba) rồi kết nối lại.');
  let email = ''; try { email = String(JSON.parse(Buffer.from(String(r.j.id_token).split('.')[1], 'base64url').toString('utf8')).email ?? ''); } catch { /* không có email vẫn dùng được */ }
  return { refreshToken: String(r.j.refresh_token), email };
}

export async function revokeOAuthToken(refreshToken: string): Promise<void> {
  try { await postForm(revokeUrl(), { token: refreshToken }); } catch { /* thu hồi là cố gắng thêm; lỗi mạng không chặn việc ngắt kết nối */ }
}

export class OAuthSheetsClient extends GoogleSheetsClient {
  private app: OAuthApp | null = null; private rt: OAuthToken | null = null; private at = { v: '', exp: 0 };
  setOAuth(app: OAuthApp | null, rt: OAuthToken | null) { if (app?.clientId !== this.app?.clientId || app?.clientSecret !== this.app?.clientSecret || rt?.refreshToken !== this.rt?.refreshToken) this.at = { v: '', exp: 0 }; this.app = app; this.rt = rt; }
  configured() { return !!(this.app && this.rt); }
  serviceEmail() { return ''; }
  userEmail() { return this.rt?.email ?? ''; }

  protected async token(): Promise<string> {
    if (this.at.v && Date.now() < this.at.exp - 60_000) return this.at.v;
    if (!this.app || !this.rt) throw new Error('Chưa kết nối tài khoản Google (Cài đặt → Cấu hình sân thô → Cách ghi Google Sheet → OAuth2).');
    let r; try { r = await postForm(tokenUrl(), { grant_type: 'refresh_token', refresh_token: this.rt.refreshToken, client_id: this.app.clientId, client_secret: this.app.clientSecret }); } catch (e: any) { throw new Error(`Không gọi được Google: ${e?.cause?.code || e?.message || e}`); }
    if (!r.ok || !r.j.access_token) {
      if (r.j?.error === 'invalid_grant') throw new Error('Google đã thu hồi hoặc làm hết hạn quyền kết nối. Hãy bấm "Kết nối lại tài khoản Google" trong CMS.');
      if (r.j?.error === 'invalid_client') throw new Error('Client ID hoặc Client secret không đúng (hoặc đã bị xóa ở Google Cloud).');
      throw new Error(`Google từ chối làm mới quyền: ${googleError(r.j) || r.status}`);
    }
    this.at = { v: String(r.j.access_token), exp: Date.now() + (Number(r.j.expires_in) || 3600) * 1000 };
    return this.at.v;
  }
}
