import { TEST_DB } from './test-db'; // phải import đầu tiên: đổi DATABASE_URL sang database _test
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.config';
import { hashPassword } from '../src/auth/auth.service';
import { addDays, dateToDb, nowVN } from '../src/common/time';

/** Nhân viên, thầy thấy "biển số · tên thường gọi"; học viên, link công khai chỉ thấy biển số. */
const PW = 'Mat-khau-test-1', BIEN = '65C-186.65', NHAN = '65C-186.65 · Xe tải Jac', prisma = new PrismaClient(), ids: Record<string, number> = {}, day = addDays(nowVN().date, 3);
let app: INestApplication; const as: Record<string, ReturnType<typeof request.agent>> = {};
const buoi = (o: any) => prisma.session.create({ data: { type: 'Thực hành', category: 'san_tho', startTime: '07:30', endTime: '11:00', ...o, date: dateToDb(o.date), participants: { create: (o.hv ?? []).map((studentId: number) => ({ studentId, kind: 'participant' })) }, hv: undefined } as any });

beforeAll(async () => {
  process.env.WEB_ORIGIN = 'http://localhost:3000';
  const [{ db }] = await prisma.$queryRaw<{ db: string }[]>`SELECT DATABASE() AS db`;
  if (!/_test$/.test(db) || db !== TEST_DB) throw new Error(`Từ chối xóa dữ liệu: database hiện tại là "${db}".`);
  const tables = await prisma.$queryRaw<{ t: string }[]>`SELECT TABLE_NAME AS t FROM information_schema.tables WHERE table_schema = DATABASE() AND TABLE_NAME <> '_prisma_migrations'`;
  await prisma.$transaction(async (tx) => { await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 0'); try { for (const { t } of tables) await tx.$executeRawUnsafe(`TRUNCATE TABLE \`${t}\``); } finally { await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 1'); } }, { timeout: 60000, maxWait: 30000 });
  app = configureApp((await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication()); await app.init(); await app.listen(0);
  const mk = async (fullName: string, role: string, username: string, specialty: string | null = null) => { const s = await prisma.staff.create({ data: { fullName, role, teacherType: role === 'giao_vien' ? 'Cả hai' : null, specialty } }); await prisma.account.create({ data: { username, passwordHash: hashPassword(PW), role, entityId: s.id } }); return s.id; };
  await mk('Quản trị', 'admin', 'qt'); await mk('Sắp lịch', 'sap_lich', 'sl'); ids.gv = await mk('Thầy Một', 'giao_vien', 'gv', 'C1');
  ids.hv = (await prisma.student.create({ data: { fullName: 'Học Viên Một', status: 'Đang học', licenseClass: 'C1' } })).id;
  await prisma.account.create({ data: { username: 'hv', passwordHash: hashPassword(PW), role: 'hoc_vien', entityId: ids.hv } });
  for (const x of ['qt', 'sl', 'gv', 'hv']) { as[x] = request.agent(app.getHttpServer()); await as[x].post('/api/auth/login').send({ username: x, password: PW }).expect(200); }
});
afterAll(async () => { await app?.close(); await prisma.$disconnect(); });

it('lưu tên thường gọi; sửa ô khác không làm mất tên', async () => {
  ids.xe = (await as.qt.post('/api/vehicles').send({ plateNumber: BIEN, licenseClass: 'C1' }).expect(201)).body.id;
  await as.qt.patch(`/api/vehicles/${ids.xe}`).send({ name: ' Xe tải Jac ' }).expect(200);
  await as.qt.patch(`/api/vehicles/${ids.xe}`).send({ note: 'x' }).expect(200);
  expect((await as.qt.get(`/api/vehicles/${ids.xe}`).expect(200)).body).toMatchObject({ plateNumber: BIEN, name: 'Xe tải Jac' });
  await buoi({ date: day, teacherId: ids.gv, vehicleId: ids.xe, studentId: ids.hv });
});
const lich = async (x: string) => (await as[x].get(`/api/calendar/config?ngay=${day}`).expect(200)).body;
it('nhân viên và thầy thấy cả biển số lẫn tên', async () => {
  for (const x of ['qt', 'sl', 'gv']) {
    const c = await lich(x); expect(c.events.find((e: any) => e.vehicle_id === ids.xe).vehicle_name).toBe(NHAN);
    expect(c.vehicles.find((v: any) => v.id === ids.xe).name).toContain(NHAN);
  }
  const b = (await as.sl.get(`/api/board?date=${day}`).expect(200)).body; expect(b.sessions[0].vehicle_name).toBe(NHAN); expect(b.vehicles[0].name).toBe(NHAN);
  expect((await as.sl.get('/api/practice/san-tho-groups').expect(200)).body.items[0].plate).toBe(NHAN);
  expect((await as.qt.get(`/api/tien-do/${ids.hv}`).expect(200)).body.upcoming[0].vehicle).toBe(NHAN);
});
it('học viên và link công khai chỉ thấy biển số', async () => {
  const c = await lich('hv'); expect(c.events.find((e: any) => e.vehicle_id === ids.xe).vehicle_name).toBe(BIEN); expect(JSON.stringify(c)).not.toContain('Jac');
  const t = new URL((await as.sl.get(`/api/san-tho-link/${ids.hv}?cat=san_tho`).expect(200)).body.url).searchParams.get('t')!;
  const p = JSON.stringify((await request(app.getHttpServer()).get(`/api/san-tho-public/${t}/calendar?from=${day}&to=${day}`).expect(200)).body); expect(p).toContain(BIEN); expect(p).not.toContain('Jac');
});
