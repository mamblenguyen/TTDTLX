import { TEST_DB } from './test-db'; // đổi DATABASE_URL sang database _test trước mọi import khác
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.config';

/** Cài đặt lần đầu: database RỖNG → tạo quản trị viên cấp cao đầu tiên. */
const prisma = new PrismaClient(); let app: INestApplication;

beforeAll(async () => {
  const [{ db }] = await prisma.$queryRaw<{ db: string }[]>`SELECT DATABASE() AS db`;
  if (db !== TEST_DB || !/_test$/.test(db)) throw new Error(`Từ chối xóa dữ liệu: database hiện tại là "${db}".`);
  await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 0');
    try { for (const t of ['accounts', 'staff', 'notifications', 'audit_logs']) await tx.$executeRawUnsafe(`TRUNCATE TABLE \`${t}\``); }
    finally { await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 1'); }
  }, { timeout: 60000, maxWait: 30000 });
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = configureApp(mod.createNestApplication()); await app.init();
});
afterAll(async () => { await app?.close(); await prisma.$disconnect(); });

describe('Khởi tạo quản trị viên đầu tiên', () => {
  it('chưa có nhân viên → hasStaff=false; thiếu thông tin / mật khẩu ngắn → 400', async () => {
    expect((await request(app.getHttpServer()).get('/api/auth/status').expect(200)).body.hasStaff).toBe(false);
    const r = await request(app.getHttpServer()).post('/api/auth/bootstrap').send({ fullName: 'Admin', username: 'a', password: '123' }).expect(400);
    expect(r.body.message).toBe('Vui lòng nhập đầy đủ Họ tên, Tên đăng nhập, và Mật khẩu tối thiểu 6 ký tự.');
    await request(app.getHttpServer()).post('/api/auth/bootstrap').send({ fullName: '', username: 'a', password: '123456' }).expect(400);
  });
  it('tạo thành công → đăng nhập luôn, là quản trị cấp cao, lần sau bị từ chối', async () => {
    const a = request.agent(app.getHttpServer());
    const r = await a.post('/api/auth/bootstrap').send({ fullName: 'Quản trị đầu tiên', username: 'chu', password: 'matkhau6' }).expect(200);
    expect(r.body).toMatchObject({ name: 'Quản trị đầu tiên', role: 'admin', superAdmin: true });
    expect(String(r.headers['set-cookie'])).toMatch(/dtlx_token=.*HttpOnly/i);
    await a.get('/api/auth/me').expect(200);
    expect((await request(app.getHttpServer()).get('/api/auth/status').expect(200)).body.hasStaff).toBe(true);
    await request(app.getHttpServer()).post('/api/auth/bootstrap').send({ fullName: 'Kẻ thứ hai', username: 'hai', password: 'matkhau6' }).expect(400);
    await request(app.getHttpServer()).post('/api/auth/login').send({ username: 'chu', password: 'matkhau6' }).expect(200);
  });
});
