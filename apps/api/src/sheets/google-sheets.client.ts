import { createSign } from 'crypto';
import { readFileSync } from 'fs';
import { Merge, a1 } from '../common/sheet-plan';

export interface TabInfo { title: string; merges: Merge[]; sheetId?: number }
export interface Creds { client_email: string; private_key: string }
export interface SheetsApi {
  /** Khóa lấy từ CMS (đã giải mã); null = dùng biến môi trường (nếu có). */
  setCredentials?(c: Creds | null): void;
  configured(): boolean;
  serviceEmail(): string;
  tabs(spreadsheetId: string): Promise<TabInfo[]>;
  values(spreadsheetId: string, tab: string, lastCol?: string): Promise<string[][]>;
  write(spreadsheetId: string, tab: string, edits: { row: number; col: number; value: string }[]): Promise<void>;
  /** Màu nền (0–1) của một cột, dòng 1 → 1200, chỉ số 0 = dòng 1. Chỉ đọc. Không có thì không so được theo màu. */
  colors?(spreadsheetId: string, tab: string, col: number): Promise<({ r: number; g: number; b: number } | null)[]>;
  /** Gộp hoặc tách ô (chỉ số 0, cuối loại trừ). Không có thì hệ thống không tự gộp/tách ô. */
  layout?(spreadsheetId: string, tab: TabInfo, kind: 'merge' | 'unmerge', ranges: Merge[]): Promise<void>;
  /** Ghi chú (note) của các ô A1:Z1200, chỉ số 0. null = bên kia chưa hỗ trợ (Apps Script bản cũ). Không có thì không ghi ghi chú. */
  notes?(spreadsheetId: string, tab: string): Promise<string[][] | null>;
  /** Ghi ghi chú ô; chuỗi rỗng = xóa ghi chú. */
  writeNotes?(spreadsheetId: string, tab: TabInfo, edits: { row: number; col: number; note: string }[]): Promise<void>;
  /** Chép định dạng của dòng mẫu sang các dòng (chỉ số 0), không chép màu nền đánh dấu. */
  formatRows?(spreadsheetId: string, tab: TabInfo, template: number, rows: number[], width: number): Promise<void>;
  /** Bảo đảm tab có ít nhất `count` cột (thiếu thì thêm vào cuối). Google từ chối ghi ra ngoài lưới. */
  ensureColumns?(spreadsheetId: string, tab: TabInfo, count: number): Promise<void>;
  /** Kiểm tra bên kia có hiểu lệnh gộp/tách ô không (Apps Script bản cũ thì không). Không có thì coi là có. */
  probeLayout?(spreadsheetId: string, tab: TabInfo): Promise<boolean>;
}

const SCOPE = 'https://www.googleapis.com/auth/spreadsheets';
const b64 = (x: string | Buffer) => Buffer.from(x).toString('base64url');

/** Tài khoản dịch vụ Google (khóa nằm trong cấu hình server, không lưu trong cơ sở dữ liệu): GOOGLE_SERVICE_ACCOUNT_JSON (JSON hoặc base64) hoặc GOOGLE_SERVICE_ACCOUNT_FILE. */
export function envCredentials(): Creds | null {
  try {
    let raw = String(process.env.GOOGLE_SERVICE_ACCOUNT_JSON ?? '').trim();
    if (!raw && process.env.GOOGLE_SERVICE_ACCOUNT_FILE) raw = readFileSync(String(process.env.GOOGLE_SERVICE_ACCOUNT_FILE), 'utf8');
    if (!raw) return null;
    if (!raw.startsWith('{')) raw = Buffer.from(raw, 'base64').toString('utf8');
    const j = JSON.parse(raw);
    return j.client_email && j.private_key ? { client_email: String(j.client_email), private_key: String(j.private_key).replace(/\\n/g, '\n') } : null;
  } catch { return null; }
}

/** Gọi Google Sheets API qua REST (không cần thêm thư viện): lấy token bằng JWT ký RS256 của tài khoản dịch vụ. */
export class GoogleSheetsClient implements SheetsApi {
  private tok = { v: '', exp: 0 }; private override: Creds | null = null;
  setCredentials(c: Creds | null) { if (c?.client_email !== this.override?.client_email || c?.private_key !== this.override?.private_key) this.tok = { v: '', exp: 0 }; this.override = c; }
  private creds(): Creds | null { return this.override ?? envCredentials(); }
  configured() { return !!this.creds(); }
  serviceEmail() { return this.creds()?.client_email ?? ''; }

  protected async token(): Promise<string> {
    if (this.tok.v && Date.now() < this.tok.exp - 60_000) return this.tok.v;
    const c = this.creds(); if (!c) throw new Error('Chưa có khóa tài khoản dịch vụ Google (nhập ở Cài đặt → Cấu hình sân thô).');
    const now = Math.floor(Date.now() / 1000), head = b64(JSON.stringify({ alg: 'RS256', typ: 'JWT' })), claim = b64(JSON.stringify({ iss: c.client_email, scope: SCOPE, aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }));
    const sig = createSign('RSA-SHA256').update(`${head}.${claim}`).sign(c.private_key).toString('base64url');
    const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claim}.${sig}` }) });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) throw new Error(`Google từ chối khóa tài khoản dịch vụ: ${j.error_description || j.error || r.status}`);
    this.tok = { v: j.access_token, exp: Date.now() + (Number(j.expires_in) || 3600) * 1000 };
    return this.tok.v;
  }

  private async call(path: string, init: RequestInit = {}): Promise<any> {
    const r = await fetch(`${process.env.SHEETS_API_BASE || 'https://sheets.googleapis.com/v4/spreadsheets'}/${path}`, { ...init, headers: { ...(init.headers ?? {}), authorization: `Bearer ${await this.token()}`, 'content-type': 'application/json' } });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(r.status === 403 ? 'Tài khoản dịch vụ chưa được chia sẻ quyền Chỉnh sửa trên sheet này.' : r.status === 404 ? 'Không tìm thấy sheet (kiểm tra lại ID).' : `Google Sheets lỗi ${r.status}: ${j?.error?.message ?? ''}`);
    return j;
  }

  async tabs(id: string): Promise<TabInfo[]> {
    const j = await this.call(`${encodeURIComponent(id)}?fields=sheets(properties(sheetId,title),merges)`);
    return (j.sheets ?? []).map((s: any) => ({ sheetId: typeof s.properties?.sheetId === 'number' ? s.properties.sheetId : undefined, title: String(s.properties?.title ?? ''), merges: (s.merges ?? []).map((m: any) => ({ r1: m.startRowIndex ?? 0, c1: m.startColumnIndex ?? 0, r2: m.endRowIndex ?? 0, c2: m.endColumnIndex ?? 0 })) }));
  }

  async values(id: string, tab: string, lastCol = 'Z'): Promise<string[][]> {
    const j = await this.call(`${encodeURIComponent(id)}/values/${encodeURIComponent(`'${tab.replace(/'/g, "''")}'!A1:${lastCol}1200`)}?majorDimension=ROWS&valueRenderOption=FORMATTED_VALUE`);
    return ((j.values ?? []) as any[][]).map((r) => r.map((x) => String(x ?? '')));
  }

  async colors(id: string, tab: string, col: number) {
    const [a, b] = [a1(tab, 0, col), a1(tab, 1199, col).split('!').pop()!];
    const j = await this.call(`${encodeURIComponent(id)}?ranges=${encodeURIComponent(`${a}:${b}`)}&fields=${encodeURIComponent('sheets(data(startRow,rowData(values(effectiveFormat(backgroundColor)))))')}`);
    const d = j.sheets?.[0]?.data?.[0] ?? {}, out: ({ r: number; g: number; b: number } | null)[] = Array(d.startRow ?? 0).fill(null);
    // Google bỏ các thành phần bằng 0 (xanh dương thuần không có `red`)
    for (const x of d.rowData ?? []) { const c = x.values?.[0]?.effectiveFormat?.backgroundColor; out.push(c ? { r: Number(c.red) || 0, g: Number(c.green) || 0, b: Number(c.blue) || 0 } : null); }
    return out;
  }

  async notes(id: string, tab: string): Promise<string[][]> {
    const j = await this.call(`${encodeURIComponent(id)}?ranges=${encodeURIComponent(`'${tab.replace(/'/g, "''")}'!A1:Z1200`)}&fields=${encodeURIComponent('sheets(data(startRow,startColumn,rowData(values(note))))')}`);
    const d = j.sheets?.[0]?.data?.[0] ?? {}, out: string[][] = [], r0 = d.startRow ?? 0, c0 = d.startColumn ?? 0;
    (d.rowData ?? []).forEach((x: any, i: number) => (x.values ?? []).forEach((v: any, k: number) => { if (v?.note) (out[r0 + i] ??= [])[c0 + k] = String(v.note); }));
    return out;
  }

  async writeNotes(id: string, tab: TabInfo, edits: { row: number; col: number; note: string }[]): Promise<void> {
    if (!edits.length) return;
    if (tab.sheetId === undefined) throw new Error('Không biết mã tab (sheetId) nên chưa ghi được ghi chú ô.');
    for (let i = 0; i < edits.length; i += 100) await this.call(`${encodeURIComponent(id)}:batchUpdate`, { method: 'POST', body: JSON.stringify({ requests: edits.slice(i, i + 100).map((e) => ({ updateCells: { range: { sheetId: tab.sheetId, startRowIndex: e.row, endRowIndex: e.row + 1, startColumnIndex: e.col, endColumnIndex: e.col + 1 }, rows: [{ values: [e.note ? { note: e.note } : {}] }], fields: 'note' } })) }) });
  }

  async layout(id: string, tab: TabInfo, kind: 'merge' | 'unmerge', ranges: Merge[]): Promise<void> {
    if (!ranges.length) return;
    if (tab.sheetId === undefined) throw new Error('Không biết mã tab (sheetId) nên chưa gộp/tách ô được.');
    const requests = ranges.map((m) => { const range = { sheetId: tab.sheetId, startRowIndex: m.r1, endRowIndex: m.r2, startColumnIndex: m.c1, endColumnIndex: m.c2 }; return kind === 'merge' ? { mergeCells: { range, mergeType: 'MERGE_ALL' } } : { unmergeCells: { range } }; });
    await this.call(`${encodeURIComponent(id)}:batchUpdate`, { method: 'POST', body: JSON.stringify({ requests }) });
  }

  async formatRows(id: string, tab: TabInfo, template: number, rows: number[], width: number): Promise<void> {
    if (!rows.length) return;
    if (tab.sheetId === undefined) throw new Error('Không biết mã tab (sheetId) nên chưa định dạng được.');
    const range = (r1: number, r2: number) => ({ sheetId: tab.sheetId, startRowIndex: r1, endRowIndex: r2, startColumnIndex: 0, endColumnIndex: width });
    const blocks: [number, number][] = [];
    for (const r of [...new Set(rows)].sort((a, b) => a - b)) { const last = blocks[blocks.length - 1]; if (last && last[1] === r) last[1] = r + 1; else blocks.push([r, r + 1]); }
    const requests = blocks.flatMap(([a, b]) => [
      { copyPaste: { source: range(template, template + 1), destination: range(a, b), pasteType: 'PASTE_FORMAT' } },
      { repeatCell: { range: range(a, b), cell: { userEnteredFormat: { backgroundColor: { red: 1, green: 1, blue: 1 } } }, fields: 'userEnteredFormat.backgroundColor' } },
      { autoResizeDimensions: { dimensions: { sheetId: tab.sheetId, dimension: 'ROWS', startIndex: a, endIndex: b } } },
    ]);
    await this.call(`${encodeURIComponent(id)}:batchUpdate`, { method: 'POST', body: JSON.stringify({ requests }) });
  }

  async ensureColumns(id: string, tab: TabInfo, count: number): Promise<void> {
    if (tab.sheetId === undefined) throw new Error('Không biết mã tab (sheetId) nên chưa thêm cột được.');
    const j = await this.call(`${encodeURIComponent(id)}?fields=sheets(properties(sheetId,gridProperties(columnCount)))`);
    const have = Number((j.sheets ?? []).find((s: any) => s.properties?.sheetId === tab.sheetId)?.properties?.gridProperties?.columnCount) || 0;
    if (!have) throw new Error('Không đọc được số cột của tab.');
    if (have < count) await this.call(`${encodeURIComponent(id)}:batchUpdate`, { method: 'POST', body: JSON.stringify({ requests: [{ appendDimension: { sheetId: tab.sheetId, dimension: 'COLUMNS', length: count - have } }] }) });
  }

  async write(id: string, tab: string, edits: { row: number; col: number; value: string }[]): Promise<void> {
    for (let i = 0; i < edits.length; i += 100) {
      await this.call(`${encodeURIComponent(id)}/values:batchUpdate`, { method: 'POST', body: JSON.stringify({ valueInputOption: 'RAW', data: edits.slice(i, i + 100).map((e) => ({ range: a1(tab, e.row, e.col), majorDimension: 'ROWS', values: [[e.value]] })) }) });
    }
  }
}
