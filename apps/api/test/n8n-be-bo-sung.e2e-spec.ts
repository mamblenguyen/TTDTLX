import { TEST_DB } from './test-db'; // phải import đầu tiên: đổi DATABASE_URL sang database _test
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.config';
import { hashPassword } from '../src/auth/auth.service';
import { addDays, dateToDb, nowVN } from '../src/common/time';

/** Yêu cầu BE 22/12 (R1, R6, R7, R8, R9, R12, R13): việc mới mặc định TẮT, bật từng loại, hồ sơ thử, link thực hành, bằng về. */
const PW = 'Mat-khau-test-1', KEY = 'khoa-thu-nghiem-n8n-123456';
const prisma = new PrismaClient();
let app: INestApplication, admin: ReturnType<typeof request.agent>;
const ids: Record<string, number> = {};
async function truncateAll() {
  const [{ db }] = await prisma.$queryRaw<{ db: string }[]>`SELECT DATABASE() AS db`;
  if (!/_test$/.test(db) || db !== TEST_DB) throw new Error(`Từ chối xóa dữ liệu: database hiện tại là "${db}".`);
  const tables = await prisma.$queryRaw<{ t: string }[]>`SELECT TABLE_NAME AS t FROM information_schema.tables WHERE table_schema = DATABASE() AND TABLE_NAME <> '_prisma_migrations'`;
  await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 0');
    try { for (const { t } of tables) await tx.$executeRawUnsafe(`TRUNCATE TABLE \`${t}\``); } finally { await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 1'); }
  }, { timeout: 60000, maxWait: 30000 });
}
const n8n = () => request(app.getHttpServer());
const get = (path: string) => n8n().get(path).set('x-schedule-key', KEY);
const jobs = async (ngay?: string) => (await get(`/api/n8n/viec-can-nhan${ngay ? `?ngay=${ngay}` : ''}`).expect(200)).body as { viec: any[] };
const mine = (b: { viec: any[] }, id: number, loai?: string) => b.viec.filter((v) => v.hv_id === id.toString(36) && (!loai || v.loai === loai));
const setBat = (loaiBat: Record<string, boolean>) => admin.put('/api/n8n-rules').send({ loaiBat }).expect(200);
const link = async (id: number, cat: string) => (await get(`/api/n8n/link-thuc-hanh?hv_id=${id.toString(36)}&cat=${cat}`).expect(200)).body;

beforeAll(async () => {
  process.env.WEB_ORIGIN = 'http://localhost:3000';
  await truncateAll();
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = configureApp(mod.createNestApplication());
  await app.init(); await app.listen(0);
  const st = await prisma.staff.create({ data: { fullName: 'Quản trị', role: 'admin', superAdmin: true } });
  await prisma.account.create({ data: { username: 'admin', passwordHash: hashPassword(PW), role: 'admin', entityId: st.id } });
  admin = request.agent(app.getHttpServer());
  await admin.post('/api/auth/login').send({ username: 'admin', password: PW }).expect(200);
  await admin.put('/api/n8n-hook/key').send({ key: KEY }).expect(200);
  ids.course = (await prisma.course.create({ data: { title: 'B (test R)', licenseClass: 'B', curriculum: [
    { id: 'lt', ten: 'Lý thuyết', loai: 'ly_thuyet_online', so_luong: 120, don_vi: 'gio', bat_buoc: true },
    { id: 'st', ten: 'Sân thô', loai: 'san_tho', so_luong: 2, don_vi: 'buoi', bat_buoc: true },
    { id: 'dat', ten: 'DAT', loai: 'duong_truong', so_luong: 4, don_vi: 'gio', bat_buoc: true },
  ] as any } })).id;
  const mk = async (fullName: string, extra: Record<string, any> = {}) => (await prisma.student.create({ data: { fullName, status: 'Đang học', licenseClass: 'B', courseId: ids.course, ...extra } })).id;
  ids.chua = await mk('HV Chưa Có Lịch LT', { phone: '0955000001' });
  ids.xong = await mk('HV Xong Lý Thuyết', { phone: '0955000002', data: { theory: { endDate: addDays(nowVN().date, -3), startDate: addDays(nowVN().date, -40) } } });
  ids.bs = await mk('HV Chờ Bổ Sung', { phone: '0955000003', status: 'Chờ bổ sung' });
  ids.bang = await mk('HV Bằng Về', { phone: '0955000004', status: 'Đã thi đạt' });

});
afterAll(async () => { await app?.close(); await prisma.$disconnect(); });

const daGui = (body: any) => n8n().post('/api/n8n/da-gui').set('x-schedule-key', KEY).send(body);
let rq = 0; const rid = () => `req-bt-${Date.now()}-${++rq}`;

const post = (path: string, body: any) => n8n().post(path).set('x-schedule-key', KEY).send(body);

describe('BE3: POST /api/n8n/zalo-id', () => {
  it('ghi Zalo ID cho học viên theo SĐT hoặc hv_id; API 1 trả zalo_id; idempotent; không cướp; quan_tam=false thì ngừng trả', async () => {
    await setBat({ bo_sung_ho_so: true });
    expect(mine(await jobs(), ids.bs, 'bo_sung_ho_so')[0].zalo_id).toBe('');
    const body = { request_id: rid(), sdt: '+84 955 000 003', zalo_id: '4203173465690424111' };
    expect((await post('/api/n8n/zalo-id', body).expect(200)).body).toEqual({ ok: true, hv_id: ids.bs.toString(36), quan_tam_oa: true });
    expect((await post('/api/n8n/zalo-id', body).expect(200)).body.ok).toBe(true);   // cùng request_id
    expect(mine(await jobs(), ids.bs, 'bo_sung_ho_so')[0].zalo_id).toBe('4203173465690424111');
    const c = await prisma.zaloContact.findUnique({ where: { userId: '4203173465690424111' } });
    expect(c).toMatchObject({ studentId: ids.bs, following: true }); expect(c!.lastInteractAt).not.toBeNull();
    // người khác không giành Zalo ID đã gắn
    expect((await post('/api/n8n/zalo-id', { request_id: rid(), hv_id: ids.chua.toString(36), zalo_id: '4203173465690424111' }).expect(409)).body.code).toBe('zalo_id_da_gan');
    // dữ liệu sai
    expect((await post('/api/n8n/zalo-id', { request_id: rid(), sdt: '0955000003', zalo_id: 'abc' }).expect(400)).body.code).toBe('du_lieu_sai');
    expect((await post('/api/n8n/zalo-id', { request_id: rid(), zalo_id: '12345678' }).expect(400)).body.code).toBe('du_lieu_sai');
    expect((await post('/api/n8n/zalo-id', { request_id: rid(), sdt: '0999999999', zalo_id: '12345678' }).expect(404)).body.code).toBe('khong_thay_hoc_vien');
    expect((await post('/api/n8n/zalo-id', { request_id: rid(), sdt: '0955000003', zalo_id: '12345678', quan_tam: 'co' }).expect(400)).body.code).toBe('du_lieu_sai');
    expect((await n8n().post('/api/n8n/zalo-id').send({ request_id: rid(), sdt: '0955000003', zalo_id: '12345678' }).expect(401)).body.code).toBe('sai_khoa');
    // bỏ quan tâm OA: API 1 không trả zalo_id nữa
    await post('/api/n8n/zalo-id', { request_id: rid(), sdt: '0955000003', zalo_id: '4203173465690424111', quan_tam: false }).expect(200);
    expect(mine(await jobs(), ids.bs, 'bo_sung_ho_so')[0].zalo_id).toBe('');
    await setBat({ bo_sung_ho_so: false });
  });
  it('nhiều hồ sơ cùng SĐT: 409 kèm danh sách hv_id; gửi hv_id thì ghi được', async () => {
    const a = await prisma.student.create({ data: { fullName: 'HV Chung Số A', status: 'Đang học', licenseClass: 'B', phone: '0955111222' } }), b = await prisma.student.create({ data: { fullName: 'HV Chung Số B', status: 'Đang học', licenseClass: 'B', phone: '0955111222' } });
    const r = (await post('/api/n8n/zalo-id', { request_id: rid(), sdt: '0955111222', zalo_id: '4203173465690424222' }).expect(409)).body;
    expect(r.code).toBe('nhieu_hoc_vien'); expect(r.message).toContain(a.id.toString(36)); expect(r.message).toContain(b.id.toString(36));
    expect((await post('/api/n8n/zalo-id', { request_id: rid(), hv_id: b.id.toString(36), zalo_id: '4203173465690424222' }).expect(200)).body.hv_id).toBe(b.id.toString(36));
  });
});

describe('BE4 + BE7: hoc_san_tho và xem trước ngày đầu', () => {
  it('xem trước đếm việc theo loại như khi môi trường thử đã tắt (không gửi, không ghi); đang thử thì API 1 vẫn lọc', async () => {
    await setBat({ moi_sa_hinh: true, bo_sung_ho_so: true });
    await admin.put('/api/test-env').send({ enabled: true, hoSo: ids.chua.toString(36), chanPush: false }).expect(200);
    const real = (await get('/api/n8n/viec-can-nhan').expect(200)).body;
    expect(real.viec.every((v: any) => v.hv_id === ids.chua.toString(36))).toBe(true);
    const before = await prisma.n8nJob.count();
    const pv = (await admin.get('/api/n8n-tinh-trang/xem-truoc').expect(200)).body;
    expect(await prisma.n8nJob.count()).toBe(before);
    expect(pv.che_do_thu_dang_bat).toBe(true); expect(pv.tong_viec).toBeGreaterThan(real.viec.length);
    const bs = pv.loai.find((l: any) => l.ma === 'bo_sung_ho_so'); expect(bs.so_viec).toBeGreaterThanOrEqual(1); expect(bs.kenh_gui).toBe('chi_oa'); expect(bs.uoc_tinh_zbs_toi_da).toBe(0);
    await admin.put('/api/n8n-rules').send({ kenhGui: { bo_sung_ho_so: 'oa_zbs' }, giaZbsLoai: { moi_ly_thuyet: 500 } }).expect(200);
    expect((await admin.get('/api/n8n-tinh-trang/xem-truoc').expect(200)).body.loai.find((l: any) => l.ma === 'bo_sung_ho_so').uoc_tinh_zbs_toi_da).toBe(0);   // loại không có mẫu ZBS thì không tính tiền
    await admin.put('/api/n8n-rules').send({ kenhGui: { bo_sung_ho_so: 'chi_oa' } }).expect(200);
    await admin.put('/api/test-env').send({ enabled: false, hoSo: '', chanPush: false }).expect(200);
    await n8n().get('/api/n8n-tinh-trang/xem-truoc').expect(401);
    await setBat({ moi_sa_hinh: false, bo_sung_ho_so: false });
  });
});

describe('BE8: cảnh báo khi hồ sơ thử đặt buổi thật', () => {
  it('xếp buổi cho hồ sơ thử thì thông báo có cảnh báo; học viên thường thì không', async () => {
    const t1 = await prisma.staff.create({ data: { fullName: 'Thầy Thử', role: 'giao_vien', teacherType: 'Cả hai', specialty: 'B' } });
    const veh = await prisma.vehicle.create({ data: { plateNumber: '65A-777.77', licenseClass: 'B' } });
    const a = await prisma.student.create({ data: { fullName: 'HV Thật Đặt Buổi', status: 'Đang học', licenseClass: 'B', phone: '0955333444', data: { theory: { endDate: addDays(nowVN().date, -3), startDate: addDays(nowVN().date, -40) } } } });
    const t = await prisma.student.create({ data: { fullName: 'HV Thử Đặt Buổi', status: 'Đang học', licenseClass: 'B', phone: '0955333555', data: { hoSoThu: true, theory: { endDate: addDays(nowVN().date, -3), startDate: addDays(nowVN().date, -40) } } } });
    const day = addDays(nowVN().date, 6);
    const go = (id: number, start: string, end: string) => admin.post('/api/practice/schedule').send({ studentId: id, category: 'san_tho', date: day, start, end, teacherId: t1.id, vehicleId: veh.id });
    const r1 = (await go(a.id, '07:30', '09:00').expect(201)).body; expect(r1.message).not.toContain('HỒ SƠ THỬ');
    const r2 = (await go(t.id, '13:00', '14:30').expect(201)).body; expect(r2.message).toContain('HỒ SƠ THỬ');
  });
});

describe('BE4: học viên không học sân thô', () => {
  it('hoi_treo_gio của học viên không học sân thô có hoc_san_tho = false và ngay_ly_thuyet_dau', async () => {
    const course = (await prisma.course.create({ data: { title: 'B nâng hạng (không sân thô)', licenseClass: 'B', curriculum: [{ id: 'lt', ten: 'Lý thuyết', loai: 'ly_thuyet_online', so_luong: 120, don_vi: 'gio', bat_buoc: true }] as any } })).id;
    const start = addDays(nowVN().date, -40);
    const s = await prisma.student.create({ data: { fullName: 'HV Không Sân Thô', status: 'Đang học', licenseClass: 'B', courseId: course, phone: '0955666777', data: { theory: { startDate: start, endDate: addDays(start, 10) }, sanTho: { want: 'no' } } } });
    const j = mine(await jobs(), s.id, 'hoi_treo_gio');
    expect(j).toHaveLength(1); expect(j[0].du_lieu).toMatchObject({ hoc_san_tho: false });
  });
});

describe('BE9: du_dieu_kien_thi', () => {
  it('chỉ báo khi đủ điều kiện thi; một lần; bo_qua = xong; công tắc tắt thì không trả', async () => {
    const course = (await prisma.course.create({ data: { title: 'B (đủ điều kiện thi)', licenseClass: 'B', curriculum: [{ id: 'lt', ten: 'Lý thuyết', loai: 'ly_thuyet_online', so_luong: 1, don_vi: 'gio', bat_buoc: true }] } as any })).id;
    const klass = await prisma.class.create({ data: { name: 'Lớp thi thử', courseId: course } as any });
    const ok = await prisma.student.create({ data: { fullName: 'HV Đủ Điều Kiện Thi', status: 'Chờ thi', licenseClass: 'B', courseId: course, classId: klass.id, phone: '0955888001', cccd: '079300009999', onlineHours: 5, data: { giay_to_du: { on: true, at: new Date().toISOString(), by: 1 } } } });
    const no = await prisma.student.create({ data: { fullName: 'HV Chưa Đủ Thi', status: 'Chờ thi', licenseClass: 'B', courseId: course, classId: klass.id, phone: '0955888002' } });
    const er = (await admin.get(`/api/students/${ok.id}/detail`).expect(200)).body.examReadiness;
    expect(er.ready).toBe(true);
    expect((await admin.get(`/api/students/${no.id}/detail`).expect(200)).body.examReadiness.ready).toBe(false);
    expect(mine(await jobs(), ok.id, 'du_dieu_kien_thi')).toHaveLength(0);   // loại đang tắt
    await setBat({ du_dieu_kien_thi: true });
    const j = mine(await jobs(), ok.id, 'du_dieu_kien_thi');
    expect(j).toHaveLength(1); expect(j[0]).toMatchObject({ ma_viec: `du_dieu_kien_thi:${ok.id.toString(36)}:1`, doi_tuong: 'hoc_vien', lan: 1, kenh_gui: 'chi_oa' });
    expect(mine(await jobs(), no.id, 'du_dieu_kien_thi')).toHaveLength(0);
    await daGui({ request_id: rid(), ma_viec: j[0].ma_viec, hv_id: j[0].hv_id, kenh: 'gui_tay', ok: true }).expect(200);
    expect(mine(await jobs(), ok.id, 'du_dieu_kien_thi')).toHaveLength(0);   // báo một lần
    await setBat({ du_dieu_kien_thi: false });
  });
});
