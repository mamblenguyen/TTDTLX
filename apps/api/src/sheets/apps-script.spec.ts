import { readFileSync } from 'fs';
import { join } from 'path';
import { FakeSheet, SCRIPT_CODE, SECRET, SSID, startAppsScript } from '../../test/apps-script-sandbox';
import { AppsScriptClient, scriptSecretError, scriptUrlError } from './apps-script.client';

const CODE = SCRIPT_CODE;

describe('Apps Script ghi Google Sheet', () => {
  const mkSheets = () => [
    new FakeSheet('LLV T12.26', [['', 'Buổi', 'Thầy A', '', ''], ['', 'Sáng', 'x', '', ''], ['', 'Chiều', '', '', ''], ['', '', '', '', '']], [{ r: 2, c: 3, nr: 2, nc: 2 }]),
    new FakeSheet('Khác', [['a']]),
  ];
  let srv: Awaited<ReturnType<typeof startAppsScript>>, sheets: FakeSheet[], cli: AppsScriptClient;
  beforeEach(async () => { sheets = mkSheets(); srv = await startAppsScript(sheets); cli = new AppsScriptClient(); cli.set({ url: srv.url, secret: SECRET }); });
  afterEach(async () => { await srv.close(); });

  it('đọc danh sách tab kèm ô gộp (chỉ số 0, cuối loại trừ như Google Sheets API)', async () => {
    expect(await cli.tabs(SSID)).toEqual([{ title: 'LLV T12.26', merges: [{ r1: 1, c1: 2, r2: 3, c2: 4 }] }, { title: 'Khác', merges: [] }]);
  });

  it('đọc ô: bỏ ô trống cuối dòng và dòng trống cuối bảng (giống Google Sheets API)', async () => {
    expect(await cli.values(SSID, 'LLV T12.26')).toEqual([['', 'Buổi', 'Thầy A'], ['', 'Sáng', 'x'], ['', 'Chiều']]);
    await expect(cli.values(SSID, 'Không có')).rejects.toThrow('Không có tab "Không có"');
  });

  it('ghi ô theo lô 100, đúng vị trí, khóa được nhả; ghi ngoài vùng bị từ chối', async () => {
    const big = new FakeSheet('Lớn', Array.from({ length: 300 }, () => ['', '']));
    await srv.close(); sheets = [big]; srv = await startAppsScript(sheets); cli.set({ url: srv.url, secret: SECRET });
    await cli.write(SSID, 'Lớn', Array.from({ length: 250 }, (_, i) => ({ row: i, col: 1, value: `dòng ${i}\n7h30-11h | Sân thô` })));
    expect(big.grid[0][1]).toBe('dòng 0\n7h30-11h | Sân thô'); expect(big.grid[249][1]).toBe('dòng 249\n7h30-11h | Sân thô'); expect(big.grid[250][1]).toBe(''); expect(big.grid[0][0]).toBe('');
    expect(srv.lock()).toBe(0);
    await expect(cli.write(SSID, 'Lớn', [{ row: 999, col: 0, value: 'x' }])).rejects.toThrow('ngoài vùng');
    expect(srv.lock()).toBe(0);
  });

  it('từ chối sai mã bí mật, mã chưa đổi, và sheet khác; không ghi gì', async () => {
    const bad = new AppsScriptClient(); bad.set({ url: srv.url, secret: 'sai-ma-bi-mat-123456' });
    await expect(bad.tabs(SSID)).rejects.toThrow('Sai mã bí mật');
    await expect(bad.write(SSID, 'LLV T12.26', [{ row: 0, col: 0, value: 'X' }])).rejects.toThrow('Sai mã bí mật');
    expect(sheets[0].grid[0][0]).toBe('');
    await expect(cli.tabs('SheetKhacHoanToan1234567890')).rejects.toThrow('gắn với một Google Sheet khác');
    const unchanged = CODE.replace(`'${SECRET}';`, "'DAN_MA_BI_MAT_VAO_DAY';"); expect(unchanged).not.toBe(CODE);
  });

  it('trả trang đăng nhập (HTML) thì báo lỗi dễ hiểu về quyền truy cập; địa chỉ chết thì báo không gọi được', async () => {
    srv.html(); await expect(cli.tabs(SSID)).rejects.toThrow('"Bất kỳ ai"');
    await srv.close(); await expect(cli.tabs(SSID)).rejects.toThrow('Không gọi được Apps Script');
    srv = await startAppsScript(sheets);   // để afterEach đóng được
  });

  it('bản nhúng trong web (nút "Sao chép đoạn mã") đúng bằng tệp docs/apps-script/ghi-lich-san-tho.gs', () => {
    const gs = readFileSync(join(__dirname, '../../../../docs/apps-script/ghi-lich-san-tho.gs'), 'utf8').replace(/\r\n/g, '\n'), web = readFileSync(join(__dirname, '../../../../apps/web/lib/apps-script-code.ts'), 'utf8');
    expect(web).toContain(`export const APPS_SCRIPT_CODE = ${JSON.stringify(gs)};`);
  });

  it('chưa cấu hình thì configured() = false; kiểm tra định dạng địa chỉ và mã bí mật', () => {
    expect(new AppsScriptClient().configured()).toBe(false); expect(cli.configured()).toBe(true);
    for (const u of ['https://script.google.com/macros/s/AKfycbxAbC_-123/exec', 'https://script.google.com/a/macros/truyenthong365.vn/s/AKfycbx-9/exec']) expect(scriptUrlError(u)).toBe('');
    for (const u of ['', 'http://script.google.com/macros/s/A/exec', 'https://evil.com/macros/s/A/exec', 'https://script.google.com.evil.com/macros/s/A/exec', 'https://script.google.com/macros/s/A/dev', 'https://script.google.com/macros/s/A/exec?x=1', 'http://127.0.0.1:3000/macros/s/A/exec', 'https://script.google.com/macros/s//exec']) expect(scriptUrlError(u)).not.toBe('');
    expect(scriptSecretError('abcdefghijklmnop')).toBe(''); for (const s of ['ngan', 'có dấu tiếng việt 1234567', 'co khoang trang 1234567', 'x'.repeat(201)]) expect(scriptSecretError(s)).not.toBe('');
  });
});
