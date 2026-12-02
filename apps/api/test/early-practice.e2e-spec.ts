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
const ids: Record<string, number> = {};
const d = (n: number) => addDays(nowVN().date, n);
const mins = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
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

/** Kiểm tra trùng lịch ĐỘC LẬP với code của hệ thống: giáo viên, xe, học viên không được ở hai buổi chồng giờ. */
async function overlaps(): Promise<string[]> {
  const rows = await prisma.session.findMany({ where: { date: { gte: dateToDb(d(0)) } }, include: { participants: true } });
  const who = (r: any) => new Set<number>([...(r.studentId ? [r.studentId] : []), ...r.participants.filter((p: any) => p.kind !== 'excluded').map((p: any) => p.studentId)]);
  const out: string[] = [];
  for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) {
    const a = rows[i], b = rows[j];
    if (dbToDate(a.date) !== dbToDate(b.date) || !(mins(a.startTime) < mins(b.endTime) && mins(b.startTime) < mins(a.endTime))) continue;
    if (a.teacherId && a.teacherId === b.teacherId) out.push(`thầy ${a.teacherId}: #${a.id} và #${b.id}`);
    if (a.vehicleId && a.vehicleId === b.vehicleId) out.push(`xe ${a.vehicleId}: #${a.id} và #${b.id}`);
    const wa = who(a); for (const x of who(b)) if (wa.has(x)) out.push(`học viên ${x}: #${a.id} và #${b.id}`);
  }
  return out;
}
let sched: Awaited<ReturnType<typeof login>>;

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
  ids.sched = await mk('Sắp lịch', 'sap_lich', 'sl1'); ids.t1 = await mk('Thầy Một', 'giao_vien', 'gv1'); ids.t2 = await mk('Thầy Hai', 'giao_vien', 'gv2');
  ids.v1 = (await prisma.vehicle.create({ data: { plateNumber: '65A-111.11', licenseClass: 'B' } })).id;
  ids.v2 = (await prisma.vehicle.create({ data: { plateNumber: '65A-222.22', licenseClass: 'B' } })).id;
  ids.course = (await prisma.course.create({ data: { title: 'B (test học sớm)', licenseClass: 'B', curriculum: [
    { id: 'sh', ten: 'Sa hình', loai: 'sa_hinh', so_luong: 2, don_vi: 'buoi', bat_buoc: true },
    { id: 'dat', ten: 'DAT', loai: 'duong_truong', so_luong: 4, don_vi: 'gio', bat_buoc: true },
  ] as any } })).id;
  sched = await login('sl1');
});
afterAll(async () => { await app?.close(); await prisma.$disconnect(); });

const mkStudent = (name: string, phone: string, extra: any = {}) => prisma.student.create({ data: { fullName: name, status: 'Đang học', licenseClass: 'B', courseId: ids.course, phone, ...extra } }).then((s) => s.id);

describe('Học thực hành sớm trong lúc học lý thuyết (sân thô, sa hình)', () => {
  it('chưa được xếp lý thuyết thì không bật được; đang học lý thuyết mà chưa bật thì không vào danh sách chờ', async () => {
    ids.e = await mkStudent('HV Học Sớm', '0944000001'); ids.f = await mkStudent('HV Chưa Bật', '0944000002');
    expect((await sched.post(`/api/practice/early/${ids.e}`).send({ on: true }).expect(400)).body.message).toMatch(/duyệt lịch lý thuyết/);
    await sched.post('/api/theory/approve').send({ items: [{ studentId: ids.e, mode: 'online' }, { studentId: ids.f, mode: 'online' }] }).expect(201);
    const q = (await sched.get('/api/practice/queue').expect(200)).body.items.map((x: any) => x.id);
    expect(q).not.toContain(ids.e); expect(q).not.toContain(ids.f);
    expect((await sched.get('/api/practice/theory-students').expect(200)).body.items.map((x: any) => x.id).sort()).toEqual([ids.e, ids.f].sort());
  });

  it('bật học sớm: vào danh sách chờ, chỉ còn nội dung sa hình (không có DAT)', async () => {
    await sched.post(`/api/practice/early/${ids.e}`).send({ on: true }).expect(201);
    const row = (await sched.get('/api/practice/queue').expect(200)).body.items.find((x: any) => x.id === ids.e);
    expect(row).toMatchObject({ early: true, access: 'early' });
    expect(row.needs.map((n: any) => n.text).join(' ')).toMatch(/sa hình/i); expect(row.needs.map((n: any) => n.text).join(' ')).not.toMatch(/đường trường|DAT/i);
  });

  it('chặn đúng ở mọi đường xếp: học sớm không xếp được DAT; chưa bật thì không xếp được gì', async () => {
    const body = (studentId: number, category: string, start: string) => ({ studentId, category, date: d(5), start, end: `${String(+start.slice(0, 2) + 2).padStart(2, '0')}:00`, teacherId: ids.t1, vehicleId: ids.v1 });
    expect((await sched.post('/api/practice/schedule').send(body(ids.e, 'duong_truong', '08:00')).expect(400)).body.message).toMatch(/chỉ xếp được sân thô và sa hình/);
    expect((await sched.post('/api/practice/schedule').send(body(ids.f, 'sa_hinh', '08:00')).expect(400)).body.message).toMatch(/chưa được bật học thực hành sớm/);
    await sched.post('/api/practice/schedule').send(body(ids.e, 'sa_hinh', '08:00')).expect(201);   // sa hình thì được
    const plan = (await sched.post('/api/practice/plan').send({ studentIds: [ids.f], days: 14 }).expect(201)).body;
    expect(plan.items).toHaveLength(0); expect(plan.skipped[0].reason).toMatch(/Chưa xong lý thuyết/);
    const conf = (await sched.post('/api/practice/plan/confirm').send({ items: [{ key: 'p1', studentId: ids.e, category: 'duong_truong', date: d(6), start: '08:00', end: '10:00', teacherId: ids.t1, vehicleId: ids.v1 }] }).expect(201)).body;
    expect(conf.okCount).toBe(0); expect(conf.results[0].message).toMatch(/chỉ xếp được sân thô và sa hình/);   // xếp gói cũng bị chặn ở phía máy chủ
  });

  it('học viên tự đặt giờ trên app: học sớm chỉ đặt được sân thô, sa hình; chưa bật thì khóa hết', async () => {
    for (const [id, phone] of [[ids.e, '0944000001'], [ids.f, '0944000002']] as const) await prisma.account.create({ data: { username: phone, passwordHash: hashPassword(PW), role: 'hoc_vien', entityId: id } });
    const e = (await (await login('0944000001')).get('/api/booking/items').expect(200)).body.items;
    expect(e.sa_hinh.status).not.toBe('locked'); expect(e.duong_truong.status).toBe('locked'); expect(e.duong_truong.note).toMatch(/xong lý thuyết/);
    const f = (await (await login('0944000002')).get('/api/booking/items').expect(200)).body.items;
    expect(Object.values(f).every((x: any) => x.status === 'locked')).toBe(true);
  });

  it('xếp lý thuyết không được đè lên buổi thực hành đã có của học viên', async () => {
    const th = await prisma.session.findFirstOrThrow({ where: { type: 'Lý thuyết', participants: { some: { studentId: ids.e, kind: 'guest' } } }, orderBy: { date: 'asc' } });
    ids.g = await mkStudent('HV Trùng Giờ', '0944000003');
    await prisma.session.create({ data: { date: th.date, startTime: th.startTime, endTime: th.endTime, type: 'Thực hành', category: 'sa_hinh', teacherId: ids.t2, vehicleId: ids.v2, studentId: ids.g, participants: { create: [{ studentId: ids.g, kind: 'participant' }] } } });
    const r = await sched.post('/api/theory/approve').send({ items: [{ studentId: ids.g, mode: 'online' }] }).expect(201);
    expect(r.body.failCount).toBe(1); expect(r.body.results[0].message).toMatch(/trùng giờ học lý thuyết/);
    expect(await prisma.sessionParticipant.count({ where: { studentId: ids.g, kind: 'guest' } })).toBe(0);   // không xếp dở
  });

  it('Chạy tự động toàn bộ với nhiều học viên: không trùng thầy, xe, học viên; học sớm không có DAT; lịch lý thuyết không bị đè', async () => {
    const full: number[] = [];
    for (let i = 0; i < 8; i++) full.push(await mkStudent(`HV Xong LT ${i}`, `095500000${i}`, { data: { theory: { mode: 'online', count: 6, startDate: '2026-01-05', endDate: '2026-02-09', endTime: '21:00', enrolledAt: new Date().toISOString() } } }));
    const early2 = await mkStudent('HV Học Sớm 2', '0944000009'); await sched.post('/api/theory/approve').send({ items: [{ studentId: early2, mode: 'online' }] }).expect(201);
    await sched.post(`/api/practice/early/${early2}`).send({ on: true }).expect(201);
    const r = (await sched.post('/api/auto-run').send({ days: 21 }).expect(201)).body;
    expect(r.practice.sessions).toBeGreaterThan(0);
    expect(r.check.conflicts).toEqual([]);   // lưới an toàn của hệ thống
    expect(await overlaps()).toEqual([]);    // kiểm tra độc lập trong test
    const datOfEarly = await prisma.session.count({ where: { category: 'duong_truong', OR: [{ studentId: { in: [ids.e, early2] } }, { participants: { some: { studentId: { in: [ids.e, early2] }, kind: 'participant' } } }] } });
    expect(datOfEarly).toBe(0);   // học sớm: không có DAT nào
    const again = (await sched.post('/api/auto-run').send({ days: 21 }).expect(201)).body;
    expect(again.practice.sessions).toBe(0); expect(again.check.conflicts).toEqual([]); expect(await overlaps()).toEqual([]);
  });

  it('tắt học sớm và hết lý thuyết: DAT mở lại', async () => {
    await sched.post(`/api/practice/early/${ids.e}`).send({ on: false }).expect(201);
    expect((await sched.get('/api/practice/queue').expect(200)).body.items.map((x: any) => x.id)).not.toContain(ids.e);
    await prisma.student.update({ where: { id: ids.e }, data: { data: { theory: { mode: 'online', count: 6, startDate: '2026-01-05', endDate: '2026-02-09', endTime: '21:00', enrolledAt: new Date().toISOString() } } } });
    const row = (await sched.get('/api/practice/queue').expect(200)).body.items.find((x: any) => x.id === ids.e);
    expect(row).toMatchObject({ early: false, access: 'full' });
    expect(row.needs.map((n: any) => n.text).join(' ')).toMatch(/đường trường|DAT/i);
  });
});
