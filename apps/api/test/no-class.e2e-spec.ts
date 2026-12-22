import { TEST_DB } from './test-db'; // phải import đầu tiên: đổi DATABASE_URL sang database _test
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.config';
import { hashPassword } from '../src/auth/auth.service';
import { addDays, dateToDb, dbToDate, nowVN } from '../src/common/time';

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
let sched: Awaited<ReturnType<typeof login>>, teacher: Awaited<ReturnType<typeof login>>, teacher2: Awaited<ReturnType<typeof login>>;

beforeAll(async () => {
  await truncateAll();
  await prisma.dataVersion.create({ data: { moduleName: 'option:practice_config', entityId: 0, actionName: 'set', snapshot: { chuaCoLichLyThuyet: 'mo' } as any, accountId: 0 } });   // các test cũ dùng học viên chưa có lịch lý thuyết (R1 mặc định đóng)
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = configureApp(mod.createNestApplication());
  await app.init(); await app.listen(0);
  const mk = async (fullName: string, role: string, username: string) => {
    const s = await prisma.staff.create({ data: { fullName, role, teacherType: role === 'giao_vien' ? 'Cả hai' : null, specialty: role === 'giao_vien' ? 'B' : null } });
    await prisma.account.create({ data: { username, passwordHash: hashPassword(PW), role, entityId: s.id } });
    return s.id;
  };
  ids.sched = await mk('Sắp lịch', 'sap_lich', 'sl1'); ids.t1 = await mk('Thầy Một', 'giao_vien', 'gv1'); ids.t2 = await mk('Thầy Hai', 'giao_vien', 'gv2');
  ids.v1 = (await prisma.vehicle.create({ data: { plateNumber: '65A-111.11', licenseClass: 'B' } })).id;
  ids.v2 = (await prisma.vehicle.create({ data: { plateNumber: '65A-222.22', licenseClass: 'B' } })).id;
  ids.a = (await prisma.student.create({ data: { fullName: 'HV Không Lớp A', status: 'Đang học', licenseClass: 'B' } })).id;
  ids.b = (await prisma.student.create({ data: { fullName: 'HV Không Lớp B', status: 'Đang học', licenseClass: 'B' } })).id;
  sched = await login('sl1'); teacher = await login('gv1'); teacher2 = await login('gv2');
});
afterAll(async () => { await app?.close(); await prisma.$disconnect(); });

describe('Lớp là tùy chọn khi xếp thực hành', () => {
  it('xếp buổi thực hành cho học viên KHÔNG có lớp', async () => {
    const r = await sched.post('/api/practice/schedule').send({ studentId: ids.a, category: 'sa_hinh', date: d(3), start: '08:00', end: '10:00', teacherId: ids.t1, vehicleId: ids.v1 }).expect(201);
    ids.s1 = r.body.session.id;
    const row = await prisma.session.findUniqueOrThrow({ where: { id: ids.s1 }, include: { participants: true } });
    expect(row.classId).toBeNull(); expect(row.participants.map((p) => p.studentId)).toEqual([ids.a]);
  });
  it('vẫn chặn trùng thầy / xe / học viên, và không báo trùng oan với buổi của học viên khác', async () => {
    await sched.post('/api/practice/schedule').send({ studentId: ids.b, category: 'sa_hinh', date: d(3), start: '08:30', end: '10:30', teacherId: ids.t1, vehicleId: ids.v2 }).expect(400);   // trùng thầy
    await sched.post('/api/practice/schedule').send({ studentId: ids.b, category: 'sa_hinh', date: d(3), start: '08:30', end: '10:30', teacherId: ids.t2, vehicleId: ids.v1 }).expect(400);   // trùng xe
    await sched.post('/api/practice/schedule').send({ studentId: ids.a, category: 'sa_hinh', date: d(3), start: '09:00', end: '11:00', teacherId: ids.t2, vehicleId: ids.v2 }).expect(400);   // trùng chính học viên
    // buổi lý thuyết chung (không lớp) của học viên A cùng giờ KHÔNG được coi là trùng với học viên B
    const th = await prisma.session.create({ data: { classId: null, date: dateToDb(d(4)), startTime: '08:00', endTime: '10:00', type: 'Lý thuyết', category: 'ly_thuyet', data: { theory: true, mode: 'offline' }, participants: { create: [{ studentId: ids.a, kind: 'guest' }] } } });
    expect(th.id).toBeGreaterThan(0);
    await sched.post('/api/practice/schedule').send({ studentId: ids.b, category: 'sa_hinh', date: d(4), start: '08:00', end: '10:00', teacherId: ids.t2, vehicleId: ids.v2 }).expect(201);
  });
  it('gợi ý lịch cho học viên không lớp: dùng mọi thầy thực hành, không còn cảnh báo "chưa xếp lớp"', async () => {
    const r = await sched.get(`/api/practice/suggest/${ids.a}?loai=sa_hinh&dur=120&days=7`).expect(200);
    expect(String(r.body.warning)).not.toMatch(/xếp lớp/);
  });
  it('giáo viên thấy và điểm danh được buổi không lớp do mình dạy, và mở được hồ sơ học viên đó', async () => {
    const past = await prisma.session.create({ data: { classId: null, date: dateToDb(d(-1)), startTime: '08:00', endTime: '10:00', type: 'Thực hành', category: 'sa_hinh', teacherId: ids.t1, vehicleId: ids.v1, studentId: ids.a, participants: { create: [{ studentId: ids.a, kind: 'participant' }] } } });
    const m = await teacher.get(`/api/sessions/${past.id}/attendance`).expect(200);
    expect(JSON.stringify(m.body)).toContain('HV Không Lớp A');
    await teacher.post(`/api/sessions/${past.id}/attendance`).send({ entries: [{ studentId: ids.a, status: 'co_mat' }] }).expect(201);
    await teacher.get(`/api/students/${ids.a}`).expect(200);
    await teacher2.get(`/api/students/${ids.a}`).expect(403);   // thầy khác không dạy học viên này thì không xem được
    const t = await teacher.get('/api/attendance/table').expect(200);
    expect(JSON.stringify(t.body)).toBeDefined();
  });
  it('hộp thoại Xếp lịch: không chọn lớp vẫn thấy học viên không lớp và lưu được sân thô nhiều học viên', async () => {
    const cfg = (await sched.get('/api/calendar/config').expect(200)).body;
    const names = cfg.students.map((x: any) => x.name);
    expect(names).toEqual(expect.arrayContaining(['HV Không Lớp A', 'HV Không Lớp B']));   // trước đây chỉ liệt kê học viên đã có lớp
    const w = await sched.post('/api/calendar/write').send({ operation_token: cfg.token, calendar_action: 'save', lop_id: '', loai: 'Thực hành', hang_muc: 'san_tho', ngay: d(8), gio_bat_dau: '14:00', gio_ket_thuc: '15:30', giao_vien_id: ids.t1, xe_id: ids.v1, noi_dung: 'Sân thô', participants_csv: `${ids.a},${ids.b}`, grp_mode: 'pick' });
    expect([200, 201]).toContain(w.status);
    const row = await prisma.session.findFirstOrThrow({ where: { category: 'san_tho', date: dateToDb(d(8)) }, include: { participants: true } });
    expect(row.classId).toBeNull(); expect(row.participants.filter((p) => p.kind === 'participant').map((p) => p.studentId).sort()).toEqual([ids.a, ids.b].sort());
  });

  it('học viên KHÔNG có lớp vẫn tự đặt giờ và tự đề nghị đổi giờ trên app; người sắp lịch phụ trách duyệt một bước là chốt', async () => {
    const course = await prisma.course.create({ data: { title: 'B (test đặt giờ)', licenseClass: 'B', curriculum: [{ id: 'sh', ten: 'Sa hình', loai: 'sa_hinh', so_luong: 4, don_vi: 'buoi', bat_buoc: true }] as any } });
    const stu = await prisma.student.create({ data: { fullName: 'HV Tự Đặt Giờ', status: 'Đang học', licenseClass: 'B', courseId: course.id, ownerId: ids.sched, phone: '0922000001' } });
    await prisma.account.create({ data: { username: '0922000001', passwordHash: hashPassword(PW), role: 'hoc_vien', entityId: stu.id } });
    const me = await login('0922000001');
    const items = (await me.get('/api/booking/items').expect(200)).body;
    expect(items.error ?? '').toBe(''); expect(items.items.sa_hinh.status).toBe('open');   // trước đây báo "chưa được xếp vào lớp"
    const date = d(12);
    const free = (await me.get(`/api/booking/slots?date=${date}&duration=60&hang_muc=sa_hinh`).expect(200)).body;
    expect(free.slots.length).toBeGreaterThan(0);
    const pick = (sl: any) => `${sl.teacher}|${sl.vehicle}|${sl.date}|${sl.start}|${sl.end}`;
    const b = await me.post('/api/booking/book').send({ hangMuc: 'sa_hinh', slot: pick(free.slots[0]) }).expect(201);
    const ok = await sched.post(`/api/booking/${b.body.id}/review`).send({ approve: true, stage: 'scheduler' }).expect(201);
    expect(JSON.stringify(ok.body)).toBeDefined();
    const made = await prisma.session.findFirstOrThrow({ where: { studentId: stu.id, category: 'sa_hinh' } });
    expect(made.classId).toBeNull(); expect(made.startTime).toBe(free.slots[0].start);
    // đề nghị đổi giờ buổi vừa xếp sang một khung khác cùng thời lượng
    const free2 = (await me.get(`/api/booking/slots?date=${d(13)}&source=${made.id}`).expect(200)).body;
    expect(free2.slots.length).toBeGreaterThan(0);
    const mv = await me.post('/api/booking/move').send({ sourceSessionId: made.id, slot: pick(free2.slots[0]) }).expect(201);
    await sched.post(`/api/booking/${mv.body.id}/review`).send({ approve: true, stage: 'scheduler' }).expect(201);
    const moved = await prisma.session.findUniqueOrThrow({ where: { id: made.id } });
    expect(dbToDate(moved.date)).toBe(d(13));
  });
});
