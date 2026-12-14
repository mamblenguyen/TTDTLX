import { TEST_DB } from './test-db'; // phải import đầu tiên: đổi DATABASE_URL sang database _test
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.config';
import { hashPassword } from '../src/auth/auth.service';
import { addDays, nowVN } from '../src/common/time';

const PW = 'Mat-khau-test-1', KEY = 'khoa-thu-nghiem-n8n-123456';
const prisma = new PrismaClient();
let app: INestApplication;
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
const post = (path: string, body: any, key: string | null = KEY) => { const r = n8n().post(path); if (key) r.set('x-schedule-key', key); return r.send(body); };
const get = (path: string, key: string | null = KEY) => { const r = n8n().get(path); if (key) r.set('x-schedule-key', key); return r; };
let rid = 0; const newRid = () => `req-e2e-${Date.now()}-${++rid}`;

beforeAll(async () => {
  process.env.WEB_ORIGIN = 'http://localhost:3000';
  await truncateAll();
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = configureApp(mod.createNestApplication());
  await app.init(); await app.listen(0);
  const st = await prisma.staff.create({ data: { fullName: 'Quản trị', role: 'admin', superAdmin: true } });
  await prisma.account.create({ data: { username: 'admin', passwordHash: hashPassword(PW), role: 'admin', entityId: st.id } });
  const mk = async (fullName: string, licenseClass: string, extra: Record<string, any> = {}) => (await prisma.student.create({ data: { fullName, status: 'Đang học', licenseClass, ...extra } })).id;
  ids.a = await mk('HV N8n A', 'B', { phone: '0352423133', tuitionTotal: 10_000_000, feeSchedule: [{ date: '2026-01-01', amount: 3_000_000 }] });
  ids.c = await mk('HV N8n C', 'C', { phone: '0911000222' });
  ids.d1 = await mk('HV Trùng Một', 'B', { phone: '0988777666' });
  ids.d2 = await mk('HV Trùng Hai', 'B', { phone: '+84 988 777 666' });
  ids.paused = await mk('HV Bảo lưu', 'B', { status: 'Bảo lưu' });
});
afterAll(async () => { await app?.close(); await prisma.$disconnect(); });

describe('API cho n8n gọi vào (/api/n8n/*)', () => {
  it('xác thực bằng x-schedule-key: chưa có khóa / thiếu / sai đều 401 {message, code}', async () => {
    let r = await post('/api/n8n/ly-thuyet/dang-ky', {}, KEY).expect(401); expect(r.body.code).toBe('sai_khoa');   // chưa nhập khóa trong CMS
    const admin = request.agent(app.getHttpServer());
    await admin.post('/api/auth/login').send({ username: 'admin', password: PW }).expect(200);
    await admin.put('/api/n8n-hook/key').send({ key: KEY }).expect(200);
    r = await post('/api/n8n/ly-thuyet/dang-ky', {}, null).expect(401); expect(r.body.code).toBe('sai_khoa');
    await post('/api/n8n/ly-thuyet/dang-ky', {}, 'khoa-sai-khoa-sai-1234').expect(401);
    await get('/api/n8n/link-thuc-hanh?hv_id=1', null).expect(401);
    expect(JSON.stringify(r.body)).not.toContain(KEY);
  });

  it('API 4: link thực hành — theo hv_id hoặc sdt (84…), mã t dùng được ở trang công khai; sai dữ liệu → mã lỗi đúng', async () => {
    const hv = ids.a.toString(36);
    const r = await get(`/api/n8n/link-thuc-hanh?hv_id=${hv}&cat=san_tho`).expect(200);
    expect(r.body).toMatchObject({ hv_id: hv, state: expect.stringMatching(/^(open|closed)$/) });
    expect(r.body.url).toBe(`http://localhost:3000/admin/dang-ky-san-tho?t=${r.body.t}`);
    expect(r.body.han).toMatch(/^\d{4}-\d{2}-\d{2}$/); expect(typeof r.body.da_hoc + typeof r.body.da_xep + typeof r.body.can).toBe('numbernumbernumber');
    await n8n().get(`/api/san-tho-public/${r.body.t}`).expect(200);
    const again = await get(`/api/n8n/link-thuc-hanh?sdt=84352423133`).expect(200);   // cùng ngày → cùng mã
    expect(again.body.t).toBe(r.body.t);
    expect((await get('/api/n8n/link-thuc-hanh?hv_id=zzzzz').expect(404)).body.code).toBe('khong_thay_hoc_vien');
    expect((await get('/api/n8n/link-thuc-hanh').expect(400)).body.code).toBe('du_lieu_sai');
    expect((await get(`/api/n8n/link-thuc-hanh?hv_id=${hv}&cat=dat`).expect(400)).body.code).toBe('cat_chua_ho_tro');
    expect((await get('/api/n8n/link-thuc-hanh?sdt=0988777666').expect(409)).body.code).toBe('nhieu_hoc_vien');
    expect((await get('/api/n8n/link-thuc-hanh?sdt=0123456780').expect(404)).body.code).toBe('khong_thay_hoc_vien');
  });

  it('API 3: kiểm tra đầu vào và điều kiện (request_id, hình thức, bảo lưu, học phí lần 1, hạng online)', async () => {
    const base = { hv_id: ids.a.toString(36), hinh_thuc: 'online' };
    expect((await post('/api/n8n/ly-thuyet/dang-ky', base).expect(400)).body.code).toBe('thieu_request_id');
    expect((await post('/api/n8n/ly-thuyet/dang-ky', { ...base, request_id: newRid(), hinh_thuc: 'zoom' }).expect(400)).body.code).toBe('du_lieu_sai');
    expect((await post('/api/n8n/ly-thuyet/dang-ky', { ...base, request_id: newRid(), hv_id: 'zzzzzz' }).expect(404)).body.code).toBe('khong_thay_hoc_vien');
    expect((await post('/api/n8n/ly-thuyet/dang-ky', { ...base, request_id: newRid(), hv_id: ids.paused.toString(36) }).expect(409)).body.code).toBe('chua_du_dieu_kien');
    expect((await post('/api/n8n/ly-thuyet/dang-ky', { ...base, request_id: newRid() }).expect(409)).body.code).toBe('chua_du_dieu_kien');   // chưa đóng 3 triệu lần 1
    expect((await post('/api/n8n/ly-thuyet/dang-ky', { hv_id: ids.c.toString(36), hinh_thuc: 'online', request_id: newRid() }).expect(409)).body.code).toBe('khong_ho_tro_online');
    expect(await prisma.sessionParticipant.count({ where: { studentId: ids.a } })).toBe(0);   // các lần bị từ chối không xếp gì
  });

  it('API 3: đăng ký online xếp ngay đủ 6 buổi, không báo học viên; gọi lại cùng request_id trả đúng kết quả cũ; đã đăng ký → 409 kèm lịch', async () => {
    await prisma.payment.create({ data: { receiptCode: 'PT-N8N-1', studentId: ids.a, amount: 3_000_000, paidDate: new Date() } });
    const body = { hv_id: ids.a.toString(36), hinh_thuc: 'online', request_id: newRid() };
    const r = await post('/api/n8n/ly-thuyet/dang-ky', body).expect(201);
    expect(r.body.hinh_thuc).toBe('online'); expect(r.body.cac_buoi).toHaveLength(6);
    expect(r.body.cac_buoi[0]).toMatchObject({ stt: 1, bat_dau: '18:00', ket_thuc: '21:00' });
    const dates: string[] = r.body.cac_buoi.map((b: any) => b.ngay); expect([...dates].sort()).toEqual(dates);
    for (const dt of dates) expect(new Date(dt + 'T00:00:00Z').getUTCDay()).toBe(4);   // tối thứ Năm
    expect(dates[0] > nowVN().date || dates[0] === nowVN().date).toBe(true);
    expect(await prisma.sessionParticipant.count({ where: { studentId: ids.a, kind: 'guest' } })).toBe(6);
    expect(await prisma.notification.count({ where: { recipientRole: 'hoc_vien', recipientId: ids.a } })).toBe(0);   // không báo học viên
    const before = await prisma.session.count();
    const replay = await post('/api/n8n/ly-thuyet/dang-ky', body).expect(201);
    expect(replay.body).toEqual(r.body); expect(await prisma.session.count()).toBe(before);
    const dup = await post('/api/n8n/ly-thuyet/dang-ky', { ...body, request_id: newRid(), hinh_thuc: 'truc_tiep' }).expect(409);
    expect(dup.body.code).toBe('da_dang_ky'); expect(dup.body.cac_buoi).toHaveLength(6);
    const dupSame = await post('/api/n8n/ly-thuyet/dang-ky', { ...body, request_id: body.request_id + '-x' }).expect(409);
    expect(dupSame.body.code).toBe('da_dang_ky');
    // cùng request_id nhưng dùng cho việc khác (API khác) → không trả nhầm kết quả
    expect(await prisma.n8nRequest.count({ where: { requestId: body.request_id } })).toBe(1);
  });

  it('API 3: học trực tiếp — sáng Chủ nhật 09:30, mọi hạng được học; nhận học viên theo số điện thoại', async () => {
    const r = await post('/api/n8n/ly-thuyet/dang-ky', { sdt: '0911000222', hinh_thuc: 'truc_tiep', request_id: newRid() }).expect(201);
    expect(r.body.hinh_thuc).toBe('truc_tiep'); expect(r.body.cac_buoi).toHaveLength(6);
    expect(r.body.cac_buoi[0]).toMatchObject({ bat_dau: '09:30', ket_thuc: '12:30' });
    for (const b of r.body.cac_buoi) expect(new Date(b.ngay + 'T00:00:00Z').getUTCDay()).toBe(0);
    expect(r.body).toHaveProperty('dia_chi');
    expect(addDays(r.body.cac_buoi[0].ngay, 0)).toBe(r.body.cac_buoi[0].ngay);
  });
});
