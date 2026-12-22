import { TEST_DB } from './test-db'; // phải import đầu tiên: đổi DATABASE_URL sang database _test
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.config';
import { hashPassword } from '../src/auth/auth.service';
import { addDays, dateToDb, nowVN } from '../src/common/time';
import { alertBucket } from '../src/common/progress-alert';
import { ProgressAlertService } from '../src/jobs/progress-alert.service';
import { JobsService } from '../src/jobs/jobs.service';
import { SettingsService } from '../src/common/settings.service';
import { DEFAULT_PROGRESS_ALERT } from '../src/common/notify-schedule';

const PW = 'Mat-khau-test-1';
const prisma = new PrismaClient();
let app: INestApplication, svc: ProgressAlertService, settings: SettingsService;
const ids: Record<string, number> = {};
const today = () => nowVN().date;
const CFG = { ...DEFAULT_PROGRESS_ALERT, enabled: true };
const row = (loai: string, so_luong: number, don_vi: string) => ({ id: loai, ten: loai === 'ly_thuyet_online' ? 'Lý thuyết online' : loai, loai, so_luong, don_vi, bat_buoc: true });

async function truncateAll() {
  const [{ db }] = await prisma.$queryRaw<{ db: string }[]>`SELECT DATABASE() AS db`;
  if (!/_test$/.test(db) || db !== TEST_DB) throw new Error(`Từ chối xóa dữ liệu: database hiện tại là "${db}".`);
  const tables = await prisma.$queryRaw<{ t: string }[]>`SELECT TABLE_NAME AS t FROM information_schema.tables WHERE table_schema = DATABASE() AND TABLE_NAME <> '_prisma_migrations'`;
  await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 0');
    try { for (const { t } of tables) await tx.$executeRawUnsafe(`TRUNCATE TABLE \`${t}\``); } finally { await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 1'); }
  }, { timeout: 60000, maxWait: 30000 });
}
const theorySession = async (studentId: number, date: string, kinds: ('guest' | 'confirmed')[] = ['guest']) => {
  const s = await prisma.session.create({ data: { classId: null, branchId: 0, teacherId: null, date: dateToDb(date), startTime: '19:00', endTime: '21:00', type: 'Lý thuyết', category: 'ly_thuyet', content: 'Lý thuyết online', data: { theory: true, mode: 'online' } } });
  for (const kind of kinds) await prisma.sessionParticipant.create({ data: { sessionId: s.id, studentId, kind } });
  return s;
};
const notes = (role: string, id?: number) => prisma.notification.findMany({ where: { recipientRole: role, ...(id === undefined ? {} : { recipientId: id }), sourceKey: { startsWith: role === 'hoc_vien' ? 'prog-hv-' : 'prog-nv-' } }, orderBy: { id: 'asc' } });
const resetState = () => settings.set(null, 'progress_alert_state', { entries: {} });
const clearNotes = () => prisma.notification.deleteMany({ where: { sourceKey: { startsWith: 'prog-' } } });

beforeAll(async () => {
  await truncateAll();
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = configureApp(mod.createNestApplication());
  await app.init(); await app.listen(0);
  svc = app.get(ProgressAlertService); settings = app.get(SettingsService);
  const adm = await prisma.staff.create({ data: { fullName: 'Quản trị', role: 'admin', superAdmin: true } });
  await prisma.account.create({ data: { username: 'admin', passwordHash: hashPassword(PW), role: 'admin', entityId: adm.id } });
  ids.owner = (await prisma.staff.create({ data: { fullName: 'Sắp lịch Test', role: 'sap_lich' } })).id;
  const T = today();
  const mk = async (name: string, extra: Record<string, any>) => (await prisma.student.create({ data: { fullName: name, status: 'Đang học', licenseClass: 'B', phone: '0900000000', ownerId: ids.owner, ...extra } })).id;
  const th = (start: number, end: number, extra: Record<string, any> = {}) => ({ theory: { mode: 'online', startDate: addDays(T, start), endDate: addDays(T, end), endTime: '21:00', count: 6, ...extra } });
  // A: được GHI vắng 2 buổi lý thuyết liên tiếp (còn 1 buổi sắp tới)
  ids.a = await mk('HV Vắng Test', { data: th(-10, 20), curriculumSnapshot: { rows: [] } });
  for (const d of [-8, -3]) { const s = await theorySession(ids.a, addDays(T, d)); await prisma.attendance.create({ data: { sessionId: s.id, studentId: ids.a, attendanceStatus: 'vang' } }); }
  await theorySession(ids.a, addDays(T, 10));
  // H: không bấm xác nhận và không có điểm danh (lý thuyết mặc định không điểm danh) → KHÔNG được coi là vắng
  ids.h = await mk('HV Không Xác Nhận Test', { data: th(-10, 20), curriculumSnapshot: { rows: [] } });
  await theorySession(ids.h, addDays(T, -8)); await theorySession(ids.h, addDays(T, -3)); await theorySession(ids.h, addDays(T, 10));
  // B: xong lý thuyết 10 ngày, chưa có lịch thực hành, còn thiếu DAT
  ids.b = await mk('HV Chờ Thực Hành Test', { data: th(-20, -10), curriculumSnapshot: { rows: [row('duong_truong', 10, 'gio')] } });
  // C: đúng tiến độ (vừa xác nhận học, có buổi sắp tới)
  ids.c = await mk('HV Đúng Tiến Độ Test', { data: th(-5, 25), curriculumSnapshot: { rows: [row('duong_truong', 10, 'gio')] } });
  await theorySession(ids.c, addDays(T, -3), ['guest', 'confirmed']); await theorySession(ids.c, addDays(T, 2));
  // D: treo giờ chậm (40 ngày, mới 10/120 giờ); không có chủ phụ trách
  ids.d = await mk('HV Treo Giờ Chậm Test', { ownerId: null, onlineHours: 10, data: th(-40, -5), curriculumSnapshot: { rows: [row('ly_thuyet_online', 120, 'gio')] } });
  // E: khóa học kết thúc sau 5 ngày mà còn thiếu sa hình
  const cls = await prisma.class.create({ data: { name: 'Lớp Cảnh Báo Test', endDate: dateToDb(addDays(T, 5)) } });
  ids.e = await mk('HV Sắp Hết Khóa Test', { classId: cls.id, classJoinedAt: dateToDb(addDays(T, -2)), data: {}, curriculumSnapshot: { rows: [row('sa_hinh', 4, 'buoi')] } });
  // F, G: nghỉ / bảo lưu: dù chậm cũng không báo
  ids.f = await mk('HV Nghỉ Test', { status: 'Nghỉ', data: th(-20, -10), curriculumSnapshot: { rows: [row('duong_truong', 10, 'gio')] } });
  ids.g = await mk('HV Bảo Lưu Test', { status: 'Bảo lưu', onlineHours: 0, data: th(-40, -5), curriculumSnapshot: { rows: [row('ly_thuyet_online', 120, 'gio')] } });
  await resetState(); await clearNotes();
});
afterAll(async () => { await app?.close(); await prisma.$disconnect(); });

describe('Cảnh báo học viên chậm tiến độ', () => {
  it('phát hiện đúng từng học viên và đúng vấn đề; học viên đúng tiến độ, đã nghỉ hoặc bảo lưu không bị báo', async () => {
    const list = await svc.collect(today(), CFG), by = new Map(list.map((x) => [x.id, x.issues.map((i) => i.kind)]));
    expect(by.get(ids.a)).toEqual(['ly_thuyet_vang']);
    expect(by.get(ids.b)).toEqual(expect.arrayContaining(['cho_thuc_hanh']));
    expect(by.get(ids.d)).toEqual(expect.arrayContaining(['treo_gio']));
    expect(by.get(ids.e)).toEqual(['sap_het_khoa']);
    for (const k of ['c', 'f', 'g', 'h']) expect(by.has(ids[k])).toBe(false);   // H: học theo lịch nhưng không bấm xác nhận, không bị coi là vắng
    expect(list.every((x) => x.name.endsWith('Test'))).toBe(true);
  });

  it('tắt thì không gửi gì (kể cả chạy tay toàn bộ việc nhắc); các việc cũ không bị ảnh hưởng', async () => {
    const jobs = app.get(JobsService), cfg = await jobs.scheduleConfig();
    expect(cfg.progressAlert.enabled).toBe(false);
    expect(await jobs.runJob('progressAlert', cfg)).toBe(0);
    const out = await jobs.runDaily(today());
    expect(out.progressAlert).toBe(0);
    expect(await prisma.notification.count({ where: { sourceKey: { startsWith: 'prog-' } } })).toBe(0);
  });

  it('bật: báo từng học viên một tin, báo người phụ trách một tin gộp, báo quản trị phần không có người phụ trách', async () => {
    const n = await svc.run(today(), CFG);
    const hv = await notes('hoc_vien');
    expect(hv.map((x) => x.recipientId).sort()).toEqual([ids.a, ids.b, ids.d, ids.e].sort());   // C, F, G không nhận
    expect(hv.every((x) => x.notificationType === 'schedule' && x.title === 'Nhắc tiến độ học')).toBe(true);
    expect(hv.find((x) => x.recipientId === ids.a)!.message).toMatch(/Vắng 2 buổi lý thuyết liên tiếp\./);
    expect(hv.find((x) => x.recipientId === ids.e)!.message).toContain('Bạn còn thiếu:\n- sa_hinh: còn 4 buổi');
    expect(hv.find((x) => x.recipientId === ids.b)!.message).toContain('Bạn còn thiếu:\n- duong_truong: còn 10 giờ');
    expect(hv.find((x) => x.recipientId === ids.a)!.message).not.toContain('Bạn còn thiếu');   // A đã đủ nội dung bắt buộc (chương trình rỗng)
    const own = await notes('sap_lich', ids.owner);
    expect(own).toHaveLength(1); expect(own[0].title).toBe('Học viên chậm tiến độ (3)'); expect(own[0].notificationType).toBe('progress_alert');
    for (const nme of ['HV Vắng Test', 'HV Chờ Thực Hành Test', 'HV Sắp Hết Khóa Test']) expect(own[0].message).toContain(nme);
    expect(own[0].message).toContain('HV Chờ Thực Hành Test: xong lý thuyết 10 ngày, chưa có lịch thực hành — còn thiếu: duong_truong: còn 10 giờ');
    expect(own[0].message).not.toContain('Treo Giờ');
    const adm = await notes('admin', 0);
    expect(adm).toHaveLength(1); expect(adm[0].title).toBe('Học viên chậm tiến độ (1)'); expect(adm[0].message).toContain('HV Treo Giờ Chậm Test'); expect(adm[0].message).not.toContain('Sắp Hết Khóa');
    expect(n).toBe(4 + 2);
  });

  it('chạy lại cùng ngày, hoặc ngày sau trong cùng đợt: không gửi lại; sang đợt mới mà vẫn chậm: báo lại', async () => {
    expect(await svc.run(today(), CFG)).toBe(0);
    const T = today(), b0 = alertBucket(T, 7);
    const same = [1, 2, 3, 4, 5, 6].map((i) => addDays(T, i)).find((d) => alertBucket(d, 7) === b0);
    if (same) expect(await svc.run(same, CFG)).toBe(0);
    const next = [1, 2, 3, 4, 5, 6, 7].map((i) => addDays(T, i)).find((d) => alertBucket(d, 7) !== b0)!;
    const n = await svc.run(next, CFG);
    expect(n).toBeGreaterThanOrEqual(3 + 1);   // A, B, D được báo lại (E có thể đã hết khóa) + tin gộp
    expect(await notes('hoc_vien', ids.a)).toHaveLength(2);
    expect(await notes('hoc_vien', ids.c)).toHaveLength(0);
  });

  it('học viên khắc phục xong thì hết khỏi danh sách; chậm lại trong cùng đợt không báo lại, nhưng thêm vấn đề mới thì báo ngay', async () => {
    await resetState(); await clearNotes();
    await svc.run(today(), CFG);
    // A đi học bù: buổi gần nhất được ghi có mặt → hết chuỗi vắng
    await prisma.attendance.updateMany({ where: { studentId: ids.a }, data: { attendanceStatus: 'co_mat' } });
    expect((await svc.collect(today(), CFG)).some((x) => x.id === ids.a)).toBe(false);
    expect(await svc.run(today(), CFG)).toBe(0);
    await prisma.attendance.updateMany({ where: { studentId: ids.a }, data: { attendanceStatus: 'vang' } });   // vắng lại trong cùng đợt → KHÔNG báo lại (cả học viên lẫn nhân viên)
    expect(await svc.run(today(), CFG)).toBe(0);
    expect(await notes('hoc_vien', ids.a)).toHaveLength(1);
    // thêm vấn đề mới cho B (hạ ngưỡng "lâu không học" xuống 3 ngày: B xong lý thuyết 10 ngày trước) → đổi nhóm vấn đề nên báo ngay
    expect(await svc.run(today(), { ...CFG, lauKhongHocDays: 3 })).toBeGreaterThanOrEqual(2);
    const bMsgs = await notes('hoc_vien', ids.b); expect(bMsgs).toHaveLength(2); expect(bMsgs[1].message).toMatch(/chưa có lịch thực hành[\s\S]*ngày chưa tham gia/);
    expect(await notes('hoc_vien', ids.h)).toHaveLength(0);
  });

  it('chỉ áp cho hồ sơ: chỉ các hồ sơ được liệt kê được kiểm tra và báo; để trống thì mọi học viên; mã không hợp lệ bị chặn', async () => {
    await resetState(); await clearNotes();
    const one = { ...CFG, chiHoSo: ids.b.toString(36) };
    expect((await svc.collect(today(), one)).map((x) => x.id)).toEqual([ids.b]);
    expect((await svc.preview(one)).items.map((x: any) => x.id)).toEqual([ids.b]);
    expect(await svc.run(today(), one)).toBe(2);   // một tin học viên + một tin gộp người phụ trách
    expect((await notes('hoc_vien')).map((x) => x.recipientId)).toEqual([ids.b]);
    expect(await notes('admin', 0)).toHaveLength(0);
    expect((await svc.collect(today(), { ...CFG, chiHoSo: `${ids.a.toString(36).toUpperCase()}, ${ids.f.toString(36)}` })).map((x) => x.id)).toEqual([ids.a]);   // F đã nghỉ vẫn không bị báo
    expect((await svc.collect(today(), { ...CFG, chiHoSo: 'zzzzzz' }))).toEqual([]);                                  // mã hợp lệ nhưng không có hồ sơ: không báo ai
    expect((await svc.collect(today(), CFG)).length).toBe(4);                                                         // để trống: mọi học viên
    const admin = request.agent(app.getHttpServer());
    await admin.post('/api/auth/login').send({ username: 'admin', password: PW }).expect(200);
    const cur = (await admin.get('/api/notify-schedule').expect(200)).body.config;
    const bad = await admin.put('/api/notify-schedule').send({ ...cur, progressAlert: { ...cur.progressAlert, chiHoSo: '!!! ???' } });
    expect(bad.status).toBe(400); expect(String(bad.body.message)).toContain('không có mã hợp lệ');
    const ok = await admin.put('/api/notify-schedule').send({ ...cur, progressAlert: { ...cur.progressAlert, chiHoSo: ` ${ids.b.toString(36).toUpperCase()} `, zaloNhom: 'Nhóm xếp lịch' } });
    expect(ok.status).toBe(200); expect(ok.body.config.progressAlert).toMatchObject({ chiHoSo: ids.b.toString(36), zaloNhom: 'Nhóm xếp lịch' });
    expect((await admin.get('/api/notify-schedule/progress-preview').expect(200)).body).toMatchObject({ total: 1, chiHoSo: ids.b.toString(36) });
    await admin.put('/api/notify-schedule').send({ ...cur }).expect(200);
  });

  it('gửi thử: ô trống bị khóa; có hồ sơ thì tạo ngay tin học viên và tin người phụ trách (bỏ qua tiêu chí), mỗi lần một mã, không đụng chống báo trùng, tôn trọng công tắc', async () => {
    await resetState(); await clearNotes();
    expect(() => svc.sendTest({ ...CFG, chiHoSo: '' })).rejects.toThrow('Chỉ áp cho hồ sơ');
    await expect(svc.sendTest({ ...CFG, chiHoSo: '!!!' })).rejects.toThrow();
    await expect(svc.sendTest({ ...CFG, chiHoSo: 'zzzzzz' })).rejects.toThrow('Không tìm thấy');
    await expect(svc.sendTest({ ...CFG, chiHoSo: [ids.a, ids.b, ids.c, ids.d].map((x) => x.toString(36)).join(',') })).rejects.toThrow('tối đa 3');
    const only = { ...CFG, chiHoSo: ids.c.toString(36) };   // C đúng tiến độ: vẫn gửi thử được vì bỏ qua tiêu chí
    const r1 = await svc.sendTest(only), r2 = await svc.sendTest(only);
    expect(r1).toMatchObject({ ok: true, hv_id: ids.c.toString(36) }); expect(r1.ma_nguon).toMatch(/^prog-test-/); expect(r2.ma_nguon).not.toBe(r1.ma_nguon);
    const hv = await prisma.notification.findMany({ where: { recipientRole: 'hoc_vien', sourceKey: { startsWith: 'prog-test-hv-' } }, orderBy: { id: 'asc' } });
    expect(hv).toHaveLength(2); expect(hv.every((x) => x.recipientId === ids.c && x.notificationType === 'schedule' && x.title === 'Nhắc tiến độ học')).toBe(true);
    expect(hv[0].message).toContain('(THỬ) kiểm tra luồng cảnh báo'); expect(hv[0].message).toContain('Bạn còn thiếu:\n- duong_truong: còn 10 giờ');
    const nv = await prisma.notification.findMany({ where: { recipientRole: 'sap_lich', recipientId: ids.owner, sourceKey: { startsWith: 'prog-test-nv-' } } });
    expect(nv).toHaveLength(2); expect(nv[0].title).toBe('Học viên chậm tiến độ (1)'); expect(nv[0].notificationType).toBe('progress_alert');
    expect(nv[0].message).toContain('HV Đúng Tiến Độ Test'); expect(nv[0].message).toContain('(THỬ) kiểm tra luồng cảnh báo'); expect(nv[0].message).toContain('còn thiếu: duong_truong: còn 10 giờ');
    expect(JSON.stringify(await settings.get('progress_alert_state', null))).toBe(JSON.stringify({ entries: {} }));   // không ghi trạng thái chống báo trùng
    // lần chạy thật cho A không bị ảnh hưởng bởi tin thử
    await svc.sendTest({ ...CFG, chiHoSo: ids.a.toString(36) });
    expect(await svc.run(today(), { ...CFG, chiHoSo: ids.a.toString(36) })).toBe(2);
    expect((await prisma.notification.findMany({ where: { recipientRole: 'hoc_vien', recipientId: ids.a } })).map((x) => (x.sourceKey ?? '').startsWith('prog-test-') ? 'thu' : 'that').sort()).toEqual(['that', 'thu']);
    // công tắc: tắt báo học viên thì chỉ tạo tin nhân viên; hồ sơ nghỉ thì bỏ qua học viên
    await clearNotes();
    const x = await svc.sendTest({ ...CFG, chiHoSo: ids.a.toString(36), baoHocVien: false });
    expect(x.ket_qua[0]).toMatchObject({ hoc_vien: 'tắt (không báo học viên)', nguoi_phu_trach: 'đã tạo' });
    expect(await prisma.notification.count({ where: { recipientRole: 'hoc_vien', sourceKey: { startsWith: 'prog-test-' } } })).toBe(0);
    const y = await svc.sendTest({ ...CFG, chiHoSo: ids.f.toString(36), baoNhanVien: false });
    expect(y.ket_qua[0].hoc_vien).toContain('bỏ qua'); expect(y.ket_qua[0].nguoi_phu_trach).toContain('tắt');
    // học viên không có người phụ trách: tin về quản trị
    const d = await svc.sendTest({ ...CFG, chiHoSo: ids.d.toString(36) });
    expect(d.ket_qua[0].nguoi_phu_trach).toBe('đã tạo (về quản trị)'); expect(await prisma.notification.count({ where: { recipientRole: 'admin', recipientId: 0, sourceKey: { startsWith: 'prog-test-nv-admin-' } } })).toBe(1);
  });

  it('API gửi thử: cần đăng nhập và quyền Cài đặt; ô trống trả 400; có ô thì trả {ok, hv_id, ma_nguon}', async () => {
    await clearNotes();
    const admin = request.agent(app.getHttpServer());
    await request(app.getHttpServer()).post('/api/notify-schedule/progress-test').expect(401);
    await admin.post('/api/auth/login').send({ username: 'admin', password: PW }).expect(200);
    const cur = (await admin.get('/api/notify-schedule').expect(200)).body.config;
    await admin.put('/api/notify-schedule').send({ ...cur, progressAlert: { ...cur.progressAlert, chiHoSo: '' } }).expect(200);
    const empty = await admin.post('/api/notify-schedule/progress-test');
    expect(empty.status).toBe(400); expect(String(empty.body.message)).toContain('Chỉ áp cho hồ sơ');
    await admin.put('/api/notify-schedule').send({ ...cur, progressAlert: { ...cur.progressAlert, chiHoSo: ids.a.toString(36) } }).expect(200);
    const ok = await admin.post('/api/notify-schedule/progress-test').expect(201);
    expect(ok.body).toMatchObject({ ok: true, hv_id: ids.a.toString(36) }); expect(ok.body.ma_nguon).toMatch(/^prog-test-/);
    expect(await prisma.notification.count({ where: { sourceKey: { startsWith: 'prog-test-' } } })).toBe(2);
    const stu = request.agent(app.getHttpServer());
    await prisma.account.create({ data: { username: 'hv_prog_test', passwordHash: hashPassword(PW), role: 'hoc_vien', entityId: ids.c } });
    await stu.post('/api/auth/login').send({ username: 'hv_prog_test', password: PW }).expect(200);
    await stu.post('/api/notify-schedule/progress-test').expect(403);
    await admin.put('/api/notify-schedule').send({ ...cur }).expect(200);
  });

  it('công tắc riêng: chỉ báo nhân viên / chỉ báo học viên', async () => {
    await resetState(); await clearNotes();
    expect(await svc.run(today(), { ...CFG, baoHocVien: false })).toBe(2);
    expect(await notes('hoc_vien')).toHaveLength(0); expect(await notes('sap_lich', ids.owner)).toHaveLength(1);
    await resetState(); await clearNotes();
    expect(await svc.run(today(), { ...CFG, baoNhanVien: false })).toBe(4);
    expect(await notes('hoc_vien')).toHaveLength(4); expect(await notes('sap_lich', ids.owner)).toHaveLength(0); expect(await notes('admin', 0)).toHaveLength(0);
    expect(await svc.run(today(), { ...CFG, baoHocVien: false, baoNhanVien: false })).toBe(0);
  });

  it('cài đặt và xem trước qua API: chỉ người có quyền Cài đặt; lưu không làm đổi các việc cũ; xem trước chỉ đọc', async () => {
    const admin = request.agent(app.getHttpServer());
    await request(app.getHttpServer()).get('/api/notify-schedule/progress-preview').expect(401);
    await admin.post('/api/auth/login').send({ username: 'admin', password: PW }).expect(200);
    const before = (await admin.get('/api/notify-schedule').expect(200)).body.config;
    expect(before.progressAlert.enabled).toBe(false);
    const saved = (await admin.put('/api/notify-schedule').send({ ...before, progressAlert: { ...before.progressAlert, enabled: true, lauKhongHocDays: 21 } }).expect(200)).body.config;
    expect(saved.progressAlert).toMatchObject({ enabled: true, lauKhongHocDays: 21, vangLienTiep: 2 });
    for (const k of ['classReminder', 'theoryApproval', 'practiceReady', 'debt', 'installment', 'expiry']) expect(saved[k]).toEqual(before[k]);
    await resetState(); await clearNotes();
    const pv = (await admin.get('/api/notify-schedule/progress-preview').expect(200)).body;
    expect(pv.total).toBe(4); expect(pv.items.some((x: any) => x.name === 'HV Không Xác Nhận Test')).toBe(false); expect(pv.items.every((x: any) => x.daBao === false)).toBe(true);
    expect(await prisma.notification.count({ where: { sourceKey: { startsWith: 'prog-' } } })).toBe(0);   // xem trước không gửi gì
    await svc.run(today(), { ...CFG, lauKhongHocDays: 21 });
    expect(((await admin.get('/api/notify-schedule/progress-preview').expect(200)).body.items as any[]).every((x) => x.daBao === true)).toBe(true);
    const stu = request.agent(app.getHttpServer());
    await prisma.account.create({ data: { username: 'hv_prog', passwordHash: hashPassword(PW), role: 'hoc_vien', entityId: ids.c } });
    await stu.post('/api/auth/login').send({ username: 'hv_prog', password: PW }).expect(200);
    await stu.get('/api/notify-schedule/progress-preview').expect(403);
    await admin.put('/api/notify-schedule').send({ ...before }).expect(200);   // trả về mặc định (tắt)
  });
});
