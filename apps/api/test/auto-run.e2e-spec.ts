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
let sched: Awaited<ReturnType<typeof login>>, admin: Awaited<ReturnType<typeof login>>, teacher: Awaited<ReturnType<typeof login>>;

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
  await mk('Quản trị', 'admin', 'ad1');
  sched = await login('sl1'); teacher = await login('gv1'); admin = await login('ad1');
});
afterAll(async () => { await app?.close(); await prisma.$disconnect(); });

/** Đếm mọi thứ có thể làm học viên hoặc thầy nhận tin. */
const dau = async () => ({ buoi: await prisma.session.count(), nguoi: await prisma.sessionParticipant.count(), tb: await prisma.notification.count(), zalo: await prisma.zaloTask.count(), viec: await prisma.n8nJob.count(), nk: await prisma.auditLog.count() });

describe('Xem trước rồi mới chạy', () => {
  let x: any;
  it('chỉ văn phòng được xem; xem trước nêu ai, ngày nào, thầy nào và không lưu, không báo ai', async () => {
    await teacher.post('/api/auto-run/preview').send({}).expect(403);
    const truoc = await dau();
    x = (await sched.post('/api/auto-run/preview').send({ days: 14 }).expect(200)).body;
    expect(await dau()).toEqual(truoc);
    expect(x.lyThuyet).toMatchObject([{ studentId: ids.a, name: 'HV A đã chọn', mode: 'online' }]); expect(x.lyThuyet[0].first).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(x.chuaChon).toEqual(['HV B chưa chọn']);
    expect(x.thucHanh).toHaveLength(2); expect(x.thucHanh.every((b: any) => b.studentId === ids.c && b.studentName === 'HV C xong lý thuyết' && b.teacherName && b.plate && b.label)).toBe(true);
    expect(x.conLai).toBe(0);
  });
  it('đồng ý: lưu đúng các buổi đã xem; học viên đổi hình thức sau lúc xem thì không duyệt', async () => {
    const chot = { lyThuyet: [{ studentId: ids.a, mode: 'offline' }], thucHanh: x.thucHanh };
    const r = (await sched.post('/api/auto-run').send({ chot }).expect(201)).body;
    expect(r.theory.approved).toBe(0); expect(await prisma.sessionParticipant.count({ where: { studentId: ids.a } })).toBe(0);
    expect(r.practice).toMatchObject({ students: 1, sessions: 2, failed: [] });
    const luu = await prisma.session.findMany({ where: { studentId: ids.c }, orderBy: [{ date: 'asc' }, { startTime: 'asc' }] });
    const mong = [...x.thucHanh].sort((a: any, b: any) => (a.date + a.start).localeCompare(b.date + b.start));
    expect(luu.map((s) => [s.date.toISOString().slice(0, 10), s.startTime, s.teacherId, s.vehicleId])).toEqual(mong.map((b: any) => [b.date, b.start, b.teacherId, b.vehicleId]));
    const lai = (await sched.post('/api/auto-run').send({ theory: false, chot }).expect(201)).body;   // bấm lại lần nữa
    expect(lai.practice.sessions).toBe(0); expect(lai.practice.skipped[0].name).toBe('HV C xong lý thuyết');
    await prisma.sessionParticipant.deleteMany({ where: { session: { studentId: ids.c } } }); await prisma.session.deleteMany({ where: { studentId: ids.c } }); await prisma.auditLog.deleteMany({});
  });
});

describe('Biểu mẫu thêm học viên dễ dùng', () => {
  const tok = async () => (await admin.post('/api/students/operation-token').send({})).body.token as string;
  const goc = { quick: '1', ho_ten: 'HV Mới', sdt: '0944000001', cccd: '092000000001', tinh_noi_o: 'Tỉnh khác (ngoài vùng)', hang_dang_ky: 'B', hocphi_tong: '15000000' };
  it('biểu mẫu web nhận lỗi của mọi ô một lần và vé gửi vẫn dùng lại được; nơi gọi khác vẫn nhận một câu như cũ', async () => {
    const operation_token = await tok();
    const r = await admin.post('/api/students/save').send({ operation_token, loi_tung_o: '1', quick: '1', ho_ten: '', sdt: '12', cccd: '123' }).expect(400);
    expect(Object.keys(r.body.loi).sort()).toEqual(['cccd', 'ho_ten', 'sdt', 'tinh_noi_o']);
    const cu = await admin.post('/api/students/save').send({ operation_token: await tok(), quick: '1', ho_ten: '', sdt: '12' }).expect(400);
    expect(cu.body.message).toBe('Vui lòng nhập Họ tên.'); expect(cu.body.loi).toBeUndefined();
    const ok = await admin.post('/api/students/save').send({ operation_token, loi_tung_o: '1', ...goc, fee_deposit: '5000000', fee_deposit_date: '2026-01-05', fee_deposit_method: 'Chuyển khoản', fee_installments: '1', fee_dates: ['2026-01-05', ''], fee_amounts: ['5000000', '10000000'] });
    expect(ok.status).toBeLessThan(300); ids.moi = ok.body.id; expect(ok.body.receiptId).toBeGreaterThan(0);
    const p = await prisma.payment.findFirst({ where: { studentId: ids.moi } }); expect(Number(p!.amount)).toBe(5000000); expect(p!.method).toBe('Chuyển khoản');
  });
  it('báo trùng CCCD, số điện thoại (kể cả viết +84); bỏ qua chính hồ sơ đang sửa; thầy không gọi được', async () => {
    const t = (await admin.post('/api/students/kiem-trung').send({ sdt: '+84 944 000 001', cccd: goc.cccd }).expect(200)).body;
    expect(t.sdt).toMatchObject([{ id: ids.moi, ten: 'HV Mới' }]); expect(t.cccd).toMatchObject([{ id: ids.moi }]);
    expect((await admin.post('/api/students/kiem-trung').send({ sdt: goc.sdt, cccd: goc.cccd, bo: ids.moi }).expect(200)).body).toEqual({ sdt: [], cccd: [] });
    await teacher.post('/api/students/kiem-trung').send({ sdt: goc.sdt }).expect(403);
    const r = await admin.post('/api/students/save').send({ operation_token: await tok(), loi_tung_o: '1', ...goc, sdt: '0944000002' }).expect(400);
    expect(r.body.loi).toEqual({ cccd: 'CCCD này đã có hồ sơ. Mở hồ sơ cũ, không tạo thêm.' });
  });
  it('hồ sơ nêu bước tiếp theo; danh sách thu tiền có số điện thoại để tìm', async () => {
    expect((await admin.get(`/api/students/${ids.moi}/detail`).expect(200)).body.buoc).toMatchObject({ so: 3, canLam: true, nut: { page: 'duyet-ly-thuyet' } });
    expect((await admin.get('/api/hoc-phi/form').expect(200)).body.students.find((s: any) => s.id === ids.moi)).toMatchObject({ name: 'HV Mới', phone: '0944000001', hang: 'B' });
  });
  it('Việc hôm nay không nhắc một người ở cả hai mục', async () => {
    const buoi = async () => (await admin.get('/api/inbox').expect(200)).body.sections as any[];
    const h = (await prisma.student.create({ data: { fullName: 'HV Hai mục', status: 'Mới tiếp nhận', licenseClass: 'B', phone: '0944000009' } })).id;
    const co = async () => (await buoi()).filter((s) => JSON.stringify(s.items).includes('HV Hai mục')).map((s) => s.key).filter((k) => ['intake', 'vao-hoc'].includes(k));
    expect(await co()).toEqual(['intake']);
    const s = await prisma.session.create({ data: { date: new Date(new Date(Date.now() + 7 * 3600e3 + 86400e3).toISOString().slice(0, 10)), startTime: '08:00', endTime: '10:00', type: 'Thực hành', category: 'sa_hinh', studentId: h, participants: { create: { studentId: h, kind: 'guest' } } } as any });
    expect(await co()).toEqual(['vao-hoc']);
    await prisma.sessionParticipant.deleteMany({ where: { sessionId: s.id } }); await prisma.session.delete({ where: { id: s.id } }); await prisma.student.delete({ where: { id: h } });
  });
});
describe('dọn hồ sơ của phần trên', () => { it('trả dữ liệu về như lúc đầu', async () => {
  await prisma.payment.deleteMany({ where: { studentId: ids.moi } }); await prisma.account.deleteMany({ where: { entityId: ids.moi, role: 'hoc_vien' } }); await prisma.auditLog.deleteMany({}); await prisma.student.update({ where: { id: ids.moi }, data: { status: 'Lưu trữ' } });
}); });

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
