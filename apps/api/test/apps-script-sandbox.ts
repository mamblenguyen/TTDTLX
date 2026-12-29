import { createServer, Server } from 'http';
import { readFileSync } from 'fs';
import { join } from 'path';
import { runInContext, createContext } from 'vm';

/** Chạy NGUYÊN VĂN docs/apps-script/ghi-lich-san-tho.gs trong sandbox có Google giả, và phục vụ qua máy chủ cục bộ giống Apps Script (POST → 302 → kết quả). Dùng cho test. */
export const SECRET = 'bi-mat-thu-nghiem-123456', SSID = 'SheetIdThuNghiem1234567890abc';
export const SCRIPT_CODE = readFileSync(join(__dirname, '../../../docs/apps-script/ghi-lich-san-tho.gs'), 'utf8').replace("'DAN_MA_BI_MAT_VAO_DAY';", `'${SECRET}';`);

export class FakeSheet {
  notes: Record<string, string> = {};   // "r,c" (từ 1) → ghi chú
  constructor(public name: string, public grid: string[][], public merged: { r: number; c: number; nr: number; nc: number }[] = [], public cols = 0) {}
  getName() { return this.name; }
  getMaxRows() { return this.grid.length; }
  getMaxColumns() { return this.cols || Math.max(...this.grid.map((r) => r.length)); }
  getDataRange() { return { getMergedRanges: () => this.merged.map((m) => ({ getRow: () => m.r, getColumn: () => m.c, getNumRows: () => m.nr, getNumColumns: () => m.nc })) }; }
  getRange(r: number, c: number, nr = 1, nc = 1) {
    return {
      getDisplayValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => this.grid[r - 1 + i]?.[c - 1 + j] ?? '')),
      setValue: (v: string) => { this.grid[r - 1][c - 1] = v; },
      getNotes: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => this.notes[`${r + i},${c + j}`] ?? '')),
      setNote: (v: string) => { if (v) this.notes[`${r},${c}`] = v; else delete this.notes[`${r},${c}`]; },
      merge: () => { for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) if (i || j) this.grid[r - 1 + i][c - 1 + j] = ''; this.merged.push({ r, c, nr, nc }); },   // như Google: chỉ giữ ô trên-trái
      breakApart: () => { this.merged = this.merged.filter((m) => !(m.r >= r && m.r < r + nr && m.c >= c && m.c < c + nc)); },
    };
  }
}

/** Mã Apps Script BẢN CŨ (trước khi có lệnh gộp/tách ô): để thử việc hệ thống tự nhận ra và hạ cấp an toàn. */
export const OLD_SCRIPT_CODE = SCRIPT_CODE.replace(/    if \(b\.action === 'layout'\) \{[\s\S]*?\n    \}\n\n/, '');

export function startAppsScript(sheets: FakeSheet[], opts: { ssId?: string; onWrite?: (edits: number) => void; code?: string } = {}) {
  let lockHeld = 0;
  const sandbox: any = {
    ContentService: { createTextOutput: (t: string) => ({ t, setMimeType() { return this; } }), MimeType: { JSON: 'json' } },
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getId: () => opts.ssId ?? SSID, getSheets: () => sheets, getSheetByName: (n: string) => sheets.find((s) => s.name === n) ?? null }), flush() {} },
    LockService: { getScriptLock: () => ({ waitLock() { lockHeld++; }, releaseLock() { lockHeld--; } }) },
  };
  const ctx = createContext(sandbox); runInContext(opts.code ?? SCRIPT_CODE, ctx);
  const results = new Map<string, string>(); let n = 0, mode: 'json' | 'html' = 'json';
  const server: Server = createServer((req, res) => {
    let body = ''; req.on('data', (c) => (body += c));
    req.on('end', () => {
      if (req.method === 'POST' && req.url === '/macros/s/ABC123/exec') {
        if (mode === 'json') { try { const b = JSON.parse(body); if (b.action === 'write' && b.secret === SECRET) opts.onWrite?.((b.edits ?? []).length); } catch { /* bỏ qua */ } }
        const out = mode === 'html' ? '<html>Đăng nhập Google</html>' : sandbox.doPost({ postData: { contents: body } }).t, id = `r${++n}`; results.set(id, out);
        res.writeHead(302, { location: `/echo/${id}` }); res.end(); return;
      }
      const m = /^\/echo\/(r\d+)$/.exec(req.url ?? ''); if (m && results.has(m[1])) { res.writeHead(200, { 'content-type': mode === 'html' ? 'text/html' : 'application/json' }); res.end(results.get(m[1])); return; }
      res.writeHead(404); res.end();
    });
  });
  return new Promise<{ url: string; close: () => Promise<void>; lock: () => number; html: () => void }>((ok) => server.listen(0, '127.0.0.1', () => {
    const port = (server.address() as any).port;
    ok({ url: `http://127.0.0.1:${port}/macros/s/ABC123/exec`, close: () => new Promise<void>((r) => server.close(() => r())), lock: () => lockHeld, html: () => { mode = 'html'; } });
  }));
}
