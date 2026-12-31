import { createServer, Server } from 'http';
import { OAUTH_CALLBACK_PATH, OAuthSheetsClient, exchangeOAuthCode, oauthAuthUrl, oauthClientIdError, oauthClientSecretError, oauthRedirectUri, signOAuthState, verifyOAuthState } from './oauth-sheets.client';

/** Google giả chạy cục bộ: điểm lấy token, thu hồi, và Sheets API. */
const APP = { clientId: '123456-abc.apps.googleusercontent.com', clientSecret: 'GOCSPX-bi-mat-thu-nghiem' }, RURI = 'https://lich.example.com' + OAUTH_CALLBACK_PATH;
const idToken = (email: string) => `x.${Buffer.from(JSON.stringify({ email })).toString('base64url')}.y`;

describe('OAuth2 ghi Google Sheet', () => {
  let srv: Server, base = '', seen: { path: string; form?: Record<string, string>; auth?: string; json?: any }[] = [], tokenReply: (form: Record<string, string>) => { status: number; body: any }, sheetsStatus = 200;
  const saveEnv = { ...process.env };
  beforeAll(async () => {
    srv = createServer((req, res) => {
      let b = ''; req.on('data', (c) => (b += c));
      req.on('end', () => {
        const rec: { path: string; form?: Record<string, string>; auth?: string; json?: any } = { path: String(req.url), auth: req.headers.authorization };
        if (req.method === 'POST') { if (String(req.headers['content-type']).includes('json')) { try { rec.json = JSON.parse(b); } catch { /* bỏ qua */ } } else rec.form = Object.fromEntries(new URLSearchParams(b)); }
        seen.push(rec);
        const send = (st: number, j: unknown) => { res.writeHead(st, { 'content-type': 'application/json' }); res.end(JSON.stringify(j)); };
        if (req.url === '/token') { const r = tokenReply(rec.form!); return send(r.status, r.body); }
        if (req.url === '/revoke') return send(200, {});
        if (String(req.url).includes(':batchUpdate')) return send(200, {});
        if (String(req.url).startsWith('/sheets/')) {
          if (sheetsStatus !== 200) return send(sheetsStatus, { error: { message: 'x' } });
          if (String(req.url).includes('gridProperties')) return send(200, { sheets: [{ properties: { sheetId: 1, gridProperties: { columnCount: 5 } } }, { properties: { sheetId: 777, gridProperties: { columnCount: 47 } } }] });
          if (String(req.url).includes('/values/')) return send(200, { values: [['', 'Buổi', 'Thầy A', '', ''], ['', 'Sáng', 'x'], [], []] });
          return send(200, { sheets: [{ properties: { sheetId: 777, title: 'LLV T12.26' }, merges: [{ startRowIndex: 1, startColumnIndex: 2, endRowIndex: 3, endColumnIndex: 4 }] }] });
        }
        send(404, {});
      });
    });
    await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', () => ok()));
    base = `http://127.0.0.1:${(srv.address() as any).port}`;
    process.env.GOOGLE_OAUTH_TOKEN_URL = `${base}/token`; process.env.GOOGLE_OAUTH_REVOKE_URL = `${base}/revoke`; process.env.SHEETS_API_BASE = `${base}/sheets`;
  });
  afterAll(async () => { process.env = saveEnv; await new Promise<void>((r) => srv.close(() => r())); });
  beforeEach(() => { seen = []; sheetsStatus = 200; tokenReply = () => ({ status: 200, body: { access_token: 'at-1', expires_in: 3600 } }); });

  it('thêm cột vào cuối tab khi thiếu, đủ rồi thì thôi', async () => {
    const c = new OAuthSheetsClient(), tab = { title: 'CÁC HẠNG', sheetId: 777, merges: [] }; c.setOAuth(APP, { refreshToken: 'rt', email: '' });
    await c.ensureColumns('id', tab, 47); expect(seen.some((x) => x.path.includes(':batchUpdate'))).toBe(false);
    await c.ensureColumns('id', tab, 48);
    expect(seen.find((x) => x.path.includes(':batchUpdate'))?.json).toEqual({ requests: [{ appendDimension: { sheetId: 777, dimension: 'COLUMNS', length: 1 } }] });
  });

  it('địa chỉ quay lại lấy từ WEB_ORIGIN (phần đầu), bỏ dấu / cuối; thiếu hoặc sai thì rỗng', () => {
    expect(oauthRedirectUri('https://lich.example.com')).toBe(RURI); expect(oauthRedirectUri('https://lich.example.com/, http://localhost:3000')).toBe(RURI);
    expect(oauthRedirectUri('http://localhost:3000')).toBe('http://localhost:3000' + OAUTH_CALLBACK_PATH);
    for (const o of ['', 'lich.example.com', 'https://x.com/duong-dan']) expect(oauthRedirectUri(o)).toBe('');
  });

  it('state: đúng chữ ký và còn hạn mới hợp lệ; sửa, sai khóa, hết hạn đều bị từ chối', () => {
    const now = 1_000_000, st = signOAuthState('khoa-a', 7, now);
    expect(verifyOAuthState('khoa-a', st, now + 1000)).toEqual({ uid: 7 });
    expect(verifyOAuthState('khoa-b', st, now + 1000)).toBeNull();
    expect(verifyOAuthState('khoa-a', st, now + 10 * 60_000 + 1)).toBeNull();
    const [body, sig] = st.split('.'); const forged = Buffer.from(JSON.stringify({ u: 1, e: now + 99_999_999, n: 'x' })).toString('base64url');
    expect(verifyOAuthState('khoa-a', `${forged}.${sig}`, now)).toBeNull(); expect(verifyOAuthState('khoa-a', `${body}.`, now)).toBeNull(); expect(verifyOAuthState('khoa-a', '', now)).toBeNull(); expect(verifyOAuthState('khoa-a', 'khong-phai-state', now)).toBeNull();
  });

  it('địa chỉ đồng ý của Google có đủ tham số (offline, hỏi lại quyền, đúng phạm vi); kiểm tra định dạng Client ID/secret', () => {
    const u = new URL(oauthAuthUrl(APP, RURI, 'st.ate')), q = u.searchParams;
    expect(q.get('client_id')).toBe(APP.clientId); expect(q.get('redirect_uri')).toBe(RURI); expect(q.get('response_type')).toBe('code'); expect(q.get('access_type')).toBe('offline'); expect(q.get('prompt')).toBe('consent'); expect(q.get('state')).toBe('st.ate');
    expect(q.get('scope')).toContain('https://www.googleapis.com/auth/spreadsheets'); expect(q.get('scope')).not.toContain('drive');
    expect(oauthClientIdError(APP.clientId)).toBe(''); for (const x of ['', 'abc', 'x.apps.googleusercontent.com', '123-abc.example.com']) expect(oauthClientIdError(x)).not.toBe('');
    expect(oauthClientSecretError('GOCSPX-abcdefghij')).toBe(''); for (const x of ['', 'ngan', 'co khoang trang 1234', 'x'.repeat(201)]) expect(oauthClientSecretError(x)).not.toBe('');
  });

  it('đổi mã lấy token làm mới và email; thiếu token làm mới / sai client / lệch địa chỉ quay lại thì báo đúng', async () => {
    tokenReply = () => ({ status: 200, body: { access_token: 'a', refresh_token: 'rt-1', id_token: idToken('info@truyenthong365.vn') } });
    expect(await exchangeOAuthCode(APP, 'ma-1', RURI)).toEqual({ refreshToken: 'rt-1', email: 'info@truyenthong365.vn' });
    expect(seen[0].form).toMatchObject({ code: 'ma-1', client_id: APP.clientId, client_secret: APP.clientSecret, redirect_uri: RURI, grant_type: 'authorization_code' });
    tokenReply = () => ({ status: 200, body: { access_token: 'a', refresh_token: 'rt-2' } }); expect((await exchangeOAuthCode(APP, 'ma', RURI)).email).toBe('');   // không có email vẫn dùng được
    tokenReply = () => ({ status: 200, body: { access_token: 'a' } }); await expect(exchangeOAuthCode(APP, 'ma', RURI)).rejects.toThrow('không trả token làm mới');
    tokenReply = () => ({ status: 401, body: { error: 'invalid_client' } }); await expect(exchangeOAuthCode(APP, 'ma', RURI)).rejects.toThrow('Client ID hoặc Client secret');
    tokenReply = () => ({ status: 400, body: { error: 'redirect_uri_mismatch' } }); await expect(exchangeOAuthCode(APP, 'ma', RURI)).rejects.toThrow('không khớp');
    tokenReply = () => ({ status: 400, body: { error: 'invalid_grant', error_description: 'Bad Request' } }); await expect(exchangeOAuthCode(APP, 'ma', RURI)).rejects.toThrow('Google từ chối: Bad Request');
  });

  it('client: lấy token truy cập từ token làm mới, dùng cho Sheets API, nhớ lại (không gọi Google mỗi lần), gọi lại khi đổi thông tin', async () => {
    const c = new OAuthSheetsClient(); expect(c.configured()).toBe(false); await expect(c.tabs('SID')).rejects.toThrow('Chưa kết nối');
    c.setOAuth(APP, { refreshToken: 'rt-1', email: 'info@truyenthong365.vn' }); expect(c.configured()).toBe(true); expect(c.userEmail()).toBe('info@truyenthong365.vn'); expect(c.serviceEmail()).toBe('');
    expect(await c.tabs('SID')).toEqual([{ sheetId: 777, title: 'LLV T12.26', merges: [{ r1: 1, c1: 2, r2: 3, c2: 4 }] }]);
    const refresh = () => seen.filter((x) => x.path === '/token');
    expect(refresh()).toHaveLength(1); expect(refresh()[0].form).toEqual({ grant_type: 'refresh_token', refresh_token: 'rt-1', client_id: APP.clientId, client_secret: APP.clientSecret });
    expect(seen.find((x) => x.path.startsWith('/sheets/'))!.auth).toBe('Bearer at-1');
    expect(await c.values('SID', 'LLV T12.26')).toEqual([['', 'Buổi', 'Thầy A', '', ''], ['', 'Sáng', 'x'], [], []]);   // dữ liệu Sheets API chuyển nguyên (kế thừa cách đọc của lớp Google)
    expect(refresh()).toHaveLength(1);   // dùng lại token cũ
    c.setOAuth(APP, { refreshToken: 'rt-2', email: 'x@y.z' }); await c.tabs('SID'); expect(refresh()).toHaveLength(2); expect(refresh()[1].form!.refresh_token).toBe('rt-2');
    c.setOAuth(null, null); expect(c.configured()).toBe(false);
  });

  it('gộp / tách ô qua Sheets API (dùng chung cho OAuth2 và khóa Google): đúng yêu cầu mergeCells/unmergeCells theo sheetId, không có vùng thì không gọi, thiếu sheetId thì báo', async () => {
    const c = new OAuthSheetsClient(); c.setOAuth(APP, { refreshToken: 'rt-1', email: '' }); const tab = (await c.tabs('SID'))[0]; seen = [];
    await c.layout('SID', tab, 'merge', [{ r1: 104, c1: 2, r2: 106, c2: 3 }]);
    const post = seen.find((x) => x.path.includes(':batchUpdate'))!; expect(post.path).toBe('/sheets/SID:batchUpdate'); expect(post.auth).toBe('Bearer at-1');
    expect(post.json).toEqual({ requests: [{ mergeCells: { range: { sheetId: 777, startRowIndex: 104, endRowIndex: 106, startColumnIndex: 2, endColumnIndex: 3 }, mergeType: 'MERGE_ALL' } }] });
    seen = []; await c.layout('SID', tab, 'unmerge', [{ r1: 104, c1: 2, r2: 107, c2: 3 }, { r1: 1, c1: 0, r2: 2, c2: 1 }]);
    expect(seen.find((x) => x.path.includes(':batchUpdate'))!.json.requests).toEqual([{ unmergeCells: { range: { sheetId: 777, startRowIndex: 104, endRowIndex: 107, startColumnIndex: 2, endColumnIndex: 3 } } }, { unmergeCells: { range: { sheetId: 777, startRowIndex: 1, endRowIndex: 2, startColumnIndex: 0, endColumnIndex: 1 } } }]);
    seen = []; await c.layout('SID', tab, 'merge', []); expect(seen.filter((x) => x.path.includes(':batchUpdate'))).toEqual([]);
    await expect(c.layout('SID', { title: 'X', merges: [] }, 'merge', [{ r1: 0, c1: 0, r2: 2, c2: 1 }])).rejects.toThrow('sheetId');
  });

  it('client: quyền bị thu hồi / sai client / sheet không có quyền → báo lỗi dễ hiểu', async () => {
    const c = new OAuthSheetsClient(); c.setOAuth(APP, { refreshToken: 'rt-1', email: '' });
    tokenReply = () => ({ status: 400, body: { error: 'invalid_grant' } }); await expect(c.tabs('SID')).rejects.toThrow('Kết nối lại tài khoản Google');
    tokenReply = () => ({ status: 401, body: { error: 'invalid_client' } }); await expect(c.tabs('SID')).rejects.toThrow('Client ID hoặc Client secret không đúng');
    tokenReply = () => ({ status: 500, body: {} }); await expect(c.tabs('SID')).rejects.toThrow('Google từ chối làm mới quyền');
    tokenReply = () => ({ status: 200, body: { access_token: 'at-9', expires_in: 3600 } }); sheetsStatus = 403; await expect(c.tabs('SID')).rejects.toThrow('chưa được chia sẻ quyền');   // tài khoản kết nối không có quyền sửa sheet
    sheetsStatus = 404; await expect(c.tabs('SID')).rejects.toThrow('Không tìm thấy sheet');
  });
});
