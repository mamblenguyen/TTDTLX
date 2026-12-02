import { TEST_DB } from './test-db'; // phải import đầu tiên: đổi DATABASE_URL sang database _test
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.config';
import { hashPassword } from '../src/auth/auth.service';

const PW = 'Mat-khau-test-1';
const prisma = new PrismaClient();
let app: INestApplication;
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
let sched: Awaited<ReturnType<typeof login>>, teacher: Awaited<ReturnType<typeof login>>;

beforeAll(async () => {
  await truncateAll();
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = configureApp(mod.createNestApplication());
  await app.init(); await app.listen(0);
  const mk = async (fullName: string, role: string, username: string) => {
    const s = await prisma.staff.create({ data: { fullName, role, teacherType: role === 'giao_vien' ? 'Cả hai' : null, specialty: role === 'giao_vien' ? 'B' : null } });
    await prisma.account.create({ data: { username, passwordHash: hashPassword(PW), role, entityId: s.id } });
    return s.id;
  };
  ids.sched = await mk('Sắp lịch', 'sap_lich', 'sl1'); ids.t1 = await mk('Thầy Một', 'giao_vien', 'gv1'); await mk('Thầy Hai', 'giao_vien', 'gv2');
  await prisma.vehicle.create({ data: { plateNumber: '65A-111.11', licenseClass: 'B' } });
  await prisma.vehicle.create({ data: { plateNumber: '65A-222.22', licenseClass: 'B' } });
  const course = await prisma.course.create({ data: { title: 'B (test chạy tự động)', licenseClass: 'B', curriculum: [{ id: 'sh', ten: 'Sa hình', loai: 'sa_hinh', so_luong: 2, don_vi: 'buoi', bat_buoc: true }] as any } });
  ids.course = course.id;
  // A: đã chọn hình thức lý thuyết, chưa xếp. B: chưa chọn. C: đã xong lý thuyết, cần xếp thực hành.
  ids.a = (await prisma.student.create({ data: { fullName: 'HV A đã chọn', status: 'Đang học', licenseClass: 'B', courseId: course.id, phone: '0933000001', data: { theoryChoice: { mode: 'online', at: new Date().toISOString(), by: 'staff' } } } })).id;
  ids.b = (await prisma.student.create({ data: { fullName: 'HV B chưa chọn', status: 'Đang học', licenseClass: 'B', courseId: course.id, phone: '0933000002' } })).id;
  ids.c = (await prisma.student.create({ data: { fullName: 'HV C xong lý thuyết', status: 'Đang học', licenseClass: 'B', courseId: course.id, phone: '0933000003', data: { theory: { mode: 'online', count: 6, startDate: '2026-01-05', endDate: '2026-02-09', endTime: '21:00', enrolledAt: new Date().toISOString() } } } })).id;
  sched = await login('sl1'); teacher = await login('gv1');
});
afterAll(async () => { await app?.close(); await prisma.$disconnect(); });

describe('Chạy tự động toàn bộ', () => {
  it('chỉ văn phòng được dùng; tổng quan nêu số việc từng giai đoạn', async () => {
    await teacher.get('/api/auto-run/overview').expect(403);
    await teacher.post('/api/auto-run').send({}).expect(403);
    const o = (await sched.get('/api/auto-run/overview').expect(200)).body;
    expect(o.theory).toMatchObject({ ready: 1, noChoice: 1 });   // A đã chọn; B chưa chọn; C đã có lịch lý thuyết nên không chờ duyệt
    expect(o.practice.ready).toBe(1);
  });

  it('chạy toàn bộ: duyệt lý thuyết cho người đã chọn, xếp gói thực hành cho người xong lý thuyết, báo cáo việc còn lại', async () => {
    const r = (await sched.post('/api/auto-run').send({}).expect(201)).body;
    expect(r.theory.approved).toBe(1);
    expect(r.theory.noChoice.map((x: any) => x.name)).toContain('HV B chưa chọn');   // không đoán hình thức thay học viên
    expect(await prisma.sessionParticipant.count({ where: { studentId: ids.a, kind: 'guest' } })).toBe(6);   // A được xếp 6 buổi lý thuyết
    expect(await prisma.sessionParticipant.count({ where: { studentId: ids.b, kind: 'guest' } })).toBe(0);
    expect(r.practice.students).toBe(1); expect(r.practice.sessions).toBe(2);   // C: 2 buổi sa hình
    const mine = await prisma.session.findMany({ where: { studentId: ids.c, category: 'sa_hinh' } });
    expect(mine).toHaveLength(2); expect(mine.every((s) => s.classId === null && s.teacherId && s.vehicleId)).toBe(true);
    expect(r.todo.join(' ')).toContain('chưa chọn hình thức lý thuyết');
    expect(r.pickup).toEqual({ assigned: 0, pending: 0 });
    expect(await prisma.auditLog.count({ where: { moduleName: 'chay-tu-dong' } })).toBe(1);
  });

  it('cấu hình trước khi chạy: sân thô, thầy, giờ, ngày bắt đầu được nhận và ghi vào báo cáo', async () => {
    const r = (await sched.post('/api/auto-run').send({ theory: false, pickup: false, practice: true, days: 7, sanTho: 'none', teacherId: ids.t1, startTime: '09:00', fromDate: '2030-01-01' }).expect(201)).body;
    expect(r.ran).toMatchObject({ practice: true, theory: false, sanTho: 'none', teacherId: ids.t1, startTime: '09:00', fromDate: '2030-01-01' });
    const bad = (await sched.post('/api/auto-run').send({ theory: false, pickup: false, practice: true, sanTho: 'xyz', startTime: 'x', fromDate: 'abc', teacherId: -3 }).expect(201)).body;
    expect(bad.ran.sanTho).toBe('config'); expect(bad.ran.startTime).toBeUndefined(); expect(bad.ran.fromDate).toBeUndefined(); expect(bad.ran.teacherId).toBeUndefined();   // giá trị sai bị bỏ
  });

  it('chạy lại không xếp trùng; có thể tắt từng giai đoạn', async () => {
    const again = (await sched.post('/api/auto-run').send({}).expect(201)).body;
    expect(again.theory.approved).toBe(0); expect(again.practice.sessions).toBe(0);
    expect(await prisma.session.count({ where: { studentId: ids.c, category: 'sa_hinh' } })).toBe(2);
    const only = (await sched.post('/api/auto-run').send({ theory: false, practice: false, pickup: true }).expect(201)).body;
    expect(only.ran).toMatchObject({ theory: false, practice: false, pickup: true });
  });
});
