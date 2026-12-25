import { TEST_DB } from './test-db'; // phải import đầu tiên: đổi DATABASE_URL sang database _test
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.config';
import { hashPassword } from '../src/auth/auth.service';
import { addDays, dateToDb, nowVN } from '../src/common/time';
import { NotifyService } from '../src/common/notify.service';

const PW = 'Mat-khau-test-1', KEY = 'khoa-thu-nghiem-n8n-moi-truong-thu-123456';
const prisma = new PrismaClient();
let app: INestApplication, notify: NotifyService, admin: ReturnType<typeof request.agent>;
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
const n8n = (path: string) => request(app.getHttpServer()).get(path).set('x-schedule-key', KEY);
const jobs = async () => (await n8n('/api/n8n/viec-can-nhan').expect(200)).body as { che_do_thu: boolean; viec: any[] };
const queued = (id: number) => prisma.zaloTask.findMany({ where: { studentId: id, status: 'pending' } });
const setEnv = (b: any) => admin.put('/api/test-env').send(b);
const deliveries = (key: string) => prisma.notificationDelivery.findMany({ where: { sourceKey: key } });

beforeAll(async () => {
  await truncateAll();
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = configureApp(mod.createNestApplication());
  await app.init(); await app.listen(0);
  notify = app.get(NotifyService);
  const st = await prisma.staff.create({ data: { fullName: 'Quản trị', role: 'admin', superAdmin: true } });
  await prisma.account.create({ data: { username: 'admin', passwordHash: hashPassword(PW), role: 'admin', entityId: st.id } });
  admin = request.agent(app.getHttpServer());
  await admin.post('/api/auth/login').send({ username: 'admin', password: PW }).expect(200);
  await admin.put('/api/n8n-hook/key').send({ key: KEY }).expect(200);
  const mk = async (name: string) => (await prisma.student.create({ data: { fullName: name, status: 'Đang học', licenseClass: 'B', phone: '0900000099' } })).id;
  ids.a = await mk('HV Thử Một Test'); ids.b = await mk('HV Thử Hai Test');
  for (const id of [ids.a, ids.b]) await prisma.account.create({ data: { username: 'hv' + id, passwordHash: hashPassword(PW), role: 'hoc_vien', entityId: id } });
});
afterAll(async () => { await app?.close(); await prisma.$disconnect(); });

describe('Môi trường thử: chỉ hồ sơ thử nhận tin ra ngoài', () => {
  it('mặc định tắt: mọi học viên vào hàng đợi báo Zalo và n8n thấy việc của cả hai', async () => {
    expect((await admin.get('/api/test-env').expect(200)).body).toEqual({ enabled: false, hoSo: '', chanPush: false, moDat: '' });
    await notify.send('hoc_vien', ids.a, 'schedule', 'Đổi lịch', 'Tin A trước khi bật', 'te-a-0');
    await notify.send('hoc_vien', ids.b, 'schedule', 'Đổi lịch', 'Tin B trước khi bật', 'te-b-0');
    expect(await queued(ids.a)).toHaveLength(1); expect(await queued(ids.b)).toHaveLength(1);
    const j = await jobs();
    expect(j.che_do_thu).toBe(false); expect(j.viec.filter((v) => v.loai === 'thong_bao').map((v) => v.hv_id).sort()).toEqual([ids.a.toString(36), ids.b.toString(36)].sort());
  });

  it('kiểm tra khi lưu: bật phải có hồ sơ hợp lệ; chỉ người có quyền Cài đặt; nhân sự xem được trạng thái', async () => {
    expect((await setEnv({ enabled: true, hoSo: '' })).status).toBe(400);
    expect((await setEnv({ enabled: true, hoSo: '!!! ???' })).status).toBe(400);
    expect((await admin.get('/api/test-env').expect(200)).body.enabled).toBe(false);   // lỗi thì không đổi
    await request(app.getHttpServer()).get('/api/test-env').expect(401); await request(app.getHttpServer()).put('/api/test-env').send({}).expect(401);
    expect((await admin.get('/api/test-env/status').expect(200)).body).toEqual({ enabled: false, hoSo: '' });
    const stu = request.agent(app.getHttpServer());
    await stu.post('/api/auth/login').send({ username: 'hv' + ids.a, password: PW }).expect(200);
    await stu.get('/api/test-env').expect(403); await stu.put('/api/test-env').send({ enabled: false }).expect(403); await stu.get('/api/test-env/status').expect(403);
  });

  it('bật: học viên ngoài danh sách không vào hàng đợi, không có việc n8n; hồ sơ thử vẫn bình thường; có dấu vết "bỏ qua"', async () => {
    const on = await setEnv({ enabled: true, hoSo: ids.a.toString(36).toUpperCase() }).expect(200);
    expect(on.body).toEqual({ enabled: true, hoSo: ids.a.toString(36), chanPush: false, moDat: '' });
    expect((await admin.get('/api/test-env/status').expect(200)).body).toEqual({ enabled: true, hoSo: ids.a.toString(36) });
    await notify.send('hoc_vien', ids.a, 'schedule', 'Đổi lịch', 'Tin A trong môi trường thử', 'te-a-1');
    await notify.send('hoc_vien', ids.b, 'schedule', 'Đổi lịch', 'Tin B trong môi trường thử', 'te-b-1');
    expect(await prisma.notification.count({ where: { sourceKey: { in: ['te-a-1', 'te-b-1'] } } })).toBe(2);   // thông báo trong ứng dụng vẫn tạo
    const ta = (await queued(ids.a))[0], tb = (await queued(ids.b))[0];
    expect((ta.items as any[]).map((x) => x.key)).toContain('te-a-1');                                           // A vào hàng đợi như thường (hàng đợi gộp tin cùng loại: tin mới thay tin cũ)
    expect((tb.items as any[]).map((x) => x.key)).toEqual(['te-b-0']);                                          // B: tin mới KHÔNG vào hàng đợi, giữ nguyên tin trước khi bật
    const skip = await deliveries('te-b-1'); expect(skip.some((d) => d.channel === 'moi_truong_thu' && d.status === 'skipped')).toBe(true);
    expect((await deliveries('te-b-1')).some((d) => d.channel === 'push')).toBe(true);                          // mặc định chưa chặn thông báo đẩy
    const j = await jobs();
    expect(j.che_do_thu).toBe(true); expect(j.viec.map((v) => v.hv_id).filter(Boolean)).toEqual([ids.a.toString(36)]);
  });

  it('API buoi-hoc cũng chỉ trả buổi của hồ sơ thử và báo che_do_thu', async () => {
    const ngay = addDays(nowVN().date, 1);
    for (const id of [ids.a, ids.b]) await prisma.session.create({ data: { type: 'Thực hành', category: 'san_tho', date: dateToDb(ngay), startTime: '08:00', endTime: '10:00', studentId: id } });
    const r = (await n8n(`/api/n8n/buoi-hoc?ngay=${ngay}`).expect(200)).body;
    expect(r.che_do_thu).toBe(true); expect(r.buoi.map((x: any) => x.hv_id)).toEqual([ids.a.toString(36)]);
    await setEnv({ enabled: false });
    const all = (await n8n(`/api/n8n/buoi-hoc?ngay=${ngay}`).expect(200)).body;
    expect(all.che_do_thu).toBe(false); expect(all.buoi.map((x: any) => x.hv_id).sort()).toEqual([ids.a.toString(36), ids.b.toString(36)].sort());
    await setEnv({ enabled: true, hoSo: ids.a.toString(36) });
  });

  it('chặn cả thông báo đẩy khi chọn; gửi tay Zalo OA cho học viên ngoài danh sách bị từ chối', async () => {
    await setEnv({ enabled: true, hoSo: ids.a.toString(36), chanPush: true }).expect(200);
    await notify.send('hoc_vien', ids.b, 'schedule', 'Đổi lịch', 'Tin B chặn đẩy', 'te-b-2');
    await notify.send('hoc_vien', ids.a, 'schedule', 'Đổi lịch', 'Tin A không bị chặn đẩy', 'te-a-2');
    expect((await deliveries('te-b-2')).map((d) => d.channel)).toEqual(['moi_truong_thu']);               // không thử đẩy
    expect((await deliveries('te-a-2')).some((d) => d.channel === 'push')).toBe(true);
    const r = await notify.sendZaloOa('hoc_vien', ids.b, 'schedule', 'T', 'M', 'te-b-oa');
    expect(r.sent).toBe(false); expect(String(r.reason)).toContain('Môi trường thử');
  });

  it('tắt: tin cũ của học viên khác lại thấy được; tin mới vào hàng đợi như bình thường', async () => {
    expect((await setEnv({ enabled: false }).expect(200)).body.enabled).toBe(false);
    await notify.send('hoc_vien', ids.b, 'schedule', 'Đổi lịch', 'Tin B sau khi tắt', 'te-b-3');
    expect((await queued(ids.b)).flatMap((t) => (t.items as any[]).map((x) => x.key))).toContain('te-b-3');
    const j = await jobs();
    expect(j.che_do_thu).toBe(false); expect(j.viec.some((v) => v.hv_id === ids.b.toString(36))).toBe(true);
    expect((await admin.get('/api/test-env/status').expect(200)).body.enabled).toBe(false);
  });
});
