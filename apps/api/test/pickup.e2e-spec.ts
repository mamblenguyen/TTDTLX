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
    expect(r.body.items.filter((i: any) => i.chieu === 'di')).toHaveLength(1);
    expect(r.body.items.filter((i: any) => i.chieu === 've')).toHaveLength(1);   // đợt 2: mỗi buổi sân thô có thêm chặng về
    expect(r.body.items[0]).toMatchObject({ name: 'HV Tỉnh', province: 'Bến Tre', kind: 'san_tho', chieu: 'di', planned: false, noDat: true });   // chưa có buổi DAT nào trong ngày
    expect(r.body.pendingReturn).toBe(1);
    expect(r.body.noDat).toBe(1);
  });

  it('Việc hôm nay: ngày cần rước chưa có DAT là cảnh báo đỏ', async () => {
    const r = await sched.get('/api/inbox').expect(200);
    const s = r.body.sections.find((x: any) => x.key === 'pickup-nodat');
    expect(s).toBeTruthy(); expect(s.tone).toBe('bad'); expect(s.count).toBe(1);
  });

  it('không có buổi DAT trong ngày thì không ghép được', async () => {
    const id = (await prisma.pickupRequest.findFirstOrThrow({ where: { chieu: 'di', studentId: ids.far } })).id; ids.req = id;
    const c = await sched.get(`/api/pickup/${id}/candidates`).expect(200);
    expect(c.body.items).toHaveLength(0);
    await sched.post(`/api/pickup/${id}/assign`).send({ datSessionId: 999999, extraMinutes: 90, address: 'Ấp 1, Bến Tre' }).expect(400);
  });

  it('có buổi DAT sẵn: ghép, kéo dài buổi, báo học viên và thầy', async () => {
    ids.dat = (await dat(d(3), '08:00', '10:00', ids.teacher, ids.vehicle, ids.dayStudent)).id;
    const c = await sched.get(`/api/pickup/${ids.req}/candidates?extra=90`).expect(200);
    expect(c.body.items).toHaveLength(1); expect(c.body.items[0]).toMatchObject({ sessionId: ids.dat, newEnd: '11:30', ok: true, teacherName: 'Thầy An' });
    // không nhập thời gian: hệ thống tự tính theo quãng đường (Bến Tre 100 phút một chiều → đi và về 200 phút) và cho biết giờ đón, giờ về, giờ học
    const auto = (await sched.get(`/api/pickup/${ids.req}/candidates`).expect(200)).body.items[0];
    expect(auto).toMatchObject({ ok: true, extra: 200, newEnd: '13:20', arriveAt: '13:20', pickupAt: '11:40', learnAt: '14:00', oneWay: 100 });
    // đón không kịp: về tới 13:50, buổi sân thô 14:00 cần về trước ít nhất 15 phút → không cho ghép
    const late = (await sched.get(`/api/pickup/${ids.req}/candidates?extra=230`).expect(200)).body.items[0];
    expect(late.ok).toBe(false); expect(late.reasons.join(' ')).toContain('về tới trung tâm lúc 13:50');
    await sched.post(`/api/pickup/${ids.req}/assign`).send({ datSessionId: ids.dat, extraMinutes: 230, address: 'Ấp 1, xã A, Bến Tre' }).expect(400);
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
    q.body.items = q.body.items.filter((i: any) => i.chieu === 'di');
    expect(q.body.items[0]).toMatchObject({ planned: true, extraMinutes: 90, broken: false }); expect(q.body.items[0].dat).toMatchObject({ start: '08:00', end: '11:30', teacherName: 'Thầy An' });
    await sched.post(`/api/pickup/${ids.req}/assign`).send({ datSessionId: ids.dat, extraMinutes: 90, address: 'x' }).expect(400);   // đã ghép
  });

  it('thầy và học viên nhìn thẳng vào lịch là biết có rước: kèm tên, điểm đón, SĐT; học viên chỉ thấy phần của mình', async () => {
    const gv = await login('gv1');
    const cfg = (await gv.get('/api/calendar/config').query({ ngay: d(3) }).expect(200)).body;
    const datEv = cfg.events.find((e: any) => e.id === ids.dat);
    expect(datEv.pickups).toHaveLength(1);
    expect(datEv.pickups[0]).toMatchObject({ studentId: ids.far, name: 'HV Tỉnh', phone: '0900000001', address: 'Ấp 1, xã A, Bến Tre', extra: 90, planned: true });   // thầy liên hệ được học viên
    const all = (await sched.get('/api/calendar/config').query({ ngay: d(3) }).expect(200)).body;
    expect(all.events.some((e: any) => e.pickup_source?.some((p: any) => p.studentId === ids.far && p.planned && p.dat?.sessionId === ids.dat))).toBe(true);   // buổi sân thô báo học viên cần rước và đã ghép DAT nào
    // văn phòng thấy như nhau; học viên (tài khoản riêng) chỉ thấy rước của chính mình
    const sa = (await sched.get('/api/calendar/config').query({ ngay: d(3) }).expect(200)).body.events.find((e: any) => e.id === ids.dat);
    expect(sa.pickups).toHaveLength(1);
    await prisma.account.create({ data: { username: 'hvfar', passwordHash: hashPassword(PW), role: 'hoc_vien', entityId: ids.far } });
    await prisma.account.create({ data: { username: 'hvnear', passwordHash: hashPassword(PW), role: 'hoc_vien', entityId: ids.near } });
    const mine = (await (await login('hvfar')).get('/api/calendar/config').query({ ngay: d(3) }).expect(200)).body;
    const mySan = mine.events.filter((e: any) => e.pickup_source?.length);
    expect(mySan.length).toBeGreaterThan(0); expect(mySan.every((e: any) => e.pickup_source.every((p: any) => p.studentId === ids.far))).toBe(true);
    expect(mine.events.every((e: any) => !e.pickups)).toBe(true);   // học viên không thấy danh sách người khác được đón
    const other = (await (await login('hvnear')).get('/api/calendar/config').query({ ngay: d(3) }).expect(200)).body;
    expect(other.events.every((e: any) => !e.pickups && !e.pickup_source)).toBe(true);
    const home = (await (await login('hvfar')).get('/api/portal').expect(200)).body;
    expect(home.upcoming.some((x: any) => x.pickup?.studentId === ids.far)).toBe(true);   // Tổng quan học viên cũng có thông tin rước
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
    let q = await sched.get('/api/pickup/queue').expect(200); expect(q.body.items.filter((i: any) => !i.planned && i.chieu === 'di')).toHaveLength(1);
    await prisma.session.deleteMany({ where: { date: dateToDb(d(5)), category: 'san_tho' } });
    q = await sched.get('/api/pickup/queue').expect(200); expect(q.body.items.filter((i: any) => !i.planned && i.chieu === 'di')).toHaveLength(0);
    await sanTho(d(6), ids.far);
    await prisma.student.update({ where: { id: ids.far }, data: { province: null } });
    q = await sched.get('/api/pickup/queue').expect(200); expect(q.body.items.filter((i: any) => !i.planned && i.chieu === 'di')).toHaveLength(0);
  });

  it('xem học viên có trả về tỉnh; admin cũng vào được', async () => {
    await admin.get('/api/pickup/queue').expect(200);
  });
});

describe('Hủy buổi: học viên và thầy luôn được báo (kể cả buổi thực hành không thuộc lớp nào)', () => {
  it('hủy buổi sân thô không có lớp qua Lịch: báo học viên trong buổi và thầy; hủy buổi DAT đang có rước: báo người được rước', async () => {
    const cal = async () => (await sched.get('/api/calendar/config').query({ ngay: d(9) }).expect(200)).body;
    const hv = await prisma.student.create({ data: { fullName: 'HV Hủy buổi', status: 'Đang học', phone: '0900000099' } });
    const san = await sanTho(d(9), hv.id); await prisma.session.update({ where: { id: san.id }, data: { teacherId: ids.teacher, vehicleId: ids.vehicle2 } });
    const c0 = await cal(); const ev = c0.events.find((e: any) => e.id === san.id); expect(ev?.revision).toBeTruthy();
    await sched.post('/api/calendar/write').send({ calendar_action: 'delete', id: san.id, revision: ev.revision, operation_token: c0.token }).expect(201);
    expect(await prisma.session.count({ where: { id: san.id } })).toBe(0);
    const mine = await prisma.notification.findMany({ where: { recipientRole: 'hoc_vien', recipientId: hv.id, title: 'Lịch học đã hủy' } });
    expect(mine).toHaveLength(1); expect(mine[0].message).toContain('Thực hành sân thô'); expect(mine[0].message).toContain('đã được hủy');
    expect(await prisma.notification.count({ where: { recipientRole: 'giao_vien', recipientId: ids.teacher, title: 'Lịch học đã hủy', message: { contains: 'Thực hành sân thô' } } })).toBeGreaterThan(0);
    // buổi DAT có học viên được rước: hủy thì người được rước nhận tin
    const datS = await dat(d(10), '08:00', '10:00', ids.teacher, ids.vehicle, ids.dayStudent);
    const rq = await prisma.pickupRequest.create({ data: { studentId: hv.id, kind: 'san_tho', sourceId: 999, date: dateToDb(d(10)), label: 'x', datSessionId: datS.id, extraMinutes: 100 } });
    const c1 = await cal(); const ev2 = (await sched.get('/api/calendar/config').query({ ngay: d(10) }).expect(200)).body; const e2 = ev2.events.find((e: any) => e.id === datS.id);
    await sched.post('/api/calendar/write').send({ calendar_action: 'delete', id: datS.id, revision: e2.revision, operation_token: ev2.token }).expect(201); void c1; void rq;
    expect(await prisma.notification.count({ where: { recipientRole: 'hoc_vien', recipientId: hv.id, title: 'Lịch rước cần sắp xếp lại' } })).toBe(1);
  });
});

describe('Luồng: xếp gói rồi ghép rước từ lịch DAT bằng một nút', () => {
  it('xếp gói sân thô cho học viên ở tỉnh: lưu gói KHÔNG tự ghép rước; bấm ghép rước tự động thì ghép vào DAT cùng ngày và báo một tin', async () => {
    const t2 = (await prisma.staff.create({ data: { fullName: 'Thầy Hai', role: 'giao_vien', teacherType: 'Cả hai', specialty: 'B' } })).id;
    await prisma.account.create({ data: { username: 'gv2', passwordHash: hashPassword(PW), role: 'giao_vien', entityId: t2 } });
    const farB = (await prisma.student.create({ data: { fullName: 'HV Tỉnh B', status: 'Đang học', licenseClass: 'B', province: 'Trà Vinh', phone: '0900000009', address: 'Ấp 2, Trà Vinh' } })).id;
    const dat9 = await dat(d(9), '08:00', '10:00', ids.teacher, ids.vehicle, ids.dayStudent);
    const r = await sched.post('/api/practice/plan/confirm').send({ items: [{ key: 'p1', studentId: farB, category: 'san_tho', date: d(9), start: '14:00', end: '15:30', teacherId: t2, vehicleId: ids.vehicle2 }] }).expect(201);
    expect(r.body.okCount).toBe(1); expect(r.body.rides).toBeUndefined();
    await sched.get('/api/pickup/queue').expect(200);   // mở danh sách Chờ xếp rước: yêu cầu rước tự sinh từ buổi sân thô
    const before = await prisma.pickupRequest.findFirstOrThrow({ where: { chieu: 'di', studentId: farB } });
    expect(before.datSessionId).toBeNull();   // rước là một bước riêng, không tự ghép khi lưu gói
    expect((await prisma.session.findUniqueOrThrow({ where: { id: dat9.id } })).endTime).toBe('10:00');
    expect(await prisma.notification.count({ where: { recipientRole: 'hoc_vien', recipientId: farB, notificationType: 'schedule' } })).toBe(1);   // tin lịch thực hành

    const a = await sched.post('/api/pickup/assign-all').expect(201);
    expect(a.body.assigned).toBe(1);
    expect((await prisma.session.findUniqueOrThrow({ where: { id: dat9.id } })).endTime).toBe('13:20');   // DAT 08:00-10:00 + 200 phút (Bến Tre: 100 phút một chiều, đi và về)
    const req = await prisma.pickupRequest.findFirstOrThrow({ where: { chieu: 'di', studentId: farB } });
    expect(req.datSessionId).toBe(dat9.id); expect(req.address).toBe('Ấp 2, Trà Vinh');
    const mine = (await prisma.notification.findMany({ where: { recipientRole: 'hoc_vien', recipientId: farB, notificationType: 'schedule' } })).filter((n) => /Rước đi sân thô/.test(n.message ?? ''));
    expect(mine).toHaveLength(1); expect(mine[0].message).toContain('điểm đón: Ấp 2, Trà Vinh');
    const th = await prisma.notification.findMany({ where: { recipientRole: 'giao_vien', recipientId: ids.teacher, title: { contains: 'kèm rước' } } });
    expect(th.some((n) => /HV Tỉnh B/.test(n.message ?? ''))).toBe(true);
    expect((await sched.post('/api/pickup/assign-all').expect(201)).body.assigned).toBe(0);   // bấm lại không ghép trùng
  });

  it('thiếu điểm đón thì không tự ghép, giữ ở Chờ xếp rước để ghép tay', async () => {
    const noAddr = (await prisma.student.create({ data: { fullName: 'HV Tỉnh C', status: 'Đang học', licenseClass: 'B', province: 'Bến Tre', phone: '0900000010' } })).id;
    const t2 = (await prisma.staff.findFirstOrThrow({ where: { fullName: 'Thầy Hai' } })).id;
    await sched.post('/api/practice/plan/confirm').send({ items: [{ key: 'p1', studentId: noAddr, category: 'san_tho', date: d(9), start: '16:00', end: '17:30', teacherId: t2, vehicleId: ids.vehicle2 }] }).expect(201);
    const a = await sched.post('/api/pickup/assign-all').expect(201);
    expect(a.body).toMatchObject({ assigned: 0, pending: 1 });
    expect((await prisma.pickupRequest.findFirstOrThrow({ where: { chieu: 'di', studentId: noAddr } })).datSessionId).toBeNull();
  });

  it('"Đã báo tất cả": chỉ đóng đúng các việc được gửi lên', async () => {
    const mk = (studentId: number) => prisma.zaloTask.create({ data: { studentId, ownerId: 0, branchId: 0, reason: 'channel', items: [{ type: 'schedule', title: 't', message: 'm', key: 'k' + studentId, at: new Date().toISOString() }] as any } });
    const a = await mk(ids.near), b = await mk(ids.dayStudent), c = await mk(ids.far);
    const r = await sched.post('/api/zalo-tasks/done-all').send({ ids: [a.id, b.id] }).expect(201);
    expect(r.body.count).toBe(2);
    expect((await prisma.zaloTask.findUniqueOrThrow({ where: { id: a.id } })).status).toBe('done');
    expect((await prisma.zaloTask.findUniqueOrThrow({ where: { id: c.id } })).status).toBe('pending');   // việc không có trong danh sách giữ nguyên
    await sched.post('/api/zalo-tasks/done-all').send({ ids: [] }).expect(400);
  });
});

describe('Lý thuyết: văn phòng duyệt (ngày nào cũng được); tự xếp chỉ là tùy chọn', () => {
  const mkStudent = async (name: string, phone: string) => {
    const st = await prisma.student.create({ data: { fullName: name, status: 'Đang học', licenseClass: 'B', phone } });
    await prisma.account.create({ data: { username: phone, passwordHash: hashPassword(PW), role: 'hoc_vien', entityId: st.id } });
    return { id: st.id, agent: await login(phone) };
  };
  const setAuto = (on: boolean) => admin.put('/api/theory/config').send({ autoApprove: on }).expect(200);

  it('mặc định: chọn hình thức chỉ ghi nhận, văn phòng duyệt vào bất kỳ ngày nào thì mới xếp lịch', async () => {
    const cfg = (await admin.get('/api/theory/config').expect(200)).body.config; expect(cfg.autoApprove).toBe(false);
    const b = await mkStudent('HV Chờ Duyệt', '0911000002');
    const r = await b.agent.post('/api/theory/me/enroll').send({ mode: 'online' }).expect(201);
    expect(r.body.pending).toBe(true); expect(r.body.sessions ?? []).toHaveLength(0);
    expect(JSON.stringify((await sched.get('/api/theory/pending').expect(200)).body)).toContain('HV Chờ Duyệt');
    const ok = await sched.post('/api/theory/approve').send({ items: [{ studentId: b.id, mode: 'online' }] }).expect(201);   // không phụ thuộc thứ trong tuần
    expect(ok.body.okCount).toBe(1);
    expect(await prisma.sessionParticipant.count({ where: { studentId: b.id, kind: 'guest' } })).toBe(6);
  });

  it('bật tùy chọn tự xếp: chọn xong là có lịch 6 buổi, không còn ở danh sách chờ duyệt', async () => {
    await setAuto(true);
    try {
      const a = await mkStudent('HV Tự Xếp', '0911000001');
      const r = await a.agent.post('/api/theory/me/enroll').send({ mode: 'online' }).expect(201);
      expect(r.body.pending).toBe(false); expect(r.body.sessions).toHaveLength(6);
      expect(JSON.stringify((await sched.get('/api/theory/pending').expect(200)).body)).not.toContain('HV Tự Xếp');
    } finally { await setAuto(false); }
  });
});

describe('Chuyển Chờ thi bằng một nút', () => {
  const rows = (n: number) => [{ id: 'lt', ten: 'Lý thuyết tại lớp', loai: 'ly_thuyet', so_luong: n, don_vi: 'buoi', bat_buoc: true }];
  it('đủ nội dung học: hiện nhắc ở Việc hôm nay rồi chuyển Chờ thi; chưa đủ thì bị chặn', async () => {
    const course = await prisma.course.create({ data: { title: 'B số sàn (test)', licenseClass: 'B', curriculum: rows(6) as any } });
    const done = await prisma.student.create({ data: { fullName: 'HV Đủ Học', status: 'Đang học', licenseClass: 'B', courseId: course.id, data: { theory: { mode: 'online', count: 6, startDate: '2026-01-05', endDate: '2026-02-09', endTime: '21:00', enrolledAt: new Date().toISOString() } } } });
    const notYet = await prisma.student.create({ data: { fullName: 'HV Chưa Đủ', status: 'Đang học', licenseClass: 'B', courseId: course.id, data: {} } });
    const inbox = (await sched.get('/api/inbox').expect(200)).body.sections.find((x: any) => x.key === 'exam-ready');
    expect(inbox).toBeTruthy(); expect(inbox.items.map((i: any) => i.title)).toContain('HV Đủ Học'); expect(inbox.items.map((i: any) => i.title)).not.toContain('HV Chưa Đủ');
    const bad = await sched.post(`/api/students/${notYet.id}/cho-thi`).expect(400);
    expect(bad.body.message).toMatch(/Chưa đủ điều kiện/);
    const ok = await sched.post(`/api/students/${done.id}/cho-thi`).expect(201);
    expect(ok.body.message).toContain('Chờ thi');
    expect((await prisma.student.findUniqueOrThrow({ where: { id: done.id } })).status).toBe('Chờ thi');
    await sched.post(`/api/students/${done.id}/cho-thi`).expect(400);   // đã Chờ thi rồi
    await (await login('gv1')).post(`/api/students/${done.id}/cho-thi`).expect(403);   // giáo viên không được chuyển
  });
});

describe('Rước ở buổi DAT của các ngày trước ngày học', () => {
  it('lịch DAT chỉ gồm các buổi từ hôm nay đến ngày học; ghép được buổi ngày trước, không ghép buổi sau ngày học', async () => {
    const hv = (await prisma.student.create({ data: { fullName: 'HV Tỉnh Xa', status: 'Đang học', province: 'Sóc Trăng', phone: '0900000099', address: 'Ấp 2, Sóc Trăng' } })).id;
    await sanTho(d(20), hv);
    const early = (await dat(d(17), '08:00', '10:00', ids.teacher, ids.vehicle, ids.dayStudent)).id;
    const late = (await dat(d(23), '08:00', '10:00', ids.teacher, ids.vehicle, ids.dayStudent)).id;
    await sched.get('/api/pickup/queue').expect(200);
    const req = await prisma.pickupRequest.findFirstOrThrow({ where: { chieu: 'di', studentId: hv } });
    const q = (await sched.get('/api/pickup/queue').expect(200)).body.items.find((i: any) => i.id === req.id);
    expect(q.noDat).toBe(false);   // có DAT ở ngày trước ngày học nên không còn cảnh báo "chưa có DAT"
    const c = (await sched.get(`/api/pickup/${req.id}/candidates`).expect(200)).body;
    const got = c.items.map((x: any) => x.sessionId);
    expect(got).toContain(early); expect(got).not.toContain(late);   // buổi sau ngày học bị loại
    expect(c.items.every((x: any) => x.date <= d(20))).toBe(true);
    expect(c.items.find((x: any) => x.sessionId === early)).toMatchObject({ date: d(17), sameDay: false, daysBefore: 3, ok: true, learnAt: '' });
    await sched.post(`/api/pickup/${req.id}/assign`).send({ datSessionId: late, extraMinutes: 60, address: 'Ấp 2' }).expect(400);
    const ok = await sched.post(`/api/pickup/${req.id}/assign`).send({ datSessionId: early, extraMinutes: 60, address: 'Ấp 2, Sóc Trăng' }).expect(201);
    expect(ok.body).toMatchObject({ datDate: d(17), date: d(20) });
    expect((await prisma.session.findUniqueOrThrow({ where: { id: early } })).endTime).toBe('11:00');
    const msg = await prisma.notification.findFirst({ where: { title: 'Lịch rước học viên', recipientId: hv }, orderBy: { id: 'desc' } });
    expect(msg?.message).toContain('Thầy đón bạn trước đó, vào ngày');
    // buổi DAT bị dời (đợt 2): tự gỡ ghép, trả lại giờ buổi DAT, cờ "cần ghép lại"
    await prisma.session.update({ where: { id: early }, data: { date: dateToDb(d(21)) } });
    const it = (await sched.get('/api/pickup/queue').expect(200)).body.items.find((i: any) => i.id === req.id);
    expect(it).toMatchObject({ planned: false, broken: false }); expect(it.canGhepLai).toContain('ghép lại');
    expect((await prisma.session.findUniqueOrThrow({ where: { id: early } })).endTime).toBe('10:00');
  });
});

describe('Ghép rước đợt 1: tối đa 2 học viên cùng tỉnh, không rước vào buổi của chính mình, buổi thiếu xe, đề xuất', () => {
  const L = d(20);
  const st = async (fullName: string, province: string) => (await prisma.student.create({ data: { fullName, status: 'Đang học', province, address: 'Ấp 1, ' + province } })).id;
  const reqOf = async (studentId: number) => (await prisma.pickupRequest.findFirstOrThrow({ where: { chieu: 'di', studentId } })).id;
  beforeAll(async () => {
    ids.t2 = (await prisma.staff.create({ data: { fullName: 'Thầy Bình', role: 'giao_vien', teacherType: 'Cả hai', specialty: 'B' } })).id;
    ids.v3 = (await prisma.vehicle.create({ data: { plateNumber: '65A-333.33', licenseClass: 'B' } })).id;
    ids.driver = (await prisma.student.create({ data: { fullName: 'HV Lái A', status: 'Đang học' } })).id;
    ids.tv1 = await st('HV Trà Vinh 1', 'Trà Vinh'); ids.tv2 = await st('HV Trà Vinh 2', 'Trà Vinh'); ids.tv3 = await st('HV Trà Vinh 3', 'Trà Vinh'); ids.bt = await st('HV Bến Tre 2', 'Bến Tre');
    for (const s of [ids.tv1, ids.tv2, ids.tv3, ids.bt]) await sanTho(L, s);
    ids.datL = (await dat(L, '06:00', '08:00', ids.t2, ids.v3, ids.driver)).id;
  });

  it('danh sách chờ rước có đề xuất buổi DAT cùng ngày học (giờ đón, giờ về, thầy, xe)', async () => {
    const r = await sched.get('/api/pickup/queue').expect(200);
    const it1 = r.body.items.find((x: any) => x.name === 'HV Trà Vinh 1');
    expect(it1.proposal).toMatchObject({ sessionId: ids.datL, date: L, sameDay: true, daysBefore: 0, teacherName: 'Thầy Bình', plate: '65A-333.33', students: ['HV Lái A'] });
    expect(it1.proposal.arriveAt).toMatch(/^\d{2}:\d{2}$/);
  });

  it('tối đa 2 học viên CÙNG TỈNH mỗi buổi DAT: Bến Tre bị chặn, người Trà Vinh thứ 3 bị chặn', async () => {
    await sched.post(`/api/pickup/${await reqOf(ids.tv1)}/assign`).send({ datSessionId: ids.datL }).expect(201);
    const bt = await sched.post(`/api/pickup/${await reqOf(ids.bt)}/assign`).send({ datSessionId: ids.datL });
    expect(bt.status).toBe(400); expect(String(bt.body.message)).toContain('chỉ rước học viên cùng tỉnh');
    await sched.post(`/api/pickup/${await reqOf(ids.tv2)}/assign`).send({ datSessionId: ids.datL }).expect(201);
    const c3 = (await sched.get(`/api/pickup/${await reqOf(ids.tv3)}/candidates`).expect(200)).body.items.find((x: any) => x.sessionId === ids.datL);
    expect(c3.ok).toBe(false); expect(c3.reasons).toContain('Buổi DAT đã rước đủ 2 học viên.');
    const t3 = await sched.post(`/api/pickup/${await reqOf(ids.tv3)}/assign`).send({ datSessionId: ids.datL });
    expect(t3.status).toBe(400); expect(String(t3.body.message)).toContain('đủ 2 học viên');
  });

  it('không ghép rước vào buổi DAT mà chính học viên đó đang chạy', async () => {
    const own = (await dat(addDays(L, -1), '06:00', '08:00', ids.t2, ids.v3, ids.tv3)).id;
    const c = (await sched.get(`/api/pickup/${await reqOf(ids.tv3)}/candidates`).expect(200)).body.items.find((x: any) => x.sessionId === own);
    expect(c.ok).toBe(false); expect(c.reasons.join(' ')).toContain('chính buổi này');
    const r = await sched.post(`/api/pickup/${await reqOf(ids.tv3)}/assign`).send({ datSessionId: own });
    expect(r.status).toBe(400); expect(String(r.body.message)).toContain('chính buổi này');
  });

  it('buổi DAT chưa gắn xe: vẫn hiện trên lịch ghép với nhãn Thiếu xe, không ghép được; danh sách báo số buổi thiếu xe', async () => {
    const nv = (await prisma.session.create({ data: { date: dateToDb(addDays(L, -2)), startTime: '06:00', endTime: '08:00', type: 'Thực hành', category: 'duong_truong', teacherId: ids.t2, studentId: ids.driver, participants: { create: [{ studentId: ids.driver, kind: 'participant' }] } } })).id;
    const c = (await sched.get(`/api/pickup/${await reqOf(ids.tv3)}/candidates`).expect(200)).body.items.find((x: any) => x.sessionId === nv);
    expect(c).toMatchObject({ noVehicle: true, ok: false }); expect(c.reasons).toContain('Thiếu xe – bổ sung xe cho buổi DAT để ghép rước.');
    const r = await sched.post(`/api/pickup/${await reqOf(ids.tv3)}/assign`).send({ datSessionId: nv });
    expect(r.status).toBe(400); expect(String(r.body.message)).toContain('Thiếu xe');
    const q = (await sched.get('/api/pickup/queue').expect(200)).body.items.find((x: any) => x.name === 'HV Trà Vinh 3');
    expect(q.noVehicleDat).toBe(1); expect(q.proposal?.sessionId).not.toBe(nv);   // buổi thiếu xe không bao giờ được đề xuất
    if (q.proposal && !q.proposal.sameDay) expect(q.proposal.daysBefore).toBeGreaterThan(0);   // đề xuất buổi ngày trước thì ghi rõ đón trước mấy ngày
  });
});
