import { TEST_DB } from './test-db'; // phải import đầu tiên: đổi DATABASE_URL sang database _test
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.config';
import { hashPassword } from '../src/auth/auth.service';
import { addDays, dateToDb, nowVN } from '../src/common/time';
import { buoiCode } from '../src/common/n8n-jobs';
import http from 'http';
import { N8nXacNhanService } from '../src/n8n/n8n-xac-nhan.service';
import { weekStart } from '../src/common/week-booking';

/** 29/12: webhook hồ sơ mới (ho_so_moi) và tin khai giảng khóa (thong_bao_khoa). */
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
const n8n = () => request(app.getHttpServer());
const get = (path: string) => n8n().get(path).set('x-schedule-key', KEY);
const jobs = async (ngay?: string) => (await get(`/api/n8n/viec-can-nhan${ngay ? `?ngay=${ngay}` : ''}`).expect(200)).body as { viec: any[] };
const mine = (b: { viec: any[] }, id: number, loai?: string) => b.viec.filter((v) => v.hv_id === id.toString(36) && (!loai || v.loai === loai));
const setBat = (loaiBat: Record<string, boolean>) => admin.put('/api/n8n-rules').send({ loaiBat }).expect(200);
const link = async (id: number, cat: string) => (await get(`/api/n8n/link-thuc-hanh?hv_id=${id.toString(36)}&cat=${cat}`).expect(200)).body;

const post = (path: string, body: any) => n8n().post(path).set('x-schedule-key', KEY).send(body);
let rq = 0; const rid = () => `req-xn-${Date.now()}-${++rq}`;
const hv = (id: number) => id.toString(36);
const dmy = (d: string) => d.split('-').reverse().join('/');
const until = async (fn: () => Promise<boolean> | boolean, ms = 4000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };
const setRules = (b: Record<string, any>) => admin.put('/api/n8n-rules').send(b).expect(200);
const row = (loai: string, so_luong: number, don_vi: string) => ({ id: loai, ten: loai, loai, so_luong, don_vi, bat_buoc: true });
const gotHooks: any[] = []; let server: http.Server, hookPort = 0, hookStatus = 200;
const ZB = '4203173465690430001';

async function bookViaLink(studentId: number) {
  const t = (await get(`/api/n8n/link-thuc-hanh?hv_id=${hv(studentId)}&cat=dat`).expect(200)).body.t as string;
  const days = (await n8n().get(`/api/san-tho-public/${t}/days?cat=duong_truong`).expect(200)).body.days as any[];
  const d = days.find((x) => x.date >= addDays(nowVN().date, 2)) ?? days[0], slot = d.items[0], part = slot.start < '12:00' ? 'sang' : slot.start < '17:00' ? 'chieu' : 'toi';
  const r = (await n8n().post(`/api/san-tho-public/${t}/book-parts`).send({ cat: 'duong_truong', parts: [`${d.date}|${part}`] }).expect(201)).body.results[0];
  return { r, date: d.date as string };
}
const sessionOf = (studentId: number) => prisma.session.findFirst({ where: { OR: [{ studentId }, { participants: { some: { studentId, kind: 'participant' } } }], category: 'duong_truong' }, orderBy: { id: 'desc' } });

beforeAll(async () => {
  process.env.WEB_ORIGIN = 'http://localhost:3000'; process.env.N8N_XAC_NHAN_RETRY_MS = '50'; process.env.N8N_HOOK_TIMEOUT_MS = '2000';
  server = http.createServer((req, res) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { gotHooks.push({ headers: req.headers, body: JSON.parse(b || '{}') }); res.statusCode = hookStatus; res.end('{"ok":true}'); }); });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r)); hookPort = (server.address() as any).port;
  await truncateAll();
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = configureApp(mod.createNestApplication());
  await app.init(); await app.listen(0);
  const st = await prisma.staff.create({ data: { fullName: 'Quản trị', role: 'admin', superAdmin: true } });
  await prisma.account.create({ data: { username: 'admin', passwordHash: hashPassword(PW), role: 'admin', entityId: st.id } });
  admin = request.agent(app.getHttpServer());
  await admin.post('/api/auth/login').send({ username: 'admin', password: PW }).expect(200);
  await admin.put('/api/n8n-hook/key').send({ key: KEY }).expect(200);
  ids.gv = (await prisma.staff.create({ data: { fullName: 'Thầy Dũng', role: 'giao_vien', teacherType: 'Cả hai', specialty: 'B' } })).id;
  ids.xe = (await prisma.vehicle.create({ data: { plateNumber: '65A-348.36', licenseClass: 'B' } })).id;
});
afterAll(async () => { await app?.close(); server?.close(); await prisma.$disconnect(); });

const mkHv = async (name: string, phone: string, extra: Record<string, any> = {}) => (await prisma.student.create({ data: { fullName: name, status: 'Đang học', licenseClass: 'B', phone, ...extra } })).id;

describe('ho_so_moi: báo n8n ngay khi tạo hồ sơ', () => {
  const url = () => `http://127.0.0.1:${hookPort}/hook`;
  it('mặc định tắt; bật thì tạo hồ sơ gọi webhook đúng nội dung; báo da_gui thì tính là mời lý thuyết lần 1', async () => {
    gotHooks.length = 0; hookStatus = 200;
    await admin.post('/api/students').send({ fullName: 'Hồ Sơ Mới Tắt', licenseClass: 'B', phone: '0769628650' }).expect(201);
    await new Promise((r) => setTimeout(r, 300)); expect(gotHooks).toHaveLength(0);
    await setRules({ loaiBat: { ho_so_moi: true }, xacNhanLich: { webhookHoSoMoi: url() } });
    const r = await admin.post('/api/students').send({ fullName: 'Hồ Sơ Mới Một', licenseClass: 'B', phone: '0769628651', hoSoThu: true }).expect(201), id = r.body.id as number;
    expect(await until(() => gotHooks.length === 1)).toBe(true);
    const h = gotHooks[0];
    expect(h.headers['x-schedule-key']).toBe(KEY);
    expect(h.body).toMatchObject({ su_kien: 'ho_so_moi', job_id: `ho_so_moi:${hv(id)}:1`, hv_id: hv(id), ho_ten: 'Hồ Sơ Mới Một', sdt: '0769628651', hang: 'B', zalo_id: null, ho_so_thu: true });
    expect(h.body.tao_luc).toMatch(/\+07:00$/);
    // sửa hồ sơ: không gọi lại
    await admin.patch(`/api/students/${id}`).send({ fullName: 'Hồ Sơ Mới Một (sửa)' }).expect(200);
    await new Promise((res) => setTimeout(res, 300)); expect(gotHooks).toHaveLength(1);
    // n8n báo da_gui: ghi lần mời lý thuyết 1
    await post('/api/n8n/da-gui', { request_id: rid(), ma_viec: h.body.job_id, hv_id: hv(id), kenh: 'oa', ok: true }).expect(200);
    expect(await prisma.n8nJob.findUnique({ where: { jobCode: `moi_ly_thuyet:${hv(id)}:1` } })).toMatchObject({ ok: true, kind: 'moi_ly_thuyet', studentId: id });
    expect((await prisma.xacNhanLich.findUnique({ where: { maViec: h.body.job_id } }))!.status).toBe('xong');
  });
  it('hạng A1 không gọi; có Zalo ID chưa gắn nhắn đúng SĐT thì tự gắn và gửi kèm zalo_id', async () => {
    gotHooks.length = 0;
    await admin.post('/api/students').send({ fullName: 'Hạng A1', licenseClass: 'A1', phone: '0769628652' }).expect(201);
    await new Promise((r) => setTimeout(r, 300)); expect(gotHooks).toHaveLength(0);
    await prisma.zaloContact.create({ data: { userId: '9990000000000000001', studentId: 0, following: true, lastInteractAt: new Date(), lastText: 'Em muốn học, sdt em 0769 628 653' } });
    const r = await admin.post('/api/students').send({ fullName: 'Có Zalo Sẵn', licenseClass: 'B', phone: '0769628653' }).expect(201);
    expect(await until(() => gotHooks.length === 1)).toBe(true);
    expect(gotHooks[0].body.zalo_id).toBe('9990000000000000001');
    expect((await prisma.zaloContact.findUnique({ where: { userId: '9990000000000000001' } }))!.studentId).toBe(r.body.id);
  });
  it('webhook lỗi 3 lần thì việc vào API 1 (loai ho_so_moi, cùng ma_viec); n8n báo xong thì hết', async () => {
    gotHooks.length = 0; hookStatus = 500;
    const r = await admin.post('/api/students').send({ fullName: 'Webhook Lỗi', licenseClass: 'B', phone: '0769628654', hoSoThu: true }).expect(201), id = r.body.id as number, ma = `ho_so_moi:${hv(id)}:1`;
    expect(await until(async () => (await prisma.xacNhanLich.findUnique({ where: { maViec: ma } }))?.status === 'api1', 6000)).toBe(true);
    expect(gotHooks.length).toBe(3);
    const v = mine(await jobs(), id, 'ho_so_moi');
    expect(v).toHaveLength(1); expect(v[0].ma_viec).toBe(ma);
    hookStatus = 200;
    await post('/api/n8n/da-gui', { request_id: rid(), ma_viec: ma, hv_id: hv(id), kenh: 'zbs', ok: true }).expect(200);
    expect(mine(await jobs(), id, 'ho_so_moi')).toHaveLength(0);
  });
});

describe('thong_bao_khoa: tin khai giảng của khóa', () => {
  it('nhập ngày mốc rồi bấm gửi: mỗi học viên đang học một việc, có link trường + tài khoản; gửi lại thành đợt mới', async () => {
    const cls = await prisma.class.create({ data: { name: 'C1K46 BXT', licenseClass: 'B', status: 'Đang mở', startDate: dateToDb(nowVN().date), capacity: 30, data: { khoa: { truongId: 1, ltOnline: '2026-12-29', datTu: '2027-01-30', thiThang: '2027-04' } } } });
    const a = await mkHv('Khóa A', '0955770001', { classId: cls.id, cccd: '079111111111' }), b = await mkHv('Khóa B', '0955770002', { classId: cls.id, cccd: '079222222222' });
    await mkHv('Đã nghỉ', '0955770003', { classId: cls.id, status: 'Nghỉ' });
    const empty = await prisma.class.create({ data: { name: 'Lớp trống', licenseClass: 'B', status: 'Đang mở', startDate: dateToDb(nowVN().date), capacity: 30 } });
    await admin.post(`/api/class-form/${empty.id}/gui-tin-khoa`).expect(400);   // chưa có ngày mốc
    const r1 = (await admin.post(`/api/class-form/${cls.id}/gui-tin-khoa`).expect(201)).body;
    expect(r1).toMatchObject({ dot: 1, soHocVien: 2, loaiTinBat: false });
    expect(mine(await jobs(), a, 'thong_bao_khoa')).toHaveLength(0);   // loại tin đang tắt
    await setBat({ thong_bao_khoa: true });
    const va = mine(await jobs(), a, 'thong_bao_khoa');
    expect(va).toHaveLength(1);
    expect(va[0]).toMatchObject({ ma_viec: `thong_bao_khoa:${hv(a)}:${cls.id}-1`, doi_tuong: 'hoc_vien', lan: 1, kenh_gui: 'oa_zbs' });
    expect(va[0].du_lieu).toMatchObject({ khoa: 'C1K46 BXT', ngay_ly_thuyet_online: '2026-12-29', ngay_chay_dat: '2027-01-30', thang_thi: '2027-04', truong: 'Cần Thơ (BXT)', link: 'https://shlxcgdbcantho.huelms.com', ten_dang_nhap: '079111111111', mat_khau: '123456' });
    expect(va[0].du_lieu.tin_nhan).toContain('29/12/2026'); expect(va[0].du_lieu.tin_nhan).toContain('tháng 4/2027');
    expect(mine(await jobs(), b, 'thong_bao_khoa')).toHaveLength(1);
    // n8n báo đã gửi cho A: chỉ còn B
    await post('/api/n8n/da-gui', { request_id: rid(), ma_viec: va[0].ma_viec, hv_id: hv(a), kenh: 'oa', ok: true }).expect(200);
    expect(mine(await jobs(), a, 'thong_bao_khoa')).toHaveLength(0); expect(mine(await jobs(), b, 'thong_bao_khoa')).toHaveLength(1);
    // gửi lại: đợt 2, A nhận lại với mã việc mới
    expect((await admin.post(`/api/class-form/${cls.id}/gui-tin-khoa`).expect(201)).body.dot).toBe(2);
    expect(mine(await jobs(), a, 'thong_bao_khoa')[0].ma_viec).toBe(`thong_bao_khoa:${hv(a)}:${cls.id}-2`);
  });
  it('form lớp trả thông tin khóa (mặc định rỗng) và danh sách trường', async () => {
    const cls = await prisma.class.create({ data: { name: 'Lớp sửa khóa', licenseClass: 'B', status: 'Đang mở', startDate: dateToDb(nowVN().date), capacity: 30 } });
    const f = (await admin.get(`/api/class-form/${cls.id}`).expect(200)).body;
    expect(f.khoa).toMatchObject({ truongId: 0, ltOnline: '', dot: 0 }); expect(f.truongs.map((t: any) => t.name)).toContain('Cần Thơ (BXT)');
  });
});
