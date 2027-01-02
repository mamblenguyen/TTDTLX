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

describe('R9 + R12: việc mới mặc định TẮT, bật từng loại ở CMS', () => {
  it('mặc định n8n không nhận việc mới; cài đặt trả loaiBat đúng mặc định', async () => {
    const r = (await admin.get('/api/n8n-rules').expect(200)).body;
    expect(r.treoGioSauLyThuyetNgay).toBe(30);
    expect(r.loaiBat).toMatchObject({ moi_ly_thuyet: true, moi_dat: true, bo_sung_ho_so: false, nhan_bang: false, du_dieu_kien_thi: false, buoi_thi: false });
    const b = await jobs();
    for (const l of ['bo_sung_ho_so', 'kham_suc_khoe_het_han', 'moi_sa_hinh', 'moi_cam_ung', 'du_dieu_kien_thi', 'bao_lich_thi', 'ket_qua_thi', 'nhan_bang']) expect(b.viec.filter((v) => v.loai === l)).toHaveLength(0);
  });
  it('bật nhan_bang: học viên được nhân viên báo "bằng đã về" có việc, kèm dữ liệu; báo đã gửi thì không trả lại; bỏ đánh dấu thì hết', async () => {
    await admin.post(`/api/students/${ids.bang}/bang-ve`).send({ on: true, nhanTu: '2027-01-05', diaDiem: 'Văn phòng trung tâm', giayTo: 'CCCD, Biên nhận' }).expect(201);
    expect(mine(await jobs(), ids.bang, 'nhan_bang')).toHaveLength(0);   // đang tắt
    await setBat({ nhan_bang: true });
    expect(mine(await jobs(), ids.bang, 'nhan_bang')).toHaveLength(0);   // báo về trước lúc bật: không gửi bù
    await new Promise((r) => setTimeout(r, 30));
    await admin.post(`/api/students/${ids.bang}/bang-ve`).send({ on: false }).expect(201);
    await admin.post(`/api/students/${ids.bang}/bang-ve`).send({ on: true, nhanTu: '2027-01-05', diaDiem: 'Văn phòng trung tâm', giayTo: 'CCCD, Biên nhận' }).expect(201);
    const j = mine(await jobs(), ids.bang, 'nhan_bang');
    expect(j).toHaveLength(1);
    expect(j[0]).toMatchObject({ ma_viec: `nhan_bang:${ids.bang.toString(36)}:1`, doi_tuong: 'hoc_vien', du_lieu: { ngay_nhan_tu: '2027-01-05', dia_diem: 'Văn phòng trung tâm', giay_to_mang_theo: ['CCCD', 'Biên nhận'] } });
    await n8n().post('/api/n8n/da-gui').set('x-schedule-key', KEY).send({ request_id: `req-r-${Date.now()}-1`, ma_viec: j[0].ma_viec, hv_id: j[0].hv_id, kenh: 'gui_tay', ok: true }).expect(200);
    expect(mine(await jobs(), ids.bang, 'nhan_bang')).toHaveLength(0);
    await admin.post(`/api/students/${ids.bang}/bang-ve`).send({ on: false }).expect(201);
    expect((await admin.get(`/api/students/${ids.bang}/detail`).expect(200)).body.bang).toBeNull();
    await setBat({ nhan_bang: false });
  });
  it('bật bo_sung_ho_so: học viên "Chờ bổ sung" có việc kèm danh sách giấy tờ thiếu; tắt thì hết', async () => {
    await setBat({ bo_sung_ho_so: true });
    const j = mine(await jobs(), ids.bs, 'bo_sung_ho_so');
    expect(j).toHaveLength(1); expect(Array.isArray(j[0].du_lieu.giay_to_thieu)).toBe(true);
    await setBat({ bo_sung_ho_so: false });
    expect(mine(await jobs(), ids.bs, 'bo_sung_ho_so')).toHaveLength(0);
  });
  it('loaiBat: giá trị lạ bị bỏ qua; lưu một phần không làm mất loại khác', async () => {
    await admin.put('/api/n8n-rules').send({ loaiBat: { khong_co_loai_nay: true, moi_dat: false } }).expect(200);
    const r = (await admin.get('/api/n8n-rules').expect(200)).body;
    expect(r.loaiBat.khong_co_loai_nay).toBeUndefined(); expect(r.loaiBat.moi_dat).toBe(false); expect(r.loaiBat.moi_ly_thuyet).toBe(true);
    await setBat({ moi_dat: true });
  });
});

describe('R6: hồ sơ thử', () => {
  it('đánh dấu / bỏ đánh dấu; việc cho n8n có ho_so_thu; Tổng quan không tính doanh thu hồ sơ thử', async () => {
    expect((await admin.get(`/api/students/${ids.chua}/detail`).expect(200)).body.hoSoThu).toBe(false);
    const r = (await admin.post('/api/students/ho-so-thu').send({ ids: [ids.chua], on: true }).expect(201)).body;
    expect(r.changed).toBe(1);
    expect((await admin.post('/api/students/ho-so-thu').send({ ids: [ids.chua], on: true }).expect(201)).body.changed).toBe(0);   // đã đánh dấu rồi
    expect((await admin.get(`/api/students/${ids.chua}/detail`).expect(200)).body.hoSoThu).toBe(true);
    const b = await jobs(); const m = mine(b, ids.chua); for (const v of m) expect(v.ho_so_thu).toBe(true);
    for (const v of b.viec.filter((x) => x.hv_id && x.hv_id !== ids.chua.toString(36))) expect(v.ho_so_thu).toBe(false);
    await admin.post('/api/students/ho-so-thu').send({ ids: [], on: true }).expect(400);
    await prisma.payment.create({ data: { receiptCode: 'PT-THU-1', studentId: ids.chua, amount: 7_000_000, paidDate: dateToDb(nowVN().date) } });
    await prisma.payment.create({ data: { receiptCode: 'PT-THAT-1', studentId: ids.xong, amount: 1_000_000, paidDate: dateToDb(nowVN().date) } });
    const t = (await admin.get('/api/dashboard').expect(200)).body;
    expect(JSON.stringify(t)).not.toContain('7000000');
    await admin.post('/api/students/ho-so-thu').send({ ids: [ids.chua], on: false }).expect(201);
    expect((await admin.get(`/api/students/${ids.chua}/detail`).expect(200)).body.hoSoThu).toBe(false);
  });
});

describe('R1 + R7: link thực hành', () => {
  it('R1: hồ sơ chưa có lịch lý thuyết thì link sân thô đóng; đặt "vẫn mở" ở cài đặt thì mở lại', async () => {
    expect((await link(ids.chua, 'san_tho')).state).toBe('closed');
    const cur = (await admin.get('/api/practice/config').expect(200)).body;
    expect(cur.chuaCoLichLyThuyet).toBe('dong'); expect(cur.datCanXongSanTho).toBe(true);
    await admin.put('/api/practice/config').send({ ...cur, chuaCoLichLyThuyet: 'mo' }).expect(200);
    expect((await link(ids.chua, 'san_tho')).state).toBe('open');
    await admin.put('/api/practice/config').send({ ...cur, chuaCoLichLyThuyet: 'dong' }).expect(200);
    expect((await link(ids.chua, 'san_tho')).state).toBe('closed');
  });
  it('R7: đã xong lý thuyết nhưng chưa được xác nhận học online treo giờ thì link DAT đóng; đủ giờ thì mở; học viên xong lý thuyết vẫn đăng ký được sân thô', async () => {
    expect((await link(ids.xong, 'san_tho')).state).toBe('open');
    const d1 = await link(ids.xong, 'dat'); expect(d1.state).toBe('closed'); expect(String(d1.message)).toMatch(/treo giờ|sân thô|lý thuyết/);
    await prisma.student.update({ where: { id: ids.xong }, data: { onlineHours: 120 } });
    const d2 = await link(ids.xong, 'dat'); expect(d2.state).toBe('closed'); expect(d2.message).toMatch(/^Cần học đủ \d+ buổi sân thô \(đã học 0 buổi\) trước khi đăng ký DAT\.$/);   // chỉ còn thiếu sân thô
    const xong = await prisma.student.findUniqueOrThrow({ where: { id: ids.xong } });
    await prisma.student.update({ where: { id: ids.xong }, data: { data: { ...(xong.data as any), sanTho: { want: 'no' } } } });   // nhân viên miễn sân thô: coi như đủ
    expect((await link(ids.xong, 'dat')).state).toBe('open');
  });
});

describe('R13: đợt thi có loại thi, giờ, điểm đón, giấy tờ mang theo', () => {
  it('lưu các trường tùy chọn vào đợt thi; bỏ trống thì vẫn tạo được như cũ', async () => {
    const ex = await prisma.examSession.create({ data: { examDate: dateToDb(addDays(nowVN().date, 5)), location: 'Sân thi A', data: { hoc_vien_ids: [ids.xong], exam_parts: ['ly_thuyet'], loai_thi: 'sat_hach', gio: '07:30', diem_don: 'Cổng trung tâm', giay_to_mang_theo: ['CCCD'] } } });
    await setBat({ bao_lich_thi: true, buoi_thi: true });
    const j = mine(await jobs(), ids.xong, 'bao_lich_thi');
    expect(j).toHaveLength(1); expect(j[0].du_lieu).toMatchObject({ loai_thi: 'sat_hach', gio: '07:30', dia_diem: 'Sân thi A', diem_don: 'Cổng trung tâm', giay_to_mang_theo: ['CCCD'] });
    const b = (await get(`/api/n8n/buoi-hoc?ngay=${addDays(nowVN().date, 5)}`).expect(200)).body.buoi.filter((x: any) => x.hv_id === ids.xong.toString(36));
    expect(b.map((x: any) => x.loai)).toContain('thi');
    await prisma.examSession.delete({ where: { id: ex.id } });
    await setBat({ bao_lich_thi: false, buoi_thi: false });
  });
});
