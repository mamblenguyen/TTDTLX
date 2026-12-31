import { TEST_DB } from './test-db'; // phải import đầu tiên: đổi DATABASE_URL sang database _test
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.config';
import { hashPassword } from '../src/auth/auth.service';
import { addDays, dateToDb, nowVN } from '../src/common/time';
import { SheetSyncService } from '../src/sheets/sheet-sync.service';
import { onProfileKick } from '../src/common/sheet-kick';
import { PrismaService } from '../src/prisma/prisma.service';
import { ProfileSheetService } from '../src/sheets/profile-sheet.service';
import type { SheetsApi } from '../src/sheets/google-sheets.client';

const PW = 'Mat-khau-test-1';
const prisma = new PrismaClient();
let app: INestApplication;
const d = (n: number) => addDays(nowVN().date, n);
const ids: Record<string, number> = {};
async function truncateAll() {
  const [{ db }] = await prisma.$queryRaw<{ db: string }[]>`SELECT DATABASE() AS db`;
  if (!/_test$/.test(db) || db !== TEST_DB) throw new Error(`Từ chối xóa dữ liệu: database hiện tại là "${db}".`);
  const tables = await prisma.$queryRaw<{ t: string }[]>`SELECT TABLE_NAME AS t FROM information_schema.tables WHERE table_schema = DATABASE() AND TABLE_NAME <> '_prisma_migrations'`;
  await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 0');
    try { for (const { t } of tables) await tx.$executeRawUnsafe(`TRUNCATE TABLE \`${t}\``); } finally { await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 1'); }
  }, { timeout: 60000, maxWait: 30000 });
}
const ID = 'sheet-ho-so-thu-nghiem-000000';
let admin: ReturnType<typeof request.agent>, sched: ReturnType<typeof request.agent>;
beforeAll(async () => {
  await truncateAll();
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = configureApp(mod.createNestApplication());
  await app.init(); await app.listen(0);
  const mk = async (fullName: string, role: string, username: string) => {
    const s = await prisma.staff.create({ data: { fullName, role, superAdmin: role === 'admin' } });
    await prisma.account.create({ data: { username, passwordHash: hashPassword(PW), role, entityId: s.id } });
    const agent = request.agent(app.getHttpServer());
    await agent.post('/api/auth/login').send({ username, password: PW }).expect(200);
    return agent;
  };
  admin = await mk('Quản trị', 'admin', 'qt1'); sched = await mk('Sắp lịch', 'sap_lich', 'sl1');
});
afterAll(async () => { await app?.close(); await prisma.$disconnect(); });

describe('Ghi một chiều sang sheet Danh sách hồ sơ', () => {
  it('chỉ quản trị; xem trước không ghi; ghi đúng ô trống; chạy lại không ghi thêm; xem trước cũ bị từ chối', async () => {
    const st = await prisma.student.create({ data: { fullName: 'Hồ Sơ Test', phone: '0352000009', status: 'Đang học', licenseClass: 'B' } });
    await prisma.session.create({ data: { type: 'Lý thuyết', date: dateToDb(d(3)), startTime: '19:00', endTime: '21:00', participants: { create: [{ studentId: st.id, kind: 'guest' }] } } });
    await prisma.session.create({ data: { type: 'Thực hành', category: 'san_tho', studentId: st.id, date: dateToDb(d(5)), startTime: '07:30', endTime: '11:00' } });
    const dbDate = dateToDb;
    const dmy = (x: string) => x.split('-').reverse().join('/');
    const grids: Record<string, string[][]> = {
      'CÁC HẠNG': [['STT', 'HỌ TÊN', 'SĐT', 'LT', '', 'SÂN THÔ', ''], ['', '', '', 'B1', 'B2', 'B1', 'B2'], ['1', 'Hồ Sơ Test', '352000009']],
      'ĐỦ DAT': [['STT', 'HỌ TÊN', 'SĐT']],
    };
    let writes = 0;
    const fake: SheetsApi = { configured: () => true, serviceEmail: () => '', tabs: async () => [], values: async (_i, tab) => grids[tab].map((r) => [...r]),
      write: async (_i, tab, edits) => { writes++; for (const e of edits) (grids[tab][e.row] ??= [])[e.col] = e.value; } };
    const svc = app.get(SheetSyncService), prev = svc.client; svc.client = fake;
    try {
      await sched.post('/api/profile-sheet/preview').expect(403);
      await admin.post('/api/profile-sheet/preview').expect(400);   // chưa nhập sheet
      await admin.put('/api/profile-sheet').send({ spreadsheetId: ID }).expect(200);
      const p = (await admin.post('/api/profile-sheet/preview').expect(201)).body;
      expect(p.matched).toBe(1); expect(p.edits.map((e: any) => [e.field, e.value])).toEqual([['LT B1', dmy(d(3))], ['Sân thô B1', dmy(d(5))]]); expect(writes).toBe(0);
      await admin.post('/api/profile-sheet/write').send({ revision: 'cu' }).expect(400); expect(writes).toBe(0);
      expect((await admin.post('/api/profile-sheet/write').send({ revision: p.revision }).expect(201)).body.written).toBe(2);
      expect(grids['CÁC HẠNG'][2].slice(3)).toEqual([dmy(d(3)), undefined, dmy(d(5))]);
      expect((await admin.post('/api/profile-sheet/preview').expect(201)).body.edits).toEqual([]);
      expect(await prisma.student.count()).toBe(1);   // không tạo học viên từ sheet
      // học phí đi từ phiếu thu thật trong CSDL tới đúng cột HP
      grids['CÁC HẠNG'][0].push('HP L1'); grids['CÁC HẠNG'][1].push('');
      await prisma.payment.create({ data: { receiptCode: 'PT-TEST-1', studentId: st.id, amount: 2600000, paidDate: dateToDb(d(0)) } });
      await admin.put('/api/profile-sheet').send({ spreadsheetId: ID, columns: ['lt', 'san', 'hp'] }).expect(200);
      const hpv = (await admin.post('/api/profile-sheet/preview').expect(201)).body.edits.filter((x: any) => x.field === 'HP L1');
      expect(hpv.map((x: any) => x.value)).toEqual([`2tr6 (${Number(d(0).slice(8))}/${Number(d(0).slice(5, 7))})`]);
      grids['CÁC HẠNG'][0].pop(); grids['CÁC HẠNG'][1].pop();
      // tự thêm dòng: mọi hồ sơ còn hoạt động mà sheet chưa có được thêm xuống cuối, kể cả chưa có lịch, chưa có SĐT; trừ hạng A/A1, hồ sơ thử, nghỉ, chưa ghi hạng
      const moi = await prisma.student.create({ data: { fullName: 'Mới Thêm Test', phone: '0352000010', status: 'Đang học', licenseClass: 'B' } });
      await prisma.student.create({ data: { fullName: 'Mới Tiếp Nhận Test', status: 'Mới tiếp nhận', licenseClass: 'D2', dob: dateToDb('2001-03-12') } });
      for (const [fullName, o] of [['Hạng A Test', { licenseClass: 'A' }], ['Hạng A1 Test', { licenseClass: 'A1' }], ['Hồ Sơ Thử Test', { data: { hoSoThu: true } }], ['Đã Nghỉ Test', { status: 'Nghỉ' }], ['Lưu Trữ Test', { status: 'Lưu trữ' }], ['Không Hạng Test', { licenseClass: null }]] as [string, any][])
        await prisma.student.create({ data: { fullName, status: 'Đang học', licenseClass: 'B', ...o } });
      await prisma.session.create({ data: { type: 'Thực hành', category: 'san_tho', studentId: moi.id, date: dateToDb(d(9)), startTime: '07:30', endTime: '11:00' } });
      await admin.put('/api/profile-sheet').send({ spreadsheetId: ID, columns: ['row', 'san'] }).expect(200);
      const pvw = (await admin.post('/api/profile-sheet/preview').expect(201)).body, add = pvw.edits.filter((x: any) => x.field.startsWith('Dòng mới'));
      expect(pvw.issues.join()).toContain('Không Hạng Test: hồ sơ chưa ghi hạng');
      expect(new Set(add.map((x: any) => x.student))).toEqual(new Set(['Mới Thêm Test', 'Mới Tiếp Nhận Test'])); expect(add.map((x: any) => x.value)).toContain('0352000010');
      // dòng tự thêm được chép định dạng của dòng học viên đầu tiên, đúng một lần
      const formatted: number[][] = []; fake.tabs = async () => [{ title: 'CÁC HẠNG', sheetId: 0, merges: [] }]; fake.formatRows = async (_i, _t, template, rows) => { formatted.push([template, ...rows]); };
      const rev = (await admin.post('/api/profile-sheet/preview').expect(201)).body.revision;
      await admin.post('/api/profile-sheet/write').send({ revision: rev }).expect(201);
      expect(formatted).toHaveLength(1); expect(formatted[0][0]).toBe(2); expect(formatted[0].length).toBe(3);
      await app.get(ProfileSheetService).runAuto(); expect(formatted).toHaveLength(1);   // chạy lại không định dạng lần nữa
      // tự ghi: tắt thì không làm gì; bật thì ghi ngay không cần duyệt, vẫn không đụng ô người khác nhập
      const auto = app.get(ProfileSheetService);
      expect(await auto.runAuto()).toBeNull();
      grids['CÁC HẠNG'][2][4] = 'người gõ';
      await prisma.session.create({ data: { type: 'Thực hành', category: 'san_tho', studentId: st.id, date: dbDate(d(6)), startTime: '07:30', endTime: '11:00' } });
      await admin.put('/api/profile-sheet').send({ spreadsheetId: ID, auto: true }).expect(200);
      for (let i = 0; i < 50 && grids['CÁC HẠNG'][2][6] !== dmy(d(6)); i++) await new Promise((r) => setTimeout(r, 100));
      expect(grids['CÁC HẠNG'][2][6]).toBe(dmy(d(6))); expect(grids['CÁC HẠNG'][2][4]).toBe('người gõ');
      let again = await auto.runAuto(); for (let i = 0; i < 50 && !again; i++) { await new Promise((r) => setTimeout(r, 100)); again = await auto.runAuto(); }   // lần ghi trước có thể chưa kết thúc hẳn
      expect(again).toMatchObject({ ok: true, written: 0 });
      expect((await admin.get('/api/profile-sheet').expect(200)).body.last).toMatchObject({ ok: true });
      // hồ sơ mới chưa có SĐT: có dòng ngay; thêm SĐT thì điền vào đúng dòng đó, không thêm dòng; không đợi lần quét 2 phút
      onProfileKick(() => auto.kick());   // môi trường test không tự đăng ký như khi chạy thật
      grids['CÁC HẠNG'][0].push('HỆ THỐNG'); grids['CÁC HẠNG'][1].push('MÃ LINK');   // như sheet thật: có nhóm HỆ THỐNG, chưa có cột mã
      const cot: number[] = []; fake.ensureColumns = async (_i, _t, n) => { cot.push(n); };
      const app$ = app.get(PrismaService), dongCua = (ten: string) => grids['CÁC HẠNG'].filter((r) => r?.[1] === ten);
      const doi = async (ok: () => boolean) => { for (let i = 0; i < 80 && !ok(); i++) await new Promise((r) => setTimeout(r, 100)); };
      const sau = await app$.student.create({ data: { fullName: 'Thêm SĐT Sau Test', status: 'Mới tiếp nhận', licenseClass: 'B' } });   // qua PrismaService của ứng dụng (có bộ kích hoạt)
      const ma = grids['CÁC HẠNG'][0].length, tim = () => dongCua('Thêm SĐT Sau Test');
      await doi(() => tim().length > 0); expect(tim()).toHaveLength(1); expect(tim()[0][2] ?? '').toBe('');
      expect(cot).toContain(ma + 1); expect(grids['CÁC HẠNG'][1][ma]).toBe('MÃ HV'); expect(tim()[0][ma]).toBe(sau.id.toString(36)); expect(grids['CÁC HẠNG'][2][ma]).toBe(st.id.toString(36));
      await app$.student.update({ where: { id: sau.id }, data: { phone: '0352000077' } });
      await doi(() => tim()[0][2] === '0352000077'); expect(tim()).toHaveLength(1); expect(tim()[0][2]).toBe('0352000077');
      expect(grids['CÁC HẠNG'].some((r) => /Hạng A|Thử Test|Nghỉ Test|Lưu Trữ/.test(r?.[1] ?? ''))).toBe(false);
      // tab không cho thêm cột: các ô khác vẫn ghi, có báo
      grids['CÁC HẠNG'].forEach((r) => { if (r && r.length > ma) r.length = ma; });
      fake.ensureColumns = async () => { throw new Error('tab bị khóa'); };
      const ngoai = await app$.student.create({ data: { fullName: 'Cột Khóa Test', status: 'Mới tiếp nhận', licenseClass: 'B' } });
      await doi(() => dongCua('Cột Khóa Test').length > 0); expect(dongCua('Cột Khóa Test')).toHaveLength(1); expect(grids['CÁC HẠNG'].every((r) => (r ?? []).length <= ma)).toBe(true);
      await app$.student.update({ where: { id: ngoai.id }, data: { status: 'Nghỉ' } });
      grids['CÁC HẠNG'][0].pop(); grids['CÁC HẠNG'][1].pop();   // trả lại mẫu cũ cho phần sau
      // đổi lịch ĐÚNG LÚC đang ghi: không được bỏ qua, phải ghi tiếp ngay (không đợi lần quét 2 phút)
      const read = fake.values; fake.values = async (i, tab) => { await new Promise((r) => setTimeout(r, 400)); return read(i, tab); };
      grids['CÁC HẠNG'][1].push('B3'); grids['CÁC HẠNG'][0].push('');
      const running = auto.runAuto(); await new Promise((r) => setTimeout(r, 100));
      await prisma.session.create({ data: { type: 'Thực hành', category: 'san_tho', studentId: st.id, date: dateToDb(d(8)), startTime: '07:30', endTime: '11:00' } });
      auto.kick(); await running;
      const has = () => grids['CÁC HẠNG'][2].includes(dmy(d(8)));
      for (let i = 0; i < 80 && !has(); i++) await new Promise((r) => setTimeout(r, 100));
      expect(has()).toBe(true); fake.values = read;
    } finally { onProfileKick(null); svc.client = prev; }
  });
});
