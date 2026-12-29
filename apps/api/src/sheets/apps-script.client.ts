import { Merge } from '../common/sheet-plan';
import type { SheetsApi, TabInfo } from './google-sheets.client';

export interface ScriptCfg { url: string; secret: string }

/** Chỉ nhận địa chỉ ứng dụng web của Google Apps Script (chống bị dùng để gọi đi nơi khác). */
export const SCRIPT_URL_RE = /^https:\/\/script\.google\.com\/(?:a\/macros\/[A-Za-z0-9.-]+|macros)\/s\/[A-Za-z0-9_-]+\/exec$/;
export const scriptUrlError = (u: string): string => SCRIPT_URL_RE.test(u) ? '' : 'Địa chỉ không đúng. Phải là địa chỉ "Ứng dụng web" của Apps Script, dạng https://script.google.com/macros/s/…/exec';
export const scriptSecretError = (s: string): string => /^[\x21-\x7e]{16,200}$/.test(s) ? '' : 'Mã bí mật cần 16–200 ký tự, không có khoảng trắng hay dấu tiếng Việt.';

const TIMEOUT_MS = Number(process.env.SHEETS_SCRIPT_TIMEOUT_MS) || 60_000;

/**
 * Ghi Google Sheet qua một "ứng dụng web" Apps Script gắn trong chính sheet (chạy bằng tài khoản chủ sheet): không cần Google Cloud,
 * không cần khóa tài khoản dịch vụ. Cùng giao diện với GoogleSheetsClient nên phần lập kế hoạch ghi (sheet-plan) không đổi.
 * Giao thức: POST JSON { secret, action: 'tabs'|'values'|'write', id, tab?, edits? } → JSON { tabs | values | ok } hoặc { error }.
 */
export class AppsScriptClient implements SheetsApi {
  private cfg: ScriptCfg | null = null;
  set(c: ScriptCfg | null) { this.cfg = c; }
  configured() { return !!this.cfg; }
  serviceEmail() { return ''; }

  private async call(action: string, body: Record<string, unknown>): Promise<any> {
    if (!this.cfg) throw new Error('Chưa cấu hình Apps Script.');
    let r: Response;
    try {
      r = await fetch(this.cfg.url, { method: 'POST', redirect: 'follow', headers: { 'content-type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ secret: this.cfg.secret, action, ...body }), signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (e: any) { throw new Error(e?.name === 'TimeoutError' ? 'Apps Script phản hồi quá chậm.' : `Không gọi được Apps Script: ${e?.cause?.code || e?.message || e}`); }
    const text = await r.text(); let j: any;
    try { j = JSON.parse(text); } catch { throw new Error('Apps Script không trả dữ liệu hợp lệ. Kiểm tra lại phần Triển khai: "Ai có quyền truy cập" phải là "Bất kỳ ai", và đã triển khai phiên bản mới nhất.'); }
    if (j?.error) throw new Error(String(j.error));
    if (!r.ok) throw new Error(`Apps Script lỗi ${r.status}.`);
    return j;
  }

  async tabs(id: string): Promise<TabInfo[]> {
    const j = await this.call('tabs', { id });
    return ((j.tabs ?? []) as any[]).map((t) => ({ title: String(t.title ?? ''), merges: ((t.merges ?? []) as any[]).map((m): Merge => ({ r1: +m.r1 || 0, c1: +m.c1 || 0, r2: +m.r2 || 0, c2: +m.c2 || 0 })) }));
  }

  async values(id: string, tab: string): Promise<string[][]> {
    const j = await this.call('values', { id, tab });
    const rows = ((j.values ?? []) as any[][]).map((r) => { const x = r.map((c) => String(c ?? '')); while (x.length && x[x.length - 1] === '') x.pop(); return x; });   // như Google Sheets API: bỏ ô trống ở cuối dòng / dòng trống ở cuối
    while (rows.length && rows[rows.length - 1].length === 0) rows.pop();
    return rows;
  }

  async probeLayout(id: string, tab: TabInfo): Promise<boolean> {
    try { await this.call('layout', { id, tab: tab.title, kind: 'unmerge', ranges: [] }); return true; }
    catch (e: any) { if (String(e?.message ?? '').includes('Lệnh không hợp lệ')) return false; throw e; }
  }

  async notes(id: string, tab: string): Promise<string[][] | null> {
    try { return ((await this.call('notes', { id, tab })).notes ?? []) as string[][]; }
    catch (e: any) { if (String(e?.message ?? '').includes('Lệnh không hợp lệ')) return null; throw e; }
  }
  async writeNotes(id: string, tab: TabInfo, edits: { row: number; col: number; note: string }[]): Promise<void> {
    for (let i = 0; i < edits.length; i += 100) await this.call('write-notes', { id, tab: tab.title, edits: edits.slice(i, i + 100) });
  }

  async layout(id: string, tab: TabInfo, kind: 'merge' | 'unmerge', ranges: Merge[]): Promise<void> {
    if (ranges.length) await this.call('layout', { id, tab: tab.title, kind, ranges });
  }

  async write(id: string, tab: string, edits: { row: number; col: number; value: string }[]): Promise<void> {
    for (let i = 0; i < edits.length; i += 100) await this.call('write', { id, tab, edits: edits.slice(i, i + 100) });
  }
}
