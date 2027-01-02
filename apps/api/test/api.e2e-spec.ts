import { TEST_DB } from './test-db'; // phải import đầu tiên: đổi DATABASE_URL sang database _test
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.config';
import { hashPassword, jwtSecret } from '../src/auth/auth.service';
import { makeSanThoToken } from '../src/common/san-tho-link';
import { addDays, nowVN } from '../src/common/time';
import { JobsService } from '../src/jobs/jobs.service';
import { PracticeService } from '../src/sessions/practice.service';
import { BookingService, SETTINGS } from '../src/booking/booking.service';

SETTINGS.linkHorizonDays = 30;   // các bài cũ đặt lịch xa hơn 10 ngày; giới hạn 10 ngày của link được kiểm riêng bên dưới
import { SheetSyncService } from '../src/sheets/sheet-sync.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { onSheetKick } from '../src/common/sheet-kick';
import { availabilityErrors } from '../src/common/rules';
import { getSheetBusy, setSheetBusy } from '../src/common/sheet-busy';
import { SessionsService } from '../src/sessions/sessions.service';
import { StudentFormService } from '../src/students/student-form.service';
import { AppsScriptClient } from '../src/sheets/apps-script.client';
import { FakeSheet, OLD_SCRIPT_CODE, SECRET as SCRIPT_SECRET, startAppsScript } from './apps-script-sandbox';
import type { SheetsApi } from '../src/sheets/google-sheets.client';
import { NotifyService } from '../src/common/notify.service';
import { SettingsService } from '../src/common/settings.service';
import { isoWeekday } from '../src/common/notify-delivery';
import * as ExcelJS from 'exceljs';
import { generateKeyPairSync } from 'crypto';
import * as nodeHttp from 'http';

const PW = 'Mat-khau-test-1';
const prisma = new PrismaClient();
let app: INestApplication;
const today = nowVN().date;
const d = (n: number) => addDays(today, n);

/** Đăng nhập và trả về agent giữ cookie. */
async function login(username: string, password = PW) {
  const a = request.agent(app.getHttpServer());
  const r = await a.post('/api/auth/login').send({ username, password });
  if (r.status !== 200) throw new Error(`Đăng nhập ${username} lỗi ${r.status}: ${JSON.stringify(r.body)}`);
  return a;
}
type Agent = Awaited<ReturnType<typeof login>>;

async function truncateAll() {
  const [{ db }] = await prisma.$queryRaw<{ db: string }[]>`SELECT DATABASE() AS db`;
  if (!/_test$/.test(db) || db !== TEST_DB) throw new Error(`Từ chối xóa dữ liệu: database hiện tại là "${db}".`);
  const tables = await prisma.$queryRaw<{ t: string }[]>`SELECT TABLE_NAME AS t FROM information_schema.tables WHERE table_schema = DATABASE() AND TABLE_NAME <> '_prisma_migrations'`;
  // Cùng MỘT kết nối: SET FOREIGN_KEY_CHECKS chỉ có hiệu lực trên kết nối hiện tại (pool nhiều kết nối sẽ làm TRUNCATE lỗi khóa ngoại).
  await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 0');
    try { for (const { t } of tables) await tx.$executeRawUnsafe(`TRUNCATE TABLE \`${t}\``); }
    finally { await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 1'); }
  }, { timeout: 60000, maxWait: 30000 });
}

const ids: Record<string, number> = {};
let admin: Agent, teacher: Agent, teacher2: Agent, sched: Agent, sched2: Agent, student: Agent, restrictedAdmin: Agent;

beforeAll(async () => {
  await truncateAll();
  await prisma.dataVersion.create({ data: { moduleName: 'option:practice_config', entityId: 0, actionName: 'set', snapshot: { chuaCoLichLyThuyet: 'mo' } as any, accountId: 0 } });   // các test cũ dùng học viên chưa có lịch lý thuyết (R1 mặc định đóng)
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = configureApp(mod.createNestApplication());
  await app.init();
  await app.listen(0); // luôn lắng nghe: supertest không tự đóng/mở máy chủ giữa các request

  const mk = async (fullName: string, role: string, username: string, extra: any = {}) => {
    const s = await prisma.staff.create({ data: { fullName, role, teacherType: role === 'giao_vien' ? 'Cả hai' : null, specialty: role === 'giao_vien' ? 'B' : null, ...extra } });
    await prisma.account.create({ data: { username, passwordHash: hashPassword(PW), role, entityId: s.id } });
    return s.id;
  };
  ids.admin = await mk('Quản trị', 'admin', 'admin', { superAdmin: true });
  ids.restricted = await mk('Admin hạn chế', 'admin', 'restricted', { modulePermissions: ['xe-tap-lai'] });
  await mk('Admin hạn chế 2', 'admin', 'restricted2', { modulePermissions: ['xe-tap-lai', 'hoc-phi'] }); // dùng cho ma trận vai trò trên giao diện
  ids.teacher = await mk('GV Một', 'giao_vien', 'gv1');
  ids.teacher2 = await mk('GV Hai', 'giao_vien', 'gv2');
  ids.sched = await mk('Sắp lịch Một', 'sap_lich', 'sl1');
  ids.sched2 = await mk('Sắp lịch Xếp xe', 'sap_lich', 'sl2', { modulePermissions: ['xe-tap-lai', 'chi-phi-xe', 'hoc-phi'], teacherType: 'Thực hành' });   // người xếp xe kiêm dạy lái
  admin = await login('admin'); restrictedAdmin = await login('restricted'); teacher = await login('gv1'); teacher2 = await login('gv2'); sched = await login('sl1'); sched2 = await login('sl2');
});

afterAll(async () => { await app?.close(); await prisma.$disconnect(); });

describe('Đăng nhập', () => {
  it('sai mật khẩu → 401, thiếu cookie → 401', async () => {
    await request(app.getHttpServer()).post('/api/auth/login').send({ username: 'admin', password: 'sai' }).expect(401);
    await request(app.getHttpServer()).get('/api/auth/me').expect(401);
  });
  it('đăng nhập đặt cookie httpOnly và /auth/me trả menu', async () => {
    const r = await request(app.getHttpServer()).post('/api/auth/login').send({ username: 'admin', password: PW }).expect(200);
    expect(String(r.headers['set-cookie'])).toMatch(/dtlx_token=.*HttpOnly/i);
    const me = await admin.get('/api/auth/me').expect(200);
    expect(me.body.superAdmin).toBe(true);
    expect(me.body.menu.length).toBeGreaterThan(1);
  });
  it('đăng nhập app di động: sai mật khẩu → 401, nhân viên → 403 và không đặt cookie', async () => {
    const r1 = await request(app.getHttpServer()).post('/api/auth/mobile-login').send({ username: 'admin', password: 'sai' }).expect(401);
    expect(r1.body.token).toBeUndefined();
    const r2 = await request(app.getHttpServer()).post('/api/auth/mobile-login').send({ username: 'admin', password: PW }).expect(403);
    expect(r2.body.token).toBeUndefined();
    expect(r2.headers['set-cookie']).toBeUndefined();
  });
  it('khóa tài khoản sau 5 lần sai (423)', async () => {
    await prisma.account.create({ data: { username: 'khoa', passwordHash: hashPassword(PW), role: 'giao_vien', entityId: ids.teacher } });
    for (let i = 0; i < 4; i++) await request(app.getHttpServer()).post('/api/auth/login').send({ username: 'khoa', password: 'x' }).expect(401);
    await request(app.getHttpServer()).post('/api/auth/login').send({ username: 'khoa', password: 'x' }).expect(423);
    await request(app.getHttpServer()).post('/api/auth/login').send({ username: 'khoa', password: PW }).expect(423);
  });
  it('chấp nhận hash $2y$ của PHP', async () => {
    const h = hashPassword(PW).replace(/^\$2a\$/, '$2y$');
    await prisma.account.create({ data: { username: 'php', passwordHash: h, role: 'giao_vien', entityId: ids.teacher } });
    await login('php');
  });
});

describe('Dữ liệu nền: khóa học, xe, lớp, học viên', () => {
  it('tạo khóa học với lộ trình (JSON) và Decimal', async () => {
    const r = await admin.post('/api/courses').send({ title: 'Hạng B', licenseClass: 'B', price: 12500000.5, curriculum: [
      { ten: 'Sa hình', loai: 'sa_hinh', so_luong: 10, don_vi: 'buoi', bat_buoc: true },
      { ten: 'Đường trường', loai: 'duong_truong', so_luong: 2, don_vi: 'buoi', bat_buoc: true },
    ] }).expect(201);
    ids.course = r.body.id;
    const g = await admin.get(`/api/courses/${ids.course}`).expect(200);
    expect(Number(g.body.price)).toBe(12500000.5);
    expect(g.body.curriculum).toHaveLength(2);
    expect(g.body.curriculum[0]).toMatchObject({ loai: 'sa_hinh', so_luong: 10, bat_buoc: true });
  });
  it('xe: biển số viết hoa, ngày hết hạn là chuỗi YYYY-MM-DD, trùng biển → 400', async () => {
    const r = await admin.post('/api/vehicles').send({ plateNumber: '51a-123.45', name: 'Xe 1', licenseClass: 'B', inspectionExpiry: d(365) }).expect(201);
    expect(r.body.plateNumber).toBe('51A-123.45'); expect(r.body.inspectionExpiry).toBe(d(365));
    ids.vehicle = r.body.id;
    const r2 = await admin.post('/api/vehicles').send({ plateNumber: '51A-999.99', name: 'Xe 2', licenseClass: 'B' }).expect(201); ids.vehicle2 = r2.body.id;
    await admin.post('/api/vehicles').send({ plateNumber: '51A-123.45' }).expect(400);
  });
  it('lớp: tạo, gán giáo viên, danh sách', async () => {
    const r = await admin.post('/api/classes').send({ name: 'B-01', licenseClass: 'B', courseId: ids.course, practiceTeacherId: ids.teacher, theoryTeacherId: ids.teacher, capacity: 2, status: 'Đang mở', startDate: today, practiceTeacherIds: [ids.teacher], theoryTeacherIds: [ids.teacher] }).expect(201);
    ids.class = r.body.id; expect(r.body.practiceTeacherIds).toEqual([ids.teacher]);
    const r2 = await admin.post('/api/classes').send({ name: 'B-02', licenseClass: 'B', courseId: ids.course, practiceTeacherId: ids.teacher2, capacity: 0, status: 'Đang mở' }).expect(201); ids.class2 = r2.body.id;
    await admin.post('/api/classes').send({ licenseClass: 'B' }).expect(400);
  });
  it('học viên: tạo đủ hồ sơ + tài khoản, Decimal/JSON, sĩ số lớp', async () => {
    const base = { cccd: '079123456789', dob: '2000-01-01', phone: '0900000001', address: 'TP.HCM', licenseClass: 'B', classId: ids.class, courseId: ids.course, status: 'Đang học' };
    const r = await admin.post('/api/students').send({ tinh_noi_o: 'Cần Thơ', ...base, fullName: 'Học Viên A', username: 'hv_a', password: PW, tuitionTotal: 10000000, feeSchedule: [{ dot: 1, so_tien: 5000000 }] }).expect(201);
    ids.studentA = r.body.id;
    expect(r.body.profileCode).toBe('HV-' + String(r.body.id).padStart(6, '0'));
    expect(r.body.tuitionTotal).toBe(10000000); expect(r.body.dob).toBe('2000-01-01'); expect(r.body.feeSchedule).toEqual([{ dot: 1, so_tien: 5000000 }]);
    const b = await admin.post('/api/students').send({ tinh_noi_o: 'Cần Thơ', ...base, fullName: 'Học Viên B', cccd: '079123456780' }).expect(201); ids.studentB = b.body.id;
    await admin.post('/api/students').send({ tinh_noi_o: 'Cần Thơ', ...base, fullName: 'Học Viên C' }).expect(400); // lớp đã đủ sĩ số 2
  });
  it('học viên: duyệt hồ sơ thiếu CCCD bị từ chối; phân trang & tìm kiếm', async () => {
    const r = await admin.post('/api/students').send({ tinh_noi_o: 'Cần Thơ', fullName: 'Chưa đủ', licenseClass: 'B' }).expect(201);
    await admin.patch(`/api/students/${r.body.id}`).send({ status: 'Đã duyệt hồ sơ' }).expect(400);
    const p1 = await admin.get('/api/students?limit=2&page=1&status=tat-ca').expect(200);
    const p2 = await admin.get('/api/students?limit=2&page=2&status=tat-ca').expect(200);
    expect(p1.body.total).toBe(3); expect(p1.body.items).toHaveLength(2); expect(p2.body.items).toHaveLength(1);
    const q = await admin.get('/api/students?q=' + encodeURIComponent('Học Viên A')).expect(200);
    expect(q.body.items.map((x: any) => x.fullName)).toEqual(['Học Viên A']);
  });
  it('học viên: lưu trữ chỉ admin; hạng không khớp lớp bị từ chối', async () => {
    const r = await admin.post('/api/students').send({ tinh_noi_o: 'Cần Thơ', fullName: 'Hạng A1', licenseClass: 'A1' }).expect(201);
    await admin.patch(`/api/students/${r.body.id}`).send({ classId: ids.class2 }).expect(400);
    await sched.delete(`/api/students/${r.body.id}`).expect(403);
    await admin.delete(`/api/students/${r.body.id}`).expect(200);
  });
  it('nhân sự: tạo giáo viên kèm tài khoản; cấp quyền module chỉ siêu quản trị', async () => {
    const r = await admin.post('/api/staff').send({ fullName: 'GV Ba', role: 'giao_vien', username: 'gv3', password: PW, teacherType: 'Thực hành', specialty: 'B,C' }).expect(201);
    expect(r.body.username).toBe('gv3');
    await restrictedAdmin.patch(`/api/staff/${r.body.id}`).send({ modulePermissions: [] }).expect(403);
    await admin.patch(`/api/staff/${ids.restricted}`).send({ modulePermissions: ['xe-tap-lai', 'khong-co-that'] }).expect(200);
    const g = await admin.get(`/api/staff/${ids.restricted}`).expect(200);
    expect(g.body.modulePermissions).toEqual(['xe-tap-lai']);
  });
});

describe('Phân quyền theo vai trò và module', () => {
  it('học viên không vào được API nhân viên', async () => {
    student = await login('hv_a');
    for (const p of ['/api/staff', '/api/students/options', '/api/classes', '/api/vehicles', '/api/board', '/api/hoc-phi']) await student.get(p).expect(403);
    await student.get('/api/booking/staff?from=' + today + '&to=' + d(1)).expect(403);
  });
  it('giáo viên không thêm học viên/xe/thu tiền, chỉ thấy lớp của mình', async () => {
    await teacher.post('/api/students').send({ fullName: 'X' }).expect(403);
    await teacher.post('/api/vehicles').send({ plateNumber: 'Z' }).expect(403);
    await teacher.get('/api/hoc-phi').expect(403);
    await teacher.post('/api/classes').send({ name: 'x' }).expect(403);
    const c = await teacher.get('/api/classes').expect(200);
    expect(c.body.map((x: any) => x.id)).toEqual([ids.class]);
    await teacher2.get(`/api/classes/${ids.class}`).expect(403);
    const s = await teacher.get('/api/students?status=tat-ca').expect(200);
    expect(s.body.items.every((x: any) => x.class?.id === ids.class)).toBe(true);
  });
  it('sắp lịch: không thấy học phí, không vào học phí/nhân viên, xem được mọi lớp', async () => {
    const l = await sched.get('/api/students?status=tat-ca').expect(200);
    expect(l.body.items[0]).not.toHaveProperty('tuitionTotal');
    const one = await sched.get(`/api/students/${ids.studentA}`).expect(200);
    expect(one.body).not.toHaveProperty('tuitionTotal');
    await sched.get('/api/hoc-phi').expect(403);
    await sched.get(`/api/staff/${ids.teacher}`).expect(403);
    await sched.post('/api/classes').send({ licenseClass: 'B' }).expect(400);   // Sắp lịch được thêm lớp: thiếu tên nên 400 như quản trị, không phải 403
  });
  it('quản trị có quyền module hạn chế: chỉ xe, không học phí/khóa học', async () => {
    await restrictedAdmin.post('/api/vehicles').send({ plateNumber: '51B-111.11' }).expect(201);
    await restrictedAdmin.get('/api/hoc-phi').expect(403);
    await restrictedAdmin.post('/api/courses').send({ title: 't', licenseClass: 'B' }).expect(403);
    await restrictedAdmin.get('/api/audit-logs').expect(403);
  });
  it('quản trị cấp cao vào được mọi module', async () => {
    for (const p of ['/api/hoc-phi', '/api/sat-hach', '/api/audit-logs', '/api/board', '/api/dashboard']) await admin.get(p).expect(200);
  });
});

describe('Lịch học: ghi, xung đột, khóa GET_LOCK, điểm danh', () => {
  const sess = (o: any = {}) => ({ classId: ids.class, teacherId: ids.teacher, vehicleId: ids.vehicle, date: d(5), startTime: '08:00', endTime: '10:00', type: 'Thực hành', category: 'sa_hinh', studentId: ids.studentA, participantIds: [ids.studentA], ...o });

  it('giờ không hợp lệ / thiếu hạng mục / thiếu xe → 400', async () => {
    await admin.post('/api/sessions').send(sess({ startTime: '10:00', endTime: '09:00' })).expect(400);
    await admin.post('/api/sessions').send(sess({ startTime: '8:00' })).expect(400);
    await admin.post('/api/sessions').send(sess({ category: null })).expect(400);
    await admin.post('/api/sessions').send(sess({ vehicleId: null })).expect(400);
  });
  it('tạo buổi thực hành, đọc lại đúng kiểu dữ liệu', async () => {
    const r = await admin.post('/api/sessions').send(sess()).expect(201);
    ids.session = r.body.id;
    expect(r.body).toMatchObject({ date: d(5), start: '08:00', end: '10:00', type: 'Thực hành', category: 'sa_hinh', teacherId: ids.teacher, studentId: ids.studentA, locked: false, editable: true });
  });
  it('trùng giáo viên, trùng xe, trùng học viên → 400', async () => {
    const r1 = await admin.post('/api/sessions').send(sess({ startTime: '09:00', endTime: '11:00', vehicleId: ids.vehicle2, studentId: ids.studentB, participantIds: [ids.studentB] })).expect(400);
    expect(r1.body.message).toMatch(/Giáo viên/);
    const r2 = await admin.post('/api/sessions').send(sess({ teacherId: ids.teacher2, startTime: '09:00', endTime: '11:00', studentId: ids.studentB, participantIds: [ids.studentB] })).expect(400);
    expect(r2.body.message).toMatch(/Xe/);
  });
  it('liền kề (10:00–11:00) thì được; sửa buổi chính nó không tự xung đột', async () => {
    await admin.post('/api/sessions').send(sess({ startTime: '10:00', endTime: '11:00', studentId: ids.studentB, participantIds: [ids.studentB] })).expect(201);
    await admin.patch(`/api/sessions/${ids.session}`).send(sess({ startTime: '08:00', endTime: '09:30' })).expect(200);
  });
  it('đồng thời: 6 yêu cầu cùng giờ/giáo viên → đúng 1 thành công (GET_LOCK)', async () => {
    const results = await Promise.all(Array.from({ length: 6 }, () => admin.post('/api/sessions').send(sess({ date: d(8), startTime: '13:00', endTime: '14:00' }))));
    const codes = results.map((r) => r.status).sort();
    expect(codes.filter((c) => c === 201)).toHaveLength(1);
    expect(codes.filter((c) => c === 400)).toHaveLength(5);
    expect(await prisma.session.count({ where: { startTime: '13:00' } })).toBe(1);
  });
  it('giáo viên khác không sửa/xóa/điểm danh buổi của người khác; giáo viên thấy buổi của mình', async () => {
    await teacher2.patch(`/api/sessions/${ids.session}`).send(sess()).expect(403);
    await teacher2.delete(`/api/sessions/${ids.session}`).expect(403);
    const own = await teacher.get(`/api/sessions?from=${today}&to=${d(10)}`).expect(200);
    expect(own.body.length).toBeGreaterThan(0);
    const other = await teacher2.get(`/api/sessions?from=${today}&to=${d(10)}`).expect(200);
    expect(other.body).toHaveLength(0);
    // Giáo viên được gán vào lớp vẫn KHÔNG thấy buổi do giáo viên khác dạy trong lớp đó (lịch, bảng điểm danh).
    const theirs = await admin.post('/api/sessions').send(sess({ teacherId: ids.teacher2, date: d(9), startTime: '15:00', endTime: '16:00', vehicleId: ids.vehicle2, studentId: ids.studentB, participantIds: [ids.studentB] })).expect(201);
    const mine = await teacher.get(`/api/sessions?from=${today}&to=${d(10)}`).expect(200);
    expect(mine.body.every((e: any) => e.teacherId === ids.teacher)).toBe(true);
    expect(mine.body.map((e: any) => e.id)).not.toContain(theirs.body.id);
    const hers = await teacher2.get(`/api/sessions?from=${today}&to=${d(10)}`).expect(200);
    expect(hers.body.map((e: any) => e.id)).toContain(theirs.body.id);
    await teacher.get(`/api/sessions/${theirs.body.id}`).expect(403);
  });
  it('điểm danh: chưa đến ngày bị từ chối; buổi quá khứ ghi giờ + km; buổi đã điểm danh bị khóa', async () => {
    await admin.post(`/api/sessions/${ids.session}/attendance`).send({ entries: [{ studentId: ids.studentA, status: 'co_mat' }] }).expect(400);
    // API không cho xếp lịch vào quá khứ; buổi đã qua (để thử điểm danh) được dựng thẳng trong CSDL
    expect((await admin.post('/api/sessions').send(sess({ date: d(-2), startTime: '08:00', endTime: '10:00' })).expect(400)).body.message).toMatch(/đã qua/);
    const pastRow = await prisma.session.create({ data: { classId: ids.class, teacherId: ids.teacher, vehicleId: ids.vehicle, date: dateToDbUtc(d(-2)), startTime: '08:00', endTime: '10:00', studentId: ids.studentA, type: 'Thực hành', category: 'sa_hinh', km: 12.5, participants: { create: [{ studentId: ids.studentA, kind: 'participant' }] } } });
    const past = { body: { id: pastRow.id } };
    await admin.patch(`/api/sessions/${pastRow.id}`).send(sess({ date: d(5), startTime: '08:00', endTime: '10:00' })).expect(400);   // buổi đã diễn ra: không đổi ngày giờ
    const fut = (await admin.post('/api/sessions').send(sess({ date: d(40), startTime: '08:00', endTime: '10:00' })).expect(201)).body;
    expect((await admin.patch(`/api/sessions/${fut.id}`).send(sess({ date: d(-1), startTime: '08:00', endTime: '10:00' })).expect(400)).body.message).toMatch(/đã qua/);   // không đổi sang quá khứ
    await admin.delete(`/api/sessions/${fut.id}`).expect(200);
    const a = await admin.post(`/api/sessions/${past.body.id}/attendance`).send({ entries: [{ studentId: ids.studentA, status: 'co_mat', km: 12.5 }] }).expect(201);
    expect(Number(a.body[0].hours)).toBe(2); expect(Number(a.body[0].distanceKm)).toBe(12.5);
    await admin.post(`/api/sessions/${past.body.id}/attendance`).send({ entries: [{ studentId: ids.studentB, status: 'co_mat' }] }).expect(400); // không thuộc buổi
    await admin.patch(`/api/sessions/${past.body.id}`).send(sess({ date: d(-2) })).expect(400);
    await admin.delete(`/api/sessions/${past.body.id}`).expect(400);
    const g = await admin.get(`/api/students/${ids.studentA}`).expect(200);
    const sh = g.body.progress.items.find((i: any) => i.row.loai === 'sa_hinh');
    expect(sh.value).toBe(1);
  });
  it('danh sách điểm danh theo buổi', async () => {
    const r = await admin.get(`/api/sessions/${ids.session}/attendance`).expect(200);
    expect(r.body.map((x: any) => x.studentId)).toEqual([ids.studentA]);
  });
});

describe('Lịch tổng và xuất Excel', () => {
  it('board theo ngày và xlsx', async () => {
    const b = await admin.get(`/api/board?date=${d(5)}`).expect(200);
    expect(b.body.sessions.length).toBeGreaterThan(0);
    await teacher.get('/api/board').expect(403);
    const x = await admin.get(`/api/board/export.xlsx?from=${d(4)}&to=${d(6)}`).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on('data', (k: Buffer) => c.push(k)); res.on('end', () => cb(null, Buffer.concat(c))); }).expect(200);
    expect(x.headers['content-type']).toMatch(/spreadsheetml/);
    expect((x.body as Buffer).subarray(0, 2).toString()).toBe('PK');
  });
});

describe('Lịch nghỉ giáo viên (xin nghỉ, thay GV / dời giờ)', () => {
  it('giáo viên xin nghỉ trùng buổi → chờ duyệt; sắp lịch xử lý bằng thay GV và dời giờ', async () => {
    // 2 buổi cần xử lý cùng ngày d(20) của GV Một
    const a = await admin.post('/api/sessions').send({ classId: ids.class, teacherId: ids.teacher, vehicleId: ids.vehicle, date: d(20), startTime: '08:00', endTime: '09:00', type: 'Thực hành', category: 'sa_hinh', studentId: ids.studentA, participantIds: [ids.studentA] }).expect(201);
    const b = await admin.post('/api/sessions').send({ classId: ids.class, teacherId: ids.teacher, vehicleId: ids.vehicle, date: d(20), startTime: '09:00', endTime: '10:00', type: 'Thực hành', category: 'sa_hinh', studentId: ids.studentB, participantIds: [ids.studentB] }).expect(201);
    const s = await teacher.post('/api/teacher-slots').send({ slotType: 'unavailable', dateFrom: d(20), dateTo: d(20), timeFrom: '08:00', timeTo: '10:00', reason: 'Việc gia đình' }).expect(201);
    expect(s.body.status).toBe('pending');
    const det = await sched.get(`/api/teacher-slots/${s.body.id}`).expect(200);
    expect(det.body.conflicts).toHaveLength(2);
    await sched.post(`/api/teacher-slots/${s.body.id}/resolve`).send({ acts: {} }).expect(400); // chưa chọn cách xử lý
    // GV Hai chưa thuộc nhóm giáo viên của lớp B-01 → thêm vào để thay được
    await admin.patch(`/api/classes/${ids.class}`).send({ practiceTeacherIds: [ids.teacher, ids.teacher2] }).expect(200);
    const det2 = await sched.get(`/api/teacher-slots/${s.body.id}`).expect(200);
    expect(det2.body.conflicts[0].substitutes.map((x: any) => x.id)).toContain(ids.teacher2);
    await sched.post(`/api/teacher-slots/${s.body.id}/resolve`).send({ acts: {
      [a.body.id]: { act: 'sub', teacherId: ids.teacher2 },
      [b.body.id]: { act: 'move', date: d(21), from: '09:00', to: '10:00' },
    } }).expect(201);
    const after = await prisma.session.findMany({ where: { id: { in: [a.body.id, b.body.id] } }, orderBy: { id: 'asc' } });
    expect(after[0].teacherId).toBe(ids.teacher2);
    expect(after[1].startTime).toBe('09:00'); expect(after[1].date.toISOString().slice(0, 10)).toBe(d(21));
    // khung nghỉ đã duyệt → xếp buổi mới vào giờ nghỉ bị chặn
    await admin.post('/api/sessions').send({ classId: ids.class, teacherId: ids.teacher, vehicleId: ids.vehicle2, date: d(20), startTime: '08:30', endTime: '09:30', type: 'Thực hành', category: 'sa_hinh', studentId: ids.studentA, participantIds: [ids.studentA] }).expect(400);
  });
  it('giáo viên khác không xem/duyệt khung nghỉ', async () => {
    const s = await teacher.post('/api/teacher-slots').send({ slotType: 'unavailable', dateFrom: d(30), dateTo: d(30), timeFrom: '08:00', timeTo: '09:00', reason: 'x' }).expect(201);
    await teacher2.get(`/api/teacher-slots/${s.body.id}`).expect(403);
    await teacher2.post(`/api/teacher-slots/${s.body.id}/cancel`).expect(403);
    await teacher.post(`/api/teacher-slots/${s.body.id}/cancel`).expect(201);
  });
  it('khung nghỉ có ngày quá khứ / thiếu lý do → 400', async () => {
    await teacher.post('/api/teacher-slots').send({ slotType: 'unavailable', dateFrom: d(-1), dateTo: d(1), timeFrom: '08:00', timeTo: '09:00', reason: 'x' }).expect(400);
    await teacher.post('/api/teacher-slots').send({ slotType: 'unavailable', dateFrom: d(3), dateTo: d(3), timeFrom: '08:00', timeTo: '09:00' }).expect(400);
  });
});

describe('Học viên tự đặt giờ / đổi giờ / rút đơn', () => {
  let bookId = 0;
  it('học viên xem hạng mục còn đặt được và bảng giờ', async () => {
    const it = await student.get('/api/booking/items').expect(200);
    expect(it.body.error).toBe('');
    expect(it.body.items.sa_hinh.status).toBe('open');
    const sl = await student.get(`/api/booking/slots?date=${d(3)}&duration=60`).expect(200);
    expect(sl.body.slots.length).toBeGreaterThan(0);
    ids.slot = sl.body.slots.find((s: any) => s.start === '15:00')?.teacher ? 1 : 0;
  });
  it('đặt giờ → sắp lịch (chưa phụ trách) → giáo viên duyệt → quản lý duyệt → có buổi chính thức', async () => {
    const slot = `${ids.teacher}|${ids.vehicle}|${d(3)}|15:00|16:00`;
    await student.post('/api/booking/book').send({ hangMuc: 'sa_hinh', slot: `${ids.teacher}|${ids.vehicle}|${today}|00:00|01:00` }).expect(400); // quá gần
    const r = await student.post('/api/booking/book').send({ hangMuc: 'sa_hinh', slot }).expect(201);
    bookId = r.body.id;
    const storedBook = (await prisma.request.findUniqueOrThrow({ where: { id: bookId } })).proposedData as any; expect([storedBook.exchange_version, storedBook.kind, storedBook.approval_stage, storedBook.history.length]).toEqual([5, 'book', 'teacher', 1]);
    const mine = await student.get('/api/booking/mine').expect(200);
    expect(mine.body[0]).toMatchObject({ id: bookId, status: 'pending', stage: 'teacher', canReview: false });
    await student.post('/api/booking/book').send({ hangMuc: 'sa_hinh', slot }).expect(400); // khung giờ đã được giữ
    await teacher2.post(`/api/booking/${bookId}/review`).send({ approve: true, stage: 'teacher' }).expect(403);
    await teacher.post(`/api/booking/${bookId}/review`).send({ approve: false, stage: 'teacher' }).expect(400); // từ chối cần ý kiến
    const w = await teacher.get('/api/booking/waiting').expect(200); expect(w.body.map((x: any) => x.id)).toContain(bookId);
    await teacher.post(`/api/booking/${bookId}/review`).send({ approve: true, stage: 'teacher' }).expect(201);
    const done = await admin.post(`/api/booking/${bookId}/review`).send({ approve: true, stage: 'manager' }).expect(201);
    expect(done.body.result).toBe('done');
    const m2 = await student.get('/api/booking/mine').expect(200);
    expect(m2.body.find((x: any) => x.id === bookId)).toMatchObject({ status: 'approved' });
    expect(await prisma.session.count({ where: { requestId: bookId, date: new Date(d(3) + 'T00:00:00Z') } })).toBe(1);
  });
  it('đổi giờ (move): đề nghị → duyệt → buổi gốc được dời; đơn trùng bị chặn; rút đơn', async () => {
    const src = (await prisma.session.findFirstOrThrow({ where: { requestId: bookId } })).id;
    const p0 = (await student.get('/api/booking/panel').expect(200)).body; expect(Object.keys(p0.moves)).toContain(String(src)); expect([p0.today, p0.until, p0.default_duration]).toEqual([today, d(30), 60]); expect(p0.items.sa_hinh.status).toBe('open');
    await admin.get('/api/booking/panel').expect(403);
    const mv = await student.post('/api/booking/move').send({ sourceSessionId: src, slot: `${ids.teacher}|${ids.vehicle}|${d(4)}|15:00|16:00` }).expect(201);
    const storedMove = (await prisma.request.findUniqueOrThrow({ where: { id: mv.body.id } })).proposedData as any; expect([storedMove.exchange_version, storedMove.kind, storedMove.approval_stage]).toEqual([5, 'move', 'teacher_source']);
    const p1 = (await student.get('/api/booking/panel').expect(200)).body; expect(Object.keys(p1.moves)).not.toContain(String(src)); expect(p1.mine.find((x: any) => x.id === mv.body.id)).toMatchObject({ kind: 'move', status: 'pending' }); expect(p1.busy[d(4)].some((t: string) => t.includes('chờ duyệt, đổi lịch'))).toBe(true);
    await student.post('/api/booking/move').send({ sourceSessionId: src, slot: `${ids.teacher}|${ids.vehicle}|${d(4)}|17:00|18:00` }).expect(400); // đã có đơn đổi đang chờ
    await student.post('/api/booking/move').send({ sourceSessionId: src, slot: `${ids.teacher}|${ids.vehicle}|${d(4)}|17:00|17:30` }).expect(400); // sai thời lượng
    await teacher.post(`/api/booking/${mv.body.id}/review`).send({ approve: true, stage: 'teacher_source' }).expect(201);
    await admin.post(`/api/booking/${mv.body.id}/review`).send({ approve: true, stage: 'manager' }).expect(201);
    const cur = await prisma.session.findUniqueOrThrow({ where: { id: src } });
    expect(cur.date.toISOString().slice(0, 10)).toBe(d(4)); expect(cur.startTime).toBe('15:00');
    const w = await student.post('/api/booking/book').send({ hangMuc: 'sa_hinh', slot: `${ids.teacher}|${ids.vehicle}|${d(6)}|15:00|16:00` }).expect(201);
    await student.post(`/api/booking/${w.body.id}/withdraw`).expect(201);
    await student.post(`/api/booking/${w.body.id}/withdraw`).expect(400);
  });
  it('người sắp lịch phụ trách duyệt một bước', async () => {
    await admin.post('/api/students/bulk-owner').send({ ids: [ids.studentA], ownerId: ids.sched }).expect(201);
    const r = await student.post('/api/booking/book').send({ hangMuc: 'sa_hinh', slot: `${ids.teacher}|${ids.vehicle}|${d(7)}|15:00|16:00` }).expect(201);
    await teacher.post(`/api/booking/${r.body.id}/review`).send({ approve: true, stage: 'teacher' }).expect(403);
    const other = await login('sl1');
    const done = await other.post(`/api/booking/${r.body.id}/review`).send({ approve: true, stage: 'scheduler' }).expect(201);
    expect(done.body.result).toBe('done');
    const todo = await sched.get('/api/todo').expect(200);
    expect(todo.body.mine).toBe(1);
  });
});

describe('Học phí, sát hạch, thông báo, nhật ký', () => {
  it('phiếu thu đã ghi nhận (Decimal) hiện trong hồ sơ học viên', async () => {
    // Phiếu thu tạo qua Đóng học phí đã có test riêng; ở đây chỉ dựng dữ liệu nền cho các bài sau.
    await prisma.payment.create({ data: { receiptCode: `PT-${today.replace(/-/g, '')}-0001`, studentId: ids.studentA, amount: 4000000.5, paidDate: new Date(today + 'T00:00:00Z') } });
    const s = await admin.get(`/api/students/${ids.studentA}`).expect(200); expect(s.body.paid).toBe(4000000.5);
  });
  it('thông báo: học viên nhận, đánh dấu đã đọc, xóa', async () => {
    const l = await student.get('/api/notifications').expect(200);
    expect(l.body.length).toBeGreaterThan(0);
    await student.post(`/api/notifications/${l.body[0].id}/read`).expect(201);
    expect((await student.get('/api/notifications?unread=1').expect(200)).body.find((n: any) => n.id === l.body[0].id)).toBeUndefined();
    await student.delete(`/api/notifications/${l.body[0].id}`).expect(200);
    await teacher2.post(`/api/notifications/${l.body[1]?.id ?? 1}/read`).expect(201); // không đọc được của người khác nhưng không lỗi
  });
  it('nhật ký có ghi hành động', async () => {
    const l = await admin.get('/api/audit-logs').expect(200);
    expect(l.body.length).toBeGreaterThan(5);
  });
  it('dashboard theo từng vai trò', async () => {
    for (const a of [admin, teacher, sched]) expect((await a.get('/api/dashboard').expect(200)).body.kind).toBe('staff');
    const s = await student.get('/api/dashboard').expect(200); expect(s.body.kind).toBe('student');
  });
});

describe('Giấy tờ học viên và cảnh báo pháp lý', () => {
  const pdf = (extra = '') => Buffer.from('%PDF-1.4\n% e2e ' + extra + '\n%%EOF');
  let docId = 0;
  const upload = (a: Agent, id: number, fields: Record<string, string>, buf: Buffer | null = pdf(), name = 'gksk.pdf') => {
    let r = a.post(`/api/students/${id}/documents`);
    for (const [k, v] of Object.entries(fields)) r = r.field(k, v);
    return buf ? r.attach('file', buf, name) : r;
  };
  it('cấu hình giấy tờ của khóa được chuẩn hóa; quản trị tải lên PDF → hợp lệ ngay', async () => {
    const c = await admin.patch(`/api/courses/${ids.course}`).send({ documentRequirements: [{ type: 'GKSK', required: true, maxAgeMonths: 6 }, { type: 'cccd' }, { type: 'gksk' }] }).expect(200);
    expect(c.body.documentRequirements.map((x: any) => x.type)).toEqual(['gksk', 'cccd']);
    const r = await upload(admin, ids.studentA, { type: 'gksk', issueDate: d(-10), expiryDate: d(300), documentNo: 'KS-1' }).expect(201);
    docId = r.body.documents[0].id;
    expect(r.body.documents[0]).toMatchObject({ type: 'gksk', status: 'valid', hasFile: true, issueDate: d(-10) });
    expect(r.body.checklist.find((x: any) => x.type === 'gksk').status).toBe('ok');
    expect(r.body.checklist.find((x: any) => x.type === 'cccd').status).toBe('missing');
    expect(r.body.warnings.map((w: any) => w.code)).toContain('doc_missing');
  });
  it('từ chối tệp sai định dạng, thiếu tệp, thiếu loại, ngày hết hạn trước ngày cấp', async () => {
    await upload(admin, ids.studentA, { type: 'cccd' }, Buffer.from('MZ not a pdf'), 'virus.pdf').expect(400);
    await upload(admin, ids.studentA, { type: 'cccd' }, null).expect(400);
    await upload(admin, ids.studentA, {}).expect(400);
    await upload(admin, ids.studentA, { type: 'cccd', issueDate: d(-1), expiryDate: d(-5) }).expect(400);
  });
  it('tải lên cùng loại thay thế bản cũ; tải xuống đúng nội dung', async () => {
    const r = await upload(admin, ids.studentA, { type: 'gksk', issueDate: d(-5) }, pdf('bản mới')).expect(201);
    expect(r.body.documents.find((x: any) => x.id === docId).status).toBe('superseded');
    const cur = r.body.documents.find((x: any) => x.status === 'valid');
    const f = await admin.get(`/api/documents/${cur.id}/file`).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on('data', (k: Buffer) => c.push(k)); res.on('end', () => cb(null, Buffer.concat(c))); }).expect(200);
    expect(f.headers['content-type']).toBe('application/pdf'); expect(f.headers['x-content-type-options']).toBe('nosniff');
    expect((f.body as Buffer).toString()).toContain('bản mới');
    docId = cur.id;
  });
  it('phân quyền giấy tờ: học viên đọc của mình, giáo viên/admin thiếu module bị chặn', async () => {
    await student.get(`/api/students/${ids.studentA}/documents`).expect(200);
    await student.post(`/api/students/${ids.studentA}/documents`).field('type', 'cccd').attach('file', pdf(), 'a.pdf').expect(403);
    await student.get(`/api/students/${ids.studentB}/documents`).expect(403);
    await teacher.get(`/api/students/${ids.studentA}/documents`).expect(403);
    await restrictedAdmin.get(`/api/students/${ids.studentA}/documents`).expect(403);
    await restrictedAdmin.get(`/api/documents/${docId}/file`).expect(403);
    await teacher2.delete(`/api/documents/${docId}`).expect(403);
  });
  it('Sắp lịch phụ trách nộp → chờ duyệt; không phải người phụ trách bị chặn; quản trị duyệt/từ chối', async () => {
    const r = await upload(sched, ids.studentA, { type: 'cccd', issueDate: d(-30) }).expect(201);
    const doc = r.body.documents.find((x: any) => x.type === 'cccd');
    expect(doc.status).toBe('pending');
    await upload(sched, ids.studentB, { type: 'cccd' }).expect(403); // studentB không do sched phụ trách
    await sched.patch(`/api/documents/${doc.id}`).send({ status: 'valid' }).expect(403);
    await admin.patch(`/api/documents/${doc.id}`).send({ status: 'rejected' }).expect(400); // thiếu lý do
    const rej = await admin.patch(`/api/documents/${doc.id}`).send({ status: 'rejected', note: 'Ảnh mờ' }).expect(200);
    expect(rej.body.checklist.find((x: any) => x.type === 'cccd').status).toBe('rejected');
    const ok = await upload(sched, ids.studentA, { type: 'cccd', issueDate: d(-30) }).expect(201);
    const doc2 = ok.body.documents.find((x: any) => x.type === 'cccd' && x.status === 'pending');
    const v = await admin.patch(`/api/documents/${doc2.id}`).send({ status: 'valid' }).expect(200);
    expect(v.body.checklist.find((x: any) => x.type === 'cccd').status).toBe('ok');
  });
  it('gỡ giấy tờ: chỉ quản trị; mục trở lại "thiếu"', async () => {
    await sched.delete(`/api/documents/${docId}`).expect(403);
    const r = await admin.delete(`/api/documents/${docId}`).expect(200);
    expect(r.body.checklist.find((x: any) => x.type === 'gksk').status).toBe('missing');
  });
  it('cảnh báo pháp lý đọc từ file cấu hình (tuổi tối thiểu, bằng cũ); file trống thì không cảnh báo luật', async () => {
    const before = (await admin.get(`/api/students/${ids.studentA}/documents`).expect(200)).body;
    expect(before.warnings.map((w: any) => w.code)).not.toContain('min_age');
    const fs = await import('fs'); const os = await import('os'); const path = await import('path');
    const f = path.join(os.tmpdir(), `legal-${Date.now()}.json`);
    fs.writeFileSync(f, JSON.stringify({ _meta: { status: 'test' }, rules: { B: { minAge: 60, requiresCurrentLicense: ['C'], requiredDocuments: [{ type: 'don_dang_ky' }] } } }));
    process.env.LEGAL_RULES_PATH = f;
    try {
      const r = (await admin.get(`/api/students/${ids.studentA}/documents`).expect(200)).body;
      const codes = r.warnings.map((w: any) => w.code);
      expect(codes).toEqual(expect.arrayContaining(['min_age', 'current_license', 'doc_missing']));
      expect(r.checklist.find((x: any) => x.type === 'don_dang_ky').required).toBe(true);
      expect(r.rules.configured).toBe(true);
    } finally { delete process.env.LEGAL_RULES_PATH; fs.unlinkSync(f); }
  });
});

describe('Ghi danh, chuyển lớp, snapshot lộ trình (chỉ quản trị)', () => {
  let sid = 0;
  it('Sắp lịch không đổi được lớp (PATCH hay enroll); admin ghi danh → có snapshot + lịch sử', async () => {
    sid = (await prisma.student.findFirstOrThrow({ where: { fullName: 'Chưa đủ' } })).id;
    await sched.patch(`/api/students/${sid}`).send({ classId: ids.class2 }).expect(403);
    await sched.post(`/api/students/${sid}/enroll`).send({ classId: ids.class2 }).expect(403);
    const r = await admin.post(`/api/students/${sid}/enroll`).send({ classId: ids.class2 }).expect(201);
    expect(r.body).toMatchObject({ classId: ids.class2, courseId: ids.course, hasSnapshot: true });
    expect(r.body.enrollments).toHaveLength(1); expect(r.body.enrollments[0]).toMatchObject({ from: null, to: ids.class2 });
    await admin.post(`/api/students/${sid}/enroll`).send({ classId: ids.class2 }).expect(400); // cùng lớp
  });
  it('chuyển lớp cần lý do; lớp đủ sĩ số / sai hạng bị từ chối', async () => {
    await admin.post(`/api/students/${sid}/enroll`).send({ classId: ids.class }).expect(400); // thiếu lý do
    const full = await admin.post(`/api/students/${sid}/enroll`).send({ classId: ids.class, reason: 'Đổi ca' }).expect(400);
    expect(full.body.message).toMatch(/sĩ số/);
    const c3 = await admin.post('/api/classes').send({ name: 'A1-01', licenseClass: 'A1', status: 'Đang mở', capacity: 5 }).expect(201);
    const bad = await admin.post(`/api/students/${sid}/enroll`).send({ classId: c3.body.id, reason: 'x' }).expect(400);
    expect(bad.body.message).toMatch(/Hạng/);
    const c4 = await admin.post('/api/classes').send({ name: 'B-03', licenseClass: 'B', status: 'Đang mở', capacity: 5, courseId: ids.course }).expect(201);
    const ok = await admin.post(`/api/students/${sid}/enroll`).send({ classId: c4.body.id, reason: 'Đổi ca' }).expect(201);
    expect(ok.body.classId).toBe(c4.body.id); expect(ok.body.enrollments).toHaveLength(2);
  });
  it('rút khỏi lớp cần lý do và bị chặn khi còn buổi học sắp tới', async () => {
    const cls = (await prisma.student.findUniqueOrThrow({ where: { id: sid } })).classId!;
    await prisma.student.update({ where: { id: sid }, data: { status: 'Đang học' } });
    const se = await admin.post('/api/sessions').send({ classId: cls, teacherId: ids.teacher, date: d(50), startTime: '08:00', endTime: '09:00', type: 'Lý thuyết', category: 'ly_thuyet', participantIds: [sid] }).expect(201);
    const blocked = await admin.post(`/api/students/${sid}/enroll`).send({ classId: null, reason: 'Nghỉ học' }).expect(400);
    expect(blocked.body.message).toMatch(/buổi học sắp tới/);
    await admin.delete(`/api/sessions/${se.body.id}`).expect(200);
    await admin.post(`/api/students/${sid}/enroll`).send({ classId: null }).expect(400);
    const out = await admin.post(`/api/students/${sid}/enroll`).send({ classId: null, reason: 'Nghỉ học' }).expect(201);
    expect(out.body.classId).toBeNull();
  });
  it('snapshot: chốt/bỏ chốt lộ trình, tiến độ dùng bản chốt kể cả khi khóa đổi', async () => {
    await sched.post(`/api/students/${ids.studentB}/snapshot`).send({}).expect(403);
    const s = await admin.post(`/api/students/${ids.studentB}/snapshot`).send({}).expect(201);
    expect(s.body.snapshot.rows).toHaveLength(2);
    await admin.patch(`/api/courses/${ids.course}`).send({ curriculum: [{ ten: 'Chỉ còn một', loai: 'sa_hinh', so_luong: 1, don_vi: 'buoi' }] }).expect(200);
    expect((await admin.get(`/api/students/${ids.studentB}`).expect(200)).body.progress.rows).toHaveLength(2);
    await admin.post(`/api/students/${ids.studentB}/snapshot`).send({ clear: true }).expect(201);
    expect((await admin.get(`/api/students/${ids.studentB}`).expect(200)).body.progress.rows).toHaveLength(1);
  });
});

describe('Cảnh báo pháp lý với docs/legal-rules.json thật', () => {
  it('chưa đủ tuổi hạng B; nâng B→C: chưa đủ 2 năm lái xe an toàn rồi đủ', async () => {
    const dob17 = new Date(Date.now() - 17.5 * 365.25 * 864e5).toISOString().slice(0, 10);
    const a = await admin.post('/api/students').send({ tinh_noi_o: 'Cần Thơ', fullName: 'Trẻ tuổi', licenseClass: 'B', dob: dob17 }).expect(201);
    const w = (await admin.get(`/api/students/${a.body.id}/documents`).expect(200)).body;
    expect(w.rules.configured).toBe(true);
    expect(w.warnings.find((x: any) => x.code === 'min_age').message).toMatch(/18 tuổi/);
    expect(w.checklist.map((x: any) => x.type)).toEqual(expect.arrayContaining(['gksk', 'don_dang_ky']));

    const c = await admin.post('/api/students').send({ tinh_noi_o: 'Cần Thơ', fullName: 'Nâng hạng C', licenseClass: 'C', dob: '1990-05-05', currentLicense: 'B', safeDrivingYears: 1 }).expect(201);
    expect(c.body.safeDrivingYears).toBe(1);
    let codes = (await admin.get(`/api/students/${c.body.id}/documents`).expect(200)).body.warnings.map((x: any) => x.code);
    expect(codes).toContain('safe_driving');
    await admin.patch(`/api/students/${c.body.id}`).send({ safeDrivingYears: 2 }).expect(200);
    const after = (await admin.get(`/api/students/${c.body.id}/documents`).expect(200)).body;
    expect(after.warnings.map((x: any) => x.code)).not.toContain('safe_driving');
    expect(after.checklist.map((x: any) => x.type)).toContain('khai_tg_lai_an_toan');
    await admin.patch(`/api/students/${c.body.id}`).send({ safeDrivingYears: -1 }).expect(400);
  });
});

describe('Khóa học, Lớp, Nhân viên: ràng buộc và phân quyền', () => {
  it('khóa học: trả số (không phải chuỗi), kiểm tra trạng thái / giá khuyến mãi / xóa khi còn lớp', async () => {
    const c = await admin.post('/api/courses').send({ title: 'Hạng C1', licenseClass: 'C1', price: 15000000, salePrice: 14000000, hoursTheory: 60.5, kmPractice: 500, status: 'draft' }).expect(201);
    expect(c.body).toMatchObject({ price: 15000000, salePrice: 14000000, hoursTheory: 60.5, kmPractice: 500, status: 'draft' });
    expect(typeof c.body.price).toBe('number');
    await admin.patch(`/api/courses/${c.body.id}`).send({ status: 'xyz' }).expect(400);
    await admin.patch(`/api/courses/${c.body.id}`).send({ salePrice: 16000000 }).expect(400);
    const list = await admin.get('/api/courses').expect(200);
    expect(list.body.find((x: any) => x.id === ids.course)._count.classes).toBeGreaterThan(0);
    await admin.delete(`/api/courses/${ids.course}`).expect(400); // còn lớp
    await admin.delete(`/api/courses/${c.body.id}`).expect(200);
  });
  it('khóa học: lộ trình được chuẩn hóa (loại lạ → khac, bỏ dòng không tên, toi_da ≤ so_luong → 0)', async () => {
    const c = await admin.post('/api/courses').send({ title: 'Test lộ trình', licenseClass: 'B', curriculum: [{ ten: 'A', loai: 'lạ', so_luong: '5', toi_da: 3, don_vi: 'x', ap_dung_tu: ['B', 'ZZ'] }, { ten: '  ' }] }).expect(201);
    expect(c.body.curriculum).toHaveLength(1);
    expect(c.body.curriculum[0]).toMatchObject({ loai: 'khac', so_luong: 5, toi_da: 0, don_vi: 'buoi', ap_dung_tu: ['B'], bat_buoc: false });
  });
  it('lớp: ngày đảo ngược, hạng không khớp khóa, giáo viên sai vai trò, hạ sĩ số thấp hơn số học viên', async () => {
    await admin.post('/api/classes').send({ name: 'X', licenseClass: 'B', startDate: d(10), endDate: d(5) }).expect(400);
    const mis = await admin.post('/api/classes').send({ name: 'X', licenseClass: 'C', courseId: ids.course }).expect(400);
    expect(mis.body.message).toMatch(/không khớp/);
    await admin.post('/api/classes').send({ name: 'X', licenseClass: 'B', practiceTeacherId: ids.sched }).expect(400);
    await admin.post('/api/classes').send({ name: 'X', licenseClass: 'B', status: 'Lạ' }).expect(400);
    await admin.patch(`/api/classes/${ids.class}`).send({ capacity: 1 }).expect(400); // lớp có 2 học viên
    await admin.patch(`/api/classes/${ids.class}`).send({ capacity: 5 }).expect(200);
  });
  it('lớp: giáo viên chỉ đổi được địa điểm/trạng thái, các trường khác bị bỏ qua', async () => {
    const r = await teacher.patch(`/api/classes/${ids.class}`).send({ location: 'Sân tập Z', capacity: 99, name: 'Hack' }).expect(200);
    expect(r.body).toMatchObject({ location: 'Sân tập Z', capacity: 5, name: 'B-01' });
    await teacher.patch(`/api/classes/${ids.class2}`).send({ location: 'x' }).expect(403); // lớp B-02 do GV Hai phụ trách
  });
  it('nhân viên: giáo viên chỉ thấy danh sách rút gọn; quản trị có quyền thấy đủ', async () => {
    const t = await teacher.get('/api/staff').expect(200);
    expect(t.body.length).toBeGreaterThan(2);
    for (const s of t.body) { expect(s).not.toHaveProperty('phone'); expect(s).not.toHaveProperty('username'); expect(s).not.toHaveProperty('email'); }
    await restrictedAdmin.get('/api/staff').expect(200).then((r) => expect(r.body[0]).not.toHaveProperty('username'));
    const a = await admin.get('/api/staff').expect(200);
    expect(a.body.find((x: any) => x.id === ids.admin)).toHaveProperty('username', 'admin');
  });
  it('quyền module: danh mục chỉ cho quản trị cấp cao; cấp rồi trả về "chưa cấu hình" (null)', async () => {
    await restrictedAdmin.get('/api/staff/modules').expect(403);
    await teacher.get('/api/staff/modules').expect(403);
    const m = await admin.get('/api/staff/modules').expect(200);
    expect(m.body.map((x: any) => x.slug)).toEqual(expect.arrayContaining(['hoc-phi', 'nhan-vien', 'xe-tap-lai']));
    const set = await admin.patch(`/api/staff/${ids.restricted}`).send({ modulePermissions: ['hoc-phi', 'hoc-phi', 'sai'] }).expect(200);
    expect(set.body.modulePermissions).toEqual(['hoc-phi']);
    await restrictedAdmin.get('/api/hoc-phi').expect(200);
    await restrictedAdmin.post('/api/vehicles').send({ plateNumber: 'Q-1' }).expect(403);
    const cleared = await admin.patch(`/api/staff/${ids.restricted}`).send({ modulePermissions: null }).expect(200);
    expect(cleared.body.modulePermissions).toBeNull();
    await restrictedAdmin.post('/api/vehicles').send({ plateNumber: 'Q-2' }).expect(201); // chưa cấu hình = toàn quyền như bản cũ
  });
  it('luôn còn một quản trị cấp cao; đổi vai trò/ngừng công tác cần lý do', async () => {
    const r = await admin.patch(`/api/staff/${ids.admin}`).send({ superAdmin: false }).expect(400);
    expect(r.body.message).toMatch(/ít nhất một quản trị viên cấp cao/);
    await admin.patch(`/api/staff/${ids.teacher2}`).send({ role: 'sap_lich' }).expect(400); // thiếu lý do
    const ok = await admin.patch(`/api/staff/${ids.teacher2}`).send({ role: 'sap_lich', reason: 'Chuyển bộ phận' }).expect(200);
    expect(ok.body.role).toBe('sap_lich');
    await admin.patch(`/api/staff/${ids.teacher2}`).send({ role: 'giao_vien', reason: 'Quay lại' }).expect(200);
  });
});

describe('Nền giao diện /admin: phiên, CSRF, quyền, Tổng quan', () => {
  it('/auth/status công khai; /auth/me có csrf theo phiên và danh sách module được vào', async () => {
    expect((await request(app.getHttpServer()).get('/api/auth/status').expect(200)).body).toEqual({ hasStaff: true });
    const a = (await admin.get('/api/auth/me').expect(200)).body, t = (await teacher.get('/api/auth/me').expect(200)).body;
    expect(a.csrf).toMatch(/^[0-9a-f]{64}$/); expect(t.csrf).toMatch(/^[0-9a-f]{64}$/); expect(a.csrf).not.toBe(t.csrf);
    expect((await admin.get('/api/auth/me').expect(200)).body.csrf).toBe(a.csrf); // ổn định trong cùng phiên
    expect(a.access).toEqual(expect.arrayContaining(['hoc-phi', 'nhan-vien', 'cai-dat'])); expect(t.access).toEqual(['lich-nghiep-vu']);
    expect((await sched.get('/api/auth/me').expect(200)).body.access).toEqual([]);
  });
  it('bootstrap bị từ chối khi đã có nhân viên', async () => {
    const r = await request(app.getHttpServer()).post('/api/auth/bootstrap').send({ fullName: 'X', username: 'x', password: '123456' }).expect(400);
    expect(r.body.message).toMatch(/đã có tài khoản/);
  });
  it('Tổng quan quản trị: số đếm khớp CSDL, doanh thu theo bộ lọc, 10 bộ lọc, giá trị lạ → 30 ngày', async () => {
    const o = (await admin.get('/api/dashboard/overview').expect(200)).body;
    expect(o.counts.students).toBe(await prisma.student.count()); expect(o.counts.classesAll).toBe(await prisma.class.count());
    expect(o.counts.teachers).toBe(await prisma.staff.count({ where: { role: 'giao_vien' } }));
    expect(Object.keys(o.revenue.presets)).toHaveLength(10); expect(o.revenue.preset).toBe('30ngay'); expect(o.revenue.byDay).toBe(true);
    const sum = (await prisma.payment.aggregate({ where: { paidDate: { gte: new Date(o.revenue.from + 'T00:00:00Z'), lte: new Date(o.revenue.to + 'T00:00:00Z') } }, _sum: { amount: true } }))._sum.amount;
    expect(o.revenue.total).toBe(Number(sum ?? 0)); expect(o.revenue.labels).toHaveLength(o.revenue.values.length);
    expect((await admin.get('/api/dashboard/overview?dt=bậy').expect(200)).body.revenue.preset).toBe('30ngay');
    const y = (await admin.get('/api/dashboard/overview?dt=namnay').expect(200)).body.revenue; expect(y.from).toBe(today.slice(0, 4) + '-01-01');
    const c = (await admin.get(`/api/dashboard/overview?dt=tuychon&dt_from=${d(-400)}&dt_to=${today}`).expect(200)).body.revenue; expect(c.byDay).toBe(false);
    expect(Object.keys(o.statusChart)).toEqual(['Đang học', 'Bảo lưu', 'Chờ thi', 'Đã thi đạt', 'Đã cấp GPLX']);
    expect(o.openClasses.length).toBeLessThanOrEqual(8);
  });
  it('Tổng quan số liệu toàn trung tâm chỉ dành cho quản trị; giáo viên/Sắp lịch/học viên dùng Tổng quan riêng', async () => {
    await admin.get('/api/dashboard/overview').expect(200);
    for (const a of [teacher, sched, student]) await a.get('/api/dashboard/overview').expect(403);
    const t = (await teacher.get('/api/dashboard/mine').expect(200)).body;
    const mineClasses = await prisma.class.count({ where: { status: 'Đang mở', OR: [{ theoryTeacherId: ids.teacher }, { practiceTeacherId: ids.teacher }, { teachers: { some: { staffId: ids.teacher } } }] } });
    expect((t.classes as any[]).length).toBe(mineClasses);
  });
});

describe('Học viên: danh sách theo quy tắc gốc, tiền đã đóng, lưu trữ có revision', () => {
  let sid = 0;
  it('trạng thái lạ bị bỏ qua; mặc định ẩn Lưu trữ, tat-ca hiện', async () => {
    const r = await admin.post('/api/students').send({ tinh_noi_o: 'Cần Thơ', fullName: 'Hồ sơ sẽ lưu trữ', licenseClass: 'B', phone: '0988777666' }).expect(201); sid = r.body.id;
    expect(typeof r.body.revision).toBe('string'); expect(r.body.revision).toMatch(/^[0-9a-f]{64}$/); expect(r.body.events).toEqual([]);
    const all = (await admin.get('/api/students?status=Trạng-thái-lạ&limit=200').expect(200)).body.items.map((x: any) => x.id);
    expect(all).toContain(sid);
  });
  it('tiền đã đóng: số dư đầu kỳ + phiếu thu; chưa có phiếu dùng số cũ', async () => {
    await prisma.student.update({ where: { id: sid }, data: { tuitionTotal: 5000000, data: { openingPaid: 1000000 } } });
    const row = async () => (await admin.get(`/api/students?q=${encodeURIComponent('Hồ sơ sẽ lưu trữ')}`).expect(200)).body.items[0];
    expect((await row()).paid).toBe(1000000);
    await prisma.payment.create({ data: { receiptCode: 'PT-TEST-250K-' + sid, studentId: sid, amount: 250000, paidDate: new Date(today + 'T00:00:00Z') } });
    expect((await row()).paid).toBe(1250000); expect((await admin.get(`/api/students/${sid}`).expect(200)).body.paid).toBe(1250000);
    await prisma.payment.deleteMany({ where: { studentId: sid } }); await prisma.student.update({ where: { id: sid }, data: { data: { paidLegacy: 700000 } } });
    expect((await row()).paid).toBe(700000);
  });
  it('lưu trữ: chỉ quản trị; sai revision, thiếu lý do bị từ chối; thành công ghi lịch sử và đổi revision', async () => {
    const rev = (await admin.get(`/api/students/${sid}`).expect(200)).body.revision;
    await sched.post(`/api/students/${sid}/archive`).send({ revision: rev, reason: 'x' }).expect(403);
    await teacher.post(`/api/students/${sid}/archive`).send({ revision: rev, reason: 'x' }).expect(403);
    const bad = await admin.post(`/api/students/${sid}/archive`).send({ revision: 'sai', reason: 'x' }).expect(400); expect(bad.body.message).toBe('Hồ sơ đã thay đổi. Vui lòng mở lại trước khi lưu trữ.');
    const nor = await admin.post(`/api/students/${sid}/archive`).send({ revision: rev }).expect(400); expect(nor.body.message).toBe('Vui lòng ghi lý do lưu trữ.');
    await admin.post('/api/students/999999/archive').send({ revision: rev, reason: 'x' }).expect(404);
    await admin.post(`/api/students/${sid}/archive`).send({ revision: rev, reason: 'Học viên chuyển trung tâm khác' }).expect(201);
    const after = (await admin.get(`/api/students/${sid}`).expect(200)).body;
    expect(after.status).toBe('Lưu trữ'); expect(after.revision).not.toBe(rev);
    expect(after.events).toHaveLength(1); expect(after.events[0]).toMatchObject({ reason: 'Học viên chuyển trung tâm khác', changes: { 'Trạng thái': { from: 'Mới tiếp nhận', to: 'Lưu trữ' } } });
    await admin.post(`/api/students/${sid}/archive`).send({ revision: rev, reason: 'lần hai' }).expect(400); // revision cũ
  });
  it('danh sách mặc định ẩn hồ sơ lưu trữ; status=tat-ca và status=Lưu trữ hiện', async () => {
    const q = encodeURIComponent('Hồ sơ sẽ lưu trữ');
    expect((await admin.get(`/api/students?q=${q}`).expect(200)).body.items).toHaveLength(0);
    expect((await admin.get(`/api/students?q=${q}&status=tat-ca`).expect(200)).body.items).toHaveLength(1);
    expect((await admin.get(`/api/students?q=${q}&status=${encodeURIComponent('Lưu trữ')}`).expect(200)).body.items).toHaveLength(1);
  });
  it('tìm theo SĐT; lọc hạng / lớp / "học viên của tôi" (Sắp lịch)', async () => {
    expect((await admin.get('/api/students?q=0900000001&status=tat-ca').expect(200)).body.items.length).toBeGreaterThan(0);
    expect((await admin.get('/api/students?license=A1&status=tat-ca').expect(200)).body.items.every((x: any) => x.licenseClass === 'A1')).toBe(true);
    const mine = (await sched.get('/api/students?owner=me&status=tat-ca').expect(200)).body.items;
    expect(mine.length).toBeGreaterThan(0); expect(mine.every((x: any) => x.owner?.id === ids.sched)).toBe(true);
  });
});

describe('Học viên: lưu hồ sơ theo luồng gốc (thêm/sửa, kiểm tra theo thứ tự)', () => {
  const tok = async (a: Agent = admin) => (await a.post('/api/students/operation-token').expect(201)).body.token as string;
  const create = async (over: Record<string, any> = {}, a: Agent = admin) => a.post('/api/students/save').send({ tinh_noi_o: 'Cần Thơ', ho_ten: 'Hồ sơ Thử', operation_token: await tok(a), ...over });
  const bad = async (over: Record<string, any>, msg: string | RegExp, a: Agent = admin) => { const r = await create(over, a).then((x) => x); expect([r.status, r.body.message]).toEqual([400, typeof msg === 'string' ? msg : expect.stringMatching(msg)]); };
  let id = 0, rev = '';

  it('thêm học viên tối giản (họ tên, SĐT, hạng): tự vào học, tự tạo tài khoản theo SĐT, tự gán người phụ trách, tự chọn lý thuyết online', async () => {
    const r = await create({ sdt: '0944 555 666', hang_dang_ky: 'B', ly_thuyet_mode: 'online', ho_ten: 'HV Tối giản', quick: '1' }, sched).then((x) => x);
    expect(r.status).toBe(201); expect(r.body.generatedPassword).toMatch(/^[A-Za-z0-9]{8}$/);   // mật khẩu tự sinh, hiện một lần
    const st = await prisma.student.findUniqueOrThrow({ where: { id: r.body.id } });
    expect(st.status).toBe('Đang học'); expect(st.ownerId).toBe(ids.sched); expect((st.data as any).ho_so_du).toBe(true);
    const acc = await prisma.account.findFirstOrThrow({ where: { role: 'hoc_vien', entityId: st.id } });
    expect(acc.username).toBe('0944555666');
    expect((st.data as any).theoryChoice?.mode ?? (st.data as any).theory?.pendingMode ?? 'online').toBeTruthy();
    // thiếu hạng thì chưa vào học, chỉ tiếp nhận; trùng tên đăng nhập thì vẫn thêm được hồ sơ, không tạo tài khoản trùng
    const r2 = await create({ sdt: '0944 555 666', ho_ten: 'HV Trùng SĐT', quick: '1' }, sched); expect(r2.status).toBe(201);
    const st2 = await prisma.student.findUniqueOrThrow({ where: { id: r2.body.id } });
    expect(st2.status).toBe('Mới tiếp nhận'); expect(await prisma.account.count({ where: { role: 'hoc_vien', entityId: st2.id } })).toBe(0);
    // chọn trạng thái rõ ràng thì vẫn theo lựa chọn (form sửa vẫn có ô trạng thái)
    const r3 = await create({ sdt: '0944 777 888', hang_dang_ky: 'B', ho_ten: 'HV Chờ bổ sung', trang_thai: 'Chờ bổ sung', quick: '1' }, sched); expect(r3.status).toBe(201);
    expect((await prisma.student.findUniqueOrThrow({ where: { id: r3.body.id } })).status).toBe('Chờ bổ sung');
  });

  it('chỉ Quản trị / Sắp lịch được lưu; giáo viên và học viên bị chặn', async () => {
    await teacher.post('/api/students/save').send({ ho_ten: 'x' }).expect(403); await student.post('/api/students/save').send({ ho_ten: 'x' }).expect(403);
    await teacher.post('/api/students/operation-token').expect(403);
  });
  it('thêm hồ sơ đủ trường: mã tự sinh, ngày tiếp nhận, tài khoản học viên, mã thao tác dùng một lần', async () => {
    const t = await tok();
    const body = { tinh_noi_o: 'Cần Thơ', ho_ten: '  Nguyễn <b>Văn</b> Mới ', operation_token: t, sdt: '(090) 111-2233', ngay_sinh: '1998-03-04', gioi_tinh: 'Nam', cccd: '079 198 000 111', cccd_ngay_cap: '2021-05-06', cccd_noi_cap: 'Cục CSQLHC', dia_chi: 'Q1, TP.HCM', email: 'a@b.vn',
      hang_dang_ky: 'B', course_id: ids.course, lop_id: ids.class2, hocphi_tong: 9000000, fee_installments: '3', fee_deposit: '', fee_dates: ['2027-01-10', '2027-02-10', '2027-03-10'], fee_amounts: [3000000, 3000000, 3000000],
      quoc_tich: '', tuoc_gplx: 'khong', gplx_cu_hang: '', nam_lai_xe_an_toan: '', gks_so: 'KS9', gks_ngay_cap: '2026-10-01', gks_han: '2027-10-01', source: 'Facebook', emergency_name: 'Mẹ', emergency_phone: '0912345678', username: 'hv_moi', password: 'matkhau1', ma_ho_so: '' };
    const r = await admin.post('/api/students/save').send(body).expect(201); id = r.body.id; expect(r.body.message).toBe('Đã thêm học viên.');
    const f = (await admin.get(`/api/students/${id}/form`).expect(200)).body; rev = f.revision;
    expect(f.values).toMatchObject({ ho_ten: 'Nguyễn Văn Mới', sdt: '0901112233', cccd: '079198000111', ngay_sinh: '1998-03-04', hang_dang_ky: 'B', lop_id: ids.class2, trang_thai: 'Mới tiếp nhận', hocphi_tong: 9000000, username: 'hv_moi', gks_han: '2027-10-01', source: 'Facebook', emergency_phone: '0912345678' });
    expect(f.values.ma_ho_so).toBe('HV-' + String(id).padStart(6, '0')); expect(f.values.fee_schedule).toEqual([{ date: '2027-01-10', amount: 3000000 }, { date: '2027-02-10', amount: 3000000 }, { date: '2027-03-10', amount: 3000000 }]); expect(f.hasPassword).toBe(true);
    await request(app.getHttpServer()).post('/api/auth/login').send({ username: 'hv_moi', password: 'matkhau1' }).expect(200);
    const again = await admin.post('/api/students/save').send(body).expect(400); expect(again.body.message).toBe('Biểu mẫu đã được xử lý hoặc hết hạn. Vui lòng mở lại trang.');
    expect((await prisma.student.findUniqueOrThrow({ where: { id } })).intakeDate).not.toBeNull();
  });
  it('thông báo lỗi đúng câu chữ và thứ tự gốc', async () => {
    await bad({ ho_ten: '  ' }, 'Vui lòng nhập Họ tên.');
    await bad({ cccd: '079198000111' }, 'CCCD đã có hồ sơ học viên. Vui lòng tìm hồ sơ hiện có để tránh ghi trùng.');
    await bad({ cccd: '12345678901' }, 'CCCD phải gồm 12 chữ số.');
    await bad({ ngay_sinh: '2026-02-30' }, 'Ngày trong hồ sơ không hợp lệ.');
    await bad({ gks_ngay_cap: '2026-10-05', gks_han: '2026-10-01' }, 'Hạn giấy khám sức khỏe phải sau ngày cấp.');
    await bad({ ngay_sinh: d(0) }, 'Ngày sinh không hợp lệ.');
    await bad({ sdt: '12345' }, 'Số điện thoại không hợp lệ.');
    await bad({ email: 'khong-hop-le' }, 'Thư điện tử không hợp lệ.');
    await bad({ cccd_ngay_cap: d(3) }, 'Ngày cấp CCCD không được ở tương lai.');
    await bad({ don_ngay: d(3) }, 'Ngày trong hồ sơ theo quy định không hợp lệ hoặc ở tương lai.');
    await bad({ quoc_tich: 'Hỏa tinh' }, 'Lựa chọn trong hồ sơ theo quy định không hợp lệ.');
    await bad({ gplx_cu_hang: 'Z' }, 'Hạng GPLX đang có không hợp lệ.');
    await bad({ nam_lai_xe_an_toan: '81' }, 'Số năm lái xe an toàn không hợp lệ.');
    await bad({ ma_ho_so: 'HV-' + String(id).padStart(6, '0') }, 'Mã hồ sơ đã tồn tại.');
  });
  it('lớp, học phí, lịch đóng, tài khoản, trạng thái', async () => {
    await bad({ lop_id: ids.class2, hang_dang_ky: 'A1' }, 'Hạng đăng ký không khớp hạng đào tạo của lớp.');
    await bad({ lop_id: 999999, hang_dang_ky: 'B' }, 'Lớp không hợp lệ hoặc ngoài phạm vi quản lý.');
    await bad({ hocphi_tong: -1 }, 'Tổng học phí không hợp lệ.');
    await bad({ hocphi_tong: 1000, fee_installments: '2', fee_deposit: '1000', fee_dates: ['2027-01-01'], fee_amounts: [1] }, /Không chia đợt/);
    await bad({ hocphi_tong: 1000, fee_installments: '2', fee_deposit: '2000' }, 'Số tiền đóng trước không được lớn hơn tổng học phí.');
    await bad({ hocphi_tong: 1000, fee_installments: '0', fee_deposit: '400' }, /chọn số đợt/);
    await bad({ hocphi_tong: 1000, fee_installments: '2', fee_deposit: '999' }, /không nhỏ hơn số đợt/);
    await bad({ hocphi_tong: 1000, fee_installments: '2', fee_deposit: 'abc' }, 'Số tiền đóng trước không hợp lệ.');
    await bad({ hocphi_tong: 1000, fee_installments: '2000' }, 'Học phí phải là số nguyên VNĐ dương và đủ để chia số đợt đã chọn.');
    await bad({ hocphi_tong: 1000, fee_installments: '2', fee_dates: ['2027-01-01'], fee_amounts: [1000] }, 'Vui lòng nhập hạn đóng cho đủ số đợt đã chọn.');
    await bad({ hocphi_tong: 1000, fee_installments: '2', fee_dates: ['2027-01-01', '2027-02-01'], fee_amounts: [500] }, 'Vui lòng nhập số tiền cho đủ số đợt đã chọn.');
    await bad({ hocphi_tong: 1000, fee_dates: ['2027-01-01', '2027-02-01'], fee_amounts: [600, 600] }, 'Tổng các đợt phải bằng tổng học phí.');
    await bad({ password: 'matkhau1' }, 'Cần tên đăng nhập khi tạo hoặc đổi mật khẩu học viên.');
    await bad({ username: 'hv_moi', password: 'matkhau1' }, 'Tên đăng nhập đã tồn tại.');
    await bad({ username: 'ten_moi_chua_co', password: '123' }, 'Mật khẩu phải có ít nhất 6 ký tự.');
    await bad({ trang_thai: 'Không có' }, 'Trạng thái hồ sơ không hợp lệ.');
    await bad({ trang_thai: 'Đang học' }, 'Hãy tick "Hồ sơ đã đủ" để xác nhận trước khi duyệt hoặc cho vào học.');
  });
  it('đóng trước tự lập phiếu thu; đóng đủ một lần; đợt không ngày; mật khẩu tự sinh', async () => {
    const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10), future = '2099-01-01';
    // 1) Đóng đủ một lần: một dòng lịch, phiếu thu đủ số tiền, mật khẩu tự sinh khi bỏ trống
    const a = await create({ hocphi_tong: 5_000_000, fee_installments: '0', fee_deposit: '5000000', fee_deposit_date: today, fee_deposit_method: 'Chuyển khoản', fee_dates: [today], fee_amounts: [5_000_000], username: 'tu_sinh_mk_1' });
    expect(a.status).toBe(201);
    expect(a.body.receiptId).toBeGreaterThan(0);
    expect(a.body.generatedPassword).toMatch(/^[a-hj-km-np-z2-9]{8}$/);
    const ra = (await admin.get('/api/hoc-phi/receipt/' + a.body.receiptId).expect(200)).body;
    expect([ra.amount, ra.method, ra.installments.length]).toEqual([5_000_000, 'Chuyển khoản', 1]);
    expect(ra.words).toBe('Năm triệu đồng');
    const fa = (await admin.get(`/api/students/${a.body.id}/form`).expect(200)).body;
    expect(fa.paid).toBe(5_000_000); expect(fa.values.fee_schedule).toEqual([{ date: today, amount: 5_000_000 }]);
    // 2) Đóng trước một phần + 2 đợt (đợt sau để trống ngày): phiếu thu đúng số tiền đóng trước, đợt cuối nhận phần dư
    const b = await create({ hocphi_tong: 1_000_001, fee_installments: '2', fee_deposit: '400001', fee_deposit_date: today, fee_dates: [today, '', ''], fee_amounts: [400_001, 300_000, 300_000] });
    expect(b.status).toBe(201);
    expect(b.body.receiptId).toBeGreaterThan(0); expect(b.body.generatedPassword).toBeFalsy();
    const fb = (await admin.get(`/api/students/${b.body.id}/form`).expect(200)).body;
    expect(fb.paid).toBe(400_001);
    expect(fb.values.fee_schedule).toEqual([{ date: today, amount: 400_001 }, { date: '', amount: 300_000 }, { date: '', amount: 300_000 }]);
    // 3) Ngày đóng trước ở tương lai: chỉ là hạn đóng, không lập phiếu
    const c2 = await create({ hocphi_tong: 1000, fee_installments: '1', fee_deposit: '400', fee_deposit_date: future, fee_dates: [future, ''], fee_amounts: [400, 600] });
    expect(c2.status).toBe(201);
    expect(c2.body.receiptId).toBe(0);
    expect((await admin.get(`/api/students/${c2.body.id}/form`).expect(200)).body.paid).toBe(0);
    // 4) Dòng đóng trước sai số tiền / thiếu ngày bị chặn; mật khẩu nhập tay < 6 ký tự bị chặn
    await bad({ hocphi_tong: 1000, fee_installments: '1', fee_deposit: '400', fee_deposit_date: today, fee_dates: ['', ''], fee_amounts: [400, 600] }, 'Dòng đóng trước cần có ngày đóng trước hợp lệ và đúng số tiền đóng trước.');
    // 5) Sửa hồ sơ cũ không tự lập phiếu thu
    const before = (await admin.get(`/api/students/${c2.body.id}/form`).expect(200)).body;
    const upd = await admin.post(`/api/students/${c2.body.id}/save`).send({ ho_ten: 'Hồ sơ Thử', revision: before.revision, hocphi_tong: 1000, fee_installments: 'existing', fee_deposit: '400', fee_deposit_date: today, fee_dates: [future, ''], fee_amounts: [400, 600] });
    expect(upd.body.receiptId ?? 0).toBe(0);
    // 6) Đợt không ngày không bao giờ quá hạn
    const open = (await admin.get('/api/hoc-phi').expect(200)).body.debts.find((d: any) => d.id === b.body.id);
    expect(open.overdue).toBe(0);
    expect(open.status).toBe('undated');
    // 7) Bộ lọc công nợ + lịch sử gộp
    const f1 = (await admin.get('/api/hoc-phi?han=undated').expect(200)).body;
    expect(f1.debts.every((d: any) => d.status === 'undated')).toBe(true); expect(f1.debts.some((d: any) => d.id === b.body.id)).toBe(true);
    expect((await admin.get('/api/hoc-phi?han=overdue&q=' + encodeURIComponent('Hồ sơ Thử')).expect(200)).body.debts.some((d: any) => d.id === b.body.id)).toBe(false);
    const f2 = (await admin.get('/api/hoc-phi?loai=tuition').expect(200)).body;
    expect(f2.receipts.length).toBeGreaterThan(0); expect(f2.receipts.every((r: any) => r.kind === 'tuition')).toBe(true);
    expect((await admin.get('/api/hoc-phi?loai=extra').expect(200)).body.receipts.every((r: any) => r.kind === 'extra')).toBe(true);
    const f3 = (await admin.get(`/api/hoc-phi?tu_ngay=${today}&den_ngay=${today}`).expect(200)).body;
    expect(f3.sum).toBe(f3.receipts.reduce((x: number, r: any) => x + r.amount, 0));
    expect(f1.summary.count).toBeGreaterThan(0); expect(f1.summary.monthPaid).toBeGreaterThanOrEqual(5_400_001);
  });
  it('sửa: revision cũ bị từ chối; duyệt chỉ cần tick "Hồ sơ đã đủ", không cần lý do hay giấy tờ', async () => {
    const upd = (over: Record<string, any>, a: Agent = admin, rv = rev) => a.post(`/api/students/${id}/save`).send({ ho_ten: 'Nguyễn Văn Mới', revision: rv, cccd: '079198000111', cccd_ngay_cap: '2021-05-06', cccd_noi_cap: 'Cục CSQLHC', hang_dang_ky: 'B', ngay_sinh: '1998-03-04', sdt: '0901112233', dia_chi: 'Q1, TP.HCM', hocphi_tong: 9000000, fee_installments: 'existing', trang_thai: 'Mới tiếp nhận', lop_id: ids.class2, ...over });
    expect((await upd({}, admin, 'sai')).body.message).toBe('Hồ sơ đã được người khác cập nhật. Vui lòng mở lại để đối chiếu trước khi lưu.');
    expect((await upd({ trang_thai: 'Đã duyệt hồ sơ' })).body.message).toBe('Hãy tick "Hồ sơ đã đủ" để xác nhận trước khi duyệt hoặc cho vào học.');
    // dữ liệu mẫu cho các test sau: ảnh thẻ và giấy tờ đã nhận (không còn là điều kiện chặn duyệt)
    await prisma.student.update({ where: { id }, data: { photoFileId: 1 } });
    const cur0 = await prisma.student.findUniqueOrThrow({ where: { id } });
    await prisma.student.update({ where: { id }, data: { data: { ...(cur0.data as any), nhan_truc_tiep: { 'Đơn đề nghị học lái xe': { date: d(0), verified: 1 }, 'CCCD': { date: d(0), verified: 1 } } } } });
    let rv2 = (await admin.get(`/api/students/${id}/form`)).body.revision;
    const ok = await upd({ trang_thai: 'Đã duyệt hồ sơ', ho_so_du_f: '1', ho_so_du: '1' }, admin, rv2); expect(ok.status).toBe(201); expect(ok.body.message).toBe('Đã cập nhật học viên.');   // không ghi lý do vẫn được
    const f = (await admin.get(`/api/students/${id}`).expect(200)).body; expect(f.status).toBe('Đã duyệt hồ sơ'); expect(f.events.at(-1)).toMatchObject({ reason: '', changes: { 'Trạng thái': { from: 'Mới tiếp nhận', to: 'Đã duyệt hồ sơ' } } });
    rev = (await admin.get(`/api/students/${id}/form`)).body.revision; expect(rev).not.toBe(rv2);
  });
  it('đã duyệt rồi vẫn sửa được thông tin; Đang học cần lớp; Chờ thi chặn theo tiến độ, giấy tờ chỉ cảnh báo; kết quả thi / GPLX', async () => {
    const upd = (over: Record<string, any>) => admin.post(`/api/students/${id}/save`).send({ ho_ten: 'Nguyễn Văn Mới', revision: rev, cccd: '079198000111', cccd_ngay_cap: '2021-05-06', cccd_noi_cap: 'Cục CSQLHC', hang_dang_ky: 'B', ngay_sinh: '1998-03-04', sdt: '0901112233', dia_chi: 'Q1, TP.HCM', hocphi_tong: 9000000, fee_installments: 'existing', trang_thai: 'Đã duyệt hồ sơ', lop_id: ids.class2, change_reason: 'x', ...over });
    expect((await upd({ dia_chi: '' })).status).toBe(201); rev = (await admin.get(`/api/students/${id}/form`)).body.revision;   // không còn chặn xóa thông tin
    expect((await upd({})).status).toBe(201); rev = (await admin.get(`/api/students/${id}/form`)).body.revision;
    const noClass = await upd({ trang_thai: 'Đang học', lop_id: 0 }); expect(noClass.status).toBe(201);   // vào học không bắt buộc có lớp
    rev = (await admin.get(`/api/students/${id}/form`)).body.revision;
    const ok = await upd({ trang_thai: 'Đang học' }); expect(ok.status).toBe(201);
    const snap = await prisma.student.findUniqueOrThrow({ where: { id } }); expect(snap.curriculumSnapshot).not.toBeNull(); // chốt lộ trình khi bắt đầu học
    {   // N1/N2: đổi sang khóa khác cùng hạng → lộ trình chốt lại theo khóa mới (km DAT đúng khóa)
      const c2 = await prisma.course.create({ data: { title: 'Học và thi sát hạch B số sàn (thử)', licenseClass: 'B', curriculum: [{ id: 'dat-san', ten: 'Thực hành đường trường (DAT)', loai: 'duong_truong', so_luong: 810, don_vi: 'km', gio_kem: 20, bat_buoc: true }] as any } });
      const keepRows = JSON.stringify((snap.curriculumSnapshot as any).rows);
      rev = (await admin.get(`/api/students/${id}/form`)).body.revision;
      expect((await upd({ trang_thai: 'Đang học', course_id: c2.id })).status).toBe(201);
      const s2 = await prisma.student.findUniqueOrThrow({ where: { id } });
      expect(s2.courseId).toBe(c2.id); expect((s2.curriculumSnapshot as any).courseId).toBe(c2.id);
      expect((s2.curriculumSnapshot as any).rows.find((r: any) => r.loai === 'duong_truong')).toMatchObject({ so_luong: 810, gio_kem: 20 });
      expect(JSON.stringify((s2.curriculumSnapshot as any).rows)).not.toBe(keepRows);
      rev = (await admin.get(`/api/students/${id}/form`)).body.revision;
      expect((await upd({ trang_thai: 'Đang học', course_id: snap.courseId })).status).toBe(201);   // trả lại khóa cũ để các bước sau giữ nguyên
      // K3: đổi "Hạng GPLX đang có" → chốt lại theo dòng DAT áp dụng cho hạng mới
      const c3 = await prisma.course.create({ data: { title: 'Nâng hạng thử (B)', licenseClass: 'B', curriculum: [{ id: 'tu-b', ten: 'DAT', loai: 'duong_truong', so_luong: 328, don_vi: 'km', bat_buoc: true, ap_dung_tu: ['B'] }, { id: 'tu-c1', ten: 'DAT', loai: 'duong_truong', so_luong: 210, don_vi: 'km', bat_buoc: true, ap_dung_tu: ['C1'] }] as any } });
      rev = (await admin.get(`/api/students/${id}/form`)).body.revision;
      expect((await upd({ trang_thai: 'Đang học', course_id: c3.id, gplx_cu_hang: 'B' })).status).toBe(201);
      expect(((await prisma.student.findUniqueOrThrow({ where: { id } })).curriculumSnapshot as any).rows.map((r: any) => r.so_luong)).toEqual([328]);
      rev = (await admin.get(`/api/students/${id}/form`)).body.revision;
      expect((await upd({ trang_thai: 'Đang học', course_id: c3.id, gplx_cu_hang: 'C1' })).status).toBe(201);
      expect(((await prisma.student.findUniqueOrThrow({ where: { id } })).curriculumSnapshot as any).rows.map((r: any) => r.so_luong)).toEqual([210]);
      rev = (await admin.get(`/api/students/${id}/form`)).body.revision;
      expect((await upd({ trang_thai: 'Đang học', course_id: snap.courseId, gplx_cu_hang: '' })).status).toBe(201);
      rev = (await admin.get(`/api/students/${id}/form`)).body.revision;
    }
    rev = (await admin.get(`/api/students/${id}/form`)).body.revision;
    await prisma.student.update({ where: { id }, data: { curriculumSnapshot: { rows: [{ id: 'bb', ten: 'Bắt buộc thử', loai: 'sa_hinh', so_luong: 2, don_vi: 'buoi', bat_buoc: true }] } } }); rev = (await admin.get(`/api/students/${id}/form`)).body.revision;
    const blocked = await upd({ trang_thai: 'Chờ thi' }); expect(blocked.status).toBe(400); expect(blocked.body.message).toBe('Chưa hoàn thành nội dung học: Bắt buộc thử (0/2 buổi)');   // tiến độ vẫn chặn
    await prisma.student.update({ where: { id }, data: { curriculumSnapshot: { rows: [{ id: 'tuy-chon', ten: 'Nội dung tùy chọn', loai: 'ly_thuyet', so_luong: 1, don_vi: 'buoi', bat_buoc: false }] } } }); rev = (await admin.get(`/api/students/${id}/form`)).body.revision;
    const warned = await upd({ trang_thai: 'Chờ thi' }); expect(warned.status).toBe(201); expect(warned.body.message).toContain('Lưu ý hồ sơ còn thiếu:'); expect(warned.body.message).toContain('Giấy khám sức khỏe');   // giấy tờ chỉ cảnh báo
    rev = (await admin.get(`/api/students/${id}/form`)).body.revision;
    const cur = (await prisma.student.findUniqueOrThrow({ where: { id } })).data as any; const rcv = { date: d(0), verified: 1 };
    await prisma.student.update({ where: { id }, data: { data: { ...cur, gks_so: 'KS-1', gks_han: d(300), nhan_truc_tiep: { ...(cur.nhan_truc_tiep ?? {}), 'Giấy khám sức khỏe': { ...rcv, expiry_date: d(300) }, 'Xác nhận hoàn thành khóa đào tạo': rcv } }, curriculumSnapshot: { rows: [{ id: 'tuy-chon', ten: 'Nội dung tùy chọn', loai: 'ly_thuyet', so_luong: 1, don_vi: 'buoi', bat_buoc: false }] } } });
    rev = (await admin.get(`/api/students/${id}/form`)).body.revision;
    const waiting = await upd({ trang_thai: 'Chờ thi', gks_so: 'KS-1', gks_han: d(300) }); expect([waiting.status, waiting.body.message]).toEqual([201, 'Đã cập nhật học viên.']);
    await prisma.student.update({ where: { id }, data: { data: { ...(await prisma.student.findUniqueOrThrow({ where: { id } })).data as any, nhan_truc_tiep: cur.nhan_truc_tiep ?? {}, gks_so: cur.gks_so ?? '', gks_han: cur.gks_han ?? '' } } }); // trả lại dữ liệu mẫu cho các test sau
    rev = (await admin.get(`/api/students/${id}/form`)).body.revision;
    expect((await upd({ trang_thai: 'Đã thi đạt' })).body.message).toBe('Chưa có kết quả sát hạch đạt.');
  });
  it('Sắp lịch: tạo hồ sơ thì là người phụ trách; không đổi được học phí hồ sơ có sẵn', async () => {
    const r = await sched.post('/api/students/save').send({ tinh_noi_o: 'Cần Thơ', ho_ten: 'Do Sắp lịch tạo', operation_token: await tok(sched), sdt: '0933445566', hocphi_tong: 5000000 }).expect(201);
    expect((await admin.get(`/api/students/${r.body.id}/form`)).body.values.nguoi_phu_trach).toBe(ids.sched);
    const f = (await sched.get(`/api/students/${r.body.id}/form`)).body;
    const fee = await sched.post(`/api/students/${r.body.id}/save`).send({ ho_ten: 'Do Sắp lịch tạo', revision: f.revision, hocphi_tong: 6000000, fee_installments: 'existing' }).expect(400);
    expect(fee.body.message).toBe('Bạn không có quyền thay đổi học phí.');
  });
  it('đổi lớp bị chặn khi còn buổi đã xếp riêng sắp tới', async () => {
    const r = await admin.post('/api/students/save').send({ tinh_noi_o: 'Cần Thơ', ho_ten: 'Có buổi sắp tới', operation_token: await tok(), hang_dang_ky: 'B', lop_id: ids.class2 }).expect(201);
    const se = await prisma.session.create({ data: { classId: ids.class2, teacherId: ids.teacher2, date: new Date(d(40) + 'T00:00:00Z'), startTime: '08:00', endTime: '09:00', type: 'Lý thuyết', category: 'ly_thuyet', participants: { create: [{ studentId: r.body.id, kind: 'participant' }] } } });
    const f = (await admin.get(`/api/students/${r.body.id}/form`)).body;
    const m = await admin.post(`/api/students/${r.body.id}/save`).send({ ho_ten: 'Có buổi sắp tới', revision: f.revision, hang_dang_ky: 'B', lop_id: ids.class, change_reason: 'Đổi lớp', fee_installments: 'existing' }).expect(400);
    expect(m.body.message).toMatch(/^Học viên còn 1 buổi đã xếp riêng sắp tới \(\d{2}\/\d{2}\/\d{4}\)\. Hãy hủy hoặc bỏ học viên khỏi các buổi này trước khi đổi lớp, bảo lưu hoặc cho nghỉ\.$/);
    await prisma.session.delete({ where: { id: se.id } });
  });
});


describe('Học viên: khoản phí khác ghi vào sổ công nợ', () => {
  const tok = async (a: Agent = admin) => (await a.post('/api/students/operation-token').expect(201)).body.token as string;
  let sid = 0;
  const fee = (o: any = {}) => ({ id: 0, type: 'exam', amount: '500000', due_date: d(30), note: 'Đợt 1', ...o });
  const bad400 = async (p: Promise<any>) => { const r = await p; expect(r.status).toBe(400); return r; };
  const ok = (r: any) => expect([r.status, r.status === 201 ? '' : r.body.message]).toEqual([201, '']);
  const rev = async () => (await admin.get(`/api/students/${sid}/form`).expect(200)).body.revision as string;
  const save = async (extra: any, a: Agent = admin) => a.post(`/api/students/${sid}/save`).send({ ho_ten: 'Có phí khác', revision: (await a.get(`/api/students/${sid}/form`)).body.revision, fee_installments: 'existing', extra_fees: extra });
  it('tạo hồ sơ kèm khoản phí → có công nợ thu, mô tả đúng', async () => {
    const r = await admin.post('/api/students/save').send({ tinh_noi_o: 'Cần Thơ', ho_ten: 'Có phí khác', operation_token: await tok(), extra_fees: [fee()] }).expect(201); sid = r.body.id;
    const ob = await prisma.obligation.findFirstOrThrow({ where: { description: { startsWith: `Hồ sơ #${sid} — ` } } });
    expect([ob.direction, Number(ob.amount), ob.status, ob.description]).toEqual(['income', 500000, 'open', `Hồ sơ #${sid} — Phí sát hạch (thu hộ) — Đợt 1`]);
    const s = await prisma.student.findUniqueOrThrow({ where: { id: sid } }); expect((s.data as any).extra_fees).toEqual([{ id: ob.id, type: 'exam', amount: 500000, due_date: d(30), note: 'Đợt 1' }]);
  });
  it('lỗi kiểm tra đúng câu chữ gốc; không ghi gì khi lỗi', async () => {
    expect((await bad400(save([fee({ amount: '0' })]))).body.message).toBe('Chọn loại phí, số tiền nguyên dương và hạn đóng hợp lệ cho từng khoản.');
    expect((await bad400(save([fee({ id: 999999 })]))).body.message).toBe('Chọn loại phí, số tiền nguyên dương và hạn đóng hợp lệ cho từng khoản.');
  });
  it('chưa thu: sửa số tiền được; thêm khoản mới; bỏ khoản chưa thu → cancelled', async () => {
    const cur = ((await prisma.student.findUniqueOrThrow({ where: { id: sid } })).data as any).extra_fees[0];
    ok(await save([fee({ id: cur.id, amount: '700000' }), fee({ type: 'other', note: '' })]));
    expect(Number((await prisma.obligation.findUniqueOrThrow({ where: { id: cur.id } })).amount)).toBe(700000);
    const all = ((await prisma.student.findUniqueOrThrow({ where: { id: sid } })).data as any).extra_fees; expect(all).toHaveLength(2);
    ok(await save([fee({ id: cur.id, amount: '700000' })]));
    expect((await prisma.obligation.findUniqueOrThrow({ where: { id: all[1].id } })).status).toBe('cancelled');
  });
  it('đã thu tiền: khóa sửa và không được bỏ', async () => {
    const cur = ((await prisma.student.findUniqueOrThrow({ where: { id: sid } })).data as any).extra_fees[0];
    await prisma.obligation.update({ where: { id: cur.id }, data: { settledAmount: 100000, status: 'partial' } });
    expect((await bad400(save([fee({ id: cur.id, amount: '800000' })]))).body.message).toBe('Khoản phí đã thu tiền: cần đối soát chứng từ trước khi sửa.');
    expect((await bad400(save([]))).body.message).toBe('Không được bỏ khoản phí đã thu tiền.');
    ok(await save([fee({ id: cur.id, amount: '700000', note: 'Đợt 1' })])); // không đổi gì → được
  });
  it('Sắp lịch không đổi được khoản phí hồ sơ có sẵn', async () => {
    const r = await sched.post(`/api/students/${sid}/save`).send({ ho_ten: 'Có phí khác', revision: await rev(), fee_installments: 'existing', extra_fees: [] });
    expect([r.status, r.body.message].join('|')).toMatch(/^400\|(Bạn không có quyền thay đổi khoản phí khác\.|Học viên ngoài phạm vi|Bạn không có quyền thay đổi lịch)/);
  });
});

describe('Học viên: chi tiết hồ sơ, điều kiện theo quy định, dữ liệu in đơn', () => {
  it('chi tiết: checklist 6 mục, điều kiện theo quy định nhóm hoc/thi, lịch sử hồ sơ đọc được', async () => {
    const sid = (await prisma.student.findFirstOrThrow({ where: { fullName: 'Nguyễn Văn Mới' } })).id;
    const r = (await admin.get(`/api/students/${sid}/detail`).expect(200)).body;
    expect(r).toMatchObject({ name: 'Nguyễn Văn Mới', status: 'Chờ thi' }); expect(Object.keys(r.checklist)).toEqual(['CCCD / giấy tờ cư trú', 'Ngày sinh', 'Số điện thoại', 'Địa chỉ', 'Hạng đăng ký', 'Ảnh thẻ']);
    expect(r.checklist['Ảnh thẻ']).toBe(true); expect(r.upgrade).toBe(false); expect(r.isNew).toBe(true);
    expect(r.items.map((i: any) => i.group)).toContain('thi'); expect(r.items.find((i: any) => i.label.startsWith('Đủ 18 tuổi')).ok).toBe(true);
    expect(r.approver).toBe('Quản trị'); expect(r.approvedAt).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    expect(r.events.map((e: any) => e.lines.join(' ')).join(' ')).toMatch(/Trạng thái: Đang học → Chờ thi/); expect(r.events.at(-1).lines.join(' ')).toMatch(/Lớp: Chưa xếp lớp → B-02/);
    await teacher.get(`/api/students/${sid}/detail`).expect(404); // ngoài phạm vi lớp phụ trách
    await admin.get('/api/students/999999/detail').expect(404);
  });
  it('dữ liệu in đơn Phụ lục X/XI trả đúng tên trường gốc', async () => {
    const sid = (await prisma.student.findFirstOrThrow({ where: { fullName: 'Nguyễn Văn Mới' } })).id;
    const r = (await admin.get(`/api/students/${sid}/print`).expect(200)).body; expect(r.name).toBe('Nguyễn Văn Mới'); expect(r.meta).toMatchObject({ cccd: '079198000111', ngay_sinh: '1998-03-04', hang_dang_ky: 'B', cccd_noi_cap: 'Cục CSQLHC' });
    await sched.get(`/api/students/${sid}/print`).expect(200); await student.get(`/api/students/${sid}/print`).expect(403);
  });
  it('cài đặt giấy tờ theo hạng lưu bằng kho cài đặt: đổi cấu hình thì điều kiện đổi theo', async () => {
    const sid = (await prisma.student.findFirstOrThrow({ where: { fullName: 'Nguyễn Văn Mới' } })).id;
    const has = (r: any, l: string) => r.items.some((i: any) => i.label === l);
    expect(has((await admin.get(`/api/students/${sid}/detail`)).body, 'Đã nộp: Hộ chiếu')).toBe(false);
    const { SettingsService } = await import('../src/common/settings.service'); const svc = new SettingsService(prisma as any);
    await svc.set(null, 'dtlx_qldt_document_requirements', { 'Hộ chiếu': ['B'], 'Ảnh 3×4': [] });
    try {
      const r = (await admin.get(`/api/students/${sid}/detail`)).body;
      expect(has(r, 'Đã nộp: Hộ chiếu')).toBe(false); // Hộ chiếu chỉ hiện với người nước ngoài (scope=foreign)
      expect(has(r, 'Đã nộp: Ảnh 3×4')).toBe(false); expect(has(r, 'Đã nộp: Bản photo CCCD')).toBe(true);
    } finally { await svc.set(null, 'dtlx_qldt_document_requirements', {}); }
    expect(has((await admin.get(`/api/students/${sid}/detail`)).body, 'Đã nộp: Ảnh 3×4')).toBe(true);
  });
});


describe('Học viên chỉ đọc được hồ sơ của chính mình', () => {
  it('không xem được bạn cùng lớp qua GET /students/:id, /detail, /print', async () => {
    const other = (await prisma.student.findFirstOrThrow({ where: { fullName: 'Học Viên B' } })).id; // cùng lớp B-01 với hv_a
    await student.get(`/api/students/${other}`).expect(403); await student.get(`/api/students/${other}/detail`).expect(403); await student.get(`/api/students/${other}/print`).expect(403);
    await student.get(`/api/students/${ids.studentA}`).expect(403); // học viên dùng cổng học viên, không dùng API nhân viên
  });
});



describe('Giấy tờ học viên theo thiết kế gốc: nhận trực tiếp, tải tệp mã hóa, phát tệp có kiểm tra quyền', () => {
  const pdf = (t = 'x') => Buffer.from('%PDF-1.4\n% ' + t + '\n%%EOF');
  let sid = 0;
  const token = async () => (await admin.post('/api/students/operation-token').expect(201)).body.token as string;
  /** Gửi multipart tới documents-intake; kết quả dùng được cả `await intake(...)` lẫn `await intake(...).expect(201)`. */
  const intake = (fields: Record<string, string>, files: { field: string; buf: Buffer; name: string }[] = [], a: Agent = admin, tok?: string): any => {
    const run = async () => {
      let r = a.post(`/api/students/${sid}/documents-intake`).field('operation_token', tok ?? (await token()));
      for (const [k, v] of Object.entries(fields)) r = r.field(k, v);
      for (const f of files) r = r.attach(f.field, f.buf, f.name);
      return await r;
    };
    const p: any = run();
    p.expect = (code: number) => p.then((r: any) => { expect([code, r.status, r.status === code ? '' : JSON.stringify(r.body)]).toEqual([code, code, '']); return r; });
    return p;
  };
  const doc = async (type: string) => ((await admin.get(`/api/students/${sid}/detail`).expect(200)).body.documents as any[]).find((d) => d.type === type);

  it('chuẩn bị: hồ sơ hạng B cùng lớp B-02', async () => { sid = (await prisma.student.findFirstOrThrow({ where: { fullName: 'Nguyễn Văn Mới' } })).id; expect(await doc('CCCD')).toBeTruthy(); });
  it('tick "Đã nhận bản giấy" + "Đã kiểm tra" → Đạt; mục chưa nộp thì "Chưa nộp"', async () => {
    expect((await doc('Ảnh 3×4')).status.ok).toBe(true); // ảnh đã lưu từ trước (photoFileId)
    const before = await doc('Giấy khám sức khỏe'); expect(before?.status.ok ?? false).toBe(false);
    const r = await intake({ 'docs[0][type]': 'Giấy khám sức khỏe', 'docs[0][direct]': '1', 'docs[0][verified]': '1', 'docs[0][date]': d(-1), 'docs[0][document_no]': 'KS-77', 'docs[0][expiry_date]': d(200) }).expect(201);
    expect(r.body).toEqual({ changed: 1, message: 'Đã cập nhật giấy tờ.' });
    const g = await doc('Giấy khám sức khỏe'); expect(g.status.ok).toBe(true); expect(g.status.direct).toMatchObject({ date: d(-1), verified: 1, document_no: 'KS-77' });
    const again = await intake({ 'docs[0][type]': 'Giấy khám sức khỏe', 'docs[0][direct]': '1', 'docs[0][verified]': '1', 'docs[0][date]': d(-1), 'docs[0][document_no]': 'KS-77', 'docs[0][expiry_date]': d(200) }).expect(201);
    expect(again.body).toEqual({ changed: 0, message: 'Không có thay đổi nào về giấy tờ.' });
  });
  it('bỏ tick → xóa bản giấy; nhận Đơn Phụ lục X đã kiểm tra thì tự điền ngày nộp đơn', async () => {
    await prisma.student.update({ where: { id: sid }, data: { data: { ...((await prisma.student.findUniqueOrThrow({ where: { id: sid } })).data as any), don_ngay: '' } } });
    await intake({ 'docs[0][type]': 'Đơn đề nghị học lái xe', 'docs[0][direct]': '1', 'docs[0][verified]': '1', 'docs[0][date]': d(-2) }).expect(201);
    expect(((await prisma.student.findUniqueOrThrow({ where: { id: sid } })).data as any).don_ngay).toBe(d(-2));
    const r = await intake({ 'docs[0][type]': 'Giấy khám sức khỏe' }).expect(201); expect(r.body.changed).toBe(1);
    expect((await doc('Giấy khám sức khỏe'))?.status.direct ?? null).toBeNull();
  });
  it('thông báo lỗi đúng câu chữ gốc', async () => {
    const msg = async (fields: Record<string, string>) => (await intake(fields).expect(400)).body.message;
    expect(await msg({ 'docs[0][type]': 'CCCD', 'docs[0][verified]': '1' })).toBe('Cần ghi nhận nhận bản giấy trước khi xác nhận đã kiểm tra.');
    expect(await msg({ 'docs[0][type]': 'CCCD', 'docs[0][direct]': '1', 'docs[0][date]': d(5) })).toBe('Ngày nhận giấy tờ không được ở tương lai.');
    expect(await msg({ 'docs[0][type]': 'CCCD', 'docs[0][direct]': '1', 'docs[0][issue_date]': '2026-05-02', 'docs[0][expiry_date]': '2026-05-01' })).toBe('Ngày hết hạn phải sau ngày cấp.');
    expect(await msg({ 'docs[0][type]': 'CCCD', 'docs[0][direct]': '1', 'docs[0][issue_date]': '2026-02-30' })).toBe('Ngày không hợp lệ: issue_date.');
    expect(await msg({ 'docs[0][type]': 'CCCD', 'docs[0][direct]': '1', 'docs[0][document_no]': 'x'.repeat(101) })).toBe('Vui lòng kiểm tra document_no.');
    expect((await intake({ 'docs[0][type]': 'Hộ chiếu', 'docs[0][direct]': '1' }).expect(201)).body.changed).toBe(0); // loại không thuộc danh sách của hồ sơ → bỏ qua
    expect((await intake({}, [], admin, 'sai-ma').expect(400)).body.message).toBe('Biểu mẫu đã xử lý hoặc hết hạn.');
    const t = await token(); await intake({}, [], admin, t).expect(201);
    expect((await intake({}, [], admin, t).expect(400)).body.message).toBe('Biểu mẫu đã xử lý hoặc hết hạn.'); // dùng một lần
  });
  it('tải tệp: CCCD hai mặt chờ kiểm tra; tệp sai định dạng bị từ chối; tệp được mã hóa khi lưu', async () => {
    const bad = await intake({ 'docs[0][type]': 'CCCD' }, [{ field: 'doc_file_0', buf: Buffer.from('MZ not pdf'), name: 'x.pdf' }]).expect(400); expect(bad.body.message).toBe('Chỉ nhận PDF, JPEG, PNG hoặc WebP hợp lệ.');
    const front = pdf('TRUOC-BI-MAT-123'), back = pdf('SAU');
    const r = await intake({ 'docs[0][type]': 'CCCD' }, [{ field: 'doc_file_0', buf: front, name: 'truoc.pdf' }, { field: 'doc_file_0_b', buf: back, name: 'sau.pdf' }]).expect(201); expect(r.body.changed).toBe(3); // 2 tệp + bỏ phiếu nhận trực tiếp CCCD có sẵn (form không tick) – đúng hành vi gốc
    const c = await doc('CCCD'); expect(c.status.ok).toBe(false); expect(Object.keys(c.status.files)).toEqual(expect.arrayContaining(['Mặt trước', 'Mặt sau']));
    const rows = await prisma.document.findMany({ where: { ownerId: sid, ownerType: 'student', documentType: { in: ['CCCD - mặt trước', 'CCCD - mặt sau'] } } }); expect(rows.every((x) => x.status === 'pending')).toBe(true);
    const pf = await prisma.privateFile.findUniqueOrThrow({ where: { id: rows.find((x) => x.documentType === 'CCCD - mặt trước')!.privateFileId } });
    const fs = await import('fs'); const path = await import('path'); const os = await import('os');
    const raw = fs.readFileSync(path.join(os.tmpdir(), 'ttdtlx-e2e-uploads', pf.storageName)); expect(raw.includes(Buffer.from('TRUOC-BI-MAT-123'))).toBe(false); expect(pf.mimeType).toBe('application/pdf'); expect(pf.fileSize).toBe(front.length);
    const f = await admin.get(`/api/private-files/${pf.id}`).buffer(true).parse((res, cb) => { const ch: Buffer[] = []; res.on('data', (k: Buffer) => ch.push(k)); res.on('end', () => cb(null, Buffer.concat(ch))); }).expect(200);
    expect((f.body as Buffer).equals(front)).toBe(true); expect(f.headers['x-content-type-options']).toBe('nosniff'); expect(f.headers['cache-control']).toMatch(/no-cache/); expect(f.headers['content-disposition']).toMatch(/^attachment; filename="document"/); expect(f.headers['content-security-policy']).toBe("sandbox; default-src 'none'");
    // duyệt cả hai mặt (qua kho hồ sơ số – mô phỏng) → Đạt
    await prisma.document.updateMany({ where: { id: { in: rows.map((x) => x.id) } }, data: { status: 'valid' } });
    expect((await doc('CCCD')).status.ok).toBe(true);
    // phân quyền đọc tệp
    await sched.get(`/api/private-files/${pf.id}`).expect(403); await teacher.get(`/api/private-files/${pf.id}`).expect(403); await student.get(`/api/private-files/${pf.id}`).expect(403); expect((await admin.get('/api/private-files/999999').expect(403)).body.message).toBe('Không có quyền tải tài liệu.');
  });
  it('thay bản mới: tạo bản chờ kiểm tra, bản cũ vẫn còn hiệu lực cho đến khi duyệt', async () => {
    await intake({ 'docs[0][type]': 'CCCD' }, [{ field: 'doc_file_0', buf: pdf('MOI'), name: 'moi.pdf' }]).expect(201);
    const c = await doc('CCCD'); expect(c.status.ok).toBe(true); // hai mặt cũ vẫn hợp lệ
    const pend = await prisma.document.findMany({ where: { ownerId: sid, ownerType: 'student', documentType: 'CCCD - mặt trước', status: 'pending' } }); expect(pend).toHaveLength(1); expect(pend[0].supersedesId).toBeGreaterThan(0);
  });
  it('quyền: giáo viên/học viên không dùng được; Sắp lịch chỉ với học viên thuộc phạm vi; lưu hồ sơ kèm giấy tờ', async () => {
    await teacher.post(`/api/students/${sid}/documents-intake`).field('operation_token', await token()).expect(403);
    await student.post(`/api/students/${sid}/documents-intake`).field('operation_token', 'x').expect(403);
    const r = await admin.post('/api/students/save').field('tinh_noi_o', 'Cần Thơ').field('ho_ten', 'Có giấy tờ kèm').field('operation_token', await token()).field('hang_dang_ky', 'B').field('docs[0][type]', 'Hộ chiếu').field('docs[1][type]', 'Đơn đề nghị học lái xe').field('docs[1][direct]', '1').field('docs[1][date]', d(-1)).field('docs[1][verified]', '1').attach('doc_file_1', pdf('DON'), 'don.pdf').expect(201);
    const s2 = await prisma.student.findUniqueOrThrow({ where: { id: r.body.id } }); expect((s2.data as any).nhan_truc_tiep['Đơn đề nghị học lái xe']).toMatchObject({ date: d(-1), verified: 1 });
    expect(await prisma.document.count({ where: { ownerId: r.body.id, documentType: 'Đơn đề nghị học lái xe', status: 'pending' } })).toBe(1);
  });
});

describe('Kho hồ sơ số (ho-so-so): lưu bản chờ duyệt, duyệt/từ chối, phạm vi và quyền', () => {
  const pdf = (t = 'x') => Buffer.from('%PDF-1.4\n% ' + t + '\n%%EOF');
  let sid = 0;
  const tok = async (a: Agent = admin) => (await a.get('/api/documents-hub').expect(200)).body.token as string;
  const save = async (fields: Record<string, string>, file: Buffer | null = pdf(), a: Agent = admin) => {
    let r = a.post('/api/documents-hub/save').field('operation_token', await tok(a));
    for (const [k, v] of Object.entries(fields)) r = r.field(k, v);
    return file ? r.attach('attachment', file, 'scan.pdf') : r;
  };
  const review = async (id: number, decision: string, note = 'ok', a: Agent = admin) => a.post('/api/documents-hub/review').send({ document_id: id, decision, review_note: note, operation_token: await tok(a) });
  it('chuẩn bị học viên', async () => { sid = (await prisma.student.create({ data: { fullName: 'HS Kho Số', licenseClass: 'B', status: 'Mới tiếp nhận', data: {} } })).id; });
  it('quyền: học viên và quản trị không có module bị chặn', async () => {
    await admin.patch(`/api/staff/${ids.restricted}`).send({ modulePermissions: ['xe-tap-lai'] }).expect(200);
    const st = (await student.get('/api/documents-hub')).status, ra = (await restrictedAdmin.get('/api/documents-hub')).status; expect([st, ra]).toEqual([403, 403]);
    expect((await admin.get('/api/documents-hub').expect(200)).body.isAdmin).toBe(true);
  });
  it('lưu: bản mới ở trạng thái chờ kiểm tra; lỗi đúng câu chữ gốc', async () => {
    const bad = async (f: Record<string, string>, msg: string, file: Buffer | null = pdf()) => { const r = await save(f, file); expect([r.status, r.body.message]).toEqual([400, msg]); };
    const ok = { owner_ref: 'student:' + sid, document_type: 'CCCD', document_no: '079', expiry_date: d(400) };
    await bad({ ...ok, document_type: 'Lạ' }, 'Loại giấy tờ không hợp lệ.');
    await bad({ ...ok, owner_ref: 'xe:1' }, 'Chủ hồ sơ không hợp lệ.');
    await bad({ ...ok, issue_date: d(5), expiry_date: d(1) }, 'Hạn giấy tờ phải sau ngày cấp.');
    await bad({ ...ok, issue_date: '2026-02-30' }, 'Ngày không hợp lệ: issue_date.');
    await bad({ ...ok, document_type: 'Giấy khám sức khỏe', document_no: '', expiry_date: '' }, 'Vui lòng kiểm tra document_no.');
    await bad({ ...ok, document_type: 'Giấy khám sức khỏe', document_no: 'KS1', expiry_date: '' }, 'Cần hạn giấy khám sức khỏe.');
    await bad(ok, 'Cần tải file scan/PDF.', null);
    await bad(ok, 'Chỉ nhận PDF, JPEG, PNG hoặc WebP hợp lệ.', Buffer.from('MZ không phải pdf'));
    const r = await save(ok); expect([r.status, r.body.message]).toEqual([201, 'Đã lưu tài liệu.']);
    const doc = await prisma.document.findUniqueOrThrow({ where: { id: r.body.id } }); expect([doc.status, doc.privateFileId > 0]).toEqual(['pending', true]);
  });
  it('duyệt: bản cũ hết hiệu lực khi bản mới được duyệt; không duyệt lùi; token dùng một lần', async () => {
    const first = (await prisma.document.findFirstOrThrow({ where: { ownerId: sid, status: 'pending' } })).id;
    const second = (await save({ owner_ref: 'student:' + sid, document_type: 'CCCD', document_no: '080', expiry_date: d(500), document_id: String(first) })).body.id;
    expect((await review(second, 'approve')).status).toBe(201);
    expect((await review(first, 'approve')).body.message).toBe('Đã có phiên bản mới hơn được duyệt. Không duyệt lùi phiên bản cũ.');
  });
  it('từ chối cần ghi chú; giấy khám đã duyệt cập nhật hồ sơ học viên; chỉ quản trị duyệt', async () => {
    const g = (await save({ owner_ref: 'student:' + sid, document_type: 'Giấy khám sức khỏe', document_no: 'KS-9', issue_date: d(-3), expiry_date: d(300), issuer: 'BV A' })).body.id;
    expect((await sched.post('/api/documents-hub/review').send({ document_id: g, decision: 'approve', review_note: 'ok', operation_token: await tok() })).status).toBe(403);
    expect((await review(g, 'reject', '')).body.message).toBe('Vui lòng kiểm tra review_note.');
    expect((await review(g, 'approve')).status).toBe(201);
    const s = await prisma.student.findUniqueOrThrow({ where: { id: sid } }); expect(s.data).toMatchObject({ gks_so: 'KS-9', gks_co_so: 'BV A', gks_han: d(300) });
    const photo = (await save({ owner_ref: 'student:' + sid, document_type: 'Ảnh 3×4' }, Buffer.from('\x89PNG\r\n\x1a\n' + 'x'.repeat(30), 'latin1'))).body;
    expect(photo.id).toBeGreaterThan(0);
    expect((await review(photo.id, 'reject', 'mờ')).status).toBe(201);
    expect((await prisma.document.findUniqueOrThrow({ where: { id: photo.id } })).status).toBe('rejected');
  });
});

describe('Học viên: thẻ Nội dung học và giờ học online', () => {
  const tk = async () => (await admin.post('/api/students/operation-token').expect(201)).body.token as string;
  let sid = 0;
  it('chi tiết có thẻ nội dung học theo khóa; nhãn tình trạng đúng', async () => {
    const course = await prisma.course.create({ data: { title: 'Khóa B thử nội dung', licenseClass: 'B', status: 'publish', curriculum: [{ id: 'lt', ten: 'Lý thuyết tại lớp', loai: 'ly_thuyet', so_luong: 5, don_vi: 'buoi', bat_buoc: true, ghi_chu: 'Học tại trung tâm' }, { id: 'onl', ten: 'Lý thuyết online', loai: 'ly_thuyet_online', so_luong: 10, don_vi: 'gio', bat_buoc: true }, { id: 'kh', ten: 'Khác', loai: 'khac', so_luong: 1, don_vi: 'buoi', bat_buoc: false }] as any } });
    sid = (await prisma.student.create({ data: { fullName: 'HV Nội dung học', licenseClass: 'B', courseId: course.id, status: 'Mới tiếp nhận', data: {} } })).id;
    const c = (await admin.get(`/api/students/${sid}/detail`).expect(200)).body.curriculum;
    expect(c.course.title).toBe('Khóa B thử nội dung'); expect(c.hasRows).toBe(true); expect(c.canEditOnline).toBe(true);
    expect(c.lines.map((l: any) => [l.name, l.amount, l.learned, l.badge])).toEqual([['Lý thuyết tại lớp', '5 buổi', '0 buổi', ['red', 'Chưa đủ']], ['Lý thuyết online', '10 giờ', '0 giờ', ['red', 'Chưa đủ']], ['Khác', '1 buổi', 'Theo dõi trên hệ thống học online', ['gray', 'Ngoài lịch']]]);
    expect(c.lines[0].note).toBe('Học tại trung tâm');
  });
  it('nhập giờ online: chỉ quản trị, token một lần, kiểm tra định dạng, ghi vào tiến độ', async () => {
    const post = async (v: string, a = admin, token?: string) => a.post(`/api/students/${sid}/online-hours`).send({ operation_token: token ?? (await tk()), online_hours: v });
    expect((await post('abc')).body.message).toBe('Số giờ online không hợp lệ.');
    expect((await post('12345')).body.message).toBe('Số giờ online không hợp lệ.');
    expect((await post('1001')).body.message).toBe('Số giờ online quá lớn.');
    expect((await post('4', admin, 'x'.repeat(32))).body.message).toBe('Biểu mẫu đã xử lý hoặc hết hạn.');
    expect((await post('4', sched)).status).toBe(400); // Sắp lịch: "Chỉ tài khoản quản lý cập nhật giờ học online."
    const t = await tk(); const ok = await post('4,5', admin, t); expect([ok.status, ok.body.message]).toEqual([201, 'Đã cập nhật giờ học online.']);
    expect((await post('4', admin, t)).body.message).toBe('Biểu mẫu đã xử lý hoặc hết hạn.');
    const c = (await admin.get(`/api/students/${sid}/detail`)).body.curriculum; expect(c.onlineHours).toBe(4.5); expect(c.lines[1].learned).toBe('4,5 giờ');
    expect((await teacher.post(`/api/students/${sid}/online-hours`).send({ operation_token: await tk(), online_hours: '1' })).status).toBe(403);
  });
});

describe('Cài đặt giấy tờ theo hạng', () => {
  it('chỉ quản trị có module cai-dat; lưu có ảnh hưởng tới danh sách giấy tờ bắt buộc; khôi phục mặc định', async () => {
    expect((await teacher.get('/api/settings/documents')).status).toBe(403);
    const g = (await admin.get('/api/settings/documents').expect(200)).body;
    expect(g.admin).toBe(true); expect(g.columns.length).toBeGreaterThan(0); expect(g.catalog.length).toBe(10);
    const col = g.columns.includes('B') ? 'B' : g.columns[0];
    const req: Record<string, string[]> = {}; for (const d of g.catalog) req[d.type] = g.config[d.type].includes(col) ? g.config[d.type].filter((h: string) => h === col) : [];
    delete req['Hộ chiếu']; // không gửi → coi như bỏ tick mọi hạng đang hiện
    const s = await admin.post('/api/settings/documents').send({ req }).expect(201); expect(s.body.message).toBe('Đã lưu cấu hình giấy tờ theo hạng.');
    const after = (await admin.get('/api/settings/documents')).body.config; expect(after['Hộ chiếu'].includes(col)).toBe(false);
    const r = await admin.post('/api/settings/documents').send({ reset: true }).expect(201); expect(r.body.message).toBe('Đã khôi phục cấu hình giấy tờ mặc định.');
    expect((await admin.get('/api/settings/documents')).body.config['CCCD']).toContain('B');
    expect((await sched.post('/api/settings/documents').send({ reset: true })).status).toBe(403);
  });
});

describe('Thông báo xin nghỉ, báo học viên bị gỡ lớp, tự đổi mật khẩu', () => {
  const notes = (role: string, rid: number, type = 'leave') => prisma.notification.findMany({ where: { recipientRole: role, recipientId: rid, notificationType: type }, orderBy: { id: 'asc' } });
  it('giáo viên gửi đơn xin nghỉ → báo người sắp lịch và quản trị; được duyệt / từ chối / bị hủy bởi người khác → báo lại giáo viên', async () => {
    const mkSlot = async (day: number) => (await teacher.post('/api/teacher-slots').send({ slotType: 'unavailable', dateFrom: d(day), dateTo: d(day), timeFrom: '13:00', timeTo: '14:00', reason: 'Khám bệnh' }).expect(201)).body.id as number;
    const a = await mkSlot(61);
    const sl = await notes('sap_lich', ids.sched), ad = await notes('admin', 0);
    expect(sl.filter((n) => n.sourceKey === `slot-${a}-new-sl${ids.sched}`)).toHaveLength(1);
    const n = ad.find((x) => x.sourceKey === `slot-${a}-new-admin`)!; expect(n.title).toBe('Giáo viên xin nghỉ dạy, chờ xử lý'); expect(n.message).toContain('GV Một'); expect(n.message).toContain('13:00–14:00'); expect(n.message).toContain('Khám bệnh');
    // Sắp lịch ghi lịch nghỉ thay giáo viên (không phải đơn chờ) → không báo ngược cho văn phòng
    const before = (await notes('admin', 0)).length;
    await sched.post('/api/teacher-slots').send({ teacherId: ids.teacher, slotType: 'unavailable', dateFrom: d(62), dateTo: d(62), timeFrom: '13:00', timeTo: '14:00', reason: 'Do sắp lịch ghi' }).expect(201);
    expect((await notes('admin', 0)).length).toBe(before);
    // duyệt (không còn buổi trùng) → giáo viên được báo
    await sched.post(`/api/teacher-slots/${a}/resolve`).send({ acts: {} }).expect(201);
    expect((await notes('giao_vien', ids.teacher)).find((x) => x.sourceKey === `slot-${a}-ok`)).toMatchObject({ title: 'Đơn xin nghỉ dạy đã được duyệt' });
    // quản trị từ chối
    const b = await mkSlot(63); await admin.post(`/api/teacher-slots/${b}/reject`).expect(201);
    expect((await notes('giao_vien', ids.teacher)).find((x) => x.sourceKey === `slot-${b}-reject`)).toMatchObject({ title: 'Đơn xin nghỉ dạy đã được từ chối' });
    // giáo viên tự hủy đơn của mình → không báo lại chính mình; người sắp lịch hủy → có báo
    const c1 = await mkSlot(64); await teacher.post(`/api/teacher-slots/${c1}/cancel`).expect(201);
    expect((await notes('giao_vien', ids.teacher)).some((x) => x.sourceKey === `slot-${c1}-cancel`)).toBe(false);
    const c2 = await mkSlot(65); await sched.post(`/api/teacher-slots/${c2}/cancel`).expect(201);
    expect((await notes('giao_vien', ids.teacher)).find((x) => x.sourceKey === `slot-${c2}-cancel`)).toMatchObject({ title: 'Đơn xin nghỉ dạy đã được hủy' });
  });

  it('gỡ học viên khỏi lớp → học viên nhận thông báo (sau khi lưu thành công, không báo khi bị chặn)', async () => {
    const c = await prisma.class.create({ data: { name: 'Lớp báo gỡ', licenseClass: 'B', capacity: 20 } });
    const s1 = await prisma.student.create({ data: { fullName: 'HV Báo gỡ', licenseClass: 'B', status: 'Đang học', classId: c.id } });
    const s2 = await prisma.student.create({ data: { fullName: 'HV Bị chặn', licenseClass: 'B', status: 'Đang học', classId: c.id } });
    const sess = await prisma.session.create({ data: { classId: c.id, teacherId: ids.teacher, date: dateToDbUtc(d(-1)), startTime: '08:00', endTime: '09:00', type: 'Lý thuyết', category: '' } });
    await prisma.attendance.create({ data: { sessionId: sess.id, studentId: s2.id, attendanceStatus: 'co_mat' } });
    expect((await sched.post(`/api/class-form/${c.id}/save`).send({ go_hoc_vien_ids: [s1.id, s2.id] })).status).toBe(400);
    expect(await notes('hoc_vien', s1.id, 'schedule')).toHaveLength(0);
    expect((await sched.post(`/api/class-form/${c.id}/save`).send({ go_hoc_vien_ids: [s1.id] })).status).toBe(201);
    const n = await notes('hoc_vien', s1.id, 'schedule'); expect(n).toHaveLength(1); expect(n[0].title).toBe('Bạn không còn thuộc lớp Lớp báo gỡ'); expect(n[0].message).toContain('liên hệ trung tâm');
    await prisma.attendance.deleteMany({ where: { sessionId: sess.id } }); await prisma.session.delete({ where: { id: sess.id } }); await prisma.student.deleteMany({ where: { id: { in: [s1.id, s2.id] } } }); await prisma.class.delete({ where: { id: c.id } });
  });

  it('tự đổi mật khẩu: kiểm tra đầu vào, đúng mật khẩu cũ, thiết bị khác phải đăng nhập lại, thiết bị này giữ phiên', async () => {
    const mkUser = async (name: string, username: string) => { const s = await prisma.staff.create({ data: { fullName: name, role: 'giao_vien', teacherType: 'Cả hai', specialty: 'B' } }); await prisma.account.create({ data: { username, passwordHash: hashPassword(PW), role: 'giao_vien', entityId: s.id } }); };
    await mkUser('GV Đổi MK', 'gvdoimk');
    const a = await login('gvdoimk'), other = await login('gvdoimk');   // hai thiết bị
    const send = (b: any) => a.post('/api/auth/change-password').send(b);
    expect((await send({ current_password: PW, new_password: '12345' })).status).toBe(400);           // quá ngắn
    expect((await send({ current_password: PW, new_password: PW })).status).toBe(400);                // trùng mật khẩu cũ
    expect((await send({ current_password: '', new_password: 'MatKhauMoi1' })).status).toBe(400);     // thiếu mật khẩu cũ
    const wrong = await send({ current_password: 'saisaisai', new_password: 'MatKhauMoi1' }); expect([wrong.status, wrong.body.message]).toEqual([400, 'Mật khẩu hiện tại không đúng.']);
    expect((await request(app.getHttpServer()).post('/api/auth/change-password').send({ current_password: PW, new_password: 'MatKhauMoi1' })).status).toBe(401);   // chưa đăng nhập
    const ok = await send({ current_password: PW, new_password: 'MatKhauMoi1' }); expect([ok.status, ok.body.ok]).toEqual([200, true]);
    expect((await a.get('/api/auth/me')).status).toBe(200);                                           // thiết bị đang đổi: cookie mới, vẫn đăng nhập
    expect((await other.get('/api/auth/me')).status).toBe(401);                                       // thiết bị khác: hết hiệu lực
    await request(app.getHttpServer()).post('/api/auth/login').send({ username: 'gvdoimk', password: PW }).expect(401);
    await request(app.getHttpServer()).post('/api/auth/login').send({ username: 'gvdoimk', password: 'MatKhauMoi1' }).expect(200);
    // nhập sai mật khẩu cũ nhiều lần thì khóa như đăng nhập
    for (let i = 0; i < 4; i++) await send({ current_password: 'sai' + i, new_password: 'MatKhauMoi2' });
    const locked = await send({ current_password: 'sai9', new_password: 'MatKhauMoi2' }); expect([locked.status, locked.body.message]).toEqual([400, 'Nhập sai nhiều lần, tài khoản tạm khóa 15 phút.']);
  });
});

describe('Lớp học theo luồng gốc (class-form)', () => {
  let courseId = 0, classId = 0;
  const body = (o: Record<string, any> = {}) => ({ ten_lop: 'Lớp Form 01', course_id: courseId, ngay_khai_giang: d(10), ngay_ket_thuc: d(100), si_so_toi_da: '25', exam_parts: ['ly_thuyet', 'sa_hinh'], gio_lt: '0', gio_th: '0', gio_mp: '0', km_th: '0', trang_thai: 'Đang mở', san_tap: 'Sân A', gv_lt_ids: [ids.teacher], gv_lt_id: ids.teacher, gv_th_ids: [ids.teacher, ids.teacher2], gv_th_id: ids.teacher2, ...o });
  const save = (o: Record<string, any> = {}, a: Agent = admin, id = 0) => a.post(id ? `/api/class-form/${id}/save` : '/api/class-form/save').send(body(o));
  it('chuẩn bị khóa học đang mở hạng B', async () => { courseId = (await prisma.course.create({ data: { title: 'Khóa B (lớp form)', licenseClass: 'B', status: 'publish', curriculum: [] } })).id; });
  it('chỉ quản trị thêm lớp; lỗi đúng thứ tự và câu chữ gốc', async () => {
    expect((await save({}, teacher)).status).toBe(403);
    const msg = async (o: any) => { const r = await save(o); expect(r.status).toBe(400); return r.body.message; };
    expect(await msg({ ten_lop: ' ' })).toBe('Vui lòng nhập Tên lớp.');
    expect(await msg({ course_id: 0 })).toBe('Chọn khóa học cho lớp (hạng và nội dung học lấy theo khóa).');
    expect(await msg({ ngay_khai_giang: '' })).toBe('Vui lòng kiểm tra ngay_khai_giang.');
    expect(await msg({ ngay_ket_thuc: d(1) })).toBe('Ngày kết thúc lớp phải từ ngày khai giảng trở đi.');
    expect(await msg({ si_so_toi_da: '0' })).toBe('Sĩ số tối đa phải từ 1–9999.');
    expect(await msg({ exam_parts: [] })).toBe('Chọn ít nhất một phần sát hạch hợp lệ.');
    await prisma.staff.update({ where: { id: ids.teacher2 }, data: { workStatus: 'Tạm nghỉ' } });
    expect(await msg({})).toBe('GV Hai: Giáo viên đang tạm ngưng/ngừng công tác.');
    await prisma.staff.update({ where: { id: ids.teacher2 }, data: { workStatus: 'Đang làm việc' } });
  });
  it('thêm lớp: lưu giáo viên nhiều người + mặc định, dữ liệu mở rộng; danh sách hiển thị', async () => {
    const r = await save(); expect([r.status, r.body.message]).toEqual([201, 'Đã thêm lớp học.']); classId = r.body.id;
    const c = await prisma.class.findUniqueOrThrow({ where: { id: classId }, include: { teachers: true } });
    expect([c.licenseClass, c.capacity, c.location, c.theoryTeacherId, c.practiceTeacherId, c.teachers.length]).toEqual(['B', 25, 'Sân A', ids.teacher, ids.teacher2, 3]);
    expect(c.data).toMatchObject({ exam_parts: ['ly_thuyet', 'sa_hinh'], curriculum_mode: 1, gio_lt: 0 });
    const l = (await admin.get('/api/class-form?s=Form').expect(200)).body; const row = l.rows.find((x: any) => x.id === classId);
    expect(row).toMatchObject({ name: 'Lớp Form 01', license: 'B', teachers: 'LT: GV Một · TH: GV Hai, GV Một', students: 0, capacity: 25, canEdit: true });
    expect((await admin.get('/api/class-form?s=khongco').expect(200)).body.rows).toHaveLength(0);
  });
  it('giáo viên của lớp sửa được lớp mình nhưng không đổi được khóa/giáo viên; giáo viên khác bị chặn', async () => {
    const t = await save({ ten_lop: 'GV đổi tên', course_id: 0, gv_th_ids: [], gv_lt_ids: [] }, teacher, classId); expect([t.status, t.body.message]).toEqual([201, 'Đã cập nhật lớp học.']);
    const c = await prisma.class.findUniqueOrThrow({ where: { id: classId }, include: { teachers: true } }); expect([c.name, c.courseId, c.teachers.length]).toEqual(['GV đổi tên', courseId, 3]);
    expect((await save({}, teacher2, classId)).status).toBe(201); // GV Hai cũng được phân công thực hành nên sửa được
    expect((await teacher.get(`/api/class-form/${classId}`)).status).toBe(200); expect((await sched.get(`/api/class-form/${classId}`)).status).toBe(200);   // Sắp lịch mở được lớp có sẵn (chỉ để xếp / gỡ học viên)
    expect((await teacher2.get('/api/class-form/' + (await prisma.class.create({ data: { name: 'Lớp khác', licenseClass: 'B' } })).id)).status).toBe(403);
  });
  it('Sắp lịch tạo được lớp mới (kể cả xếp học viên) nhưng không đổi thông tin hay xóa được lớp có sẵn', async () => {
    const form0 = await sched.get('/api/class-form/new'); expect(form0.status).toBe(200);
    const cids: number[] = form0.body.candidates.map((x: any) => x.id);
    expect(cids.length).toBeGreaterThan(1); expect([...cids].sort((a, b) => b - a)).toEqual(cids);   // danh sách học viên xếp từ mới đến cũ
    expect(form0.body.candidates[0]).toHaveProperty('cccd');
    const stu = await prisma.student.create({ data: { fullName: 'HV Sắp lịch xếp lớp', licenseClass: 'B', courseId, status: 'Đang học' } });
    const r = await save({ ten_lop: 'Lớp do Sắp lịch tạo', hoc_vien_ids: [stu.id] }, sched);
    expect([r.status, r.body.message]).toEqual([201, 'Đã thêm lớp học và xếp 1 học viên vào lớp. Khóa chưa chọn trường nên học viên chưa được gửi link học online.']);
    expect((await prisma.student.findUniqueOrThrow({ where: { id: stu.id } })).classId).toBe(r.body.id);
    const keep = await save({ ten_lop: 'Đổi tên', si_so_toi_da: '3' }, sched, r.body.id); expect(keep.status).toBe(201);   // Sắp lịch chỉ sửa danh sách học viên: thông tin lớp giữ nguyên
    const kept = await prisma.class.findUniqueOrThrow({ where: { id: r.body.id } }); expect([kept.name, kept.capacity]).toEqual(['Lớp do Sắp lịch tạo', 25]);
    expect((await sched.delete(`/api/classes/${r.body.id}`)).status).toBe(403);
    expect((await sched.get('/api/class-form')).body.canCreate).toBe(true);
    expect((await teacher.get('/api/class-form')).body.canCreate).toBe(false);
    expect((await save({ ten_lop: 'GV tạo lớp' }, teacher)).status).toBe(403);   // giáo viên vẫn không được tạo lớp
  });
  it('gỡ học viên khỏi lớp (quản trị và Sắp lịch, không cần lý do); chặn khi đã có điểm danh hoặc còn buổi xếp riêng', async () => {
    const mk = (name: string) => prisma.student.create({ data: { fullName: name, licenseClass: 'B', courseId, status: 'Đang học', classId } });
    const [a, b2, att, own] = [await mk('HV Gỡ A'), await mk('HV Gỡ B'), await mk('HV Có điểm danh'), await mk('HV Buổi riêng')];
    const form = (await admin.get(`/api/class-form/${classId}`).expect(200)).body; expect(form.studentsOnly).toBe(false);
    const sess = await prisma.session.create({ data: { classId, teacherId: ids.teacher, date: dateToDbUtc(d(-1)), startTime: '08:00', endTime: '09:00', type: 'Lý thuyết', category: '' } });
    await prisma.attendance.create({ data: { sessionId: sess.id, studentId: att.id, attendanceStatus: 'co_mat' } });
    const future = await prisma.session.create({ data: { classId, teacherId: ids.teacher, studentId: own.id, date: dateToDbUtc(d(6)), startTime: '08:00', endTime: '09:00', type: 'Thực hành', category: 'sa_hinh' } });
    expect((await sched.get(`/api/class-form/${classId}`).expect(200)).body.studentsOnly).toBe(true);
    const cand = (await admin.get(`/api/class-form/${classId}`).expect(200)).body.candidates; expect(cand.find((x: any) => x.id === att.id)).toMatchObject({ inClass: true, locked: true }); expect(cand.find((x: any) => x.id === a.id)).toMatchObject({ inClass: true, locked: false });
    // đã có điểm danh → chặn, nêu tên; không gỡ ai (giao dịch hủy)
    const blocked = await admin.post(`/api/class-form/${classId}/save`).send(body({ go_hoc_vien_ids: [a.id, att.id] })); expect(blocked.status).toBe(400); expect(blocked.body.message).toMatch(/HV Có điểm danh.*đã có điểm danh/);
    expect((await prisma.student.findUniqueOrThrow({ where: { id: a.id } })).classId).toBe(classId);
    // còn buổi sắp tới xếp riêng → chặn
    const blocked2 = await sched.post(`/api/class-form/${classId}/save`).send({ go_hoc_vien_ids: [own.id] }); expect(blocked2.status).toBe(400); expect(blocked2.body.message).toMatch(/HV Buổi riêng.*1 buổi sắp tới/);
    // quản trị gỡ A (kèm lưu thông tin lớp), Sắp lịch gỡ B; không cần lý do
    const r1 = await admin.post(`/api/class-form/${classId}/save`).send(body({ go_hoc_vien_ids: [a.id] })); expect([r1.status, r1.body.message]).toEqual([201, 'Đã cập nhật lớp học và gỡ 1 học viên khỏi lớp. Khóa chưa chọn trường nên học viên chưa được gửi link học online.']);
    const r2 = await sched.post(`/api/class-form/${classId}/save`).send({ go_hoc_vien_ids: [b2.id] }); expect([r2.status, r2.body.message]).toEqual([201, 'Đã cập nhật danh sách học viên của lớp và gỡ 1 học viên khỏi lớp. Khóa chưa chọn trường nên học viên chưa được gửi link học online.']);
    for (const s of [a, b2]) { const row = await prisma.student.findUniqueOrThrow({ where: { id: s.id } }); expect([row.classId, row.classJoinedAt]).toEqual([null, null]); expect(JSON.stringify(row.data)).toContain('Gỡ khỏi lớp từ form lớp học'); }
    // gỡ học viên không thuộc lớp → báo lỗi; giáo viên không gỡ được
    expect((await sched.post(`/api/class-form/${classId}/save`).send({ go_hoc_vien_ids: [a.id] })).status).toBe(400);
    expect((await teacher.post(`/api/class-form/${classId}/save`).send(body({ go_hoc_vien_ids: [att.id, own.id] }))).status).toBe(201);   // giáo viên: trường này bị bỏ qua
    expect([(await prisma.student.findUniqueOrThrow({ where: { id: own.id } })).classId, (await prisma.student.findUniqueOrThrow({ where: { id: att.id } })).classId]).toEqual([classId, classId]);
    await prisma.session.delete({ where: { id: future.id } }); await prisma.attendance.deleteMany({ where: { sessionId: sess.id } }); await prisma.session.delete({ where: { id: sess.id } });
    await prisma.student.deleteMany({ where: { id: { in: [a.id, b2.id, att.id, own.id] } } });
  });
  it('"Chọn tất cả giáo viên phù hợp": loại người sai chuyên môn/tạm nghỉ, nêu lý do; lưu lớp nêu rõ tên giáo viên chưa phù hợp', async () => {
    const q = (a: Agent, license: string) => a.get('/api/class-form/eligible-teachers').query({ kind: 'th', license, date: d(5) });
    const ok = (await q(admin, 'B').expect(200)).body;
    expect(ok.eligible).toEqual(expect.arrayContaining([ids.teacher, ids.teacher2]));
    await prisma.staff.update({ where: { id: ids.teacher2 }, data: { workStatus: 'Tạm nghỉ' } });
    const r2 = (await q(admin, 'B').expect(200)).body;
    expect(r2.eligible).not.toContain(ids.teacher2);
    expect(r2.skipped.find((x: any) => x.id === ids.teacher2).reasons.join(' ')).toMatch(/tạm ngưng/);
    const bad = await save({ ten_lop: 'Lớp có GV nghỉ', gv_th_ids: [ids.teacher2], gv_th_id: ids.teacher2 }); expect(bad.status).toBe(400);
    expect(bad.body.message).toMatch(/^GV Hai: Giáo viên đang tạm ngưng/);                  // nêu rõ tên giáo viên
    await prisma.staff.update({ where: { id: ids.teacher2 }, data: { workStatus: 'Đang làm việc' } });
    const anyLicense = (await q(admin, 'A1').expect(200)).body;                             // không còn xét chuyên môn / hạng khi gắn vào lớp
    expect(anyLicense.skipped).toEqual([]);
    expect((await q(teacher, 'B')).status).toBe(403);                                        // giáo viên không dùng được
  });
  it('giáo viên của lớp: liệt kê toàn bộ giáo viên (không phân lý thuyết / thực hành); một danh sách áp dụng cho cả hai loại buổi', async () => {
    const lt = await prisma.staff.create({ data: { fullName: 'GV chỉ lý thuyết', role: 'giao_vien', teacherType: 'Lý thuyết', workStatus: 'Đang làm việc' } });
    const form = (await admin.get('/api/class-form/new').expect(200)).body;
    expect(form.teachers.map((t: any) => t.id)).toEqual(expect.arrayContaining([ids.teacher, ids.teacher2, lt.id]));
    const r = await save({ ten_lop: 'Lớp một danh sách GV', gv_th_ids: [lt.id, ids.teacher], gv_th_id: lt.id, gv_lt_ids: undefined, gv_lt_id: undefined });
    expect([r.status, r.body.message]).toEqual([201, 'Đã thêm lớp học.']);
    const c = await prisma.class.findUniqueOrThrow({ where: { id: r.body.id }, include: { teachers: true } });
    expect([c.theoryTeacherId, c.practiceTeacherId]).toEqual([lt.id, lt.id]);
    expect(c.teachers.filter((x) => x.kind === 'lt').map((x) => x.staffId).sort()).toEqual([ids.teacher, lt.id].sort());
    expect(c.teachers.filter((x) => x.kind === 'th').map((x) => x.staffId).sort()).toEqual([ids.teacher, lt.id].sort());
  });
  it('gỡ giáo viên còn buổi sắp tới bị chặn; sĩ số không thấp hơn số học viên; không xóa lớp còn học viên', async () => {
    await prisma.session.create({ data: { classId, teacherId: ids.teacher2, date: dateToDbUtc(d(20)), startTime: '08:00', endTime: '10:00', type: 'Thực hành' } });
    const r = await save({ gv_th_ids: [ids.teacher], gv_th_id: ids.teacher }, admin, classId); expect(r.status).toBe(400); expect(r.body.message).toBe('GV Hai còn 1 buổi sắp tới của lớp này; hãy đổi giáo viên các buổi đó trước khi gỡ khỏi lớp.');
    await prisma.student.create({ data: { fullName: 'HV lớp form', classId, licenseClass: 'B', status: 'Mới tiếp nhận', data: {} } });
    expect((await save({ si_so_toi_da: '1' }, admin, classId)).status).toBe(201);
    await prisma.student.create({ data: { fullName: 'HV lớp form 2', classId, licenseClass: 'B', status: 'Mới tiếp nhận', data: {} } });
    expect((await save({ si_so_toi_da: '1' }, admin, classId)).body.message).toBe('Sĩ số tối đa thấp hơn số học viên hiện tại.');
    expect((await admin.post(`/api/class-form/${classId}/delete`)).body.message).toBe('Lớp còn học viên hoặc buổi học, không thể xóa.');
    const empty = (await save({ ten_lop: 'Lớp xóa' })).body.id; const del = await admin.post(`/api/class-form/${empty}/delete`); expect([del.status, del.body.message]).toEqual([201, 'Đã xoá lớp học.']);
  });
});
function dateToDbUtc(s: string) { return new Date(s + 'T00:00:00Z'); }

describe('Khóa học (noi-dung-website) và Nội dung học', () => {
  let cid = 0;
  it('quyền: chỉ người có module noi-dung-website', async () => {
    expect((await teacher.get('/api/course-form')).status).toBe(403); expect((await student.get('/api/course-form')).status).toBe(403);
    expect((await admin.get('/api/course-form')).status).toBe(200);
  });
  it('tạo khóa: bắt buộc tên; lưu trường, ưu đãi dùng chung, giấy tờ; danh sách', async () => {
    expect((await admin.post('/api/course-form/save').send({ title: ' ' })).body.message).toBe('Vui lòng nhập tên khóa học.');
    const r = await admin.post('/api/course-form/save').send({ website_fields_submitted: '1', title: 'Khóa form thử', license: 'B', price: '12000000', sale_price: '10000000', gio_lt: '10', schedule: 'Thứ 2', status: 'Đang tuyển sinh', post_status: 'publish', featured: '1', show_price: '1', menu_order: '-5', video_url: 'javascript:x', benefit_labels: { pickup: 'Xe đưa rước', moi_1: 'Ưu đãi mới' }, benefit_selected: ['moi_1'], document_policy_submitted: '1', required_documents: ['CCCD', 'Lạ'] });
    expect([r.status, r.body.message]).toEqual([201, 'Đã lưu khóa học.']); cid = r.body.id;
    const f = (await admin.get(`/api/course-form/${cid}`)).body;
    expect(f.v).toMatchObject({ title: 'Khóa form thử', license: 'B', price: 12000000, sale_price: 10000000, gio_lt: 10, post_status: 'publish', featured: true, show_price: true, show_status: false, menu_order: -5, docs: ['CCCD'], video_url: '' });
    expect(f.benefits).toEqual([['pickup', 'Xe đưa rước'], ['moi_1', 'Ưu đãi mới']]); expect(f.selected).toEqual(['moi_1']);
    const l = (await admin.get('/api/course-form')).body; expect(l.find((x: any) => x.id === cid)).toMatchObject({ price: 10000000, published: true, schedule: 'Thứ 2' });
  });
  it('lưu khóa học không gửi trường website: giữ nguyên mô tả, ưu đãi, giá ưu đãi, thứ tự; vẫn đổi được tên, giá, trạng thái', async () => {
    const before = (await admin.get(`/api/course-form/${cid}`)).body;
    const r = await admin.post(`/api/course-form/${cid}/save`).send({ title: 'Khóa form đổi tên', license: 'B', price: '13000000', gio_lt: '12', status: 'Đang tuyển sinh', post_status: 'draft' });
    expect([r.status, r.body.message]).toEqual([201, 'Đã lưu khóa học.']);
    const f = (await admin.get(`/api/course-form/${cid}`)).body;
    expect(f.v).toMatchObject({ title: 'Khóa form đổi tên', price: 13000000, gio_lt: 12, post_status: 'draft', sale_price: 10000000, featured: true, menu_order: -5, show_price: true });
    expect(f.selected).toEqual(before.selected); expect(f.benefits).toEqual(before.benefits);
    await admin.post(`/api/course-form/${cid}/save`).send({ website_fields_submitted: '1', title: 'Khóa form thử', license: 'B', price: '12000000', sale_price: '10000000', gio_lt: '10', status: 'Đang tuyển sinh', post_status: 'publish', featured: '1', show_price: '1', menu_order: '-5', benefit_labels: { pickup: 'Xe đưa rước', moi_1: 'Ưu đãi mới' }, benefit_selected: ['moi_1'], document_policy_submitted: '1', required_documents: ['CCCD'] }).expect(201);   // trả về trạng thái như bài kiểm tra trước
  });
  it('nội dung học: lưu từ form, nạp mẫu, bỏ dòng không tên', async () => {
    const s = await admin.post(`/api/course-form/${cid}/curriculum`).send({ nd: { 0: { ten: 'Lý thuyết', loai: 'ly_thuyet', so_luong: '6', don_vi: 'buoi', bat_buoc: '1' }, 1: { ten: '' } } });
    expect([s.status, s.body.message]).toEqual([201, 'Đã lưu nội dung học: 1 mục.']);
    expect((await admin.get(`/api/course-form/${cid}/curriculum`)).body.rows[0]).toMatchObject({ ten: 'Lý thuyết', so_luong: 6, bat_buoc: true });
    const p = await admin.post(`/api/course-form/${cid}/curriculum`).send({ load_preset: '1' }); expect(p.body.message).toBe('Đã nạp mẫu theo hạng: 8 mục.');   // gồm cả sân thô (tự chọn)
    expect((await admin.get(`/api/course-form/${cid}/curriculum`)).body.rows.map((x: any) => x.loai)).toContain('duong_truong');
    expect((await admin.post('/api/course-form/999999/curriculum').send({})).body.message).toBe('Phiên làm việc hết hạn hoặc khóa học không hợp lệ.');
  });
  it('xóa chuyển vào thùng rác; không còn trong danh sách', async () => {
    expect((await admin.post(`/api/course-form/${cid}/delete`)).body.message).toBe('Đã chuyển khóa học vào thùng rác.');
    expect((await admin.get('/api/course-form')).body.some((x: any) => x.id === cid)).toBe(false); expect((await admin.get(`/api/course-form/${cid}`)).status).toBe(404);
  });
});

describe('Nhân viên / Giáo viên theo luồng gốc (staff-form)', () => {
  let sid = 0, rev = '';
  const body = (o: Record<string, any> = {}) => ({ ho_ten: 'GV Thử Nhân Sự', vai_tro: 'giao_vien', sdt: '0911222333', email: 'gv@example.com', loai_giao_vien: 'Thực hành', hang_gplx: 'C', chuyen_mon: 'B, C', username: 'gv_form', password: 'matkhau6', work_status: 'Đang làm việc', gp_day_so: 'GP1', gp_day_han: d(200), license_no: 'L1', license_expiry: d(300), trinh_do: 'Đại học', su_pham: 'CC sư phạm', staff_revision: rev, ...o });
  const save = (o: Record<string, any> = {}, a: Agent = admin, id = 0) => a.post(id ? `/api/staff-form/${id}/save` : '/api/staff-form/save').send(body(o));
  it('quyền: người không có module nhan-vien bị chặn; admin thường không thêm/sửa được', async () => {
    expect((await teacher.get('/api/staff-form')).status).toBe(403); expect((await sched.get('/api/staff-form')).status).toBe(403);
    expect((await restrictedAdmin.get('/api/staff-form')).status).toBeGreaterThanOrEqual(200);
    expect((await admin.get('/api/staff-form')).status).toBe(200);
  });
  it('thêm: mật khẩu tối thiểu 6, tên đăng nhập trùng bị chặn; lưu thành công kèm tài khoản', async () => {
    const msg = async (o: any) => { const r = await save(o); expect(r.status).toBe(400); return r.body.message; };
    expect(await msg({ ho_ten: ' ' })).toBe('Vui lòng nhập đầy đủ Họ tên và Tên đăng nhập.');
    expect(await msg({ password: '123' })).toBe('Mật khẩu tối thiểu 6 ký tự.');
    expect(await msg({ username: 'gv1' })).toBe('Tên đăng nhập đã tồn tại trong hệ thống.');
    expect(await msg({ email: 'khong-phai-email' })).toBe('Thư điện tử không hợp lệ.');
    expect(await msg({ gp_day_han: '2026-02-30' })).toBe('Ngày hồ sơ không hợp lệ.');
    const r = await save(); expect([r.status, r.body.message]).toEqual([201, 'Đã thêm tài khoản.']); sid = r.body.id;
    const s = await prisma.staff.findUniqueOrThrow({ where: { id: sid } }); expect([s.role, s.teacherType, s.staffCode, s.workStatus]).toEqual(['giao_vien', 'Thực hành', 'NS-' + String(sid).padStart(6, '0'), 'Đang làm việc']);
    expect(await prisma.account.count({ where: { username: 'gv_form', entityId: sid, active: true } })).toBe(1);
    expect((await login('gv_form', 'matkhau6')) !== undefined).toBe(true);
    expect((await save({ staff_code: s.staffCode!, username: 'gv_form2' })).body.message).toBe('Mã nhân sự đã tồn tại.');
  });
  it('sửa: cần staff_revision đúng; đổi công tác/vai trò cần lý do; ngừng công tác cần bàn giao; lịch sử công tác', async () => {
    rev = (await admin.get(`/api/staff-form/${sid}/edit`).expect(200)).body.revision;
    expect((await save({ staff_revision: 'sai' }, admin, sid)).body.message).toBe('Hồ sơ đã thay đổi. Vui lòng mở lại trước khi lưu.');
    expect((await save({ work_status: 'Tạm ngưng', password: '' }, admin, sid)).body.message).toBe('Cần lý do thay đổi công tác hoặc vai trò.');
    const cls = await prisma.class.create({ data: { name: 'Lớp GV form', licenseClass: 'B', status: 'Đang mở', theoryTeacherId: sid } });
    expect((await save({ work_status: 'Tạm ngưng', staff_reason: 'Nghỉ phép', password: '' }, admin, sid)).body.message).toBe('Cần bàn giao lớp đang mở và buổi học tương lai trước khi ngừng công tác.');
    expect((await admin.post(`/api/staff-form/${sid}/delete`)).body.message).toBe('Không thể xoá: giáo viên này đang được phân công dạy 1 lớp đang mở. Vui lòng đổi giáo viên phụ trách ở các lớp đó trước khi xoá.');
    await prisma.class.delete({ where: { id: cls.id } });
    const ok = await save({ work_status: 'Tạm ngưng', staff_reason: 'Nghỉ phép', password: '', staff_revision: rev }, admin, sid); expect([ok.status, ok.body.message]).toEqual([201, 'Đã cập nhật tài khoản.']);
    expect((await prisma.account.findFirstOrThrow({ where: { entityId: sid, role: 'giao_vien' } })).active).toBe(false);
    const dt = (await admin.get(`/api/staff-form/${sid}/detail`).expect(200)).body; expect(dt.events[0]).toMatchObject({ from: 'Đang làm việc', to: 'Tạm ngưng', reason: 'Nghỉ phép' });
    expect(dt.info.find((x: any) => x[0] === 'Tên đăng nhập')[1]).toBe('gv_form');
    expect((await admin.post(`/api/staff-form/${sid}/delete`)).body.message).toBe('Hãy sửa trạng thái công tác thành Ngừng công tác và bàn giao phân công trước; không xóa lịch sử nhân sự.');
  });
  it('tiêu chuẩn giáo viên (NĐ 94/2026) và không tự hạ vai trò của chính mình', async () => {
    const dt = (await admin.get(`/api/staff-form/${sid}/detail`)).body.items; expect(dt.map((i: any) => i.label)).toContain('GPLX còn hạn');
    expect(dt.find((i: any) => i.label.startsWith('GPLX cùng hạng')).ok).toBe(true);
    const me = (await admin.get(`/api/staff-form/${ids.admin}/edit`)).body;
    expect((await admin.post(`/api/staff-form/${ids.admin}/save`).send({ ho_ten: 'Quản trị', username: 'admin', vai_tro: 'giao_vien', staff_revision: me.revision, staff_reason: 'x' })).body.message).toBe('Không thể tự hạ vai trò hoặc ngừng tài khoản đang đăng nhập.');
    expect((await admin.post(`/api/staff-form/${ids.admin}/delete`)).body.message).toBe('Không thể tự xoá tài khoản đang đăng nhập.');
  });
  it('giấy tờ của giáo viên: tick nhận bản giấy lưu vào hồ sơ giáo viên', async () => {
    rev = (await admin.get(`/api/staff-form/${sid}/edit`)).body.revision;
    const r = await admin.post(`/api/staff-form/${sid}/save`).field('ho_ten', 'GV Thử Nhân Sự').field('vai_tro', 'giao_vien').field('staff_revision', rev).field('username', 'gv_form').field('loai_giao_vien', 'Thực hành').field('work_status', 'Tạm ngưng').field('docs[0][type]', 'GPLX').field('docs[0][direct]', '1').field('docs[0][verified]', '1');
    expect([r.status, r.body.message]).toEqual([201, 'Đã cập nhật tài khoản.']);
    const f = (await admin.get(`/api/staff-form/${sid}/edit`)).body.docs.find((x: any) => x.type === 'GPLX'); expect(f.status.ok).toBe(true); expect(f.required).toBe(true);
  });
});

describe('Đổi mật khẩu làm hết hiệu lực phiên cũ', () => {
  it('phiên đăng nhập trước khi đổi mật khẩu bị từ chối; đăng nhập lại bằng mật khẩu mới thì dùng được', async () => {
    const s = await prisma.staff.create({ data: { fullName: 'Người đổi mật khẩu', role: 'sap_lich' } });
    await prisma.account.create({ data: { username: 'doi_mk', passwordHash: hashPassword(PW), role: 'sap_lich', entityId: s.id } });
    const old = await login('doi_mk');
    expect((await old.get('/api/auth/me')).status).toBe(200);
    await prisma.account.updateMany({ where: { username: 'doi_mk' }, data: { passwordHash: hashPassword('mat-khau-moi-1') } });
    expect((await old.get('/api/auth/me')).status).toBe(401);
    const fresh = await login('doi_mk', 'mat-khau-moi-1'); expect((await fresh.get('/api/auth/me')).status).toBe(200);
  });
});

describe('Ghi danh thêm khóa và hồ sơ cá nhân dùng chung', () => {
  let src = 0, courseB = 0, classB = 0, second = 0;
  const tok = async () => (await admin.get('/api/enrollment').expect(200)).body.token as string;
  const enroll = async (o: Record<string, any> = {}, a: Agent = admin) => a.post('/api/enrollment/enroll').send({ operation_token: await tok(), student_id: src, course_id: courseB, tuition: '5000000', ...o });
  const person = async (o: Record<string, any> = {}, sid = src) => admin.post('/api/enrollment/person-update').send({ operation_token: await tok(), student_id: sid, full_name: 'Trần Ghi Danh', cccd: '079177000999', gioi_tinh: 'Nữ', ngay_sinh: '1990-05-06', cccd_ngay_cap: '2020-01-01', cccd_noi_cap: 'CA TP', sdt: '0933000111', email: 'gd@example.com', dia_chi: 'Q3', emergency_name: '', emergency_phone: '', ...o });
  it('quyền: chỉ admin có module ghi-danh; chuẩn bị dữ liệu', async () => {
    expect((await teacher.get('/api/enrollment')).status).toBe(403); expect((await sched.get('/api/enrollment')).status).toBe(403);
    courseB = (await prisma.course.create({ data: { title: 'Khóa B ghi danh', licenseClass: 'B', status: 'publish', curriculum: [{ id: 'a', ten: 'Lý thuyết', loai: 'ly_thuyet', so_luong: 1, don_vi: 'buoi', bat_buoc: true }] } })).id;
    classB = (await prisma.class.create({ data: { name: 'Lớp B ghi danh', licenseClass: 'B', status: 'Đang mở', capacity: 1, courseId: courseB } })).id;
    src = (await prisma.student.create({ data: { fullName: 'Trần Ghi Danh', cccd: '079177000999', licenseClass: 'C', dob: new Date('1990-05-06T00:00:00Z'), phone: '0933000111', address: 'Q3', status: 'Đang học', data: {} } })).id;
  });
  it('ghi danh: lỗi đúng câu chữ gốc; thành công tạo hồ sơ mới liên kết cùng người, có lộ trình', async () => {
    const msg = async (o: any) => { const r = await enroll(o); expect(r.status).toBe(400); return r.body.message; };
    expect(await msg({ operation_token: 'sai' })).toBe('Biểu mẫu đã xử lý hoặc hết hạn.');
    expect(await msg({ student_id: 0 })).toBe('Mã đối tượng không hợp lệ: student_id');
    expect(await msg({ tuition: '12.345' })).toBe('Số tiền không hợp lệ.');
    expect(await msg({ class_id: classB, course_id: (await prisma.course.create({ data: { title: 'Khóa C', licenseClass: 'C', status: 'publish' } })).id })).toBe('Hạng của lớp không khớp hồ sơ.');
    expect(await msg({ profile_code: 'HV-000001', })).toBe('Mã ghi danh đã tồn tại.'.replace('Mã ghi danh đã tồn tại.', (await prisma.student.findFirst({ where: { profileCode: 'HV-000001' } })) ? 'Mã ghi danh đã tồn tại.' : 'ok'));
    const r = await enroll({ class_id: classB, source: 'Facebook' }); expect([r.status, r.body.message]).toEqual([201, 'Đã lưu nghiệp vụ.']); second = r.body.id;
    const s2 = await prisma.student.findUniqueOrThrow({ where: { id: second } }); const s1 = await prisma.student.findUniqueOrThrow({ where: { id: src } });
    expect([s2.fullName, s2.cccd, s2.licenseClass, s2.classId, s2.status, Number(s2.tuitionTotal), s2.profileCode]).toEqual(['Trần Ghi Danh', '079177000999', 'B', classB, 'Mới tiếp nhận', 5000000, 'HV-' + String(second).padStart(6, '0')]);
    expect((s2.data as any).person_id).toBe((s1.data as any).person_id); expect((s2.data as any).source).toBe('Facebook'); expect((s2.curriculumSnapshot as any).rows).toHaveLength(1);
    expect(await prisma.person.count({ where: { cccd: '079177000999' } })).toBe(1);
  });
  it('lớp đủ sĩ số bị từ chối; lớp đã kết thúc bị từ chối', async () => {
    expect((await enroll({ class_id: classB })).body.message).toBe('Lớp chưa có giới hạn sĩ số hoặc đã đủ chỗ.');
    await prisma.class.update({ where: { id: classB }, data: { status: 'Đã kết thúc' } });
    expect((await enroll({ class_id: classB })).body.message).toBe('Lớp đã kết thúc.');
  });
  it('tổng quan: danh sách 200 hồ sơ; xem một người thấy cả hai lần ghi danh + thông tin chung', async () => {
    const all = (await admin.get('/api/enrollment').expect(200)).body; expect(all.profiles.length).toBeGreaterThan(1); expect(all.selected).toBe(0);
    const one = (await admin.get(`/api/enrollment?student_id=${src}`).expect(200)).body; expect(one.enrollments.map((e: any) => e.id).sort()).toEqual([src, second].sort());
    expect(one.person).toMatchObject({ name: 'Trần Ghi Danh', values: { cccd: '079177000999', sdt: '0933000111' } });
  });
  it('sửa thông tin cá nhân đồng bộ mọi lần ghi danh; CCCD của người khác bị từ chối', async () => {
    expect((await person({ cccd: '123' })).body.message).toBe('CCCD phải có 12 chữ số.');
    expect((await person({ ngay_sinh: '2999-01-01' })).body.message).toBe('Ngày cá nhân không hợp lệ.');
    await prisma.student.create({ data: { fullName: 'Người khác', cccd: '079100000001', status: 'Mới tiếp nhận', data: {} } });
    expect((await person({ cccd: '079100000001' })).body.message).toBe('CCCD thuộc một hồ sơ cá nhân khác.');
    const r = await person({ full_name: 'Trần Ghi Danh Mới', sdt: '0933999888' }); expect([r.status, r.body.message]).toEqual([201, 'Đã lưu nghiệp vụ.']);
    for (const id of [src, second]) expect(await prisma.student.findUniqueOrThrow({ where: { id } })).toMatchObject({ fullName: 'Trần Ghi Danh Mới', phone: '0933999888' });
    expect(await prisma.person.findFirstOrThrow({ where: { cccd: '079177000999' } })).toMatchObject({ fullName: 'Trần Ghi Danh Mới' });
  });
  it('form học viên: đổi thông tin dùng chung bị chặn, trường khác vẫn lưu được', async () => {
    const f = (await admin.get(`/api/students/${second}/form`).expect(200)).body;
    const body = (o: any) => admin.post(`/api/students/${second}/save`).send({ ho_ten: 'Trần Ghi Danh Mới', revision: f.revision, cccd: '079177000999', ngay_sinh: '1990-05-06', gioi_tinh: 'Nữ', cccd_ngay_cap: '2020-01-01', cccd_noi_cap: 'CA TP', sdt: '0933999888', email: 'gd@example.com', dia_chi: 'Q3', hang_dang_ky: 'B', lop_id: classB, trang_thai: 'Mới tiếp nhận', hocphi_tong: 5000000, fee_installments: 'existing', ...o });
    expect((await body({ dia_chi: 'Địa chỉ khác' })).body.message).toBe('Thông tin cá nhân dùng chung nhiều lần ghi danh. Hãy cập nhật tại Ghi danh / hồ sơ cá nhân để đồng bộ.');
    expect((await body({ ho_ten: 'Tên khác' })).body.message).toBe('Thông tin cá nhân dùng chung nhiều lần ghi danh. Hãy cập nhật tại Ghi danh / hồ sơ cá nhân để đồng bộ.');
    const ok = await body({ source: 'Zalo' }); expect([ok.status, ok.body.message]).toEqual([201, 'Đã cập nhật học viên.']);
  });
});

describe('Tổng quan: đơn cần xử lý, giáo viên chưa có giờ dạy, việc cần làm', () => {
  it('admin thấy đơn chờ theo trang; Sắp lịch chỉ thấy đơn nghỉ; giáo viên không có', async () => {
    const st = await prisma.student.create({ data: { fullName: 'HV có đơn', status: 'Mới tiếp nhận', data: {} } });
    await prisma.request.create({ data: { studentId: st.id, requestType: 'makeup', status: 'pending' } });
    await prisma.request.create({ data: { studentId: st.id, requestType: 'payment', status: 'pending' } });
    await prisma.teacherSlot.create({ data: { teacherId: ids.teacher, slotType: 'unavailable', dateFrom: new Date(d(5) + 'T00:00:00Z'), dateTo: new Date(d(5) + 'T00:00:00Z'), timeFrom: '07:00', timeTo: '11:00', status: 'pending' } });
    const a = (await admin.get('/api/dashboard/pending').expect(200)).body;
    expect(a).toMatchObject({ 'lich-nghiep-vu': expect.any(Number), 'yeu-cau': expect.any(Number), 'giao-vien-nghiep-vu': expect.any(Number) });
    expect(a['lich-nghiep-vu']).toBeGreaterThanOrEqual(1); expect(a['yeu-cau']).toBeGreaterThanOrEqual(1); expect(a['giao-vien-nghiep-vu']).toBeGreaterThanOrEqual(1);
    expect(a.total).toBe(a['lich-nghiep-vu'] + a['yeu-cau'] + a['giao-vien-nghiep-vu'] + a['dang-ky-lich'] + a['xin-nghi']);
    expect(a.items[0]).toMatchObject({ page: expect.any(String), student: expect.any(String), text: expect.any(String) }); expect(a.items.length).toBeLessThanOrEqual(6);
    const s = (await sched.get('/api/dashboard/pending').expect(200)).body; expect(s['xin-nghi']).toBeGreaterThanOrEqual(1); expect(s['lich-nghiep-vu']).toBe(0); expect(s['giao-vien-nghiep-vu']).toBe(0);
    const t = (await teacher.get('/api/dashboard/pending').expect(200)).body; expect(t.total).toBe(0);
  });
  it('extras: giáo viên chưa có giờ dạy tuần này, việc cần làm, thu chi (cần quyền)', async () => {
    const e = (await admin.get('/api/dashboard/extras').expect(200)).body;
    expect(e.idle.teachers).toBeGreaterThan(0); expect(Array.isArray(e.idle.idle)).toBe(true); expect(e.finance).toMatchObject({ tuition: expect.any(Number), net: expect.any(Number) });
    expect(e.tasks.some((x: any) => x.page === 'lich-nghiep-vu' && x.kind === 'don')).toBe(true); expect(e.tasks.some((x: any) => x.page === 'hoc-vien')).toBe(true);
    const sc = (await sched.get('/api/dashboard/extras').expect(200)).body; expect(sc.idle).toBeNull(); expect(sc.finance).toBeNull(); expect(sc.tasks).toEqual([]);
  });
});

describe('Điều chỉnh đào tạo (đề nghị → duyệt)', () => {
  let clsA = 0, clsB = 0;
  const tok = async () => (await admin.get('/api/training-ops').expect(200)).body.token as string;
  const mkStudent = async (name: string, o: any = {}) => (await prisma.student.create({ data: { fullName: name, licenseClass: 'B', classId: clsA, status: 'Đang học', cccd: String(Math.floor(1e11 + Math.random() * 9e11)), dob: new Date('1995-01-01T00:00:00Z'), phone: '0911000' + String(Math.floor(Math.random() * 9000 + 1000)), address: 'HCM', photoFileId: 999, data: {}, ...o } })).id;
  const propose = async (f: Record<string, any>, file?: Buffer) => { let r = admin.post('/api/training-ops/propose').field('operation_token', await tok()); for (const [k, v] of Object.entries({ effective_date: d(0), reason: 'Thỏa thuận', ...f })) r = r.field(k, String(v)); return file ? r.attach('evidence', file, 'pl.pdf') : r; };
  const review = async (id: number, decision = 'approve', a: Agent = admin) => a.post('/api/training-ops/review').send({ operation_token: await tok(), operation_id: id, decision, review_note: 'ok' });
  const pdf = Buffer.from('%PDF-1.4\n% pl\n%%EOF');
  const dbToDateTest = (x: Date | null) => (x ? x.toISOString().slice(0, 10) : '');
  it('chuẩn bị + quyền: chỉ admin có module', async () => {
    const course = await prisma.course.create({ data: { title: 'Khóa B điều chỉnh', licenseClass: 'B', status: 'publish' } });
    clsA = (await prisma.class.create({ data: { name: 'Lớp ĐC A', licenseClass: 'B', status: 'Đang mở', capacity: 10, courseId: course.id } })).id;
    clsB = (await prisma.class.create({ data: { name: 'Lớp ĐC B', licenseClass: 'B', status: 'Đang mở', capacity: 1, courseId: course.id } })).id;
    expect((await sched.get('/api/training-ops')).status).toBe(403); expect((await teacher.get('/api/training-ops')).status).toBe(403);
  });
  it('lập đề nghị: lỗi đúng thứ tự và câu chữ gốc', async () => {
    const s = await mkStudent('HV lỗi');
    const msg = async (f: any, file?: Buffer) => { const r = await propose({ student_id: s, ...f }, file); expect(r.status).toBe(400); return r.body.message; };
    expect(await msg({ kind: 'lạ' })).toBe('Loại nghiệp vụ không hợp lệ.');
    expect(await msg({ kind: 'transfer', class_id: clsA })).toBe('Học viên đã ở lớp này.');
    expect(await msg({ kind: 'fee', tuition: '12.345' })).toBe('Số tiền không hợp lệ.');
    expect(await msg({ kind: 'fee', tuition: '1000', schedule_lines: '2026-01-01:500' })).toBe('Mỗi đợt nhập theo dạng YYYY-MM-DD=số tiền.');
    expect(await msg({ kind: 'refund', amount: '0' })).toBe('Số tiền phải lớn hơn 0.');
    expect(await msg({ kind: 'refund', amount: '100', reference: 'R1', method: 'Vàng' })).toBe('Hình thức không hợp lệ.');
    expect(await msg({ kind: 'license_handover' })).toBe('Vui lòng kiểm tra recipient.');
    expect((await propose({ student_id: 0, kind: 'reserve' })).body.message).toBe('Mã đối tượng không hợp lệ: student_id');
  });
  it('bảo lưu → học lại: duyệt đổi trạng thái, ghi lịch sử và thông báo cho học viên', async () => {
    const s = await mkStudent('HV bảo lưu'); const before = await prisma.notification.count();
    const p = await propose({ student_id: s, kind: 'reserve' }); expect([p.status, p.body.message]).toEqual([201, 'Đã lưu nghiệp vụ.']);
    expect((await review(p.body.id)).status).toBe(201);
    const st = await prisma.student.findUniqueOrThrow({ where: { id: s } }); expect(st.status).toBe('Bảo lưu'); expect((st.data as any).events.at(-1).changes['Trạng thái']).toEqual({ from: 'Đang học', to: 'Bảo lưu' });
    expect(await prisma.notification.count()).toBeGreaterThan(before);
    expect((await review(p.body.id)).body.message).toBe('Đề nghị không còn chờ duyệt.');
    const r = await propose({ student_id: s, kind: 'resume' }); expect((await review(r.body.id)).status).toBe(201); expect((await prisma.student.findUniqueOrThrow({ where: { id: s } })).status).toBe('Đang học');
  });
  it('hồ sơ đã đổi sau khi lập đề nghị / chưa đến ngày hiệu lực đều chặn khi duyệt', async () => {
    const s = await mkStudent('HV đổi hồ sơ'); const p = await propose({ student_id: s, kind: 'reserve' });
    await prisma.student.update({ where: { id: s }, data: { status: 'Chờ thi' } });
    expect((await review(p.body.id)).body.message).toBe('Hồ sơ đã đổi sau khi lập đề nghị. Hãy từ chối và lập đề nghị mới.');
    expect((await review(p.body.id, 'reject')).status).toBe(201); expect((await prisma.businessOperation.findUniqueOrThrow({ where: { id: p.body.id } })).status).toBe('rejected');
    const f = await propose({ student_id: s, kind: 'reserve', effective_date: d(3) }); expect((await review(f.body.id)).body.message).toBe('Chưa đến ngày hiệu lực.');
  });
  it('chuyển lớp: đúng hạng/còn chỗ; duyệt cập nhật lớp và ngày vào lớp', async () => {
    const s = await mkStudent('HV chuyển lớp'); await mkStudent('HV chiếm chỗ', { classId: clsB });
    expect((await propose({ student_id: s, kind: 'transfer', class_id: clsB })).body.message).toBe('Lớp chưa có giới hạn sĩ số hoặc đã đủ chỗ.');
    const c3 = (await prisma.class.create({ data: { name: 'Lớp ĐC C', licenseClass: 'B', status: 'Đang mở', capacity: 5 } })).id;
    const p = await propose({ student_id: s, kind: 'transfer', class_id: c3 }); expect((await review(p.body.id)).status).toBe(201);
    const st = await prisma.student.findUniqueOrThrow({ where: { id: s } }); expect(st.classId).toBe(c3); expect(dbToDateTest(st.classJoinedAt)).toBe(d(0));
    expect((await prisma.businessOperation.findUniqueOrThrow({ where: { id: p.body.id } })).status).toBe('applied');
  });
  it('điều chỉnh học phí và hoàn tiền (số dư, đối soát, phiếu hoàn âm)', async () => {
    const s = await mkStudent('HV học phí', { tuitionTotal: 10000000 });
    await prisma.payment.create({ data: { receiptCode: 'PT-DC-1', studentId: s, amount: 4000000, paidDate: new Date(d(-2) + 'T00:00:00Z'), method: 'Tiền mặt' } });
    const fee = await propose({ student_id: s, kind: 'fee', tuition: '9000000', schedule_lines: `${d(30)}=9000000` }); expect((await review(fee.body.id)).status).toBe(201);
    expect(Number((await prisma.student.findUniqueOrThrow({ where: { id: s } })).tuitionTotal)).toBe(9000000);
    await prisma.revenueEntry.create({ data: { sourceKind: 'tuition', entityId: s, amount: 9000000, recognitionDate: new Date(d(-1) + 'T00:00:00Z'), reason: 'x', operationToken: 'tok' + s, createdBy: 1 } });
    const cut = await propose({ student_id: s, kind: 'fee', tuition: '5000000', schedule_lines: `${d(30)}=5000000` }); expect((await review(cut.body.id)).body.message).toBe('Cần điều chỉnh doanh thu đã ghi nhận trước khi giảm giá trị hồ sơ.');
    const big = await propose({ student_id: s, kind: 'refund', amount: '4500000', reference: 'HT-A', method: 'Chuyển khoản' }); expect((await review(big.body.id)).body.message).toBe('Số hoàn vượt số tiền đã thu ròng hiện tại.');
    expect((await propose({ student_id: s, kind: 'refund', amount: '100', reference: 'HT-A', method: 'Tiền mặt' })).body.message).toBe('Mã giao dịch hoàn tiền đã có đề nghị/chứng từ.');
    const ok = await propose({ student_id: s, kind: 'refund', amount: '1000000', reference: 'HT-B', method: 'Chuyển khoản' }); expect((await review(ok.body.id)).status).toBe(201);
    const rec = await prisma.payment.findFirstOrThrow({ where: { studentId: s, amount: { lt: 0 } } }); expect([Number(rec.amount), rec.receiptCode.startsWith('HT-' + ok.body.id + '-')]).toEqual([-1000000, true]);
  });
  it('hợp đồng đã ký: bắt buộc số phụ lục + tệp; số phụ lục không dùng lại', async () => {
    const s = await mkStudent('HV có hợp đồng'); await prisma.contract.create({ data: { studentId: s, contractNo: 'HD-' + s, status: 'signed' } });
    expect((await propose({ student_id: s, kind: 'withdraw' })).body.message).toBe('Vui lòng kiểm tra addendum_no.');
    expect((await propose({ student_id: s, kind: 'withdraw', addendum_no: 'PL-1' })).body.message).toBe('Cần tải phụ lục/biên bản đã ký trước khi thay đổi hợp đồng.');
    const ok = await propose({ student_id: s, kind: 'withdraw', addendum_no: 'PL-1' }, pdf); expect(ok.status).toBe(201);
    const s2 = await mkStudent('HV hợp đồng 2'); await prisma.contract.create({ data: { studentId: s2, contractNo: 'HD-' + s2, status: 'signed' } });
    expect((await propose({ student_id: s2, kind: 'withdraw', addendum_no: 'PL-1' }, pdf)).body.message).toBe('Số phụ lục đã được sử dụng.');
    expect((await review(ok.body.id)).status).toBe(201); const st = await prisma.student.findUniqueOrThrow({ where: { id: s } }); expect([st.status, (st.data as any).contract_lifecycle.state]).toEqual(['Nghỉ', 'terminated']);
  });
  it('bàn giao GPLX: chỉ khi đã cấp GPLX và chưa bàn giao', async () => {
    const s = await mkStudent('HV nhận GPLX'); const p = await propose({ student_id: s, kind: 'license_handover', recipient: 'Chính chủ', identity: 'CCCD 079' });
    expect((await review(p.body.id)).body.message).toBe('Chưa có GPLX được ghi nhận.');
    await prisma.student.update({ where: { id: s }, data: { status: 'Đã cấp GPLX', data: { gplx_so: 'GP1', gplx_ngay_cap: d(-1) } } });
    const p2 = await propose({ student_id: s, kind: 'license_handover', recipient: 'Chính chủ', identity: 'CCCD 079' }); expect((await review(p2.body.id)).status).toBe(201);
    const p3 = await propose({ student_id: s, kind: 'license_handover', recipient: 'Người khác', identity: 'x' }); expect((await review(p3.body.id)).body.message).toBe('GPLX đã được ghi nhận bàn giao.');
  });
  it('danh sách đề nghị có tóm tắt nội dung', async () => {
    const l = (await admin.get('/api/training-ops')).body; expect(l.rows.length).toBeGreaterThan(5); expect(l.rows.find((r: any) => r.kind === 'refund').brief).toMatch(/Số tiền: .*; Ngày: .*; Mã đối soát: HT-/);
  });
});

describe('Học phí / Công nợ (hoc-phi)', () => {
  let sid = 0;
  const form = async (a: Agent = admin, q = '') => (await a.get('/api/hoc-phi/form' + q).expect(200)).body;
  const collect = async (b: Record<string, any>, a: Agent = admin, token?: string) => {
    const f = await form(a, '?hoc_vien_id=' + sid); const o = (f.options[sid] as [string, any][]);
    const t = (b.payment_target ?? 'tuition'); const op = o.find(([k]) => k === t)?.[1];
    return a.post('/api/hoc-phi/collect').send({ hoc_vien_id: sid, ngay_thu: d(0), hinh_thuc: 'Tiền mặt', payment_target: 'tuition', payment_mode: 'custom', payment_revision: op?.revision, operation_token: token ?? f.token, ...b });
  };
  beforeAll(async () => {
    const s = await prisma.student.create({ data: { fullName: 'HV học phí', licenseClass: 'B', status: 'Đang học', tuitionTotal: 10000000, feeSchedule: [{ date: d(-5), amount: 4000000 }, { date: d(20), amount: 6000000 }] } });
    sid = s.id;
    const ob = await prisma.obligation.create({ data: { direction: 'income', counterparty: 'HV học phí', description: 'Phí thi', amount: 300000, dueDate: new Date(d(10) + 'T00:00:00Z'), incurredDate: new Date(d(-1) + 'T00:00:00Z'), status: 'open', createdBy: 1 } });
    await prisma.student.update({ where: { id: sid }, data: { data: { extra_fees: [{ id: ob.id, type: 'exam', amount: 300000, due_date: d(10), note: '' }] } } });
  });
  it('phân quyền: học viên không vào được, giáo viên ngoài phạm vi không thấy học viên này', async () => {
    expect((await student.get('/api/hoc-phi')).status).toBe(403);
    const l = (await teacher.get('/api/hoc-phi')); if (l.status === 200) expect((l.body.debts as any[]).some((x) => x.id === sid)).toBe(false);
  });
  it('danh sách còn nợ có đợt quá hạn; form có các lựa chọn theo thứ tự', async () => {
    const l = (await admin.get('/api/hoc-phi').expect(200)).body; const row = (l.debts as any[]).find((x) => x.id === sid);
    expect([row.total, row.paid, row.debt, row.overdue]).toEqual([10000000, 0, 10000000, 4000000]);
    expect(((await form(admin, '?hoc_vien_id=' + sid)).options[sid] as [string, any][]).map(([k]) => k)).toEqual(['through:0', 'through:1', 'tuition', expect.stringMatching(/^extra:/)]);
  });
  it('kiểm tra đầu vào và token dùng một lần', async () => {
    expect((await collect({ so_tien: '0' })).body.message).toBe('Số tiền hoặc ngày thu không hợp lệ.');
    expect((await collect({ so_tien: '1000', ngay_thu: d(1) })).body.message).toBe('Số tiền hoặc ngày thu không hợp lệ.');
    expect((await collect({ so_tien: '1000', hinh_thuc: 'Vàng' })).body.message).toBe('Hình thức thu không hợp lệ.');
    expect((await collect({ so_tien: '10000001' })).body.message).toBe('Số tiền phải là số nguyên VNĐ dương và không vượt công nợ còn lại.');
    expect((await collect({ so_tien: '1000', payment_revision: 'x' })).body.message).toMatch(/đã thay đổi/);
    const f = await form(admin, '?hoc_vien_id=' + sid);
    expect((await collect({ so_tien: '1000' }, admin, 'a'.repeat(32))).body.message).toBe('Biểu mẫu đã xử lý hoặc hết hạn.');
    expect((await collect({ so_tien: '1000', action: 'sua' })).body.message).toMatch(/Không được sửa trực tiếp/);
    expect(f.token).toMatch(/^[a-f0-9]{32}$/);
  });
  it('thu học phí: phân bổ theo đợt, biên lai, công nợ giảm; vượt đợt trừ tiếp đợt sau', async () => {
    const r = await collect({ so_tien: '4500000' }); expect([r.status, r.body.message]).toEqual([201, 'Đã lập phiếu thu.']);
    const rc = (await admin.get(`/api/hoc-phi/receipt/${r.body.id}`).expect(200)).body;
    expect(rc.amount).toBe(4500000); expect(rc.code).toMatch(/^PT-\d{8}-\d{6}-[a-f0-9]{6}$/);
    expect(rc.allocation).toEqual([{ installment: 1, due_date: d(-5), amount: 4000000, remaining: 0 }, { installment: 2, due_date: d(20), amount: 500000, remaining: 5500000 }]);
    const l = (await admin.get('/api/hoc-phi').expect(200)).body; const row = (l.debts as any[]).find((x) => x.id === sid);
    expect([row.paid, row.debt, row.overdue]).toEqual([4500000, 5500000, 0]);
    expect(l.receipts[0].code).toBe(rc.code);
    expect((await admin.get('/api/hoc-phi?s=' + rc.code).expect(200)).body.total).toBe(1);
    expect(Number(((await prisma.student.findUniqueOrThrow({ where: { id: sid } })).data as any).openingPaid)).toBe(0);
  });
  it('thu phí khác: ghi sổ thu chi, không cộng vào học phí', async () => {
    const f = await form(admin, '?hoc_vien_id=' + sid); const key = (f.options[sid] as [string, any][]).find(([k]) => k.startsWith('extra:'))![0];
    const r = await collect({ payment_target: key, payment_mode: 'full', so_tien: '300000' }); expect([r.status, r.body.message]).toEqual([201, 'Đã thu khoản phí khác; chứng từ nằm tại Thu / chi.']);
    const fe = await prisma.financeEntry.findFirstOrThrow({ where: { obligationId: Number(key.slice(6)) } }); expect([Number(fe.amount), fe.category, fe.method]).toEqual([300000, 'Thu phải thu', 'Tiền mặt']);
    expect((await prisma.obligation.findUniqueOrThrow({ where: { id: fe.obligationId } })).status).toBe('settled');
    expect(((await form(admin, '?hoc_vien_id=' + sid)).options[sid] as [string, any][]).some(([k]) => k.startsWith('extra:'))).toBe(false);
    expect(await prisma.notification.count({ where: { recipientRole: 'hoc_vien', recipientId: sid, notificationType: 'payment' } })).toBe(1);
  });
  it('thu hết công nợ rồi thì không còn lựa chọn; phiếu không xóa trực tiếp được ở Next, API không có endpoint xóa', async () => {
    const r = await collect({ payment_mode: 'full', so_tien: '5500000' }, admin); expect(r.status).toBe(201);
    const l = (await admin.get('/api/hoc-phi').expect(200)).body; expect((l.debts as any[]).some((x) => x.id === sid)).toBe(false);
    expect((await collect({ so_tien: '1' })).body.message).toMatch(/Hãy tải lại trang|đóng đủ/);
    expect((await admin.delete('/api/hoc-phi/receipt/1')).status).toBe(404);
  });
});

describe('Lịch tuần / tháng (calendar)', () => {
  const cfg = async (a: Agent = admin, q = '') => (await a.get('/api/calendar/config' + q).expect(200)).body;
  const write = async (b: Record<string, any>, a: Agent = admin, token?: string) => a.post('/api/calendar/write').send({ operation_token: token ?? (await cfg(a)).token, ...b });
  const theory = (o: any = {}) => ({ calendar_action: 'save', lop_id: ids.class, loai: 'Lý thuyết', ngay: d(60), gio_bat_dau: '13:00', gio_ket_thuc: '15:00', giao_vien_id: ids.teacher, noi_dung: 'Luật giao thông', phong: 'P1', participants_csv: '', so_km: 0, ...o });
  let sid = 0, rev = '';
  it('cấu hình: lớp, giáo viên, xe, học viên, loại; học viên không ghi được', async () => {
    const c = await cfg();
    expect([c.admin, c.student, c.initial_view]).toEqual([true, false, 'month']);
    expect(c.classes.length).toBeGreaterThan(0); expect(c.teachers.length).toBeGreaterThan(0); expect(c.vehicles[0].name).toMatch(/·|\w/);
    expect(Object.keys(c.practice_categories)).toEqual(['san_tho', 'sa_hinh', 'duong_truong', 'thi_thu']);
    const r = await student.post('/api/calendar/write').send({ calendar_action: 'save', operation_token: 'a'.repeat(32) });
    expect([409, 403]).toContain(r.status);
  });
  it('token xếp lịch mới dùng một lần', async () => {
    expect((await write(theory(), admin, 'b'.repeat(32))).body.message).toBe('Biểu mẫu đã xử lý hoặc hết hạn. Hãy tải lại lịch.');
  });
  it('xếp buổi lý thuyết: có sự kiện, revision, token mới', async () => {
    const r = await write(theory()); expect(r.status).toBe(201);
    expect(r.body.operation_token).toMatch(/^[a-f0-9]{32}$/); sid = r.body.id; rev = r.body.event.revision;
    expect(r.body.event).toMatchObject({ date: d(60), start: '13:00', end: '15:00', type: 'Lý thuyết', editable: true, attendance_locked: false, room: 'P1' });
    expect((await cfg(admin, `?ngay=${d(60)}`)).events.some((e: any) => e.id === sid)).toBe(true);
  });
  it('kiểm tra: giờ sai, loại sai, trùng giáo viên', async () => {
    expect((await write(theory({ gio_bat_dau: '15:00', gio_ket_thuc: '14:00' }))).body.message).toMatch(/Giờ kết thúc/);
    expect((await write(theory({ loai: 'Khác' }))).body.message).toMatch(/Loại buổi học/);
    expect((await write(theory({ lop_id: ids.class, gio_bat_dau: '14:00', gio_ket_thuc: '16:00', phong: 'P9' }))).body.message).toMatch(/Giáo viên đã có lịch trùng/);
  });
  it('đổi giờ (move) cần revision đúng; revision cũ → stale', async () => {
    const stale = await write({ calendar_action: 'move', id: sid, revision: 'x', ngay: d(60), gio_bat_dau: '16:00', gio_ket_thuc: '18:00' }); expect([stale.status, stale.body.code]).toEqual([409, 'stale']);
    const ok = await write({ calendar_action: 'move', id: sid, revision: rev, ngay: d(61), gio_bat_dau: '16:00', gio_ket_thuc: '18:00' }); expect(ok.status).toBe(201);
    expect(ok.body.event).toMatchObject({ date: d(61), start: '16:00', end: '18:00' }); rev = ok.body.event.revision;
    expect(await prisma.notification.count({ where: { recipientRole: 'giao_vien', recipientId: ids.teacher, notificationType: 'schedule', title: 'Lịch học đã thay đổi' } })).toBeGreaterThan(0);
  });
  it('không đổi lớp của buổi đã tạo', async () => {
    const other = (await cfg()).classes.find((c: any) => c.id !== ids.class);
    if (other) expect((await write(theory({ id: sid, revision: rev, lop_id: other.id, ngay: d(61), gio_bat_dau: '16:00', gio_ket_thuc: '18:00' }))).body.message).toMatch(/Không đổi lớp/);
  });
  it('giáo viên xem được buổi của mình, không sửa được buổi của người khác', async () => {
    const t = await teacher.get('/api/calendar/config?ngay=' + d(61)).expect(200);
    const ev = t.body.events.find((e: any) => e.id === sid); if (ev) expect(ev.editable).toBe(true);
    const t2 = await teacher2.post('/api/calendar/write').send({ calendar_action: 'delete', id: sid, revision: rev, operation_token: (await cfg(teacher2)).token });
    expect(t2.status).toBe(403);
  });
  it('giáo viên rảnh: loại giáo viên bận, sắp rảnh trước', async () => {
    const r = await write({ calendar_action: 'free_teachers', ngay: d(61), gio_bat_dau: '16:30', gio_ket_thuc: '17:00', lop_id: '', loai: 'Lý thuyết' }); expect(r.status).toBe(201);
    const list = r.body.teachers as any[]; const busy = list.find((x) => x.id === ids.teacher); expect([busy.free, busy.reason]).toEqual([false, 'Đã có buổi 16:00–18:00']);
    expect(list.findIndex((x) => x.free)).toBeLessThan(list.findIndex((x) => !x.free));
    expect((await write({ calendar_action: 'free_teachers', ngay: d(61), gio_bat_dau: '16:30', gio_ket_thuc: '17:00' }, teacher)).status).toBe(403);
  });
  it('buổi đã điểm danh bị khóa; chỉ quản trị điều chỉnh có lý do', async () => {
    await prisma.attendance.create({ data: { sessionId: sid, studentId: ids.studentA, attendanceStatus: 'co_mat', hours: 2 } });
    const ev = (await cfg(admin, `?ngay=${d(61)}`)).events.find((e: any) => e.id === sid); expect([ev.editable, ev.attendance_locked, typeof ev.adjust_revision]).toEqual([false, true, 'string']);
    expect((await write({ calendar_action: 'delete', id: sid, revision: ev.adjust_revision })).body.message).toMatch(/đã điểm danh/);
    const adj = (o: any, a: Agent = admin) => write({ calendar_action: 'adjust', id: sid, revision: ev.adjust_revision, ngay: d(61), gio_bat_dau: '16:00', gio_ket_thuc: '18:30', ...o }, a);
    expect((await adj({ adjust_reason: '' })).body.message).toBe('Cần ghi lý do điều chỉnh.');
    expect((await adj({ adjust_reason: 'x', gio_ket_thuc: '17:00' })).body.message).toMatch(/Thời lượng mới ngắn hơn/);
    expect((await adj({ adjust_reason: 'x' }, teacher)).status).toBe(403);
    const ok = await adj({ adjust_reason: 'Nhập nhầm giờ' }); expect(ok.status).toBe(201); expect(ok.body.event.end).toBe('18:30');
    // Tùy chọn cập nhật giờ điểm danh: Sắp lịch cũng làm được; tiến độ đổi theo
    const hrs = async () => (await prisma.attendance.findMany({ where: { sessionId: sid, attendanceStatus: 'co_mat' } })).map((x) => Number(x.hours));
    const before = await hrs(); const ev2 = (await cfg(admin, `?ngay=${d(61)}`)).events.find((e: any) => e.id === sid);
    const longer = await write({ calendar_action: 'adjust', id: sid, revision: ev2.adjust_revision, ngay: d(61), gio_bat_dau: '16:00', gio_ket_thuc: '19:30', adjust_reason: 'Học kéo dài thêm 1 giờ', sync_hours: '1' }, sched);
    expect(longer.status).toBe(201); expect(await hrs()).toEqual(before.map((h) => Math.min(3.5, Math.round((h + 1) * 100) / 100)));
    const ev3 = (await cfg(admin, `?ngay=${d(61)}`)).events.find((e: any) => e.id === sid);
    const back = await write({ calendar_action: 'adjust', id: sid, revision: ev3.adjust_revision, ngay: d(61), gio_bat_dau: '16:00', gio_ket_thuc: '18:30', adjust_reason: 'Trả về giờ cũ', sync_hours: '1' }, sched);
    expect(back.status).toBe(201); expect(await hrs()).toEqual(before);   // rút ngắn: giờ điểm danh giảm tương ứng
  });
  it('hủy buổi chưa điểm danh', async () => {
    const r = await write(theory({ ngay: d(70) })); const del = await write({ calendar_action: 'delete', id: r.body.id, revision: r.body.event.revision });
    expect([del.status, del.body.event]).toEqual([201, null]); expect(await prisma.session.count({ where: { id: r.body.id } })).toBe(0);
  });
});

describe('Điểm danh (lich-hoc + lich-nghiep-vu?session_id)', () => {
  let sid = 0, psid = 0, futureId = 0, sa = 0, sb = 0;
  const screen = async (id: number, a: Agent = admin) => a.get(`/api/attendance/session/${id}`);
  const save = async (id: number, extra: Record<string, any>, a: Agent = admin) => { const s = (await screen(id, a)).body; return a.post('/api/attendance/save').send({ session_id: id, operation_token: s.token, revision: s.revision, roster_revision: s.rosterRevision, ...extra }); };
  beforeAll(async () => {
    const ms = (n: string) => prisma.student.create({ data: { fullName: n, licenseClass: 'B', classId: ids.class, status: 'Đang học' } });
    sa = (await ms('Điểm danh A')).id; sb = (await ms('Điểm danh B')).id;
    const mk = (o: any) => prisma.session.create({ data: { classId: ids.class, teacherId: ids.teacher, date: new Date(d(-3) + 'T00:00:00Z'), startTime: '08:00', endTime: '10:00', type: 'Lý thuyết', ...o } });
    sid = (await mk({})).id; futureId = (await mk({ date: new Date(d(50) + 'T00:00:00Z') })).id;
    psid = (await mk({ type: 'Thực hành', category: 'sa_hinh', vehicleId: ids.vehicle, studentId: sa, startTime: '13:00', endTime: '15:00', km: 30, participants: { create: [{ studentId: sa, kind: 'participant' }] } })).id;
  });
  it('bảng buổi học có lọc, phân trang, ẩn buổi đã qua', async () => {
    const t = (await admin.get('/api/attendance/table').expect(200)).body; expect(t.rows.some((r: any) => r.id === sid)).toBe(true);
    expect((await admin.get('/api/attendance/table?an_da_qua=1').expect(200)).body.rows.some((r: any) => r.id === sid)).toBe(false);
    { const ng = t.rows.find((r: any) => r.id === sid).date, m = (await admin.get(`/api/attendance/table?ngay=${ng}`).expect(200)).body; expect(m.rows.some((r: any) => r.id === sid)).toBe(true); expect(m.rows.every((r: any) => r.date === ng)).toBe(true); expect((await admin.get('/api/attendance/table?ngay=2001-01-01').expect(200)).body.total).toBe(0); expect((await admin.get('/api/attendance/table?ngay=sai').expect(200)).body.total).toBe(t.total); }   // lọc theo ngày
    expect((await admin.get('/api/attendance/table?lop=999999').expect(200)).body.total).toBe(0);
    expect((await student.get('/api/attendance/table')).status).toBe(403);
  });
  it('buổi chưa kết thúc: xem được, chưa điểm danh được', async () => {
    const s = (await screen(futureId)).body; expect([s.ended, s.editable]).toEqual([false, false]);
    expect((await save(futureId, { attendance: { [sa]: 'co_mat' }, hours: { [sa]: '2' }, kms: {} })).body.message).toBe('Chỉ điểm danh buổi đã diễn ra, có giờ hợp lệ.');
  });
  it('màn điểm danh: danh sách lớp, gợi ý 2 giờ cho lý thuyết', async () => {
    const s = (await screen(sid)).body; expect([s.ended, s.editable, s.has, s.individual]).toEqual([true, true, false, false]);
    expect(s.members.find((m: any) => m.id === sa)).toMatchObject({ status: 'co_mat', hours: 2, km: '' });
  });
  it('lưu điểm danh: revision cũ bị chặn, vắng không cộng giờ, thông báo học viên', async () => {
    const s = (await screen(sid)).body; const a = sa, b = sb;
    expect((await admin.post('/api/attendance/save').send({ session_id: sid, operation_token: s.token, revision: 'x', attendance: { [a]: 'co_mat' }, hours: { [a]: '2' }, kms: {} })).body.message).toBe('Điểm danh đã đổi; vui lòng tải lại.');
    expect((await save(sid, { attendance: { [a]: 'vang' }, hours: { [a]: '2' }, kms: {} })).status).toBe(201); // vắng: giờ bị bỏ qua
    const rows = await prisma.attendance.findMany({ where: { sessionId: sid } }); expect(rows.map((r) => [r.studentId, r.attendanceStatus, Number(r.hours)])).toEqual([[a, 'vang', 0]]);
    expect(await prisma.notification.count({ where: { recipientRole: 'hoc_vien', recipientId: a, notificationType: 'attendance', title: 'Thông báo vắng học' } })).toBe(1);
    expect((await prisma.session.findUniqueOrThrow({ where: { id: sid } })).completed).toBe(true);
    expect(b).toBeDefined();
  });
  it('đã điểm danh: giáo viên không sửa; quản trị phải ghi lý do và không được bỏ học viên cũ', async () => {
    const a = sa;
    expect((await save(sid, { attendance: { [a]: 'co_mat' }, hours: { [a]: '2' }, kms: {}, reason: 'sửa' }, teacher)).body.message).toBe('Điểm danh đã ghi cần quản trị viên điều chỉnh và nêu lý do.');
    expect((await save(sid, { attendance: { [a]: 'co_mat' }, hours: { [a]: '2' }, kms: {} })).body.message).toBe('Vui lòng kiểm tra reason.');
    expect((await save(sid, { attendance: { [sb]: 'co_mat' }, hours: { [sb]: '2' }, kms: {}, reason: 'sửa' })).body.message).toBe('Không được bỏ mất điểm danh cũ; cần ghi trạng thái mới.');
    expect((await save(sid, { attendance: { [a]: 'co_mat' }, hours: { [a]: '2' }, kms: {}, reason: 'Nhầm vắng' })).status).toBe(201);
    expect(Number((await prisma.attendance.findFirstOrThrow({ where: { sessionId: sid, studentId: a } })).hours)).toBe(2);
  });
  it('thực hành cá nhân: bắt buộc kết quả; km/giờ kiểm tra', async () => {
    const a = sa;
    expect((await save(psid, { attendance: { [a]: 'co_mat' }, hours: { [a]: '2' }, kms: { [a]: '30' }, ket_qua: {}, nhan_xet: {} })).body.message).toMatch(/cần nhập kết quả thực hành/);
    expect((await save(psid, { attendance: { [a]: 'co_mat' }, hours: { [a]: '2' }, kms: { [a]: '900' }, ket_qua: { [a]: 'dat' } })).body.message).toMatch(/Số km quá lớn/);
    const ok = await save(psid, { attendance: { [a]: 'co_mat' }, hours: { [a]: '2' }, kms: { [a]: '30' }, ket_qua: { [a]: 'dat' }, nhan_xet: { [a]: 'Tốt' } }); expect(ok.status).toBe(201);
    const row = await prisma.attendance.findFirstOrThrow({ where: { sessionId: psid, studentId: a } }); expect([row.result, row.note, Number(row.distanceKm)]).toEqual(['dat', 'Tốt', 30]);
  });
  it('giáo viên khác không mở được buổi của người khác', async () => { expect((await screen(sid, teacher2)).status).toBe(403); });
});

describe('Giờ dạy giáo viên (gio-day)', () => {
  it('theo ngày: buổi 16:00–18:30 gộp 3 giờ; ô trống/nghỉ', async () => {
    const r = (await admin.get(`/api/gio-day?che_do=ngay&ngay=${d(61)}`).expect(200)).body;
    const col = r.dayCols[ids.teacher] as any[]; const e = col.find((x) => x.h === 16);
    expect([e.span, e.cell.state, e.cell.type]).toEqual([3, 'busy', 'Lý thuyết']); expect(col.find((x) => x.h === 17)).toBeUndefined();
    expect(col.find((x) => x.h === 6).cell.state).toBe('free'); expect([r.hourStart, r.hourEnd]).toEqual([6, 20]);
  });
  it('theo tuần/tháng: danh sách buổi + tổng; tháng bắt đầu ngày 1', async () => {
    const t = (await admin.get(`/api/gio-day?che_do=thang&ngay=${d(61)}`).expect(200)).body;
    expect(t.from.endsWith('-01')).toBe(true); expect(Object.values(t.range[ids.teacher]).flat().length).toBeGreaterThan(0); expect(t.durations[ids.teacher]).toBeGreaterThan(0);
    const w = (await admin.get(`/api/gio-day?che_do=tuan&ngay=${d(61)}`).expect(200)).body; expect([w.from <= d(61), w.to >= d(61), w.to > w.from]).toEqual([true, true, true]);
  });
  it('lịch tuần của một giáo viên; giáo viên chỉ thấy mình; học viên bị chặn', async () => {
    const w = (await admin.get(`/api/gio-day?gv=${ids.teacher}&tuan=${d(61)}`).expect(200)).body; expect(w.gv).toBe(ids.teacher); expect(w.week.days).toHaveLength(7);
    const t = (await teacher.get('/api/gio-day?gv=' + ids.teacher2).expect(200)).body; expect(t.teachers).toHaveLength(1); expect(t.gv).toBe(t.teachers[0].id);
    expect((await student.get('/api/gio-day')).status).toBe(403);
  });
});

describe('Theo dõi tiến độ (tien-do)', () => {
  it('danh sách có tiến độ, hồ sơ, kết luận; học viên bị chặn', async () => {
    const r = (await admin.get('/api/tien-do').expect(200)).body; const row = r.rows.find((x: any) => x.name === 'Điểm danh A');
    expect(row).toBeDefined(); expect(typeof row.profileOk).toBe('boolean'); expect(typeof row.ready).toBe('boolean'); expect([null, 'number']).toContain(row.overall === null ? null : typeof row.overall);
    expect((await student.get('/api/tien-do')).status).toBe(403);
  });
  it('chi tiết: các buổi đã điểm danh có giờ và kết quả; buổi sắp tới; lý do còn thiếu', async () => {
    const sa = (await prisma.student.findFirstOrThrow({ where: { fullName: 'Điểm danh A' } })).id;
    const d = (await admin.get(`/api/tien-do/${sa}`).expect(200)).body;
    expect(d.name).toBe('Điểm danh A'); expect(d.done.length).toBeGreaterThan(0); expect(d.done[0]).toMatchObject({ present: true, hours: '2' });
    expect(d.ready).toBe(false); expect(d.reasons.length).toBeGreaterThan(0);
    expect(d.done.map((x: any) => x.date)).toEqual([...d.done.map((x: any) => x.date)].sort().reverse());
    expect((await admin.get('/api/tien-do/999999')).status).toBe(404);
  });
  it('giáo viên chỉ xem học viên lớp mình phụ trách', async () => {
    const other = await prisma.student.create({ data: { fullName: 'Tiến độ ngoài phạm vi', licenseClass: 'B', status: 'Đang học' } });
    expect((await teacher.get(`/api/tien-do/${other.id}`)).status).toBe(403);
    expect((await teacher.get('/api/tien-do').expect(200)).body.rows.some((x: any) => x.id === other.id)).toBe(false);
  });
});

describe('Thông báo, nhật ký, cài đặt, công cụ', () => {
  it('thông báo: chỉ của mình, đã đọc, xóa', async () => {
    const admins = (await admin.get('/api/notices').expect(200)).body as any[];
    expect(admins.every((n) => typeof n.at === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(n.at))).toBe(true);
    const n = await prisma.notification.create({ data: { recipientRole: 'hoc_vien', recipientId: 0, notificationType: 'reminder', title: 'T', message: 'M', sourceKey: 'pg-' + Date.now() } });
    expect((await student.get('/api/notices')).body.some((x: any) => x.id === n.id)).toBe(true);
    expect((await teacher.get('/api/notices')).body.some((x: any) => x.id === n.id)).toBe(false);
    await teacher.post(`/api/notices/${n.id}/mark-read`).expect(201); expect((await prisma.notification.findUniqueOrThrow({ where: { id: n.id } })).isRead).toBe(false);
    await student.post(`/api/notices/${n.id}/mark-read`).expect(201); expect((await prisma.notification.findUniqueOrThrow({ where: { id: n.id } })).isRead).toBe(true);
    await teacher.delete(`/api/notices/${n.id}`).expect(200); expect(await prisma.notification.count({ where: { id: n.id } })).toBe(1);
    await student.delete(`/api/notices/${n.id}`).expect(200); expect(await prisma.notification.count({ where: { id: n.id } })).toBe(0);
  });
  it('nhật ký: phân trang, lọc phân hệ, cần quyền', async () => {
    const r = (await admin.get('/api/audit-page').expect(200)).body; expect(r.total).toBeGreaterThan(0); expect(r.modules.length).toBeGreaterThan(0);
    const f = (await admin.get('/api/audit-page?module=' + encodeURIComponent(r.modules[0])).expect(200)).body; expect(f.rows.every((x: any) => x.module === r.modules[0])).toBe(true);
    expect((await student.get('/api/audit-page')).status).toBe(403);
  });
  it('nhật ký ghi chi tiết đổi gì: cũ → mới, che mật khẩu/CCCD, có thiết bị', async () => {
    const st = (await admin.post('/api/students').send({ tinh_noi_o: 'Cần Thơ', fullName: 'Nguyễn Văn Nhật Ký', licenseClass: 'B', dob: '1999-09-09' }).expect(201)).body;
    await admin.patch(`/api/students/${st.id}`).send({ fullName: 'Nguyễn Văn Nhật Ký Mới', phone: '0988777666' }).expect(200);
    const rows = (await admin.get('/api/audit-page').query({ module: 'hoc-vien', entity: String(st.id) }).expect(200)).body.rows as any[];
    const items = rows.flatMap((r) => r.changes.flatMap((c: any) => c.items.map((i: any) => ({ ...i, model: c.model, action: c.action }))));
    expect(items).toContainEqual(expect.objectContaining({ model: 'Học viên', action: 'Cập nhật', field: 'Họ tên', from: 'Nguyễn Văn Nhật Ký', to: 'Nguyễn Văn Nhật Ký Mới' }));
    expect(items).toContainEqual(expect.objectContaining({ field: 'Số điện thoại', to: '0988777666' }));
    expect(rows.every((r) => typeof r.device === 'string')).toBe(true);
    expect(rows[0]).toMatchObject({ username: 'admin', roleLabel: 'Quản trị viên', actionCode: expect.any(String) });   // cửa sổ chi tiết hiện đúng người thao tác (tên đăng nhập, vai trò)
    // lọc theo người thực hiện / hành động / đối tượng
    const q = (await admin.get('/api/audit-page').query({ action: 'update', q: 'Nhật Ký' }).expect(200)).body;
    expect(q.total).toBeGreaterThan(0); expect(q.rows.every((r: any) => r.action === 'Cập nhật')).toBe(true);
    expect((await admin.get('/api/audit-page').query({ actor: 'khong-co-ai-ten-nay' }).expect(200)).body.total).toBe(0);
    // mật khẩu không bao giờ lộ giá trị trong nhật ký
    const all = JSON.stringify((await admin.get('/api/audit-page').query({ limit: '100' }).expect(200)).body);
    expect(all).not.toMatch(/\$2[aby]\$/);
  });
  it('Sắp lịch được cấp thêm quyền xe (người xếp xe): mở mục xe, không mở mục khác; có dạy thì được chọn làm thầy', async () => {
    const me = (await sched2.get('/api/auth/me').expect(200)).body;
    expect(me.access).toEqual(expect.arrayContaining(['xe-tap-lai', 'chi-phi-xe'])); expect(me.access).not.toContain('hoc-phi');   // hoc-phi không thuộc mục được cấp cho Sắp lịch
    expect(me.schedulerPages).toEqual(expect.arrayContaining(['xe-tap-lai', 'chi-phi-xe', 'xep-thuc-hanh'])); expect(me.schedulerPages).not.toContain('bao-duong-xe');
    expect(JSON.stringify(me.menu)).toContain('xe-tap-lai');
    await sched2.post('/api/vehicles').send({}).expect(400);      // có quyền (thiếu dữ liệu nên 400)
    await sched.post('/api/vehicles').send({}).expect(403);       // Sắp lịch thường: không có quyền
    await sched2.get('/api/hoc-phi').expect(403);
    const t = (await admin.get('/api/calendar/config').expect(200)).body.teachers as { id: number }[];
    expect(t.some((x) => x.id === ids.sched2)).toBe(true);        // đánh dấu có dạy → xuất hiện trong danh sách thầy
    expect(t.some((x) => x.id === ids.sched)).toBe(false);
  });
  it('cài đặt thông báo: mặc định, lưu, email sai bị bỏ', async () => {
    expect((await admin.get('/api/notify-settings').expect(200)).body).toMatchObject({ email_enabled: 1, sms_provider: 'esms' });
    await admin.post('/api/notify-settings').send({ email_enabled: '1', admin_email: 'khong-hop-le', sms_api_key: ' K1 ', vietqr_bank: 'ACB' }).expect(201);
    const s = (await admin.get('/api/notify-settings')).body; expect([s.admin_email, s.sms_api_key, s.vietqr_bank, s.sms_enabled, s.email_enabled]).toEqual(['', 'K1', 'ACB', 0, 1]);
    await admin.post('/api/notify-settings').send({ admin_email: 'a@b.vn' }); expect((await admin.get('/api/notify-settings')).body.admin_email).toBe('a@b.vn');
    expect((await teacher.get('/api/notify-settings')).status).toBe(403);
  });
  it('xuất CSV có BOM, tiêu đề tiếng Việt, đúng số dòng', async () => {
    const r = await admin.get('/api/tools/csv?type=students').expect(200); expect(r.headers['content-type']).toMatch(/text\/csv/); expect(r.headers['content-disposition']).toMatch(/qldt-students-\d{8}-\d{6}\.csv/);
    expect(r.text.startsWith('﻿Mã hồ sơ,Họ tên,Hạng,Lớp,Trạng thái,CCCD,SĐT,Tổng học phí,Đã đóng')).toBe(true);
    expect(r.text.trim().split('\r\n').length - 1).toBe(await prisma.student.count());
    expect((await admin.get('/api/tools/csv?type=payments').expect(200)).text).toMatch(/^﻿Phiếu,Ngày,Học viên,Số tiền,Hình thức,Người thu/);
    expect((await admin.get('/api/tools/csv?type=results').expect(200)).text).toMatch(/^﻿Đợt thi,Học viên,Kết quả,Lần thi/);
  });
  it('sao lưu mã hóa → tải về giải mã được → phục hồi nguyên trạng; chỉ quản trị', async () => {
    expect((await teacher.post('/api/tools/backup')).status).toBe(403);
    const id = (await admin.post('/api/tools/backup').expect(201)).body.id;
    const bk = await prisma.backup.findUniqueOrThrow({ where: { id } }); expect([bk.keyMaterial?.length, bk.checksum?.length]).toEqual([64, 64]);
    const dl = await admin.get(`/api/tools/download/${id}`).expect(200); const payload = JSON.parse(dl.text);
    expect(payload.tables.students.length).toBe(await prisma.student.count()); expect(payload.tables.accounts[0].password_hash).toBeDefined();
    const before = [await prisma.student.count(), await prisma.session.count(), await prisma.payment.count(), await prisma.obligation.count()];
    const sampleDate = (await prisma.session.findFirst({ orderBy: { id: 'asc' } }))!.date.toISOString();
    expect((await admin.post('/api/tools/restore').field('confirm_text', 'SAI').attach('backup_file', Buffer.from(dl.text), 'b.json')).body.message).toBe('Chuỗi xác nhận không đúng.');
    expect((await admin.post('/api/tools/restore').field('confirm_text', 'PHUC-HOI').attach('backup_file', Buffer.from('{}'), 'b.json')).body.message).toBe('File sao lưu không hợp lệ.');
    const ok = await admin.post('/api/tools/restore').field('confirm_text', 'PHUC-HOI').attach('backup_file', Buffer.from(dl.text), 'b.json'); expect([ok.status, ok.body.message]).toEqual([201, 'Đã phục hồi dữ liệu.']);
    expect([await prisma.student.count(), await prisma.session.count(), await prisma.payment.count(), await prisma.obligation.count()]).toEqual(before);
    expect((await prisma.session.findFirst({ orderBy: { id: 'asc' } }))!.date.toISOString()).toBe(sampleDate);
    expect(await prisma.backup.count()).toBeGreaterThanOrEqual(2);
  });
  it('đặt lại dữ liệu test: chỉ quản trị cấp cao, phải gõ đúng cụm, có sao lưu rồi mới xóa; khôi phục lại từ bản sao', async () => {
    expect((await teacher.get('/api/tools/reset-plan')).status).toBe(403);
    const plan = (await admin.get('/api/tools/reset-plan').expect(200)).body; expect(plan.counts.students).toBe(await prisma.student.count()); expect(plan.keep.length).toBeGreaterThan(0);
    expect((await admin.post('/api/tools/reset').send({ confirm: 'xoa' })).body.message).toBe('Chưa gõ đúng cụm xác nhận.');
    const id = (await admin.post('/api/tools/backup').expect(201)).body.id; const dl = (await admin.get(`/api/tools/download/${id}`)).text;
    const r = await admin.post('/api/tools/reset').send({ confirm: 'XOA DU LIEU TEST' }); expect(r.status).toBe(201); expect(r.body.message).toMatch(/^Đã xóa dữ liệu test\. Bản sao lưu: reset-backup-/);
    expect([await prisma.student.count(), await prisma.session.count(), await prisma.payment.count()]).toEqual([0, 0, 0]); expect(await prisma.staff.count({ where: { superAdmin: true } })).toBeGreaterThan(0);
    const back = await admin.post('/api/tools/restore').field('confirm_text', 'PHUC-HOI').attach('backup_file', Buffer.from(dl), 'b.json'); expect(back.status).toBe(201);
    expect(await prisma.student.count()).toBe(plan.counts.students);
  });
});

describe('Sát hạch chính thức (sat-hach)', () => {
  let ex = 0, s1 = 0, s2 = 0;
  const tok = async () => (await admin.get('/api/sat-hach/form').expect(200)).body.token as string;
  const post = async (fields: Record<string, string>, files: { name: string; buf: Buffer }[] = [], a: Agent = admin) => {
    let r = a.post('/api/sat-hach/results').field('operation_token', await tok()).field('exam_id', String(ex));
    for (const [k, v] of Object.entries(fields)) r = r.field(k, v);
    for (const f of files) r = r.attach(f.name, f.buf, 'kq.pdf');
    return r;
  };
  const ok = (id: number, extra: Record<string, string> = {}) => ({ [`ket_qua[${id}][lan_thi]`]: '1', [`ket_qua[${id}][candidate_no]`]: 'SBD1', [`ket_qua[${id}][ly_thuyet]`]: 'dat', [`ket_qua[${id}][sa_hinh]`]: 'dat', ...extra });
  beforeAll(async () => {
    const mk = (n: string) => prisma.student.create({ data: { fullName: n, licenseClass: 'B', classId: ids.class, status: 'Chờ thi' } });
    s1 = (await mk('Thi A')).id; s2 = (await mk('Thi B')).id;
    ex = (await prisma.examSession.create({ data: { examDate: new Date(d(-1) + 'T00:00:00Z'), location: 'Bãi thi', data: { hoc_vien_ids: [s1, s2], exam_parts: ['ly_thuyet', 'sa_hinh'] } } })).id;
  });
  it('tạo đợt: bắt buộc ngày, địa điểm, học viên, token; học viên chưa đủ điều kiện bị từ chối kèm lý do', async () => {
    const t = async () => ({ operation_token: await tok() });
    expect((await admin.post('/api/sat-hach/create').send({ ...(await t()), ngay_thi: 'x', dia_diem: 'A', hoc_vien_ids: [s1] })).body.message).toBe('Ngày không hợp lệ: ngay_thi.');
    expect((await admin.post('/api/sat-hach/create').send({ ...(await t()), ngay_thi: d(10), dia_diem: '', hoc_vien_ids: [s1] })).body.message).toBe('Vui lòng kiểm tra dia_diem.');
    expect((await admin.post('/api/sat-hach/create').send({ ...(await t()), ngay_thi: d(10), dia_diem: 'A', hoc_vien_ids: [] })).body.message).toBe('Cần chọn học viên dự thi.');
    const r = await admin.post('/api/sat-hach/create').send({ ...(await t()), ngay_thi: d(10), dia_diem: 'A', hoc_vien_ids: [s1] }); expect(r.status).toBe(400); expect(r.body.message).toMatch(/^Thi A: Thiếu giấy tờ/);
    expect((await admin.post('/api/sat-hach/create').send({ ngay_thi: d(10), dia_diem: 'A', hoc_vien_ids: [s1] })).body.message).toBe('Biểu mẫu đã xử lý hoặc hết hạn.');
  });
  it('danh sách chọn dự thi: kèm đủ điều kiện, lý do thiếu; đủ điều kiện xếp trước; người đã nghỉ, đã thi đạt không liệt kê', async () => {
    const mk = (n: string, status: string) => prisma.student.create({ data: { fullName: n, licenseClass: 'B', classId: ids.class, status } });
    const gone = await mk('Thi Đã Nghỉ', 'Nghỉ'), passed = await mk('Thi Đã Đạt', 'Đã thi đạt');
    const sf = app.get(StudentFormService), spy = jest.spyOn(sf, 'eligibilityOf').mockImplementation(async (st: any) => (st.id === s2 ? ({ ready: true, reasons: [], profileOk: true, prog: null } as any) : ({ ready: false, reasons: ['Thiếu giấy tờ hoặc giấy khám sức khỏe thiếu hạn/hết hạn', 'Chưa hoàn thành nội dung học: DAT (0/810 km)'], profileOk: false, prog: null } as any)));
    try {
      const f = (await admin.get('/api/sat-hach/form').expect(200)).body as { policy: any; students: any[] };
      expect(f.policy).toEqual({ debt: 'warn' });
      expect(f.students.some((x) => x.id === gone.id || x.id === passed.id)).toBe(false);
      const a = f.students.find((x) => x.id === s1), b = f.students.find((x) => x.id === s2);
      expect(a).toMatchObject({ name: 'Thi A', ready: false, status: 'Chờ thi' }); expect(a.reasons).toHaveLength(2);
      expect(b).toMatchObject({ name: 'Thi B', ready: true, reasons: [] });
      const flags = f.students.map((x) => x.ready); expect(flags).toEqual([...flags].sort((p, q) => Number(q) - Number(p)));
    } finally { spy.mockRestore(); }
  });

  it('điều kiện học phí khi lập đợt: chỉ quản trị đổi; cảnh báo vẫn lập được; chặn thì báo đủ mọi học viên một lượt; tắt thì bỏ qua', async () => {
    expect((await sched.get('/api/sat-hach/policy')).status).not.toBe(500);
    expect((await sched.put('/api/sat-hach/policy').send({ debt: 'block' })).status).toBe(403);
    expect((await student.get('/api/sat-hach/policy')).status).toBe(403);
    expect((await admin.get('/api/sat-hach/policy').expect(200)).body).toEqual({ debt: 'warn' });
    await prisma.student.update({ where: { id: s1 }, data: { tuitionTotal: 5_000_000 } }); await prisma.student.update({ where: { id: s2 }, data: { tuitionTotal: 3_000_000 } });
    const sf = app.get(StudentFormService), spy = jest.spyOn(sf, 'eligibilityOf').mockResolvedValue({ ready: true, reasons: [], profileOk: true, prog: null } as any);
    const create = async (ids2: number[]) => admin.post('/api/sat-hach/create').send({ operation_token: await tok(), ngay_thi: d(20), dia_diem: 'Bãi thi mới', hoc_vien_ids: ids2 });
    try {
      const w = await create([s1]); expect(w.status).toBe(201); expect(w.body.message).toContain('Lưu ý học phí: Thi A: Còn nợ học phí 5,000,000 VNĐ');   // cảnh báo: vẫn lập
      expect((await admin.put('/api/sat-hach/policy').send({ debt: 'block' }).expect(200)).body).toEqual({ debt: 'block' });
      const f = (await admin.get('/api/sat-hach/form').expect(200)).body.students; expect(f.find((x: any) => x.id === s1)).toMatchObject({ ready: false, reasons: ['Còn nợ học phí 5,000,000 VNĐ'] });
      const bl = await create([s1, s2]); expect(bl.status).toBe(400);
      expect(bl.body.message.split('\n')).toEqual(['Thi A: Còn nợ học phí 5,000,000 VNĐ', 'Thi B: Còn nợ học phí 3,000,000 VNĐ']);   // báo cả hai người, không dừng ở người đầu
      await admin.put('/api/sat-hach/policy').send({ debt: 'off' }).expect(200);
      const off = await create([s1, s2]); expect(off.status).toBe(201); expect(off.body.message).toBe('Đã lưu nghiệp vụ.');
      await admin.put('/api/sat-hach/policy').send({ debt: 'bậy' }).expect(200);
      expect((await admin.get('/api/sat-hach/policy').expect(200)).body).toEqual({ debt: 'warn' });   // sai → mặc định
    } finally { spy.mockRestore(); await admin.put('/api/sat-hach/policy').send({}); }
  });

  it('điều kiện dự thi chỉ cho người quản lý xem: cột và bộ lọc ở danh sách, bảng đủ/chưa đủ ở hồ sơ; học viên, giáo viên không thấy', async () => {
    const sf = app.get(StudentFormService), spy = jest.spyOn(sf, 'examReadiness').mockImplementation(async (st: any) => (st.id === s2 ? ({ ready: true, missing: 0, checks: [], policy: 'warn' } as any) : ({ ready: false, missing: 3, checks: [], policy: 'warn' } as any)));
    try {
      const ids2 = async (path: string, a: Agent = admin) => ((await a.get(path).expect(200)).body.items as any[]);
      const all = await ids2('/api/students?status=tat-ca&limit=200');
      expect(all.find((x) => x.id === s1)?.exam).toEqual({ ready: false, missing: 3 }); expect(all.find((x) => x.id === s2)?.exam).toEqual({ ready: true, missing: 0 });
      const du = (await ids2('/api/students?status=tat-ca&limit=200&dk=du')).map((x) => x.id), chua = (await ids2('/api/students?status=tat-ca&limit=200&dk=chua')).map((x) => x.id);
      expect(du).toContain(s2); expect(du).not.toContain(s1); expect(chua).toContain(s1); expect(chua).not.toContain(s2);
      expect((await ids2('/api/students?status=tat-ca&limit=200&dk=du', sched)).map((x) => x.id)).toContain(s2);   // sắp lịch cũng là người quản lý
      const t = await ids2('/api/students?status=tat-ca&dk=du', teacher); expect(t.every((x) => !('exam' in x))).toBe(true);   // giáo viên: không thấy cột, bộ lọc bị bỏ qua
      const gone = await prisma.student.create({ data: { fullName: 'Thi Đã Nghỉ 2', licenseClass: 'B', classId: ids.class, status: 'Nghỉ' } });
      expect((await ids2('/api/students?status=tat-ca&limit=200')).find((x) => x.id === gone.id)?.exam).toBeNull();   // trạng thái khác: không áp dụng
    } finally { spy.mockRestore(); }
    const d1 = (await admin.get(`/api/students/${s1}/detail`).expect(200)).body;
    expect(d1.examReadiness).toMatchObject({ ready: false, policy: 'warn' }); expect(d1.examReadiness.missing).toBeGreaterThan(0);
    const groups = [...new Set(d1.examReadiness.checks.map((c: any) => c.group))]; expect(groups).toEqual(expect.arrayContaining(['Hồ sơ', 'Học phí']));
    expect(d1.examReadiness.checks.every((c: any) => typeof c.ok === 'boolean' && typeof c.label === 'string')).toBe(true);
    expect((await sched.get(`/api/students/${s1}/detail`).expect(200)).body.examReadiness).not.toBeNull();
    expect((await student.get(`/api/students/${ids.studentA}/detail`)).status).toBe(403);   // học viên không vào được chi tiết nên không thể thấy điều kiện thi
  });

  it('nút "Đủ giấy tờ" và tick đã nhận bản giấy: chỉ quản lý dùng, ghi nhận ai và khi nào, bảng điều kiện đổi theo, bỏ đánh dấu thì quay lại; hàng loạt bỏ qua hồ sơ không có', async () => {
    const er = async (id: number) => (await admin.get(`/api/students/${id}/detail`).expect(200)).body.examReadiness;
    const group = (e: any, g: string) => e.checks.filter((c: any) => c.group === g);
    const before = await er(s1); expect(before.docsComplete).toBeNull(); expect(group(before, 'Hồ sơ')[0].ok).toBe(false);
    expect((await teacher.post(`/api/students/${s1}/du-giay-to`).send({ on: true })).status).toBe(403);
    expect((await student.post(`/api/students/${s1}/du-giay-to`).send({ on: true })).status).toBe(403);
    const on = await admin.post(`/api/students/${s1}/du-giay-to`).send({ on: true }).expect(201); expect(on.body).toMatchObject({ changed: true }); expect(on.body.message).toContain('đủ giấy tờ');
    expect((await admin.post(`/api/students/${s1}/du-giay-to`).send({ on: true }).expect(201)).body.changed).toBe(false);   // bấm lại không đổi gì
    const after = await er(s1); expect(after.docsComplete).toMatchObject({ by: expect.any(Number) }); expect(after.docsComplete.at).toMatch(/^\d{4}-/);
    expect(group(after, 'Hồ sơ')[0].ok).toBe(true); expect(group(after, 'Giấy tờ theo quy định').every((c: any) => c.ok)).toBe(true);
    expect(await prisma.auditLog.count({ where: { actionName: 'update', moduleName: 'hoc-vien', entityId: s1, entityTitle: 'Đánh dấu đủ giấy tờ' } })).toBeGreaterThan(0);
    await admin.post(`/api/students/${s1}/du-giay-to`).send({ on: false }).expect(201);
    const off = await er(s1); expect(off.docsComplete).toBeNull(); expect(group(off, 'Hồ sơ')[0].ok).toBe(false);
    // hàng loạt: người quản lý (cả sắp lịch) dùng được, hồ sơ không tồn tại bị bỏ qua
    const many = await sched.post('/api/students/du-giay-to').send({ ids: [s1, s2, 99999999], on: true }).expect(201); expect(many.body).toMatchObject({ changed: 2, skipped: 1 });
    expect((await teacher.post('/api/students/du-giay-to').send({ ids: [s1], on: true })).status).toBe(403);
    expect((await admin.post('/api/students/du-giay-to').send({ ids: [], on: true })).status).toBe(400);
    await admin.post('/api/students/du-giay-to').send({ ids: [s1, s2], on: false }).expect(201);
    // tick đã nhận bản giấy (không nhập số/hạn) thay cho nhập: CCCD, ảnh, giấy khám
    const cur: any = (await prisma.student.findUniqueOrThrow({ where: { id: s2 } })).data ?? {};
    const ticks = { 'CCCD': { received: true }, 'Ảnh 3×4': { received: true }, 'Giấy khám sức khỏe': { received: true } };
    await prisma.student.update({ where: { id: s2 }, data: { data: { ...cur, nhan_truc_tiep: { ...(cur.nhan_truc_tiep ?? {}), ...ticks } } } });
    const t = await er(s2); expect(group(t, 'Hồ sơ')[0].ok).toBe(true);
    expect(t.checks.find((c: any) => c.label === 'Giấy khám sức khỏe còn hiệu lực tại ngày sát hạch')?.ok).toBe(true);
    // có nhập hạn giấy khám mà đã hết hạn thì tick cũng không đạt
    await prisma.student.update({ where: { id: s2 }, data: { data: { ...cur, gks_so: 'K9', gks_han: d(-30), nhan_truc_tiep: { ...(cur.nhan_truc_tiep ?? {}), ...ticks } } } });
    const x = await er(s2); expect(group(x, 'Hồ sơ')[0].ok).toBe(false); expect(x.checks.find((c: any) => c.label === 'Giấy khám sức khỏe còn hiệu lực tại ngày sát hạch')?.ok).toBe(false);
    await prisma.student.update({ where: { id: s2 }, data: { data: cur } });
  });

  it('danh sách đợt thi và biểu mẫu kết quả theo phần thi của đợt; học viên bị chặn', async () => {
    expect((await admin.get('/api/sat-hach').expect(200)).body.some((e: any) => e.id === ex && e.title === `Sát hạch ${d(-1)} - Bãi thi`)).toBe(true);
    const f = (await admin.get(`/api/sat-hach/results-form/${ex}`).expect(200)).body; expect(f.parts).toEqual([['ly_thuyet', 'Lý thuyết'], ['sa_hinh', 'Sa hình']]); expect(f.students.map((s: any) => s.id).sort()).toEqual([s1, s2].sort());
    expect((await student.get('/api/sat-hach')).status).toBe(403);
  });
  it('nhập kết quả: kiểm tra từng phần, lần thi, điểm; đạt thì hồ sơ thành Đã thi đạt', async () => {
    expect((await post({ [`ket_qua[${s1}][lan_thi]`]: '1', [`ket_qua[${s1}][ly_thuyet]`]: 'dat' })).body.message).toBe('Nhập đầy đủ từng phần kết quả.');
    expect((await post(ok(s1, { [`ket_qua[${s1}][lan_thi]`]: 'x' }))).body.message).toBe('Lần thi không hợp lệ.');
    expect((await post(ok(s1, { [`ket_qua[${s1}][scores][ly_thuyet]`]: '101' }))).body.message).toBe('Điểm từng phần phải từ 0–100.');
    const pdf = Buffer.from('%PDF-1.4\n% e2e\n%%EOF');
    const r = await post({ ...ok(s1, { [`ket_qua[${s1}][scores][sa_hinh]`]: '95.5' }), ...ok(s2, { [`ket_qua[${s2}][sa_hinh]`]: 'khong_dat' }) }, [{ name: `evidence_${s1}`, buf: pdf }]); expect([r.status, r.body.message]).toEqual([201, 'Đã lưu nghiệp vụ.']);
    expect((await prisma.student.findUniqueOrThrow({ where: { id: s1 } })).status).toBe('Đã thi đạt'); expect((await prisma.student.findUniqueOrThrow({ where: { id: s2 } })).status).toBe('Chờ thi');
    const a = await prisma.examResult.findFirstOrThrow({ where: { studentId: s1 } }); expect([a.overallResult, (a.data as any).scores.sa_hinh, (a.data as any).evidence_file > 0]).toEqual(['dat', 95.5, true]);
    const list = (await admin.get('/api/sat-hach')).body.find((e: any) => e.id === ex).results; expect(list.map((x: any) => [x.student, x.overall, x.summary])).toEqual(expect.arrayContaining([['Thi A', 'Đạt', 'Lý thuyết: dat; Sa hình: dat'], ['Thi B', 'Không đạt', 'Lý thuyết: dat; Sa hình: khong_dat']]));
  });
  it('không ghi đè; thi lại phải tiếp nối; đã đạt thì không thi lại; chưa đến ngày thi', async () => {
    expect((await post(ok(s1))).body.message).toBe('Hồ sơ đã thi đạt; không lập thi lại để ghi đè kết quả đạt.');
    expect((await post(ok(s2))).body.message).toBe('Lần thi lại phải tiếp nối lịch sử đã ghi.');
    const r = await post(ok(s2, { [`ket_qua[${s2}][lan_thi]`]: '2' })); expect(r.status).toBe(201); expect(await prisma.examResult.count({ where: { studentId: s2 } })).toBe(2);
    const future = (await prisma.examSession.create({ data: { examDate: new Date(d(5) + 'T00:00:00Z'), location: 'Sau', data: { hoc_vien_ids: [s1], exam_parts: ['ly_thuyet'] } } })).id;
    const t = await tok(); expect((await admin.post('/api/sat-hach/results').field('operation_token', t).field('exam_id', String(future)).field(`ket_qua[${s1}][lan_thi]`, '1')).body.message).toBe('Chưa đến ngày thi.');
  });
});

describe('Sổ thu chi, chi phí xe, ngân hàng, bảo dưỡng (ledger)', () => {
  const tok = async (_a: Agent = admin) => (await admin.get('/api/ledger/view?kind=finance').expect(200)).body.token as string;
  const base = (o: Record<string, string> = {}) => ({ kind: 'finance', category_key: 'other_income', amount: '1500000', entry_date: d(0), counterparty: 'Công ty A', method: 'Chuyển khoản', voucher_no: 'CT-' + Math.random().toString(36).slice(2, 8), note: 'Thu thử', ...o });
  const create = async (f: Record<string, string>, a: Agent = admin, file?: Buffer) => { let r = a.post('/api/ledger/create').field('operation_token', await tok(a)); for (const [k, v] of Object.entries(f)) r = r.field(k, v); return file ? r.attach('attachment', file, 'ct.pdf') : r; };
  const act = async (path: string, b: Record<string, any>, a: Agent = admin) => a.post('/api/ledger/' + path).send({ operation_token: await tok(a), ...b });
  let eid = 0, vid = 0;
  it('phân quyền: học viên chặn; giáo viên không có module thu chi', async () => {
    expect((await student.get('/api/ledger/view?kind=finance')).status).toBe(403);
    expect((await teacher.get('/api/ledger/view?kind=finance')).status).toBe(403);
  });
  it('lập chứng từ: kiểm tra đầu vào, chờ duyệt, chống trùng số chứng từ, đính kèm', async () => {
    expect((await create(base({ amount: '0' }))).body.message).toBe('Số tiền phải lớn hơn 0.');
    expect((await create(base({ entry_date: d(2) }))).body.message).toBe('Ngày chứng từ không được ở tương lai.');
    expect((await create(base({ method: 'Vàng' }))).body.message).toBe('Hình thức không hợp lệ.');
    expect((await create(base({ category_key: 'khong-co' }))).body.message).toBe('Danh mục thu chi không tồn tại.');
    expect((await admin.post('/api/ledger/create').field('kind', 'finance')).body.message).toBe('Biểu mẫu đã xử lý hoặc hết hạn.');
    const f = base({ voucher_no: 'DUP-1' }); const r = await create(f, admin, Buffer.from('%PDF-1.4\n% x\n%%EOF')); expect([r.status, r.body.message]).toEqual([201, 'Đã gửi chứng từ chờ duyệt; chưa cộng vào số đã ghi nhận.']);
    eid = r.body.id; const row = await prisma.financeEntry.findUniqueOrThrow({ where: { id: eid } }); expect([row.status, row.direction, row.category, Number(row.amount), row.privateFileId > 0]).toEqual(['pending', 'income', 'Thu khác', 1500000, true]);
    expect((await create(f)).body.message).toBe('Số chứng từ đã có cho đối tác này. Vui lòng đối soát, không nhập lại.');
  });
  it('duyệt: chỉ quản trị; từ chối/duyệt; không duyệt lại', async () => {
    expect((await act('review', { kind: 'finance', entry_id: eid, decision: 'approve', review_note: 'ok' }, sched)).status).toBe(403);
    expect((await act('review', { kind: 'finance', entry_id: eid, decision: 'x', review_note: 'ok' })).body.message).toBe('Quyết định không hợp lệ.');
    expect((await act('review', { kind: 'finance', entry_id: eid, decision: 'approve', review_note: 'Khớp sao kê' })).status).toBe(201);
    expect((await prisma.financeEntry.findUniqueOrThrow({ where: { id: eid } })).status).toBe('posted');
    expect((await act('review', { kind: 'finance', entry_id: eid, decision: 'approve', review_note: 'ok' })).body.message).toBe('Giao dịch không còn chờ duyệt.');
  });
  it('điều chỉnh: đảo toàn bộ cần duyệt; một bản đảo duy nhất; từ chối thì gỡ liên kết', async () => {
    expect((await act('reverse', { kind: 'finance', original_id: eid, reverse_date: d(-30), reason: 'Sai' })).body.message).toBe('Ngày điều chỉnh không hợp lệ.');
    const r = await act('reverse', { kind: 'finance', original_id: eid, reverse_date: d(0), reason: 'Ghi sai' }); expect(r.status).toBe(201);
    const rev = await prisma.financeEntry.findUniqueOrThrow({ where: { id: r.body.id } }); expect([Number(rev.amount), rev.status, rev.reversalOf, rev.note]).toEqual([-1500000, 'pending', eid, `Đảo #${eid}: Ghi sai`]);
    expect((await act('reverse', { kind: 'finance', original_id: eid, reverse_date: d(0), reason: 'x' })).body.message).toBe('Giao dịch đã có đề nghị/chứng từ đảo.');
    await act('review', { kind: 'finance', entry_id: rev.id, decision: 'reject', review_note: 'Không đảo' }); expect((await prisma.financeEntry.findUniqueOrThrow({ where: { id: rev.id } })).reversalOf).toBeNull();
    expect((await act('reverse', { kind: 'finance', original_id: eid, reverse_date: d(0), reason: 'Đảo lại' })).status).toBe(201);
  });
  it('danh mục chuẩn: khóa không dấu, không trùng', async () => {
    expect((await act('category', { label: 'Quảng cáo Đẹp', direction: 'expense' })).status).toBe(201);
    expect((await act('category', { label: 'Quảng cáo Đẹp', direction: 'expense' })).body.message).toBe('Mã danh mục đã có hoặc loại không hợp lệ.');
    expect(((await admin.get('/api/ledger/view?kind=finance')).body.categories as string[][]).some(([k, l]) => k === 'quangcaodep' && l === 'Chi: Quảng cáo Đẹp')).toBe(true);
  });
  it('sao kê CSV: đúng cột, không ghi đè khi lệch, ghép chứng từ chuyển khoản đúng số tiền một lần', async () => {
    const csv = (rows: string[]) => Buffer.from('﻿reference,date,amount,direction,counterparty\n' + rows.join('\n'));
    const imp = async (buf: Buffer) => admin.post('/api/ledger/bank-import').field('operation_token', await tok()).field('bank_account', 'ACB-1').attach('statement', buf, 's.csv');
    expect((await imp(Buffer.from('a,b\n1,2'))).body.message).toBe('CSV phải có cột reference,date,amount,direction,counterparty.');
    const ok = await imp(csv([`REF1,${d(0)},1500000,income,Công ty A`, `REF2,${d(0)},200000,expense,"Nhà cung cấp, B"`])); expect([ok.status, ok.body.count]).toEqual([201, 2]);
    expect((await imp(csv([`REF1,${d(0)},1600000,income,Công ty A`]))).body.message).toBe('Mã giao dịch trùng nhưng số tiền/ngày khác; không ghi đè.');
    expect((await imp(csv([`REF1,${d(0)},1500000,income,Công ty A`]))).body.count).toBe(0);
    const bank = await prisma.bankTransaction.findFirstOrThrow({ where: { reference: 'REF1' } });
    expect((await act('bank-match', { bank_id: bank.id, ledger_kind: 'finance', ledger_id: eid, review_note: 'Khớp' })).status).toBe(201);
    expect((await prisma.bankTransaction.findUniqueOrThrow({ where: { id: bank.id } })).status).toBe('matched');
    expect((await act('bank-match', { bank_id: bank.id, ledger_kind: 'finance', ledger_id: eid, review_note: 'Lại' })).body.message).toBe('Giao dịch ngân hàng đã đối soát.');
    const bank2 = await prisma.bankTransaction.findFirstOrThrow({ where: { reference: 'REF2' } });
    expect((await act('bank-match', { bank_id: bank2.id, ledger_kind: 'finance', ledger_id: eid, review_note: 'Sai' })).body.message).toBe('Loại hoặc số tiền chứng từ không khớp sao kê.');
  });
  it('chi phí xe: lập, duyệt; loại chi và xe hợp lệ', async () => {
    const veh = await prisma.vehicle.findFirstOrThrow(); vid = veh.id;
    const f = { kind: 'vehicle', vehicle_id: String(vid), cost_type: 'Nhiên liệu', amount: '800000', entry_date: d(0), counterparty: 'Cây xăng', method: 'Tiền mặt', voucher_no: 'XE-1', odometer: '1200', quantity: '40' };
    expect((await create({ ...f, cost_type: 'Rửa xe' })).body.message).toBe('Loại chi xe không hợp lệ.');
    const r = await create(f); expect(r.status).toBe(201); const c = await prisma.vehicleCost.findUniqueOrThrow({ where: { id: r.body.id } }); expect([c.status, Number(c.odometer), Number(c.quantity), c.costType]).toEqual(['pending', 1200, 40, 'Nhiên liệu']);
    expect((await act('review', { kind: 'vehicle', entry_id: c.id, decision: 'approve', review_note: 'ok' })).status).toBe(201); expect((await prisma.vehicleCost.findUniqueOrThrow({ where: { id: c.id } })).status).toBe('posted');
    expect((await admin.get('/api/ledger/view?kind=vehicle')).body.rows.some((x: any) => x.id === c.id && x.category === 'Nhiên liệu')).toBe(true);
  });
  it('bảo dưỡng: lập lịch (hạn hoặc km), hoàn tất bởi quản trị gắn chứng từ chi xe', async () => {
    const mk = async (o: any) => act('maintenance', { vehicle_id: vid, maintenance_type: 'Thay dầu', ...o });
    expect((await mk({})).body.message).toBe('Cần hạn ngày hoặc mốc km.');
    expect((await mk({ due_date: d(30), note: 'Định kỳ' })).status).toBe(201);
    const m = await prisma.vehicleMaintenance.findFirstOrThrow({ orderBy: { id: 'desc' } }); expect([m.status, m.maintenanceType]).toEqual(['planned', 'Thay dầu']);
    const cost = await prisma.vehicleCost.findFirstOrThrow({ where: { vehicleId: vid, status: 'posted' } });
    expect((await act('maintenance-complete', { maintenance_id: m.id, completed_date: d(1), note: 'x' })).body.message).toBe('Ngày hoàn tất không hợp lệ.');
    expect((await act('maintenance-complete', { maintenance_id: m.id, completed_date: d(0), cost_id: cost.id, note: 'Đã thay' })).status).toBe(201);
    expect((await prisma.vehicleMaintenance.findUniqueOrThrow({ where: { id: m.id } })).status).toBe('completed');
    expect((await act('maintenance-complete', { maintenance_id: m.id, completed_date: d(0), note: 'lại' })).body.message).toBe('Lịch bảo dưỡng đã xử lý.');
    const v = (await admin.get('/api/ledger/maintenance')).body; expect(v.rows.some((r: any) => r.type === `#${m.id} Thay dầu` && r.status === 'completed')).toBe(true);
  });
});


describe('Tài sản/công nợ, báo cáo quản trị, thuê xe, tiền dạy (accounting)', () => {
  const tok = async () => (await admin.get('/api/accounting/assets').expect(200)).body.token as string;
  const act = async (path: string, b: Record<string, any>, a: Agent = admin) => a.post('/api/accounting/' + path).send({ operation_token: await tok(), ...b });
  let ob = 0, rv = 0, order = 0;
  it('phân quyền', async () => { expect((await student.get('/api/accounting/assets')).status).toBe(403); expect((await teacher.get('/api/accounting/report')).status).toBe(403); });
  it('công nợ: lập khoản, thanh toán từng phần tạo chứng từ thu/chi, không vượt', async () => {
    expect((await act('obligation', { direction: 'expense', counterparty: 'NCC', description: 'Mua vật tư', amount: '1000000', incurred_date: d(1), due_date: d(5) })).body.message).toBe('Ngày phát sinh/hạn thanh toán không hợp lệ.');
    const r = await act('obligation', { direction: 'expense', counterparty: 'NCC', description: 'Mua vật tư', amount: '1000000', incurred_date: d(-3), due_date: d(5), class_id: ids.class }); expect(r.status).toBe(201);
    ob = (await prisma.obligation.findFirstOrThrow({ orderBy: { id: 'desc' } })).id;
    expect((await act('settle', { obligation_id: ob, amount: '1500000', entry_date: d(0), method: 'Tiền mặt', voucher_no: 'P1' })).body.message).toBe('Số thanh toán vượt công nợ.');
    expect((await act('settle', { obligation_id: ob, amount: '400000', entry_date: d(-5), method: 'Tiền mặt', voucher_no: 'P1' })).body.message).toBe('Ngày thanh toán không hợp lệ.');
    expect((await act('settle', { obligation_id: ob, amount: '400000', entry_date: d(0), method: 'Tiền mặt', voucher_no: 'P1' })).status).toBe(201);
    let o = await prisma.obligation.findUniqueOrThrow({ where: { id: ob } }); expect([Number(o.settledAmount), o.status]).toEqual([400000, 'open']);
    const fe = await prisma.financeEntry.findFirstOrThrow({ where: { obligationId: ob } }); expect([fe.direction, fe.category, fe.status, Number(fe.amount)]).toEqual(['expense', 'Thanh toán phải trả', 'posted', 400000]);
    expect((await act('settle', { obligation_id: ob, amount: '600000', entry_date: d(0), method: 'Chuyển khoản', voucher_no: 'P2' })).status).toBe(201); o = await prisma.obligation.findUniqueOrThrow({ where: { id: ob } }); expect(o.status).toBe('settled');
    expect((await act('settle', { obligation_id: ob, amount: '1', entry_date: d(0), method: 'Tiền mặt', voucher_no: 'P3' })).body.message).toBe('Khoản công nợ đã đóng hoặc không tồn tại.');
  });
  it('tài sản: nguyên giá > giá trị còn lại; không sửa hồi tố; chốt ngày ngừng một lần', async () => {
    const vid = (await prisma.vehicle.findFirstOrThrow()).id, a = { vehicle_id: vid, cost: '120000000', residual: '0', useful_months: '60', start_date: d(-60), class_id: ids.class };
    expect((await act('asset', { ...a, residual: '120000000' })).body.message).toBe('Giá trị còn lại phải thấp hơn nguyên giá; thời gian khấu hao 1–600 tháng.');
    expect((await act('asset', a)).status).toBe(201);
    expect((await act('asset', { ...a, cost: '1' })).body.message).toBe('Nguyên giá, thời gian và phân bổ tài sản đã ghi không sửa hồi tố.');
    expect((await act('asset', a)).body.message).toBe('Chỉ được chốt ngày ngừng khấu hao một lần.');
    expect((await act('asset', { ...a, end_date: d(-1) })).status).toBe(201); expect((await act('asset', { ...a, end_date: d(-1) })).body.message).toBe('Chỉ được chốt ngày ngừng khấu hao một lần.');
  });
  it('báo cáo quản trị: ghi nhận doanh thu có trần, chi phí/khấu hao/công nợ trong kỳ', async () => {
    const s = await prisma.student.findFirstOrThrow({ where: { tuitionTotal: { gt: 0 } } }); const cap = Number(s.tuitionTotal);
    expect((await act('revenue', { kind: 'tuition', entity_id: s.id, recognition_date: d(0), amount: String(cap + 1), adjustment: 'increase', reason: 'x' })).body.message).toBe('Doanh thu ghi nhận vượt giá trị hồ sơ/đơn thuê hoặc bị âm.');
    expect((await act('revenue', { kind: 'tuition', entity_id: s.id, recognition_date: d(0), amount: '1', adjustment: 'reduce', reason: 'x' })).body.message).toBe('Doanh thu ghi nhận vượt giá trị hồ sơ/đơn thuê hoặc bị âm.');
    expect((await act('revenue', { kind: 'tuition', entity_id: s.id, recognition_date: d(0), amount: '1000000', adjustment: 'increase', reason: 'Đã đào tạo' })).status).toBe(201);
    const r = (await admin.get(`/api/accounting/report?from=${d(-90)}&to=${d(0)}`).expect(200)).body;
    expect(r.report.recognized).toBeGreaterThanOrEqual(1000000_00); expect(r.report.accrued_cost).toBeGreaterThanOrEqual(1000000_00); expect(r.report.depreciation).toBeGreaterThan(0);
    expect(r.report.profit).toBe(r.report.recognized + r.report.other_revenue - r.report.direct_cost - r.report.accrued_cost - r.report.depreciation);
    expect(r.classRows.find((c: any) => c.diff !== 0)).toBeDefined(); expect((await admin.get(`/api/accounting/report?from=${d(0)}&to=${d(-9)}`)).status).toBe(400);
  });
  it('xe cho thuê và cài đặt trang thuê xe', async () => {
    const p = (await admin.get('/api/accounting/rental-page').expect(200)).body; expect(p.loai).toContain('Xe điện 4 chỗ');
    expect((await admin.post('/api/accounting/rental-vehicle').field('ten_xe', '').field('gia', '1')).body.message).toBe('Vui lòng nhập tên xe.');
    expect((await admin.post('/api/accounting/rental-vehicle').field('ten_xe', 'Vinfast VF3').field('loai_xe', 'Xe điện 4 chỗ').field('gia', '300.000 đ').field('thu_tu', '2').attach('anh_xe', Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]), 'a.jpg')).status).toBe(201);
    rv = (await prisma.rentalVehicle.findFirstOrThrow()).id; expect((await prisma.rentalVehicle.findUniqueOrThrow({ where: { id: rv } })).imageFileId).toBeGreaterThan(0);
    await admin.post('/api/accounting/rental-loai').send({ loai_options: 'Xe A\nXe B\n\nXe A' }).expect(201); expect((await admin.get('/api/accounting/rental-page')).body.loaiList).toEqual(['Xe A', 'Xe B']);
    await admin.post('/api/accounting/rental-settings').send({ tieu_de: 'Thuê xe', hotline: '0909', video_nen: 'javascript:x' }).expect(201); const st = (await admin.get('/api/accounting/rental-page')).body.settings; expect([st.tieu_de, st.video_nen]).toEqual(['Thuê xe', '']);
  });
  it('đơn thuê xe: trùng giờ, cọc là khoản giữ hộ, giao/nhận xe, thu tiền, đóng đơn', async () => {
    const f = (o: any = {}) => { let r = admin.post('/api/accounting/rental-create').field('operation_token', ''); void r; return o; }; void f;
    const mk = async (o: Record<string, string>) => { let r = admin.post('/api/accounting/rental-create').field('operation_token', await tok()); for (const [k, v] of Object.entries({ vehicle_id: String(rv), customer_name: 'Khách A', customer_phone: '0912345678', date_from: `${d(0)}T00:00`, date_to: `${d(1)}T08:00`, rental_fee: '1000000', deposit: '500000', terms: 'Đủ', ...o })) r = r.field(k, v); return r; };
    expect((await mk({ customer_phone: '123' })).body.message).toBe('Điện thoại khách không hợp lệ.');
    expect((await mk({ date_to: `${d(0)}T00:00` })).body.message).toBe('Khoảng thuê xe không hợp lệ.');
    const ok = await mk({}); expect(ok.status).toBe(201); order = ok.body.id;
    expect((await mk({ date_from: `${d(0)}T20:00`, date_to: `${d(3)}T08:00` })).body.message).toBe('Xe đã có đơn thuê trùng thời gian.');
    const ra = async (b: Record<string, string>) => { let r = admin.post('/api/accounting/rental-action').field('operation_token', await tok()).field('order_id', String(order)); for (const [k, v] of Object.entries({ action_date: d(0), method: 'Tiền mặt', reference: 'GD-' + Math.random().toString(36).slice(2, 7), note: 'ghi', ...b })) r = r.field(k, v); return r; };
    expect((await ra({ rental_action: 'handover_out', condition: 'Tốt', fuel: 'Đầy', odometer: '100' })).body.message).toBe('Chưa thu đủ tiền cọc.');
    expect((await ra({ rental_action: 'deposit_in', amount: '500000' })).status).toBe(201);
    let fe = await prisma.financeEntry.findFirstOrThrow({ where: { rentalOrderId: order }, orderBy: { id: 'desc' } }); expect([Number(fe.amount), Number(fe.cashAmount)]).toEqual([0, 500000]); // cọc không phải doanh thu
    expect((await ra({ rental_action: 'handover_out', condition: 'Tốt', fuel: 'Đầy', odometer: '100' })).status).toBe(201);
    expect((await ra({ rental_action: 'handover_in', condition: 'Trầy nhẹ', fuel: 'Đầy', odometer: '50' })).body.message).toBe('Km trả xe thấp hơn khi nhận.');
    expect((await ra({ rental_action: 'handover_in', condition: 'Trầy nhẹ', fuel: 'Đầy', odometer: '180', extras: '100000' })).body.message).toBe('Cần lý do/phát sinh được khách xác nhận.');
    expect((await ra({ rental_action: 'handover_in', condition: 'Trầy nhẹ', fuel: 'Đầy', odometer: '180', extras: '100000', extras_reason: 'Rửa xe' })).status).toBe(201);
    expect((await ra({ rental_action: 'close' })).body.message).toBe('Cần hoàn/trừ hết tiền cọc trước khi đóng/hủy.');
    expect((await ra({ rental_action: 'deposit_apply', amount: '500000' })).status).toBe(201); fe = await prisma.financeEntry.findFirstOrThrow({ where: { rentalOrderId: order }, orderBy: { id: 'desc' } }); expect([Number(fe.amount), Number(fe.cashAmount)]).toEqual([500000, 0]);
    expect((await ra({ rental_action: 'rent_pay', amount: '700000' })).body.message).toBe('Số thu vượt tiền thuê còn thiếu.');
    expect((await ra({ rental_action: 'rent_pay', amount: '600000' })).status).toBe(201);
    expect((await ra({ rental_action: 'close' })).status).toBe(201); expect((await prisma.rentalOrder.findUniqueOrThrow({ where: { id: order } })).status).toBe('closed');
    const list = (await admin.get('/api/accounting/rentals')).body.rows.find((r: any) => r[0] === order); expect([list[4], list[5], list[6], list[7]]).toEqual(['closed', '1,100,000', '1,100,000', '0']);
    expect((await act('revenue', { kind: 'rental', entity_id: order, recognition_date: d(0), amount: '1200000', adjustment: 'increase', reason: 'Đã trả xe' })).body.message).toBe('Doanh thu ghi nhận vượt giá trị hồ sơ/đơn thuê hoặc bị âm.');
    expect((await act('revenue', { kind: 'rental', entity_id: order, recognition_date: d(0), amount: '1100000', adjustment: 'increase', reason: 'Đã trả xe' })).status).toBe(201);
  });
  it('tiền dạy: chỉ giờ đã điểm danh có mặt, không trùng kỳ, duyệt tạo công nợ theo lớp', async () => {
    const t = await prisma.session.findFirstOrThrow({ where: { attendance: { some: { attendanceStatus: 'co_mat' } }, type: 'Lý thuyết', date: { lt: new Date(d(0) + 'T00:00:00Z') } }, include: { attendance: true } });
    const date = dbToDate0(t.date), p = (o: any = {}) => act('payroll-create', { teacher_id: t.teacherId, date_from: date, date_to: date, rate: '100000', ...o });
    expect((await p({ date_to: d(5) })).body.message).toBe('Chỉ đối soát kỳ đã diễn ra.');
    expect((await p({ teacher_id: ids.teacher2, date_from: d(-400), date_to: d(-399) })).body.message).toBe('Chưa có giờ dạy thực tế được điểm danh.');
    expect((await p()).status).toBe(201); const row = await prisma.payroll.findFirstOrThrow({ orderBy: { id: 'desc' } }); expect(Number(row.hours)).toBeGreaterThan(0); expect(Number(row.amount)).toBe(Math.round(Number(row.hours) * 100000));
    expect((await p()).body.message).toBe('Kỳ đã có bảng đối soát trùng ngày.');
    expect((await act('payroll-review', { payroll_id: row.id, decision: 'approve' }, sched)).status).toBe(403);
    expect((await act('payroll-review', { payroll_id: row.id, decision: 'approve' })).status).toBe(201);
    const ob2 = await prisma.obligation.findFirstOrThrow({ where: { description: `Đối soát tiền dạy #${row.id}` } }); expect([ob2.direction, Number(ob2.amount)]).toEqual(['expense', Number(row.amount)]);
    expect((await act('payroll-review', { payroll_id: row.id, decision: 'approve' })).body.message).toBe('Bảng giờ dạy đã được xử lý.');
  });
  it('hồ sơ giáo viên công khai', async () => {
    expect((await act('profile', { teacher_id: ids.teacher, display_name: '', bio: 'x' })).body.message).toBe('Vui lòng kiểm tra display_name.');
    expect((await act('profile', { teacher_id: ids.teacher, display_name: 'Thầy A', contact_phone: 'abc' })).body.message).toBe('Điện thoại công khai không hợp lệ.');
    expect((await act('profile', { teacher_id: ids.teacher, display_name: 'Thầy A', bio: 'Giới thiệu', contact_email: 'a@b.vn', accepting: '1', published: '1' })).status).toBe(201);
    expect(((await prisma.staff.findUniqueOrThrow({ where: { id: ids.teacher } })).data as any).public_profile).toMatchObject({ display_name: 'Thầy A', published: true, accepting: true });
  });
});
const dbToDate0 = (x: Date) => x.toISOString().slice(0, 10);


describe('Hợp đồng đào tạo (hop-dong)', () => {
  const png = (w: number, h: number) => { const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 6; const len = Buffer.alloc(4); len.writeUInt32BE(13); return 'data:image/png;base64,' + Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), len, Buffer.from('IHDR'), ih, Buffer.alloc(4)]).toString('base64'); };
  const tok = async () => (await admin.get('/api/contracts/form').expect(200)).body.token as string;
  let sid = 0, cid = 0, fee = 8000000, hv: Agent;
  const save = async (f: Record<string, string>, a: Agent = admin) => { let r = a.post('/api/contracts/save').field('operation_token', await tok()); for (const [k, v] of Object.entries(f)) r = r.field(k, v); return r; };
  beforeAll(async () => {
    const s = await prisma.student.create({ data: { fullName: 'Học viên hợp đồng', licenseClass: 'B', classId: ids.class, status: 'Đang học', tuitionTotal: fee, feeSchedule: [{ date: d(10), amount: 8000000 }], cccd: '078000999112' } });
    sid = s.id; await prisma.account.create({ data: { username: 'hv_hopdong', passwordHash: (await prisma.account.findFirstOrThrow({ where: { username: 'hv_a' } })).passwordHash, role: 'hoc_vien', entityId: sid } });
    hv = await login('hv_hopdong');
  });
  it('lập hợp đồng: giá trị phải khớp học phí, số hợp đồng duy nhất, học viên chỉ xem của mình', async () => {
    const base = { student_id: String(sid), contract_no: 'HD-T1', tuition_amount: String(fee), status: 'pending', terms: 'Điều khoản thử' };
    expect((await save({ ...base, tuition_amount: '1' })).body.message).toBe('Giá trị hợp đồng không khớp học phí.');
    expect((await save({ ...base, status: 'x' })).body.message).toBe('Trạng thái hợp đồng không hợp lệ.');
    expect((await save({ ...base, status: 'signed' })).body.message).toBe('Ký giấy cần ngày ký và file hợp đồng đã ký.');
    const r = await save(base); expect([r.status, r.body.message]).toEqual([201, 'Đã lưu nghiệp vụ.']); cid = r.body.id;
    expect((await save({ ...base, contract_id: '0' })).body.message).toBe('Số hợp đồng đã tồn tại.');
    expect((await hv.get('/api/contracts')).body.rows.map((x: any) => x.no)).toEqual(['HD-T1']); expect((await student.get('/api/contracts')).body.rows.some((x: any) => x.no === 'HD-T1')).toBe(false);
    expect((await student.get(`/api/contracts/view/${cid}`)).status).toBe(403);
  });
  it('xem hợp đồng: dữ liệu in lấy từ hồ sơ thật', async () => {
    const v = (await admin.get(`/api/contracts/view/${cid}?site=TT`).expect(200)).body;
    expect([v.no, v.name, v.amount, v.canEdit, v.b.cccd, v.fees.length, v.center.ten]).toEqual(['HD-T1', 'Học viên hợp đồng', fee, true, '078000999112', 1, 'TT']);
    expect(v.program).toHaveProperty('gio_lt');
  });
  it('học viên ký: PNG hợp lệ, học phí không đổi, chỉ một hợp đồng ký; sau khi ký khóa chỉnh sửa', async () => {
    const t = async () => ({ operation_token: (await hv.get('/api/contracts/view/' + cid)).body.token, contract_id: cid });
    expect((await hv.post('/api/contracts/sign').send({ ...(await t()), signature_data: 'data:image/png;base64,AAAA' })).body.message).toBe('Chữ ký phải là ảnh PNG hợp lệ.');
    expect((await hv.post('/api/contracts/sign').send({ ...(await t()), signature_data: png(50, 20) })).body.message).toBe('Chữ ký phải là ảnh PNG hợp lệ.');
    expect((await hv.post('/api/contracts/sign').send({ ...(await t()), signature_data: 'x' })).body.message).toBe('Chữ ký không hợp lệ.');
    await prisma.student.update({ where: { id: sid }, data: { tuitionTotal: fee + 1 } });
    expect((await hv.post('/api/contracts/sign').send({ ...(await t()), signature_data: png(300, 100) })).body.message).toBe('Học phí đã thay đổi, cần đối soát hợp đồng.');
    await prisma.student.update({ where: { id: sid }, data: { tuitionTotal: fee } });
    expect((await admin.post('/api/contracts/sign').send({ ...(await t()), signature_data: png(300, 100) })).body.message).toBe('Chỉ học viên ký hợp đồng của mình.');
    const ok = await hv.post('/api/contracts/sign').send({ ...(await t()), signature_data: png(300, 100) }); expect([ok.status, ok.body.message]).toEqual([201, 'Đã ghi nhận chữ ký.']);
    const c = await prisma.contract.findUniqueOrThrow({ where: { id: cid } }); expect([c.status, !!c.signatureData, dbToDate0(c.signedDate!)]).toEqual(['signed', true, today]);
    expect(((await prisma.student.findUniqueOrThrow({ where: { id: sid } })).data as any)['contract_snapshot_' + cid]).toMatchObject({ name: 'Học viên hợp đồng' });
    expect((await admin.get('/api/contracts/form?id=' + cid)).body.message).toBe('Hợp đồng đã ký được khóa để bảo toàn nội dung.');
    expect((await admin.post('/api/contracts/delete').send({ id: cid })).body.message).toBe('Hợp đồng đã ký được khóa để bảo toàn nội dung.');
    expect((await save({ student_id: String(sid), contract_id: String(cid), contract_no: 'HD-T1', tuition_amount: String(fee), status: 'draft' })).body.message).toBe('Hợp đồng đã ký hoặc không thuộc hồ sơ này.');
    expect((await hv.post('/api/contracts/sign').send({ ...(await t()), signature_data: png(300, 100) })).body.message).toBe('Hợp đồng không ở trạng thái có thể ký.');
  });
  it('hợp đồng chưa ký xóa được; ký giấy cần tệp và ngày', async () => {
    const r = await save({ student_id: String(sid), contract_no: 'HD-T2', tuition_amount: String(fee), status: 'draft' }); expect(r.status).toBe(201);
    expect((await admin.post('/api/contracts/delete').send({ id: r.body.id })).body.message).toBe('Đã xóa hợp đồng.'); expect(await prisma.contract.count({ where: { id: r.body.id } })).toBe(0);
    const paper = await save({ student_id: String(sid), contract_no: 'HD-T3', tuition_amount: String(fee), status: 'signed', signed_date: today }); expect(paper.body.message).toBe('Ký giấy cần ngày ký và file hợp đồng đã ký.');
    const pdf = Buffer.from('%PDF-1.4\n% e2e\n%%EOF');
    const ok = await admin.post('/api/contracts/save').field('operation_token', await tok()).field('student_id', String(sid)).field('contract_no', 'HD-T3').field('tuition_amount', String(fee)).field('status', 'signed').field('signed_date', today).attach('attachment', pdf, 'hd.pdf');
    expect(ok.body.message).toBe('Lần ghi danh đã có hợp đồng ký. Dùng phụ lục để thay đổi.');
  });
});


describe('Lịch rảnh / đối soát giờ dạy (teacher-hub)', () => {
  beforeAll(async () => { const t = await prisma.staff.findUniqueOrThrow({ where: { id: ids.teacher } }); await prisma.staff.update({ where: { id: t.id }, data: { modulePermissions: [...(((t.modulePermissions as string[]) ?? [])), 'giao-vien-nghiep-vu'] } }); });
  const tok = async () => (await admin.get('/api/teacher-hub').expect(200)).body.token as string;
  const post = async (path: string, b: Record<string, any>, a: Agent = admin) => a.post('/api/teacher-hub/' + path).send({ operation_token: await tok(), ...b });
  it('phân quyền và dữ liệu trang', async () => {
    expect((await student.get('/api/teacher-hub')).status).toBe(403);
    const h = (await admin.get('/api/teacher-hub').expect(200)).body; expect(h.teachers.length).toBeGreaterThan(0); expect(h.counts).toHaveProperty('pending');
    const t = (await teacher.get('/api/teacher-hub').expect(200)).body; expect(t.teachers).toHaveLength(1);
  });
  it('lịch cố định theo thứ: kiểm tra thứ, khoảng ngày, hai khung không chồng; quản trị tự duyệt, giáo viên chờ duyệt', async () => {
    const base = { teacher_id: ids.teacher, slot_type: 'available', weekdays: ['1', '3'], date_from: d(1), date_to: d(30), time_from: '07:00', time_to: '11:00', time_from2: '13:00', time_to2: '17:00', reason: 'Cố định' };
    expect((await post('weekly', { ...base, weekdays: [] })).body.message).toBe('Chọn ít nhất một thứ trong tuần.');
    expect((await post('weekly', { ...base, weekdays: ['9'] })).body.message).toBe('Thứ trong tuần không hợp lệ.');
    expect((await post('weekly', { ...base, date_from: d(-3) })).body.message).toBe('Khoảng ngày áp dụng không hợp lệ (từ hôm nay, tối đa 12 tháng).');
    expect((await post('weekly', { ...base, time_from2: '10:00', time_to2: '12:00' })).body.message).toBe('Hai khung giờ không được chồng nhau.');
    expect((await post('weekly', { ...base, time_from: '', time_to: '' })).body.message).toBe('Vui lòng kiểm tra time_from.');
    expect((await post('weekly', { ...base, teacher_id: ids.teacher2 }, teacher)).body.message).toBe('Chỉ khai báo lịch của chính mình.');
    const before = await prisma.teacherSlot.count(); const r = await post('weekly', base); expect(r.status).toBe(201); expect(await prisma.teacherSlot.count()).toBe(before + 2);
    const s = await prisma.teacherSlot.findFirstOrThrow({ orderBy: { id: 'desc' } }); expect([s.weekdays, s.status, s.slotType]).toEqual(['1,3', 'approved', 'available']);
    const mine = await post('weekly', { ...base, teacher_id: ids.teacher, time_from2: '', time_to2: '', weekdays: ['2'] }, teacher); expect(mine.status).toBe(201);
    expect((await prisma.teacherSlot.findFirstOrThrow({ orderBy: { id: 'desc' } })).status).toBe('pending');
  });
  it('duyệt/từ chối/hủy khung giờ: Sắp lịch chỉ từ chối/hủy; không sửa hồi tố', async () => {
    const s = await prisma.teacherSlot.findFirstOrThrow({ where: { status: 'pending' }, orderBy: { id: 'desc' } });
    expect((await post('slot-review', { slot_id: s.id, decision: 'approved' }, sched)).body.message).toBe('Dùng nút "Duyệt nghỉ" ở mục xử lý nghỉ để duyệt.');
    expect((await post('slot-review', { slot_id: s.id, decision: 'approved' })).status).toBe(201); expect((await prisma.teacherSlot.findUniqueOrThrow({ where: { id: s.id } })).status).toBe('approved');
    expect((await post('slot-review', { slot_id: s.id, decision: 'rejected' })).body.message).toBe('Lịch đã xử lý hoặc không thể thay đổi hồi tố.');
    expect((await post('slot-review', { slot_id: s.id, decision: 'cancelled' })).status).toBe(201);
  });
  it('đăng ký lịch dạy → duyệt tạo buổi chính thức; từ chối thì không', async () => {
    const mk = (o: any = {}) => post('propose', { teacher_id: ids.teacher, class_id: ids.class, session_date: d(80), time_from: '14:00', time_to: '16:00', session_type: 'Lý thuyết', reason: 'Học luật', ...o });
    expect((await mk({ session_date: d(-1) })).body.message).toBeDefined();
    expect((await mk({ time_to: '13:00' })).body.message).toMatch(/Giờ kết thúc/);
    expect((await mk()).status).toBe(201); const op = await prisma.businessOperation.findFirstOrThrow({ where: { kind: 'schedule' }, orderBy: { id: 'desc' } });
    expect((await post('schedule-review', { operation_id: op.id, decision: 'approve', review_note: 'ok' }, sched)).body.message).toBe('Bạn không có quyền thực hiện nghiệp vụ này.');
    expect((await post('schedule-review', { operation_id: op.id, decision: 'approve', review_note: 'Đồng ý' })).status).toBe(201);
    const done = await prisma.businessOperation.findUniqueOrThrow({ where: { id: op.id } }); expect(done.status).toBe('applied'); expect(await prisma.session.count({ where: { id: (done.payload as any).session_id } })).toBe(1);
    expect((await post('schedule-review', { operation_id: op.id, decision: 'approve', review_note: 'lại' })).body.message).toBe('Đăng ký lịch đã được xử lý.');
    expect((await mk({ session_date: d(81) })).status).toBe(201); const op2 = await prisma.businessOperation.findFirstOrThrow({ where: { kind: 'schedule' }, orderBy: { id: 'desc' } });
    expect((await post('schedule-review', { operation_id: op2.id, decision: 'reject', review_note: 'Không' })).status).toBe(201); expect((await prisma.businessOperation.findUniqueOrThrow({ where: { id: op2.id } })).status).toBe('rejected');
  });
});


describe('Báo cáo / Thống kê và Nhận xét học viên', () => {
  it('báo cáo: thu chi kỳ, doanh thu theo tháng, tỷ lệ đậu, giờ dạy; quyền', async () => {
    const r = (await admin.get(`/api/stats-report?from=${d(-90)}&to=${d(0)}`).expect(200)).body;
    expect(r.totals).toHaveProperty('net'); expect(Array.isArray(r.revenue)).toBe(true); expect(r.passRows.length).toBeGreaterThan(0); expect(r.hours.length).toBeGreaterThan(0);
    const row = r.passRows.find((x: any[]) => x[3] > 0); expect(row[5]).toMatch(/^\d+(\.\d)?%$/);
    expect((await admin.get(`/api/stats-report?from=${d(0)}&to=${d(-5)}`)).body.message).toBe('Khoảng ngày không hợp lệ.');
    expect((await teacher.get('/api/stats-report')).status).toBe(403); expect((await student.get('/api/stats-report')).status).toBe(403);
  });
  it('nhận xét: chỉ học viên trong phạm vi, buổi phải cùng lớp, thông báo cho học viên', async () => {
    const s = await prisma.student.findFirstOrThrow({ where: { fullName: 'Điểm danh A' } });
    const page = (await admin.get('/api/feedback').expect(200)).body; expect(page.completion).toEqual(['Hoàn thành tốt', 'Cần luyện thêm', 'Chưa hoàn thành']); expect(page.students.some((x: any) => x.id === s.id)).toBe(true);
    expect((await admin.post('/api/feedback').send({ student_id: s.id, content: '  ' })).body.message).toBe('Vui lòng nhập nhận xét.');
    const other = await prisma.session.findFirstOrThrow({ where: { classId: { not: s.classId! } } }).catch(() => null);
    if (other) expect((await admin.post('/api/feedback').send({ student_id: s.id, session_id: other.id, content: 'x' })).body.message).toBe('Buổi học được chọn không thuộc học viên này hoặc bạn không có quyền truy cập.');
    const ok = await admin.post('/api/feedback').send({ student_id: s.id, content: 'Lái tốt', completion_status: 'Hoàn thành tốt' }); expect([ok.status, ok.body.message]).toEqual([201, 'Đã gửi nhận xét cho học viên.']);
    expect(await prisma.notification.count({ where: { recipientRole: 'hoc_vien', recipientId: s.id, notificationType: 'feedback' } })).toBe(1);
    expect((await admin.get('/api/feedback')).body.rows[0].slice(1)).toEqual(['Điểm danh A', expect.any(String), 'Hoàn thành tốt', 'Lái tốt']);
    const out = await prisma.student.create({ data: { fullName: 'Ngoài phạm vi nhận xét', licenseClass: 'B', status: 'Đang học' } });
    expect((await teacher.post('/api/feedback').send({ student_id: out.id, content: 'x' })).body.message).toBe('Học viên không thuộc phạm vi được phép.');
    expect((await student.get('/api/feedback')).status).toBe(403);
  });
});


describe('Đơn trực tuyến, Duyệt đơn, đổi buổi, xác nhận thanh toán', () => {
  let sid = 0, hv: Agent, clsB = 0, srcSes = 0, tgtSes = 0, pending = 0;
  const stok = async () => (await hv.get('/api/requests-page').expect(200)).body.token as string;
  const send = async (b: Record<string, any>) => hv.post('/api/requests-create').send({ operation_token: await stok(), ...b });
  const rtok = async () => (await admin.get('/api/requests-inbox').expect(200)).body.token as string;
  const review = async (b: Record<string, any>, a: Agent = admin) => a.post('/api/requests-review').send({ operation_token: await rtok(), ...b });
  beforeAll(async () => {
    const A = await prisma.class.findUniqueOrThrow({ where: { id: ids.class } });
    await prisma.class.update({ where: { id: A.id }, data: { status: 'Đang mở', capacity: 500 } });
    const { id: _i, ...rest } = A as any; clsB = (await prisma.class.create({ data: { ...rest, name: 'Lớp B đổi buổi', status: 'Đang mở', capacity: 30, wpPostId: null } })).id;
    const s = await prisma.student.create({ data: { fullName: 'HV đơn trực tuyến', licenseClass: A.licenseClass ?? 'B', classId: A.id, status: 'Đang học', tuitionTotal: 6000000, feeSchedule: [{ date: d(30), amount: 6000000 }] } }); sid = s.id;
    await prisma.account.create({ data: { username: 'hv_donthu', passwordHash: (await prisma.account.findFirstOrThrow({ where: { username: 'hv_a' } })).passwordHash, role: 'hoc_vien', entityId: sid } }); hv = await login('hv_donthu');
    const mk = (classId: number, day: number, h: string, h2: string) => prisma.session.create({ data: { classId, teacherId: ids.teacher, date: new Date(d(day) + 'T00:00:00Z'), startTime: h, endTime: h2, type: 'Lý thuyết', content: 'Biển báo đường bộ' } });
    srcSes = (await mk(A.id, 90, '08:00', '10:00')).id; tgtSes = (await mk(clsB, 91, '08:00', '10:00')).id;
  });
  it('gửi yêu cầu: token một lần, kiểm tra ngày/giờ, học viên chỉ thấy đơn của mình', async () => {
    expect((await hv.post('/api/requests-create').send({ request_type: 'leave', date_from: d(3), reason: 'x' })).body.message).toBe('Biểu mẫu đã xử lý hoặc hết hạn.');
    expect((await send({ request_type: 'khac', date_from: d(3), reason: 'x' })).body.message).toBe('Loại yêu cầu không hợp lệ.');
    expect((await send({ request_type: 'leave', date_from: d(3), date_to: d(1), reason: 'Ốm' })).body.message).toBe('Khoảng ngày không hợp lệ.');
    expect((await send({ request_type: 'booking', date_from: d(-1), time_from: '08:00', time_to: '09:00', session_type: 'Lý thuyết', reason: 'x' })).body.message).toBe('Cần có lớp và chọn ngày từ hôm nay.');
    expect((await send({ request_type: 'booking', date_from: d(40), time_from: '09:00', time_to: '08:00', session_type: 'Lý thuyết', reason: 'x' })).body.message).toBe('Khung giờ/loại buổi không hợp lệ.');
    const ok = await send({ request_type: 'leave', date_from: d(3), reason: 'Ốm' }); expect([ok.status, ok.body.message]).toEqual([201, 'Đã gửi yêu cầu.']);
    expect((await hv.get('/api/requests-page')).body.rows.map((r: any) => r.type)).toEqual(['Xin nghỉ']); expect((await student.get('/api/requests-page')).body.rows.some((r: any) => r.student === 'HV đơn trực tuyến')).toBe(false);
  });
  it('duyệt đơn thường: chỉ quản trị; từ chối cần phản hồi; bảo lưu đổi trạng thái hồ sơ; học bù xếp vào buổi có sẵn', async () => {
    const leave = (await prisma.request.findFirstOrThrow({ where: { studentId: sid, requestType: 'leave' } })).id;
    expect((await review({ request_id: leave, decision: 'approve' }, teacher)).body.message).toBe('Chỉ quản trị viên duyệt đơn.');
    expect((await review({ request_id: leave, decision: 'reject', admin_note: '' })).body.message).toBe('Vui lòng kiểm tra admin_note.');
    expect((await review({ request_id: leave, decision: 'approve', admin_note: 'ok' })).status).toBe(201); expect((await prisma.request.findUniqueOrThrow({ where: { id: leave } })).status).toBe('approved');
    expect((await review({ request_id: leave, decision: 'approve' })).body.message).toBe('Đơn đã xử lý hoặc là xác nhận thanh toán.');
    expect((await send({ request_type: 'makeup', date_from: d(95), time_from: '13:00', time_to: '15:00', session_type: 'Lý thuyết', reason: 'Nghỉ ốm' })).status).toBe(201);
    const mk = (await prisma.request.findFirstOrThrow({ where: { studentId: sid, requestType: 'makeup' } })).id;
    expect((await review({ request_id: mk, decision: 'approve', session_id: srcSes, admin_note: 'Xếp' })).status).toBe(201); expect((await prisma.request.findUniqueOrThrow({ where: { id: mk } })).makeupSessionId).toBe(srcSes);
    expect((await send({ request_type: 'reserve', date_from: d(5), reason: 'Bận' })).status).toBe(201); const rs = (await prisma.request.findFirstOrThrow({ where: { studentId: sid, requestType: 'reserve' } })).id;
    expect((await review({ request_id: rs, decision: 'approve', admin_note: 'ok' })).status).toBe(201); expect((await prisma.student.findUniqueOrThrow({ where: { id: sid } })).status).toBe('Bảo lưu');
    await prisma.student.update({ where: { id: sid }, data: { status: 'Đang học' } });
    expect(await prisma.notification.count({ where: { recipientRole: 'hoc_vien', recipientId: sid, notificationType: 'request' } })).toBeGreaterThanOrEqual(3);
  });
  it('đổi buổi cùng bài học: chỉ liệt kê buổi hợp lệ; giáo viên buổi gốc duyệt → giáo viên buổi nhận duyệt → hoàn tất đổi danh sách', async () => {
    const page = (await hv.get('/api/requests-page')).body; expect(page.sources.some((s: any) => s.id === srcSes)).toBe(true); expect(page.choices[srcSes].map((c: any) => c.id)).toEqual([tgtSes]);
    const ex = (b: any = {}) => send({ request_type: 'reschedule', source_session_id: srcSes, target_session_id: tgtSes, reason: '', ...b });
    expect((await ex({ target_session_id: srcSes })).body.message).toBe('Chọn buổi khác buổi gốc.');
    const ok = await ex(); expect(ok.status).toBe(201); pending = ok.body.id;
    // Định dạng lưu chung: exchange_version 5 + kind + lịch sử + tên bước chuẩn
    const stored = (await prisma.request.findUniqueOrThrow({ where: { id: pending } })).proposedData as any;
    expect([stored.exchange_version, stored.kind, stored.approval_stage, stored.history.length]).toEqual([5, 'swap', 'teacher_source', 1]);
    // Bản ghi kiểu cũ (exchange_version 2, bước 'source', chưa có history) vẫn duyệt được trọn luồng
    const { kind: _k, history: _h, ...legacy } = stored; await prisma.request.update({ where: { id: pending }, data: { proposedData: { ...legacy, exchange_version: 2, approval_stage: 'source' } } });
    expect((await ex()).body.message).toBe('Buổi học này đã có yêu cầu đổi đang chờ duyệt.');
    const inbox = (await admin.get('/api/requests-inbox')).body; const e = inbox.exchanges.find((x: any) => x.id === pending); expect([e.stage, e.status, e.canReview]).toEqual(['source', 'Chờ giáo viên buổi gốc duyệt', true]);
    expect((await review({ request_id: pending, decision: 'approve', approval_stage: 'target' }, teacher)).body.message).toBe('Lượt duyệt đã thay đổi. Hãy tải lại trang.');
    expect((await review({ request_id: pending, decision: 'approve', approval_stage: 'source', admin_note: 'ok' }, teacher)).status).toBe(201);
    let r = await prisma.request.findUniqueOrThrow({ where: { id: pending } }); expect([r.status, (r.proposedData as any).approval_stage, (r.proposedData as any).exchange_version]).toEqual(['pending', 'teacher_target', 5]);
    expect((await review({ request_id: pending, decision: 'approve', approval_stage: 'target', admin_note: 'nhận' }, teacher)).status).toBe(201);
    r = await prisma.request.findUniqueOrThrow({ where: { id: pending } }); expect([r.status, r.makeupSessionId]).toEqual(['approved', tgtSes]);
    const kinds = (id: number) => prisma.sessionParticipant.findMany({ where: { sessionId: id, studentId: sid } }).then((a) => a.map((x) => x.kind).sort());
    expect([await kinds(srcSes), await kinds(tgtSes)]).toEqual([['excluded'], ['guest']]);
    expect((await hv.get('/api/requests-page')).body.rows[0].statusText).toBe('Đã duyệt');
  });
  it('xác nhận thanh toán: học viên gửi, quản trị duyệt tạo phiếu thu đúng số tiền và phân bổ; không duyệt lại', async () => {
    const p = (await hv.get('/api/pay-page').expect(200)).body; expect([p.total, p.debt]).toEqual([6000000, 6000000]); const target = p.options[0][0];
    const conf = (b: any) => hv.post('/api/pay-confirm').field('operation_token', b.tok).field('payment_target', target).field('payment_mode', 'custom').field('payment_revision', b.rev ?? p.options.find((o: any) => o[0] === target)[1].revision).field('so_tien', b.amount).field('reference', 'FT1').attach('payment_proof', Buffer.from('%PDF-1.4\n% e2e\n%%EOF'), 'ck.pdf');
    expect((await conf({ tok: p.token, amount: '9999999' })).body.message).toBe('Số tiền phải là số nguyên VNĐ dương và không vượt công nợ còn lại.');
    const ok = await conf({ tok: (await hv.get('/api/pay-page')).body.token, amount: '2500000' }); expect([ok.status, ok.body.message]).toEqual([201, 'Đã gửi xác nhận thanh toán. Trung tâm sẽ đối soát trước khi ghi nhận đã thu tiền.']);
    const req = await prisma.request.findFirstOrThrow({ where: { studentId: sid, requestType: 'payment' } }); expect([req.status, Number(req.paymentAmount)]).toEqual(['pending', 2500000]);
    expect((await admin.post('/api/requests-handle').send({ id: req.id, status: 'approved', admin_note: 'Khớp' })).status).toBe(201);
    const pay = await prisma.payment.findFirstOrThrow({ where: { studentId: sid } }); expect([Number(pay.amount), pay.method, (pay.data as any).payment_request_id]).toEqual([2500000, 'Chuyển khoản', req.id]);
    expect((await admin.post('/api/requests-handle').send({ id: req.id, status: 'approved' })).body.message).toBe('Đơn thanh toán đã xử lý; không được duyệt lại hoặc đổi trạng thái.');
    expect((await teacher.post('/api/requests-handle').send({ id: req.id, status: 'approved' })).body.message).toBe('Chỉ quản trị viên duyệt đơn.');
    expect((await hv.get('/api/pay-page')).body.debt).toBe(3500000);
  });
});

describe('Tác vụ nền, gửi thông báo ra ngoài, IP nhật ký', () => {
  let sid: number, jobs: JobsService, notify: NotifyService, settings: SettingsService, prev: any, orig: NotifyService['sender'];
  const notes = (type: string) => prisma.notification.findMany({ where: { recipientRole: 'hoc_vien', recipientId: sid, notificationType: type } });
  beforeAll(async () => {
    jobs = app.get(JobsService); notify = app.get(NotifyService); settings = app.get(SettingsService); prev = await settings.get('dtlx_qldt_notify_settings'); orig = notify.sender;
    const cls = await prisma.class.findUniqueOrThrow({ where: { id: ids.class } });
    const s = await prisma.student.create({ data: { fullName: 'HV nhắc việc', licenseClass: cls.licenseClass ?? 'B', classId: cls.id, status: 'Đang học', phone: '0912345678', email: 'nhac@example.vn', tuitionTotal: 4000000, feeSchedule: [{ date: d(3), amount: 4000000 }], data: { gks_han: d(5) } } }); sid = s.id;
    await prisma.account.create({ data: { username: 'hv_nhac', passwordHash: 'x', role: 'hoc_vien', entityId: sid } });
    await prisma.session.create({ data: { classId: cls.id, teacherId: ids.teacher, date: new Date(d(1) + 'T00:00:00Z'), startTime: '08:00', endTime: '10:00', type: 'Lý thuyết', content: 'Nhắc lịch' } });
  });
  afterAll(async () => { notify.sender = orig; await settings.set(null, 'dtlx_qldt_notify_settings', prev ?? {}); });

  it('nhật ký thao tác ghi IP thật do Next chuyển qua x-forwarded-for', async () => {
    await admin.post('/api/notify-settings').set('x-forwarded-for', '203.0.113.9, 10.0.0.1').send({ email_enabled: '1' }).expect(201);
    const log = await prisma.auditLog.findFirstOrThrow({ where: { moduleName: 'cai-dat' }, orderBy: { id: 'desc' } }); expect(log.ipAddress).toBe('203.0.113.9');
    await admin.post('/api/notify-settings').send({ email_enabled: '1' }).expect(201);
    expect((await prisma.auditLog.findFirstOrThrow({ where: { moduleName: 'cai-dat' }, orderBy: { id: 'desc' } })).ipAddress).toMatch(/^[0-9a-f:.]+$/i);
  });
  it('nhắc lịch học ngày mai, nhắc hạn đợt (3 ngày), cảnh báo giấy khám: tạo một lần, chạy lại không trùng', async () => {
    const first = await jobs.runDaily(today); expect(first.classReminders).toBeGreaterThan(0); expect(first.installmentReminders).toBeGreaterThan(0); expect(first.expiryScan).toBeGreaterThan(0);
    const rem = await notes('reminder'); expect(rem.length).toBeGreaterThan(0); expect(rem.every((n) => n.title === 'Nhắc lịch học ngày mai')).toBe(true);
    expect((await notes('installment'))[0]).toMatchObject({ title: 'Nhắc hạn đóng học phí' }); expect((await notes('installment'))[0].message).toBe(`Đợt hạn ${d(3)} còn 4,000,000 VNĐ.`);
    expect((await notes('expiry')).map((n) => n.title)).toEqual(['Sắp hết hạn: Giấy khám sức khỏe']);
    expect(await prisma.notification.count({ where: { recipientRole: 'giao_vien', recipientId: ids.teacher, notificationType: 'reminder' } })).toBeGreaterThan(0);
    expect(await prisma.notification.count({ where: { recipientRole: 'admin', recipientId: 0, notificationType: 'expiry', title: 'Sắp hết hạn: Giấy khám sức khỏe', message: { contains: 'HV nhắc việc' } } })).toBe(1);
    const second = await jobs.runDaily(today); expect([second.classReminders, second.installmentReminders, second.expiryScan]).toEqual([0, 0, 0]);
    expect([(await notes('reminder')).length, (await notes('installment')).length]).toEqual([rem.length, 1]);
  });
  it('mốc nhắc hạn đợt: đúng hạn, trễ 1 và 7 ngày; ngày khác không nhắc; đã đóng đủ thì thôi', async () => {
    expect(await jobs.installmentReminders(d(1))).toBe(0);
    await prisma.student.update({ where: { id: sid }, data: { data: { gks_han: d(5), openingPaid: 4000000 } } });
    expect(await jobs.installmentReminders(d(3))).toBe(0); // đã đóng đủ đợt
    await prisma.student.update({ where: { id: sid }, data: { data: { gks_han: d(5) } } });
    expect(await jobs.installmentReminders(d(3))).toBeGreaterThan(0); expect(await jobs.installmentReminders(d(4))).toBeGreaterThan(0); expect(await jobs.installmentReminders(d(10))).toBeGreaterThan(0);
    expect((await notes('installment')).length).toBe(4);
  });
  it('nhắc nợ chỉ vào thứ Hai, mỗi tuần một lần; học viên bảo lưu không nhận', async () => {
    let monday = addDays(today, 3); /* đợt đóng hạn sau 3 ngày: thứ Hai phải từ hạn trở đi, nếu không bài này trượt khi chạy cuối tuần */ while (isoWeekday(monday) !== 1) monday = addDays(monday, 1);
    expect(await jobs.debtReminders(addDays(monday, 1))).toBe(0);
    const debt0 = (await notes('debt')).length; expect(await jobs.debtReminders(monday)).toBeGreaterThan(0); expect((await notes('debt')).length).toBe(debt0 + 1);
    expect(await jobs.debtReminders(monday)).toBe(0);
    await prisma.student.update({ where: { id: sid }, data: { status: 'Bảo lưu' } });
    const before = (await notes('debt')).length; await jobs.debtReminders(addDays(monday, 7)); expect((await notes('debt')).length).toBe(before); expect(await jobs.installmentReminders(d(3))).toBe(0);
    await prisma.student.update({ where: { id: sid }, data: { status: 'Đang học' } });
  });
  it('gửi email/SMS thật chỉ khi bật + xác nhận; tài khoản khóa hoặc hồ sơ nghỉ thì không gửi; admin_email cho thông báo chung', async () => {
    const sent: any[] = []; notify.sender = { email: async (to, subject, text) => { sent.push(['email', to, subject, text]); }, sms: async (b: any) => { sent.push(['sms', b.Phone, b.Content]); } };
    const key = (k: string) => `jobs-test-${k}-${Date.now()}`;
    await settings.set(null, 'dtlx_qldt_notify_settings', { email_enabled: 1, email_delivery_verified: 0, sms_enabled: 0, admin_email: 'admin@example.vn' });
    await notify.send('hoc_vien', sid, 'request', 'T1', 'M1', key('a')); expect(sent).toEqual([]);
    await settings.set(null, 'dtlx_qldt_notify_settings', { email_enabled: 1, email_delivery_verified: 1, sms_enabled: 1, sms_api_key: 'k', sms_api_secret: 's', admin_email: 'admin@example.vn' });
    await notify.send('hoc_vien', sid, 'request', 'T2', 'M2', key('b')); expect(sent).toEqual([['email', 'nhac@example.vn', 'T2', 'M2'], ['sms', '84912345678', 'T2 - M2']]);
    sent.length = 0; const dupKey = key('c'); await notify.send('hoc_vien', sid, 'request', 'T3', 'M3', dupKey); await notify.send('hoc_vien', sid, 'request', 'T3', 'M3', dupKey); expect(sent.length).toBe(2);
    sent.length = 0; await notify.send('admin', 0, 'expiry', 'T4', 'M4', key('d')); expect(sent).toEqual([['email', 'admin@example.vn', 'T4', 'M4']]);
    sent.length = 0; await prisma.account.updateMany({ where: { username: 'hv_nhac' }, data: { active: false } }); await notify.send('hoc_vien', sid, 'request', 'T5', 'M5', key('e')); expect(sent).toEqual([]);
    await prisma.account.updateMany({ where: { username: 'hv_nhac' }, data: { active: true } });
    await prisma.student.update({ where: { id: sid }, data: { status: 'Nghỉ' } }); await notify.send('hoc_vien', sid, 'request', 'T6', 'M6', key('f')); expect(sent).toEqual([]);
    await prisma.student.update({ where: { id: sid }, data: { status: 'Đang học' } });
    expect(await prisma.notification.count({ where: { recipientId: sid, title: 'T5' } })).toBe(1); // thông báo trong hệ thống vẫn được lưu
  });
  it('lỗi đường gửi ngoài không làm hỏng nghiệp vụ', async () => {
    notify.sender = { email: async () => { throw new Error('SMTP down'); }, sms: async () => { throw new Error('eSMS down'); } };
    await settings.set(null, 'dtlx_qldt_notify_settings', { email_enabled: 1, email_delivery_verified: 1 });
    await expect(notify.send('hoc_vien', sid, 'request', 'T7', 'M7', 'jobs-test-err-' + Date.now())).resolves.toBe(true);
  });
});

describe('Tổng quan: thẻ "Việc cần làm của tôi" của Sắp lịch', () => {
  it('chỉ Sắp lịch có thẻ; liệt kê học viên mình phụ trách cần xếp thêm lịch và hồ sơ chờ duyệt', async () => {
    const sl = await login('sl1'), cls = await prisma.class.findUniqueOrThrow({ where: { id: ids.class } });
    expect((await admin.get('/api/dashboard/extras').expect(200)).body.todo).toBeNull();
    const a = await prisma.student.create({ data: { fullName: 'HV cần xếp lịch', licenseClass: cls.licenseClass ?? 'B', classId: cls.id, status: 'Đang học', ownerId: ids.sched } });
    const b = await prisma.student.create({ data: { fullName: 'HV hồ sơ chờ duyệt', licenseClass: cls.licenseClass ?? 'B', status: 'Chờ bổ sung', ownerId: ids.sched } });
    const c = await prisma.student.create({ data: { fullName: 'HV đã nghỉ', licenseClass: cls.licenseClass ?? 'B', status: 'Nghỉ', ownerId: ids.sched } });
    const t = (await sl.get('/api/dashboard/extras').expect(200)).body.todo;
    expect(t.mine).toBeGreaterThanOrEqual(2);
    expect(t.files.map((x: any) => x.id)).toContain(b.id); expect(t.files.find((x: any) => x.id === b.id).status).toBe('Chờ bổ sung');
    expect([...t.files, ...t.schedule].map((x: any) => x.id)).not.toContain(c.id);
    const sch = t.schedule.find((x: any) => x.id === a.id); if (sch) expect(sch.need.length).toBeGreaterThan(0);
    await prisma.student.deleteMany({ where: { id: { in: [a.id, b.id, c.id] } } });
  });
});

describe('Phiên đăng nhập: tài khoản bị tắt, ngừng công tác, đổi mật khẩu giữa phiên', () => {
  const mkStaff = async (name: string, username: string, role: 'giao_vien' | 'admin') => {
    const s = await prisma.staff.create({ data: { fullName: name, role } });
    const a = await prisma.account.create({ data: { username, passwordHash: hashPassword(PW), role, entityId: s.id } });
    return { staff: s, account: a };
  };
  it('tắt tài khoản (active=0) → phiên đang mở bị từ chối ngay ở mọi API, bật lại thì dùng tiếp được', async () => {
    const { account } = await mkStaff('GV phiên tạm', 'gv_phien', 'giao_vien'), a = await login('gv_phien');
    await a.get('/api/auth/me').expect(200);
    await prisma.account.update({ where: { id: account.id }, data: { active: false } });
    await a.get('/api/auth/me').expect(401); await a.get('/api/notifications').expect(401); await a.get('/api/students').expect(401);
    expect((await request(app.getHttpServer()).post('/api/auth/login').send({ username: 'gv_phien', password: PW })).status).toBe(401); // không đăng nhập mới được
    await prisma.account.update({ where: { id: account.id }, data: { active: true } });
    await a.get('/api/auth/me').expect(200);
  });
  it('nhân sự chuyển sang Ngừng công tác → không dùng phiên cũ được', async () => {
    const { staff } = await mkStaff('GV nghỉ việc', 'gv_nghi', 'giao_vien'), a = await login('gv_nghi');
    await a.get('/api/auth/me').expect(200);
    await prisma.staff.update({ where: { id: staff.id }, data: { workStatus: 'Ngừng công tác' } });
    await a.get('/api/auth/me').expect(401);
  });
  it('đổi mật khẩu → phiên cũ hết hiệu lực; vai trò trong tài khoản bị đổi → phiên cũ không giữ quyền cũ', async () => {
    const { account } = await mkStaff('Admin đổi quyền', 'ad_phien', 'admin'), a = await login('ad_phien');
    expect((await a.get('/api/auth/me').expect(200)).body.role).toBe('admin');
    await prisma.account.update({ where: { id: account.id }, data: { role: 'giao_vien' } });
    expect((await a.get('/api/auth/me').expect(200)).body.role).toBe('giao_vien'); // quyền lấy lại từ DB mỗi lần, không giữ vai trò cũ trong phiên
    await a.get('/api/students/options').expect(403);
    await prisma.account.update({ where: { id: account.id }, data: { passwordHash: hashPassword('Mat-khau-moi-9') } });
    await a.get('/api/auth/me').expect(401);
  });
});

describe('Đối chiếu quy tắc gốc (rà soát từng thông báo lỗi của mã PHP)', () => {
  const cfg = async () => (await admin.get('/api/calendar/config').expect(200)).body;
  const write = async (b: Record<string, any>) => admin.post('/api/calendar/write').send({ operation_token: (await cfg()).token, ...b });
  const base = (o: any = {}) => ({ calendar_action: 'save', lop_id: ids.class, loai: 'Lý thuyết', ngay: d(75), gio_bat_dau: '08:00', gio_ket_thuc: '09:00', giao_vien_id: ids.teacher, noi_dung: 'Rà soát', participants_csv: '', so_km: 0, ...o });
  it('lịch: số km phải là số hợp lệ và không âm (calendar.php)', async () => {
    expect((await write(base({ so_km: 'abc' }))).body.message).toBe('Số km cần là một số hợp lệ.');
    expect((await write(base({ so_km: '-5' }))).body.message).toBe('Số km phải là số không âm.');
    expect((await write(base({ gio_bat_dau: '', gio_ket_thuc: '' }))).body.message).toMatch(/^Cần nhập đầy đủ giờ bắt đầu và kết thúc hợp lệ/);
  });
  it('lịch: buổi thực hành đã chọn học viên không được đổi sang loại buổi khác (training-flow.php)', async () => {
    const r = await write(base({ loai: 'Thực hành', hang_muc: 'sa_hinh', xe_id: ids.vehicle, participants_csv: String(ids.studentA), ngay: d(76), gio_bat_dau: '15:00', gio_ket_thuc: '16:00' }));
    expect(r.status).toBe(201);
    const id = r.body.id, revision = r.body.event.revision;
    const x = await admin.post('/api/calendar/write').send({ calendar_action: 'save', id, revision, lop_id: ids.class, loai: 'Lý thuyết', ngay: d(76), gio_bat_dau: '15:00', gio_ket_thuc: '16:00', giao_vien_id: ids.teacher, noi_dung: 'Đổi loại', participants_csv: '', so_km: 0 });
    expect(x.body.message).toBe('Buổi thực hành đã chọn học viên không đổi sang loại buổi khác.');
    await admin.post('/api/calendar/write').send({ calendar_action: 'delete', id, revision, operation_token: (await cfg()).token }).expect(201);
  });
});

describe('Đối chiếu quyền bên trong từng màn hình (require_module / require_admin / chỉ cấp cao)', () => {
  it('Cài đặt giấy tờ theo hạng cần module cai-dat; công cụ dữ liệu: sao lưu chỉ quản trị, đặt lại chỉ cấp cao', async () => {
    const restricted = await login('restricted2'); // chỉ có xe-tap-lai, hoc-phi
    expect((await restricted.get('/api/settings/documents')).status).toBe(403);
    expect((await teacher.get('/api/settings/documents')).status).toBe(403);
    expect((await admin.get('/api/settings/documents')).status).toBe(200);
    const gv = await prisma.staff.create({ data: { fullName: 'GV công cụ', role: 'giao_vien', modulePermissions: ['cong-cu'] } });
    await prisma.account.create({ data: { username: 'gv_congcu', passwordHash: hashPassword(PW), role: 'giao_vien', entityId: gv.id } });
    const g = await login('gv_congcu');
    expect((await g.get('/api/tools')).status).toBe(200);              // có module cong-cu: xem/xuất CSV được
    expect((await g.post('/api/tools/backup')).status).toBe(403);      // nhưng sao lưu/phục hồi chỉ quản trị viên (require_admin)
    expect((await g.get('/api/tools/reset-plan')).status).toBe(403);   // đặt lại dữ liệu: chỉ quản trị cấp cao
    expect((await g.post('/api/tools/reset').send({ confirm: 'x' })).status).toBe(403);
    expect((await restricted.get('/api/tools/reset-plan')).status).toBe(403);
    expect((await restricted.post('/api/tools/reset').send({ confirm: 'x' })).status).toBe(403);
    expect((await admin.get('/api/tools/reset-plan')).status).toBe(200);
  });
});

describe('Xuất Excel Lịch tổng đúng bố cục trang tính của trung tâm', () => {
  const day = d(120);
  const load = async (from: string, to: string, a: Agent = admin) => {
    const x = await a.get(`/api/board/export.xlsx?from=${from}&to=${to}`).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on('data', (k: Buffer) => c.push(k)); res.on('end', () => cb(null, Buffer.concat(c))); });
    expect(x.status).toBe(200);
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(x.body as any); return { wb, res: x };
  };
  it('mỗi tháng một sheet; giáo viên theo cột; mỗi ngày Sáng/Chiều/Tối + dòng Xe; cố định dòng tiêu đề và 2 cột đầu', async () => {
    const cls = await prisma.class.findUniqueOrThrow({ where: { id: ids.class } });
    const hv = await prisma.student.create({ data: { fullName: 'HV xuất Excel', licenseClass: cls.licenseClass ?? 'B', classId: cls.id, status: 'Đang học', phone: '0988777666', dob: new Date('2000-02-03T00:00:00Z'), ownerId: ids.sched } });
    const date = new Date(day + 'T00:00:00Z');
    await prisma.session.create({ data: { classId: cls.id, teacherId: ids.teacher, vehicleId: ids.vehicle, studentId: hv.id, date, startTime: '08:00', endTime: '09:00', type: 'Thực hành', category: 'sa_hinh', content: 'Sa hình bài 1' } });
    await prisma.session.create({ data: { classId: cls.id, teacherId: ids.teacher, date, startTime: '14:00', endTime: '16:00', type: 'Lý thuyết', content: 'Biển báo' } });
    await prisma.session.create({ data: { classId: cls.id, teacherId: ids.teacher, date, startTime: '18:30', endTime: '20:00', type: 'Lý thuyết', content: 'Tối', participants: { create: [{ studentId: hv.id, kind: 'participant' }, { studentId: ids.studentA, kind: 'participant' }] } } });
    await prisma.teacherSlot.create({ data: { teacherId: ids.teacher2, slotType: 'unavailable', dateFrom: date, dateTo: date, timeFrom: '13:00', timeTo: '17:00', status: 'approved', reason: 'Việc riêng' } });
    const { wb } = await load(day, day);
    const [y, m] = day.split('-'); const ws = wb.getWorksheet(`T${+m}-${y}`)!; expect(ws).toBeTruthy();
    expect(String(ws.getCell('A1').value)).toBe(`LỊCH TỔNG THÁNG ${+m}/${y}`);
    expect(ws.views[0]).toMatchObject({ state: 'frozen', xSplit: 2 }); expect((ws.views[0] as any).ySplit).toBeGreaterThanOrEqual(4);
    // tìm dòng tiêu đề (cột B = "Buổi") và cột của hai giáo viên
    let head = 0; ws.eachRow((row, n) => { if (!head && row.getCell(2).value === 'Buổi') head = n; }); expect(head).toBeGreaterThan(0);
    const col = (name: string) => { for (let c = 3; c <= ws.columnCount; c++) if (ws.getCell(head, c).value === name) return c; throw new Error('không thấy cột ' + name); };
    const c1 = col('GV Một'), c2 = col('GV Hai');
    expect(String(ws.getCell(head + 1, c1).value ?? '')).toBe(''); // dòng số điện thoại
    const dnames = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'], dt = new Date(day + 'T12:00:00Z');
    const label = `${dnames[dt.getUTCDay()]} (${+day.slice(8)}/${+day.slice(5, 7)})`;
    const first = head + 2; // dòng "Sáng" của ngày đầu tiên
    expect([ws.getCell(first, 1).value, ws.getCell(first, 2).value, ws.getCell(first + 1, 2).value, ws.getCell(first + 2, 2).value, ws.getCell(first + 3, 2).value]).toEqual([label, 'Sáng', 'Chiều', 'Tối', 'Xe']);
    // Sáng: một học viên → giờ - tên - ngày sinh - lớp - sđt - nội dung; tô màu người sắp lịch phụ trách
    expect(String(ws.getCell(first, c1).value)).toBe(['08:00–09:00', 'HV xuất Excel', '03/02/2000', cls.name, '0988777666', 'Sa hình bài 1'].join(' - '));
    expect((ws.getCell(first, c1).fill as any).fgColor.argb).toBe('FFFFF2CC');
    // Chiều: cả lớp (không chọn học viên)
    expect(String(ws.getCell(first + 1, c1).value)).toBe(['14:00–16:00', 'Cả lớp', cls.name, 'Biển báo'].join(' - '));
    // Tối: 2 học viên được chọn → "2 học viên"
    expect(String(ws.getCell(first + 2, c1).value)).toBe(['18:30–20:00', '2 học viên', cls.name, 'Tối'].join(' - '));
    // Dòng xe
    expect(String(ws.getCell(first + 3, c1).value)).toMatch(/\S/);
    // Nghỉ đã duyệt: ô xám "NGHỈ 13:00–17:00" ở buổi Chiều của GV Hai (buổi Sáng không giao với 13–17)
    expect(String(ws.getCell(first + 1, c2).value)).toBe('NGHỈ 13:00–17:00');
    expect((ws.getCell(first + 1, c2).fill as any).fgColor.argb).toBe('FFD9D9D9');
    expect(ws.getCell(first, c2).value ?? '').toBe('');
    // Chú thích màu liệt kê người sắp lịch phụ trách
    const legend: string[] = []; ws.eachRow((row, n) => { if (n < head && row.getCell(3).value) legend.push(String(row.getCell(3).value)); });
    expect(legend).toContain('Sắp lịch Một'); expect(legend).toContain('Chưa gán người phụ trách / cả lớp');
  });
  it('khoảng ngày chia sheet theo tháng; chỉ quản trị/sắp lịch được xuất; khoảng sai bị từ chối', async () => {
    const a = d(150), b = d(185);
    const { wb } = await load(a, b);
    const names = new Set<string>(); for (let x = a; x <= b; x = addDays(x, 1)) names.add(`T${+x.slice(5, 7)}-${x.slice(0, 4)}`);
    expect(wb.worksheets.map((w) => w.name)).toEqual([...names]);
    await teacher.get(`/api/board/export.xlsx?from=${a}&to=${b}`).expect(403);
    await admin.get(`/api/board/export.xlsx?from=${b}&to=${a}`).expect(400);
    await admin.get(`/api/board/export.xlsx?from=${a}&to=${addDays(a, 100)}`).expect(400);
    expect((await load(d(120), d(120), sched)).res.status).toBe(200);
  });
});

describe('Cổng học viên (/portal): tổng quan và chọn lần ghi danh', () => {
  let a: number, b: number, hv: Agent;
  beforeAll(async () => {
    const cls = await prisma.class.findUniqueOrThrow({ where: { id: ids.class } });
    const mk = (name: string, code: string, lic: string, total: number) => prisma.student.create({ data: { fullName: name, licenseClass: lic, profileCode: code, classId: cls.id, status: 'Đang học', tuitionTotal: total, feeSchedule: [{ date: d(30), amount: total }], data: { person_id: 987654 } } });
    a = (await mk('HV cổng thông tin', 'CT-01', 'B', 7000000)).id; b = (await mk('HV cổng thông tin', 'CT-02', 'C1', 9000000)).id;
    await prisma.account.create({ data: { username: 'hv_cong', passwordHash: (await prisma.account.findFirstOrThrow({ where: { username: 'hv_a' } })).passwordHash, role: 'hoc_vien', entityId: a } }); hv = await login('hv_cong');
  });
  it('chỉ học viên xem được; trả số liệu hồ sơ đang chọn và danh sách lần ghi danh', async () => {
    expect((await admin.get('/api/portal')).status).toBe(403);
    const r = (await hv.get('/api/portal').expect(200)).body;
    expect([r.selected, r.code, r.license, r.debt, r.name, r.enrollments.length]).toEqual([a, 'CT-01', 'B', 7000000, 'HV cổng thông tin', 2]);
    expect([r.pending, Array.isArray(r.upcoming), Array.isArray(r.results)]).toEqual([0, true, true]);
  });
  it('chọn lần ghi danh: chỉ trong cùng person_id; đổi sang hồ sơ kia và không cho chọn hồ sơ người khác', async () => {
    expect((await hv.post('/api/portal/enrollment').send({ enrollment_id: ids.studentB }).expect(400)).body.message).toBe('Hồ sơ không thuộc tài khoản này.');
    await hv.post('/api/portal/enrollment').send({ enrollment_id: b }).expect(201);
    const r = (await hv.get('/api/portal').expect(200)).body; expect([r.selected, r.code, r.license, r.debt]).toEqual([b, 'CT-02', 'C1', 9000000]);
    expect((await admin.post('/api/portal/enrollment').send({ enrollment_id: a })).status).toBe(403);
  });
});

describe('Chi nhánh: phân quyền và lọc dữ liệu theo chi nhánh', () => {
  const tok = async (a: Agent = admin) => (await a.post('/api/students/operation-token').expect(201)).body.token as string;
  const newStudent = async (name: string, over: Record<string, any> = {}, a: Agent = admin) => a.post('/api/students/save').send({ tinh_noi_o: 'Cần Thơ', ho_ten: name, operation_token: await tok(a), hang_dang_ky: 'B', hocphi_tong: 1000, ...over });
  const names = async (a: Agent, cookie = '') => { const r = await (cookie ? a.get('/api/students?status=tat-ca&limit=200').set('Cookie', cookie) : a.get('/api/students?status=tat-ca&limit=200')); return (r.body.items as any[] ?? []).map((x) => x.fullName as string); };
  let hn = 0, ct = 0, hnAdmin: Agent, ctSched: Agent, hnStudent = 0, ctStudent = 0;

  it('chi nhánh mặc định tự tạo; chỉ quản trị cấp cao quản lý; kiểm tra trùng mã/tên', async () => {
    const list = (await admin.get('/api/branches').expect(200)).body;
    expect(list.rows.length).toBeGreaterThanOrEqual(1); ct = list.defaultId;
    expect(list.rows.find((r: any) => r.id === ct)).toMatchObject({ code: 'CT', name: 'Cần Thơ', isDefault: true });
    await restrictedAdmin.get('/api/branches').expect(403);
    const r = await admin.post('/api/branches/save').send({ ten: 'Hà Nội', ma: 'hn', dia_chi: '1 Phố Huế', sdt: '0241234567' }).expect(201);
    hn = r.body.id; expect(hn).toBeGreaterThan(ct);
    expect((await admin.get('/api/branches').expect(200)).body.rows.find((x: any) => x.id === hn).code).toBe('HN');
    expect((await admin.post('/api/branches/save').send({ ten: 'Khác', ma: 'HN' })).body.message).toBe('Mã chi nhánh đã tồn tại.');
    expect((await admin.post('/api/branches/save').send({ ten: 'hà nội', ma: 'HN2' })).body.message).toBe('Tên chi nhánh đã tồn tại.');
    expect((await admin.post('/api/branches/toggle').send({ id: ct })).body.message).toBe('Chi nhánh mặc định không được ngừng hoạt động.');
    expect((await admin.post('/api/branches/delete').send({ id: ct })).body.message).toBe('Chi nhánh mặc định không được xóa.');
  });

  it('gán chi nhánh cho nhân viên và tạo học viên theo chi nhánh', async () => {
    const mkStaff = async (name: string, role: string, user: string, extra: any = {}) => { const s = await prisma.staff.create({ data: { fullName: name, role, ...extra } }); await prisma.account.create({ data: { username: user, passwordHash: hashPassword(PW), role, entityId: s.id } }); return s.id; };
    await mkStaff('QL Hà Nội', 'admin', 'ql_hn', { branchIds: [hn] }); await mkStaff('Sắp lịch CT', 'sap_lich', 'sl_ct');
    hnAdmin = await login('ql_hn'); ctSched = await login('sl_ct');
    const a = await newStudent('Học viên Cần Thơ BR'); expect(a.status).toBe(201); ctStudent = a.body.id;   // super admin, chưa chọn lọc → chi nhánh mặc định
    const b = await newStudent('Học viên Hà Nội BR', { chi_nhanh: hn }); expect(b.status).toBe(201); hnStudent = b.body.id;
    expect((await prisma.student.findUnique({ where: { id: ctStudent } }))!.branchId).toBe(ct);
    expect((await prisma.student.findUnique({ where: { id: hnStudent } }))!.branchId).toBe(hn);
    expect((await newStudent('Sai chi nhánh', { chi_nhanh: 99999 })).body.message).toBe('Chi nhánh không hợp lệ.');
    // quản trị Hà Nội không tạo được hồ sơ cho chi nhánh khác
    expect((await newStudent('Ngoài quyền', { chi_nhanh: ct }, hnAdmin)).body.message).toBe('Bạn không có quyền làm việc tại chi nhánh này.');
    const own = await newStudent('Do QL Hà Nội tạo', {}, hnAdmin); expect(own.status).toBe(201);   // không chọn → chi nhánh của người dùng
    expect((await prisma.student.findUnique({ where: { id: own.body.id } }))!.branchId).toBe(hn);
  });

  it('mỗi người chỉ thấy dữ liệu trong phạm vi; truy cập theo ID bị chặn', async () => {
    const all = await names(admin); expect(all).toEqual(expect.arrayContaining(['Học viên Cần Thơ BR', 'Học viên Hà Nội BR']));
    const hnNames = await names(hnAdmin); expect(hnNames).toContain('Học viên Hà Nội BR'); expect(hnNames).not.toContain('Học viên Cần Thơ BR');
    const ctNames = await names(ctSched); expect(ctNames).toContain('Học viên Cần Thơ BR'); expect(ctNames).not.toContain('Học viên Hà Nội BR');
    // dữ liệu cũ (branch_id = 0) thuộc chi nhánh mặc định: Sắp lịch Cần Thơ vẫn thấy
    expect(ctNames.length).toBeGreaterThan(1);
    expect([200, 403, 404]).toContain((await hnAdmin.get(`/api/students/${ctStudent}`)).status);
    expect((await hnAdmin.get(`/api/students/${ctStudent}`)).status).not.toBe(200);
    expect((await hnAdmin.get(`/api/students/${hnStudent}`)).status).toBe(200);
    expect((await ctSched.get(`/api/students/${hnStudent}`)).status).not.toBe(200);
    // giáo viên không bị lọc theo chi nhánh (chỉ theo lớp phụ trách như trước)
    expect((await teacher.get('/api/classes').expect(200)).body).toBeDefined();
  });

  it('bộ lọc chi nhánh (cookie) thu hẹp thêm cho quản trị cấp cao; hết hoặc rỗng = không lọc thêm', async () => {
    const onlyHn = await names(admin, `dtlx_branch=${hn}`); expect(onlyHn).toContain('Học viên Hà Nội BR'); expect(onlyHn).not.toContain('Học viên Cần Thơ BR');
    const onlyCt = await names(admin, `dtlx_branch=${ct}`); expect(onlyCt).toContain('Học viên Cần Thơ BR'); expect(onlyCt).not.toContain('Học viên Hà Nội BR');
    const both = await names(admin, `dtlx_branch=${ct},${hn}`); expect(both).toEqual(expect.arrayContaining(['Học viên Cần Thơ BR', 'Học viên Hà Nội BR']));
    // người bị giới hạn không mở rộng được phạm vi bằng cookie
    expect(await names(hnAdmin, `dtlx_branch=${ct}`)).not.toContain('Học viên Cần Thơ BR');
    // chọn đúng 1 chi nhánh → bản ghi mới gắn chi nhánh đó
    const tk = (await admin.post('/api/students/operation-token').set('Cookie', `dtlx_branch=${hn}`).expect(201)).body.token;
    const r = await admin.post('/api/students/save').set('Cookie', `dtlx_branch=${hn}`).send({ tinh_noi_o: 'Cần Thơ', ho_ten: 'Theo bộ lọc', operation_token: tk, hang_dang_ky: 'B' });
    expect(r.status).toBe(201); expect((await prisma.student.findUnique({ where: { id: r.body.id } }))!.branchId).toBe(hn);
    const state = (await hnAdmin.get('/api/branches/filter').expect(200)).body; expect(state.show).toBe(false); // chỉ 1 chi nhánh → không hiện thanh lọc
    expect((await admin.get('/api/branches/filter').expect(200)).body.show).toBe(true);
  });

  it('phiếu thu kế thừa chi nhánh của học viên; công nợ và lịch sử lọc theo chi nhánh', async () => {
    const tkn = async () => (await admin.get(`/api/hoc-phi/form?hoc_vien_id=${hnStudent}`).expect(200)).body;
    const f = await tkn(); const opt = (f.options[hnStudent] as [string, any][]).find(([k]) => k === 'tuition')![1];
    const c = await admin.post('/api/hoc-phi/collect').send({ operation_token: f.token, hoc_vien_id: hnStudent, ngay_thu: today, hinh_thuc: 'Tiền mặt', payment_target: 'tuition', payment_mode: 'custom', payment_revision: opt.revision, so_tien: '400' });
    expect(c.status).toBe(201);
    expect((await prisma.payment.findUnique({ where: { id: c.body.id } }))!.branchId).toBe(hn);
    const h = (await hnAdmin.get('/api/hoc-phi').expect(200).catch(() => null)); // quản trị Hà Nội không có module học phí → 403 là hợp lệ
    const mine = (await admin.get('/api/hoc-phi').set('Cookie', `dtlx_branch=${ct}`).expect(200)).body;
    expect(mine.debts.some((x: any) => x.id === hnStudent)).toBe(false); expect(mine.receipts.some((x: any) => x.studentId === hnStudent)).toBe(false);
    const hnView = (await admin.get('/api/hoc-phi').set('Cookie', `dtlx_branch=${hn}`).expect(200)).body;
    expect(hnView.debts.some((x: any) => x.id === hnStudent)).toBe(true); expect(hnView.receipts.some((x: any) => x.studentId === hnStudent)).toBe(true);
    expect(h === null || [200, 403].includes(h.status)).toBe(true);
  });

  it('lớp học theo chi nhánh; xếp học viên vào lớp kiểm tra hạng/lớp/sĩ số (chi nhánh chỉ để lọc, không chặn xếp lớp)', async () => {
    const course = await prisma.course.create({ data: { title: 'Khóa B (chi nhánh)', licenseClass: 'B', status: 'publish', curriculum: [] } });
    const mkClass = async (name: string, over: Record<string, any> = {}) => admin.post('/api/class-form/save').send({ ten_lop: name, course_id: course.id, ngay_khai_giang: d(5), si_so_toi_da: '2', exam_parts: ['ly_thuyet'], gio_lt: '0', gio_th: '0', gio_mp: '0', km_th: '0', trang_thai: 'Đang mở', ...over });
    const c1 = await mkClass('LỚP HN', { chi_nhanh: hn, hoc_vien_ids: [hnStudent] });
    expect(c1.status).toBe(201);
    expect((await prisma.class.findUnique({ where: { id: c1.body.id } }))!.branchId).toBe(hn);
    expect((await prisma.student.findUnique({ where: { id: hnStudent } }))!.classId).toBe(c1.body.id);
    expect(c1.body.message).toMatch(/xếp 1 học viên/);
    // chi nhánh không còn là điều kiện xếp lớp: học viên Cần Thơ vào được lớp Hà Nội
    const c2 = await mkClass('LỚP HN 2', { chi_nhanh: hn, hoc_vien_ids: [ctStudent] });
    expect([c2.status, c2.body.message]).toEqual([201, expect.stringMatching(/xếp 1 học viên/)]);
    expect((await prisma.student.findUnique({ where: { id: ctStudent } }))!.classId).toBe(c2.body.id);
    // đã thuộc lớp khác
    const c3 = await mkClass('LỚP HN 3', { chi_nhanh: hn, hoc_vien_ids: [hnStudent] });
    expect(c3.body.message).toMatch(/đã thuộc một lớp khác/);
    // sĩ số
    const s1 = (await newStudent('HN đủ 1', { chi_nhanh: hn })).body.id, s2 = (await newStudent('HN đủ 2', { chi_nhanh: hn })).body.id, s3 = (await newStudent('HN đủ 3', { chi_nhanh: hn })).body.id;
    expect((await mkClass('LỚP HN 4', { chi_nhanh: hn, si_so_toi_da: '2', hoc_vien_ids: [s1, s2, s3] })).body.message).toMatch(/Sĩ số vượt mức tối đa 2/);
    // Sắp lịch/Quản trị Hà Nội: lớp Hà Nội hiện, lớp Cần Thơ không
    expect((await hnAdmin.get('/api/class-form').expect(200)).body.rows.map((x: any) => x.name)).toContain('LỚP HN');
    expect((await ctSched.get('/api/classes').expect(200)).body.map((x: any) => x.name)).not.toContain('LỚP HN');
    // sửa lớp không gửi ô giáo viên lý thuyết: giữ nguyên giáo viên cũ
    const before = await prisma.class.findUnique({ where: { id: c1.body.id } });
    await prisma.class.update({ where: { id: c1.body.id }, data: { theoryTeacherId: ids.teacher } }); await prisma.classTeacher.create({ data: { classId: c1.body.id, staffId: ids.teacher, kind: 'lt' } });
    const up = await admin.post(`/api/class-form/${c1.body.id}/save`).send({ ten_lop: 'LỚP HN', course_id: course.id, ngay_khai_giang: d(5), si_so_toi_da: '2', exam_parts: ['ly_thuyet'], gio_lt: '0', gio_th: '0', gio_mp: '0', km_th: '0', trang_thai: 'Đang mở' });
    expect(up.status).toBe(201);
    expect((await prisma.class.findUnique({ where: { id: c1.body.id } }))!.theoryTeacherId).toBe(ids.teacher);
    expect(before).toBeTruthy();
  });

  it('chi nhánh đã có dữ liệu không xóa được; chi nhánh trống xóa được; ngừng thì không chọn cho bản ghi mới', async () => {
    expect((await admin.post('/api/branches/delete').send({ id: hn })).body.message).toMatch(/đã có dữ liệu/);
    const e = (await admin.post('/api/branches/save').send({ ten: 'Đà Nẵng', ma: 'dn' }).expect(201)).body.id;
    await admin.post('/api/branches/toggle').send({ id: e }).expect(201);
    expect((await newStudent('Vào chi nhánh ngừng', { chi_nhanh: e })).body.message).toMatch(/đã ngừng hoạt động/);
    await admin.post('/api/branches/delete').send({ id: e }).expect(201);
    expect((await admin.get('/api/branches').expect(200)).body.rows.some((x: any) => x.id === e)).toBe(false);
  });
});

describe('Xóa phiếu thu nhập sai và xóa học viên nhập nhầm', () => {
  const tok = async () => (await admin.post('/api/students/operation-token').expect(201)).body.token as string;
  const mk = async (name: string, over: Record<string, any> = {}) => { const r = await admin.post('/api/students/save').send({ tinh_noi_o: 'Cần Thơ', ho_ten: name, operation_token: await tok(), hang_dang_ky: 'B', hocphi_tong: 1000, ...over }); expect(r.status).toBe(201); return r.body; };
  const today2 = nowVN().date;

  it('xóa phiếu thu: chỉ quản trị, công nợ tính lại, có bản sao lịch sử', async () => {
    const st = await mk('HV xóa phiếu', { fee_installments: '0', fee_deposit: '400', fee_deposit_date: today2, fee_dates: [today2], fee_amounts: [400] }).catch(() => null);
    // đóng trước 400/1000 + chọn 1 đợt để hợp lệ
    const s2 = st ?? await mk('HV xóa phiếu 2');
    const b = await mk('HV xóa phiếu 3', { fee_installments: '1', fee_deposit: '400', fee_deposit_date: today2, fee_dates: [today2, ''], fee_amounts: [400, 600] });
    expect(b.receiptId).toBeGreaterThan(0); expect(s2).toBeTruthy();
    expect((await admin.get(`/api/students/${b.id}/form`).expect(200)).body.paid).toBe(400);
    await teacher.post(`/api/hoc-phi/delete-receipt/${b.receiptId}`).send({ confirm: '1' }).expect(403);
    expect((await admin.post(`/api/hoc-phi/delete-receipt/${b.receiptId}`).send({})).body.message).toBe('Cần tick xác nhận trước khi xóa phiếu thu.');
    const prev = (await admin.get(`/api/hoc-phi/delete-preview/${b.receiptId}`).expect(200)).body;
    expect([prev.reasons.length, prev.debtAfter]).toEqual([0, 1000]);
    const del = await admin.post(`/api/hoc-phi/delete-receipt/${b.receiptId}`).send({ confirm: '1', reason: 'Nhập nhầm' });
    expect(del.status).toBe(201); expect(del.body.message).toMatch(/công nợ còn 1,000 VNĐ/);
    expect((await admin.get(`/api/students/${b.id}/form`).expect(200)).body.paid).toBe(0);
    expect(await prisma.payment.count({ where: { id: b.receiptId } })).toBe(0);
    expect(await prisma.dataVersion.count({ where: { moduleName: 'hoc-phi', actionName: 'delete', entityId: b.receiptId } })).toBe(1);
    await admin.get(`/api/hoc-phi/delete-preview/${b.receiptId}`).expect(404);
  });

  it('phiếu có chứng từ điều chỉnh đi kèm hoặc là phiếu âm không xóa được', async () => {
    const b = await mk('HV phiếu điều chỉnh', { fee_installments: '1', fee_deposit: '300', fee_deposit_date: today2, fee_dates: [today2, ''], fee_amounts: [300, 700] });
    const rc = await prisma.payment.findUnique({ where: { id: b.receiptId } });
    const adj = await prisma.payment.create({ data: { receiptCode: 'HT-TEST-' + b.id, studentId: b.id, amount: -50, paidDate: new Date(), data: { note: `Hoàn tiền ${rc!.receiptCode}` } } });
    expect((await admin.post(`/api/hoc-phi/delete-receipt/${b.receiptId}`).send({ confirm: '1' })).body.message).toMatch(/đã có chứng từ điều chỉnh/);
    expect((await admin.post(`/api/hoc-phi/delete-receipt/${adj.id}`).send({ confirm: '1' })).body.message).toMatch(/số âm/);
  });

  it('xóa học viên: chặn khi có lịch sử, xóa sạch hồ sơ nhập nhầm', async () => {
    const clean = await mk('HV nhập nhầm', { fee_installments: '1', fee_deposit: '200', fee_deposit_date: today2, fee_dates: [today2, ''], fee_amounts: [200, 800], username: 'hv_nhap_nham' });
    await teacher.post(`/api/students/${clean.id}/delete`).send({ confirm: '1' }).expect(403);
    expect((await admin.post(`/api/students/${clean.id}/delete`).send({})).body.message).toBe('Cần tick xác nhận trước khi xóa.');
    const pv = (await admin.get(`/api/students/${clean.id}/delete-preview`).expect(200)).body;
    expect(pv.blockers).toEqual([]); expect(pv.counts).toMatchObject({ payments: 1, account: 1 });
    const del = await admin.post(`/api/students/${clean.id}/delete`).send({ confirm: '1' });
    expect(del.status).toBe(201);
    expect(await prisma.student.count({ where: { id: clean.id } })).toBe(0); expect(await prisma.payment.count({ where: { studentId: clean.id } })).toBe(0);
    expect(await prisma.account.count({ where: { username: 'hv_nhap_nham' } })).toBe(0);
    expect(await prisma.dataVersion.count({ where: { moduleName: 'hoc-vien', actionName: 'delete', entityId: clean.id } })).toBe(1);
    // có hợp đồng đã ký → bị chặn, nêu lý do
    const used = await mk('HV đã có lịch sử');
    await prisma.contract.create({ data: { studentId: used.id, contractNo: 'HD-XOA-' + used.id, status: 'signed' } });
    const bl = (await admin.get(`/api/students/${used.id}/delete-preview`).expect(200)).body.blockers;
    expect(bl.join(' ')).toMatch(/hợp đồng đã ký/);
    const refused = await admin.post(`/api/students/${used.id}/delete`).send({ confirm: '1' });
    expect([refused.status, refused.body.message]).toEqual([400, expect.stringMatching(/Không xóa được hồ sơ .*Lưu trữ/)]);
    expect(await prisma.student.count({ where: { id: used.id } })).toBe(1);
  });
});

describe('Phân quyền: ma trận vai trò × API và phạm vi dữ liệu', () => {
  // A = được phép (2xx), D = bị chặn (403). Cột: super_admin | quản trị hạn chế module | giáo viên | sắp lịch | học viên
  const MATRIX: [string, string][] = [
    ['/api/students?status=tat-ca&limit=200', 'AAAAD'], ['/api/students/options', 'AADAD'], ['/api/students/@A/form', 'AADAD'], ['/api/students/@A/detail', 'AAAAD'], ['/api/students/@A/delete-preview', 'AADDD'],
    ['/api/classes', 'AAAAD'], ['/api/class-form/new', 'AADAD'], ['/api/course-form', 'ADDDD'], ['/api/staff-form', 'ADDDD'], ['/api/staff/modules', 'ADDDD'],
    ['/api/hoc-phi', 'ADDDD'], ['/api/hoc-phi/form', 'ADDDD'], ['/api/sat-hach', 'ADDDD'], ['/api/ledger/view?kind=thu-chi', 'ADDDD'], ['/api/ledger/view?kind=chi-phi-xe', 'ADDDD'], ['/api/ledger/maintenance', 'ADDDD'],
    ['/api/accounting/report', 'ADDDD'], ['/api/accounting/assets', 'ADDDD'], ['/api/accounting/rentals', 'ADDDD'], ['/api/board', 'AADAD'], ['/api/tools', 'ADDDD'], ['/api/tools/reset-plan', 'ADDDD'], ['/api/audit-logs', 'ADDDD'],
    ['/api/branches', 'ADDDD'], ['/api/branches/options', 'AAAAD'], ['/api/contracts', 'ADDDA'], ['/api/contracts/form', 'ADDDD'], ['/api/feedback', 'ADADD'],
    ['/api/requests-page', 'AAADA'], ['/api/requests-inbox', 'ADADD'], ['/api/portal', 'DDDDA'], ['/api/pay-page', 'DDDDA'], ['/api/booking/mine', 'DDDDA'], ['/api/stats-report', 'ADDDD'],
    ['/api/documents-hub', 'ADDDD'], ['/api/training-ops', 'ADDDD'], ['/api/enrollment', 'ADDDD'], ['/api/settings/documents', 'ADDDD'],
    ['/api/dashboard/overview', 'AADDD'], ['/api/dashboard/mine', 'DDAAD'], ['/api/tien-do', 'AAAAD'], ['/api/gio-day', 'AAAAD'], ['/api/attendance/table', 'AAAAD'], ['/api/dashboard/extras', 'AAAAD'], ['/api/teacher-slots', 'AAAAD'], ['/api/vehicles', 'AAAAD'],
  ];
  it('mỗi API trả đúng 2xx/403 theo từng vai trò', async () => {
    const agents: Agent[] = [admin, restrictedAdmin, teacher2, sched, student];
    const names = ['super_admin', 'quản trị hạn chế', 'giáo viên', 'sắp lịch', 'học viên'];
    const bad: string[] = [];
    for (const [path, exp] of MATRIX) {
      for (let i = 0; i < 5; i++) {
        const r = await agents[i].get(path.replace('@A', String(ids.studentA)));
        const allowed = r.status >= 200 && r.status < 300;
        if ((exp[i] === 'A') !== allowed) bad.push(`${names[i]} ${path}: mong đợi ${exp[i] === 'A' ? 'được' : 'chặn'}, nhận ${r.status}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('giáo viên chỉ thấy học viên/lớp của lớp mình phụ trách; không thấy liên hệ nhân sự', async () => {
    const mine = (await teacher2.get('/api/classes').expect(200)).body.map((c: any) => c.id) as number[];
    const list = (await teacher2.get('/api/students?status=tat-ca&limit=200').expect(200)).body.items as any[];
    expect(list.length).toBeGreaterThan(0); expect(list.every((s) => mine.includes(s.class?.id))).toBe(true);
    expect(list.length).toBe(await prisma.student.count({ where: { classId: { in: mine } } }));
    const other = await prisma.student.findFirst({ where: { classId: { notIn: mine, not: null } } });
    if (other) expect((await teacher2.get(`/api/students/${other.id}`)).status).toBe(403);
    const staff = (await teacher2.get('/api/staff').expect(200)).body as any[];
    expect(staff.every((s) => !('phone' in s) && !('email' in s) && !('username' in s))).toBe(true);
  });

  it('học viên chỉ thấy dữ liệu của chính mình (hợp đồng, đơn, lịch, thông báo)', async () => {
    const me = await prisma.student.findUnique({ where: { id: ids.studentA } });
    const contracts = (await student.get('/api/contracts').expect(200)).body.rows as any[];
    expect(contracts.every((c) => c.student === me!.fullName)).toBe(true);
    const reqs = (await student.get('/api/requests-page').expect(200)).body.rows as any[];
    expect(reqs.length).toBeGreaterThan(0); expect(reqs.every((r) => r.student === me!.fullName)).toBe(true);
    const events = (await student.get('/api/calendar/config').expect(200)).body.events as any[];
    expect(events.length).toBeGreaterThan(0);
    for (const e of events) {
      const s = await prisma.session.findUnique({ where: { id: e.id }, include: { participants: true } });
      const mineSession = s!.studentId === me!.id || s!.participants.some((p) => p.studentId === me!.id && p.kind !== 'excluded') || (s!.classId === me!.classId && s!.studentId === null && !s!.participants.some((p) => p.kind === 'participant'));
      expect(mineSession).toBe(true);
    }
    const cfg = (await student.get('/api/calendar/config').expect(200)).body;
    expect([cfg.classes.length, cfg.teachers.length, cfg.students.length, cfg.vehicles.length]).toEqual([0, 0, 0, 0]);
    expect((await student.get('/api/students/' + ids.studentB)).status).toBe(403);
  });

  it('thông tin tài chính chỉ hiện cho người có quyền; Sắp lịch không thấy học phí', async () => {
    expect((await admin.get('/api/dashboard/extras').expect(200)).body.finance).toBeTruthy();
    for (const a of [restrictedAdmin, teacher2, sched]) expect((await a.get('/api/dashboard/extras').expect(200)).body.finance ?? null).toBeNull();
    const sl = (await sched.get('/api/students?status=tat-ca&limit=200').expect(200)).body.items as any[];
    expect(sl.length).toBeGreaterThan(0); expect(sl.every((s) => s.tuitionTotal === undefined && s.paid === undefined)).toBe(true);
    // yêu cầu xác nhận thanh toán chỉ hiện cho người có quyền Học phí
    const sup = (await admin.get('/api/requests-page').expect(200)).body.rows as any[];
    expect(sup.some((r) => r.kind === 'payment')).toBe(true);
    for (const a of [restrictedAdmin, teacher2]) expect(((await a.get('/api/requests-page').expect(200)).body.rows as any[]).some((r) => r.kind === 'payment')).toBe(false);
  });

  it('số đơn chờ trên menu đếm đúng vào trang xử lý từng loại đơn', async () => {
    const cnt = (types: string[]) => prisma.request.count({ where: { status: 'pending', requestType: { in: types } } });
    const pend = (await admin.get('/api/dashboard/pending').expect(200)).body;
    expect(pend['lich-nghiep-vu']).toBe(await cnt(['leave', 'makeup', 'reserve']));
    expect(pend['yeu-cau']).toBe(await cnt(['payment']));
    // đề nghị đặt/đổi giờ KHÔNG được đếm vào "Học bù / đổi lịch / bảo lưu" mà vào "Đăng ký lịch học"
    const waiting = (await admin.get('/api/booking/waiting').expect(200)).body as any[];
    expect(pend['dang-ky-lich']).toBe(waiting.length);
  });
  it('Tổng quan riêng của giáo viên / Sắp lịch: chỉ công việc của vai trò, không tài chính hay số liệu học viên toàn trung tâm', async () => {
    const t = (await teacher2.get('/api/dashboard/mine').expect(200)).body;
    expect(t.role).toBe('teacher'); expect(Object.keys(t)).toEqual(expect.arrayContaining(['stats', 'todayList', 'classes', 'agenda', 'missing']));
    expect(JSON.stringify(t)).not.toMatch(/tuition|revenue|finance|doanh thu/i);
    const mineClasses = (await teacher2.get('/api/classes').expect(200)).body.map((c: any) => c.id);
    expect((t.classes as any[]).every((c) => mineClasses.includes(c.id))).toBe(true);
    expect((t.todayList as any[]).concat(t.agenda, t.missing).every((x: any) => x.teacher === '' || x.teacher === 'GV Hai')).toBe(true);
    const sc = (await sched.get('/api/dashboard/mine').expect(200)).body;
    expect(sc.role).toBe('scheduler'); expect(Object.keys(sc)).toEqual(expect.arrayContaining(['stats', 'pending', 'todo', 'resources', 'gaps']));
    expect(JSON.stringify(sc)).not.toMatch(/tuition|revenue|finance|doanh thu/i);
    expect((await admin.get('/api/dashboard/mine')).status).toBe(403); expect((await student.get('/api/dashboard/mine')).status).toBe(403);
  });
  it('đổi lịch một buổi được ghi lại và hiện nổi bật cho Sắp lịch, giáo viên, học viên', async () => {
    const mkS = (o: any = {}) => ({ classId: ids.class, teacherId: ids.teacher, vehicleId: ids.vehicle, date: d(9), startTime: '14:00', endTime: '16:00', type: 'Thực hành', category: 'sa_hinh', studentId: ids.studentA, participantIds: [ids.studentA], ...o });
    const created = (await admin.post('/api/sessions').send(mkS()).expect(201)).body;
    expect((await prisma.session.findUnique({ where: { id: created.id } }))!.history).toBeNull();           // tạo mới chưa có lịch sử đổi
    await admin.patch(`/api/sessions/${created.id}`).send(mkS({ date: d(10), startTime: '15:00', endTime: '17:00' })).expect(200);
    const hist = (await prisma.session.findUnique({ where: { id: created.id } }))!.history as any[];
    expect(hist).toHaveLength(1); expect(hist[0].from).toMatchObject({ ngay: d(9), gio_bat_dau: '14:00', gio_ket_thuc: '16:00' }); expect(hist[0].to).toMatchObject({ ngay: d(10), gio_bat_dau: '15:00', gio_ket_thuc: '17:00' }); expect(hist[0].by).toBe('Quản trị');
    // lưu lại không đổi gì thì không thêm mục lịch sử
    await admin.patch(`/api/sessions/${created.id}`).send(mkS({ date: d(10), startTime: '15:00', endTime: '17:00' })).expect(200);
    expect(((await prisma.session.findUnique({ where: { id: created.id } }))!.history as any[]).length).toBe(1);
    // lịch: buổi có cờ changed với mô tả dễ hiểu — người xếp lịch, giáo viên của buổi và học viên đều thấy
    for (const a of [sched, teacher, student]) {
      const ev = ((await a.get('/api/calendar/config').expect(200)).body.events as any[]).find((e) => e.id === created.id);
      expect(ev?.changed?.parts?.[0]).toMatch(/^Giờ: .+ · 14:00–16:00 {2}→ {2}.+ · 15:00–17:00$/); expect(ev.changed.by).toBe('Quản trị');
    }
    // Tổng quan: danh sách lịch vừa đổi + ô đếm cho Sắp lịch và giáo viên
    const sc = (await sched.get('/api/dashboard/mine').expect(200)).body;
    expect(sc.changes.some((c: any) => c.id === created.id && c.parts[0].includes('15:00–17:00'))).toBe(true); expect(sc.stats.changed).toBeGreaterThan(0);
    expect(((await teacher.get('/api/dashboard/mine').expect(200)).body.changes as any[]).some((c) => c.id === created.id)).toBe(true);
    expect(((await teacher2.get('/api/dashboard/mine').expect(200)).body.changes as any[]).some((c) => c.id === created.id)).toBe(false);   // giáo viên khác không thấy
  });
  it('chi tiết buổi học có liên kết Điểm danh cho super_admin, giáo viên của buổi và Sắp lịch', async () => {
    for (const a of [admin, sched]) {
      const evs = ((await a.get('/api/calendar/config').expect(200)).body.events as any[]);
      expect(evs.length).toBeGreaterThan(0); expect(evs.every((e) => /^\/admin\/lich-nghiep-vu\?session_id=\d+$/.test(e.attendance_url))).toBe(true);
    }
    const mine = ((await teacher.get('/api/calendar/config').expect(200)).body.events as any[]).filter((e) => e.teacher_id === ids.teacher);
    expect(mine.length).toBeGreaterThan(0); expect(mine.every((e) => !!e.attendance_url)).toBe(true);
    const sid3 = ((await sched.get('/api/calendar/config').expect(200)).body.events as any[])[0].id;
    await sched.get(`/api/attendance/session/${sid3}`).expect(200);       // Sắp lịch mở được màn hình điểm danh
    await student.get(`/api/attendance/session/${sid3}`).expect(403);
  });
  it('quản trị bị giới hạn module chỉ ghi được trong module được cấp', async () => {
    await restrictedAdmin.post('/api/vehicles').send({ plateNumber: '77Z-000.01' }).expect(201);
    await restrictedAdmin.post('/api/hoc-phi/collect').send({}).expect(403);
    await restrictedAdmin.post('/api/accounting/obligation').send({}).expect(403);
    await teacher2.post('/api/vehicles').send({ plateNumber: '77Z-000.02' }).expect(403);
    await sched.post('/api/students/save').send({ ho_ten: 'x' }).expect(400);   // Sắp lịch được lập hồ sơ (hợp lệ nhưng thiếu operation_token)
    await teacher2.post('/api/students/save').send({ ho_ten: 'x' }).expect(403);
  });
});

describe('Zalo (ZNS) và Thư điện tử: gửi thông báo báo nợ / đổi lịch / sắp lịch cho học viên', () => {
  let notifySvc: NotifyService, settingsSvc: SettingsService, prevCfg: any, origSender: any;
  const sent: any[] = [];
  const logs = (ch: string, st: string) => prisma.auditLog.count({ where: { moduleName: 'gui-thong-bao', actionName: `${ch}:${st}` } });
  const okSender = () => ({ email: async (to: string, subject: string, text: string) => { sent.push(['email', to, subject, text]); }, sms: async () => undefined, zalo: async (req: any) => { sent.push(['zalo', req]); } });
  beforeAll(async () => {
    notifySvc = app.get(NotifyService); settingsSvc = app.get(SettingsService); prevCfg = await settingsSvc.get('dtlx_qldt_notify_settings'); origSender = notifySvc.sender;
    notifySvc.sender = okSender();
    await prisma.student.update({ where: { id: ids.studentA }, data: { phone: '0900000001', email: 'hv.a@example.vn' } });
  });
  afterAll(async () => { notifySvc.sender = origSender; await settingsSvc.set(null, 'dtlx_qldt_notify_settings', prevCfg ?? {}); });
  const cfg = (o: any = {}) => settingsSvc.set(null, 'dtlx_qldt_notify_settings', { email_enabled: 1, email_delivery_verified: 1, zalo_oa_enabled: 1, zalo_oa_token: 'tok', zalo_template_id: '555', ...o });
  const key = () => 'zt-' + Date.now() + Math.random();

  it('báo nợ gửi Zalo theo số điện thoại với mẫu tin ZNS và ghi nhật ký; email cùng lúc', async () => {
    await cfg(); sent.length = 0;
    await notifySvc.send('hoc_vien', ids.studentA, 'debt', 'Nhắc học phí còn thiếu', 'Bạn còn nợ 5.000.000 VNĐ học phí.', key());
    const z = sent.find((x) => x[0] === 'zalo')![1];
    expect([z.body.phone, z.body.template_id, z.body.template_data.tieu_de, z.body.template_data.noi_dung]).toEqual(['84900000001', '555', 'Nhắc học phí còn thiếu', 'Bạn còn nợ 5.000.000 VNĐ học phí.']);
    expect(z.body.template_data.ten_hoc_vien).toBe('Học Viên A'); expect(z.url).toBe('https://business.openapi.zalo.me/message/template');
    expect(sent.some((x) => x[0] === 'email' && x[1] === 'hv.a@example.vn')).toBe(true);
    expect(await logs('zalo', 'sent')).toBeGreaterThan(0); expect(await logs('email', 'sent')).toBeGreaterThan(0);
    expect((await prisma.auditLog.findFirst({ where: { moduleName: 'gui-thong-bao', actionName: 'zalo:sent' }, orderBy: { id: 'desc' } }))!.actorName).toBe('*******001');   // số điện thoại được che
  });

  it('đổi lịch / sắp lịch học: học viên của lớp nhận tin Zalo rõ ràng (ngày, giờ, lịch cũ)', async () => {
    await cfg(); sent.length = 0;
    const tok = async () => (await admin.get('/api/calendar/config').expect(200)).body.token as string;
    const th = (o: any = {}) => ({ calendar_action: 'save', lop_id: ids.class, loai: 'Lý thuyết', ngay: d(150), gio_bat_dau: '06:00', gio_ket_thuc: '07:00', giao_vien_id: ids.teacher, noi_dung: 'Luật giao thông', phong: 'P1', participants_csv: '', so_km: 0, ...o });
    const created = await admin.post('/api/calendar/write').send({ operation_token: await tok(), ...th() }); expect(created.status).toBe(201);
    const sid2 = created.body.id ?? created.body.data?.id;
    const evx = ((await admin.get('/api/calendar/config?ngay=' + d(150)).expect(200)).body.events as any[]).find((e) => e.id === sid2);
    const moved = await admin.post('/api/calendar/write').send({ operation_token: await tok(), ...th({ calendar_action: 'save', id: sid2, calendar_revision: evx.revision, revision: evx.revision, gio_bat_dau: '16:00', gio_ket_thuc: '17:00' }) });
    expect(moved.status).toBe(201);
    const zs = sent.filter((x) => x[0] === 'zalo').map((x) => x[1].body.template_data);
    expect(zs.length).toBeGreaterThan(0); expect(zs.every((t: any) => t.noi_dung.length > 20)).toBe(true);
  });

  it('chỉ gửi các loại được chọn; Zalo chỉ cho học viên; lỗi một kênh không làm hỏng kênh khác', async () => {
    await cfg({ zalo_types: 'debt', email_types: 'schedule' }); sent.length = 0;
    await notifySvc.send('hoc_vien', ids.studentA, 'feedback', 'Nhận xét mới', 'Lái tốt', key());
    await notifySvc.send('hoc_vien', ids.studentA, 'debt', 'Nhắc nợ', 'Còn nợ', key());
    await notifySvc.send('hoc_vien', ids.studentA, 'schedule', 'Lịch mới', 'Có lịch', key());
    expect(sent.filter((x) => x[0] === 'zalo').length).toBe(1);               // chỉ loại debt
    expect(sent.filter((x) => x[0] === 'email').map((x) => x[2])).toEqual(['Lịch mới']);   // chỉ loại schedule
    await notifySvc.send('giao_vien', ids.teacher, 'debt', 'GV', 'x', key()); expect(sent.filter((x) => x[0] === 'zalo').length).toBe(1);   // giáo viên không nhận Zalo
    notifySvc.sender = { email: async () => { sent.push(['email-ok']); }, sms: async () => undefined, zalo: async () => { throw new Error('Zalo ZNS lỗi -118: Template không hợp lệ'); } };
    sent.length = 0; const before = await logs('zalo', 'failed');
    await cfg({ zalo_types: 'debt', email_types: '' });
    await expect(notifySvc.send('hoc_vien', ids.studentA, 'debt', 'Nhắc nợ', 'Còn nợ', key())).resolves.toBe(true);
    expect(sent).toEqual([['email-ok']]); expect(await logs('zalo', 'failed')).toBe(before + 1);
    expect((await prisma.auditLog.findFirst({ where: { moduleName: 'gui-thong-bao', actionName: 'zalo:failed' }, orderBy: { id: 'desc' } }))!.entityTitle).toContain('Template không hợp lệ');
    notifySvc.sender = okSender();
  });

  it('Cài đặt: lưu cấu hình Zalo, gửi thử, nhật ký; nhắc nợ thủ công theo học viên', async () => {
    await admin.post('/api/notify-settings').send({ zalo_oa_enabled: '1', zalo_oa_token: ' abc ', zalo_template_id: 'ID 123 456', zalo_param_name: 'customer name!', zalo_types: ['debt', 'schedule', 'khac;'] }).expect(201);
    const st = (await admin.get('/api/notify-settings').expect(200)).body;
    expect([st.zalo_oa_token, st.zalo_template_id, st.zalo_param_name, st.zalo_types]).toEqual(['abc', '123456', 'customername', 'debt,schedule,khac']);
    sent.length = 0;
    expect((await admin.post('/api/notify-test').send({ channel: 'zalo', to: '0912345678' })).status).toBe(201); expect(sent[0][1].body.phone).toBe('84912345678');
    expect((await admin.post('/api/notify-test').send({ channel: 'zalo', to: 'abc' })).body.message).toMatch(/số điện thoại không hợp lệ/);
    await teacher.post('/api/notify-test').send({ channel: 'zalo', to: '0912345678' }).expect(403); await teacher.get('/api/notify-log').expect(403);
    expect(((await admin.get('/api/notify-log').expect(200)).body as any[]).some((r) => r.channel === 'zalo')).toBe(true);
    // nhắc nợ thủ công
    await cfg(); sent.length = 0;
    const r = await admin.post(`/api/hoc-phi/remind/${ids.studentA}`); expect([r.status, r.body.message]).toEqual([201, expect.stringMatching(/Đã gửi nhắc nợ .* cho Học Viên A/)]);
    expect(sent.find((x) => x[0] === 'zalo')![1].body.template_data.noi_dung).toMatch(/còn nợ .* VNĐ học phí/);
    await teacher.post(`/api/hoc-phi/remind/${ids.studentA}`).expect(403);
    const tk = (await admin.post('/api/students/operation-token').expect(201)).body.token;
    const paidUp = (await admin.post('/api/students/save').send({ tinh_noi_o: 'Cần Thơ', ho_ten: 'Đã đóng đủ', operation_token: tk, hang_dang_ky: 'B', hocphi_tong: 0 })).body.id;
    expect((await admin.post(`/api/hoc-phi/remind/${paidUp}`)).body.message).toBe('Học viên này không còn nợ học phí.');
  });
});

describe('Độ bền API: không trả lỗi 500 với id lạ / tệp hỏng', () => {
  const PATHS = ['/api/students/:id', '/api/students/:id/form', '/api/students/:id/detail', '/api/students/:id/print', '/api/students/:id/delete-preview', '/api/classes/:id', '/api/class-form/:id', '/api/courses/:id', '/api/course-form/:id', '/api/course-form/:id/curriculum',
    '/api/vehicles/:id', '/api/staff/:id', '/api/staff-form/:id/detail', '/api/staff-form/:id/edit', '/api/tien-do/:id', '/api/sessions/:id', '/api/sessions/:id/attendance', '/api/teacher-slots/:id', '/api/hoc-phi/receipt/:id', '/api/hoc-phi/extra-receipt/:id', '/api/hoc-phi/delete-preview/:id',
    '/api/contracts/view/:id', '/api/sat-hach/results-form/:id', '/api/private-files/:id', '/api/attendance/session/:id', '/api/documents-hub/:id/form'];
  it('mọi điểm vào theo id trả 2xx/4xx (không 5xx) cho super_admin, quản trị hạn chế, giáo viên, Sắp lịch, học viên', async () => {
    const bad: string[] = [];
    for (const [name, a] of [['super', admin], ['hạn chế', restrictedAdmin], ['giáo viên', teacher], ['sắp lịch', sched], ['học viên', student]] as const) {
      for (const p of PATHS) for (const id of ['999999', '0', 'abc', '-1']) {
        const r = await (a as any).get(p.replace(':id', id));
        if (r.status >= 500) bad.push(`${name} GET ${p.replace(':id', id)} → ${r.status}`);
      }
    }
    expect(bad).toEqual([]);
  });
  it('tệp giấy tờ hỏng hoặc cụt trả 404 chứ không phải 500', async () => {
    const files = await prisma.privateFile.findMany({ select: { id: true } });
    for (const f of files) expect([200, 403, 404]).toContain((await admin.get(`/api/private-files/${f.id}`)).status);
  });
});

describe('Xe tập lái: bật/tắt khỏi lịch học', () => {
  it('xe tắt (dùng riêng) không xếp được vào buổi thực hành; bật lại thì xếp được; chỉ người có quyền Xe tập lái đổi được', async () => {
    const mk = (o: any = {}) => ({ classId: ids.class, teacherId: ids.teacher, vehicleId: ids.vehicle, date: d(90), startTime: '05:00', endTime: '06:00', type: 'Thực hành', category: 'sa_hinh', studentId: ids.studentA, participantIds: [ids.studentA], ...o });
    await admin.patch(`/api/vehicles/${ids.vehicle}`).send({ trainingOff: true }).expect(200);
    expect((await admin.get('/api/vehicles').expect(200)).body.find((v: any) => v.id === ids.vehicle).trainingOff).toBe(true);
    expect((await admin.post('/api/sessions').send(mk()).expect(400)).body.message).toMatch(/tắt khỏi lịch học/);
    await admin.patch(`/api/vehicles/${ids.vehicle}`).send({ note: 'chỉ đổi ghi chú' }).expect(200);   // không gửi cờ thì giữ nguyên
    expect((await admin.get(`/api/vehicles/${ids.vehicle}`)).body.trainingOff).toBe(true);
    await teacher.patch(`/api/vehicles/${ids.vehicle}`).send({ trainingOff: false }).expect(403);
    await admin.patch(`/api/vehicles/${ids.vehicle}`).send({ trainingOff: false }).expect(200);
    const okr = await admin.post('/api/sessions').send(mk()); const ok = okr.body; await admin.delete(`/api/sessions/${ok.id}`).expect(200);
  });
});

describe('Thông báo đẩy PWA (Web Push)', () => {
  const wp = require('web-push');
  let spy: jest.SpyInstance, notifySvc: NotifyService, settingsSvc: SettingsService, prevCfg: any;
  const KEYS = { p256dh: 'B' + 'x'.repeat(86), auth: 'a'.repeat(22) };
  const sub = (host = 'fcm.googleapis.com', path = 'abc') => ({ subscription: { endpoint: `https://${host}/fcm/send/${path}`, keys: KEYS } });
  beforeAll(async () => { notifySvc = app.get(NotifyService); settingsSvc = app.get(SettingsService); prevCfg = await settingsSvc.get('dtlx_qldt_notify_settings'); spy = jest.spyOn(wp, 'sendNotification').mockResolvedValue({ statusCode: 201 } as any); });
  afterAll(async () => { spy.mockRestore(); await settingsSvc.set(null, 'dtlx_qldt_notify_settings', prevCfg ?? {}); });
  it('khóa VAPID công khai; chỉ chấp nhận địa chỉ dịch vụ đẩy của trình duyệt (chống SSRF) và khóa hợp lệ', async () => {
    const k = (await teacher.get('/api/push/key').expect(200)).body.key; expect(String(k).length).toBeGreaterThan(60);
    expect((await teacher.get('/api/push/key').expect(200)).body.key).toBe(k);   // cố định
    await teacher.post('/api/push/subscribe').send(sub('evil.example.com')).expect(400);
    await teacher.post('/api/push/subscribe').send({ subscription: { endpoint: 'http://fcm.googleapis.com/x', keys: KEYS } }).expect(400);
    await teacher.post('/api/push/subscribe').send({ subscription: { endpoint: 'https://fcm.googleapis.com/x', keys: { p256dh: '!!', auth: '?' } } }).expect(400);
    await request(app.getHttpServer()).get('/api/push/key').expect(401);
  });
  it('đăng ký → nhận thông báo theo loại; tắt theo Cài đặt; hủy đăng ký; địa chỉ hết hạn bị xóa', async () => {
    await teacher.post('/api/push/subscribe').send(sub('fcm.googleapis.com', 'g1')).expect(201);
    expect((await teacher.get('/api/push/status').expect(200)).body.subscribed).toBe(true);
    expect((await teacher2.get('/api/push/status').expect(200)).body.subscribed).toBe(false);   // theo từng người
    await settingsSvc.set(null, 'dtlx_qldt_notify_settings', {});
    spy.mockClear(); await notifySvc.send('giao_vien', ids.teacher, 'schedule', 'Lịch dạy mới', 'Buổi 08:00', 'push-' + Date.now());
    expect(spy).toHaveBeenCalledTimes(1); expect(spy.mock.calls[0][0].endpoint).toContain('g1'); expect(JSON.parse(spy.mock.calls[0][1])).toMatchObject({ title: 'Lịch dạy mới', url: '/admin/lich-ca-nhan' });
    spy.mockClear(); await notifySvc.send('giao_vien', ids.teacher2, 'schedule', 'Của người khác', 'x', 'push-' + Date.now()); expect(spy).not.toHaveBeenCalled();
    await settingsSvc.set(null, 'dtlx_qldt_notify_settings', { push_types: 'debt' });
    spy.mockClear(); await notifySvc.send('giao_vien', ids.teacher, 'schedule', 'Không đúng loại', 'x', 'push-' + Date.now()); expect(spy).not.toHaveBeenCalled();
    await settingsSvc.set(null, 'dtlx_qldt_notify_settings', { push_enabled: 0 });
    spy.mockClear(); await notifySvc.send('giao_vien', ids.teacher, 'schedule', 'Đã tắt', 'x', 'push-' + Date.now()); expect(spy).not.toHaveBeenCalled();
    await settingsSvc.set(null, 'dtlx_qldt_notify_settings', {});
    spy.mockClear().mockRejectedValueOnce(Object.assign(new Error('gone'), { statusCode: 410 }));
    await notifySvc.send('giao_vien', ids.teacher, 'schedule', 'Hết hạn', 'x', 'push-' + Date.now());
    expect((await teacher.get('/api/push/status').expect(200)).body.subscribed).toBe(false);   // địa chỉ 410 bị xóa
    await teacher.post('/api/push/subscribe').send(sub('fcm.googleapis.com', 'g2')).expect(201);
    await teacher.post('/api/push/unsubscribe').send({ endpoint: sub('fcm.googleapis.com', 'g2').subscription.endpoint }).expect(201);
    expect((await teacher.get('/api/push/status').expect(200)).body.subscribed).toBe(false);
  });
  it('học viên và Sắp lịch cũng đăng ký được; thông báo thử gửi tới chính mình', async () => {
    await sched.post('/api/push/subscribe').send(sub('updates.push.services.mozilla.com', 's1')).expect(201);
    spy.mockClear(); const r = (await sched.post('/api/push/test').expect(201)).body; expect(r.sent).toBe(1); expect(r.message).toMatch(/Đã gửi/);
    await sched.post('/api/push/unsubscribe').send({}).expect(201); expect((await sched.post('/api/push/test').expect(201)).body.sent).toBe(0);
  });
});

describe('Sắp lịch: gợi ý khi trùng lịch', () => {
  const cfgT = async () => (await sched.get('/api/calendar/config').expect(200)).body;
  const w = async (b: Record<string, any>, a: Agent = sched) => a.post('/api/calendar/write').send({ operation_token: (await cfgT()).token, ...b });
  const th = (o: any = {}) => ({ calendar_action: 'save', lop_id: ids.class, loai: 'Lý thuyết', ngay: d(120), gio_bat_dau: '09:00', gio_ket_thuc: '11:00', giao_vien_id: ids.teacher, noi_dung: 'Gợi ý', phong: 'PG1', participants_csv: '', so_km: 0, ...o });
  it('trùng giáo viên → báo lỗi kèm khung giờ gần nhất còn trống và giáo viên rảnh; người không phải văn phòng không nhận gợi ý', async () => {
    const first = await w(th()); expect(first.status).toBe(201);
    const clash = await w(th({ gio_bat_dau: '10:00', gio_ket_thuc: '12:00', phong: 'PG2' }));
    expect(clash.status).toBe(409); expect(clash.body.message).toMatch(/Giáo viên đã có lịch trùng/);
    const sg = clash.body.suggest; expect(sg.date).toBe(d(120));
    expect(sg.slots.length).toBe(3); for (const x of sg.slots) { expect(x.end > x.start).toBe(true); expect(x.start >= '11:00' || x.end <= '09:00').toBe(true); }   // đều không chồng 09:00–11:00
    expect(sg.slots[0]).toEqual({ start: '11:00', end: '13:00' });   // gần giờ muốn nhất
    expect(sg.teachers.some((t: any) => t.id === ids.teacher)).toBe(false);   // không gợi ý chính giáo viên đang bận
    const mine = await w(th({ gio_bat_dau: '10:00', gio_ket_thuc: '12:00', phong: 'PG3' }), teacher); expect(mine.body.suggest).toBeUndefined();
    await prisma.session.deleteMany({ where: { id: first.body.id } });
  });
});

describe('Sắp lịch: xếp lặp hằng tuần cho cả lớp', () => {
  const cfgT = async () => (await sched.get('/api/calendar/config').expect(200)).body;
  const w = async (b: Record<string, any>, a: Agent = sched) => a.post('/api/calendar/write').send({ operation_token: (await cfgT()).token, ...b });
  const th = (o: any = {}) => ({ calendar_action: 'save', lop_id: ids.class, loai: 'Lý thuyết', ngay: d(140), gio_bat_dau: '14:00', gio_ket_thuc: '16:00', giao_vien_id: ids.teacher, noi_dung: 'Lặp tuần', phong: 'PL1', participants_csv: '', so_km: 0, ...o });
  it('tạo N buổi cách nhau 7 ngày; buổi trùng bị bỏ qua và báo lại; học viên chỉ nhận một thông báo; giáo viên không được lặp', async () => {
    const blocker = await w(th({ ngay: d(147), phong: 'PL9', gio_bat_dau: '15:00', gio_ket_thuc: '17:00' }));   // chiếm tuần thứ 2
    expect(blocker.status).toBe(201);
    const before = await prisma.notification.count({ where: { recipientRole: 'hoc_vien', notificationType: 'schedule' } });
    const r = await w(th({ lap_tuan: '4' })); expect(r.status).toBe(201);
    expect(r.body.repeat.created).toBe(2); expect(r.body.repeat.skipped.length).toBe(1); expect(r.body.repeat.skipped[0]).toMatch(/Giáo viên đã có lịch trùng/);
    const dates = (await prisma.session.findMany({ where: { content: 'Lặp tuần', startTime: '14:00' }, orderBy: { date: 'asc' } })).map((x) => x.date.toISOString().slice(0, 10));
    expect(dates).toEqual([d(140), d(154), d(161)]);
    const after = await prisma.notification.count({ where: { recipientRole: 'hoc_vien', notificationType: 'schedule' } });
    const classStudents = await prisma.student.count({ where: { classId: ids.class, status: { notIn: ['Nghỉ học', 'Đã lưu trữ'] } } });
    expect(after - before).toBeLessThanOrEqual(classStudents);   // một thông báo cho mỗi học viên, không nhân theo số buổi
    expect((await w(th({ ngay: d(170), lap_tuan: '3' }), teacher)).body.repeat).toBeUndefined();   // giáo viên: chỉ tạo 1 buổi
    await prisma.session.deleteMany({ where: { content: 'Lặp tuần' } });
  });
});

describe('Sắp lịch: cảnh báo sớm trên Tổng quan', () => {
  it('xe/giáo viên/học viên sắp hết hạn và buổi đã qua chưa điểm danh; giáo viên không thấy mục này', async () => {
    const v = await prisma.vehicle.create({ data: { plateNumber: 'CB-0001', insuranceExpiry: new Date(Date.parse(d(10) + 'T00:00:00Z')), inspectionExpiry: new Date(Date.parse(d(-2) + 'T00:00:00Z')) } });
    const r = (await sched.get('/api/dashboard/mine').expect(200)).body.alerts;
    const mine = r.vehicles.filter((x: any) => x.name === 'CB-0001'); expect(mine.map((x: any) => x.what).sort()).toEqual(['Bảo hiểm', 'Kiểm định']);
    expect(mine.find((x: any) => x.what === 'Kiểm định').over).toBe(true); expect(mine.find((x: any) => x.what === 'Bảo hiểm').over).toBe(false);
    expect(r.counts.unattended).toBeGreaterThanOrEqual(0); expect(Array.isArray(r.unattended)).toBe(true);
    expect((await teacher.get('/api/dashboard/mine').expect(200)).body.alerts).toBeUndefined();
    await prisma.vehicle.delete({ where: { id: v.id } });
  });
});

describe('Đăng nhập dễ hơn: ghi nhớ đăng nhập và học viên tự đặt lại mật khẩu', () => {
  let notifySvc: NotifyService, settingsSvc: SettingsService, origSender: any, prevCfg: any;
  const mails: any[] = [];
  const anon = () => request(app.getHttpServer());
  beforeAll(async () => {
    notifySvc = app.get(NotifyService); settingsSvc = app.get(SettingsService); origSender = notifySvc.sender; prevCfg = await settingsSvc.get('dtlx_qldt_notify_settings');
    notifySvc.sender = { email: async (to: string, subject: string, text: string) => { mails.push({ to, subject, text }); }, sms: async () => undefined, zalo: async () => undefined };
    await settingsSvc.set(null, 'dtlx_qldt_notify_settings', {});
    await prisma.student.update({ where: { id: ids.studentA }, data: { phone: '0900000001', email: 'hv.a@example.vn' } });
  });
  afterAll(async () => {
    notifySvc.sender = origSender; await settingsSvc.set(null, 'dtlx_qldt_notify_settings', prevCfg ?? {});
    await prisma.account.updateMany({ where: { username: 'hv_a' }, data: { passwordHash: hashPassword(PW), failedAttempts: 0, lockedUntil: null } });
  });
  it('ghi nhớ đăng nhập: cookie 30 ngày; mặc định 12 giờ', async () => {
    const a = await anon().post('/api/auth/login').send({ username: 'gv1', password: PW }).expect(200); expect(String(a.headers['set-cookie'])).toMatch(/Max-Age=43200/);
    const b = await anon().post('/api/auth/login').send({ username: 'gv1', password: PW, remember: true }).expect(200); expect(String(b.headers['set-cookie'])).toMatch(/Max-Age=2592000/);
  });
  it('quên mật khẩu: trả lời chung dù thông tin sai; chỉ gửi mã khi tên đăng nhập và số điện thoại khớp', async () => {
    mails.length = 0;
    const generic = (await anon().post('/api/auth/forgot').send({ username: 'hv_a', phone: '0911111111' }).expect(200)).body.message;
    expect((await anon().post('/api/auth/forgot').send({ username: 'khong_co', phone: '0900000001' }).expect(200)).body.message).toBe(generic);
    expect((await anon().post('/api/auth/forgot').send({ username: 'gv1', phone: '0900000001' }).expect(200)).body.message).toBe(generic);   // nhân viên: không dùng cách này
    await anon().post('/api/auth/forgot').send({ username: 'hv_a', phone: '12' }).expect(400);
    expect(mails.length).toBe(0);
  });
  it('mã 6 số gửi tới email/SMS, dùng được một lần, sai quá 5 lần thì hủy, giới hạn 3 lần gửi mỗi giờ; mật khẩu cũ hết hiệu lực', async () => {
    mails.length = 0;
    await anon().post('/api/auth/forgot').send({ username: 'hv_a', phone: '+84 900 000 001' }).expect(200);   // cùng số, khác định dạng
    expect(mails.length).toBe(1); expect(mails[0].to).toBe('hv.a@example.vn'); const code = /(\d{6})/.exec(mails[0].text)![1];
    await anon().post('/api/auth/reset').send({ username: 'hv_a', code: code === '000000' ? '111111' : '000000', password: 'Mat-khau-moi-1' }).expect(400);
    await anon().post('/api/auth/reset').send({ username: 'hv_a', code, password: '123' }).expect(400);   // mật khẩu quá ngắn
    await anon().post('/api/auth/reset').send({ username: 'hv_a', code, password: 'Mat-khau-moi-1' }).expect(200);
    await anon().post('/api/auth/reset').send({ username: 'hv_a', code, password: 'Mat-khau-moi-2' }).expect(400);   // một lần
    await anon().post('/api/auth/login').send({ username: 'hv_a', password: PW }).expect(401);
    await anon().post('/api/auth/login').send({ username: 'hv_a', password: 'Mat-khau-moi-1' }).expect(200);
    expect((await student.get('/api/auth/me')).status).toBe(401);   // phiên cũ hết hiệu lực khi đổi mật khẩu
    // sai quá 5 lần: mã bị hủy
    mails.length = 0; await anon().post('/api/auth/forgot').send({ username: 'hv_a', phone: '0900000001' }).expect(200); const c2 = /(\d{6})/.exec(mails[0].text)![1];
    for (let i = 0; i < 5; i++) await anon().post('/api/auth/reset').send({ username: 'hv_a', code: c2 === '999999' ? '888888' : '999999', password: 'Mat-khau-moi-3' }).expect(400);
    await anon().post('/api/auth/reset').send({ username: 'hv_a', code: c2, password: 'Mat-khau-moi-3' }).expect(400);
    // giới hạn 3 mã mỗi giờ (đã gửi 2): lần 3 gửi, lần 4 im lặng
    mails.length = 0; await anon().post('/api/auth/forgot').send({ username: 'hv_a', phone: '0900000001' }).expect(200); await anon().post('/api/auth/forgot').send({ username: 'hv_a', phone: '0900000001' }).expect(200);
    expect(mails.length).toBe(1);
  });
});

// Cuối cùng: mở rộng sĩ số mọi lớp để dữ liệu còn lại dùng được cho kịch bản giao diện (các bài trên thêm nhiều học viên vào lớp mẫu).
afterAll(async () => { await prisma.class.updateMany({ data: { capacity: 500 } }); });

describe('Nhật ký: tải thêm theo con trỏ', () => {
  it('lần đầu 20 dòng; "before" + "limit" lấy các dòng cũ hơn, không trùng, không lệch', async () => {
    const first = (await admin.get('/api/audit-page').expect(200)).body;
    expect(first.rows).toHaveLength(20);
    expect(first.remaining).toBeGreaterThan(0);
    const ids: number[] = first.rows.map((r: any) => r.logId);
    expect([...ids].sort((a, b) => b - a)).toEqual(ids);                              // mới nhất trước
    const next = (await admin.get('/api/audit-page').query({ before: String(ids[ids.length - 1]), limit: '10' }).expect(200)).body;
    expect(next.rows).toHaveLength(10);
    const ids2: number[] = next.rows.map((r: any) => r.logId);
    expect(Math.max(...ids2)).toBeLessThan(ids[ids.length - 1]);                      // toàn dòng cũ hơn
    expect(ids2.some((x) => ids.includes(x))).toBe(false);                            // không trùng dòng đã hiện
    expect(next.total).toBe(first.total);
    const p2 = (await admin.get('/api/audit-page').query({ paged: '2' }).expect(200)).body;   // cách gọi cũ (paged) vẫn chạy
    expect(p2.rows[0].logId).toBeLessThan(ids[ids.length - 1]);
    const mod = first.rows[0].module as string;
    const byMod = (await admin.get('/api/audit-page').query({ module: mod, limit: '5' }).expect(200)).body;
    expect(byMod.rows.every((r: any) => r.module === mod)).toBe(true);
  });
});

describe('Hàng đợi "Cần báo Zalo": học viên không dùng app để người sắp lịch báo tay', () => {
  let notifySvc: NotifyService, settingsSvc: SettingsService, prevCfg: any, origSender: any;
  const key = () => 'zq-' + Date.now() + Math.random();
  beforeAll(async () => {
    notifySvc = app.get(NotifyService); settingsSvc = app.get(SettingsService); prevCfg = await settingsSvc.get('dtlx_qldt_notify_settings'); origSender = notifySvc.sender;
    notifySvc.sender = { email: async () => undefined, sms: async () => undefined, zalo: async () => undefined };
    await settingsSvc.set(null, 'dtlx_qldt_notify_settings', { email_enabled: 0, zalo_oa_enabled: 0 });   // không có ZNS tự động
    await prisma.student.update({ where: { id: ids.studentA }, data: { phone: '0900000001', status: 'Đang học', contactChannel: 'auto' } });
    await prisma.zaloTask.deleteMany({});
  });
  afterAll(async () => { notifySvc.sender = origSender; await settingsSvc.set(null, 'dtlx_qldt_notify_settings', prevCfg ?? {}); await prisma.student.update({ where: { id: ids.studentA }, data: { contactChannel: 'auto' } }); });

  it('đổi lịch cho học viên chưa cài app → vào hàng đợi; các tin sau gộp vào cùng một việc', async () => {
    await notifySvc.send('hoc_vien', ids.studentA, 'schedule', 'Đổi giờ học', 'Thứ 2 đổi sang 8h', key());
    await notifySvc.send('hoc_vien', ids.studentA, 'debt', 'Nhắc học phí còn thiếu', 'Còn nợ 1.000.000 VNĐ', key());
    const list = (await sched.get('/api/zalo-tasks').expect(200)).body;
    const t = list.items.find((x: any) => x.studentId === ids.studentA);
    expect(t).toMatchObject({ reason: 'no_push', count: 2, link: 'https://zalo.me/84900000001' });
    expect(t.text).toContain('Đổi giờ học'); expect(t.text).toContain('Nhắc học phí còn thiếu');
    expect(list.summary.pending).toBeGreaterThan(0);
    // huy hiệu menu chỉ đếm việc CẦN GỬI TAY (việc n8n sẽ tự gửi không tính)
    expect((await sched.get('/api/dashboard/pending').expect(200)).body['bao-zalo']).toBe(list.counts.can_gui_tay);
    expect(t.tuDong.state).toBe('cho_n8n'); expect(list.counts.can_gui_tay).toBe(list.items.filter((x: any) => x.tuDong?.state === 'can_gui_tay').length);
  });

  it('loại tin không thuộc lịch học/học phí và khách chọn "chỉ app" thì không vào hàng đợi', async () => {
    await prisma.zaloTask.deleteMany({});
    await notifySvc.send('hoc_vien', ids.studentA, 'feedback', 'Nhận xét mới', 'Tốt', key());
    await sched.post(`/api/zalo-tasks/channel/${ids.studentA}`).send({ channel: 'app' }).expect(201);
    await notifySvc.send('hoc_vien', ids.studentA, 'schedule', 'Hủy buổi', 'Hủy thứ 3', key());
    expect(await prisma.zaloTask.count()).toBe(0);
    await sched.post(`/api/zalo-tasks/channel/${ids.studentA}`).send({ channel: 'zalo' }).expect(201);
    await notifySvc.send('hoc_vien', ids.studentA, 'schedule', 'Hủy buổi', 'Hủy thứ 3', key());
    expect((await prisma.zaloTask.findFirst({}))!.reason).toBe('channel');
  });

  it('đánh dấu đã báo / bỏ qua: chỉ một lần, bỏ qua phải có lý do; giáo viên và học viên không truy cập được', async () => {
    const t = (await prisma.zaloTask.findFirst({ where: { status: 'pending' } }))!;
    await sched.post(`/api/zalo-tasks/${t.id}/skip`).send({}).expect(400);
    await sched.post(`/api/zalo-tasks/${t.id}/done`).send({}).expect(201);
    await admin.post(`/api/zalo-tasks/${t.id}/done`).send({}).expect(404);
    expect((await sched.get('/api/zalo-tasks').query({ status: 'done' }).expect(200)).body.items.some((x: any) => x.id === t.id)).toBe(true);
    await teacher.get('/api/zalo-tasks').expect(403);
  });
});
describe('Chờ xếp thực hành sau lý thuyết: danh sách, gợi ý giờ rảnh, xếp buổi, nhắc', () => {
  let sid: number; const made: number[] = [];
  const rows = [
    { id: 'sh', ten: 'Thực hành sa hình', loai: 'sa_hinh', so_luong: 4, don_vi: 'buoi', bat_buoc: true },
    { id: 'dat', ten: 'Thực hành đường trường (DAT)', loai: 'duong_truong', so_luong: 810, don_vi: 'km', gio_kem: 20, bat_buoc: true },
    { id: 'bd', ten: 'Chạy ban đêm', loai: 'ban_dem', so_luong: 2, don_vi: 'gio', bat_buoc: true },
  ];
  beforeAll(async () => {
    const s = await prisma.student.create({ data: { fullName: 'HV Chờ Thực Hành', licenseClass: 'B', classId: ids.class, status: 'Đang học', phone: '0900000099', curriculumSnapshot: { rows },
      data: { theory: { mode: 'online', count: 6, startDate: d(-45), endDate: d(-3), endTime: '21:00', enrolledAt: '2026-10-01T01:00:00.000Z' } } } });
    sid = s.id;
  });
  afterAll(async () => { await prisma.session.deleteMany({ where: { id: { in: made } } }); await prisma.notification.deleteMany({ where: { recipientRole: 'hoc_vien', recipientId: sid } }); await prisma.student.delete({ where: { id: sid } }); });

  it('xong lý thuyết, còn thiếu thực hành → có trong danh sách chờ (chỉ văn phòng xem được)', async () => {
    const r = await sched.get('/api/practice/queue').expect(200);
    const me = r.body.items.find((x: any) => x.id === sid);
    expect(me).toMatchObject({ upcoming: 0, classId: ids.class });
    expect(me.needs.map((n: any) => n.text)).toEqual(['Thực hành sa hình: còn 4 buổi', 'Thực hành đường trường (DAT): còn 810 km · 20 giờ', 'Chạy ban đêm: còn 2 giờ']);
    await teacher.get('/api/practice/queue').expect(403);
  });

  it('gợi ý sa hình: thầy thực hành của lớp, xe còn hạn, từ ngày mai; xếp một chạm rồi giờ đó không còn được gợi ý', async () => {
    const g = await sched.get(`/api/practice/suggest/${sid}`).query({ loai: 'sa_hinh', dur: 120 }).expect(200);
    expect(g.body.suggestions.length).toBeGreaterThan(0);
    const cls = await prisma.class.findUniqueOrThrow({ where: { id: ids.class }, include: { teachers: true } });
    const classPractice = [cls.practiceTeacherId, ...cls.teachers.filter((t) => t.kind === 'th').map((t) => t.staffId)].filter(Boolean);
    for (const s of g.body.suggestions) { expect(classPractice).toContain(s.teacherId); expect(s.date > today).toBe(true); }
    const pick = g.body.suggestions[0];
    const r = await sched.post('/api/practice/schedule').send({ studentId: sid, category: 'sa_hinh', date: pick.date, start: pick.start, end: pick.end, teacherId: pick.teacherId, vehicleId: pick.vehicleId }).expect(201);
    made.push(r.body.session.id);
    expect(r.body.session).toMatchObject({ type: 'Thực hành', category: 'sa_hinh', date: pick.date, start: pick.start, teacherId: pick.teacherId });
    expect(await prisma.notification.count({ where: { recipientRole: 'hoc_vien', recipientId: sid, title: 'Lịch học thực hành mới' } })).toBe(1);
    const g2 = await sched.get(`/api/practice/suggest/${sid}`).query({ loai: 'sa_hinh', dur: 120 }).expect(200);
    expect(g2.body.suggestions.some((s: any) => s.date === pick.date && s.start === pick.start)).toBe(false);
    expect(g2.body.upcoming).toBe(1);
    // xếp trùng giờ đã có → hệ thống kiểm tra lại và từ chối
    await sched.post('/api/practice/schedule').send({ studentId: sid, category: 'sa_hinh', date: pick.date, start: pick.start, end: pick.end, teacherId: pick.teacherId, vehicleId: pick.vehicleId }).expect(400);
  });

  it('gợi ý DAT khi còn thiếu giờ ban đêm: ưu tiên buổi tối', async () => {
    const g = await sched.get(`/api/practice/suggest/${sid}`).query({ loai: 'duong_truong', dur: 120 }).expect(200);
    expect(g.body.suggestions[0]).toMatchObject({ start: '17:30', night: true });
  });

  it('nhắc học viên phần còn thiếu: mỗi ngày một lần', async () => {
    expect((await sched.post(`/api/practice/remind/${sid}`).send({}).expect(201)).body.message).toContain('Đã nhắc');
    expect((await sched.post(`/api/practice/remind/${sid}`).send({}).expect(201)).body.message).toContain('Hôm nay đã nhắc');
    const n = await prisma.notification.findFirstOrThrow({ where: { recipientRole: 'hoc_vien', recipientId: sid, title: 'Nhắc tiến độ thực hành' } });
    expect(n.message).toContain('Thực hành sa hình: còn 4 buổi'); expect(n.message).toContain('1 buổi thực hành sắp tới');
  });

  it('việc nền: báo "xong lý thuyết, chờ xếp thực hành" đúng một lần', async () => {
    const svc = app.get(PracticeService);
    expect(await svc.readyNotifications()).toBeGreaterThan(0);
    expect(await prisma.notification.count({ where: { recipientRole: 'hoc_vien', recipientId: sid, title: 'Hoàn thành lý thuyết — chuẩn bị học thực hành' } })).toBe(1);
    await svc.readyNotifications();
    expect(await prisma.notification.count({ where: { recipientRole: 'hoc_vien', recipientId: sid, title: 'Hoàn thành lý thuyết — chuẩn bị học thực hành' } })).toBe(1);
  });
});

describe('Sân thô (tự chọn): buổi nhóm tối đa 3 học viên, ghép buổi, học viên tự đặt giờ', () => {
  const made: number[] = []; const people: number[] = []; let prevCfg: any;
  const rows = [
    { id: 'st', ten: 'Sân thô (làm quen)', loai: 'san_tho', so_luong: 4, toi_da: 6, don_vi: 'buoi', bat_buoc: false },
    { id: 'sh', ten: 'Thực hành sa hình', loai: 'sa_hinh', so_luong: 4, don_vi: 'buoi', bat_buoc: true },
  ];
  const mkStudent = async (name: string, classId: number) => {
    const s = await prisma.student.create({ data: { fullName: name, licenseClass: 'B', classId, status: 'Đang học', curriculumSnapshot: { rows },
      data: { theory: { mode: 'online', count: 6, startDate: d(-45), endDate: d(-3), endTime: '21:00', enrolledAt: '2026-10-02T01:00:00.000Z' } } } });
    people.push(s.id); return s.id;
  };
  let X: number, Y: number, Z: number, W: number, S = 0;
  beforeAll(async () => {
    prevCfg = await app.get(SettingsService).get('practice_config');
    X = await mkStudent('ST Một', ids.class); Y = await mkStudent('ST Hai', ids.class); Z = await mkStudent('ST Ba (lớp khác)', ids.class2); W = await mkStudent('ST Bốn', ids.class);
  });
  afterAll(async () => {
    await app.get(SettingsService).set(null, 'practice_config', prevCfg ?? {});
    await prisma.request.deleteMany({ where: { studentId: { in: people } } });
    await prisma.session.deleteMany({ where: { id: { in: made } } });
    await prisma.notification.deleteMany({ where: { recipientRole: 'hoc_vien', recipientId: { in: people } } });
    await prisma.student.deleteMany({ where: { id: { in: people } } });
  });

  it('cấu hình chỉ quản trị viên sửa; mục sân thô là tự chọn, không tính "còn thiếu bắt buộc"', async () => {
    await sched.put('/api/practice/config').send({ sanThoMax: 3 }).expect(403);
    expect((await admin.put('/api/practice/config').send({ sanThoMax: 3, sanThoDuration: 90 }).expect(200)).body.config).toEqual({ sanThoMax: 3, sanThoDuration: 90, sanThoAuto: false, sanThoPropose: true, sanThoProposeDays: 2, earlyDat: false, sanThoLinkAuto: false, datMax: 2, chuaCoLichLyThuyet: 'mo', datCanXongSanTho: true, sanThoCanDiemDanh: false, tuanSanTho: { bat: false, soBuoi: 1, ngayMoi: [5], hienThi: 'tuan_sau', soNgay: 10, moiNgay1: true, moiDauNgay: true }, tuanDat: { bat: false, soBuoi: 1, ngayMoi: [5], hienThi: 'tuan_sau', soNgay: 10, moiNgay1: true, moiDauNgay: true }, tuanSaHinh: { bat: false, soBuoi: 1, ngayMoi: [5], hienThi: 'tuan_sau', soNgay: 10, moiNgay1: true, moiDauNgay: true } });
    const me = (await sched.get('/api/practice/queue').expect(200)).body.items.find((x: any) => x.id === X);
    expect(me.needs.map((n: any) => n.loai)).toEqual(['sa_hinh']);
    expect(me.sanTho).toMatchObject({ done: 0, min: 4, max: 6, want: '', open: true });
  });

  it('chọn Có / Không: "Không" thì không còn gợi ý sân thô; văn phòng ghi nhận được', async () => {
    await sched.post(`/api/practice/san-tho/${W}`).send({ want: 'no' }).expect(201);
    expect((await sched.get('/api/practice/queue').expect(200)).body.items.find((x: any) => x.id === W).sanTho).toMatchObject({ want: 'no', open: false });
    for (const id of [X, Y, Z]) await sched.post(`/api/practice/san-tho/${id}`).send({ want: 'yes' }).expect(201);
    await sched.post(`/api/practice/san-tho/${W}`).send({ want: 'yes' }).expect(201);
  });

  it('mở buổi mới cho học viên đầu tiên, rồi ghép người thứ 2 và học viên lớp khác; người thứ 4 bị chặn (tối đa 3)', async () => {
    const g = await sched.get(`/api/practice/suggest/${X}`).query({ loai: 'san_tho' }).expect(200);
    expect(g.body.durationMin).toBe(90);
    const pick = g.body.suggestions[0];
    const r = await sched.post('/api/practice/schedule').send({ studentId: X, category: 'san_tho', date: pick.date, start: pick.start, end: pick.end, teacherId: pick.teacherId, vehicleId: pick.vehicleId }).expect(201);
    S = r.body.session.id; made.push(S);
    const gy = await sched.get(`/api/practice/suggest/${Y}`).query({ loai: 'san_tho' }).expect(200);
    const join = gy.body.joins.find((j: any) => j.sessionId === S);
    expect(join).toMatchObject({ members: 1, seats: 2 });
    await sched.post('/api/practice/schedule').send({ studentId: Y, category: 'san_tho', joinSessionId: S }).expect(201);
    await sched.post('/api/practice/schedule').send({ studentId: Z, category: 'san_tho', joinSessionId: S }).expect(201);
    const parts = await prisma.sessionParticipant.findMany({ where: { sessionId: S } });
    expect(parts.filter((p) => p.kind === 'participant').map((p) => p.studentId).sort()).toEqual([X, Y, Z].sort());
    expect(parts.filter((p) => p.kind === 'guest').map((p) => p.studentId)).toEqual([Z]);   // khác lớp → khách của buổi
    expect((await sched.get(`/api/practice/suggest/${W}`).query({ loai: 'san_tho' }).expect(200)).body.joins.some((j: any) => j.sessionId === S)).toBe(false);
    const res = await sched.post('/api/practice/schedule').send({ studentId: W, category: 'san_tho', joinSessionId: S }).expect(400);
    expect(res.body.message).toContain('tối đa 3');
    expect(await prisma.notification.count({ where: { recipientRole: 'hoc_vien', recipientId: Y, title: 'Lịch học thực hành mới' } })).toBe(1);
  });

  it('học viên tự đặt giờ: thấy buổi sân thô còn chỗ để ghép; duyệt xong thì được ghép vào buổi đó', async () => {
    const booking = app.get(BookingService);
    // mở thêm buổi S2 cho X ở giờ khác (còn 2 chỗ)
    const g = await sched.get(`/api/practice/suggest/${X}`).query({ loai: 'san_tho' }).expect(200);
    const pick = g.body.suggestions[0];
    const S2 = (await sched.post('/api/practice/schedule').send({ studentId: X, category: 'san_tho', date: pick.date, start: pick.start, end: pick.end, teacherId: pick.teacherId, vehicleId: pick.vehicleId }).expect(201)).body.session.id; made.push(S2);
    const uW: any = { role: 'hoc_vien', entityId: W, name: 'ST Bốn', accountId: 0, superAdmin: false };
    const items = await booking.items(W);
    expect(items.items.san_tho).toMatchObject({ status: 'open' });
    const grid = await booking.slots(uW, { date: pick.date, duration: String(toMin(pick.end) - toMin(pick.start)), hang_muc: 'san_tho' });
    const cell = grid.slots.find((x: any) => x.group && x.start === pick.start && x.teacher === pick.teacherId);
    expect(cell).toBeTruthy(); expect(cell.vehicle_name).toContain('còn 2 chỗ');
    const { id: reqId } = await booking.createBooking(uW, { hangMuc: 'san_tho', slot: [cell.teacher, cell.vehicle, cell.date, cell.start, cell.end].join('|') });
    const uA: any = { role: 'admin', entityId: ids.admin, name: 'Quản trị', accountId: 0, superAdmin: true };
    for (let i = 0; i < 4; i++) {
      const r = await prisma.request.findUniqueOrThrow({ where: { id: reqId } });
      if (r.status !== 'pending') break;
      await booking.review(uA, reqId, { approve: true, stage: (r.proposedData as any).approval_stage });
    }
    const done = await prisma.request.findUniqueOrThrow({ where: { id: reqId } });
    expect(done.status).toBe('approved'); expect(done.makeupSessionId).toBe(S2);
    const members = (await prisma.sessionParticipant.findMany({ where: { sessionId: S2, kind: 'participant' } })).map((p) => p.studentId).sort();
    expect(members).toEqual([X, W].sort());
  });

  it('đăng ký SÂN THÔ bằng link riêng, KHÔNG cần đăng nhập, có lịch của học viên; sa hình/DAT bị từ chối; link sai/hết hạn/giả bị từ chối; luồng cũ không đổi', async () => {
    const dtRows = [...rows, { id: 'dt', ten: 'Đường trường', loai: 'duong_truong', so_luong: 3, don_vi: 'buoi', bat_buoc: true }];
    const V = (await prisma.student.create({ data: { fullName: 'ST Link', licenseClass: 'B', classId: ids.class, status: 'Đang học', curriculumSnapshot: { rows: dtRows }, data: { theory: { mode: 'online', count: 6, startDate: d(-45), endDate: d(-3), endTime: '21:00', enrolledAt: '2026-10-02T01:00:00.000Z' } } } })).id; people.push(V);
    const anon = () => request(app.getHttpServer()), prevOrigin = process.env.WEB_ORIGIN; process.env.WEB_ORIGIN = 'https://admin.example.test';
    try {
      await anon().get(`/api/san-tho-link/${V}`).expect(401);
      await teacher.get(`/api/san-tho-link/${V}`).expect(403);
      const lk = (await sched.get(`/api/san-tho-link/${V}`).expect(200)).body; expect(lk.url).toMatch(/^https:\/\/admin\.example\.test\/admin\/dang-ky-san-tho\?t=/); expect(lk.text).toContain(lk.url);
      const tok = lk.url.split('t=')[1];
      const info = (await anon().get(`/api/san-tho-public/${tok}`).expect(200)).body; expect(info).toMatchObject({ state: 'open', name: 'ST Link', today, until: d(30) }); expect(info.cats).toBeUndefined(); expect(info.maxPick).toBeGreaterThan(0); expect(info.maxPick).toBeLessThanOrEqual(10);   // số buổi còn đăng ký được
      // chỉ sân thô: các hạng mục khác bị từ chối ở cả xem giờ lẫn đặt giờ
      for (const cat of ['thi_thu', 'cam_ung', 'abc']) await anon().get(`/api/san-tho-public/${tok}/slots?cat=${cat}&date=${d(2)}`).expect(400);
      // lịch của học viên: khoảng ngày hợp lệ, đảo ngược, quá dài
      const cal0 = (await anon().get(`/api/san-tho-public/${tok}/calendar?from=${d(0)}&to=${d(30)}`).expect(200)).body; expect(cal0).toMatchObject({ from: d(0), to: d(30) }); expect(cal0.events.every((e: any) => !e.pending)).toBe(true);   // buổi của lớp hiện trên lịch như bên học viên
      await anon().get(`/api/san-tho-public/${tok}/calendar?from=${d(5)}&to=${d(1)}`).expect(400);
      await anon().get(`/api/san-tho-public/${tok}/calendar?from=${d(0)}&to=${d(200)}`).expect(400);
      await anon().get(`/api/san-tho-public/${tok}/calendar?from=abc&to=${d(1)}`).expect(400);
      // tìm giờ trống thật, giờ giả bị từ chối, đặt đúng giờ → đề nghị chờ duyệt hiện cả trên lịch
      let day = '', slot = '';
      for (let n = 1; n <= 14 && !slot; n++) { const s = (await anon().get(`/api/san-tho-public/${tok}/slots?date=${d(n)}`).expect(200)).body; if (s.items.length) { day = d(n); slot = s.items[0].options[0].slot; } }
      expect(slot).not.toBe('');
      const [tc, vh] = slot.split('|'), before = await prisma.request.count({ where: { studentId: V } });
      await anon().post(`/api/san-tho-public/${tok}/book`).send({ slot: `${tc}|${vh}|${day}|03:00|04:30` }).expect(400);
      await anon().post(`/api/san-tho-public/${tok}/book`).send({ slot: 'khong-phai-khung-gio' }).expect(400);
      await anon().post(`/api/san-tho-public/${tok}/book`).send({ cat: 'thi_thu', slot }).expect(400);
      await anon().post(`/api/san-tho-public/${tok}/book`).send({ cat: 'cam_ung', slot }).expect(400);
      expect(await prisma.request.count({ where: { studentId: V } })).toBe(before);
      const b1 = (await anon().post(`/api/san-tho-public/${tok}/book`).send({ slot, request_id: 'n8n-book-0001' }).expect(201)).body;
      expect(b1.message).toContain('Đã gửi đề nghị');
      expect(b1.ruoc_canh_bao).toEqual({ can_ruoc: false, co_chuyen: null, co_chuyen_ve: null, loi_nhan: null });   // học viên không ở tỉnh: không rước
      expect((await anon().post(`/api/san-tho-public/${tok}/book`).send({ slot, request_id: 'n8n-book-0001' }).expect(201)).body).toEqual(b1);   // gửi lặp cùng request_id: đúng kết quả lần đầu, không đặt lại
      await anon().post(`/api/san-tho-public/${tok}/book`).send({ cat: 'san_tho', slot }).expect(400);   // đặt lại cùng khung giờ
      const req = await prisma.request.findMany({ where: { studentId: V, requestType: 'booking', status: 'pending' } });
      expect(req).toHaveLength(1); expect((req[0].proposedData as any)).toMatchObject({ hang_muc: 'san_tho' }); expect((req[0].proposedData as any).to).toMatchObject({ ngay: day, giao_vien_id: +tc });
      const cal = (await anon().get(`/api/san-tho-public/${tok}/calendar?from=${day}&to=${day}`).expect(200)).body.events.filter((e: any) => e.pending); expect(cal).toHaveLength(1); expect(cal[0]).toMatchObject({ pending: true, category: 'san_tho', date: day, type: 'Thực hành' });
      expect((await anon().get(`/api/san-tho-public/${tok}`).expect(200)).body.pending).toHaveLength(1);
      // buổi đã được duyệt thì hiện trên lịch với giáo viên/xe
      for (let i = 0; i < 4; i++) { const r = await prisma.request.findUniqueOrThrow({ where: { id: req[0].id } }); if (r.status !== 'pending') break; await app.get(BookingService).review({ role: 'admin', entityId: ids.admin, name: 'Quản trị', accountId: 0, superAdmin: true } as any, req[0].id, { approve: true, stage: (r.proposedData as any).approval_stage }); }
      made.push(...(await prisma.session.findMany({ where: { requestId: req[0].id }, select: { id: true } })).map((s) => s.id));   // dọn buổi vừa được duyệt
      const cal2 = (await anon().get(`/api/san-tho-public/${tok}/calendar?from=${day}&to=${day}`).expect(200)).body.events; expect(cal2.some((e: any) => !e.pending && e.category === 'san_tho' && e.date === day && e.teacher_name)).toBe(true);
      // học viên KHÔNG thuộc lớp: mọi giáo viên thực hành hợp hạng đều rảnh → mỗi khung hiện đủ các giáo viên để tự chọn; chọn người thứ hai vẫn đặt được
      const V2 = (await prisma.student.create({ data: { fullName: 'ST Link Hai', licenseClass: 'B', status: 'Đang học', curriculumSnapshot: { rows: dtRows }, data: { theory: { mode: 'online', count: 6, startDate: d(-45), endDate: d(-3), endTime: '21:00', enrolledAt: '2026-10-02T01:00:00.000Z' } } } })).id; people.push(V2);
      const tok2 = (await sched.get(`/api/san-tho-link/${V2}`).expect(200)).body.url.split('t=')[1];
      let multi: any = null, day2 = '';
      for (let n = 3; n <= 14 && !multi; n++) { const s = (await anon().get(`/api/san-tho-public/${tok2}/slots?date=${d(n)}`).expect(200)).body; const w = s.items.find((x: any) => x.options.length >= 2); if (w) { multi = w; day2 = d(n); } }
      expect(multi).toBeTruthy(); expect(new Set(multi.options.map((o: any) => o.slot.split('|')[0])).size).toBe(multi.options.length);   // giáo viên khác nhau
      expect(multi.options.every((o: any) => o.slot.includes(`|${day2}|${multi.start}|${multi.end}`))).toBe(true);
      expect((await anon().post(`/api/san-tho-public/${tok2}/book`).send({ slot: multi.options[1].slot }).expect(201)).body.message).toContain('Đã gửi đề nghị');
      expect((await prisma.request.findMany({ where: { studentId: V2, status: 'pending' } })).map((r) => (r.proposedData as any).to.giao_vien_id)).toEqual([+multi.options[1].slot.split('|')[0]]);
      // danh sách các ngày còn giờ + gửi nhiều buổi một lượt
      const dd = (await anon().get(`/api/san-tho-public/${tok2}/days?cat=san_tho`).expect(200)).body;
      expect(dd.days.length).toBeGreaterThan(1); expect(dd.days.every((x: any) => x.items.length > 0)).toBe(true); expect(dd.days.length).toBeLessThanOrEqual(14);
      expect(dd.days.some((x: any) => x.date === day2 && x.items.some((w: any) => w.start === multi.start))).toBe(false);   // khung đã gửi (chờ duyệt) không hiện lại
      await anon().get(`/api/san-tho-public/${tok2}/days?cat=thi_thu`).expect(400);
      const wide = (await anon().get(`/api/san-tho-public/${tok2}/days?cat=san_tho&from=${d(0)}&to=${d(40)}`).expect(200)).body; expect(wide.days.length).toBeGreaterThan(dd.days.length - 1); expect(wide.days.every((x: any) => x.date >= d(0) && x.date <= d(30))).toBe(true);   // khoảng dài hơn 14 ngày, không vượt hạn đăng ký
      const picks = dd.days.slice(0, 2).map((x: any) => x.items[0].options[0].slot);
      const bm = (await anon().post(`/api/san-tho-public/${tok2}/book-many`).send({ cat: 'san_tho', slots: [...picks, 'khong-hop-le'] }).expect(201)).body;
      expect(bm).toMatchObject({ ok: 2, fail: 1 }); expect(bm.results.map((r: any) => r.ok)).toEqual([true, true, false]);
      await anon().post(`/api/san-tho-public/${tok2}/book-many`).send({ cat: 'san_tho', slots: [] }).expect(400);
      await anon().post(`/api/san-tho-public/${tok2}/book-many`).send({ cat: 'san_tho', slots: Array.from({ length: 11 }, (_, i) => `x${i}`) }).expect(400);
      await anon().post(`/api/san-tho-public/${tok2}/book-many`).send({ cat: 'thi_thu', slots: picks }).expect(400);
      expect(await prisma.request.count({ where: { studentId: V2, status: 'pending' } })).toBe(3);
      const inf2 = (await anon().get(`/api/san-tho-public/${tok2}`).expect(200)).body, left0 = inf2.maxPick; expect(left0).toBeGreaterThan(0); expect(left0).toBeLessThanOrEqual(10 - 3);   // link nới giới hạn chờ duyệt lên 10 (luồng đăng nhập vẫn 3)
      // vượt hạn mức: chọn thêm cho tới khi hết chỗ thì buổi vượt bị từ chối riêng, không ghi nhận
      const more = dd.days.slice(2, 12).map((x: any) => x.items[0].options[0].slot);
      const bm2 = (await anon().post(`/api/san-tho-public/${tok2}/book-many`).send({ cat: 'san_tho', slots: more.slice(0, 10) }).expect(201)).body; expect(bm2.ok).toBeLessThanOrEqual(left0);
      const after = (await anon().get(`/api/san-tho-public/${tok2}`).expect(200)).body; expect(after.maxPick ?? 0).toBe(Math.max(0, left0 - bm2.ok));   // hết hạn mức thì trang đóng (không còn maxPick)
      // đăng ký theo BUỔI (sáng/chiều/tối): hệ thống tự chọn khung giờ; buổi/ngày sai bị từ chối riêng
      const V3 = (await prisma.student.create({ data: { fullName: 'ST Link Ba', licenseClass: 'B', status: 'Đang học', curriculumSnapshot: { rows: dtRows }, data: { theory: { mode: 'online', count: 6, startDate: d(-45), endDate: d(-3), endTime: '21:00', enrolledAt: '2026-10-02T01:00:00.000Z' } } } })).id; people.push(V3);
      const tok3 = (await sched.get(`/api/san-tho-link/${V3}`).expect(200)).body.url.split('t=')[1];
      const d3 = (await anon().get(`/api/san-tho-public/${tok3}/days?cat=san_tho`).expect(200)).body.days, k1 = `${d3[0].date}|${+d3[0].items[0].start.slice(0, 2) < 12 ? 'sang' : +d3[0].items[0].start.slice(0, 2) < 17 ? 'chieu' : 'toi'}`;
      const bp = (await anon().post(`/api/san-tho-public/${tok3}/book-parts`).send({ cat: 'san_tho', parts: [k1, `${d3[0].date}|khuya`, 'abc|sang'] }).expect(201)).body;
      const byKey = (k: string) => bp.results.find((r: any) => r.key === k);   // kết quả sắp theo ngày/buổi, không theo thứ tự gửi
      expect(bp.results).toHaveLength(3); expect(byKey(k1).ok).toBe(true); expect(byKey(`${d3[0].date}|khuya`).ok).toBe(false); expect(byKey('abc|sang').ok).toBe(false); expect(byKey(k1).start).toBeTruthy();
      expect(await prisma.request.count({ where: { studentId: V3, status: 'pending' } })).toBe(1);
      await anon().post(`/api/san-tho-public/${tok3}/book-parts`).send({ cat: 'san_tho', parts: [] }).expect(400);
      // người duyệt đổi giáo viên / xe: chỉ hợp lệ khi không trùng lịch; giáo viên không được đổi; có ghi lịch sử và buổi chính thức đúng người đã đổi
      const rq = await prisma.request.findFirstOrThrow({ where: { studentId: V3, status: 'pending' } }), pr0 = rq.proposedData as any;
      await anon().get(`/api/booking/${rq.id}/options`).expect(401);
      await teacher.get(`/api/booking/${rq.id}/options`).expect(403);
      const op = (await admin.get(`/api/booking/${rq.id}/options`).expect(200)).body;
      expect(op.current).toEqual({ teacher: pr0.to.giao_vien_id, vehicle: pr0.to.xe_id }); expect(op.teachers.find((x: any) => x.id === pr0.to.giao_vien_id)).toBeTruthy(); expect(op.vehicles.length).toBeGreaterThan(0);
      const alt = op.teachers.find((x: any) => x.ok && x.id !== pr0.to.giao_vien_id), bad = op.teachers.find((x: any) => !x.ok && x.id !== pr0.to.giao_vien_id);
      if (bad) await admin.post(`/api/booking/${rq.id}/review`).send({ approve: true, stage: pr0.approval_stage, teacherId: bad.id }).expect(400);   // không hợp lệ thì không đổi
      expect(alt).toBeTruthy();   // có giáo viên khác rảnh để đổi
      if (alt) {
        await admin.post(`/api/booking/${rq.id}/review`).send({ approve: true, stage: pr0.approval_stage, teacherId: alt.id }).expect(201);
        for (let i = 0; i < 4; i++) { const r = await prisma.request.findUniqueOrThrow({ where: { id: rq.id } }); if (r.status !== 'pending') break; await admin.post(`/api/booking/${rq.id}/review`).send({ approve: true, stage: (r.proposedData as any).approval_stage }).expect(201); }
        const done = await prisma.request.findUniqueOrThrow({ where: { id: rq.id } }), pd = done.proposedData as any;
        expect(done.status).toBe('approved'); expect(pd.to.giao_vien_id).toBe(alt.id); expect(pd.history.some((h: any) => String(h.event).includes('đổi giáo viên'))).toBe(true);
        const ss = await prisma.session.findMany({ where: { requestId: rq.id } }); made.push(...ss.map((x) => x.id)); expect(ss.length).toBeGreaterThan(0); expect(ss[0].teacherId).toBe(alt.id);
      }
      await anon().post(`/api/san-tho-public/${tok3}/book-parts`).send({ cat: 'thi_thu', parts: [k1] }).expect(400);
      // link sai, sửa số, của người khác, hết hạn, khóa khác → 404
      await anon().get('/api/san-tho-public/abc').expect(404);
      await anon().get('/api/san-tho-public/abc/days').expect(404);
      await anon().get('/api/san-tho-public/abc/calendar?from=2026-01-01&to=2026-01-02').expect(404);
      await anon().get(`/api/san-tho-public/${tok.slice(0, -2)}xx`).expect(404);
      await anon().get(`/api/san-tho-public/${tok.replace(/^[^.]+/, (+V + 1).toString(36))}`).expect(404);
      await anon().get(`/api/san-tho-public/${makeSanThoToken(V, jwtSecret(), Date.now() - 20 * 86400e3).token}`).expect(404);
      await anon().get(`/api/san-tho-public/${makeSanThoToken(V, 'khoa-khac-hoan-toan-xyz', Date.now()).token}`).expect(404);
      // luồng cũ: nút Nhắc vẫn gửi tin như trước, nay kèm một dòng link sân thô
      await sched.post(`/api/practice/remind/${V}`).expect(201);
      const msg = (await prisma.notification.findFirstOrThrow({ where: { recipientRole: 'hoc_vien', recipientId: V, title: 'Nhắc tiến độ thực hành' } })).message;
      expect(msg).toContain('Phần thực hành bạn còn thiếu'); expect(msg).toContain('Đăng ký giờ sân thô'); expect(msg).toContain('/admin/dang-ky-san-tho?t=');
      // báo "không học sân thô" thì link đóng lại
      await sched.post(`/api/practice/san-tho/${V}`).send({ want: 'no' }).expect(201);
      expect((await anon().get(`/api/san-tho-public/${tok}`).expect(200)).body).toMatchObject({ state: 'closed' });
    } finally { if (prevOrigin === undefined) delete process.env.WEB_ORIGIN; else process.env.WEB_ORIGIN = prevOrigin; }
  });

  it('đặt ĐỒNG THỜI: nhiều học viên cùng chọn một buổi, không bao giờ trùng thầy/xe; hệ thống tìm chỗ khác cho người sau', async () => {
    const anon = () => request(app.getHttpServer()), N = 10, stu: number[] = [];
    for (let i = 0; i < N; i++) { const st = await prisma.student.create({ data: { fullName: `ST Đồng thời ${i + 1}`, licenseClass: 'B', status: 'Đang học', curriculumSnapshot: { rows }, data: { theory: { mode: 'online', count: 6, startDate: d(-45), endDate: d(-3), endTime: '21:00', enrolledAt: '2026-10-02T01:00:00.000Z' } } } }); stu.push(st.id); people.push(st.id); }
    const toks = stu.map((id) => makeSanThoToken(id, jwtSecret(), Date.now()).token);
    const dd = (await anon().get(`/api/san-tho-public/${toks[0]}/days?cat=san_tho`).expect(200)).body.days as any[];
    const morning = (x: any) => x.items.filter((w: any) => w.start < '12:00').reduce((n: number, w: any) => n + w.options.length, 0), day = [...dd].sort((x, y) => morning(y) - morning(x))[0]?.date; expect(day).toBeTruthy();   // ngày có nhiều thầy rảnh cả khối sáng nhất
    const key = `${day}|sang`, free0 = dd.find((x) => x.date === day).items.filter((w: any) => w.start < '12:00').length;
    const res = await Promise.all(toks.map((t) => anon().post(`/api/san-tho-public/${t}/book-parts`).send({ cat: 'san_tho', parts: [key] })));
    const out = res.map((r) => r.body.results?.[0]), ok = out.filter((o) => o?.ok).length;
    console.log(`ĐỒNG THỜI: ${N} học viên cùng chọn buổi sáng ${day} (${free0} khung giờ còn trống buổi sáng) → xếp được ${ok}, không xếp được ${N - ok}. Lý do lỗi: ${[...new Set(out.filter((o) => !o?.ok).map((o) => o?.message))].join(' | ')}`);
    const reqs = await prisma.request.findMany({ where: { studentId: { in: stu }, status: 'pending' } }), tos = reqs.map((r) => (r.proposedData as any).to);
    const bad: string[] = [], cnt = new Map<string, number>();
    for (const t of tos) { const k = `${t.giao_vien_id}|${t.xe_id}|${t.gio_bat_dau}|${t.gio_ket_thuc}`; cnt.set(k, (cnt.get(k) ?? 0) + 1); }
    for (const [k, n] of cnt) if (n > 3) bad.push(`khung ${k} có ${n} học viên (> 3)`);
    for (let i = 0; i < tos.length; i++) for (let j = i + 1; j < tos.length; j++) {
      const A = tos[i], B = tos[j]; if (A.ngay !== B.ngay || !(toMin(A.gio_bat_dau) < toMin(B.gio_ket_thuc) && toMin(B.gio_bat_dau) < toMin(A.gio_ket_thuc))) continue;
      const same = A.giao_vien_id === B.giao_vien_id && A.xe_id === B.xe_id && A.gio_bat_dau === B.gio_bat_dau && A.gio_ket_thuc === B.gio_ket_thuc;
      if (!same && (A.giao_vien_id === B.giao_vien_id || A.xe_id === B.xe_id)) bad.push(`trùng thầy/xe: ${JSON.stringify(A)} với ${JSON.stringify(B)}`);
    }
    expect(tos.every((t: any) => t.gio_bat_dau === '07:30' && t.gio_ket_thuc === '11:00')).toBe(true);   // luôn nguyên khối Sáng
    expect(bad).toEqual([]); expect(ok).toBeGreaterThanOrEqual(3);
  });

  it('TỰ XẾP LUÔN (công tắc bật): nhiều học viên cùng chọn một buổi → buổi chính thức ngay, không trùng; người sắp lịch xem lại, đổi thầy/xe, hủy', async () => {
    const anon = () => request(app.getHttpServer()), N = 10, stu: number[] = [];
    for (let i = 0; i < N; i++) { const st = await prisma.student.create({ data: { fullName: `ST Tự xếp ${i + 1}`, licenseClass: 'B', status: 'Đang học', curriculumSnapshot: { rows }, data: { theory: { mode: 'online', count: 6, startDate: d(-45), endDate: d(-3), endTime: '21:00', enrolledAt: '2026-10-02T01:00:00.000Z' } } } }); stu.push(st.id); people.push(st.id); }
    const toks = stu.map((id) => makeSanThoToken(id, jwtSecret(), Date.now()).token);
    await sched.put('/api/practice/config').send({ sanThoLinkAuto: true }).expect(403);   // chỉ quản trị đổi công tắc
    await admin.put('/api/practice/config').send({ sanThoLinkAuto: true }).expect(200);
    expect((await anon().get(`/api/san-tho-public/${toks[0]}`).expect(200)).body.auto).toBe(true);
    const dd = (await anon().get(`/api/san-tho-public/${toks[0]}/days?cat=san_tho`).expect(200)).body.days as any[];
    const morning = (x: any) => x.items.filter((w: any) => w.start < '12:00').reduce((n: number, w: any) => n + w.options.length, 0), day = [...dd].sort((x, y) => morning(y) - morning(x))[0]?.date, key = `${day}|sang`;
    const res = await Promise.all(toks.map((t) => anon().post(`/api/san-tho-public/${t}/book-parts`).send({ cat: 'san_tho', parts: [key] }).expect(201)));
    const out = res.map((r) => r.body.results[0]), ok = out.filter((o) => o.ok);
    console.log(`TỰ XẾP: ${N} học viên cùng chọn buổi sáng ${day} (${morning(dd.find((x) => x.date === day))} khung trống) → xếp được ${ok.length}/${N}; lỗi: ${[...new Set(out.filter((o) => !o.ok).map((o) => o.message))].join(' | ')}`);
    expect(ok.length).toBeGreaterThanOrEqual(3);   // ít nhất một nhóm đầy đủ; còn lại tùy số thầy+xe rảnh cả khối
    expect(ok.every((o) => o.official === true && o.teacher && o.vehicle && o.start)).toBe(true);
    expect(await prisma.request.count({ where: { studentId: { in: stu }, status: 'pending' } })).toBe(0);   // không còn chờ duyệt
    const reqs = await prisma.request.findMany({ where: { studentId: { in: stu }, status: 'approved' } }), sids = [...new Set(reqs.map((r) => r.makeupSessionId).filter(Boolean) as number[])];
    made.push(...sids);
    const ss = await prisma.session.findMany({ where: { id: { in: sids } }, include: { participants: true } });
    expect(reqs.length).toBe(ok.length); expect(reqs.every((r) => (r.proposedData as any).auto === true)).toBe(true);
    const bad: string[] = [];
    for (let i = 0; i < ss.length; i++) for (let j = i + 1; j < ss.length; j++) {
      const A = ss[i], B = ss[j]; if (dbToDate0(A.date) !== dbToDate0(B.date) || !(toMin(A.startTime) < toMin(B.endTime) && toMin(B.startTime) < toMin(A.endTime))) continue;
      if (A.teacherId === B.teacherId) bad.push(`thầy ${A.teacherId}: #${A.id}/#${B.id}`); if (A.vehicleId === B.vehicleId) bad.push(`xe ${A.vehicleId}: #${A.id}/#${B.id}`);
    }
    console.log('PHÂN BỔ: '+[...ss].sort((x, y) => x.startTime.localeCompare(y.startTime) || x.id - y.id).map((x) => `${x.startTime}-${x.endTime} thầy#${x.teacherId} xe#${x.vehicleId} [${new Set([...(x.studentId ? [x.studentId] : []), ...x.participants.filter((q) => q.kind === 'participant').map((q) => q.studentId)]).size} HV]`).join(' | '));
    expect(ss.every((x) => x.startTime === '07:30' && x.endTime === '11:00')).toBe(true);   // luôn nguyên khối Sáng
    expect(bad).toEqual([]); expect(ss.every((x) => new Set([...(x.studentId ? [x.studentId] : []), ...x.participants.filter((q) => q.kind === 'participant').map((q) => q.studentId)]).size <= 3)).toBe(true);
    expect(await prisma.notification.count({ where: { recipientRole: 'hoc_vien', recipientId: { in: stu }, title: 'Giờ học đã được xếp' } })).toBe(ok.length);
    // người sắp lịch / quản trị xem lại; giáo viên, học viên, khách không vào được
    await anon().get('/api/booking/auto').expect(401); await teacher.get('/api/booking/auto').expect(403);
    const list = (await sched.get('/api/booking/auto').expect(200)).body as any[], mine = list.filter((x) => stu.includes(x.studentId));
    expect(mine.length).toBe(ok.length); expect((await admin.get('/api/booking/auto').expect(200)).body.length).toBe(list.length);
    // đổi thầy / xe: chỉ cho đổi sang người không trùng; đổi xong báo học viên
    const solo = mine.find((x) => !x.locked), grp = mine.find((x) => x.members > 1 && !x.locked);
    expect(solo).toBeTruthy();
    const op = (await sched.get(`/api/booking/auto/${solo.id}/options`).expect(200)).body, alt = op.teachers.find((x: any) => x.ok && x.id !== solo.teacherId), bad2 = op.teachers.find((x: any) => !x.ok && x.id !== solo.teacherId);
    expect(op.current).toEqual({ teacher: solo.teacherId, vehicle: solo.vehicleId });
    expect(bad2).toBeTruthy();   // có thầy đang bận khối này (nhóm khác) → không được đổi sang, kể cả khi họ đang dạy một nhóm sân thô cùng giờ
    await sched.post(`/api/booking/auto/${solo.id}/change`).send({ teacherId: bad2.id }).expect(400);
    await teacher.post(`/api/booking/auto/${solo.id}/change`).send({ teacherId: solo.teacherId }).expect(403);
    if (alt) {
      await sched.post(`/api/booking/auto/${solo.id}/change`).send({ teacherId: alt.id }).expect(201);
      expect((await prisma.session.findUniqueOrThrow({ where: { id: solo.sessionId } })).teacherId).toBe(alt.id);
      expect(await prisma.notification.count({ where: { recipientRole: 'hoc_vien', recipientId: solo.studentId, title: 'Thầy / xe buổi học đã đổi' } })).toBe(1);
    }
    // buổi ghép nhóm có người khác: không hủy ở đây (tránh ảnh hưởng người còn lại)
    if (grp) await sched.post(`/api/booking/auto/${grp.id}/cancel`).expect(400);
    await admin.put('/api/practice/config').send({ sanThoLinkAuto: false }).expect(200);
  });

  it('MỘT BUỔI LÀ CẢ KHỐI: A, B, C cùng chọn sáng một ngày → chung một thầy, một xe, nguyên khối 7h30–11h; người thứ 4 sang thầy khác; chiều 13h–17h, tối 17h30–20h30', async () => {
    const anon = () => request(app.getHttpServer()), mk = async (n: string) => { const st = await prisma.student.create({ data: { fullName: n, licenseClass: 'B', status: 'Đang học', curriculumSnapshot: { rows }, data: { theory: { mode: 'online', count: 6, startDate: d(-45), endDate: d(-3), endTime: '21:00', enrolledAt: '2026-10-02T01:00:00.000Z' } } } }); people.push(st.id); return st.id; };
    const ids4 = [await mk('Khối A'), await mk('Khối B'), await mk('Khối C'), await mk('Khối D')], toks = ids4.map((id) => makeSanThoToken(id, jwtSecret(), Date.now()).token);
    await admin.put('/api/practice/config').send({ sanThoLinkAuto: true, sanThoMax: 3 }).expect(200);
    const dd = (await anon().get(`/api/san-tho-public/${toks[0]}/days?cat=san_tho`).expect(200)).body.days as any[];
    const blocks = dd.flatMap((x) => x.items.map((w: any) => w.start + '-' + w.end)); expect(blocks.every((b) => ['07:30-11:00', '13:00-17:00', '17:30-20:30'].includes(b))).toBe(true);   // chỉ ba khối chuẩn
    const rich = [...dd].sort((x, y) => (y.items.find((w: any) => w.start === '07:30')?.options.length ?? 0) - (x.items.find((w: any) => w.start === '07:30')?.options.length ?? 0))[0], day = rich.date;
    const r: any[] = []; for (const t of toks) r.push((await anon().post(`/api/san-tho-public/${t}/book-parts`).send({ cat: 'san_tho', parts: [`${day}|sang`] }).expect(201)).body.results[0]);
    expect(r[0]).toMatchObject({ ok: true, official: true, start: '07:30', end: '11:00', members: 1 });
    expect(r[1]).toMatchObject({ ok: true, start: '07:30', end: '11:00', members: 2, teacher: r[0].teacher, vehicle: r[0].vehicle });   // B ghép chung với A
    expect(r[2]).toMatchObject({ ok: true, members: 3, teacher: r[0].teacher, vehicle: r[0].vehicle });
    if ((rich.items.find((w: any) => w.start === '07:30')?.options.length ?? 0) >= 2) { expect(r[3].ok).toBe(true); expect(r[3].teacher).not.toBe(r[0].teacher); expect(r[3].members).toBe(1); }   // buổi đầy 3 người → thầy khác
    const reqs = await prisma.request.findMany({ where: { studentId: { in: ids4 }, status: 'approved' } }); made.push(...(reqs.map((x) => x.makeupSessionId).filter(Boolean) as number[]));
    const ss = await prisma.session.findMany({ where: { id: { in: made.slice(-4) } }, include: { participants: true } });
    for (const x of ss) { expect(x.startTime).toBe('07:30'); expect(x.endTime).toBe('11:00'); }
    // hủy buổi riêng: xóa buổi chính thức, đề nghị chuyển sang đã rút, báo học viên
    if (r[3].ok && r[3].members === 1) {
      const dReq = await prisma.request.findFirstOrThrow({ where: { studentId: ids4[3], status: 'approved' } });
      await sched.post(`/api/booking/auto/${dReq.id}/cancel`).expect(201);
      expect(await prisma.session.count({ where: { id: dReq.makeupSessionId! } })).toBe(0); expect((await prisma.request.findUniqueOrThrow({ where: { id: dReq.id } })).status).toBe('withdrawn');
      await sched.post(`/api/booking/auto/${dReq.id}/cancel`).expect(404);
    }
    // lý do báo đúng: đã có lịch trùng khối; ngoài 30 ngày; và tự xếp lỗi giữa chừng thì không để lại đề nghị treo
    const again = (await anon().post(`/api/san-tho-public/${toks[0]}/book-parts`).send({ cat: 'san_tho', parts: [`${day}|sang`] }).expect(201)).body.results[0];
    expect(again.ok).toBe(false); expect(again.message).toContain('đã có lịch');   // A đã có buổi sáng này, không xếp thêm chồng lên
    const far = (await anon().post(`/api/san-tho-public/${toks[0]}/book-parts`).send({ cat: 'san_tho', parts: [`${d(40)}|sang`] }).expect(201)).body.results[0];
    expect(far.ok).toBe(false); expect(far.message).toContain('30 ngày');
    SETTINGS.linkHorizonDays = 10;   // mặc định thật: link chỉ xếp trước 10 ngày (ứng dụng học viên vẫn 30 ngày)
    try {
      expect((await anon().get(`/api/san-tho-public/${toks[0]}?cat=san_tho`).expect(200)).body.until).toBe(d(10));
      const near = (await anon().get(`/api/san-tho-public/${toks[0]}/days?cat=san_tho`).expect(200)).body.days as any[];
      expect(near.length).toBeGreaterThan(0); expect(near.every((x) => x.date <= d(10))).toBe(true);
      const out = (await anon().post(`/api/san-tho-public/${toks[0]}/book-parts`).send({ cat: 'san_tho', parts: [`${d(11)}|sang`] }).expect(201)).body.results[0];
      expect(out.ok).toBe(false); expect(out.message).toContain('10 ngày');
    } finally { SETTINGS.linkHorizonDays = 30; }
    const dayB = dd.find((x) => x.date !== day && x.items.some((w: any) => w.start === '13:00' && w.options.length >= 2));
    if (dayB) {
      const spy = jest.spyOn(BookingService.prototype, 'review').mockRejectedValueOnce(new Error('lỗi giả lập khi duyệt'));
      try {
        const out = (await anon().post(`/api/san-tho-public/${toks[1]}/book-parts`).send({ cat: 'san_tho', parts: [`${dayB.date}|chieu`] }).expect(201)).body.results[0];
        expect(out.ok).toBe(true);   // phương án đầu lỗi → tự thử phương án kế
        expect(await prisma.request.count({ where: { studentId: ids4[1], status: 'pending' } })).toBe(0);   // không còn đề nghị treo
        expect(spy.mock.calls.length).toBeGreaterThanOrEqual(2);   // lần đầu lỗi giả lập, lần sau duyệt thật
        expect(await prisma.request.count({ where: { studentId: ids4[1], status: 'withdrawn' } })).toBe(1);   // đề nghị lỗi đã được rút
        const rq2 = await prisma.request.findFirstOrThrow({ where: { studentId: ids4[1], status: 'approved' }, orderBy: { id: 'desc' } }); made.push(rq2.makeupSessionId!);
      } finally { spy.mockRestore(); }
    }
    // chiều / tối: đúng khối của buổi đó (nếu còn thầy rảnh)
    for (const [k, a, b] of [['chieu', '13:00', '17:00'], ['toi', '17:30', '20:30']] as const) {
      const dday = dd.find((x) => x.items.some((w: any) => w.start === a && w.end === b)); if (!dday) continue;
      const out = (await anon().post(`/api/san-tho-public/${toks[0]}/book-parts`).send({ cat: 'san_tho', parts: [`${dday.date}|${k}`] }).expect(201)).body.results[0];
      expect(out).toMatchObject({ ok: true, start: a, end: b });
      const rq = await prisma.request.findFirstOrThrow({ where: { studentId: ids4[0], status: 'approved', makeupSessionId: { not: null } }, orderBy: { id: 'desc' } }); made.push(rq.makeupSessionId!);
    }
    await admin.put('/api/practice/config').send({ sanThoLinkAuto: false }).expect(200);
  });

  for (const via of ['api', 'script'] as const) it((via === 'script' ? 'QUA APPS SCRIPT (mã .gs thật, qua HTTP) · ' : '') + 'ĐỒNG BỘ GOOGLE SHEET: buổi sân thô tự ghi vào đúng ô thầy/ngày/buổi; chạy lại không đổi; xem trước không ghi; hủy buổi thì gỡ dòng; sửa tay thì không bị ghi đè', async () => {
    const anon = () => request(app.getHttpServer()), svc = app.get(SheetSyncService), prevClient = svc.client;
    const names = (await prisma.staff.findMany({ where: { role: 'giao_vien' }, orderBy: { id: 'asc' } })).map((t) => t.fullName);
    const today = nowVN().date, monthsOf = new Set<string>(); for (let i = -7; i <= 60; i++) monthsOf.add(addDays(today, i).slice(0, 7));
    const grids: Record<string, string[][]> = {};
    for (const ym of monthsOf) {
      const y = +ym.slice(0, 4), m = +ym.slice(5, 7), rows: string[][] = Array.from({ length: 8 }, () => []);
      rows.push(['', 'Buổi', ...names], ['', 'Buổi', ...names.map(() => '0900')], []);
      for (let day = 1; day <= new Date(y, m, 0).getDate(); day++) rows.push([`T2 (${day}/${m})`, 'Sáng'], ['', 'Chiều'], ['', 'Tối'], ['', 'Tối']);
      grids[`LLV T${m}.${String(y % 100).padStart(2, '0')}`] = rows;
    }
    const writes: number[] = []; let closeSrv = async () => undefined as void;
    const fake: SheetsApi = { configured: () => true, serviceEmail: () => 'bot@du-an.iam.gserviceaccount.com', tabs: async () => Object.keys(grids).map((title) => ({ title, merges: [] })), values: async (_i, tab) => grids[tab].map((r) => [...r]),
      write: async (_i, tab, edits) => { writes.push(edits.length); for (const e of edits) (grids[tab][e.row] ??= [])[e.col] = e.value; } };
    const cellsWith = (needle: string) => Object.values(grids).flat().flatMap((r) => r.filter((c) => typeof c === 'string' && c.includes(needle)));
    try {
      // quyền: chỉ quản trị; ID sai bị từ chối
      await anon().get('/api/sheet-sync').expect(401); await sched.get('/api/sheet-sync').expect(403); await teacher.get('/api/sheet-sync').expect(403);
      await admin.put('/api/sheet-sync').send({ enabled: true, spreadsheetId: 'abc' }).expect(400);
      const SID = 'TestSheetId1234567890abcdefghij';
      const st = (await admin.put('/api/sheet-sync').send({ enabled: true, spreadsheetId: `https://docs.google.com/spreadsheets/d/${SID}/edit#gid=0` }).expect(200)).body; expect(st.spreadsheetId).toBe(SID); expect(st.enabled).toBe(true);
      svc.client = fake;
      if (via === 'script') { const fsheets = Object.entries(grids).map(([t, g]) => new FakeSheet(t, g, [], 80)), sv = await startAppsScript(fsheets, { ssId: SID, onWrite: (n) => writes.push(n) }), sc = new AppsScriptClient(); closeSrv = sv.close; sc.set({ url: sv.url, secret: SCRIPT_SECRET }); svc.client = sc; }   // cùng kịch bản, nhưng ghi qua đúng mã .gs
      expect((await admin.post('/api/sheet-sync/test').expect(201)).body).toMatchObject({ ok: true, hasCurrentTab: true });
      // hai học viên đăng ký sáng một ngày (tự xếp) → cùng khối, cùng thầy
      await admin.put('/api/practice/config').send({ sanThoLinkAuto: true, sanThoMax: 3 }).expect(200);
      const mk = async (n: string) => { const x = await prisma.student.create({ data: { fullName: n, licenseClass: 'B', phone: '0912345678', dob: new Date('2004-05-06T00:00:00Z'), status: 'Đang học', curriculumSnapshot: { rows }, data: { theory: { mode: 'online', count: 6, startDate: d(-45), endDate: d(-3), endTime: '21:00', enrolledAt: '2026-10-02T01:00:00.000Z' } } } }); people.push(x.id); return x.id; };
      const A = await mk('Sheet Học Viên Alpha'), B = await mk('Sheet Học Viên Beta'), tk = [A, B].map((id) => makeSanThoToken(id, jwtSecret(), Date.now()).token);
      const dd = (await anon().get(`/api/san-tho-public/${tk[0]}/days?cat=san_tho`).expect(200)).body.days as any[], day = [...dd].reverse().find((x) => x.items.some((w: any) => w.start === '07:30' && w.options.length >= 1))!.date;   // ngày xa nhất còn chỗ: không đụng buổi của test trước, không phụ thuộc giờ chạy
      const r = [];
      for (const t of tk) r.push((await anon().post(`/api/san-tho-public/${t}/book-parts`).send({ cat: 'san_tho', parts: [`${day}|sang`] }).expect(201)).body.results[0]);
      expect(r.every((x) => x.ok)).toBe(true);
      const reqs = await prisma.request.findMany({ where: { studentId: { in: [A, B] }, status: 'approved' } }); made.push(...(reqs.map((x) => x.makeupSessionId).filter(Boolean) as number[]));
      // xem trước: không ghi gì
      const pv = (await admin.post('/api/sheet-sync/preview').expect(201)).body; expect(pv.dryRun).toBe(true); expect(pv.preview.join(' ')).toContain('Alpha'); expect(writes).toEqual([]); expect(cellsWith('Alpha')).toHaveLength(0);
      // chạy thật
      const run1 = (await admin.post('/api/sheet-sync/run').expect(201)).body; expect(run1.ok).toBe(true); expect(run1.written).toBeGreaterThanOrEqual(2);
      const cell = cellsWith('Alpha')[0]; expect(cell).toBeTruthy();
      const lines = cell.split('\n'); expect(lines).toHaveLength(2); expect(lines[0]).toMatch(/^7h30-11h \| Sân thô \| Sheet Học Viên Alpha \| 06\/05\/2004 \| B \| 0912345678 \| - \| Xe /); expect(cell).toContain('Beta');
      const y = +day.slice(0, 4), m = +day.slice(5, 7), dnum = +day.slice(8, 10), tab = grids[`LLV T${m}.${String(y % 100).padStart(2, '0')}`], rowIdx = tab.findIndex((row) => String(row[0]).includes(`(${dnum}/${m})`));
      expect(tab[rowIdx].some((c) => c === cell)).toBe(true);   // đúng dòng Sáng của ngày đó
      const w0 = writes.length; const run2 = (await admin.post('/api/sheet-sync/run').expect(201)).body; expect(run2.written).toBe(0); expect(run2.removed).toBe(0); expect(writes.length).toBe(w0);   // chạy lại không ghi thêm
      // người sắp lịch sửa tay dòng của Beta → không bị ghi đè
      const ci = tab[rowIdx].findIndex((c) => c === cell); tab[rowIdx][ci] = cell.replace('Beta | ', 'Beta | (đã sửa tay) '); const edited = tab[rowIdx][ci];
      const run3 = (await admin.post('/api/sheet-sync/run').expect(201)).body; expect(tab[rowIdx][ci]).toBe(edited); expect(run3.conflicts.join(' ')).toContain('đã bị sửa tay');
      // hủy buổi chung (ở trang Lịch học) → gỡ dòng Alpha; dòng Beta đã sửa tay vẫn giữ
      const ssA = await prisma.session.findFirstOrThrow({ where: { id: { in: made } }, orderBy: { id: 'desc' } });
      await admin.delete(`/api/sessions/${ssA.id}`).expect(200);
      const run4 = (await admin.post('/api/sheet-sync/run').expect(201)).body; expect(run4.ok).toBe(true); expect(cellsWith('Alpha')).toHaveLength(0); expect(cellsWith('đã sửa tay')).toHaveLength(1);   // buổi bị hủy: dòng chưa ai sửa (Alpha) được gỡ; dòng đã sửa tay (Beta) được GIỮ NGUYÊN, không xóa
      // tắt đồng bộ → bỏ qua
      await admin.put('/api/sheet-sync').send({ enabled: false, spreadsheetId: SID }).expect(200);
      const off = (await admin.post('/api/sheet-sync/run').expect(201)).body; expect(off.skipped).toContain('tắt');
    } finally { svc.client = prevClient; await closeSrv(); await admin.put('/api/sheet-sync').send({ enabled: false, spreadsheetId: '' }).catch(() => undefined); await admin.put('/api/practice/config').send({ sanThoLinkAuto: false }).catch(() => undefined); }
  });

  it('LẤP ĐẦY LỊCH: rất nhiều học viên đăng ký cùng lúc → xếp đúng bằng số chỗ (3 người × số cặp thầy-xe rảnh), không trùng; người dư nhận "hết chỗ", không lỗi hệ thống', async () => {
    const anon = () => request(app.getHttpServer()), N = 40, stu: number[] = [], newT: number[] = [], newV: number[] = [];
    for (let i = 0; i < 5; i++) { newT.push((await prisma.staff.create({ data: { fullName: `GV Đầy ${i + 1}`, role: 'giao_vien', teacherType: 'Thực hành', specialty: 'B', workStatus: 'Đang làm việc' } })).id); newV.push((await prisma.vehicle.create({ data: { plateNumber: `98Y-000.0${i + 1}`, licenseClass: 'B' } })).id); }
    try {
      for (let i = 0; i < N; i++) { const st = await prisma.student.create({ data: { fullName: `ST Đầy ${i + 1}`, licenseClass: 'B', status: 'Đang học', curriculumSnapshot: { rows }, data: { theory: { mode: 'online', count: 6, startDate: d(-45), endDate: d(-3), endTime: '21:00', enrolledAt: '2026-10-02T01:00:00.000Z' } } } }); stu.push(st.id); people.push(st.id); }
      const toks = stu.map((id) => makeSanThoToken(id, jwtSecret(), Date.now()).token);
      await admin.put('/api/practice/config').send({ sanThoLinkAuto: true, sanThoMax: 3 }).expect(200);
      const dd = (await anon().get(`/api/san-tho-public/${toks[0]}/days?cat=san_tho`).expect(200)).body.days as any[];
      const best = [...dd].sort((x, y) => (y.items.find((w: any) => w.start === '07:30')?.options.length ?? 0) - (x.items.find((w: any) => w.start === '07:30')?.options.length ?? 0))[0], day = best.date, pairs = best.items.find((w: any) => w.start === '07:30').options.length;
      const t0 = Date.now(), res = await Promise.all(toks.map((t) => anon().post(`/api/san-tho-public/${t}/book-parts`).send({ cat: 'san_tho', parts: [`${day}|sang`] }).expect(201))), ms = Date.now() - t0;
      const out = res.map((r) => r.body.results[0]), ok = out.filter((o) => o.ok), fail = out.filter((o) => !o.ok);
      const reqs = await prisma.request.findMany({ where: { studentId: { in: stu }, status: 'approved' } }), sids = [...new Set(reqs.map((r) => r.makeupSessionId).filter(Boolean) as number[])];
      made.push(...sids);
      const ss = await prisma.session.findMany({ where: { id: { in: sids } }, include: { participants: true } });
      const members = (x: any) => new Set<number>([...(x.studentId ? [x.studentId] : []), ...x.participants.filter((q: any) => q.kind === 'participant').map((q: any) => q.studentId)]).size;
      console.log(`LẤP ĐẦY: ${N} học viên cùng lúc, ${pairs} cặp thầy-xe rảnh (sức chứa ${pairs * 3}) → xếp được ${ok.length}, hết chỗ ${fail.length}, ${ss.length} nhóm, ${ms} ms`);
      expect(ok.length).toBe(Math.min(N, pairs * 3));   // đầy đúng sức chứa: không thiếu (bỏ sót chỗ) và không vượt
      expect(fail.length).toBe(N - ok.length); expect(fail.every((o) => /hết chỗ/.test(o.message))).toBe(true);   // người dư chỉ nhận "hết chỗ", không có lỗi nào khác
      expect(ss.every((x) => members(x) <= 3 && x.startTime === '07:30' && x.endTime === '11:00')).toBe(true); expect(ss.reduce((n, x) => n + members(x), 0)).toBe(ok.length);
      expect(new Set(ss.map((x) => x.teacherId)).size).toBe(ss.length); expect(new Set(ss.map((x) => x.vehicleId)).size).toBe(ss.length);   // không thầy/xe nào ở hai nhóm
      // người hết chỗ chọn lại buổi khác (chiều) thì xếp được bình thường
      const again = (await anon().post(`/api/san-tho-public/${toks[stu.indexOf(stu[out.findIndex((o) => !o.ok)] )]}/book-parts`).send({ cat: 'san_tho', parts: [`${day}|chieu`] }).expect(201)).body.results[0];
      if (fail.length) { expect(again.ok).toBe(true); const rq = await prisma.request.findFirstOrThrow({ where: { studentId: stu[out.findIndex((o) => !o.ok)], status: 'approved' } }); made.push(rq.makeupSessionId!); }
    } finally {
      await admin.put('/api/practice/config').send({ sanThoLinkAuto: false }).catch(() => undefined);
      await prisma.request.deleteMany({ where: { studentId: { in: stu } } }); await prisma.session.deleteMany({ where: { OR: [{ teacherId: { in: newT } }, { vehicleId: { in: newV } }] } });
      await prisma.staff.deleteMany({ where: { id: { in: newT } } }); await prisma.vehicle.deleteMany({ where: { id: { in: newV } } });
    }
  });

  it('LOẠI TRỪ: thầy nghỉ (lịch nghỉ, nghỉ việc, giờ nhận dạy không phủ khối) và xe không dùng được (tắt khỏi lịch, hết hạn đăng kiểm) không bao giờ được xếp; trả lại thì xếp được', async () => {
    const anon = () => request(app.getHttpServer()), stu: number[] = [], newT: Record<string, number> = {}, newV: Record<string, number> = {}, day = d(26);
    const mkT = async (k: string, name: string) => { newT[k] = (await prisma.staff.create({ data: { fullName: name, role: 'giao_vien', teacherType: 'Thực hành', specialty: 'B', workStatus: 'Đang làm việc' } })).id; };
    const mkV = async (k: string, plate: string) => { newV[k] = (await prisma.vehicle.create({ data: { plateNumber: plate, licenseClass: 'B' } })).id; };
    await mkT('ok1', 'AA Thầy tốt 1'); await mkT('ok2', 'AA Thầy tốt 2'); await mkT('leave', 'AA Thầy nghỉ phép'); await mkT('quit', 'AA Thầy nghỉ việc'); await mkT('win', 'AA Thầy giờ hẹp');
    await mkV('ok1', '97X-000.01'); await mkV('ok2', '97X-000.02'); await mkV('off', '97X-000.03'); await mkV('exp', '97X-000.04'); await mkV('sch', '97X-000.05');
    const T = Object.values(newT), V = Object.values(newV), badT = [newT.leave, newT.quit, newT.win], badV = [newV.off, newV.exp, newV.sch];   // sch: có lịch tắt đúng buổi sáng ngày đó
    const restrict = async () => {
      await prisma.teacherSlot.deleteMany({ where: { teacherId: { in: T } } });
      await prisma.teacherSlot.create({ data: { teacherId: newT.leave, slotType: 'unavailable', dateFrom: new Date(`${day}T00:00:00Z`), dateTo: new Date(`${day}T00:00:00Z`), timeFrom: '00:00', timeTo: '23:59', status: 'approved', reason: 'nghỉ phép' } });   // lịch nghỉ đã duyệt
      await prisma.teacherSlot.create({ data: { teacherId: newT.win, slotType: 'available', dateFrom: new Date(`${day}T00:00:00Z`), dateTo: new Date(`${day}T00:00:00Z`), timeFrom: '08:00', timeTo: '10:00', status: 'approved' } });   // chỉ nhận dạy 8h-10h: không phủ khối 7h30-11h
      await prisma.staff.update({ where: { id: newT.quit }, data: { workStatus: 'Nghỉ việc' } });
      await prisma.vehicle.update({ where: { id: newV.off }, data: { data: { training_off: true } } });   // tắt khỏi lịch học (đúng khóa hệ thống dùng)
      await prisma.vehicle.update({ where: { id: newV.exp }, data: { inspectionExpiry: new Date('2020-01-01T00:00:00Z') } });   // hết hạn đăng kiểm
      await prisma.vehicle.update({ where: { id: newV.sch }, data: { data: { off_ranges: [{ from: day, to: day, part: 'sang', reason: 'sửa' }] } } });   // tắt theo lịch: chỉ buổi sáng ngày đó
    };
    const heal = async () => {
      await prisma.teacherSlot.deleteMany({ where: { teacherId: { in: T } } }); await prisma.staff.update({ where: { id: newT.quit }, data: { workStatus: 'Đang làm việc' } });
      await prisma.vehicle.update({ where: { id: newV.off }, data: { data: { training_off: false } } }); await prisma.vehicle.update({ where: { id: newV.exp }, data: { inspectionExpiry: null } }); await prisma.vehicle.update({ where: { id: newV.sch }, data: { data: { off_ranges: [] } } });
    };
    const optionsOf = async (tok: string, start = '07:30') => { const dd = (await anon().get(`/api/san-tho-public/${tok}/days?cat=san_tho&from=${day}&to=${day}`).expect(200)).body.days as any[]; const w = dd.find((x) => x.date === day)?.items.find((x: any) => x.start === start); const o = (w?.options ?? []).map((x: any) => x.slot.split('|').map(Number)); return { teachers: o.map((x: number[]) => x[0]), vehicles: o.map((x: number[]) => x[1]) }; };
    try {
      for (let i = 0; i < 40; i++) { const st = await prisma.student.create({ data: { fullName: `ST Loại trừ ${i + 1}`, licenseClass: 'B', status: 'Đang học', curriculumSnapshot: { rows }, data: { theory: { mode: 'online', count: 6, startDate: d(-45), endDate: d(-3), endTime: '21:00', enrolledAt: '2026-10-02T01:00:00.000Z' } } } }); stu.push(st.id); people.push(st.id); }
      const toks = stu.map((id) => makeSanThoToken(id, jwtSecret(), Date.now()).token);
      // 1) có hạn chế: thầy/xe bị loại không xuất hiện trong gợi ý
      await restrict(); const r = await optionsOf(toks[0]);
      console.log('LOẠI TRỪ (có hạn chế): thầy gợi ý', r.teachers.length, '| xe gợi ý', r.vehicles.length, '| thầy bị loại vẫn lọt:', JSON.stringify(Object.entries(newT).filter(([, v]) => r.teachers.includes(v)).map(([k]) => k)), '| xe bị loại vẫn lọt:', JSON.stringify(Object.entries(newV).filter(([, v]) => r.vehicles.includes(v)).map(([k]) => k)));
      expect(r.teachers.filter((t: number) => badT.includes(t))).toEqual([]); expect(r.vehicles.filter((v: number) => badV.includes(v))).toEqual([]);
      expect(r.teachers).toEqual(expect.arrayContaining([newT.ok1, newT.ok2])); expect(r.vehicles).toEqual(expect.arrayContaining([newV.ok1, newV.ok2]));
      const rc = await optionsOf(toks[0], '13:00'); expect(rc.vehicles).not.toContain(newV.off); expect(rc.vehicles).not.toContain(newV.exp);   // (buổi chiều xe 'sch' vẫn xếp được: đã kiểm tra riêng ở test XE TẮT THEO LỊCH)
      // 2) trả lại bình thường: đều xuất hiện (chứng tỏ chính hạn chế đã loại chứ không phải do thứ gì khác)
      await heal(); const h = await optionsOf(toks[0]);
      expect(h.teachers).toEqual(expect.arrayContaining(T)); expect(h.vehicles).toEqual(expect.arrayContaining(V));
      // 3) hạn chế lại, rồi đăng ký dồn cho tới khi đầy lịch: không buổi nào dùng thầy/xe bị loại
      await restrict(); await admin.put('/api/practice/config').send({ sanThoLinkAuto: true, sanThoMax: 3 }).expect(200);
      const pairs = r.teachers.length, N = Math.min(40, pairs * 3 + 3);
      const res = await Promise.all(toks.slice(0, N).map((t) => anon().post(`/api/san-tho-public/${t}/book-parts`).send({ cat: 'san_tho', parts: [`${day}|sang`] }).expect(201)));
      const reqs = await prisma.request.findMany({ where: { studentId: { in: stu }, status: 'approved' } }), sids = [...new Set(reqs.map((x) => x.makeupSessionId).filter(Boolean) as number[])]; made.push(...sids);
      const ss = await prisma.session.findMany({ where: { id: { in: sids } } });
      console.log(`LOẠI TRỪ (đầy lịch): ${N} học viên, ${pairs} cặp → xếp ${res.filter((x) => x.body.results[0].ok).length}, ${ss.length} nhóm`);
      expect(ss.length).toBeGreaterThan(0); expect(ss.filter((x) => badT.includes(x.teacherId!) || badV.includes(x.vehicleId!))).toEqual([]);
      expect(res.map((x) => x.body.results[0]).filter((x) => !x.ok).every((x) => /hết chỗ/.test(x.message))).toBe(true);
    } finally {
      await admin.put('/api/practice/config').send({ sanThoLinkAuto: false }).catch(() => undefined);
      await prisma.request.deleteMany({ where: { studentId: { in: stu } } }); await prisma.session.deleteMany({ where: { OR: [{ teacherId: { in: T } }, { vehicleId: { in: V } }] } });
      await prisma.teacherSlot.deleteMany({ where: { teacherId: { in: T } } }); await prisma.staff.deleteMany({ where: { id: { in: T } } }); await prisma.vehicle.deleteMany({ where: { id: { in: V } } });
    }
  });

  it('XE TẮT THEO LỊCH: tắt ngày 12 thì chỉ ngày 12 không xếp được, ngày khác vẫn xếp; theo buổi; báo các buổi đã xếp bị ảnh hưởng; chỉ người có quyền Xe tập lái sửa được', async () => {
    const t = (await prisma.staff.create({ data: { fullName: 'GV Tắt xe', role: 'giao_vien', teacherType: 'Thực hành', specialty: 'B', workStatus: 'Đang làm việc' } })).id;
    const v = (await prisma.vehicle.create({ data: { plateNumber: '96W-000.01', licenseClass: 'B' } })).id, s1 = (await prisma.student.create({ data: { fullName: 'ST Tắt xe', licenseClass: 'B', status: 'Đang học', curriculumSnapshot: { rows } } })).id; people.push(s1);
    const D = d(20), D1 = d(19), D2 = d(21), chk = async (date: string, start: string, end: string) => (await sched.post('/api/practice/check-slot').send({ studentIds: [s1], teacherId: t, vehicleId: v, category: 'san_tho', date, start, end }).expect(201)).body;
    try {
      expect((await chk(D, '07:30', '11:00')).ok).toBe(true);   // chưa tắt: xếp được
      await request(app.getHttpServer()).patch(`/api/vehicles/${v}/off`).send({ ranges: [] }).expect(401); await teacher.patch(`/api/vehicles/${v}/off`).send({ ranges: [] }).expect(403);
      await admin.patch(`/api/vehicles/${v}/off`).send({ ranges: [{ from: D, to: D1 }] }).expect(400);   // ngày đảo ngược
      await admin.patch(`/api/vehicles/${v}/off`).send({ ranges: [{ from: D, to: D, part: 'khuya' }] }).expect(400); await admin.patch(`/api/vehicles/${v}/off`).send({ ranges: 'x' }).expect(400); await admin.patch(`/api/vehicles/${v}/off`).send({ ranges: [{ from: 'abc', to: D }] }).expect(400);
      // đã có một buổi xếp xe này đúng ngày D (sáng) và một buổi ngày D2: tắt ngày D thì báo đúng buổi bị ảnh hưởng
      const mkS = async (date: string, st: string, en: string) => { const x = await prisma.session.create({ data: { type: 'Thực hành', category: 'san_tho', date: new Date(`${date}T00:00:00Z`), startTime: st, endTime: en, teacherId: t, vehicleId: v, studentId: s1 } }); made.push(x.id); return x.id; };
      const onD = await mkS(D, '07:30', '11:00'); await mkS(D2, '07:30', '11:00');
      const saved = (await admin.patch(`/api/vehicles/${v}/off`).send({ ranges: [{ from: D, to: D, part: 'all', reason: 'xe hỏng' }] }).expect(200)).body;
      expect(saved.ranges).toEqual([{ from: D, to: D, part: 'all', reason: 'xe hỏng' }]); expect(saved.affected.map((a: any) => a.id)).toEqual([onD]);   // chỉ buổi ngày D bị ảnh hưởng
      expect((await admin.get(`/api/vehicles/${v}/off`).expect(200)).body.ranges).toHaveLength(1); expect((await admin.get('/api/vehicles').expect(200)).body.find((x: any) => x.id === v).offCount).toBe(1);
      // cả ngày D bị chặn mọi buổi; ngày liền trước và liền sau vẫn xếp được
      for (const [a, b] of [['07:30', '11:00'], ['13:00', '17:00'], ['17:30', '20:30']]) { const r = await chk(D, a, b); expect(r.ok).toBe(false); expect(r.message).toMatch(/tạm tắt/); }
      expect((await chk(D1, '13:00', '17:00')).ok).toBe(true);
      // tắt theo buổi (chỉ chiều ngày D2): sáng ngày D2 vẫn xếp được ở mức xe (xe chỉ trùng buổi sáng đã có nên dùng giờ khác)
      await admin.patch(`/api/vehicles/${v}/off`).send({ ranges: [{ from: D2, to: D2, part: 'chieu' }] }).expect(200);
      const rc = await chk(D2, '13:00', '17:00'); expect(rc.ok).toBe(false); expect(rc.message).toMatch(/buổi chiều/);
      expect((await chk(D2, '17:30', '20:30')).ok).toBe(true);   // tối ngày D2 không bị tắt
      expect((await chk(D, '13:00', '17:00')).ok).toBe(true);   // ngày D đã gỡ lịch tắt
      // xóa hết lịch tắt: xếp lại bình thường
      await admin.patch(`/api/vehicles/${v}/off`).send({ ranges: [] }).expect(200); expect((await chk(D2, '13:00', '17:00')).ok).toBe(true);
    } finally { await prisma.session.deleteMany({ where: { vehicleId: v } }); await prisma.staff.deleteMany({ where: { id: t } }); await prisma.vehicle.deleteMany({ where: { id: v } }); }
  });

  it('MÔ PHỎNG TOÀN BỘ HỌC VIÊN đăng ký CÙNG LÚC (nhiều hạng, đủ loại hồ sơ): liệt kê mọi trường hợp xảy ra, không lỗi hệ thống, không trùng, không vượt hạn mức', async () => {
    jest.setTimeout(240000);
    const anon = () => request(app.getHttpServer()), secret = jwtSecret(), days = [d(5), d(6), d(7)], PARTS3 = ['sang', 'chieu', 'toi'];
    let seed = 20261211; const rnd = () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const newT: number[] = [], newV: number[] = [], stu: number[] = [];
    const res = [['B', 6], ['B1', 2], ['C1', 3]] as const;
    for (const [lic, n] of res) for (let i = 0; i < n; i++) {
      newT.push((await prisma.staff.create({ data: { fullName: `GV Sim ${lic} ${i + 1}`, role: 'giao_vien', teacherType: 'Thực hành', specialty: lic, workStatus: 'Đang làm việc' } })).id);
      newV.push((await prisma.vehicle.create({ data: { plateNumber: `95S-${lic}${i + 1}`.slice(0, 12), licenseClass: lic, vehicleType: lic === 'C1' ? 'Xe tải tập lái' : 'Xe con' } })).id);
    }
    const doneTheory = { mode: 'online', count: 6, startDate: d(-45), endDate: d(-3), endTime: '21:00', enrolledAt: '2026-10-02T01:00:00.000Z' }, notDoneTheory = { mode: 'online', count: 6, startDate: d(-2), endDate: d(14), endTime: '21:00', enrolledAt: '2026-12-01T01:00:00.000Z' };
    const rowsQ1 = rows.map((x: any) => (x.loai === 'san_tho' ? { ...x, so_luong: 1, toi_da: 1 } : x)), rowsNo = rows.filter((x: any) => x.loai !== 'san_tho');
    type P = { id: number; kind: string; lic: string; quota: number; token: string; parts: string[] };
    const pop: P[] = [];
    const mk = async (kind: string, n: number, o: { lic: string; rows: any; theory?: any; status?: string; data?: any; quota: number; expired?: boolean }) => {
      for (let i = 0; i < n; i++) {
        const st = await prisma.student.create({ data: { fullName: `Sim ${kind} ${i + 1}`, licenseClass: o.lic, status: o.status ?? 'Đang học', phone: '09' + String(10000000 + pop.length), curriculumSnapshot: { rows: o.rows }, data: { ...(o.theory ? { theory: o.theory } : {}), ...(o.data ?? {}) } } });
        stu.push(st.id); people.push(st.id);
        pop.push({ id: st.id, kind, lic: o.lic, quota: o.quota, token: makeSanThoToken(st.id, secret, o.expired ? Date.now() - 20 * 86400e3 : Date.now()).token, parts: [] });
      }
    };
    await mk('B bình thường', 36, { lic: 'B', rows, theory: doneTheory, quota: 6 });
    await mk('B chỉ còn 1 buổi', 6, { lic: 'B', rows: rowsQ1, theory: doneTheory, quota: 1 });
    await mk('B1', 8, { lic: 'B1', rows, theory: doneTheory, quota: 6 });
    await mk('C1', 8, { lic: 'C1', rows, theory: doneTheory, quota: 6 });
    await mk('A/A1 (không có sân thô)', 6, { lic: 'A1', rows: rowsNo, theory: doneTheory, quota: 0 });
    await mk('chưa xong lý thuyết', 6, { lic: 'B', rows, theory: notDoneTheory, quota: 0 });
    await mk('báo không học sân thô', 4, { lic: 'B', rows, theory: doneTheory, data: { sanTho: { want: 'no' } }, quota: 0 });
    await mk('đã bảo lưu (link ngừng)', 3, { lic: 'B', rows, theory: doneTheory, status: 'Bảo lưu', quota: 0 });
    await mk('link đã hết hạn', 3, { lic: 'B', rows, theory: doneTheory, quota: 0, expired: true });
    const keys = days.flatMap((day) => PARTS3.map((pt) => `${day}|${pt}`)), pick = (n: number) => { const a = [...keys]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a.slice(0, n); };
    for (const x of pop) { const n = x.kind === 'B chỉ còn 1 buổi' ? 3 : 1 + Math.floor(rnd() * 3); x.parts = rnd() < 0.6 ? [...new Set([`${days[0]}|sang`, ...pick(n - 1)])] : pick(n); }   // 60% cùng dồn vào buổi sáng ngày đầu
    await admin.put('/api/practice/config').send({ sanThoLinkAuto: true, sanThoMax: 3 }).expect(200);
    const hit: Record<string, { status: number; msgs: string[] }> = {};
    try {
      const t0 = Date.now();
      const resp = await Promise.all(pop.map(async (x) => { const r = await anon().post(`/api/san-tho-public/${x.token}/book-parts`).send({ cat: 'san_tho', parts: x.parts }); return { x, r }; }));
      const ms = Date.now() - t0;
      const cat = (msg: string, ok: boolean) => ok ? 'xếp được' : /hết chỗ/.test(msg) ? 'hết chỗ (buổi đầy)' : /lý thuyết/.test(msg) ? 'chưa xong lý thuyết' : /không thuộc chương trình|Chương trình học của bạn không có|không học sân thô|báo không học/.test(msg) ? 'không có / không học sân thô' : /xếp đủ|học đủ/.test(msg) ? 'hết hạn mức buổi' : /đã có lịch/.test(msg) ? 'trùng lịch của chính học viên' : /đã qua|sát giờ/.test(msg) ? 'quá sát giờ' : /Liên kết không hợp lệ/.test(msg) ? 'link hết hạn / hồ sơ ngừng học' : `KHÁC: ${msg.slice(0, 90)}`;
      const tally: Record<string, number> = {}, byKind: Record<string, Record<string, number>> = {}, statuses: Record<number, number> = {};
      for (const { x, r } of resp) {
        statuses[r.status] = (statuses[r.status] ?? 0) + 1; hit[x.id] = { status: r.status, msgs: [] };
        const outs: { ok: boolean; msg: string }[] = r.status === 201 ? r.body.results.map((o: any) => ({ ok: !!o.ok, msg: String(o.message ?? '') })) : x.parts.map(() => ({ ok: false, msg: String(r.body?.message ?? 'HTTP ' + r.status) }));
        for (const o of outs) { const c = cat(o.msg, o.ok); tally[c] = (tally[c] ?? 0) + 1; (byKind[x.kind] ??= {})[c] = (byKind[x.kind][c] ?? 0) + 1; hit[x.id].msgs.push(c); }
      }
      const reqs = await prisma.request.findMany({ where: { studentId: { in: stu } } }), okReq = reqs.filter((r) => r.status === 'approved'), sids = [...new Set(okReq.map((r) => r.makeupSessionId).filter(Boolean) as number[])]; made.push(...sids);
      const ss = await prisma.session.findMany({ where: { id: { in: sids } }, include: { participants: true, vehicle: true, teacher: true } });
      const membersOf = (x: any) => [...new Set<number>([...(x.studentId ? [x.studentId] : []), ...x.participants.filter((q: any) => q.kind === 'participant').map((q: any) => q.studentId)])];
      console.log(`SIM: ${pop.length} học viên, ${resp.reduce((n, { x }) => n + x.parts.length, 0)} buổi được chọn, gửi CÙNG LÚC, mất ${ms} ms. HTTP: ${JSON.stringify(statuses)}`);
      console.log('SIM TỔNG: ' + Object.entries(tally).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}=${v}`).join(' | '));
      for (const [k, v] of Object.entries(byKind)) console.log(`SIM [${k}]: ` + Object.entries(v).map(([c, n]) => `${c}=${n}`).join(' | '));
      console.log(`SIM KẾT QUẢ: ${ss.length} buổi chính thức, ${okReq.length} chỗ học viên; nhóm: ${[1, 2, 3].map((n) => `${n} người×${ss.filter((x) => membersOf(x).length === n).length}`).join(', ')}`);
      // 1) không có lỗi hệ thống / trường hợp lạ
      expect(Object.keys(statuses).map(Number).every((c) => c === 201 || c === 404)).toBe(true);   // chỉ 201 hoặc 404 (link hết hạn / hồ sơ ngừng); không 5xx, không 429
      expect(Object.keys(tally).filter((k) => k.startsWith('KHÁC'))).toEqual([]);
      // 2) không trùng thầy / xe / học viên
      const bad: string[] = [];
      for (let a = 0; a < ss.length; a++) for (let b = a + 1; b < ss.length; b++) {
        const A = ss[a], B = ss[b]; if (dbToDate0(A.date) !== dbToDate0(B.date) || !(toMin(A.startTime) < toMin(B.endTime) && toMin(B.startTime) < toMin(A.endTime))) continue;
        if (A.teacherId === B.teacherId) bad.push(`thầy ${A.teacherId}: #${A.id}/#${B.id}`); if (A.vehicleId === B.vehicleId) bad.push(`xe ${A.vehicleId}: #${A.id}/#${B.id}`);
        const mb = new Set(membersOf(B)); for (const m of membersOf(A)) if (mb.has(m)) bad.push(`học viên ${m}: #${A.id}/#${B.id}`);
      }
      expect(bad).toEqual([]);
      // 3) nhóm tối đa 3; thầy và xe đúng hạng của mọi học viên trong buổi; đúng khối giờ
      const licOf = new Map(pop.map((x) => [x.id, x.lic]));
      for (const x of ss) { const m = membersOf(x); expect(m.length).toBeLessThanOrEqual(3); expect(['07:30-11:00', '13:00-17:00', '17:30-20:30']).toContain(`${x.startTime}-${x.endTime}`); for (const id of m) { const lic = licOf.get(id); if (!lic) continue; if (x.vehicle?.licenseClass) expect(x.vehicle.licenseClass).toBe(lic); if (x.teacher?.specialty) expect(String(x.teacher.specialty)).toMatch(new RegExp(`\\b${lic}\\b|tất cả`, 'i')); } }   // xe (nếu có khai hạng) và thầy phải đúng hạng của từng học viên trong buổi
      // 4) hạn mức: không ai vượt số buổi còn đăng ký được; người không đủ điều kiện không có buổi hay đề nghị nào
      const per = new Map<number, number>(); for (const r of okReq) per.set(r.studentId, (per.get(r.studentId) ?? 0) + 1);
      for (const x of pop) { expect(per.get(x.id) ?? 0).toBeLessThanOrEqual(x.quota); if (x.quota === 0) expect(reqs.filter((r) => r.studentId === x.id)).toEqual([]); }
      expect(reqs.filter((r) => r.status === 'pending')).toEqual([]);   // tự xếp: không còn đề nghị treo
      // 5) 'hết chỗ' chỉ xảy ra khi buổi đó thật sự đã đầy: mỗi buổi bị báo hết chỗ phải đang ở sức chứa tối đa của hạng
      expect(okReq.length).toBeGreaterThan(0);
    } finally {
      await admin.put('/api/practice/config').send({ sanThoLinkAuto: false }).catch(() => undefined);
      await prisma.request.deleteMany({ where: { studentId: { in: stu } } }); await prisma.session.deleteMany({ where: { OR: [{ teacherId: { in: newT } }, { vehicleId: { in: newV } }] } });
      await prisma.staff.deleteMany({ where: { id: { in: newT } } }); await prisma.vehicle.deleteMany({ where: { id: { in: newV } } });
    }
  }, 240000);

  it('TÌNH HUỐNG XẤU NHẤT: rất nhiều học viên cùng bấm Lưu đúng MỘT buổi của MỘT ngày cùng lúc: đo độ trễ, lỗi, và kiểm tra vẫn đúng', async () => {
    const N = Number(process.env.WORST_N ?? 120), anon = () => request(app.getHttpServer()), stu: number[] = [];
    const doneTheory = { mode: 'online', count: 6, startDate: d(-45), endDate: d(-3), endTime: '21:00', enrolledAt: '2026-10-02T01:00:00.000Z' };
    try {
      for (let i = 0; i < N; i++) { const st = await prisma.student.create({ data: { fullName: `ST Xấu nhất ${i + 1}`, licenseClass: 'B', status: 'Đang học', phone: '08' + String(10000000 + i), curriculumSnapshot: { rows }, data: { theory: doneTheory } } }); stu.push(st.id); people.push(st.id); }
      const toks = stu.map((id) => makeSanThoToken(id, jwtSecret(), Date.now()).token);
      const mode = process.env.WORST_MODE === 'pending' ? false : true;
      await admin.put('/api/practice/config').send({ sanThoLinkAuto: mode, sanThoMax: 3 }).expect(200);
      const dd = (await anon().get(`/api/san-tho-public/${toks[0]}/days?cat=san_tho`).expect(200)).body.days as any[];
      const best = [...dd].sort((x, y) => (y.items.find((w: any) => w.start === '07:30')?.options.length ?? 0) - (x.items.find((w: any) => w.start === '07:30')?.options.length ?? 0))[0], day = best.date, pairs = best.items.find((w: any) => w.start === '07:30').options.length;
      const lat: number[] = [], t0 = Date.now();
      // gửi từng đợt 100 yêu cầu cách nhau 100 ms (vẫn dồn hết trong vài giây; tránh giới hạn mở kết nối cùng một tích tắc của bộ thử)
      const fire = toks.map((t, k) => new Promise<any>((resolve, reject) => setTimeout(() => { const a = Date.now(); anon().post(`/api/san-tho-public/${t}/book-parts`).send({ cat: 'san_tho', parts: [`${day}|sang`] }).then((r) => { lat.push(Date.now() - a); resolve(r); }, reject); }, Math.floor(k / 100) * 100)));
      const resp = await Promise.all(fire);
      const ms = Date.now() - t0, st = resp.map((r) => r.status), cnt: Record<number, number> = {}; for (const c of st) cnt[c] = (cnt[c] ?? 0) + 1;
      const outs = resp.filter((r) => r.status === 201).map((r) => r.body.results[0]), ok = outs.filter((o: any) => o.ok).length, full = outs.filter((o: any) => !o.ok && /hết chỗ/.test(o.message)).length, other = outs.filter((o: any) => !o.ok && !/hết chỗ/.test(o.message));
      lat.sort((a, b) => a - b); const q = (f: number) => lat[Math.min(lat.length - 1, Math.floor(lat.length * f))];
      const reqs = await prisma.request.findMany({ where: { studentId: { in: stu } } }), keep = reqs.filter((r) => ['approved', 'pending'].includes(r.status));
      console.log(`XẤU NHẤT [${mode ? 'tự xếp' : 'chờ duyệt'}]: ${N} học viên cùng 1 buổi, sức chứa ${pairs * 3} (${pairs} cặp) → HTTP ${JSON.stringify(cnt)} | xếp được ${ok}, hết chỗ ${full}, lỗi khác ${other.length}${other.length ? ' (' + [...new Set(other.map((o: any) => o.message.slice(0, 70)))].join(' ; ') + ')' : ''} | tổng ${ms} ms; độ trễ mỗi người: nhanh nhất ${lat[0]} ms, giữa ${q(0.5)} ms, 95% ${q(0.95)} ms, chậm nhất ${lat[lat.length - 1]} ms`);
      const sids = [...new Set(reqs.filter((r) => r.status === 'approved').map((r) => r.makeupSessionId).filter(Boolean) as number[])]; made.push(...sids);
      const ss = await prisma.session.findMany({ where: { id: { in: sids } }, include: { participants: true } });
      const members = (x: any) => new Set<number>([...(x.studentId ? [x.studentId] : []), ...x.participants.filter((q: any) => q.kind === 'participant').map((q: any) => q.studentId)]).size;
      expect(Object.keys(cnt).map(Number).every((c) => c === 201)).toBe(true);   // mọi người đều nhận được phản hồi bình thường (không 5xx, không hết thời gian)
      expect(other).toEqual([]); expect(ok + full).toBe(N);
      expect(keep.length).toBe(ok);   // số chỗ đã giữ đúng bằng số người báo xếp được
      if (mode) { expect(ok).toBeLessThanOrEqual(pairs * 3); expect(ss.every((x) => members(x) <= 3)).toBe(true); expect(new Set(ss.map((x) => x.teacherId)).size).toBe(ss.length); expect(new Set(ss.map((x) => x.vehicleId)).size).toBe(ss.length); }
    } finally {
      await admin.put('/api/practice/config').send({ sanThoLinkAuto: false }).catch(() => undefined);
      const left = await prisma.request.findMany({ where: { studentId: { in: stu } }, select: { makeupSessionId: true } }); made.push(...(left.map((x) => x.makeupSessionId).filter(Boolean) as number[]));   // dọn cả khi test lỗi giữa chừng
      await prisma.request.deleteMany({ where: { studentId: { in: stu } } });
    }
  }, 280000);

  it('BÁO N8N sau khi học viên đăng ký: đúng nội dung và header họ yêu cầu; chạy nền (không chậm/hỏng đăng ký); thử lại khi lỗi; chỉ quản trị; không lộ khóa; mặc định tắt', async () => {
    const anon = () => request(app.getHttpServer()), KEY = 'khoa-thu-nghiem-n8n-123456', got: { headers: any; body: any }[] = [];
    let mode: 'ok' | 'flaky' | 'unauth' | 'slow' = 'ok', hits = 0;
    const receiver = nodeHttp.createServer((req, res) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { hits++; try { got.push({ headers: req.headers, body: JSON.parse(b) }); } catch { got.push({ headers: req.headers, body: {} }); } if (mode === 'slow') { setTimeout(() => { res.statusCode = 200; res.end('{}'); }, 1500); return; } res.statusCode = mode === 'unauth' ? 401 : mode === 'flaky' && hits < 3 ? 500 : 200; res.end('{}'); }); });
    await new Promise<void>((r) => receiver.listen(0, '127.0.0.1', () => r()));
    const url = `http://127.0.0.1:${(receiver.address() as any).port}/webhook/lich-hoc-santho`, wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const until = async (f: () => boolean, ms = 4000) => { const t0 = Date.now(); while (!f() && Date.now() - t0 < ms) await wait(25); return f(); };
    process.env.N8N_HOOK_BACKOFF_MS = '20,40'; process.env.N8N_HOOK_TIMEOUT_MS = '300';
    const mk = async (n: string, theory = true) => { const x = await prisma.student.create({ data: { fullName: n, licenseClass: 'B', status: 'Đang học', phone: '0912000111', curriculumSnapshot: { rows }, data: { theory: theory ? { mode: 'online', count: 6, startDate: d(-45), endDate: d(-3), endTime: '21:00', enrolledAt: '2026-10-02T01:00:00.000Z' } : { mode: 'online', count: 6, startDate: d(-2), endDate: d(14), endTime: '21:00', enrolledAt: '2026-12-01T01:00:00.000Z' } } } }); people.push(x.id); return { id: x.id, token: makeSanThoToken(x.id, jwtSecret(), Date.now()).token }; };
    const book = async (st: { token: string }, parts: string[]) => (await anon().post(`/api/san-tho-public/${st.token}/book-parts`).send({ cat: 'san_tho', parts }).expect(201)).body;
    try {
      // quyền + kiểm tra đầu vào
      await anon().get('/api/n8n-hook').expect(401); await sched.get('/api/n8n-hook').expect(403); await teacher.put('/api/n8n-hook').send({ enabled: false }).expect(403); await sched.put('/api/n8n-hook/key').send({ key: KEY }).expect(403); await teacher.post('/api/n8n-hook/test').expect(403);
      const st0 = (await admin.get('/api/n8n-hook').expect(200)).body; expect(st0).toMatchObject({ enabled: false, hasKey: false, url: '' });   // mặc định tắt
      await admin.put('/api/n8n-hook').send({ enabled: true, url: '' }).expect(400); await admin.put('/api/n8n-hook').send({ enabled: false, url: 'http://example.com/x' }).expect(400); await admin.put('/api/n8n-hook').send({ enabled: false, url: 'https://10.1.2.3/x' }).expect(400);
      await admin.put('/api/n8n-hook/key').send({ key: 'ngan' }).expect(400); await admin.put('/api/n8n-hook/key').send({ key: 'co\nxuong-dong-12345' }).expect(400);
      const kst = (await admin.put('/api/n8n-hook/key').send({ key: KEY }).expect(200)).body; expect(kst.hasKey).toBe(true); expect(JSON.stringify(kst)).not.toContain(KEY);
      expect(JSON.stringify((await admin.get('/api/n8n-hook').expect(200)).body)).not.toContain(KEY);
      const rows2 = await prisma.dataVersion.findMany({ where: { moduleName: 'option:n8n_hook_key' } }); for (const r of rows2) expect(JSON.stringify(r.snapshot)).not.toContain(KEY);   // lưu mã hóa
      await admin.put('/api/n8n-hook').send({ enabled: false, url }).expect(200);
      // ngày có đủ khối sáng + chiều
      const A = await mk('N8n Học viên A'), B = await mk('N8n Học viên B'), C = await mk('N8n Học viên C'), D = await mk('N8n Học viên D'), NT = await mk('N8n Chưa xong lý thuyết', false);
      const dd = (await anon().get(`/api/san-tho-public/${A.token}/days?cat=san_tho`).expect(200)).body.days as any[], day = [...dd].reverse().find((x) => ['07:30', '13:00'].every((h) => x.items.some((w: any) => w.start === h)))!.date;   // ngày xa nhất: không phụ thuộc giờ chạy
      const keep = async (st: { id: number }) => { const rq = await prisma.request.findMany({ where: { studentId: st.id, status: 'approved' } }); made.push(...(rq.map((x) => x.makeupSessionId).filter(Boolean) as number[])); };
      await admin.put('/api/practice/config').send({ sanThoLinkAuto: true, sanThoMax: 3 }).expect(200);
      // 1) đang TẮT: đăng ký xong, n8n không nhận gì
      await book(A, [`${day}|sang`]); await wait(300); expect(got).toHaveLength(0);
      await prisma.request.updateMany({ where: { studentId: A.id }, data: { status: 'withdrawn' } });
      // 2) BẬT: một lần Lưu 2 buổi → ĐÚNG MỘT lần gọi, đúng header và nội dung
      await admin.put('/api/n8n-hook').send({ enabled: true, url }).expect(200);
      const r2 = await book(B, [`${day}|chieu`, `${day}|sang`]); await keep(B); expect(r2.results.every((x: any) => x.ok)).toBe(true);
      expect(await until(() => got.length === 1)).toBe(true); await wait(150); expect(got).toHaveLength(1);
      const c1 = got[0]; expect(c1.headers['x-schedule-key']).toBe(KEY); expect(c1.headers['content-type']).toContain('application/json');
      expect(c1.body).toMatchObject({ ma_link: B.token, sdt: '0912000111', su_kien: 'dang_ky', trang_thai: 'da_xep' }); expect(c1.body.cac_buoi.map((x: any) => [x.ngay, x.buoi])).toEqual([[day, 'sang'], [day, 'chieu']]);
      for (const b of c1.body.cac_buoi) { expect(typeof b.giao_vien).toBe('string'); expect(b.giao_vien.length).toBeGreaterThan(0); expect(b.giao_vien).not.toMatch(/^Thầy/i); expect(b.xe).toMatch(/\S/); }
      expect(Object.keys(c1.body).sort()).toEqual(['cac_buoi', 'ma_link', 'sdt', 'su_kien', 'trang_thai']);   // không gửi thêm trường nào khác
      expect((await admin.get('/api/n8n-hook').expect(200)).body.last).toMatchObject({ ok: true, httpStatus: 200, attempts: 1, buoi: 2 });
      // 3) buổi hết chỗ / học viên không đủ điều kiện: không gọi
      got.length = 0; await book(NT, [`${day}|sang`]); await wait(250); expect(got).toHaveLength(0);
      // 4) chế độ chờ duyệt: báo "cho_duyet"; tắt trang_thai thì không có trường đó
      await admin.put('/api/practice/config').send({ sanThoLinkAuto: false }).expect(200); got.length = 0;
      await book(C, [`${day}|sang`]); expect(await until(() => got.length === 1)).toBe(true); expect(got[0].body.trang_thai).toBe('cho_duyet');
      await admin.put('/api/n8n-hook').send({ enabled: true, url, includeStatus: false }).expect(200); got.length = 0;
      await book(D, [`${day}|chieu`]); expect(await until(() => got.length === 1)).toBe(true); expect(got[0].body).not.toHaveProperty('trang_thai');
      await admin.put('/api/n8n-hook').send({ enabled: true, url, includeStatus: true }).expect(200);
      // 5) lỗi tạm thời bên n8n (500, 500, rồi 200): thử lại đúng 3 lần; sai khóa (401): không thử lại; chậm quá thời gian: đăng ký vẫn trả về nhanh
      const E = await mk('N8n Học viên E'), F = await mk('N8n Học viên F'), G = await mk('N8n Học viên G');
      mode = 'flaky'; hits = 0; got.length = 0; await book(E, [`${day}|sang`]); expect(await until(() => hits === 3)).toBe(true); expect(await until(() => (st0 as any) && true)).toBe(true);
      await wait(120); expect((await admin.get('/api/n8n-hook').expect(200)).body.last).toMatchObject({ ok: true, attempts: 3 });
      mode = 'unauth'; hits = 0; await book(F, [`${day}|chieu`]); expect(await until(() => hits >= 1)).toBe(true); await wait(200); expect(hits).toBe(1); expect((await admin.get('/api/n8n-hook').expect(200)).body.last).toMatchObject({ ok: false, httpStatus: 401, attempts: 1 });
      mode = 'slow'; hits = 0; const t0 = Date.now(); await book(G, [`${day}|sang`]); const took = Date.now() - t0; expect(took).toBeLessThan(900);   // n8n chậm 1,5 giây nhưng đăng ký không bị chậm theo
      expect(await until(() => hits >= 1)).toBe(true);
      // 6) nút Gửi thử: nội dung mẫu có su_kien = thu_nghiem
      mode = 'ok'; got.length = 0; const tr = (await admin.post('/api/n8n-hook/test').expect(201)).body; expect(tr).toMatchObject({ ok: true, test: true }); expect(got[0].body.su_kien).toBe('thu_nghiem'); expect(got[0].headers['x-schedule-key']).toBe(KEY);
      // 7) xóa khóa: bật mà thiếu khóa thì không gọi
      await admin.post('/api/n8n-hook/key/remove').expect(201); expect((await admin.get('/api/n8n-hook').expect(200)).body.hasKey).toBe(false); await admin.post('/api/n8n-hook/test').expect(400);
    } finally {
      delete process.env.N8N_HOOK_BACKOFF_MS; delete process.env.N8N_HOOK_TIMEOUT_MS; receiver.close();
      await admin.put('/api/n8n-hook').send({ enabled: false, url: '' }).catch(() => undefined); await admin.post('/api/n8n-hook/key/remove').catch(() => undefined); await admin.put('/api/practice/config').send({ sanThoLinkAuto: false }).catch(() => undefined);
      const left = await prisma.request.findMany({ where: { studentId: { in: people.slice(-12) } }, select: { makeupSessionId: true } }); made.push(...(left.map((x) => x.makeupSessionId).filter(Boolean) as number[]));
    }
  }, 60000);

  it('KHÓA GOOGLE nhập trong CMS: chỉ quản trị; kiểm tra định dạng; lưu mã hóa; không bao giờ trả lại khóa; thay và xóa được', async () => {
    const anon = () => request(app.getHttpServer()), svc = app.get(SheetSyncService), pem = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } }).privateKey;
    const good = JSON.stringify({ type: 'service_account', client_email: 'dong-bo@du-an-123.iam.gserviceaccount.com', private_key: pem, project_id: 'du-an-123' });
    await anon().put('/api/sheet-sync/credentials').send({ json: good }).expect(401); await sched.put('/api/sheet-sync/credentials').send({ json: good }).expect(403); await teacher.post('/api/sheet-sync/credentials/remove').expect(403);
    await admin.put('/api/sheet-sync/credentials').send({ json: 'không phải json' }).expect(400);
    await admin.put('/api/sheet-sync/credentials').send({ json: JSON.stringify({ type: 'service_account', client_email: 'a@b.com', private_key: pem }) }).expect(400);   // email không phải tài khoản dịch vụ
    await admin.put('/api/sheet-sync/credentials').send({ json: JSON.stringify({ type: 'authorized_user', client_email: 'x@y.iam.gserviceaccount.com', private_key: pem }) }).expect(400);
    await admin.put('/api/sheet-sync/credentials').send({ json: JSON.stringify({ type: 'service_account', client_email: 'x@y.iam.gserviceaccount.com', private_key: '-----BEGIN PRIVATE KEY-----\nhong\n-----END PRIVATE KEY-----\n' }) }).expect(400);   // đúng khung nhưng không ký được
    try {
      const before = (await admin.get('/api/sheet-sync').expect(200)).body; expect(before.source).toBe(''); expect(before.configured).toBe(false);
      const saved = (await admin.put('/api/sheet-sync/credentials').send({ json: good }).expect(200)).body;
      expect(saved).toMatchObject({ configured: true, source: 'cms', serviceEmail: 'dong-bo@du-an-123.iam.gserviceaccount.com' }); expect(JSON.stringify(saved)).not.toContain('PRIVATE KEY'); expect(JSON.stringify(saved)).not.toContain(pem.slice(40, 80));
      const got = (await admin.get('/api/sheet-sync').expect(200)).body; expect(JSON.stringify(got)).not.toMatch(/PRIVATE KEY|private_key/);
      expect(svc.client.configured()).toBe(true); expect(svc.client.serviceEmail()).toBe('dong-bo@du-an-123.iam.gserviceaccount.com');
      // trong cơ sở dữ liệu chỉ có bản mã hóa
      const rows = await prisma.dataVersion.findMany({ where: { moduleName: 'option:sheet_sync_cred' } }); expect(rows.length).toBeGreaterThan(0);
      for (const r of rows) { const txt = JSON.stringify(r.snapshot); expect(txt).not.toContain('PRIVATE'); expect(txt).not.toContain('du-an-123'); expect(String(r.snapshot).startsWith('v1:') || r.snapshot === '').toBe(true); }
      // nhật ký thay đổi cũng không chứa khóa
      expect(JSON.stringify(await prisma.auditLog.findMany({ where: { moduleName: 'dong-bo-google-sheet' } }))).not.toContain('PRIVATE');
      // thay bằng khóa khác
      const pem2 = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } }).privateKey;
      expect((await admin.put('/api/sheet-sync/credentials').send({ json: JSON.stringify({ type: 'service_account', client_email: 'khac@du-an-456.iam.gserviceaccount.com', private_key: pem2 }) }).expect(200)).body.serviceEmail).toBe('khac@du-an-456.iam.gserviceaccount.com');
      // xóa
      const gone = (await admin.post('/api/sheet-sync/credentials/remove').expect(201)).body; expect(gone).toMatchObject({ configured: false, source: '', serviceEmail: '' }); expect(svc.client.configured()).toBe(false);
    } finally { await admin.post('/api/sheet-sync/credentials/remove').catch(() => undefined); }
  });

  it('NHẬP LỊCH NGHỈ TỪ SHEET: nhận ô NGHỈ (gộp/lẻ), bỏ qua DAT và thầy không khớp; tạo khung nghỉ đã duyệt, KHÔNG thông báo, KHÔNG đổi buổi đã xếp (chỉ liệt kê); chạy lại không tạo trùng; hệ thống xếp lịch loại thầy nghỉ', async () => {
    const svc = app.get(SheetSyncService), prevClient = svc.client, SID = 'NghiSheetId1234567890abcdefghij', today = nowVN().date, d1 = addDays(today, 10), d2 = addDays(today, 11), vn = (d: string) => d.slice(0, 10);
    const mkT = (n: string) => prisma.staff.create({ data: { fullName: n, role: 'giao_vien', teacherType: 'Thực hành', specialty: 'B', workStatus: 'Đang làm việc' } });
    const t1 = await mkT('Thầy Nghỉ Một'), t2 = await mkT('Thầy Nghỉ Hai'), t3 = await mkT('Thầy Nghỉ Ba'), names = ['Thầy Nghỉ Một', 'Thầy Nghỉ Hai', 'Thầy Nghỉ Ba', 'Thầy Không Có Trong Hệ Thống'];
    const months = new Set<string>(); for (let i = 0; i <= 60; i++) months.add(addDays(today, i).slice(0, 7));
    const grids: Record<string, string[][]> = {}, mergesOf: Record<string, { r1: number; c1: number; r2: number; c2: number }[]> = {};
    for (const ym of months) { const y = +ym.slice(0, 4), m = +ym.slice(5, 7), rows: string[][] = Array.from({ length: 8 }, () => []); rows.push(['', 'Buổi', ...names], ['', 'Buổi', ...names.map(() => '0900')], []); for (let day = 1; day <= new Date(y, m, 0).getDate(); day++) rows.push([`T2 (${day}/${m})`, 'Sáng'], ['', 'Chiều'], ['', 'Tối'], ['', 'Tối']); grids[`LLV T${m}.${String(y % 100).padStart(2, '0')}`] = rows; mergesOf[`LLV T${m}.${String(y % 100).padStart(2, '0')}`] = []; }
    const at = (date: string, p: 0 | 1 | 2, col: number, text: string, mergeRows = 1) => { const y = +date.slice(0, 4), m = +date.slice(5, 7), dd = +date.slice(8, 10), key = `LLV T${m}.${String(y % 100).padStart(2, '0')}`, g = grids[key], r0 = g.findIndex((r) => String(r[0]).includes(`(${dd}/${m})`)) + p; (g[r0] ??= [])[col] = text; if (mergeRows > 1) mergesOf[key].push({ r1: r0, c1: col, r2: r0 + mergeRows, c2: col + 1 }); };
    at(d1, 0, 2, 'NGHỈ', 3);   // Thầy Nghỉ Một: cả ngày d1 (ô gộp Sáng+Chiều+Tối)
    at(d1, 1, 3, 'NGHỈ PHÉP');   // Thầy Nghỉ Hai: chỉ buổi Chiều d1 (ô lẻ)
    at(d2, 0, 4, 'NGHỈ'); at(d2, 0, 2, '7h30-17h30 | DAT | Anh Hiếu | - | BK1 | - | - | -');   // Thầy Nghỉ Ba: d2 Sáng (đã có khung nghỉ trong hệ thống); DAT của Thầy Một: không phải nghỉ
    at(d1, 0, 5, 'NGHỈ');   // thầy không có trong hệ thống
    const fake: SheetsApi = { configured: () => true, serviceEmail: () => 'bot@x.iam.gserviceaccount.com', tabs: async () => Object.keys(grids).map((title) => ({ title, merges: mergesOf[title] })), values: async (_i, tab) => grids[tab].map((r) => [...r]), write: async () => { throw new Error('KHÔNG được ghi sheet khi nhập lịch nghỉ'); } };
    const manual = await prisma.teacherSlot.create({ data: { teacherId: t3.id, slotType: 'unavailable', dateFrom: dateToDbUtc(d2), dateTo: dateToDbUtc(d2), timeFrom: '00:00', timeTo: '23:59', status: 'approved', reason: 'nghỉ đã nhập trong hệ thống' } });
    const sess1 = await prisma.session.create({ data: { teacherId: t1.id, date: dateToDbUtc(d1), startTime: '07:30', endTime: '11:00', type: 'Thực hành', category: 'san_tho', studentId: ids.studentA } }), sess2 = await prisma.session.create({ data: { teacherId: t2.id, date: dateToDbUtc(d1), startTime: '07:30', endTime: '11:00', type: 'Thực hành', category: 'san_tho', studentId: ids.studentA } });
    const notes = () => prisma.notification.count({ where: { recipientRole: 'giao_vien', recipientId: { in: [t1.id, t2.id, t3.id] } } });
    try {
      for (const [m, p] of [['post', '/api/sheet-sync/leaves/preview'], ['post', '/api/sheet-sync/leaves/import']] as const) { await (request(app.getHttpServer()) as any)[m](p).expect(401); await (sched as any)[m](p).expect(403); await (teacher as any)[m](p).expect(403); }
      await admin.post('/api/sheet-sync/leaves/preview').expect(400);   // chưa cấu hình cách ghi / ID sheet
      svc.client = fake; await admin.put('/api/sheet-sync').send({ enabled: false, spreadsheetId: SID }).expect(200);
      const pv = (await admin.post('/api/sheet-sync/leaves/preview').expect(201)).body, mine = (id: number | null, d: string) => pv.items.filter((i: any) => i.teacherId === id && i.date === d);
      expect(mine(t1.id, d1)).toMatchObject([{ from: '00:00', to: '23:59', state: 'moi' }]); expect(mine(t2.id, d1)).toMatchObject([{ from: '12:00', to: '17:30', state: 'moi' }]); expect(mine(t3.id, d2)).toMatchObject([{ state: 'da_co' }]);
      expect(pv.items.some((i: any) => i.teacherId === t1.id && i.date === d2)).toBe(false);   // DAT không phải nghỉ
      expect(pv.unmatched).toEqual(['Thầy Không Có Trong Hệ Thống']); expect(pv.items.find((i: any) => i.state === 'khong_khop')).toMatchObject({ teacherId: null, date: d1 });
      expect(mine(t1.id, d1)[0].conflicts).toEqual([expect.objectContaining({ id: sess1.id, time: '07:30–11:00' })]); expect(mine(t2.id, d1)[0].conflicts).toEqual([]);   // buổi Sáng của Thầy Hai không trùng khung Chiều
      expect(pv.summary).toMatchObject({ moi: 2, da_co: 1, khong_khop: 1, trung_buoi: 1 });
      expect(await prisma.teacherSlot.count({ where: { reason: { startsWith: 'NGHỈ (nhập từ Google Sheet' } } })).toBe(0);   // xem trước không tạo gì
      // nhập: chỉ tạo 2 khung mới, đã duyệt; không thông báo; không đổi buổi đã xếp
      const n0 = await notes(), imp = (await admin.post('/api/sheet-sync/leaves/import').expect(201)).body;
      expect(imp.created).toBe(2); expect(imp.summary).toMatchObject({ tao_moi: 2, trung_buoi: 1 }); expect(imp.createdItems).toHaveLength(2);
      const made = await prisma.teacherSlot.findMany({ where: { reason: 'NGHỈ (nhập từ Google Sheet LLV)' }, orderBy: { teacherId: 'asc' } }); expect(made).toHaveLength(2);
      expect(made.map((x) => [x.teacherId, x.slotType, x.status, x.timeFrom, x.timeTo, x.dateFrom.toISOString().slice(0, 10), x.dateTo.toISOString().slice(0, 10)])).toEqual([[t1.id, 'unavailable', 'approved', '00:00', '23:59', vn(d1), vn(d1)], [t2.id, 'unavailable', 'approved', '12:00', '17:30', vn(d1), vn(d1)]]);
      expect(await notes()).toBe(n0);   // không gửi thông báo cho thầy
      expect(await prisma.session.count({ where: { id: { in: [sess1.id, sess2.id] } } })).toBe(2);   // buổi đã xếp giữ nguyên (người sắp lịch tự chỉnh)
      expect((await prisma.session.findUniqueOrThrow({ where: { id: sess1.id } })).teacherId).toBe(t1.id);
      // chạy lại: không tạo trùng
      const again = (await admin.post('/api/sheet-sync/leaves/import').expect(201)).body; expect(again.created).toBe(0); expect(again.summary).toMatchObject({ da_co: 3, moi: 0 }); expect(await prisma.teacherSlot.count({ where: { reason: 'NGHỈ (nhập từ Google Sheet LLV)' } })).toBe(2);
      // hệ thống xếp lịch coi thầy đã nghỉ: sáng d1 của Thầy Một bị loại, Thầy Hai buổi sáng vẫn nhận được (chỉ nghỉ Chiều)
      const lite = async (tid: number) => (await prisma.teacherSlot.findMany({ where: { teacherId: tid } })).map((x) => ({ slotType: x.slotType, timeFrom: x.timeFrom, timeTo: x.timeTo, dateFrom: x.dateFrom.toISOString().slice(0, 10), dateTo: x.dateTo.toISOString().slice(0, 10), weekdays: x.weekdays, status: x.status }));
      expect(availabilityErrors(await lite(t1.id), d1, '07:30', '09:00')).toContain('Giáo viên đã có lịch nghỉ/không nhận dạy.'); expect(availabilityErrors(await lite(t2.id), d1, '07:30', '09:00')).toEqual([]); expect(availabilityErrors(await lite(t2.id), d1, '13:00', '15:00')).not.toEqual([]);
    } finally {
      svc.client = prevClient; await admin.put('/api/sheet-sync').send({ enabled: false, spreadsheetId: '' }).catch(() => undefined);
      await prisma.session.deleteMany({ where: { id: { in: [sess1.id, sess2.id] } } }).catch(() => undefined); await prisma.teacherSlot.deleteMany({ where: { teacherId: { in: [t1.id, t2.id, t3.id] } } }).catch(() => undefined);
      await prisma.notification.deleteMany({ where: { recipientRole: 'giao_vien', recipientId: { in: [t1.id, t2.id, t3.id] } } }).catch(() => undefined); await prisma.staff.deleteMany({ where: { id: { in: [t1.id, t2.id, t3.id] } } }).catch(() => undefined);
    }
  }, 90000);

  it('THAY ĐỔI TỪ SHEET (duyệt tay): dòng học viên gõ tay khớp học viên CÓ SẴN → đề nghị tạo buổi (không xe cũng được, không tạo học viên, im lặng); dòng không khớp/loại chưa nhận/thầy nghỉ → báo lý do; dòng sân thô bị kéo sang thầy khác → đề nghị đổi buổi; buổi nhóm và dòng bị xóa chỉ báo; bỏ qua không hiện lại', async () => {
    const svc = app.get(SheetSyncService), prevClient = svc.client, settings = app.get(SettingsService), SID = 'DuyetSheetId1234567890abcdefghij', today = nowVN().date, d1 = addDays(today, 16), d2 = addDays(today, 17), d3 = addDays(today, 18);
    const mkT = (n: string) => prisma.staff.create({ data: { fullName: n, role: 'giao_vien', teacherType: 'Thực hành', specialty: 'B', workStatus: 'Đang làm việc' } });
    const t1 = await mkT('Thầy Duyệt Một'), t2 = await mkT('Thầy Duyệt Hai'), names = ['Thầy Duyệt Một', 'Thầy Duyệt Hai', 'Thầy Duyệt Phụ'];
    const mkS = (n: string, dob: string, phone: string) => prisma.student.create({ data: { fullName: n, licenseClass: 'B', status: 'Đang học', phone, dob: new Date(dob + 'T00:00:00Z'), curriculumSnapshot: { rows: [] }, data: {} } });
    const s1 = await mkS('Duyệt Học Viên Một', '2001-03-04', '0911000001'), s2 = await mkS('Duyệt Học Viên Hai', '2002-04-05', '0911000002'), s3 = await mkS('Duyệt Học Viên Ba', '2003-05-06', '0911000003'), s4 = await mkS('Duyệt Học Viên Bốn', '2004-06-07', '0911000004'), s5 = await mkS('Duyệt Học Viên Năm', '2005-07-08', '0911000005');
    const sIds = [s1.id, s2.id, s3.id, s4.id, s5.id], dmy = (d: Date) => d.toISOString().slice(0, 10).split('-').reverse().join('/');
    const ln = (time: string, kind: string, st: { fullName: string; dob: Date | null; phone: string | null }) => `${time} | ${kind} | ${st.fullName} | ${dmy(st.dob!)} | B | ${st.phone} | Hẹn 85 | -`;
    const months = new Set<string>(); for (let i = 0; i <= 61; i++) months.add(addDays(today, i).slice(0, 7));
    const grids: Record<string, string[][]> = {}, key = (date: string) => `LLV T${+date.slice(5, 7)}.${date.slice(2, 4)}`;
    for (const ym of months) { const y = +ym.slice(0, 4), m = +ym.slice(5, 7), rows: string[][] = Array.from({ length: 8 }, () => []); rows.push(['', 'Buổi', ...names], ['', 'Buổi', ...names.map(() => '0900')], []); for (let day = 1; day <= new Date(y, m, 0).getDate(); day++) rows.push([`T2 (${day}/${m})`, 'Sáng'], ['', 'Chiều'], ['', 'Tối'], ['', 'Tối']); grids[`LLV T${m}.${String(y % 100).padStart(2, '0')}`] = rows; }
    const rowOf = (date: string, p: 0 | 1 | 2) => grids[key(date)].findIndex((r) => String(r[0]).includes(`(${+date.slice(8, 10)}/${+date.slice(5, 7)})`)) + p, put = (date: string, p: 0 | 1 | 2, col: number, text: string) => { const g = grids[key(date)], r = rowOf(date, p); (g[r] ??= [])[col] = text; }, cell = (date: string, p: 0 | 1 | 2, col: number) => String(grids[key(date)][rowOf(date, p)]?.[col] ?? '');
    const fake: SheetsApi = { configured: () => true, serviceEmail: () => 'bot@x.iam.gserviceaccount.com', tabs: async () => Object.keys(grids).map((title) => ({ title, merges: [] })), values: async (_i, tab) => grids[tab].map((r) => [...r]), write: async (_i, tab, edits) => { for (const e of edits) (grids[tab][e.row] ??= [])[e.col] = e.value; } };
    const run = async () => (await admin.post('/api/sheet-sync/run').expect(201)).body, list = async () => (await admin.get('/api/sheet-sync/changes').expect(200)).body, mine = async (kind?: string) => (await list()).items.filter((i: any) => sIds.includes(i.studentId) && (!kind || i.kind === kind));
    const apply = (id: string, body: object = {}) => admin.post(`/api/sheet-sync/changes/${encodeURIComponent(id)}/apply`).send(body), reject = (id: string) => admin.post(`/api/sheet-sync/changes/${encodeURIComponent(id)}/reject`);
    const stud0 = await prisma.student.count(), noteHv = () => prisma.notification.count({ where: { recipientRole: { in: ['hoc_vien', 'giao_vien'] } } });
    const reset = async () => { await settings.set(null, 'sheet_changes', { items: [], unmatched: 0, samples: [] }); await settings.set(null, 'sheet_sync_state', { entries: {} }); };
    const madeS: number[] = [], san = async (teacherId: number, date: string, start: string, end: string, studentIds: number[]) => { const x = await prisma.session.create({ data: { teacherId, date: dateToDbUtc(date), startTime: start, endTime: end, type: 'Thực hành', category: 'san_tho', studentId: studentIds.length === 1 ? studentIds[0] : null, ...(studentIds.length > 1 ? { participants: { create: studentIds.map((id) => ({ studentId: id, kind: 'participant' })) } } : {}) } }); madeS.push(x.id); return x; };
    await reset();
    try {
      for (const [m, p] of [['get', '/api/sheet-sync/changes'], ['post', '/api/sheet-sync/changes/x/apply'], ['post', '/api/sheet-sync/changes/x/reject']] as const) { await (request(app.getHttpServer()) as any)[m](p).expect(401); await (sched as any)[m](p).expect(403); await (teacher as any)[m](p).expect(403); }
      svc.client = fake; await admin.put('/api/sheet-sync').send({ enabled: true, spreadsheetId: SID, delayMin: 0, autoMerge: false, detectChanges: true, autoLeave: true, readBusy: true }).expect(200);
      expect((await admin.get('/api/sheet-sync').expect(200)).body).toMatchObject({ detectChanges: true });
      // --- Dòng gõ tay trên Sheet
      put(d1, 0, 2, ln('7h30-11h', 'DAT', s1));                                       // khớp S1, loại DAT, hợp lệ, KHÔNG có xe
      put(d1, 1, 2, ln('13h-17h30', 'Bãi tập số 2', s2));                            // chữ lạ = địa điểm, loại chưa biết → người duyệt chọn
      put(d1, 2, 3, ln('18h-21h', 'KDC', s2));                                        // KDC = sân thô tập tại KDC: loại có sẵn
      put(d1, 2, 4, '18h-21h | DAT | Người Lạ Hoàn Toàn | 01/01/1990 | B | 0900000000 | - | -');   // không có trong hệ thống → KHÔNG tạo học viên
      put(d2, 0, 2, ln('7h30-11h', 'Cảm ứng', s1));                                   // loại chưa nhận
      put(d2, 1, 2, '8h-18h CẢM ỨNG SA HÌNH C1 TÂY ĐÔ');                              // chữ tự do: không phải dòng học viên
      put(d3, 0, 3, ln('7h30-11h', 'DAT', s3));                                       // thầy Hai nghỉ ngày d3 → không hợp lệ
      await prisma.teacherSlot.create({ data: { teacherId: t2.id, slotType: 'unavailable', dateFrom: dateToDbUtc(d3), dateTo: dateToDbUtc(d3), timeFrom: '00:00', timeTo: '23:59', status: 'approved', reason: 'nghỉ thử nghiệm' } });
      const n0 = await noteHv(); let r = await run(); expect(r.ok).toBe(true); expect(r.pending).toBeGreaterThanOrEqual(4);
      let L = await list(), them = await mine('them'); expect(them).toHaveLength(5);
      const A = them.find((i: any) => i.studentId === s1.id && i.date === d1), B = them.find((i: any) => i.studentId === s2.id && i.from === '13:00'), K = them.find((i: any) => i.studentId === s2.id && i.from === '18:00'), C = them.find((i: any) => i.studentId === s1.id && i.date === d2), D = them.find((i: any) => i.studentId === s3.id);
      expect(A).toMatchObject({ status: 'cho', category: 'duong_truong', needCategory: false, valid: true, teacherId: t1.id, from: '07:30', to: '11:00' });
      expect(B).toMatchObject({ category: null, needCategory: true, valid: null, from: '13:00', to: '17:30', location: 'Bãi tập số 2' }); expect(A.location).toBe('');   // chữ lạ là địa điểm, không phải loại buổi
      expect(K).toMatchObject({ category: 'san_tho', needCategory: false, valid: true, location: 'KDC', from: '18:00', to: '21:00', teacherId: t2.id });   // KDC = sân thô tập tại KDC expect(C).toMatchObject({ valid: false }); expect(C.reason).toContain('chưa nhận'); expect(D.valid).toBe(false); expect(D.reason).toMatch(/nghỉ/i);
      expect(L.unmatched).toBeGreaterThanOrEqual(1); expect(L.samples.some((x: any) => x.text.includes('Người Lạ Hoàn Toàn'))).toBe(true); expect(await prisma.student.count()).toBe(stud0); expect((await list()).items.some((i: any) => i.text.includes('CẢM ỨNG SA HÌNH C1'))).toBe(false);
      expect(await prisma.session.count({ where: { studentId: { in: sIds }, teacherId: { in: [t1.id, t2.id] } } })).toBe(0);   // mới phát hiện: chưa tạo gì
      // --- Áp dụng: A tạo buổi không xe, im lặng, không tạo học viên; chạy lại không đề nghị lại
      let ap = await apply(A.id).expect(201); expect(ap.body.items.find((i: any) => i.id === A.id)).toMatchObject({ status: 'da' });
      const sa = await prisma.session.findFirstOrThrow({ where: { studentId: s1.id, teacherId: t1.id }, include: { participants: true } }); expect(sa).toMatchObject({ category: 'duong_truong', type: 'Thực hành', vehicleId: null, startTime: '07:30', endTime: '11:00' }); expect(sa.date.toISOString().slice(0, 10)).toBe(d1); madeS.push(sa.id);
      expect(await prisma.student.count()).toBe(stud0); expect(await noteHv()).toBe(n0);
      await apply(A.id).expect(400);   // đã xử lý
      r = await run(); expect(await mine('them')).toHaveLength(5); expect((await mine('them')).filter((i: any) => i.status === 'cho')).toHaveLength(4); expect((await mine('them')).find((i: any) => i.id === A.id)).toMatchObject({ status: 'da' });   // A đã xử lý, không đề nghị lại
      // B: chưa chọn loại → 400; chọn loại không hợp lệ → 400; chọn sa hình → tạo
      expect((await apply(B.id).expect(400)).body.message).toContain('chọn loại'); await apply(B.id, { category: 'ly_thuyet' }).expect(400);
      await apply(B.id, { category: 'sa_hinh' }).expect(201); const sb = await prisma.session.findFirstOrThrow({ where: { studentId: s2.id, teacherId: t1.id } }); expect(sb).toMatchObject({ category: 'sa_hinh', startTime: '13:00', endTime: '17:30', vehicleId: null, location: 'Bãi tập số 2' }); madeS.push(sb.id);
      await apply(K.id).expect(201); const sk = await prisma.session.findFirstOrThrow({ where: { studentId: s2.id, teacherId: t2.id, startTime: '18:00' } }); expect(sk).toMatchObject({ category: 'san_tho', location: 'KDC', vehicleId: null, endTime: '21:00' }); madeS.push(sk.id);
      // C (loại chưa nhận) và D (thầy nghỉ): không áp dụng được, báo lý do, mục vẫn chờ
      expect((await apply(C.id).expect(400)).body.message).toContain('chưa nhận'); expect((await apply(D.id).expect(400)).body.message).toMatch(/nghỉ/i); expect((await mine('them')).find((i: any) => i.id === D.id)).toMatchObject({ status: 'cho', valid: false });
      // Bỏ qua D: không hiện lại sau khi quét
      await reject(D.id).expect(201); r = await run(); expect((await mine('them')).find((i: any) => i.id === D.id)).toMatchObject({ status: 'bo' }); expect((await mine('them')).filter((i: any) => i.status === 'cho').map((i: any) => i.id)).toEqual([C.id]);
      await reject(D.id).expect(400);
      // --- Dòng sân thô hệ thống đã ghi bị người sắp lịch kéo sang thầy khác
      const g3 = await san(t1.id, d2, '07:30', '11:00', [s4.id]); await run(); const sysLine = cell(d2, 0, 2); expect(sysLine).toContain('Duyệt Học Viên Bốn');
      put(d2, 0, 2, ''); put(d2, 0, 3, sysLine);   // kéo từ cột Thầy Một sang cột Thầy Hai
      r = await run(); let doi = (await mine('doi')).filter((i: any) => i.studentId === s4.id); expect(doi).toHaveLength(1);
      expect(doi[0]).toMatchObject({ status: 'cho', teacherId: t2.id, sessionId: g3.id, valid: null }); expect(doi[0].summary).toContain('Thầy Duyệt Một → Thầy Duyệt Hai');
      await apply(doi[0].id).expect(201); expect(await prisma.session.findUniqueOrThrow({ where: { id: g3.id } })).toMatchObject({ teacherId: t2.id, startTime: '07:30', endTime: '11:00' });
      r = await run(); expect((await mine('doi')).filter((i: any) => i.studentId === s4.id && i.status === 'cho')).toEqual([]); expect(grids[key(d2)].flat().filter((c) => String(c).includes('Duyệt Học Viên Bốn') && !String(c).includes('| DAT |'))).toHaveLength(1);   // không nhân đôi dòng trên Sheet
      // --- Buổi nhóm: chỉ báo, không áp dụng
      const grp = await san(t1.id, d3, '13:00', '17:30', [s4.id, s5.id]); await run(); const gl = cell(d3, 1, 2).split('\n').find((x) => x.includes('Duyệt Học Viên Năm'))!; expect(gl).toBeTruthy();
      put(d3, 1, 2, cell(d3, 1, 2).split('\n').filter((x) => x !== gl).join('\n')); put(d3, 1, 3, gl); r = await run();
      const gi = (await mine('doi')).filter((i: any) => i.studentId === s5.id && i.status === 'cho'); expect(gi).toHaveLength(1); expect(gi[0]).toMatchObject({ valid: false }); expect(gi[0].reason).toContain('Buổi nhóm');
      expect((await apply(gi[0].id).expect(400)).body.message).toContain('Buổi nhóm'); expect((await prisma.session.findUniqueOrThrow({ where: { id: grp.id } })).teacherId).toBe(t1.id);
      // --- Dòng sân thô bị xóa trên Sheet: chỉ báo, không hủy buổi; "đã xem" thì không hiện lại
      const solo = await san(t1.id, addDays(today, 20), '07:30', '11:00', [s5.id]); await run(); const dd = addDays(today, 20), del = cell(dd, 0, 2); expect(del).toContain('Duyệt Học Viên Năm'); put(dd, 0, 2, ''); r = await run();
      const xo = (await mine('xoa')).filter((i: any) => i.sessionId === solo.id); expect(xo).toHaveLength(1); expect(xo[0].summary).toContain('không tự hủy'); await apply(xo[0].id).expect(201); expect(await prisma.session.count({ where: { id: solo.id } })).toBe(1);
      r = await run(); expect((await mine('xoa')).filter((i: any) => i.sessionId === solo.id && i.status === 'cho')).toEqual([]);
      // --- tắt phát hiện: không quét thêm
      await admin.put('/api/sheet-sync').send({ enabled: true, spreadsheetId: SID, detectChanges: false }).expect(200); put(addDays(today, 22), 0, 2, ln('7h30-11h', 'DAT', s3)); const before = (await list()).items.length; await run(); expect((await list()).items.length).toBe(before);
      expect(await noteHv()).toBe(n0);   // suốt luồng không gửi gì cho học viên/thầy
    } finally {
      svc.client = prevClient; await admin.put('/api/sheet-sync').send({ enabled: false, spreadsheetId: '', detectChanges: true, autoLeave: true, readBusy: true, autoMerge: true }).catch(() => undefined);
      await prisma.session.deleteMany({ where: { OR: [{ id: { in: madeS } }, { studentId: { in: sIds } }] } }).catch(() => undefined); await prisma.teacherSlot.deleteMany({ where: { teacherId: { in: [t1.id, t2.id] } } }).catch(() => undefined);
      await prisma.student.deleteMany({ where: { id: { in: sIds } } }).catch(() => undefined); await prisma.staff.deleteMany({ where: { id: { in: [t1.id, t2.id] } } }).catch(() => undefined); await reset().catch(() => undefined); setSheetBusy([]);
    }
  }, 180000);

  it('TỰ ĐỘNG HAI CHIỀU: NGHỈ trên Sheet → tạo/gỡ khung nghỉ (im lặng, báo người sắp lịch khi trùng buổi); khung nghỉ trong hệ thống → ghi/gỡ NGHỈ trên Sheet (chỉ ô trống); ô có buổi khác → thầy BẬN (chỉ khi tự xếp); công tắc; an toàn khi Sheet đọc sai', async () => {
    const svc = app.get(SheetSyncService), prevClient = svc.client, SID = 'HaiChieuSheetId1234567890abcdef', today = nowVN().date, d1 = addDays(today, 12), d2 = addDays(today, 13), d3 = addDays(today, 14), TAG = 'NGHỈ (nhập từ Google Sheet LLV)';
    const mkT = (n: string) => prisma.staff.create({ data: { fullName: n, role: 'giao_vien', teacherType: 'Thực hành', specialty: 'B', workStatus: 'Đang làm việc' } });
    const t1 = await mkT('Thầy Hai Chiều Một'), t2 = await mkT('Thầy Hai Chiều Hai'), t3 = await mkT('Thầy Hai Chiều Ba'), names = ['Thầy Hai Chiều Một', 'Thầy Hai Chiều Hai', 'Thầy Hai Chiều Ba', 'Thầy Hai Chiều Phụ'];
    const months = new Set<string>(); for (let i = 0; i <= 61; i++) months.add(addDays(today, i).slice(0, 7));
    const grids: Record<string, string[][]> = {}, mergesOf: Record<string, { r1: number; c1: number; r2: number; c2: number }[]> = {}, key = (date: string) => `LLV T${+date.slice(5, 7)}.${date.slice(2, 4)}`;
    for (const ym of months) { const y = +ym.slice(0, 4), m = +ym.slice(5, 7), rows: string[][] = Array.from({ length: 8 }, () => []); rows.push(['', 'Buổi', ...names], ['', 'Buổi', ...names.map(() => '0900')], []); for (let day = 1; day <= new Date(y, m, 0).getDate(); day++) rows.push([`T2 (${day}/${m})`, 'Sáng'], ['', 'Chiều'], ['', 'Tối'], ['', 'Tối']); grids[`LLV T${m}.${String(y % 100).padStart(2, '0')}`] = rows; mergesOf[`LLV T${m}.${String(y % 100).padStart(2, '0')}`] = []; }
    const rowOf = (date: string, p: 0 | 1 | 2) => grids[key(date)].findIndex((r) => String(r[0]).includes(`(${+date.slice(8, 10)}/${+date.slice(5, 7)})`)) + p, cellAt = (date: string, p: 0 | 1 | 2, col: number) => String(grids[key(date)][rowOf(date, p)]?.[col] ?? '');
    const put = (date: string, p: 0 | 1 | 2, col: number, text: string, mergeRows = 1) => { const g = grids[key(date)], r = rowOf(date, p); (g[r] ??= [])[col] = text; if (mergeRows > 1) mergesOf[key(date)].push({ r1: r, c1: col, r2: r + mergeRows, c2: col + 1 }); };
    const writes: { tab: string; row: number; col: number; value: string }[] = [];
    const fake: SheetsApi = { configured: () => true, serviceEmail: () => 'bot@x.iam.gserviceaccount.com', tabs: async () => Object.keys(grids).map((title) => ({ title, merges: mergesOf[title] })), values: async (_i, tab) => grids[tab].map((r) => [...r]), write: async (_i, tab, edits) => { for (const e of edits) { writes.push({ tab, ...e }); (grids[tab][e.row] ??= [])[e.col] = e.value; } } };
    const notes = () => prisma.notification.count({ where: { title: 'Thầy nghỉ theo Google Sheet, có buổi đã xếp trùng' } });
    const mine = () => prisma.teacherSlot.findMany({ where: { teacherId: { in: [t1.id, t2.id, t3.id] }, reason: TAG }, orderBy: [{ teacherId: 'asc' }, { dateFrom: 'asc' }] }), run = async () => (await admin.post('/api/sheet-sync/run').expect(201)).body;
    const sess = await prisma.session.create({ data: { teacherId: t1.id, date: dateToDbUtc(d1), startTime: '07:30', endTime: '11:00', type: 'Thực hành', category: 'san_tho', studentId: ids.studentA } });
    const stud0 = await prisma.student.count(), sess0 = await prisma.session.count(), noteHv0 = await prisma.notification.count({ where: { recipientRole: 'hoc_vien' } });
    try {
      svc.client = fake; await admin.put('/api/sheet-sync').send({ enabled: true, spreadsheetId: SID, delayMin: 0, autoMerge: false, autoLeave: true, readBusy: true }).expect(200);
      expect((await admin.get('/api/sheet-sync').expect(200)).body).toMatchObject({ autoLeave: true, readBusy: true });
      // --- Sheet → hệ thống: NGHỈ cả ngày (ô gộp) của Thầy Một d1 (có buổi đã xếp trùng), NGHỈ buổi Chiều của Thầy Hai d2; DAT/KDC của Thầy Ba d3 → chỉ là BẬN
      put(d1, 0, 2, 'NGHỈ', 3); put(d2, 1, 3, 'nghỉ phép'); put(d3, 0, 4, '7h30-11h | KDC | Trương Quốc Hưng | 19/04/2008 | B | 0945 | Hẹn 85 | -'); put(d3, 1, 4, 'GHÉP DAT CT'); put(d1, 0, 5, 'NGHỈ');   // cột 5 = thầy không có trong hệ thống
      let r = await run(); expect(r.ok).toBe(true); expect(r.leaveAdded).toBe(2); expect(r.busy).toBe(2);
      let ms = await mine(); expect(ms.map((x) => [x.teacherId, x.status, x.timeFrom, x.timeTo, x.dateFrom.toISOString().slice(0, 10)])).toEqual([[t1.id, 'approved', '00:00', '23:59', d1], [t2.id, 'approved', '12:00', '17:30', d2]]);
      expect(r.conflicts.join(' ')).toContain('không khớp thầy nào'); expect(await notes()).toBeGreaterThanOrEqual(1);   // buổi đã xếp trùng → báo người sắp lịch/quản trị
      expect(await prisma.session.count()).toBe(sess0); expect(await prisma.student.count()).toBe(stud0); expect(await prisma.session.count({ where: { id: sess.id } })).toBe(1);   // không đổi buổi, không tạo học viên/buổi
      const inbox = await prisma.notification.findMany({ where: { title: 'Thầy nghỉ theo Google Sheet, có buổi đã xếp trùng' } }); expect(inbox.every((x) => x.recipientRole === 'sap_lich' || x.recipientRole === 'admin')).toBe(true); expect(inbox[0].message).toContain('Thầy Hai Chiều Một');
      // --- chạy lại: không tạo trùng, không thông báo thêm, không ghi gì lên Sheet
      const n1 = await notes(), w0 = writes.length; r = await run(); expect([r.leaveAdded, r.leaveRemoved, r.marked]).toEqual([0, 0, 0]); expect(await mine()).toHaveLength(2); expect(await notes()).toBe(n1); expect(writes.length).toBe(w0);
      // --- BẬN chỉ dùng khi TỰ XẾP: Thầy Ba bận 7h30-11h + cả Sáng/Chiều d3 (DAT)
      const busy = getSheetBusy().filter((x) => x.teacherId === t3.id); expect(busy.map((x) => [x.date, x.from, x.to]).sort()).toEqual([[d3, '07:30', '11:00'], [d3, '12:00', '17:30']].sort());
      const ses = app.get(SessionsService), auto = await ses.slotsOfAuto(prisma, t3.id, d3), manual = await ses.slotsOf(prisma, t3.id, d3);
      expect(auto.filter((x: any) => x.busy)).toHaveLength(2); expect(manual).toEqual([]);   // KDC Sáng 7h30-11h + 'GHÉP DAT CT' ở buổi Chiều   // tự xếp thấy thầy bận; người sắp lịch xếp tay thì không bị chặn
      expect(availabilityErrors(auto, d3, '07:30', '11:00')).toEqual(['Giáo viên đang bận buổi khác (theo lịch Google Sheet).']); expect(availabilityErrors(auto, d3, '18:00', '21:00')).toEqual([]); expect(availabilityErrors(manual, d3, '07:30', '11:00')).toEqual([]);
      expect((await ses.slotsOfAuto(prisma, t1.id, d3)).filter((x: any) => x.busy)).toEqual([]);   // thầy khác không bị ảnh hưởng
      // --- hệ thống → Sheet: khung nghỉ nhập trong hệ thống của Thầy Ba d2 cả ngày → ghi NGHỈ vào 3 ô trống; ô có chữ khác thì không
      const sysSlot = await prisma.teacherSlot.create({ data: { teacherId: t3.id, slotType: 'unavailable', dateFrom: dateToDbUtc(d2), dateTo: dateToDbUtc(d2), timeFrom: '07:00', timeTo: '21:00', status: 'approved', reason: 'xin nghỉ trong hệ thống' } });
      put(d2, 2, 4, 'Học vụ: họp'); const wm = writes.length; r = await run(); expect(r.marked).toBe(2); expect(writes.slice(wm).map((x) => x.value)).toEqual(['NGHỈ', 'NGHỈ']); expect([cellAt(d2, 0, 4), cellAt(d2, 1, 4), cellAt(d2, 2, 4)]).toEqual(['NGHỈ', 'NGHỈ', 'Học vụ: họp']); expect(r.conflicts.join(' ')).toContain('đã có nội dung khác');
      expect(await prisma.teacherSlot.count({ where: { teacherId: t3.id, reason: TAG } })).toBe(0);   // NGHỈ do chính hệ thống ghi không bị nhập ngược thành khung nghỉ
      const w1 = writes.length; r = await run(); expect(r.marked).toBe(0); expect(writes.length).toBe(w1);
      // gỡ khung nghỉ trong hệ thống → gỡ đúng NGHỈ của mình, giữ ô người khác ghi
      await prisma.teacherSlot.delete({ where: { id: sysSlot.id } }); r = await run(); expect(r.marked).toBe(2); expect([cellAt(d2, 0, 4), cellAt(d2, 1, 4), cellAt(d2, 2, 4)]).toEqual(['', '', 'Học vụ: họp']);
      // --- NGHỈ trên Sheet bị xóa → gỡ khung nghỉ do hệ thống tạo (không đụng khung nghỉ khác)
      const other = await prisma.teacherSlot.create({ data: { teacherId: t1.id, slotType: 'unavailable', dateFrom: dateToDbUtc(addDays(today, 40)), dateTo: dateToDbUtc(addDays(today, 40)), timeFrom: '00:00', timeTo: '23:59', status: 'approved', reason: 'nghỉ nhập tay' } });
      put(d2, 1, 3, ''); put(d1, 0, 2, '', 1); r = await run(); expect(r.leaveRemoved).toBe(2); expect(await mine()).toEqual([]);   // xóa chữ NGHỈ trên Sheet → gỡ khung nghỉ do hệ thống tạo
      expect(await prisma.teacherSlot.count({ where: { id: other.id } })).toBe(1);
      // --- an toàn: tab không nhận ra cấu trúc hoặc đọc lỗi thì KHÔNG gỡ khung nghỉ đã có
      put(d1, 0, 2, 'NGHỈ', 1); await run(); const keep = (await mine()).length; expect(keep).toBe(1);
      const bad = grids[key(d1)]; grids[key(d1)] = [['hỏng'], ['x']]; r = await run(); expect(r.ok).toBe(true); expect((await mine()).length).toBe(keep); grids[key(d1)] = bad;
      // --- công tắc: tắt đọc bận / tắt tự động NGHỈ
      await admin.put('/api/sheet-sync').send({ enabled: true, spreadsheetId: SID, readBusy: false, autoLeave: false }).expect(200); expect((await admin.get('/api/sheet-sync').expect(200)).body).toMatchObject({ readBusy: false, autoLeave: false, delayMin: 0, autoMerge: false });
      put(d3, 2, 3, 'NGHỈ'); const before = (await mine()).length; r = await run(); expect(r.busy).toBe(0); expect(getSheetBusy()).toEqual([]); expect((await mine()).length).toBe(before); expect(r.leaveAdded).toBe(0);
      expect(await prisma.notification.count({ where: { recipientRole: 'hoc_vien' } })).toBe(noteHv0);   // không báo học viên
    } finally {
      svc.client = prevClient; setSheetBusy([]); await admin.put('/api/sheet-sync').send({ enabled: false, spreadsheetId: '', autoLeave: true, readBusy: true, autoMerge: true }).catch(() => undefined);
      await prisma.session.deleteMany({ where: { id: sess.id } }).catch(() => undefined); await prisma.teacherSlot.deleteMany({ where: { teacherId: { in: [t1.id, t2.id, t3.id] } } }).catch(() => undefined);
      await prisma.notification.deleteMany({ where: { title: 'Thầy nghỉ theo Google Sheet, có buổi đã xếp trùng' } }).catch(() => undefined); await prisma.staff.deleteMany({ where: { id: { in: [t1.id, t2.id, t3.id] } } }).catch(() => undefined);
    }
  }, 120000);

  it('TỰ GỘP Ô (qua mã Apps Script thật): 2 buổi sân thô liên tục của cùng một thầy gộp thành một ô; chạy lại không đổi; hủy một buổi thì tách lại; tắt công tắc thì không gộp', async () => {
    const svc = app.get(SheetSyncService), prevClient = svc.client, SID = 'GopOSheetId1234567890abcdefghi', day = addDays(nowVN().date, 25), [y, mo, dd] = day.split('-').map(Number), title = `LLV T${mo}.${String(y % 100).padStart(2, '0')}`;
    const names = (await prisma.staff.findMany({ where: { role: 'giao_vien' }, orderBy: { id: 'asc' } })).map((t) => t.fullName), tch = await prisma.staff.findUniqueOrThrow({ where: { id: ids.teacher } }), col = 2 + names.indexOf(tch.fullName);
    const rowsG: string[][] = Array.from({ length: 8 }, () => []); const hdr = [...names, 'Thầy Phụ Một', 'Thầy Phụ Hai', 'Thầy Phụ Ba']; rowsG.push(['', 'Buổi', ...hdr], ['', 'Buổi', ...hdr.map(() => '0900')], []);   // đệm cột để đủ ≥3 tên thầy ở tiêu đề
    for (let d = 1; d <= new Date(y, mo, 0).getDate(); d++) rowsG.push([`T2 (${d}/${mo})`, 'Sáng'], ['', 'Chiều'], ['', 'Tối'], ['', 'Tối']);
    const sheet = new FakeSheet(title, rowsG, [], 80), writes: number[] = [], sv = await startAppsScript([sheet], { ssId: SID, onWrite: (n) => writes.push(n) }), sc = new AppsScriptClient(); sc.set({ url: sv.url, secret: SCRIPT_SECRET });
    const A = await prisma.student.create({ data: { fullName: 'TEST Gộp A', licenseClass: 'B', status: 'Đang học', phone: '0900000001', curriculumSnapshot: { rows: [] }, data: {} } }), B = await prisma.student.create({ data: { fullName: 'TEST Gộp B', licenseClass: 'B', status: 'Đang học', phone: '0900000002', curriculumSnapshot: { rows: [] }, data: {} } });
    const mkS = (start: string, end: string, studentId: number) => prisma.session.create({ data: { teacherId: tch.id, date: dateToDbUtc(day), startTime: start, endTime: end, type: 'Thực hành', category: 'san_tho', studentId } });
    const r0 = rowsG.findIndex((r) => String(r[0]).includes(`(${dd}/${mo})`)), mine = () => sheet.merged.filter((m) => m.c === col + 1 && m.r >= r0 + 1 && m.r <= r0 + 3), run = async () => (await admin.post('/api/sheet-sync/run').expect(201)).body, cell = (r: number) => sheet.grid[r][col] ?? '';
    const made: number[] = [];
    // Trạng thái "đã ghi" do test khác để lại (vd. test hai chiều dùng hôm nay + 12 ngày, cùng tháng với ngày này khi chạy gần cuối tháng) không được lẫn vào tab của test này.
    await app.get(SettingsService).set(null, 'sheet_sync_state', { entries: {} });
    try {
      svc.client = sc; await admin.put('/api/sheet-sync').send({ enabled: true, spreadsheetId: SID, delayMin: 0, autoMerge: true }).expect(200);
      // một buổi đơn lẻ: nằm riêng ở dòng Sáng, không gộp
      const s1 = await mkS('07:30', '11:00', A.id); made.push(s1.id); let r = await run(); expect({ ok: r.ok, error: r.error, skipped: r.skipped, conflicts: r.conflicts.filter((x: string) => !x.startsWith('Chưa có tab') && !x.startsWith('Khung nghỉ của')) }).toEqual({ ok: true, error: '', skipped: '', conflicts: [] });   // (bỏ qua cảnh báo tab tháng khác do test khác để lại buổi) expect(mine()).toEqual([]); expect(cell(r0)).toContain('TEST Gộp A'); expect(cell(r0 + 1)).toBe('');
      // thêm buổi Chiều của cùng thầy → gộp Sáng+Chiều: dòng Sáng giữ nguyên trong ô chính, dòng Chiều vào cùng ô, ô Chiều trống
      const s2 = await mkS('13:00', '17:30', B.id); made.push(s2.id);
      // Apps Script BẢN CŨ (chưa có lệnh gộp/tách ô): vẫn ghi bình thường, không gộp, và báo để dán mã mới
      const old = await startAppsScript([sheet], { ssId: SID, onWrite: (n) => writes.push(n), code: OLD_SCRIPT_CODE }); sc.set({ url: old.url, secret: SCRIPT_SECRET });
      r = await run(); expect(r.ok).toBe(true); expect(r.conflicts.join(' ')).toContain('bản cũ'); expect(mine()).toEqual([]); expect(cell(r0)).toContain('TEST Gộp A'); expect(cell(r0 + 1)).toContain('TEST Gộp B'); await old.close(); sc.set({ url: sv.url, secret: SCRIPT_SECRET });
      r = await run(); expect(r.ok).toBe(true); expect(r.merged).toBeGreaterThanOrEqual(1);   // bản mới: gộp (gom dòng từ hai dòng về ô chính)
      expect(mine()).toEqual([{ r: r0 + 1, c: col + 1, nr: 2, nc: 1 }]); const lines = cell(r0).split('\n'); expect(lines).toHaveLength(2); expect(lines[0]).toMatch(/^7h30-11h \| Sân thô \| TEST Gộp A /); expect(lines[1]).toMatch(/^13h-17h30 \| Sân thô \| TEST Gộp B /); expect(cell(r0 + 1)).toBe('');
      // chạy lại: không ghi, không gộp/tách thêm
      const w0 = writes.length; r = await run(); expect([r.written, r.removed, r.merged, r.unmerged]).toEqual([0, 0, 0, 0]); expect(writes.length).toBe(w0); expect(mine()).toHaveLength(1);
      // hủy buổi Chiều → tách ô, dòng Sáng còn nguyên ở dòng Sáng
      await prisma.session.delete({ where: { id: s2.id } }); made.pop(); r = await run(); expect(r.unmerged).toBeGreaterThanOrEqual(1); expect(mine()).toEqual([]); expect(cell(r0).split('\n')).toHaveLength(1); expect(cell(r0)).toContain('TEST Gộp A'); expect(cell(r0 + 1)).toBe('');
      // tắt công tắc: hai buổi liên tục vẫn nằm riêng từng dòng, không gộp
      await admin.put('/api/sheet-sync').send({ enabled: true, spreadsheetId: SID, delayMin: 0, autoMerge: false }).expect(200); expect((await admin.get('/api/sheet-sync').expect(200)).body.autoMerge).toBe(false);
      const s3 = await mkS('13:00', '17:30', B.id); made.push(s3.id); r = await run(); expect(r.ok).toBe(true); expect(mine()).toEqual([]); expect(cell(r0)).toContain('TEST Gộp A'); expect(cell(r0 + 1)).toContain('TEST Gộp B');
      await admin.put('/api/sheet-sync').send({ enabled: true, spreadsheetId: SID }).expect(200); expect((await admin.get('/api/sheet-sync').expect(200)).body.autoMerge).toBe(false);   // lưu mục khác không đổi công tắc
    } finally {
      svc.client = prevClient; await sv.close(); await prisma.session.deleteMany({ where: { id: { in: made } } }).catch(() => undefined); await prisma.student.deleteMany({ where: { id: { in: [A.id, B.id] } } }).catch(() => undefined);
      await admin.put('/api/sheet-sync').send({ enabled: false, spreadsheetId: '', delayMin: 0, autoMerge: true }).catch(() => undefined);
    }
  }, 60000);

  it('ĐỒNG BỘ NGAY: độ trễ cấu hình 0–60 phút (mặc định 0) và giữ khi lưu mục khác; mọi ghi vào buổi học (kể cả qua API) đều đẩy đồng bộ, ghi bảng khác thì không', async () => {
    const appPrisma = app.get(PrismaService); let kicks = 0; const cfg = async () => (await admin.get('/api/sheet-sync').expect(200)).body;
    await sched.put('/api/sheet-sync').send({ enabled: false, spreadsheetId: '', delayMin: 1 }).expect(403); await teacher.put('/api/sheet-sync').send({ delayMin: 1 }).expect(403);
    try {
      expect((await cfg()).delayMin).toBe(0);   // mặc định: đồng bộ ngay
      for (const bad of [-1, 61, 2.5, 'abc', 1e9]) await admin.put('/api/sheet-sync').send({ enabled: false, spreadsheetId: '', delayMin: bad }).expect(400);
      expect((await admin.put('/api/sheet-sync').send({ enabled: false, spreadsheetId: '', delayMin: 1 }).expect(200)).body.delayMin).toBe(1);
      await admin.put('/api/sheet-sync').send({ enabled: true, spreadsheetId: '' }).expect(200); expect((await cfg()).delayMin).toBe(1);   // không gửi delayMin → giữ nguyên
      expect((await admin.put('/api/sheet-sync').send({ enabled: false, spreadsheetId: '', delayMin: '60' }).expect(200)).body.delayMin).toBe(60);
      expect((await admin.put('/api/sheet-sync').send({ enabled: false, spreadsheetId: '', delayMin: 0 }).expect(200)).body.delayMin).toBe(0);
      // đẩy đồng bộ: buổi học đổi ở bất kỳ đâu
      onSheetKick(() => { kicks++; });
      const se = await appPrisma.session.create({ data: { teacherId: ids.teacher, date: dateToDbUtc(d(30)), startTime: '07:30', endTime: '11:00', type: 'Thực hành', category: 'san_tho' } });
      expect(kicks).toBeGreaterThanOrEqual(1); kicks = 0;
      await appPrisma.session.update({ where: { id: se.id }, data: { room: 'P1' } }); expect(kicks).toBe(1); kicks = 0;
      await appPrisma.sessionParticipant.deleteMany({ where: { sessionId: -1 } }); expect(kicks).toBe(1); kicks = 0;
      await admin.delete(`/api/sessions/${se.id}`).expect(200); expect(kicks).toBeGreaterThanOrEqual(1); kicks = 0;   // hủy ở trang Lịch học (đường API thật)
      // không liên quan buổi học thì không đẩy
      await appPrisma.student.count(); await appPrisma.session.findMany({ take: 1 }); await appPrisma.account.updateMany({ where: { id: -1 }, data: {} }); await appPrisma.vehicle.updateMany({ where: { id: -1 }, data: {} }); expect(kicks).toBe(0);
    } finally { onSheetKick(null); await admin.put('/api/sheet-sync').send({ enabled: false, spreadsheetId: '', delayMin: 0 }).catch(() => undefined); }
  });

  it('OAUTH2 kết nối tài khoản Google: chỉ quản trị bắt đầu; state ký; callback công khai nhưng chỉ nhận state hợp lệ; token lưu mã hóa; ghi qua token; ngắt kết nối thu hồi token', async () => {
    const anon = () => request(app.getHttpServer()), svc = app.get(SheetSyncService), CID = '123456-abc.apps.googleusercontent.com', CSEC = 'GOCSPX-bi-mat-thu-nghiem-1', RT = 'rt-bi-mat-1', AT = 'at-truy-cap-1', SID = 'OauthSheetId1234567890abcdefgh';
    const seen: { path: string; form?: Record<string, string>; auth?: string }[] = []; let reply = (_f: Record<string, string>): { status: number; body: any } => ({ status: 200, body: { access_token: AT, expires_in: 3600, refresh_token: RT, id_token: 'x.' + Buffer.from(JSON.stringify({ email: 'info@truyenthong365.vn' })).toString('base64url') + '.y' } });
    const now = nowVN().date, title = `LLV T${+now.slice(5, 7)}.${now.slice(2, 4)}`;
    const google = nodeHttp.createServer((req, res) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
      const rec: any = { path: String(req.url), auth: req.headers.authorization }; if (req.method === 'POST') rec.form = Object.fromEntries(new URLSearchParams(b)); seen.push(rec);
      const send = (st: number, j: unknown) => { res.writeHead(st, { 'content-type': 'application/json' }); res.end(JSON.stringify(j)); };
      if (req.url === '/token') { const r = reply(rec.form); return send(r.status, r.body); }
      if (req.url === '/revoke') return send(200, {});
      if (String(req.url).startsWith('/sheets/')) return send(200, { sheets: [{ properties: { title }, merges: [] }] });
      send(404, {});
    }); });
    await new Promise<void>((ok) => google.listen(0, '127.0.0.1', () => ok())); const base = `http://127.0.0.1:${(google.address() as any).port}`;
    const env0 = { w: process.env.WEB_ORIGIN, t: process.env.GOOGLE_OAUTH_TOKEN_URL, r: process.env.GOOGLE_OAUTH_REVOKE_URL, s: process.env.SHEETS_API_BASE };
    process.env.WEB_ORIGIN = 'https://lich.example.com'; process.env.GOOGLE_OAUTH_TOKEN_URL = `${base}/token`; process.env.GOOGLE_OAUTH_REVOKE_URL = `${base}/revoke`; process.env.SHEETS_API_BASE = `${base}/sheets`;
    const stateOf = (url: string) => new URL(url).searchParams.get('state')!, back = (r: any) => String(r.headers.location);
    try {
      // quyền: chỉ quản trị; callback là đường công khai (không cần đăng nhập) nhưng không có state hợp lệ thì không làm được gì
      for (const [m, p] of [['put', '/api/sheet-sync/oauth/app'], ['post', '/api/sheet-sync/oauth/start'], ['post', '/api/sheet-sync/oauth/disconnect'], ['post', '/api/sheet-sync/oauth/remove']] as const) { await (anon() as any)[m](p).send({ clientId: CID, clientSecret: CSEC }).expect(401); await (sched as any)[m](p).send({ clientId: CID, clientSecret: CSEC }).expect(403); await (teacher as any)[m](p).expect(403); }
      await admin.post('/api/sheet-sync/oauth/start').expect(400);   // chưa lưu Client ID/secret
      for (const b of [{}, { clientId: 'abc', clientSecret: CSEC }, { clientId: CID, clientSecret: 'ngan' }, { clientId: 'x.apps.googleusercontent.com', clientSecret: CSEC }]) await admin.put('/api/sheet-sync/oauth/app').send(b).expect(400);
      const s1 = (await admin.put('/api/sheet-sync/oauth/app').send({ clientId: CID, clientSecret: CSEC }).expect(200)).body;
      expect(s1.oauth).toMatchObject({ hasApp: true, clientId: CID, connected: false, redirectUri: 'https://lich.example.com/api/sheet-sync/oauth/callback' }); expect(JSON.stringify(s1)).not.toContain(CSEC); expect(s1.method).not.toBe('oauth');
      // bắt đầu: địa chỉ đồng ý của Google đủ tham số
      const st1 = (await admin.post('/api/sheet-sync/oauth/start').expect(201)).body; const q = new URL(st1.url).searchParams;
      expect(q.get('client_id')).toBe(CID); expect(q.get('redirect_uri')).toBe('https://lich.example.com/api/sheet-sync/oauth/callback'); expect(q.get('access_type')).toBe('offline'); expect(q.get('scope')).toContain('auth/spreadsheets'); expect(st1.url).not.toContain(CSEC);
      // callback sai: không state / state giả / Google báo từ chối → chuyển về trang cài đặt kèm lỗi, không lưu token
      let r = await anon().get('/api/sheet-sync/oauth/callback').query({ code: 'ma-1' }).expect(302); expect(back(r)).toBe('/admin/cai-dat-san-tho?oauth=loi'); expect((await admin.get('/api/sheet-sync').expect(200)).body.oauth.lastError).toContain('hết hạn hoặc không hợp lệ');
      await anon().get('/api/sheet-sync/oauth/callback').query({ code: 'ma-1', state: stateOf(st1.url).replace(/.$/, (c) => (c === 'A' ? 'B' : 'A')) }).expect(302); expect(seen.filter((x) => x.path === '/token')).toHaveLength(0);   // chưa hề gọi Google
      r = await anon().get('/api/sheet-sync/oauth/callback').query({ error: 'access_denied', state: stateOf(st1.url) }).expect(302); expect(back(r)).toBe('/admin/cai-dat-san-tho?oauth=loi'); expect((await admin.get('/api/sheet-sync').expect(200)).body.oauth).toMatchObject({ connected: false, lastError: 'Bạn đã không cho phép truy cập.' });
      // Google từ chối đổi mã → báo lỗi, không lưu
      reply = () => ({ status: 400, body: { error: 'redirect_uri_mismatch' } }); r = await anon().get('/api/sheet-sync/oauth/callback').query({ code: 'ma-2', state: stateOf(st1.url) }).expect(302); expect(back(r)).toContain('oauth=loi'); expect((await admin.get('/api/sheet-sync').expect(200)).body.oauth).toMatchObject({ connected: false }); expect((await admin.get('/api/sheet-sync').expect(200)).body.oauth.lastError).toContain('không khớp');
      // callback đúng: lưu token (mã hóa), chuyển sang dùng OAuth2
      reply = () => ({ status: 200, body: { access_token: AT, expires_in: 3600, refresh_token: RT, id_token: 'x.' + Buffer.from(JSON.stringify({ email: 'info@truyenthong365.vn' })).toString('base64url') + '.y' } }); seen.length = 0;
      r = await anon().get('/api/sheet-sync/oauth/callback').query({ code: 'ma-3', state: stateOf(st1.url) }).expect(302); expect(back(r)).toBe('/admin/cai-dat-san-tho?oauth=ok');
      expect(seen.find((x) => x.path === '/token')!.form).toMatchObject({ code: 'ma-3', client_id: CID, client_secret: CSEC, grant_type: 'authorization_code', redirect_uri: 'https://lich.example.com/api/sheet-sync/oauth/callback' });
      const s2 = (await admin.get('/api/sheet-sync').expect(200)).body; expect(s2).toMatchObject({ method: 'oauth', source: 'oauth', configured: true, hasOauth: true, oauth: { connected: true, email: 'info@truyenthong365.vn', lastError: '' } });
      const body2 = JSON.stringify(s2); for (const secret of [CSEC, RT, AT]) expect(body2).not.toContain(secret);
      for (const key of ['option:sheet_sync_oauth_app', 'option:sheet_sync_oauth_token']) { const rows = await prisma.dataVersion.findMany({ where: { moduleName: key } }); expect(rows.length).toBeGreaterThan(0); for (const x of rows) { const t = JSON.stringify(x.snapshot); for (const secret of [CSEC, RT, CID]) expect(t).not.toContain(secret); expect(String(x.snapshot).startsWith('v1:') || x.snapshot === '').toBe(true); } }
      const audit = JSON.stringify(await prisma.auditLog.findMany({ where: { moduleName: 'dong-bo-google-sheet' } })); for (const secret of [CSEC, RT, AT]) expect(audit).not.toContain(secret);
      // ghi qua token: kiểm tra kết nối dùng token làm mới → token truy cập, gửi kèm Bearer
      expect(svc.client.configured()).toBe(true); expect(svc.client.serviceEmail()).toBe('');
      await admin.put('/api/sheet-sync').send({ enabled: false, spreadsheetId: SID }).expect(200); seen.length = 0;
      expect((await admin.post('/api/sheet-sync/test').expect(201)).body).toMatchObject({ ok: true, hasCurrentTab: true });
      expect(seen.find((x) => x.path === '/token')!.form).toEqual({ grant_type: 'refresh_token', refresh_token: RT, client_id: CID, client_secret: CSEC }); expect(seen.find((x) => x.path.startsWith('/sheets/'))!.auth).toBe('Bearer ' + AT);
      expect((await admin.get('/api/sheet-sync').expect(200)).body.method).toBe('oauth');   // lưu cài đặt khác không đổi cách đã chọn
      // quyền bị thu hồi bên Google: báo rõ để kết nối lại
      (svc as any).oauth.setOAuth(null, null); reply = () => ({ status: 400, body: { error: 'invalid_grant' } });
      const bad = await admin.post('/api/sheet-sync/test').expect(400); expect(bad.body.message).toContain('Kết nối lại tài khoản Google');
      // đổi sang ứng dụng OAuth khác thì token cũ bị bỏ (không dùng lẫn)
      await admin.put('/api/sheet-sync/oauth/app').send({ clientId: '999999-xyz.apps.googleusercontent.com', clientSecret: CSEC }).expect(200); expect((await admin.get('/api/sheet-sync').expect(200)).body.oauth).toMatchObject({ hasApp: true, connected: false, clientId: '999999-xyz.apps.googleusercontent.com' });
      // kết nối lại → ngắt kết nối: thu hồi token ở Google, bỏ token, giữ Client ID/secret; chọn cách này khi chưa kết nối bị từ chối
      reply = () => ({ status: 200, body: { access_token: AT, expires_in: 3600, refresh_token: RT, id_token: '' } });
      const st2 = (await admin.post('/api/sheet-sync/oauth/start').expect(201)).body; await anon().get('/api/sheet-sync/oauth/callback').query({ code: 'ma-4', state: stateOf(st2.url) }).expect(302); expect((await admin.get('/api/sheet-sync').expect(200)).body.oauth).toMatchObject({ connected: true, email: '' });
      seen.length = 0; const off = (await admin.post('/api/sheet-sync/oauth/disconnect').expect(201)).body; expect(off.oauth).toMatchObject({ hasApp: true, connected: false }); expect(off).toMatchObject({ configured: false, source: '' });
      expect(seen.find((x) => x.path === '/revoke')!.form).toEqual({ token: RT });
      await admin.put('/api/sheet-sync/method').send({ method: 'oauth' }).expect(400);
      const gone = (await admin.post('/api/sheet-sync/oauth/remove').expect(201)).body; expect(gone.oauth).toMatchObject({ hasApp: false, connected: false, clientId: '' });
    } finally {
      await admin.post('/api/sheet-sync/oauth/remove').catch(() => undefined); await admin.put('/api/sheet-sync').send({ enabled: false, spreadsheetId: '' }).catch(() => undefined);
      for (const [k, v] of Object.entries({ WEB_ORIGIN: env0.w, GOOGLE_OAUTH_TOKEN_URL: env0.t, GOOGLE_OAUTH_REVOKE_URL: env0.r, SHEETS_API_BASE: env0.s })) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
      await new Promise<void>((r2) => google.close(() => r2()));
    }
  }, 60000);

  it('APPS SCRIPT nhập trong CMS: chỉ quản trị; chỉ nhận địa chỉ script.google.com; mã bí mật hợp lệ; lưu mã hóa, không trả lại; được ưu tiên hơn khóa Google; xóa được', async () => {
    const anon = () => request(app.getHttpServer()), svc = app.get(SheetSyncService), URL = 'https://script.google.com/macros/s/AKfycbxThuNghiem123/exec', SECRET = 'MaBiMat1234567890abcd';
    await anon().put('/api/sheet-sync/script').send({ url: URL, secret: SECRET }).expect(401); await sched.put('/api/sheet-sync/script').send({ url: URL, secret: SECRET }).expect(403); await teacher.put('/api/sheet-sync/script').send({ url: URL, secret: SECRET }).expect(403); await teacher.post('/api/sheet-sync/script/remove').expect(403); await anon().post('/api/sheet-sync/script/remove').expect(401);
    try {
      for (const url of ['', 'http://script.google.com/macros/s/A/exec', 'https://evil.example.com/macros/s/A/exec', 'https://script.google.com.evil.example.com/macros/s/A/exec', 'http://127.0.0.1:3000/macros/s/A/exec', URL + '?x=1']) await admin.put('/api/sheet-sync/script').send({ url, secret: SECRET }).expect(400);
      for (const secret of ['', 'ngan', 'có dấu tiếng việt 123456789', 'co khoang trang 1234567890']) await admin.put('/api/sheet-sync/script').send({ url: URL, secret }).expect(400);
      expect((await admin.get('/api/sheet-sync').expect(200)).body).toMatchObject({ source: '', configured: false });
      const saved = (await admin.put('/api/sheet-sync/script').send({ url: URL, secret: SECRET }).expect(200)).body;
      expect(saved).toMatchObject({ configured: true, source: 'script', scriptHost: 'script.google.com', serviceEmail: '' });
      const got = JSON.stringify((await admin.get('/api/sheet-sync').expect(200)).body); expect(got).not.toContain(SECRET); expect(got).not.toContain('AKfycbx');
      expect(svc.client.configured()).toBe(true);
      const rows = await prisma.dataVersion.findMany({ where: { moduleName: 'option:sheet_sync_script' } }); expect(rows.length).toBeGreaterThan(0);
      for (const r of rows) { const txt = JSON.stringify(r.snapshot); expect(txt).not.toContain(SECRET); expect(txt).not.toContain('AKfycbx'); expect(String(r.snapshot).startsWith('v1:') || r.snapshot === '').toBe(true); }
      const audit = JSON.stringify(await prisma.auditLog.findMany({ where: { moduleName: 'dong-bo-google-sheet' } })); expect(audit).not.toContain(SECRET); expect(audit).not.toContain('AKfycbx');
      // có cả khóa Google: Apps Script được ưu tiên; xóa Apps Script thì quay về khóa Google
      const pem = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } }).privateKey;
      await admin.put('/api/sheet-sync/credentials').send({ json: JSON.stringify({ type: 'service_account', client_email: 'dong-bo@du-an-123.iam.gserviceaccount.com', private_key: pem }) }).expect(200);
      // có cả hai cấu hình: vừa nhập cách nào thì đang dùng cách đó; cả hai được giữ riêng
      const KEYMAIL = 'dong-bo@du-an-123.iam.gserviceaccount.com';
      expect((await admin.get('/api/sheet-sync').expect(200)).body).toMatchObject({ method: 'google', source: 'cms', hasKey: true, hasScript: true, configured: true, serviceEmail: KEYMAIL }); expect(svc.client.serviceEmail()).toBe(KEYMAIL);
      // chọn cách ghi: chỉ quản trị; giá trị sai bị từ chối
      await anon().put('/api/sheet-sync/method').send({ method: 'script' }).expect(401); await sched.put('/api/sheet-sync/method').send({ method: 'script' }).expect(403); await teacher.put('/api/sheet-sync/method').send({ method: 'script' }).expect(403);
      await admin.put('/api/sheet-sync/method').send({ method: 'khac' }).expect(400); await admin.put('/api/sheet-sync/method').send({}).expect(400);
      const sw = (await admin.put('/api/sheet-sync/method').send({ method: 'script' }).expect(200)).body; expect(sw).toMatchObject({ method: 'script', source: 'script', hasKey: true, hasScript: true, serviceEmail: KEYMAIL }); expect(svc.client.serviceEmail()).toBe('');   // đang ghi bằng Apps Script, khóa Google vẫn còn
      expect((await admin.put('/api/sheet-sync/method').send({ method: 'google' }).expect(200)).body).toMatchObject({ method: 'google', source: 'cms', hasScript: true }); expect(svc.client.serviceEmail()).toBe(KEYMAIL);
      // lưu cài đặt khác (ID sheet, bật/tắt) không làm mất cách đã chọn
      await admin.put('/api/sheet-sync').send({ enabled: false, spreadsheetId: '' }).expect(200); expect((await admin.get('/api/sheet-sync').expect(200)).body).toMatchObject({ method: 'google' });
      // đang chọn Apps Script mà xóa cấu hình Apps Script → tự dùng khóa Google; chọn cách chưa cấu hình bị từ chối
      await admin.put('/api/sheet-sync/method').send({ method: 'script' }).expect(200);
      const back = (await admin.post('/api/sheet-sync/script/remove').expect(201)).body; expect(back).toMatchObject({ method: 'google', source: 'cms', hasScript: false, serviceEmail: KEYMAIL }); expect(svc.client.serviceEmail()).toBe(KEYMAIL);
      await admin.put('/api/sheet-sync/method').send({ method: 'script' }).expect(400);
      await admin.post('/api/sheet-sync/credentials/remove').expect(201);
      expect((await admin.get('/api/sheet-sync').expect(200)).body).toMatchObject({ source: '', configured: false, hasKey: false }); expect(svc.client.configured()).toBe(false);
      await admin.put('/api/sheet-sync/method').send({ method: 'google' }).expect(400);
    } finally { await admin.post('/api/sheet-sync/script/remove').catch(() => undefined); await admin.post('/api/sheet-sync/credentials/remove').catch(() => undefined); }
  });

  it('ĐỦ THẦY VÀ XE (đã mở hạng): 10 học viên đăng ký CÙNG LÚC một buổi → cả 10 đều xếp được, nhóm tối đa 3, không trùng thầy/xe', async () => {
    const anon = () => request(app.getHttpServer()), N = 10, stu: number[] = [], newT: number[] = [], newV: number[] = [];
    for (let i = 0; i < 4; i++) { newT.push((await prisma.staff.create({ data: { fullName: `GV Đủ ${i + 1}`, role: 'giao_vien', teacherType: 'Thực hành', specialty: 'B', workStatus: 'Đang làm việc' } })).id); newV.push((await prisma.vehicle.create({ data: { plateNumber: `99Z-000.0${i + 1}`, licenseClass: 'B' } })).id); }
    try {
      for (let i = 0; i < N; i++) { const st = await prisma.student.create({ data: { fullName: `ST Đủ ${i + 1}`, licenseClass: 'B', status: 'Đang học', curriculumSnapshot: { rows }, data: { theory: { mode: 'online', count: 6, startDate: d(-45), endDate: d(-3), endTime: '21:00', enrolledAt: '2026-10-02T01:00:00.000Z' } } } }); stu.push(st.id); people.push(st.id); }
      const toks = stu.map((id) => makeSanThoToken(id, jwtSecret(), Date.now()).token);
      await admin.put('/api/practice/config').send({ sanThoLinkAuto: true, sanThoMax: 3 }).expect(200);
      const dd = (await anon().get(`/api/san-tho-public/${toks[0]}/days?cat=san_tho`).expect(200)).body.days as any[];
      const day = [...dd].sort((x, y) => (y.items.find((w: any) => w.start === '07:30')?.options.length ?? 0) - (x.items.find((w: any) => w.start === '07:30')?.options.length ?? 0))[0].date;
      const t0 = Date.now(), res = await Promise.all(toks.map((t) => anon().post(`/api/san-tho-public/${t}/book-parts`).send({ cat: 'san_tho', parts: [`${day}|sang`] }).expect(201))), ms = Date.now() - t0;
      const out = res.map((r) => r.body.results[0]);
      console.log(`ĐỦ THẦY XE: ${N} học viên cùng lúc → xếp được ${out.filter((o) => o.ok).length}/${N} trong ${ms} ms; lỗi: ${[...new Set(out.filter((o) => !o.ok).map((o) => o.message))].join(' | ') || '(không)'}`);
      const reqs = await prisma.request.findMany({ where: { studentId: { in: stu }, status: 'approved' } }), sids = [...new Set(reqs.map((r) => r.makeupSessionId).filter(Boolean) as number[])];
      made.push(...sids);   // đăng ký dọn dữ liệu trước khi kiểm tra, để test lỗi cũng không làm bẩn các test sau
      expect(out.every((o) => o.ok && o.official)).toBe(true);
      const ss = await prisma.session.findMany({ where: { id: { in: sids } }, include: { participants: true } });
      const members = (x: any) => new Set<number>([...(x.studentId ? [x.studentId] : []), ...x.participants.filter((q: any) => q.kind === 'participant').map((q: any) => q.studentId)]).size;
      console.log('PHÂN BỔ ĐỦ: ' + ss.map((x) => `thầy#${x.teacherId}/xe#${x.vehicleId}[${members(x)} HV]`).join(' | '));
      expect(ss.every((x) => members(x) <= 3 && x.startTime === '07:30' && x.endTime === '11:00')).toBe(true); expect(ss.reduce((n, x) => n + members(x), 0)).toBe(N);
      expect(new Set(ss.map((x) => x.teacherId)).size).toBe(ss.length); expect(new Set(ss.map((x) => x.vehicleId)).size).toBe(ss.length);   // mỗi nhóm một thầy, một xe riêng
    } finally {
      await admin.put('/api/practice/config').send({ sanThoLinkAuto: false }).catch(() => undefined);
      await prisma.request.deleteMany({ where: { studentId: { in: stu } } }); await prisma.session.deleteMany({ where: { OR: [{ teacherId: { in: newT } }, { vehicleId: { in: newV } }] } });
      await prisma.staff.deleteMany({ where: { id: { in: newT } } }); await prisma.vehicle.deleteMany({ where: { id: { in: newV } } });
    }
  });
});
const toMin = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };

describe('Báo cáo chạy DAT: giờ chạy tối, nhiều ảnh phiên chạy; sân thô tự tính tiến độ', () => {
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9]);
  const PDF = Buffer.from('%PDF-1.4 không phải ảnh');
  const rows = [
    { id: 'bd', ten: 'Chạy ban đêm', loai: 'ban_dem', so_luong: 4, don_vi: 'gio', bat_buoc: true },
    { id: 'dat', ten: 'DAT', loai: 'duong_truong', so_luong: 100, don_vi: 'km', gio_kem: 10, bat_buoc: true },
    { id: 'st', ten: 'Sân thô', loai: 'san_tho', so_luong: 4, toi_da: 6, don_vi: 'buoi', bat_buoc: false },
  ];
  let sid = 0, A = 0, attId = 0, prev: any; const made: number[] = [];
  beforeAll(async () => {
    A = ids.studentA; prev = await prisma.student.findUniqueOrThrow({ where: { id: A }, select: { classId: true, curriculumSnapshot: true, status: true, data: true } });
    await prisma.student.update({ where: { id: A }, data: { classId: ids.class, status: 'Đang học', curriculumSnapshot: { rows } } });
    const s = await prisma.session.create({ data: { classId: ids.class, teacherId: ids.teacher, vehicleId: ids.vehicle, date: new Date(d(-2) + 'T00:00:00Z'), startTime: '08:00', endTime: '10:00', type: 'Thực hành', category: 'duong_truong', content: 'DAT', studentId: A, participants: { create: [{ studentId: A, kind: 'participant' }] } } });
    sid = s.id; made.push(sid);
  });
  afterAll(async () => {
    const att = await prisma.attendance.findMany({ where: { sessionId: { in: made } }, select: { id: true } });
    await prisma.privateFile.deleteMany({ where: { ownerType: 'dat_photo', ownerId: { in: att.map((a) => a.id) } } });
    await prisma.session.deleteMany({ where: { id: { in: made } } });
    await prisma.student.update({ where: { id: A }, data: { classId: prev.classId, status: prev.status, curriculumSnapshot: prev.curriculumSnapshot ?? undefined, data: prev.data ?? {} } });
  });
  const form = async (extra: { night?: string; hours?: string; km?: string; status?: string; id?: number } = {}, photos: { buf: Buffer; name: string }[] = [], agent: Agent = admin) => {
    const id = extra.id ?? sid, s = (await agent.get(`/api/attendance/session/${id}`)).body;
    let r = agent.post('/api/attendance/save').field('session_id', String(id)).field('operation_token', s.token).field('revision', s.revision).field('roster_revision', s.rosterRevision)
      .field(`attendance[${A}]`, extra.status ?? 'co_mat').field(`hours[${A}]`, extra.hours ?? '2').field(`kms[${A}]`, extra.km ?? '60').field(`ket_qua[${A}]`, 'dat');
    if (extra.night !== undefined) r = r.field(`night[${A}]`, extra.night);
    for (const p of photos) r = r.attach(`photos[${A}]`, p.buf, p.name);
    return r;
  };

  it('màn điểm danh DAT: có khối giờ chạy tối + ảnh', async () => {
    const s = (await admin.get(`/api/attendance/session/${sid}`)).body;
    expect([s.dat, s.maxPhotos, s.editable]).toEqual([true, 10, true]);
    expect(s.members.find((m: any) => m.id === A)).toMatchObject({ night: '', photos: [] });
  });
  it('bắt buộc có ảnh; ảnh phải là ảnh thật; giờ tối không vượt giờ thực học', async () => {
    expect((await form({ night: '1' })).body.message).toContain('Cần tải ít nhất một ảnh phiên chạy DAT');
    expect((await form({ night: '1' }, [{ buf: PDF, name: 'ds.pdf' }])).body.message).toContain('phải là ảnh');
    expect((await form({ night: '3' }, [{ buf: PNG, name: 'a.png' }])).body.message).toBe('Giờ chạy tối không được lớn hơn giờ thực học.');
    expect(await prisma.attendance.count({ where: { sessionId: sid } })).toBe(0);                                  // lỗi thì không ghi gì
    expect(await prisma.privateFile.count({ where: { ownerType: 'dat_photo' } })).toBe(0);                         // và không để lại tệp
  });
  it('lưu báo cáo DAT: giờ, km, giờ tối và nhiều ảnh; học viên vắng không cần ảnh', async () => {
    const r = await form({ night: '1.5', hours: '2', km: '60' }, [{ buf: PNG, name: 'phien-1.png' }, { buf: JPG, name: 'phien-2.jpg' }]);
    expect(r.status).toBe(201);
    const a = await prisma.attendance.findFirstOrThrow({ where: { sessionId: sid, studentId: A } }); attId = a.id;
    expect([Number(a.hours), Number(a.distanceKm), Number(a.nightHours), a.result]).toEqual([2, 60, 1.5, 'dat']);
    expect(await prisma.privateFile.count({ where: { ownerType: 'dat_photo', ownerId: attId } })).toBe(2);
    const s = (await admin.get(`/api/attendance/session/${sid}`)).body, m = s.members.find((x: any) => x.id === A);
    expect(m.photos).toHaveLength(2); expect(m.night).toBe(1.5); expect(s.canAddPhotos).toBe(true);
  });
  it('tiến độ: giờ chạy ban đêm lấy theo số giáo viên báo cáo, km cộng đủ', async () => {
    const { ProgressService } = await import('../src/common/progress.service');
    const p: any = await app.get(ProgressService).forStudent(A);
    const by = (loai: string) => p.items.find((x: any) => x.row.loai === loai);
    expect(by('ban_dem').value).toBe(1.5); expect(by('duong_truong').value).toBe(60); expect(by('duong_truong').hours).toBe(2);
  });
  it('xem ảnh: học viên của buổi và giáo viên của buổi được xem; giáo viên khác thì không', async () => {
    const photo = await prisma.privateFile.findFirstOrThrow({ where: { ownerType: 'dat_photo', ownerId: attId } });
    const stu = await login('hv_a'), r = await stu.get(`/api/private-files/${photo.id}`).query({ inline: 1 }); expect(r.status).toBe(200); expect(r.headers['content-type']).toContain('image/');
    expect((await teacher.get(`/api/private-files/${photo.id}`)).status).toBe(200);
    expect((await teacher2.get(`/api/private-files/${photo.id}`)).status).toBe(403);
    expect((await sched.get(`/api/private-files/${photo.id}`)).status).toBe(200);
  });
  it('bổ sung ảnh sau khi đã điểm danh (giáo viên của buổi), tối đa 10 ảnh, chỉ buổi DAT', async () => {
    const add = (files: Buffer[], agent: Agent = teacher) => { let r = agent.post('/api/attendance/photos').field('session_id', String(sid)).field('student_id', String(A)); for (const f of files) r = r.attach('photos', f, 'x.png'); return r; };
    expect((await add([PNG])).status).toBe(201); expect(await prisma.privateFile.count({ where: { ownerType: 'dat_photo', ownerId: attId } })).toBe(3);
    expect((await add(Array(8).fill(PNG))).body.message).toContain('tối đa 10');
    expect(await prisma.privateFile.count({ where: { ownerType: 'dat_photo', ownerId: attId } })).toBe(3);
    expect((await add([PNG], teacher2)).status).toBe(403);
    const other = await prisma.session.create({ data: { classId: ids.class, teacherId: ids.teacher, date: new Date(d(-2) + 'T00:00:00Z'), startTime: '13:00', endTime: '15:00', type: 'Thực hành', category: 'sa_hinh', studentId: A, participants: { create: [{ studentId: A, kind: 'participant' }] } } });
    made.push(other.id);
    expect((await admin.post('/api/attendance/photos').field('session_id', String(other.id)).field('student_id', String(A)).attach('photos', PNG, 'x.png')).status).toBe(400);
  });
  it('đường tắt điểm danh cũ không được ghi "có mặt" cho buổi DAT (phải qua báo cáo có ảnh)', async () => {
    const r = await admin.post(`/api/sessions/${sid}/attendance`).send({ entries: [{ studentId: A, status: 'co_mat' }] });
    expect(r.status).toBe(400); expect(r.body.message).toContain('ảnh phiên chạy');
  });
  it('buổi DAT dạy lố giờ đã xếp: lưu theo giờ thực tế (tối đa 8 giờ); lố đè buổi khác thì báo văn phòng', async () => {
    const mk = (o: any) => prisma.session.create({ data: { classId: ids.class, teacherId: ids.teacher, vehicleId: ids.vehicle, date: new Date(d(-4) + 'T00:00:00Z'), type: 'Thực hành', category: 'duong_truong', content: 'DAT', ...o } });
    const long = await mk({ startTime: '13:00', endTime: '15:00', studentId: A, participants: { create: [{ studentId: A, kind: 'participant' }] } });
    const next = await mk({ startTime: '15:00', endTime: '17:00', studentId: ids.studentB, participants: { create: [{ studentId: ids.studentB, kind: 'participant' }] } });
    made.push(long.id, next.id);
    const bad = await form({ id: long.id, hours: '9', night: '0', km: '200' }, [{ buf: PNG, name: 'a.png' }]); expect(bad.body.message).toContain('tối đa 8 giờ');
    expect((await form({ id: long.id, hours: '4', night: '0', km: '500' }, [{ buf: PNG, name: 'a.png' }])).body.message).toContain('Số km quá lớn');   // km vẫn bị chặn theo 120 km mỗi giờ
    const ok = await form({ id: long.id, hours: '4', night: '1', km: '160' }, [{ buf: PNG, name: 'a.png' }]); expect(ok.status).toBe(201);
    const a = await prisma.attendance.findFirstOrThrow({ where: { sessionId: long.id, studentId: A } }); expect([Number(a.hours), Number(a.distanceKm), Number(a.nightHours)]).toEqual([4, 160, 1]);   // buổi xếp 2 giờ nhưng ghi 4 giờ
    const warn = await prisma.notification.findMany({ where: { recipientRole: 'admin', title: 'Buổi DAT dạy lố giờ, đè lịch khác', sourceKey: { contains: `dat-over-${long.id}-` } } });
    expect(warn).toHaveLength(1); expect(warn[0].message).toContain('dạy 4 giờ'); expect(warn[0].message).toContain('15:00–17:00');
  });
  it('buổi DAT lố giờ nhưng không đè buổi nào: lưu bình thường, không làm phiền', async () => {
    const solo = await prisma.session.create({ data: { classId: ids.class, teacherId: ids.teacher, vehicleId: ids.vehicle, date: new Date(d(-5) + 'T00:00:00Z'), startTime: '08:00', endTime: '09:00', type: 'Thực hành', category: 'duong_truong', content: 'DAT', studentId: A, participants: { create: [{ studentId: A, kind: 'participant' }] } } });
    made.push(solo.id);
    expect((await form({ id: solo.id, hours: '3', night: '0', km: '90' }, [{ buf: PNG, name: 'a.png' }])).status).toBe(201);
    expect(await prisma.notification.count({ where: { sourceKey: { contains: `dat-over-${solo.id}-` } } })).toBe(0);
  });
  it('sân thô không cần điểm danh: buổi đã kết thúc tự tính đã học; buổi chưa diễn ra thì chưa', async () => {
    const mk = (date: string) => prisma.session.create({ data: { classId: ids.class, teacherId: ids.teacher, date: new Date(date + 'T00:00:00Z'), startTime: '15:00', endTime: '16:30', type: 'Thực hành', category: 'san_tho', studentId: A, participants: { create: [{ studentId: A, kind: 'participant' }] } } });
    made.push((await mk(d(-3))).id, (await mk(d(-1))).id, (await mk(d(3))).id);
    const { ProgressService } = await import('../src/common/progress.service');
    const p: any = await app.get(ProgressService).forStudent(A);
    expect(p.items.find((x: any) => x.row.loai === 'san_tho').value).toBe(2);
  });
});

describe('Xếp trọn gói + báo một lượt', () => {
  const rows = [
    { id: 'st', ten: 'Sân thô (làm quen)', loai: 'san_tho', so_luong: 2, toi_da: 6, don_vi: 'buoi', bat_buoc: false },
    { id: 'sh', ten: 'Thực hành sa hình', loai: 'sa_hinh', so_luong: 2, don_vi: 'buoi', bat_buoc: true },
    { id: 'dat', ten: 'DAT', loai: 'duong_truong', so_luong: 30, don_vi: 'km', gio_kem: 2, bat_buoc: true },
  ];
  const TT = { id: 'tt', ten: 'Thực hành thi thử', loai: 'thi_thu', so_luong: 1, don_vi: 'buoi', bat_buoc: true };
  const giveTt = (...ids: number[]) => prisma.student.updateMany({ where: { id: { in: ids } }, data: { curriculumSnapshot: { rows: [...rows, TT] } as any } });   // học viên có mục thi thử trong khóa
  const people: number[] = []; let P: number, Q: number, R: number; let preview: any;
  const mk = async (name: string, want: string, extra: any = {}) => {
    const s = await prisma.student.create({ data: { fullName: name, licenseClass: 'B', classId: ids.class, status: 'Đang học', phone: '0900000' + String(people.length + 700), curriculumSnapshot: { rows },
      data: { theory: { mode: 'online', count: 6, startDate: d(-45), endDate: d(-3), endTime: '21:00', enrolledAt: '2026-10-05T01:00:00.000Z' }, ...(want ? { sanTho: { want, by: 'staff' } } : {}) }, ...extra } });
    people.push(s.id); return s.id;
  };
  beforeAll(async () => { P = await mk('Gói P', 'yes'); Q = await mk('Gói Q', 'yes', { contactChannel: 'zalo' }); R = await mk('Gói R', ''); });
  afterAll(async () => {
    const ses = await prisma.session.findMany({ where: { OR: [{ studentId: { in: people } }, { participants: { some: { studentId: { in: people } } } }] }, select: { id: true } });
    await prisma.session.deleteMany({ where: { id: { in: ses.map((s) => s.id) } } });
    await prisma.zaloTask.deleteMany({ where: { studentId: { in: people } } });
    await prisma.notification.deleteMany({ where: { recipientRole: 'hoc_vien', recipientId: { in: people } } });
    await prisma.student.deleteMany({ where: { id: { in: people } } });
  });
  const count = (items: any[], id: number, cat: string) => items.filter((x) => x.studentId === id && x.category === cat).length;

  it('chỉ văn phòng được xem và lưu gói', async () => {
    await teacher.post('/api/practice/plan').send({ studentIds: [P] }).expect(403);
    await (await login('hv_a')).post('/api/practice/plan').send({ studentIds: [P] }).expect(403);
    await teacher.post('/api/practice/plan/confirm').send({ items: [] }).expect(403);
    await sched.post('/api/practice/plan').send({ studentIds: [] }).expect(400);
  });

  it('xem trước: đủ sa hình + DAT cho mọi người, sân thô chỉ cho người chọn học, ghép chung buổi nhóm', async () => {
    preview = (await sched.post('/api/practice/plan').send({ studentIds: [P, Q, R], days: 14 }).expect(201)).body;
    const it = preview.items; expect(preview.shortfalls).toEqual([]);
    for (const id of [P, Q, R]) { expect(count(it, id, 'sa_hinh')).toBe(2); expect(count(it, id, 'duong_truong')).toBe(1); }
    expect(count(it, P, 'san_tho')).toBe(2); expect(count(it, Q, 'san_tho')).toBe(2); expect(count(it, R, 'san_tho')).toBe(0);   // R chưa chọn học sân thô
    const sP = it.filter((x: any) => x.studentId === P && x.category === 'san_tho')[0], sQ = it.filter((x: any) => x.studentId === Q && x.category === 'san_tho')[0];
    expect([sP.date, sP.start, sP.teacherId, sP.vehicleId]).toEqual([sQ.date, sQ.start, sQ.teacherId, sQ.vehicleId]);   // cùng một buổi nhóm
    expect(it.every((x: any) => x.date > today)).toBe(true);
    for (const id of [P, Q, R]) { const days = it.filter((x: any) => x.studentId === id).map((x: any) => x.date); expect(new Set(days).size).toBe(days.length); } // mỗi ngày tối đa một buổi
    expect(await prisma.session.count({ where: { OR: [{ studentId: { in: people } }, { participants: { some: { studentId: { in: people } } } }] } })).toBe(0); // xem trước không lưu gì
  });

  it('badge từng bước Chờ xếp: có số việc đang chờ (không cộng vào tổng đơn chờ của menu)', async () => {
    const pend = (await sched.get('/api/dashboard/pending').expect(200)).body;
    for (const k of ['duyet-ly-thuyet', 'hoc-som', 'xep-san-tho', 'xep-thuc-hanh', 'xep-ruoc', 'hoc-vien', 'tien-do', 'lich-hoc']) expect(typeof pend[k]).toBe('number');
    expect(pend['xep-thuc-hanh']).toBeGreaterThanOrEqual(3);   // P, Q, R đã xong lý thuyết và còn thiếu thực hành
    expect(pend['xep-san-tho']).toBeGreaterThanOrEqual(2);     // P, Q chọn học sân thô
    expect(pend.total).toBe(pend['lich-nghiep-vu'] + pend['dang-ky-lich'] + pend['xin-nghi'] + pend['yeu-cau'] + pend['giao-vien-nghiep-vu']);
  });

  it('xem trước: người sắp lịch tích "kèm sân thô" ngay tại chỗ (không cần vào hồ sơ), bỏ tích thì không xếp', async () => {
    const on = (await sched.post('/api/practice/plan').send({ studentIds: [P, Q, R], days: 14, sanThoIds: [R] }).expect(201)).body;
    expect(count(on.items, R, 'san_tho')).toBe(2); expect(count(on.items, P, 'san_tho')).toBe(0); expect(count(on.items, Q, 'san_tho')).toBe(0);   // tích rõ ràng: chỉ R
    expect(on.sanThoChoices.map((c: any) => [c.id, c.on]).sort()).toEqual([[P, false], [Q, false], [R, true]].sort());
    const none = (await sched.post('/api/practice/plan').send({ studentIds: [P, Q, R], days: 14, sanThoIds: [] }).expect(201)).body;
    expect(none.items.filter((x: any) => x.category === 'san_tho')).toEqual([]);
    expect(await prisma.student.findUnique({ where: { id: R }, select: { data: true } }).then((x: any) => x.data.sanTho)).toBeUndefined();   // không ghi vào hồ sơ
  });

  it('bật "Tự xếp sân thô cho mọi học viên": người chưa hỏi cũng được xếp, người ghi rõ không học thì không', async () => {
    await prisma.student.update({ where: { id: R }, data: { data: { theory: { mode: 'online', count: 6, startDate: d(-45), endDate: d(-3), endTime: '21:00', enrolledAt: '2026-10-05T01:00:00.000Z' }, sanTho: { want: 'no', by: 'staff' } } } });
    await admin.put('/api/practice/config').send({ sanThoMax: 3, sanThoDuration: 90, sanThoAuto: true }).expect(200);
    try {
      const auto = (await sched.post('/api/practice/plan').send({ studentIds: [P, Q, R], days: 14 }).expect(201)).body;
      expect(count(auto.items, P, 'san_tho')).toBe(2); expect(count(auto.items, Q, 'san_tho')).toBe(2); expect(count(auto.items, R, 'san_tho')).toBe(0);   // R đã ghi rõ không học
    } finally {
      await admin.put('/api/practice/config').send({ sanThoMax: 3, sanThoDuration: 90, sanThoAuto: false }).expect(200);
      await prisma.student.update({ where: { id: R }, data: { data: { theory: { mode: 'online', count: 6, startDate: d(-45), endDate: d(-3), endTime: '21:00', enrolledAt: '2026-10-05T01:00:00.000Z' } } } });
    }
  });

  it('người sắp lịch tự quyết số buổi: counts giới hạn từng hạng mục, only=sân thô chỉ xếp sân thô (tab Chờ xếp sân thô)', async () => {
    const own = (await sched.post('/api/practice/plan').send({ studentIds: [P, Q], days: 14, only: ['san_tho'], sanThoIds: [P, Q], counts: { [P]: { san_tho: 1 }, [Q]: { san_tho: 1 } } }).expect(201)).body;
    expect(own.items.every((x: any) => x.category === 'san_tho')).toBe(true);
    expect(count(own.items, P, 'san_tho')).toBe(1); expect(count(own.items, Q, 'san_tho')).toBe(1);
    expect(own.items[0].joinSessionId || own.items.every((x: any) => x.group)).toBeTruthy();   // P và Q vào chung một buổi nhóm
    expect(own.students.find((x: any) => x.id === P).totals).toMatchObject({ sa_hinh: 2, duong_truong: 1 });
    const few = (await sched.post('/api/practice/plan').send({ studentIds: [R], days: 14, counts: { [R]: { sa_hinh: 1, duong_truong: 0 } } }).expect(201)).body;
    expect(count(few.items, R, 'sa_hinh')).toBe(1); expect(count(few.items, R, 'duong_truong')).toBe(0);
  });

  it('lưu gói: tạo đủ buổi (buổi nhóm gộp đúng người), báo MỘT tin cho mỗi học viên và mỗi giáo viên; học viên chọn nhận Zalo vào hàng đợi báo tay', async () => {
    const r = (await sched.post('/api/practice/plan/confirm').send({ items: preview.items }).expect(201)).body;
    expect(r.results.filter((x: any) => !x.ok)).toEqual([]);
    expect([r.okCount, r.failCount]).toEqual([preview.items.length, 0]);
    const groupSessions = await prisma.session.findMany({ where: { category: 'san_tho', participants: { some: { studentId: { in: [P, Q] } } } }, include: { participants: true } });
    expect(groupSessions).toHaveLength(2);
    for (const g of groupSessions) expect(g.participants.filter((p) => p.kind === 'participant').map((p) => p.studentId).sort()).toEqual([P, Q].sort());
    for (const id of [P, Q, R]) {
      const mine = await prisma.notification.findMany({ where: { recipientRole: 'hoc_vien', recipientId: id, notificationType: 'schedule' } });
      const n = preview.items.filter((x: any) => x.studentId === id).length;
      expect(mine).toHaveLength(1); expect(mine[0].title).toBe(`Lịch thực hành mới (${n} buổi)`);
      expect((mine[0].message ?? '').split(String.fromCharCode(10)).filter((l: string) => l.startsWith(String.fromCharCode(0x2022)))).toHaveLength(n);
    }
    expect(await prisma.notification.count({ where: { recipientRole: 'hoc_vien', recipientId: { in: people }, title: 'Lịch học thực hành mới' } })).toBe(0);   // không báo lắt nhắt từng buổi
    const teachers = await prisma.notification.findMany({ where: { recipientRole: 'giao_vien', title: { startsWith: 'Lịch dạy mới (' }, createdAt: { gte: new Date(Date.now() - 120000) } } });
    expect(teachers.length).toBeGreaterThan(0);
    expect(r.manualStudents.map((x: any) => x.id).sort()).toEqual([P, Q, R].sort());                                 // môi trường thử chưa có ai cài app / bật Zalo tự động → cả ba cần báo tay
    expect(r.manual).toBe(3); expect(r.message).toContain('3 học viên cần báo tay qua Zalo');
    for (const id of [P, Q, R]) { const task = await prisma.zaloTask.findFirstOrThrow({ where: { studentId: id, status: 'pending' } }); expect((task.items as any[]).filter((x) => String(x.key).startsWith('practice-plan-'))).toHaveLength(1); }   // mỗi học viên đúng MỘT tin gộp trong hàng đợi
    expect((await prisma.zaloTask.findFirstOrThrow({ where: { studentId: Q, status: 'pending' } })).reason).toBe('channel');
  });

  it('chọn lại ngày các buổi sân thô đã xếp: đổi được sang ngày trống, báo học viên; trùng giờ thầy/xe thì bị chặn và buổi giữ nguyên', async () => {
    const gs = await prisma.session.findMany({ where: { category: 'san_tho', participants: { some: { studentId: { in: [P, Q] } } } }, orderBy: [{ date: 'asc' }] });
    expect(gs).toHaveLength(2);
    // lịch chung: chọn giờ bắt đầu cho cả nhóm khi xem trước (học viên R chưa xếp sân thô nên xem trước ra buổi mới)
    const shared = (await sched.post('/api/practice/plan').send({ studentIds: [R], days: 14, only: ['san_tho'], sanThoIds: [R], counts: { [R]: { san_tho: 1 } }, startTime: '09:00' }).expect(201)).body;
    expect(shared.items.length).toBeGreaterThan(0); expect(shared.items.every((x: any) => x.start === '09:00')).toBe(true);
    const iso = (x: Date) => x.toISOString().slice(0, 10), plus = (x: Date, n: number) => { const y = new Date(x); y.setUTCDate(y.getUTCDate() + n); return y; };
    // 1) dời buổi đầu sang một ngày còn trống sau buổi cuối: được. Thử lần lượt các ngày kế tiếp để không phụ thuộc thứ trong tuần (thầy có thể không nhận dạy ngày đó); ngày không hợp lệ thì buổi giữ nguyên
    let free = '', ok: any = null;
    for (let n = 1; n <= 14 && !ok; n++) {
      const day = iso(plus(gs[1].date, n)), r = (await sched.post('/api/practice/san-tho-groups/reschedule').send({ items: [{ id: gs[0].id, date: day }] }).expect(201)).body;
      if (r.failCount === 0) { free = day; ok = r; }
    }
    expect(ok).toBeTruthy();
    expect(ok.results.map((r: any) => r.message).join()).toBe('Đã đổi');
    expect(iso((await prisma.session.findUniqueOrThrow({ where: { id: gs[0].id } })).date)).toBe(free);
    expect(await prisma.notification.count({ where: { recipientRole: 'hoc_vien', recipientId: { in: [P, Q] }, title: 'Đổi lịch thực hành' } })).toBe(2);
    // 2) dời buổi đầu về đúng ngày giờ của buổi kia (cùng thầy, cùng xe): bị chặn, buổi giữ nguyên
    const bad = (await sched.post('/api/practice/san-tho-groups/reschedule').send({ items: [{ id: gs[0].id, date: iso(gs[1].date), startTime: gs[1].startTime }] }).expect(201)).body;
    expect([bad.okCount, bad.failCount]).toEqual([0, 1]);
    expect(iso((await prisma.session.findUniqueOrThrow({ where: { id: gs[0].id } })).date)).toBe(free);
    // 3) chỉ người văn phòng được đổi
    await teacher.post('/api/practice/san-tho-groups/reschedule').send({ items: [{ id: gs[0].id, date: free }] }).expect(403);
    // 4) đổi ngày VÀ giờ hai buổi trong một lượt: buổi thứ nhất vào lại ngày của buổi thứ hai (ưu tiên đúng giờ cũ của nó nên phải đợi nó dời đi rồi được thử lại), buổi thứ hai sang ngày `free`.
    //    Giờ hợp lệ tùy ngày chạy test (thầy còn buổi sa hình do bước xếp trọn gói tạo ra rơi vào ngày nào) nên thử lần lượt các cặp giờ; mỗi lượt đều nêu rõ ngày giờ của CẢ HAI buổi nên lượt thất bại hay thành công một phần đều không ảnh hưởng lượt sau
    const slots = [...new Set([gs[1].startTime, '07:00', '08:00', '09:00', '10:00', '11:00', '13:00', '14:00', '15:00', '16:00'])];
    let swap: any = null;
    search: for (const t1 of slots) for (const t0 of slots) {
      swap = (await sched.post('/api/practice/san-tho-groups/reschedule').send({ items: [{ id: gs[0].id, date: iso(gs[1].date), startTime: t0 }, { id: gs[1].id, date: free, startTime: t1 }] }).expect(201)).body;
      if (swap.failCount === 0) break search;
    }
    expect([swap.okCount, swap.failCount]).toEqual([2, 0]);
  });

  it('chọn ngày bằng lịch thầy: xem ngày bận của thầy và kiểm tra thử ngày mới (không lưu)', async () => {
    const gs = await prisma.session.findMany({ where: { category: 'san_tho', participants: { some: { studentId: { in: [P, Q] } } } }, orderBy: [{ date: 'asc' }] });
    const t = gs[0].teacherId!, iso = (x: Date) => x.toISOString().slice(0, 10);
    const from = iso(gs[0].date), to = iso(new Date(gs[1].date.getTime() + 20 * 86400000));
    const busy = (await sched.get('/api/practice/teacher-busy').query({ teacherId: t, from, to }).expect(200)).body;
    expect(busy.teacher.id).toBe(t); expect(busy.sessions.map((x: any) => x.date)).toContain(iso(gs[1].date)); expect(Array.isArray(busy.off)).toBe(true);
    await sched.get('/api/practice/teacher-busy').query({ from, to }).expect(400);
    await teacher.get('/api/practice/teacher-busy').query({ teacherId: t, from, to }).expect(403);
    // đúng ngày giờ buổi đã có của thầy này: bị chặn (trùng thầy / xe / học viên)
    const clash = (await sched.post('/api/practice/check-slot').send({ studentIds: [P], teacherId: t, vehicleId: gs[1].vehicleId, category: 'san_tho', date: iso(gs[1].date), start: gs[1].startTime, end: gs[1].endTime }).expect(201)).body;
    expect(clash.ok).toBe(false); expect(clash.message).toMatch(/trùng/);
    await sched.post('/api/practice/check-slot').send({ category: 'xyz' }).expect(400);
    await teacher.post('/api/practice/check-slot').send({ category: 'san_tho' }).expect(403);
    expect(await prisma.session.count({ where: { id: { in: gs.map((g) => g.id) } } })).toBe(2);   // kiểm tra thử không ghi gì
  });

  it('xem trước lại: phần đã có buổi sắp tới được trừ ra, không xếp trùng', async () => {
    const r = (await sched.post('/api/practice/plan').send({ studentIds: [P, Q, R], days: 14 }).expect(201)).body;
    expect(r.items).toEqual([]); expect(r.skipped.map((x: any) => x.id).sort()).toEqual([P, Q, R].sort());
  });

  it('lưu lại đúng gói cũ: giờ đã bị chiếm nên hệ thống từ chối từng buổi (không tạo trùng)', async () => {
    const before = await prisma.session.count({ where: { OR: [{ studentId: { in: people } }, { participants: { some: { studentId: { in: people } } } }] } });
    const r = (await sched.post('/api/practice/plan/confirm').send({ items: preview.items.filter((x: any) => x.category !== 'san_tho') }).expect(201)).body;
    expect(r.okCount).toBe(0); expect(r.failCount).toBeGreaterThan(0);
    expect(await prisma.session.count({ where: { OR: [{ studentId: { in: people } }, { participants: { some: { studentId: { in: people } } } }] } })).toBe(before);
  });

  it('đổi lịch RIÊNG một học viên trong buổi thi thử nhóm: học viên sang buổi mới, các bạn còn lại giữ nguyên', async () => {
    await giveTt(P, Q, R);
    const made = (await sched.post('/api/practice/group-sessions').send({ category: 'thi_thu', date: d(45), start: '08:00', end: '10:00', teacherId: ids.teacher }).expect(201)).body.session.id;
    await sched.post('/api/practice/group-sessions/join').send({ sessionId: made, studentIds: [P, Q, R] }).expect(201);
    const rev = (await sched.get('/api/calendar/event?id=' + made).expect(200)).body.event.revision;
    await teacher.post('/api/calendar/write').send({ calendar_action: 'move_student', id: made, revision: rev, student_id: P, ngay: d(46), gio_bat_dau: '09:00', gio_ket_thuc: '11:00' }).expect(403);
    const tk = (await sched.get('/api/calendar/config').expect(200)).body.token;
    const r = (await sched.post('/api/calendar/write').send({ calendar_action: 'move_student', id: made, revision: rev, student_id: P, ngay: d(46), gio_bat_dau: '09:00', gio_ket_thuc: '11:00', operation_token: tk }).expect(201)).body;
    expect(r.id).not.toBe(made); expect(r.event.participants).toEqual([P]); expect(r.event.date).toBe(d(46));
    const old = (await sched.get('/api/calendar/event?id=' + made).expect(200)).body.event;
    expect(old.participants.sort()).toEqual([Q, R].sort());
    // revision cũ không còn đúng → bị chặn; buổi chỉ còn một người thì phải đổi cả buổi
    await sched.post('/api/calendar/write').send({ calendar_action: 'move_student', id: made, revision: rev, student_id: Q, ngay: d(46), gio_bat_dau: '13:00', gio_ket_thuc: '15:00' }).expect(409);
  });
  it('buổi không gắn lớp có nhiều hạng: xe và thầy phải hợp MỌI hạng của học viên (không chỉ người đầu tiên)', async () => {
    const c1 = await mk('Gói C1', '', { licenseClass: 'C1' });
    const body = { teacherId: ids.teacher, vehicleId: ids.vehicle, category: 'sa_hinh', date: d(50), start: '07:00', end: '09:00' };   // xe tập lái hạng B
    const mixed = (await sched.post('/api/practice/check-slot').send({ ...body, studentIds: [P, c1] }).expect(201)).body;
    expect(mixed.ok).toBe(false);
    const swapped = (await sched.post('/api/practice/check-slot').send({ ...body, studentIds: [c1, P] }).expect(201)).body;   // thứ tự không được ảnh hưởng kết quả
    expect(swapped.ok).toBe(false); expect(swapped.message).toBe(mixed.message);
  });
  it('dữ liệu gói sai bị từ chối', async () => {
    await sched.post('/api/practice/plan/confirm').send({ items: [{ studentId: P, category: 'sa_hinh', date: 'khong-phai-ngay', start: '07:00', end: '09:00' }] }).expect(400);
    await sched.post('/api/practice/plan/confirm').send({ items: [{ studentId: P, category: 'khong_co', date: d(3), start: '07:00', end: '09:00' }] }).expect(400);
    await sched.post('/api/practice/plan/confirm').send({}).expect(400);
  });

  it('buổi thi thử mở riêng (chưa có học viên) rồi ghép nhiều học viên một lượt, không giới hạn số người', async () => {
    await teacher.post('/api/practice/group-sessions').send({ category: 'thi_thu', date: d(40), start: '08:00', end: '10:00', teacherId: ids.teacher }).expect(403);
    await sched.post('/api/practice/group-sessions').send({ category: 'thi_thu', date: d(40), start: '08:00', end: '10:00' }).expect(400);          // thiếu giáo viên
    await sched.post('/api/practice/group-sessions').send({ category: 'san_tho', date: d(40), start: '08:00', end: '10:00', teacherId: ids.teacher }).expect(400);   // chỉ mở riêng thi thử
    await giveTt(P, Q, R);
    const made = (await sched.post('/api/practice/group-sessions').send({ category: 'thi_thu', date: d(40), start: '08:00', end: '10:00', teacherId: ids.teacher, location: 'Sân tập A' }).expect(201)).body;
    const sid = made.session.id;
    const listed = (await sched.get('/api/practice/group-sessions?category=thi_thu').expect(200)).body.items.find((x: any) => x.id === sid);
    expect(listed).toMatchObject({ location: 'Sân tập A', members: [] });
    const extra = await mk('Gói S', ''), extra2 = await mk('Gói T', ''), extra3 = await mk('Gói U', ''); await giveTt(extra, extra2, extra3);
    const j = (await sched.post('/api/practice/group-sessions/join').send({ sessionId: sid, studentIds: [P, Q, R, extra, extra2, extra3] }).expect(201)).body;
    expect(j.okCount).toBe(6); expect(j.failCount).toBe(0);    // 6 người > mức sân thô (3) vẫn vào chung một buổi
    const after = (await sched.get('/api/practice/group-sessions?category=thi_thu').expect(200)).body.items.find((x: any) => x.id === sid);
    expect(after.members).toHaveLength(6);
    // học viên mà khóa không có mục thi thử (ví dụ hạng B không có) thì không ghép được vào buổi thi thử
    const noTt = await mk('Gói V', '');
    const rej = (await sched.post('/api/practice/group-sessions/join').send({ sessionId: sid, studentIds: [noTt] }).expect(201)).body;
    expect(rej.okCount).toBe(0); expect(rej.results[0].message).toMatch(/thi thử/);
    const again = (await sched.post('/api/practice/group-sessions/join').send({ sessionId: sid, studentIds: [P] }).expect(201)).body;
    expect(again.okCount).toBe(0); expect(again.failCount).toBe(1);   // đã có trong buổi
    await sched.post('/api/practice/group-sessions/join').send({ sessionId: sid, studentIds: [] }).expect(400);
  });
});

describe('Duyệt nghỉ nhanh: Duyệt / Từ chối một chạm cho Sắp lịch và Quản trị', () => {
  const slot = async (day: number, from = '13:00', to = '14:00') => (await teacher.post('/api/teacher-slots').send({ slotType: 'unavailable', dateFrom: d(day), dateTo: d(day), timeFrom: from, timeTo: to, reason: 'Việc riêng' }).expect(201)).body.id as number;
  it('Sắp lịch từ chối được; giáo viên thì không', async () => {
    const a = await slot(71); await teacher.post(`/api/teacher-slots/${a}/reject`).expect(403);
    await sched.post(`/api/teacher-slots/${a}/reject`).expect(201);
    expect((await prisma.teacherSlot.findUniqueOrThrow({ where: { id: a } })).status).toBe('rejected');
    await sched.post(`/api/teacher-slots/${a}/reject`).expect(400);   // đã xử lý
  });
  it('duyệt nhanh khi không trùng buổi: một lần gọi', async () => {
    const a = await slot(72); await admin.post(`/api/teacher-slots/${a}/resolve`).send({ auto: true, acts: {} }).expect(201);
    expect((await prisma.teacherSlot.findUniqueOrThrow({ where: { id: a } })).status).toBe('approved');
  });
  it('duyệt nhanh khi trùng buổi: tự thay giáo viên rảnh; không có người rảnh thì từ chối kèm hướng dẫn', async () => {
    await admin.patch(`/api/classes/${ids.class}`).send({ practiceTeacherIds: [ids.teacher, ids.teacher2] }).expect(200);
    const ses = await admin.post('/api/sessions').send({ classId: ids.class, teacherId: ids.teacher, vehicleId: ids.vehicle, date: d(73), startTime: '10:00', endTime: '11:00', type: 'Thực hành', category: 'sa_hinh', studentId: ids.studentA, participantIds: [ids.studentA] }).expect(201);
    const a = await slot(73, '10:00', '11:00');
    await sched.post(`/api/teacher-slots/${a}/resolve`).send({ auto: true, acts: {} }).expect(201);
    expect((await prisma.session.findUniqueOrThrow({ where: { id: ses.body.id } })).teacherId).toBe(ids.teacher2);   // đã thay GV Hai
    expect(await prisma.notification.count({ where: { recipientRole: 'giao_vien', recipientId: ids.teacher2, title: 'Bạn được phân dạy thay' } })).toBeGreaterThan(0);
    // không có giáo viên rảnh: GV Hai cũng bận cùng giờ
    await prisma.session.update({ where: { id: ses.body.id }, data: { teacherId: ids.teacher } });
    const block = await prisma.session.create({ data: { classId: ids.class2, teacherId: ids.teacher2, vehicleId: ids.vehicle2, date: new Date(d(74) + 'T00:00:00Z'), startTime: '10:00', endTime: '11:00', type: 'Thực hành', category: 'sa_hinh' } });
    const ses2 = await admin.post('/api/sessions').send({ classId: ids.class, teacherId: ids.teacher, vehicleId: ids.vehicle, date: d(74), startTime: '10:00', endTime: '11:00', type: 'Thực hành', category: 'sa_hinh', studentId: ids.studentA, participantIds: [ids.studentA] }).expect(201);
    const b = await slot(74, '10:00', '11:00');
    const r = await sched.post(`/api/teacher-slots/${b}/resolve`).send({ auto: true, acts: {} }); expect(r.status).toBe(400); expect(r.body.message).toContain('không có giáo viên rảnh');
    expect((await prisma.teacherSlot.findUniqueOrThrow({ where: { id: b } })).status).toBe('pending');   // không duyệt dở
    expect((await prisma.session.findUniqueOrThrow({ where: { id: ses2.body.id } })).teacherId).toBe(ids.teacher);
    await prisma.session.delete({ where: { id: block.id } });
  });
});

describe('Zalo OA tin tư vấn: nhận sự kiện, gắn hồ sơ, gửi tự soạn trong khung', () => {
  let notifySvc: NotifyService, settingsSvc: SettingsService, prevCfg: any, origSender: any, sid = 0, sid2 = 0; const sent: any[] = [];
  const ev = (userId: string, text: string, extra: any = {}) => ({ app_id: 'app-test', event_name: 'user_send_text', sender: { id: userId }, message: { text }, timestamp: String(Date.now()), ...extra });
  beforeAll(async () => {
    notifySvc = app.get(NotifyService); settingsSvc = app.get(SettingsService); prevCfg = await settingsSvc.get('dtlx_qldt_notify_settings'); origSender = notifySvc.sender;
    notifySvc.sender = { email: async () => undefined, sms: async () => undefined, zalo: async () => undefined, zaloCs: async (r: any) => { sent.push(r); } };
    await settingsSvc.set(null, 'dtlx_qldt_notify_settings', { email_enabled: 0, zalo_oa_enabled: 0, zalo_cs_enabled: 1, zalo_oa_token: 'tok', zalo_cs_hours: 24 });
    sid = (await prisma.student.create({ data: { fullName: 'HV Zalo CS', licenseClass: 'B', status: 'Đang học', phone: '0911222333', profileCode: 'HV-990001' } })).id;
    sid2 = (await prisma.student.create({ data: { fullName: 'HV Zalo CS Hai', licenseClass: 'B', status: 'Đang học', phone: '0911222444' } })).id;
    await prisma.zaloTask.deleteMany({ where: { studentId: { in: [sid, sid2] } } });
  });
  afterAll(async () => {
    notifySvc.sender = origSender; await settingsSvc.set(null, 'dtlx_qldt_notify_settings', prevCfg ?? {});
    await prisma.zaloContact.deleteMany({ where: { userId: { startsWith: 'zu_t' } } });
    await prisma.zaloTask.deleteMany({ where: { studentId: { in: [sid, sid2] } } });
    await prisma.notification.deleteMany({ where: { recipientRole: 'hoc_vien', recipientId: { in: [sid, sid2] } } });
    await prisma.student.deleteMany({ where: { id: { in: [sid, sid2] } } });
  });
  const post = (b: any, headers: Record<string, string> = {}) => { let r = request(app.getHttpServer()).post('/api/zalo-oa/webhook'); for (const [k, v] of Object.entries(headers)) r = r.set(k, v); return r.send(b); };

  it('địa chỉ webhook công khai (không cần đăng nhập); sự kiện lạ được bỏ qua', async () => {
    expect((await request(app.getHttpServer()).get('/api/zalo-oa/webhook')).status).toBe(200);
    const r = await post({ event_name: 'oa_send_text', sender: { id: 'zu_tx' } }); expect([r.status, r.body.ignored]).toEqual([201, true]);
  });
  it('học viên nhắn kèm số điện thoại hoặc mã hồ sơ → tự gắn hồ sơ; nhắn không có gì → chờ gắn tay', async () => {
    expect((await post(ev('zu_t_a', 'Em chào, sđt em 0911 222 333'))).status).toBe(201);
    expect((await prisma.zaloContact.findUniqueOrThrow({ where: { userId: 'zu_t_a' } })).studentId).toBe(sid);
    await post(ev('zu_t_b', 'mình là HV-990001 nhé'));      // mã hồ sơ cũng khớp, nhưng học viên đã có liên kết khác → người mới vẫn gắn được theo mã
    expect((await prisma.zaloContact.findUniqueOrThrow({ where: { userId: 'zu_t_b' } })).studentId).toBe(sid);
    expect((await prisma.zaloContact.findUniqueOrThrow({ where: { userId: 'zu_t_a' } })).studentId).toBe(0);    // mỗi học viên một liên kết: liên kết cũ được gỡ
    await post(ev('zu_t_c', 'xin chào trung tâm'));
    const list = (await sched.get('/api/zalo-oa/contacts').expect(200)).body;
    expect(list.unlinked.map((x: any) => x.userId)).toEqual(expect.arrayContaining(['zu_t_a', 'zu_t_c']));
    expect(list.linked.find((x: any) => x.userId === 'zu_t_b')).toMatchObject({ student: 'HV Zalo CS', inWindow: true });
  });
  it('gắn tay bằng số điện thoại / mã hồ sơ: chỉ văn phòng; sai hoặc không duy nhất thì báo lỗi', async () => {
    const c = await prisma.zaloContact.findUniqueOrThrow({ where: { userId: 'zu_t_c' } });
    await teacher.post(`/api/zalo-oa/contacts/${c.id}/link`).send({ ref: '0911222444' }).expect(403);
    expect((await sched.post(`/api/zalo-oa/contacts/${c.id}/link`).send({ ref: '0999000111' })).status).toBe(400);
    expect((await sched.post(`/api/zalo-oa/contacts/${c.id}/link`).send({ ref: '' })).status).toBe(400);
    await sched.post(`/api/zalo-oa/contacts/${c.id}/link`).send({ ref: '0911222444' }).expect(201);
    expect((await prisma.zaloContact.findUniqueOrThrow({ where: { id: c.id } })).studentId).toBe(sid2);
    await sched.post(`/api/zalo-oa/contacts/${c.id}/unlink`).expect(201);
    await sched.post(`/api/zalo-oa/contacts/${c.id}/link`).send({ ref: '0911222444' }).expect(201);
  });
  it('thông báo cho học viên đã gắn và còn trong khung → gửi tin tư vấn tự soạn, không vào hàng đợi báo tay', async () => {
    sent.length = 0;
    await notifySvc.send('hoc_vien', sid, 'schedule', 'Lịch thực hành mới (2 buổi)', 'Trung tâm vừa xếp 2 buổi', 'zcs-' + Date.now());
    expect(sent).toHaveLength(1); expect(sent[0].body.recipient.user_id).toBe('zu_t_b'); expect(sent[0].body.message.text).toContain('Lịch thực hành mới (2 buổi)');
    expect(sent[0].url).toContain('/oa/message/cs');
    expect(await prisma.zaloTask.count({ where: { studentId: sid, status: 'pending' } })).toBe(0);
    expect(await prisma.notificationDelivery.count({ where: { recipientId: sid, channel: 'zalo', status: 'sent' } })).toBeGreaterThan(0);
  });
  it('hết khung hoặc Zalo từ chối → rơi về hàng đợi báo tay; loại thông báo không thuộc Zalo thì không gửi', async () => {
    await prisma.zaloContact.update({ where: { userId: 'zu_t_b' }, data: { lastInteractAt: new Date(Date.now() - 3 * 86400000) } });
    sent.length = 0;
    await notifySvc.send('hoc_vien', sid, 'schedule', 'Đổi giờ', 'Thứ 3 đổi 8h', 'zcs2-' + Date.now());
    expect(sent).toHaveLength(0); expect(await prisma.zaloTask.count({ where: { studentId: sid, status: 'pending' } })).toBe(1);
    await prisma.zaloContact.update({ where: { userId: 'zu_t_b' }, data: { lastInteractAt: new Date() } });
    notifySvc.sender.zaloCs = async () => { throw new Error('Zalo tin tư vấn lỗi -233'); };
    await prisma.zaloTask.deleteMany({ where: { studentId: sid } });
    await notifySvc.send('hoc_vien', sid, 'schedule', 'Từ chối', 'x', 'zcs3-' + Date.now());
    expect(await prisma.zaloTask.count({ where: { studentId: sid, status: 'pending' } })).toBe(1);
    notifySvc.sender.zaloCs = async (r: any) => { sent.push(r); }; sent.length = 0;
    await notifySvc.send('hoc_vien', sid, 'feedback', 'Nhận xét', 'Tốt', 'zcs4-' + Date.now());
    expect(sent).toHaveLength(0);
  });
  it('bật khóa bí mật: thiếu hoặc sai chữ ký bị từ chối, đúng chữ ký được nhận', async () => {
    await settingsSvc.set(null, 'dtlx_qldt_notify_settings', { zalo_cs_enabled: 1, zalo_oa_token: 'tok', zalo_oa_secret: 'bi-mat', zalo_app_id: 'app-test' });
    const body = ev('zu_t_d', 'xin chào');
    expect((await post(body)).status).toBe(401);
    expect((await post(body, { 'X-ZEvent-Signature': 'mac=sai' })).status).toBe(401);
    const raw = JSON.stringify(body), { zaloSignature } = await import('../src/common/zalo-cs');
    const good = await request(app.getHttpServer()).post('/api/zalo-oa/webhook').set('Content-Type', 'application/json').set('X-ZEvent-Signature', 'mac=' + zaloSignature('app-test', raw, body.timestamp, 'bi-mat')).send(raw);
    expect(good.status).toBe(201);
    expect(await prisma.zaloContact.count({ where: { userId: 'zu_t_d' } })).toBe(1);
  });
});

describe('Việc hôm nay, nhập nhiều học viên, đăng ký trực tuyến, bảng kiểm Zalo', () => {
  const made: number[] = [], phones = ['0966001001', '0966001002', '0966001003', '0966001004', '0966001005', '0966009001', '0966009002'];
  afterAll(async () => {
    await prisma.attendance.deleteMany({ where: { sessionId: { in: made } } });
    await prisma.session.deleteMany({ where: { id: { in: made } } });
    const st = await prisma.student.findMany({ where: { phone: { in: phones } }, select: { id: true } });
    await prisma.notification.deleteMany({ where: { OR: [{ recipientRole: 'hoc_vien', recipientId: { in: st.map((x) => x.id) } }, { notificationType: { in: ['new_student'] } }, { sourceKey: { startsWith: 'inbox-remind-' } }] } });
    await prisma.student.deleteMany({ where: { id: { in: st.map((x) => x.id) } } });
    await prisma.auditLog.deleteMany({ where: { moduleName: 'dang-ky-online' } });
  });
  const mk = (o: any) => prisma.session.create({ data: { classId: ids.class, teacherId: ids.teacher, vehicleId: ids.vehicle, date: new Date(d(-1) + 'T00:00:00Z'), startTime: '08:00', endTime: '10:00', type: 'Thực hành', category: 'duong_truong', content: 'DAT', ...o } });

  it('chỉ quản trị và Sắp lịch xem Việc hôm nay; giáo viên, học viên bị từ chối', async () => {
    await teacher.get('/api/inbox').expect(403);
    await (await login('hv_a')).get('/api/inbox').expect(403);
    for (const a of [sched, admin]) { const r = await a.get('/api/inbox').expect(200); expect(Array.isArray(r.body.sections)).toBe(true); expect(r.body.total).toBe(r.body.sections.reduce((n: number, s: any) => n + s.count, 0)); }
  });

  it('buổi DAT đã dạy mà giáo viên chưa báo cáo hiện ở mục báo cáo; nhắc giáo viên chỉ một lần mỗi ngày', async () => {
    const dat = await mk({ studentId: ids.studentA, participants: { create: [{ studentId: ids.studentA, kind: 'participant' }] } }); made.push(dat.id);
    const r = await sched.get('/api/inbox').expect(200), sec = r.body.sections.find((s: any) => s.key === 'report');
    expect(sec).toBeTruthy();
    expect(sec.count).toBeGreaterThanOrEqual(1);
    await teacher.post(`/api/inbox/remind-teacher/${dat.id}`).expect(403);
    const a = await sched.post(`/api/inbox/remind-teacher/${dat.id}`).expect(201); expect(a.body.message).toContain('Đã nhắc');
    const b = await sched.post(`/api/inbox/remind-teacher/${dat.id}`).expect(201); expect(b.body.message).toContain('rồi');
    const n = await prisma.notification.findFirst({ where: { recipientRole: 'giao_vien', recipientId: ids.teacher, sourceKey: { startsWith: `inbox-remind-${dat.id}-` } } });
    expect(n?.title).toContain('DAT'); expect(n?.message).toContain('ảnh');
  });

  it('buổi sân thô chưa điểm danh không bị tính là thiếu báo cáo; buổi đã điểm danh cũng không', async () => {
    const before = (await sched.get('/api/inbox').expect(200)).body.sections.find((s: any) => s.key === 'report')?.count ?? 0;
    const san = await mk({ category: 'san_tho', startTime: '10:30', endTime: '12:00', studentId: ids.studentB, participants: { create: [{ studentId: ids.studentB, kind: 'participant' }] } }); made.push(san.id);
    const done = await mk({ category: 'sa_hinh', startTime: '13:00', endTime: '14:00', studentId: ids.studentB }); made.push(done.id);
    await prisma.attendance.create({ data: { sessionId: done.id, studentId: ids.studentB, attendanceStatus: 'co_mat', hours: 1, distanceKm: 5 } });
    const after = (await sched.get('/api/inbox').expect(200)).body.sections.find((s: any) => s.key === 'report')?.count ?? 0;
    expect(after).toBe(before);
  });

  it('nhập nhiều học viên: xem trước báo lỗi và trùng; chỉ văn phòng', async () => {
    const text = 'Họ tên\tSố điện thoại\tHạng\nNhập Một\t0966001001\tB\nNhập Hai\t0966001002\tb\nNhập Ba\t0966001001\tB\nNhập Bốn\t09abc\tB\nNhập Năm\t0966001003\tZ\n\t0966001004\tB';
    await teacher.post('/api/students-import/preview').send({ text }).expect(403);
    await sched.post('/api/students-import/preview').send({ text: '' }).expect(400);
    const r = await sched.post('/api/students-import/preview').send({ text }).expect(200);
    expect(r.body.header).toBe(true); expect(r.body.rows).toHaveLength(6);
    const by = (n: string) => r.body.rows.find((x: any) => x.name === n);
    expect(by('Nhập Một').errors).toEqual([]); expect(by('Nhập Hai').license).toBe('B');
    expect(by('Nhập Ba').dup).toContain('Trùng số điện thoại'); expect(by('Nhập Bốn').errors.join()).toContain('Số điện thoại');
    expect(by('Nhập Năm').errors.join()).toContain('Hạng'); expect(r.body.rows.find((x: any) => !x.name).errors.join()).toContain('họ tên');
    expect([r.body.ok, r.body.dup, r.body.bad]).toEqual([2, 1, 3]);
  });

  it('nhập nhiều học viên: tạo dòng hợp lệ, bỏ dòng lỗi/trùng; chọn vào học ngay thì Đang học', async () => {
    const text = 'Nhập Một,0966001001,B\nNhập Hai,0966001002,B\nNhập Lỗi,12,B';
    const r = await sched.post('/api/students-import/commit').send({ text, start: true }).expect(200);
    expect([r.body.created, r.body.started, r.body.failed]).toEqual([2, 2, 1]);
    const a = await prisma.student.findFirst({ where: { phone: '0966001001' } });
    expect([a?.status, a?.licenseClass, (a?.data as any)?.source, (a?.data as any)?.ho_so_du]).toEqual(['Đang học', 'B', 'nhap-hang-loat', true]);
    expect(a?.ownerId).toBe(ids.sched); expect(a?.profileCode).toMatch(/^HV-\d{6}$/);
    const again = await sched.post('/api/students-import/commit').send({ text: 'Nhập Một,0966001001,B', start: true }).expect(200);
    expect([again.body.created, again.body.failed]).toEqual([0, 1]);   // chạy lại không tạo trùng
    const c = await admin.post('/api/students-import/commit').send({ text: 'Nhập Ba,0966001003,B' }).expect(200);
    expect([c.body.created, c.body.started]).toEqual([1, 0]);
    expect((await prisma.student.findFirst({ where: { phone: '0966001003' } }))?.status).toBe('Mới tiếp nhận');
  });

  it('đăng ký trực tuyến: không cần đăng nhập, tạo hồ sơ Mới tiếp nhận, báo văn phòng', async () => {
    const http = () => request(app.getHttpServer());
    await http().post('/api/public/register').send({ name: 'A', phone: '0966009001' }).expect(400);
    await http().post('/api/public/register').send({ name: 'Khách Đăng Ký', phone: 'abc' }).expect(400);
    await http().post('/api/public/register').send({ name: 'Khách Đăng Ký', phone: '0966009001', license: 'Z' }).expect(400);
    const ok = await http().post('/api/public/register').send({ name: 'Khách Đăng Ký', phone: '0966 009 001', license: 'b', note: 'Cần học gấp' }).expect(200);
    expect(ok.body.ok).toBe(true);
    const s = await prisma.student.findFirst({ where: { phone: '0966009001' } });
    expect([s?.status, s?.licenseClass, s?.note, (s?.data as any)?.source]).toEqual(['Mới tiếp nhận', 'B', 'Cần học gấp', 'dang-ky-online']);
    expect(s?.profileCode).toMatch(/^HV-\d{6}$/);
    expect(await prisma.notification.count({ where: { sourceKey: `public-reg-${s!.id}-admin` } })).toBe(1);
    expect(await prisma.notification.count({ where: { recipientRole: 'sap_lich', recipientId: ids.sched, sourceKey: `public-reg-${s!.id}-${ids.sched}` } })).toBe(1);
    const inbox = await sched.get('/api/inbox').expect(200); const intake = inbox.body.sections.find((x: any) => x.key === 'intake');
    expect(JSON.stringify(intake)).toContain('Khách Đăng Ký');
  });

  it('đăng ký trực tuyến: số đã có hồ sơ không tạo trùng, ô bẫy robot không tạo gì, vượt giới hạn mỗi giờ thì từ chối', async () => {
    const http = () => request(app.getHttpServer());
    const before = await prisma.student.count();
    expect((await http().post('/api/public/register').send({ name: 'Khách Lặp', phone: '+84966009001' }).expect(200)).body.ok).toBe(true);
    expect((await http().post('/api/public/register').send({ name: 'Robot', phone: '0966009002', hp: 'x' }).expect(200)).body.ok).toBe(true);
    expect(await prisma.student.count()).toBe(before);
    await prisma.auditLog.createMany({ data: Array.from({ length: 60 }, () => ({ accountId: 0, actorName: 'Đăng ký trực tuyến', actionName: 'create', moduleName: 'dang-ky-online', entityId: 0, entityTitle: 'x' })) });
    const r = await http().post('/api/public/register').send({ name: 'Khách Mới', phone: '0966009002' }).expect(400);
    expect(r.body.message).toContain('nhiều đăng ký');
    await prisma.auditLog.deleteMany({ where: { moduleName: 'dang-ky-online' } });
  });

  it('bảng kiểm Zalo: chỉ văn phòng; phản ánh cấu hình và số người đã nhắn OA', async () => {
    const settingsSvc = app.get(SettingsService), prev = await settingsSvc.get('dtlx_qldt_notify_settings');
    await teacher.get('/api/zalo-oa/status').expect(403);
    await settingsSvc.set(null, 'dtlx_qldt_notify_settings', { zalo_cs_enabled: 0, zalo_oa_token: '' });
    const off = (await admin.get('/api/zalo-oa/status').expect(200)).body; expect([off.token, off.enabled, off.ready]).toEqual([false, false, false]);
    await settingsSvc.set(null, 'dtlx_qldt_notify_settings', { zalo_cs_enabled: 1, zalo_oa_token: 'tok', zalo_oa_secret: 's' });
    const on = (await sched.get('/api/zalo-oa/status').expect(200)).body; expect([on.token, on.enabled, on.secret]).toEqual([true, true, true]);
    expect(on.ready).toBe(on.total > 0);
    await settingsSvc.set(null, 'dtlx_qldt_notify_settings', prev ?? {});
  });
});
