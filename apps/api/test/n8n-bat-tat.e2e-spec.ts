import { TEST_DB } from './test-db'; // phải import đầu tiên: đổi DATABASE_URL sang database _test
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.config';
import { hashPassword } from '../src/auth/auth.service';
import { addDays, dateToDb, nowVN } from '../src/common/time';

/** Yêu cầu BE 22/12 (R1, R6, R7, R8, R9, R12, R13): việc mới mặc định TẮT, bật từng loại, hồ sơ thử, link thực hành, bằng về. */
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

beforeAll(async () => {
  process.env.WEB_ORIGIN = 'http://localhost:3000';
  await truncateAll();
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = configureApp(mod.createNestApplication());
  await app.init(); await app.listen(0);
  const st = await prisma.staff.create({ data: { fullName: 'Quản trị', role: 'admin', superAdmin: true } });
  await prisma.account.create({ data: { username: 'admin', passwordHash: hashPassword(PW), role: 'admin', entityId: st.id } });
  admin = request.agent(app.getHttpServer());
  await admin.post('/api/auth/login').send({ username: 'admin', password: PW }).expect(200);
  await admin.put('/api/n8n-hook/key').send({ key: KEY }).expect(200);
  ids.course = (await prisma.course.create({ data: { title: 'B (test R)', licenseClass: 'B', curriculum: [
    { id: 'lt', ten: 'Lý thuyết', loai: 'ly_thuyet_online', so_luong: 120, don_vi: 'gio', bat_buoc: true },
    { id: 'st', ten: 'Sân thô', loai: 'san_tho', so_luong: 2, don_vi: 'buoi', bat_buoc: true },
    { id: 'dat', ten: 'DAT', loai: 'duong_truong', so_luong: 4, don_vi: 'gio', bat_buoc: true },
  ] as any } })).id;
  const mk = async (fullName: string, extra: Record<string, any> = {}) => (await prisma.student.create({ data: { fullName, status: 'Đang học', licenseClass: 'B', courseId: ids.course, ...extra } })).id;
  ids.chua = await mk('HV Chưa Có Lịch LT', { phone: '0955000001' });
  ids.xong = await mk('HV Xong Lý Thuyết', { phone: '0955000002', data: { theory: { endDate: addDays(nowVN().date, -3), startDate: addDays(nowVN().date, -40) } } });
  ids.bs = await mk('HV Chờ Bổ Sung', { phone: '0955000003', status: 'Chờ bổ sung' });
  ids.bang = await mk('HV Bằng Về', { phone: '0955000004', status: 'Đã thi đạt' });
  ids.bang2 = await mk('HV Bằng Về Hai', { phone: '0955000005', status: 'Đã thi đạt' });
});
afterAll(async () => { await app?.close(); await prisma.$disconnect(); });

const daGui = (body: any) => n8n().post('/api/n8n/da-gui').set('x-schedule-key', KEY).send(body);
let rq = 0; const rid = () => `req-bt-${Date.now()}-${++rq}`;

describe('B1: công tắc từng loại tin', () => {
  it('mặc định bật các loại cũ + nhac_buoi_hoc, hoi_tk_treo_gio, canh_bao_tien_do; API 1 trả loai_tat', async () => {
    const r = (await admin.get('/api/n8n-rules').expect(200)).body;
    expect(r.loaiBat).toMatchObject({ nhac_buoi_hoc: true, hoi_tk_treo_gio: true, canh_bao_tien_do: true, moi_ly_thuyet: true });
    expect(r.boQuaNgay).toBe(7);
    const b = (await get('/api/n8n/viec-can-nhan').expect(200)).body;
    expect(b.loai_tat).toEqual(expect.arrayContaining(['nhan_bang', 'bo_sung_ho_so']));
    expect(b.loai_tat).not.toContain('moi_ly_thuyet');
  });
  it('tắt nhac_buoi_hoc thì API 6 trả []; bật lại thì trả bình thường', async () => {
    const ngay = addDays(nowVN().date, 2);
    await setBat({ nhac_buoi_hoc: false });
    const off = (await get(`/api/n8n/buoi-hoc?ngay=${ngay}`).expect(200)).body; expect(off.buoi).toEqual([]);
    await setBat({ nhac_buoi_hoc: true });
    expect((await get(`/api/n8n/buoi-hoc?ngay=${ngay}`).expect(200)).body.buoi).toBeInstanceOf(Array);
  });
  it('bật lại một loại KHÔNG gửi bù: bằng báo về trước lúc bật không xuất hiện; bằng báo sau khi bật thì có', async () => {
    await admin.post(`/api/students/${ids.bang}/bang-ve`).send({ on: true }).expect(201);   // lúc này nhan_bang đang tắt
    await new Promise((r) => setTimeout(r, 30));
    await setBat({ nhan_bang: true });
    expect(mine(await jobs(), ids.bang, 'nhan_bang')).toHaveLength(0);
    await new Promise((r) => setTimeout(r, 30));
    await admin.post(`/api/students/${ids.bang2}/bang-ve`).send({ on: true }).expect(201);
    expect(mine(await jobs(), ids.bang2, 'nhan_bang')).toHaveLength(1);
    await setBat({ nhan_bang: false });
    expect((await get('/api/n8n/viec-can-nhan').expect(200)).body.loai_tat).toContain('nhan_bang');
  });
});

describe('B2: API 2 nhận trạng thái bo_qua', () => {
  it('bo_qua → việc không trả lại; ly_do sai → 400; việc đã gửi không bị đổi; hết hạn thì trả lại', async () => {
    await setBat({ bo_sung_ho_so: true });
    const j = mine(await jobs(), ids.bs, 'bo_sung_ho_so'); expect(j).toHaveLength(1);
    const code = j[0].ma_viec, hv = j[0].hv_id;
    expect((await daGui({ request_id: rid(), ma_viec: code, hv_id: hv, trang_thai: 'bo_qua', ly_do: 'khong_ro' }).expect(400)).body.code).toBe('du_lieu_sai');
    expect((await daGui({ request_id: rid(), ma_viec: code, hv_id: hv, trang_thai: 'khac' }).expect(400)).body.code).toBe('du_lieu_sai');
    const body = { request_id: rid(), ma_viec: code, hv_id: hv, trang_thai: 'bo_qua', ly_do: 'tat_trong_n8n' };
    expect((await daGui(body).expect(200)).body).toEqual({ ok: true });
    expect((await daGui(body).expect(200)).body).toEqual({ ok: true });   // gọi lại cùng request_id
    expect(mine(await jobs(), ids.bs, 'bo_sung_ho_so')).toHaveLength(0);
    // CMS: tình trạng hiển thị "bo_qua" kèm lý do
    const st = (await admin.get('/api/n8n-tinh-trang').expect(200)).body;
    const l = st.loai.find((x: any) => x.ma === 'bo_sung_ho_so');
    expect(l.dem.bo_qua).toBe(1); expect(l.ds.bo_qua[0]).toMatchObject({ ten: 'HV Chờ Bổ Sung', ghi_chu: 'Tắt trong n8n' });
    // hết 7 ngày thì việc được tạo lại
    await prisma.n8nJob.update({ where: { jobCode: code }, data: { sentAt: new Date(Date.now() - 8 * 86400e3) } });
    expect(mine(await jobs(), ids.bs, 'bo_sung_ho_so')).toHaveLength(1);
    await setBat({ bo_sung_ho_so: false });
  });
  it('đổi boQuaNgay ở CMS; báo đã gửi thành công rồi thì bo_qua không đè lại', async () => {
    expect((await admin.put('/api/n8n-rules').send({ boQuaNgay: 3 }).expect(200)).body.boQuaNgay).toBe(3);
    expect((await admin.put('/api/n8n-rules').send({ loaiBat: {} }).expect(200)).body.boQuaNgay).toBe(3);   // thiếu khóa thì giữ
    await admin.put('/api/n8n-rules').send({ boQuaNgay: 7 }).expect(200);
    const code = `nhan_bang:${ids.bang.toString(36)}:1`;
    await daGui({ request_id: rid(), ma_viec: code, hv_id: ids.bang.toString(36), kenh: 'zbs', ok: true }).expect(200);
    await daGui({ request_id: rid(), ma_viec: code, hv_id: ids.bang.toString(36), trang_thai: 'bo_qua', ly_do: 'tat_trong_n8n' }).expect(200);
    expect((await prisma.n8nJob.findUnique({ where: { jobCode: code } }))!.channel).toBe('zbs');
  });
});

describe('B3: tình trạng tin theo ngày (CMS)', () => {
  it('đếm theo trạng thái, ZBS tính phí, danh sách học viên; chỉ nhân viên văn phòng xem; ngày sai → 400', async () => {
    const st = (await admin.get('/api/n8n-tinh-trang').expect(200)).body;
    expect(st.ngay).toBe(nowVN().date); expect(st.tong_zbs).toBeGreaterThanOrEqual(1);
    const nb = st.loai.find((x: any) => x.ma === 'nhan_bang');
    expect(nb.dem.da_zbs).toBe(1); expect(nb.ds.da_zbs[0]).toMatchObject({ ten: 'HV Bằng Về' }); expect(nb.tat).toBe(true);
    await admin.get('/api/n8n-tinh-trang?ngay=xx').expect(400);
    await n8n().get('/api/n8n-tinh-trang').expect(401);
  });
});
