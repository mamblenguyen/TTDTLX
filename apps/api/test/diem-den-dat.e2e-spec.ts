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
import { SheetsApi } from '../src/sheets/google-sheets.client';
import { DiemDenService } from '../src/sessions/diem-den.service';

/** Tỉnh nơi ở, điểm đến buổi DAT, vị trí đón và ghi chú ô sheet LLV (yêu cầu n8n 29/12). */
const PW = 'Mat-khau-test-1', KEY = 'khoa-thu-nghiem-n8n-123456';
const prisma = new PrismaClient();
let app: INestApplication, admin: ReturnType<typeof request.agent>;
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
const anon = () => request(app.getHttpServer());
const get = (path: string) => anon().get(path).set('x-schedule-key', KEY), post = (path: string, body: any) => anon().post(path).set('x-schedule-key', KEY).send(body);
const hv = (id: number) => id.toString(36), today = nowVN().date;
const tok = async () => (await admin.post('/api/students/operation-token').send({})).body.token as string;
const save = async (b: Record<string, any>) => admin.post('/api/students/save').send({ operation_token: await tok(), hang_dang_ky: 'B', ...b });
const mk = async (fullName: string, extra: Record<string, any> = {}) => (await prisma.student.create({ data: { fullName, status: 'Đang học', licenseClass: 'B', curriculumSnapshot: { rows: [{ id: 'duong_truong', ten: 'DAT', loai: 'duong_truong', so_luong: 40, don_vi: 'gio', bat_buoc: true }] } as any, data: { theory: { startDate: addDays(today, -40), endDate: addDays(today, -3) } }, ...extra } })).id;
const linkOf = async (id: number) => new URL((await admin.get(`/api/san-tho-link/${id}?cat=duong_truong`).expect(200)).body.url).searchParams.get('t')!;
const daysOf = async (t: string) => (await anon().get(`/api/san-tho-public/${t}/days?cat=duong_truong`).expect(200)).body.days as any[];
const partOf = (s: string) => (s < '12:00' ? 'sang' : s < '17:00' ? 'chieu' : 'toi');
const book = async (t: string, date: string, part: string) => (await anon().post(`/api/san-tho-public/${t}/book-parts`).send({ cat: 'duong_truong', parts: [`${date}|${part}`] }).expect(201)).body.results[0];
const ses = (id: number) => prisma.session.findUniqueOrThrow({ where: { id } });
const dat = async (studentId: number, day: number, extra: Record<string, any> = {}) => (await prisma.session.create({ data: { type: 'Thực hành', category: 'duong_truong', date: dateToDb(addDays(today, day)), startTime: '13:00', endTime: '17:00', teacherId: ids.gv, vehicleId: ids.xe, studentId, requestId: null, ...extra } })).id;

beforeAll(async () => {
  process.env.WEB_ORIGIN = 'http://localhost:3000';
  await truncateAll();
  await prisma.dataVersion.create({ data: { moduleName: 'option:practice_config', entityId: 0, actionName: 'set', snapshot: { chuaCoLichLyThuyet: 'mo' } as any, accountId: 0 } });
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = configureApp(mod.createNestApplication()); await app.init(); await app.listen(0);
  const st = await prisma.staff.create({ data: { fullName: 'Quản trị', role: 'admin', superAdmin: true } });
  await prisma.account.create({ data: { username: 'admin', passwordHash: hashPassword(PW), role: 'admin', entityId: st.id } });
  admin = request.agent(app.getHttpServer()); await admin.post('/api/auth/login').send({ username: 'admin', password: PW }).expect(200);
  await admin.put('/api/n8n-hook/key').send({ key: KEY }).expect(200);
  ids.gv = (await prisma.staff.create({ data: { fullName: 'Thầy Chín', role: 'giao_vien', teacherType: 'Cả hai', specialty: 'B', phone: '0909000111' } })).id;
  ids.xe = (await prisma.vehicle.create({ data: { plateNumber: '65C-201.18', licenseClass: 'B' } })).id;
  await admin.put('/api/ghep-ruoc-dat/config').send({ tinhDiemDen: 'Cần Thơ\nĐồng Tháp\nTiền Giang\nAn Giang', vanPhong: 'An Giang' }).expect(200);
});
afterAll(async () => { await app?.close(); await prisma.$disconnect(); });

describe('Tỉnh nơi ở trên hồ sơ', () => {
  it('thêm hồ sơ (form và JSON) thiếu tỉnh nơi ở thì không lưu; có thì lưu và sửa giữ nguyên', async () => {
    const no = await save({ ho_ten: 'Thiếu Tỉnh' }); expect(no.status).toBe(400); expect(no.body.message).toBe('Chọn tỉnh nơi ở của học viên');
    expect((await save({ ho_ten: 'Sai Tỉnh', tinh_noi_o: 'Mặt Trăng' })).body.message).toBe('Chọn tỉnh nơi ở của học viên');
    expect((await admin.post('/api/students').send({ fullName: 'Thiếu', licenseClass: 'B' }).expect(400)).body.message).toBe('Chọn tỉnh nơi ở của học viên');
    expect((await admin.post('/api/students').send({ fullName: 'Đủ', licenseClass: 'B', tinh_noi_o: 'Đồng Tháp' }).expect(201)).body.tinh_noi_o).toBe('Đồng Tháp');
    const id = (await save({ ho_ten: 'Có Tỉnh', tinh_noi_o: 'Đồng Tháp' })).body.id, f = (await admin.get(`/api/students/${id}/form`).expect(200)).body;
    expect(f.values).toMatchObject({ tinh_noi_o: 'Đồng Tháp', vi_tri_don: '' });
    await admin.post(`/api/students/${id}/save`).send({ ...f.values, revision: f.revision, vi_tri_don: 'chợ Cao Lãnh' });
    expect(await prisma.student.findUnique({ where: { id } })).toMatchObject({ homeProvince: 'Đồng Tháp', pickupSpot: 'chợ Cao Lãnh' });
  });
  it('nhập nhiều học viên: có cột tỉnh thì xác nhận luôn, không có thì gợi ý theo địa chỉ và đánh dấu cần xác nhận', async () => {
    const text = 'Họ tên\tSố điện thoại\tHạng\tĐịa chỉ\tTỉnh nơi ở\nNhập Một\t0911222001\tB\tCao Lãnh\tĐồng Tháp\nNhập Hai\t0911222002\tB\tTân Phong, Cai Lậy, Tiền Giang\t';
    expect((await admin.post('/api/students-import/preview').send({ text }).expect(200)).body.rows).toMatchObject([{ tinh_noi_o: 'Đồng Tháp', can_xac_nhan_tinh: false }, { tinh_noi_o: 'Tiền Giang', can_xac_nhan_tinh: true }]);
    expect((await admin.post('/api/students-import/commit').send({ text, start: true }).expect(200)).body.created).toBe(2);
    expect(await prisma.student.findFirst({ where: { fullName: 'Nhập Một' } })).toMatchObject({ homeProvince: 'Đồng Tháp', address: 'Cao Lãnh' });
    expect(await prisma.student.findFirst({ where: { fullName: 'Nhập Hai' } })).toMatchObject({ homeProvince: null });
  });
  it('trang chưa xác nhận: có gợi ý, xác nhận xong thì rời danh sách; buổi DAT sắp tới đổi theo', async () => {
    const id = await mk('Hồ Sơ Cũ', { address: 'Tân Phong, Cai Lậy, Tiền Giang' }), s = await dat(id, 9, { destination: 'Tiền Giang', destinationSrc: `auto:${id}` });
    const row = (await admin.get('/api/diem-den/chua-xac-nhan').expect(200)).body; expect(row.tinh).toContain('Tỉnh khác (ngoài vùng)');
    expect(row.items.find((x: any) => x.id === id)).toMatchObject({ goi_y: 'Tiền Giang' });
    await anon().get('/api/diem-den/chua-xac-nhan').expect(401);
    await admin.post('/api/diem-den/xac-nhan').send({ id, tinh: 'xyz' }).expect(400);
    expect((await admin.post('/api/diem-den/xac-nhan').send({ id, tinh: 'Đồng Tháp' }).expect(201)).body).toMatchObject({ tinh_noi_o: 'Đồng Tháp', buoi_doi: 1 });
    expect((await admin.get('/api/diem-den/chua-xac-nhan').expect(200)).body.items.some((x: any) => x.id === id)).toBe(false);
    expect((await ses(s)).destination).toBe('Đồng Tháp'); await prisma.session.delete({ where: { id: s } });
  });
});

describe('Điểm đến buổi DAT', () => {
  it('đặt qua link: buổi có điểm đến Đồng Tháp; người thứ hai cùng tỉnh thấy buổi ghép, tỉnh khác thì không; thầy nhận tin có tỉnh và chỗ đón', async () => {
    const a = await mk('Link Đồng Tháp', { homeProvince: 'Đồng Tháp', phone: '0945190358', pickupSpot: 'chợ Cao Lãnh' }), b = await mk('Cùng Tỉnh', { homeProvince: 'Đồng Tháp' }), c = await mk('Khác Tỉnh', { homeProvince: 'An Giang' });
    const t = await linkOf(a), days = await daysOf(t), day = days[days.length - 1], w = day.items[0], part = partOf(w.start);
    expect(w.options[0].diem_den).toBe('Đồng Tháp'); expect((await book(t, day.date, part)).ok).toBe(true);
    const s = await prisma.session.findFirstOrThrow({ where: { studentId: a } }); expect(s).toMatchObject({ destination: 'Đồng Tháp', destinationSrc: `auto:${a}` });
    const tin = await prisma.notification.findFirstOrThrow({ where: { recipientRole: 'giao_vien', recipientId: ids.gv }, orderBy: { id: 'desc' } });
    expect(tin.message).toContain('Điểm đến: Đồng Tháp'); expect(tin.message).toContain('chợ Cao Lãnh');
    const opt = async (id: number) => (await daysOf(await linkOf(id))).find((d) => d.date === day.date)?.items.find((x: any) => x.start === s.startTime)?.options ?? [];
    expect((await opt(b)).some((o: any) => o.group && o.diem_den === 'Đồng Tháp')).toBe(true); expect((await opt(c)).some((o: any) => o.group)).toBe(false);
    expect((await book(await linkOf(b), day.date, part)).ok).toBe(true); expect((await ses(s.id)).destination).toBe('Đồng Tháp');
    ids.a = a; ids.s = s.id;
  });
  it('lịch: tỉnh khác → cần nhân viên chọn điểm đến; chọn tay thì hết cờ và không bị gán lại', async () => {
    const x = await mk('Ngoài Vùng', { homeProvince: 'Tỉnh khác (ngoài vùng)' }), day = addDays(today, 6), cfg = (await admin.get(`/api/calendar/config?ngay=${day}`).expect(200)).body;
    const r = await admin.post('/api/calendar/write').send({ calendar_action: 'save', operation_token: cfg.token, giao_vien_id: ids.gv, xe_id: ids.xe, ngay: day, gio_bat_dau: '07:30', gio_ket_thuc: '11:00', loai: 'Thực hành', hang_muc: 'duong_truong', hoc_vien_id: x, diem_den: '' });
    expect([200, 201]).toContain(r.status); const e = r.body.event; expect(e).toMatchObject({ can_chon_diem_den: true, destination: '' });
    const r2 = await admin.post('/api/calendar/write').send({ calendar_action: 'save', id: e.id, operation_token: r.body.operation_token, revision: e.revision, giao_vien_id: ids.gv, xe_id: ids.xe, ngay: day, gio_bat_dau: '07:30', gio_ket_thuc: '11:00', loai: 'Thực hành', hang_muc: 'duong_truong', hoc_vien_id: x, diem_den: 'An Giang' });
    expect(r2.body.event.can_chon_diem_den).toBeUndefined(); expect(await ses(e.id)).toMatchObject({ destination: 'An Giang', destinationSrc: 'tay' });
    await admin.post('/api/diem-den/xac-nhan').send({ id: x, tinh: 'Đồng Tháp' }).expect(201); expect((await ses(e.id)).destination).toBe('An Giang');
  });
  it('lên bản mới: gán lại một lần các buổi đang Cần Thơ, giữ buổi đã chọn tỉnh; trang Lịch liệt kê; chạy lại không đổi', async () => {
    const a = await mk('Buổi Cũ', { homeProvince: 'Đồng Tháp' }), s1 = await dat(a, 20), s2 = await dat(a, 21, { destination: 'An Giang' }), s3 = await dat(await mk('Buổi Cần Thơ', { homeProvince: 'Cần Thơ' }), 22), cu = await dat(a, -2), svc = app.get(DiemDenService);
    const r = await svc.ganLaiMotLan(); expect(r.doi).toEqual([expect.objectContaining({ id: s1, tu: 'Cần Thơ', den: 'Đồng Tháp' })]);
    expect((await ses(s1)).destination).toBe('Đồng Tháp'); expect((await ses(s2)).destination).toBe('An Giang'); expect((await ses(s3)).destination).toBeNull(); expect((await ses(cu)).destination).toBeNull();
    expect((await admin.get('/api/diem-den/vua-doi').expect(200)).body.items).toHaveLength(1);
    await prisma.session.update({ where: { id: s1 }, data: { destination: null, destinationSrc: 'tay' } }); await svc.ganLaiMotLan(); expect((await ses(s1)).destination).toBeNull();
    await admin.post('/api/diem-den/an').expect(201); expect((await admin.get('/api/diem-den/vua-doi').expect(200)).body.items).toEqual([]);
    await prisma.session.deleteMany({ where: { id: { in: [s1, s2, s3, cu] } } });
  });
});

describe('Vị trí đón và sheet LLV', () => {
  it('vi-tri-don: kiểm tra dữ liệu, lưu vào hồ sơ, bỏ qua tin cũ; tom-tat trả tỉnh nơi ở và vị trí đón', async () => {
    const id = ids.a, U = '/api/n8n/hoc-vien/vi-tri-don'; await anon().post(U).send({ hv_id: hv(id), noi_dung: 'x' }).expect(401);
    await post(U, { hv_id: hv(id), noi_dung: '', lat: null, lng: null }).expect(400); await post(U, { hv_id: hv(id), noi_dung: 'x', lat: 10, lng: null }).expect(400); await post(U, { hv_id: hv(999999), noi_dung: 'x' }).expect(404);
    expect((await post(U, { hv_id: hv(id), noi_dung: 'chợ Cao Lãnh, gần cây xăng', lat: 10.45, lng: 105.63, luc: '2026-12-29T10:00:00+07:00' }).expect(200)).body).toMatchObject({ ok: true, da_luu: true });
    expect((await post(U, { hv_id: hv(id), noi_dung: 'tin cũ', lat: null, lng: null, luc: '2026-12-28T10:00:00+07:00' }).expect(200)).body.da_luu).toBe(false);
    const tt = (await get(`/api/n8n/hoc-vien/tom-tat?hv_id=${hv(id)}`)).body;
    expect(tt).toMatchObject({ tinh_noi_o: 'Đồng Tháp', tinh_noi_o_da_xac_nhan: true, vi_tri_don: { noi_dung: 'chợ Cao Lãnh, gần cây xăng', lat: 10.45 } });
    const s = await ses(ids.s), b = (await get(`/api/n8n/buoi-hoc?ngay=${s.date.toISOString().slice(0, 10)}`).expect(200)).body.buoi.find((x: any) => x.hv_id === hv(id)); expect(b).toMatchObject({ diem_den: 'Đồng Tháp', tinh_noi_o: 'Đồng Tháp' });
  });
  it('đồng bộ: dòng DAT có " → Đồng Tháp", ghi chú ô đủ hai học viên; chạy lại không báo lỗi đọc; đổi chỗ đón thì ghi lại ghi chú', async () => {
    const svc = app.get(SheetSyncService), prev = svc.client, grids: Record<string, string[][]> = {}, notes: Record<string, string[][]> = {};
    for (const ym of new Set(Array.from({ length: 70 }, (_, i) => addDays(today, i - 7).slice(0, 7)))) { const y = +ym.slice(0, 4), m = +ym.slice(5), rows: string[][] = [['', 'Buổi', 'Thầy Chín', 'Thầy Hai', 'Thầy Ba']]; for (let d = 1; d <= new Date(y, m, 0).getDate(); d++) rows.push([`T2 (${d}/${m})`, 'Sáng'], ['', 'Chiều'], ['', 'Tối']); grids[`LLV T${m}.${String(y % 100).padStart(2, '0')}`] = rows; }
    svc.client = { configured: () => true, serviceEmail: () => '', tabs: async () => Object.keys(grids).map((title) => ({ title, merges: [] })), values: async (_i, t) => grids[t].map((r) => [...r]), write: async (_i, t, es) => { for (const e of es) (grids[t][e.row] ??= [])[e.col] = e.value; }, notes: async (_i, t) => notes[t] ?? [], writeNotes: async (_i, t, es) => { for (const e of es) ((notes[t.title] ??= [])[e.row] ??= [])[e.col] = e.note; } } as SheetsApi;
    try {
      await admin.put('/api/sheet-sync').send({ enabled: true, spreadsheetId: 'DiemDenSheet1234567890abcdefghij', delayMin: 0 }).expect(200);
      const run = async () => (await admin.post('/api/sheet-sync/run').expect(201)).body; let r = await run(); expect(r).toMatchObject({ ok: true }); expect(r.conflicts).toEqual([]);
      const all = () => Object.values(grids).flat(2).join('\n'), nt = () => Object.values(notes).flat(2).filter(Boolean).join('\n===\n');
      expect(all()).toMatch(/\| DAT \| Link Đồng Tháp \|.* → Đồng Tháp/);
      expect(nt()).toContain('Link Đồng Tháp - 0945190358\nTỉnh: Đồng Tháp · ĐC: chưa có\nĐón: chợ Cao Lãnh, gần cây xăng'); expect(nt()).toContain('Cùng Tỉnh - chưa có SĐT\nTỉnh: Đồng Tháp · ĐC: chưa có\nĐón: chưa báo, thầy liên hệ');
      r = await run(); expect(r).toMatchObject({ ok: true, written: 0, removed: 0, noted: 0, conflicts: [], pending: 0 });
      await post('/api/n8n/hoc-vien/vi-tri-don', { hv_id: hv(ids.a), noi_dung: 'bến xe Cao Lãnh', lat: null, lng: null }).expect(200); await run(); expect(nt()).toContain('Đón: bến xe Cao Lãnh'); expect(nt()).not.toContain('gần cây xăng');
    } finally { svc.client = prev; }
  });
});
