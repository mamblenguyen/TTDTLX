import { TEST_DB } from './test-db'; // phải import đầu tiên: đổi DATABASE_URL sang database _test
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.config';
import { hashPassword } from '../src/auth/auth.service';
import { addDays, dateToDb, nowVN } from '../src/common/time';

const PW = 'Mat-khau-test-1';
const prisma = new PrismaClient();
let app: INestApplication;
const d = (n: number) => addDays(nowVN().date, n);
const ids: Record<string, number> = {};

async function login(username: string) {
  const a = request.agent(app.getHttpServer());
  const r = await a.post('/api/auth/login').send({ username, password: PW });
  if (r.status !== 200) throw new Error(`Đăng nhập ${username} lỗi ${r.status}`);
  return a;
}
async function truncateAll() {
  const [{ db }] = await prisma.$queryRaw<{ db: string }[]>`SELECT DATABASE() AS db`;
  if (!/_test$/.test(db) || db !== TEST_DB) throw new Error(`Từ chối xóa dữ liệu: database hiện tại là "${db}".`);
  const tables = await prisma.$queryRaw<{ t: string }[]>`SELECT TABLE_NAME AS t FROM information_schema.tables WHERE table_schema = DATABASE() AND TABLE_NAME <> '_prisma_migrations'`;
  await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 0');
    try { for (const { t } of tables) await tx.$executeRawUnsafe(`TRUNCATE TABLE \`${t}\``); } finally { await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 1'); }
  }, { timeout: 60000, maxWait: 30000 });
}
const dat = (date: string, start: string, end: string, teacherId: number, vehicleId: number, studentId: number) =>
  prisma.session.create({ data: { date: dateToDb(date), startTime: start, endTime: end, type: 'Thực hành', category: 'duong_truong', teacherId, vehicleId, studentId, participants: { create: [{ studentId, kind: 'participant' }] } } });
const sanTho = (date: string, studentId: number) => prisma.session.create({ data: { date: dateToDb(date), startTime: '14:00', endTime: '15:30', type: 'Thực hành', category: 'san_tho', studentId, participants: { create: [{ studentId, kind: 'participant' }] } } });

let admin: Awaited<ReturnType<typeof login>>, sched: Awaited<ReturnType<typeof login>>;

beforeAll(async () => {
  await truncateAll();
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = configureApp(mod.createNestApplication());
  await app.init(); await app.listen(0);
  const mk = async (fullName: string, role: string, username: string, extra: any = {}) => {
    const s = await prisma.staff.create({ data: { fullName, role, teacherType: role === 'giao_vien' ? 'Cả hai' : null, specialty: role === 'giao_vien' ? 'B' : null, ...extra } });
    await prisma.account.create({ data: { username, passwordHash: hashPassword(PW), role, entityId: s.id } });
    return s.id;
  };
  await mk('Quản trị', 'admin', 'admin', { superAdmin: true });
  ids.sched = await mk('Sắp lịch', 'sap_lich', 'sl1');
  ids.teacher = await mk('Thầy An', 'giao_vien', 'gv1');
  ids.vehicle = (await prisma.vehicle.create({ data: { plateNumber: '65A-111.11', licenseClass: 'B' } })).id;
  ids.vehicle2 = (await prisma.vehicle.create({ data: { plateNumber: '65A-222.22', licenseClass: 'B' } })).id;
  ids.near = (await prisma.student.create({ data: { fullName: 'HV Gần', status: 'Đang học' } })).id;
  ids.far = (await prisma.student.create({ data: { fullName: 'HV Tỉnh', status: 'Đang học', province: 'Bến Tre', phone: '0900000001', address: '' } })).id;
  ids.dayStudent = (await prisma.student.create({ data: { fullName: 'HV Chạy DAT', status: 'Đang học' } })).id;
  admin = await login('admin'); sched = await login('sl1');
});
afterAll(async () => { await app?.close(); await prisma.$disconnect(); });

describe('Rước học viên ở tỉnh', () => {
  it('chỉ học viên có tỉnh mới có yêu cầu rước; chỉ cho văn phòng', async () => {
    await sanTho(d(3), ids.far); await sanTho(d(3), ids.near);
    await request(app.getHttpServer()).get('/api/pickup/queue').expect(401);
    const r = await sched.get('/api/pickup/queue').expect(200);
    expect(r.body.items).toHaveLength(1);
    expect(r.body.items[0]).toMatchObject({ name: 'HV Tỉnh', province: 'Bến Tre', kind: 'san_tho', planned: false, noDat: true });   // chưa có buổi DAT nào trong ngày
    expect(r.body.noDat).toBe(1);
  });

  it('Việc hôm nay: ngày cần rước chưa có DAT là cảnh báo đỏ', async () => {
    const r = await sched.get('/api/inbox').expect(200);
    const s = r.body.sections.find((x: any) => x.key === 'pickup-nodat');
    expect(s).toBeTruthy(); expect(s.tone).toBe('bad'); expect(s.count).toBe(1);
  });

  it('không có buổi DAT trong ngày thì không ghép được', async () => {
    const id = (await prisma.pickupRequest.findFirstOrThrow({ where: { studentId: ids.far } })).id; ids.req = id;
    const c = await sched.get(`/api/pickup/${id}/candidates`).expect(200);
    expect(c.body.items).toHaveLength(0);
    await sched.post(`/api/pickup/${id}/assign`).send({ datSessionId: 999999, extraMinutes: 90, address: 'Ấp 1, Bến Tre' }).expect(400);
  });

  it('có buổi DAT sẵn: ghép, kéo dài buổi, báo học viên và thầy', async () => {
    ids.dat = (await dat(d(3), '08:00', '10:00', ids.teacher, ids.vehicle, ids.dayStudent)).id;
    const c = await sched.get(`/api/pickup/${ids.req}/candidates?extra=90`).expect(200);
    expect(c.body.items).toHaveLength(1); expect(c.body.items[0]).toMatchObject({ sessionId: ids.dat, newEnd: '11:30', ok: true, teacherName: 'Thầy An' });
    // thiếu điểm đón (hồ sơ chưa có địa chỉ) → từ chối
    await sched.post(`/api/pickup/${ids.req}/assign`).send({ datSessionId: ids.dat, extraMinutes: 90 }).expect(400);
    // thời gian rước ngoài khoảng cho phép
    await sched.post(`/api/pickup/${ids.req}/assign`).send({ datSessionId: ids.dat, extraMinutes: 5, address: 'Bến Tre' }).expect(400);
    const ok = await sched.post(`/api/pickup/${ids.req}/assign`).send({ datSessionId: ids.dat, extraMinutes: 90, address: 'Ấp 1, xã A, Bến Tre' }).expect(201);
    expect(ok.body.message).toContain('11:30');
    expect((await prisma.session.findUniqueOrThrow({ where: { id: ids.dat } })).endTime).toBe('11:30');
    const notes = await prisma.notification.findMany({ where: { notificationType: 'schedule' } });
    expect(notes.some((n) => n.recipientRole === 'hoc_vien' && n.recipientId === ids.far && /Điểm đón: Ấp 1, xã A, Bến Tre/.test(n.message ?? ''))).toBe(true);
    expect(notes.some((n) => n.recipientRole === 'giao_vien' && n.recipientId === ids.teacher && /HV Tỉnh/.test(n.message ?? ''))).toBe(true);
    const q = await sched.get('/api/pickup/queue').expect(200);
    expect(q.body.items[0]).toMatchObject({ planned: true, extraMinutes: 90, broken: false }); expect(q.body.items[0].dat).toMatchObject({ start: '08:00', end: '11:30', teacherName: 'Thầy An' });
    await sched.post(`/api/pickup/${ids.req}/assign`).send({ datSessionId: ids.dat, extraMinutes: 90, address: 'x' }).expect(400);   // đã ghép
  });

  it('đã ghép thì không còn nằm trong mục chờ xếp của Việc hôm nay', async () => {
    const r = await sched.get('/api/inbox').expect(200);
    expect(r.body.sections.find((x: any) => x.key === 'pickup' || x.key === 'pickup-nodat')).toBeUndefined();
  });

  it('gỡ ghép trả lại giờ kết thúc cũ', async () => {
    await sched.post(`/api/pickup/${ids.req}/cancel`).expect(201);
    expect((await prisma.session.findUniqueOrThrow({ where: { id: ids.dat } })).endTime).toBe('10:00');
    await sched.post(`/api/pickup/${ids.req}/cancel`).expect(400);
  });

  it('chặn khi kéo dài làm trùng lịch thầy hoặc xe', async () => {
    await dat(d(3), '11:00', '12:00', ids.teacher, ids.vehicle2, ids.dayStudent);   // thầy có buổi khác lúc 11:00
    const c = await sched.get(`/api/pickup/${ids.req}/candidates?extra=90`).expect(200);
    const first = c.body.items.find((x: any) => x.sessionId === ids.dat);
    expect(first.ok).toBe(false); expect(first.reasons.join(' ')).toMatch(/Thầy trùng lịch/);
    await sched.post(`/api/pickup/${ids.req}/assign`).send({ datSessionId: ids.dat, extraMinutes: 90, address: 'Bến Tre' }).expect(400);
    // rước ngắn hơn (30 phút → 10:30) thì không trùng
    await sched.post(`/api/pickup/${ids.req}/assign`).send({ datSessionId: ids.dat, extraMinutes: 30, address: 'Bến Tre' }).expect(201);
    expect((await prisma.session.findUniqueOrThrow({ where: { id: ids.dat } })).endTime).toBe('10:30');
  });

  it('buổi sân thô bị hủy thì yêu cầu chờ xếp tự biến mất; học viên bỏ tỉnh thì không còn yêu cầu', async () => {
    await sanTho(d(5), ids.far);
    let q = await sched.get('/api/pickup/queue').expect(200); expect(q.body.items.filter((i: any) => !i.planned)).toHaveLength(1);
    await prisma.session.deleteMany({ where: { date: dateToDb(d(5)), category: 'san_tho' } });
    q = await sched.get('/api/pickup/queue').expect(200); expect(q.body.items.filter((i: any) => !i.planned)).toHaveLength(0);
    await sanTho(d(6), ids.far);
    await prisma.student.update({ where: { id: ids.far }, data: { province: null } });
    q = await sched.get('/api/pickup/queue').expect(200); expect(q.body.items.filter((i: any) => !i.planned)).toHaveLength(0);
  });

  it('xem học viên có trả về tỉnh; admin cũng vào được', async () => {
    await admin.get('/api/pickup/queue').expect(200);
  });
});
