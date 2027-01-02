import { TEST_DB } from './test-db'; // phải import đầu tiên: đổi DATABASE_URL sang database _test
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.config';
import { hashPassword } from '../src/auth/auth.service';
import { addDays, dateToDb, nowVN } from '../src/common/time';
import { buoiCode } from '../src/common/n8n-jobs';
import http from 'http';
import { N8nXacNhanService } from '../src/n8n/n8n-xac-nhan.service';
import { weekStart } from '../src/common/week-booking';

/** 29/12: webhook hồ sơ mới (ho_so_moi) và tin khai giảng khóa (thong_bao_khoa). */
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

const post = (path: string, body: any) => n8n().post(path).set('x-schedule-key', KEY).send(body);
let rq = 0; const rid = () => `req-xn-${Date.now()}-${++rq}`;
const hv = (id: number) => id.toString(36);
const dmy = (d: string) => d.split('-').reverse().join('/');
const until = async (fn: () => Promise<boolean> | boolean, ms = 4000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };
const setRules = (b: Record<string, any>) => admin.put('/api/n8n-rules').send(b).expect(200);
const row = (loai: string, so_luong: number, don_vi: string) => ({ id: loai, ten: loai, loai, so_luong, don_vi, bat_buoc: true });
const gotHooks: any[] = []; let server: http.Server, hookPort = 0, hookStatus = 200;
const ZB = '4203173465690430001';

async function bookViaLink(studentId: number) {
  const t = (await get(`/api/n8n/link-thuc-hanh?hv_id=${hv(studentId)}&cat=dat`).expect(200)).body.t as string;
  const days = (await n8n().get(`/api/san-tho-public/${t}/days?cat=duong_truong`).expect(200)).body.days as any[];
  const d = days.find((x) => x.date >= addDays(nowVN().date, 2)) ?? days[0], slot = d.items[0], part = slot.start < '12:00' ? 'sang' : slot.start < '17:00' ? 'chieu' : 'toi';
  const r = (await n8n().post(`/api/san-tho-public/${t}/book-parts`).send({ cat: 'duong_truong', parts: [`${d.date}|${part}`] }).expect(201)).body.results[0];
  return { r, date: d.date as string };
}
const sessionOf = (studentId: number) => prisma.session.findFirst({ where: { OR: [{ studentId }, { participants: { some: { studentId, kind: 'participant' } } }], category: 'duong_truong' }, orderBy: { id: 'desc' } });

beforeAll(async () => {
  process.env.WEB_ORIGIN = 'http://localhost:3000'; process.env.N8N_XAC_NHAN_RETRY_MS = '50'; process.env.N8N_HOOK_TIMEOUT_MS = '2000';
  server = http.createServer((req, res) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { gotHooks.push({ headers: req.headers, body: JSON.parse(b || '{}') }); res.statusCode = hookStatus; res.end('{"ok":true}'); }); });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r)); hookPort = (server.address() as any).port;
  await truncateAll();
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = configureApp(mod.createNestApplication());
  await app.init(); await app.listen(0);
  const st = await prisma.staff.create({ data: { fullName: 'Quản trị', role: 'admin', superAdmin: true } });
  await prisma.account.create({ data: { username: 'admin', passwordHash: hashPassword(PW), role: 'admin', entityId: st.id } });
  admin = request.agent(app.getHttpServer());
  await admin.post('/api/auth/login').send({ username: 'admin', password: PW }).expect(200);
  await admin.put('/api/n8n-hook/key').send({ key: KEY }).expect(200);
  ids.gv = (await prisma.staff.create({ data: { fullName: 'Thầy Dũng', role: 'giao_vien', teacherType: 'Cả hai', specialty: 'B' } })).id;
  ids.xe = (await prisma.vehicle.create({ data: { plateNumber: '65A-348.36', licenseClass: 'B' } })).id;
});
afterAll(async () => { await app?.close(); server?.close(); await prisma.$disconnect(); });

const mkHv = async (name: string, phone: string, extra: Record<string, any> = {}) => (await prisma.student.create({ data: { fullName: name, status: 'Đang học', licenseClass: 'B', phone, ...extra } })).id;

describe('ho_so_moi: báo n8n ngay khi tạo hồ sơ', () => {
  const url = () => `http://127.0.0.1:${hookPort}/hook`;
  it('mặc định tắt; bật thì tạo hồ sơ gọi webhook đúng nội dung; báo da_gui thì tính là mời lý thuyết lần 1', async () => {
    gotHooks.length = 0; hookStatus = 200;
    await admin.post('/api/students').send({ tinh_noi_o: 'Cần Thơ', fullName: 'Hồ Sơ Mới Tắt', licenseClass: 'B', phone: '0769628650' }).expect(201);
    await new Promise((r) => setTimeout(r, 300)); expect(gotHooks).toHaveLength(0);
    await setRules({ loaiBat: { ho_so_moi: true }, xacNhanLich: { webhookHoSoMoi: url(), hoSoMoiTu: '2999-01-01' } });   // tin chào qua API 1 để dành cho test riêng
    const r = await admin.post('/api/students').send({ tinh_noi_o: 'Cần Thơ', fullName: 'Hồ Sơ Mới Một', licenseClass: 'B', phone: '0769628651', hoSoThu: true }).expect(201), id = r.body.id as number;
    expect(await until(() => gotHooks.length === 1)).toBe(true);
    const h = gotHooks[0];
    expect(h.headers['x-schedule-key']).toBe(KEY);
    expect(h.body).toMatchObject({ su_kien: 'ho_so_moi', job_id: `ho_so_moi:${hv(id)}:1`, hv_id: hv(id), ho_ten: 'Hồ Sơ Mới Một', sdt: '0769628651', hang: 'B', zalo_id: '', ho_so_thu: true });
    expect(h.body.tao_luc).toMatch(/\+07:00$/);
    // sửa hồ sơ: không gọi lại
    await admin.patch(`/api/students/${id}`).send({ fullName: 'Hồ Sơ Mới Một (sửa)' }).expect(200);
    await new Promise((res) => setTimeout(res, 300)); expect(gotHooks).toHaveLength(1);
    // n8n báo da_gui: ghi lần mời lý thuyết 1
    await post('/api/n8n/da-gui', { request_id: rid(), ma_viec: h.body.job_id, hv_id: hv(id), kenh: 'oa', ok: true }).expect(200);
    expect(await prisma.n8nJob.findUnique({ where: { jobCode: `moi_ly_thuyet:${hv(id)}:1` } })).toMatchObject({ ok: true, kind: 'moi_ly_thuyet', studentId: id });
    expect((await prisma.xacNhanLich.findUnique({ where: { maViec: h.body.job_id } }))!.status).toBe('xong');
  });
  it('hạng A1 không gọi; có Zalo ID chưa gắn nhắn đúng SĐT thì tự gắn và gửi kèm zalo_id', async () => {
    gotHooks.length = 0;
    await admin.post('/api/students').send({ tinh_noi_o: 'Cần Thơ', fullName: 'Hạng A1', licenseClass: 'A1', phone: '0769628652' }).expect(201);
    await new Promise((r) => setTimeout(r, 300)); expect(gotHooks).toHaveLength(0);
    await prisma.zaloContact.create({ data: { userId: '9990000000000000001', studentId: 0, following: true, lastInteractAt: new Date(), lastText: 'Em muốn học, sdt em 0769 628 653' } });
    const r = await admin.post('/api/students').send({ tinh_noi_o: 'Cần Thơ', fullName: 'Có Zalo Sẵn', licenseClass: 'B', phone: '0769628653' }).expect(201);
    expect(await until(() => gotHooks.length === 1)).toBe(true);
    expect(gotHooks[0].body.zalo_id).toBe('9990000000000000001');
    expect((await prisma.zaloContact.findUnique({ where: { userId: '9990000000000000001' } }))!.studentId).toBe(r.body.id);
  });
  const goiCuoi = async () => (await admin.get('/api/n8n-rules').expect(200)).body.hoSoMoiGoiCuoi;
  const luuForm = async (ho_ten: string, sdt: string, extra: Record<string, any> = {}) => (await admin.post('/api/students/save').send({ operation_token: (await admin.post('/api/students/operation-token').expect(201)).body.token, tinh_noi_o: 'Cần Thơ', ho_ten, sdt, hang_dang_ky: 'B', ...extra }).expect(201)).body.id as number;
  it('30/12: form Thêm học viên và đăng ký trực tuyến cũng gọi webhook ngay; sửa hồ sơ thì không; CMS thấy giờ và mã HTTP lần gọi cuối', async () => {
    gotHooks.length = 0; hookStatus = 200;
    const id = await luuForm('Tạo Bằng Form', '0769628661');
    expect(await until(() => gotHooks.length === 1)).toBe(true);
    expect(gotHooks[0].headers['x-schedule-key']).toBe(KEY);
    expect(gotHooks[0].body).toMatchObject({ hv_id: hv(id), job_id: `ho_so_moi:${hv(id)}:1`, ho_ten: 'Tạo Bằng Form', sdt: '0769628661', hang: 'B', zalo_id: '', ly_thuyet_theo_khoa: false, da_co_lich_ly_thuyet: false });
    expect(await until(async () => { const g = await goiCuoi(); return g?.ok === true && g.hv_id === hv(id); })).toBe(true);
    expect(await goiCuoi()).toMatchObject({ hv_id: hv(id), ho_ten: 'Tạo Bằng Form', httpStatus: 200, lan: 1, con_thu: false });
    expect(mine(await jobs(), id, 'ho_so_moi')).toHaveLength(0);
    await admin.post(`/api/students/${id}/save`).send({ operation_token: (await admin.post('/api/students/operation-token').expect(201)).body.token, tinh_noi_o: 'Cần Thơ', ho_ten: 'Tạo Bằng Form Sửa', sdt: '0769628661', hang_dang_ky: 'B' });
    await luuForm('Form Hạng A1', '0769628662', { hang_dang_ky: 'A1' });
    await new Promise((r) => setTimeout(r, 300)); expect(gotHooks).toHaveLength(1);
    await n8n().post('/api/public/register').send({ name: 'Tự Đăng Ký', phone: '0769628663', license: 'B' }).expect(200);
    expect(await until(() => gotHooks.length === 2)).toBe(true); expect(gotHooks[1].body.ho_ten).toBe('Tự Đăng Ký');
  });
  it('30/12: webhook trả 404 (workflow đang tắt) vẫn gọi lại đủ 3 lần, rồi vào API 1; lần gọi cuối ghi HTTP 404', async () => {
    gotHooks.length = 0; hookStatus = 404;
    const id = await luuForm('Workflow Tắt', '0769628664'), ma = `ho_so_moi:${hv(id)}:1`;
    expect(await until(async () => (await prisma.xacNhanLich.findUnique({ where: { maViec: ma } }))?.status === 'api1', 6000)).toBe(true);
    expect(gotHooks).toHaveLength(3); expect(await goiCuoi()).toMatchObject({ hv_id: hv(id), ok: false, httpStatus: 404, lan: 3, con_thu: false }); hookStatus = 200;
    expect(mine(await jobs(), id, 'ho_so_moi')).toHaveLength(1);
  });
  it('30/12: báo tin chào gửi được thì lần mời lý thuyết 1 thành đã gửi, kể cả lần đó từng lỗi; 3 ngày sau mới mời lại', async () => {
    const id = await mkHv('Chào Rồi', '0769628665', { tuitionTotal: 1000000 }); await prisma.payment.create({ data: { receiptCode: 'PT-CHAO-1', studentId: id, amount: 1000000, paidDate: dateToDb(nowVN().date) } });
    const inv = `moi_ly_thuyet:${hv(id)}:1`, sau = (n: number) => addDays(nowVN().date, n);
    const j = async (ngay?: string) => mine((await get(`/api/n8n/viec-can-nhan${ngay ? `?ngay=${ngay}` : ''}`).expect(200)).body, id, 'moi_ly_thuyet');
    expect(await j()).toHaveLength(1);
    await post('/api/n8n/da-gui', { request_id: rid(), ma_viec: inv, hv_id: hv(id), trang_thai: 'bo_qua', ly_do: 'zbs_loi' }).expect(200);
    await post('/api/n8n/da-gui', { request_id: rid(), ma_viec: `ho_so_moi:${hv(id)}:1`, hv_id: hv(id), kenh: 'zbs', ok: true }).expect(200);
    expect(await prisma.n8nJob.findUnique({ where: { jobCode: inv } })).toMatchObject({ ok: true, channel: 'zbs' });
    expect(await j()).toHaveLength(0); expect(await j(sau(2))).toHaveLength(0);
    expect((await j(sau(3))).map((x: any) => x.ma_viec)).toEqual([`moi_ly_thuyet:${hv(id)}:2`]);
  });
  it('webhook lỗi 3 lần thì việc vào API 1 (loai ho_so_moi, cùng ma_viec); n8n báo xong thì hết', async () => {
    gotHooks.length = 0; hookStatus = 500;
    const r = await admin.post('/api/students').send({ tinh_noi_o: 'Cần Thơ', fullName: 'Webhook Lỗi', licenseClass: 'B', phone: '0769628654', hoSoThu: true }).expect(201), id = r.body.id as number, ma = `ho_so_moi:${hv(id)}:1`;
    expect(await until(async () => (await prisma.xacNhanLich.findUnique({ where: { maViec: ma } }))?.status === 'api1', 6000)).toBe(true);
    expect(gotHooks.length).toBe(3);
    const v = mine(await jobs(), id, 'ho_so_moi');
    expect(v).toHaveLength(1); expect(v[0].ma_viec).toBe(ma);
    hookStatus = 200;
    await post('/api/n8n/da-gui', { request_id: rid(), ma_viec: ma, hv_id: hv(id), kenh: 'zbs', ok: true }).expect(200);
    expect(mine(await jobs(), id, 'ho_so_moi')).toHaveLength(0);
  });
});

describe('thong_bao_khoa: tin khai giảng của khóa', () => {
  it('nhập ngày mốc rồi bấm gửi: mỗi học viên đang học một việc, có link trường + tài khoản; gửi lại thành đợt mới', async () => {
    const cls = await prisma.class.create({ data: { name: 'C1K46 BXT', licenseClass: 'B', status: 'Đang mở', startDate: dateToDb(nowVN().date), capacity: 30, data: { khoa: { truongId: 1, ltOnline: '2026-12-29', datTu: '2027-01-30', thiThang: '2027-04' } } } });
    const a = await mkHv('Khóa A', '0955770001', { classId: cls.id, cccd: '079111111111' }), b = await mkHv('Khóa B', '0955770002', { classId: cls.id, cccd: '079222222222' });
    await mkHv('Đã nghỉ', '0955770003', { classId: cls.id, status: 'Nghỉ' });
    const empty = await prisma.class.create({ data: { name: 'Lớp trống', licenseClass: 'B', status: 'Đang mở', startDate: dateToDb(nowVN().date), capacity: 30 } });
    await admin.post(`/api/class-form/${empty.id}/gui-tin-khoa`).expect(400);   // chưa có ngày mốc
    const r1 = (await admin.post(`/api/class-form/${cls.id}/gui-tin-khoa`).expect(201)).body;
    expect(r1).toMatchObject({ dot: 1, soHocVien: 2, loaiTinBat: false });
    expect(mine(await jobs(), a, 'thong_bao_khoa')).toHaveLength(0);   // loại tin đang tắt
    await setBat({ thong_bao_khoa: true });
    const va = mine(await jobs(), a, 'thong_bao_khoa');
    expect(va).toHaveLength(1);
    expect(va[0]).toMatchObject({ ma_viec: `thong_bao_khoa:${hv(a)}:${cls.id}-1`, doi_tuong: 'hoc_vien', lan: 1, kenh_gui: 'oa_zbs' });
    expect(va[0].du_lieu).toMatchObject({ khoa: 'C1K46 BXT', ngay_ly_thuyet_online: '2026-12-29', ngay_chay_dat: '2027-01-30', thang_thi: '2027-04', truong: 'Cần Thơ (BXT)', link: 'https://shlxcgdbcantho.huelms.com', ten_dang_nhap_kieu: 'so_cccd', tai_khoan: 'số CCCD của bạn (…1111)', cccd_4_so_cuoi: '…1111' }); expect(va[0].du_lieu).not.toHaveProperty('mat_khau'); expect(va[0].du_lieu.tin_nhan).toContain('Mật khẩu: trung tâm gửi riêng khi anh/chị đăng nhập lần đầu'); expect(JSON.stringify(va[0])).not.toContain('123456');
    expect(JSON.stringify(va[0])).not.toContain('079111111111');
    expect(va[0].du_lieu.tin_nhan).toContain('29/12/2026'); expect(va[0].du_lieu.tin_nhan).toContain('tháng 4/2027');
    expect(mine(await jobs(), b, 'thong_bao_khoa')).toHaveLength(1);
    // bật công tắc: gửi kèm mật khẩu như trước
    await setRules({ xacNhanLich: { guiMatKhauKhaiGiang: true } });
    const vb = mine(await jobs(), b, 'thong_bao_khoa')[0]; expect(vb.du_lieu.mat_khau).toBe('123456'); expect(vb.du_lieu.tin_nhan).toContain('Mật khẩu: 123456');
    await setRules({ xacNhanLich: { guiMatKhauKhaiGiang: false } });
    // n8n báo đã gửi cho A: chỉ còn B
    await post('/api/n8n/da-gui', { request_id: rid(), ma_viec: va[0].ma_viec, hv_id: hv(a), kenh: 'oa', ok: true }).expect(200);
    expect(mine(await jobs(), a, 'thong_bao_khoa')).toHaveLength(0); expect(mine(await jobs(), b, 'thong_bao_khoa')).toHaveLength(1);
    // gửi lại: đợt 2, A nhận lại với mã việc mới
    expect((await admin.post(`/api/class-form/${cls.id}/gui-tin-khoa`).expect(201)).body.dot).toBe(2);
    expect(mine(await jobs(), a, 'thong_bao_khoa')[0].ma_viec).toBe(`thong_bao_khoa:${hv(a)}:${cls.id}-2`);
  });
  it('form lớp trả thông tin khóa (mặc định rỗng) và danh sách trường', async () => {
    const cls = await prisma.class.create({ data: { name: 'Lớp sửa khóa', licenseClass: 'B', status: 'Đang mở', startDate: dateToDb(nowVN().date), capacity: 30 } });
    const f = (await admin.get(`/api/class-form/${cls.id}`).expect(200)).body;
    expect(f.khoa).toMatchObject({ truongId: 0, ltOnline: '', dot: 0 }); expect(f.truongs.map((t: any) => t.name)).toContain('Cần Thơ (BXT)');
  });
});

describe('nhập danh sách khóa, nhãn và gửi tin khai giảng ngay', () => {
  it('xem trước rồi xếp học viên từ danh sách dán: khớp theo ngày sinh, ghi nhãn và ưu tiên; sửa nhãn từng người', async () => {
    const cls = await prisma.class.create({ data: { name: 'Lớp nhập DS', licenseClass: 'B', status: 'Đang mở', startDate: dateToDb(nowVN().date), capacity: 30 } });
    const mk = async (name: string, dob: string, extra: Record<string, any> = {}) => (await prisma.student.create({ data: { fullName: name, status: 'Đang học', licenseClass: 'B', dob: dateToDb(dob), ...extra } })).id;
    const a = await mk('Bùi Thanh Sương', '1997-11-11'), b = await mk('Lý Minh Phát', '2006-11-22'), c1 = await mk('Trùng Tên', '1990-01-01'), c2 = await mk('Trùng Tên', '1991-01-01');
    await mk('Ở Lớp Khác', '1989-02-09', { classId: (await prisma.class.create({ data: { name: 'Lớp khác', licenseClass: 'B', status: 'Đang mở', startDate: dateToDb(nowVN().date), capacity: 30 } })).id });
    const text = ['STT\tHọ và tên\tNgày sinh\tGhi chú', '1\tBùi Thanh Sương\t11/11/1997\tTD', '2\tLý Minh Phát\t22/11/2006\tTD\tưu tiên', '3\tTrùng Tên\t01/01/1991\tVT', '4\tTrùng Tên', '5\tỞ Lớp Khác\t09/02/1989', '6\tKhông Có Người Này\t01/01/2000'].join('\n');
    const pre = (await admin.post(`/api/class-form/${cls.id}/nhap-danh-sach`).send({ text }).expect(201)).body;
    expect(pre.applied).toBe(false);
    expect(pre.items.map((x: any) => x.trangThai)).toEqual(['xep_moi', 'xep_moi', 'xep_moi', 'nhieu', 'lop_khac', 'khong_thay']);
    expect(pre.tongKet).toEqual({ xepMoi: 3, daTrongLop: 0, khongXep: 3 });
    expect((await prisma.student.findUnique({ where: { id: a } }))!.classId).toBeNull();   // xem trước không ghi gì
    const done = (await admin.post(`/api/class-form/${cls.id}/nhap-danh-sach`).send({ text, apply: true }).expect(201)).body;
    expect(done.applied).toBe(true);
    for (const id of [a, b, c2]) expect((await prisma.student.findUnique({ where: { id } }))!.classId).toBe(cls.id);
    expect((await prisma.student.findUnique({ where: { id: c1 } }))!.classId).toBeNull();
    expect((await prisma.student.findUnique({ where: { id: a } }))!.data).toMatchObject({ nhan: ['TD'] });
    expect((await prisma.student.findUnique({ where: { id: b } }))!.data).toMatchObject({ nhan: ['TD'], uuTien: true });
    // nhập lại: đã trong lớp, không xếp thêm, không lỗi
    const again = (await admin.post(`/api/class-form/${cls.id}/nhap-danh-sach`).send({ text, apply: true }).expect(201)).body;
    expect(again.tongKet.xepMoi).toBe(0); expect(again.tongKet.daTrongLop).toBe(3);
    // sửa nhãn một học viên
    const r = (await admin.post(`/api/class-form/${cls.id}/nhan-hoc-vien`).send({ studentId: a, nhan: 'col, lập', uuTien: true }).expect(201)).body;
    expect(r).toEqual({ ok: true, nhan: ['COL', 'LẬP'], uuTien: true });
    await admin.post(`/api/class-form/${cls.id}/nhan-hoc-vien`).send({ studentId: c1, nhan: 'x' }).expect(400);   // không thuộc lớp
    const f = (await admin.get(`/api/class-form/${cls.id}`).expect(200)).body.candidates.find((x: any) => x.id === a);
    expect(f).toMatchObject({ nhan: ['COL', 'LẬP'], uuTien: true });
    await admin.post(`/api/class-form/${cls.id}/nhap-danh-sach`).send({ text: '' }).expect(400);
  });
  it('có webhook khai giảng: bấm gửi thì gửi ngay từng học viên (su_kien khai_giang), không trả lại ở API 1; n8n báo xong', async () => {
    gotHooks.length = 0; hookStatus = 200;
    await setRules({ loaiBat: { thong_bao_khoa: true }, xacNhanLich: { webhookKhoa: `http://127.0.0.1:${hookPort}/hook` } });
    const cls = await prisma.class.create({ data: { name: 'Khóa gửi ngay', licenseClass: 'B', status: 'Đang mở', startDate: dateToDb(nowVN().date), capacity: 30, data: { khoa: { ltOnline: '2026-12-29', thiThang: '2027-04' } } } });
    const a = await mkHv('Ngay A', '0955660001', { classId: cls.id, cccd: '079333333333' }), b = await mkHv('Ngay B', '0955660002', { classId: cls.id });
    const r = (await admin.post(`/api/class-form/${cls.id}/gui-tin-khoa`).expect(201)).body;
    expect(r).toMatchObject({ dot: 1, guiNgay: true });
    expect(await until(() => gotHooks.length === 2)).toBe(true);
    const ha = gotHooks.find((h) => h.body.hv_id === hv(a))!;
    expect(ha.headers['x-schedule-key']).toBe(KEY);
    expect(ha.body).toMatchObject({ su_kien: 'khai_giang', job_id: `thong_bao_khoa:${hv(a)}:${cls.id}-1`, loai: 'thong_bao_khoa', du_lieu: { khoa: 'Khóa gửi ngay', ngay_ly_thuyet_online: '2026-12-29', thang_thi: '2027-04', tai_khoan: 'số CCCD của bạn (…3333)' } });
    expect(JSON.stringify(ha.body)).not.toContain('079333333333');
    expect(mine(await jobs(), a, 'thong_bao_khoa')).toHaveLength(0); expect(mine(await jobs(), b, 'thong_bao_khoa')).toHaveLength(0);   // đã gửi webhook: không trả lại
    await post('/api/n8n/da-gui', { request_id: rid(), ma_viec: ha.body.job_id, hv_id: hv(a), kenh: 'oa', ok: true }).expect(200);
    expect((await prisma.xacNhanLich.findUnique({ where: { maViec: ha.body.job_id } }))!.status).toBe('xong');
  });
  it('webhook khai giảng lỗi: việc rơi vào API 1', async () => {
    gotHooks.length = 0; hookStatus = 500;
    const cls = await prisma.class.create({ data: { name: 'Khóa webhook lỗi', licenseClass: 'B', status: 'Đang mở', startDate: dateToDb(nowVN().date), capacity: 30, data: { khoa: { datTu: '2027-01-30' } } } });
    const a = await mkHv('Lỗi A', '0955660003', { classId: cls.id });
    await admin.post(`/api/class-form/${cls.id}/gui-tin-khoa`).expect(201);
    const ma = `thong_bao_khoa:${hv(a)}:${cls.id}-1`;
    expect(await until(async () => (await prisma.xacNhanLich.findUnique({ where: { maViec: ma } }))?.status === 'api1', 6000)).toBe(true);
    expect(mine(await jobs(), a, 'thong_bao_khoa')).toHaveLength(1);
    hookStatus = 200;
  });
  it('khung Tin khai giảng: xem trước, chỉ gửi người chưa nhận, gửi lại người lỗi, báo tay, gửi lại cả lớp; Sắp lịch sửa được ngày của khóa', async () => {
    gotHooks.length = 0; hookStatus = 200;
    await setRules({ loaiBat: { thong_bao_khoa: false }, xacNhanLich: { webhookKhoa: '' } });
    const cls = await prisma.class.create({ data: { name: 'CEK216', licenseClass: 'B', status: 'Đang mở', startDate: dateToDb(nowVN().date), capacity: 30 } });
    const a = await mkHv('Tin A', '0955440001', { classId: cls.id, cccd: '079444444444' }), b = await mkHv('Tin B', '0955440002', { classId: cls.id }), c = await mkHv('Tin C', '0955440003', { classId: cls.id });
    const u = `/api/class-form/${cls.id}/tin-khoa`, xem = async () => (await admin.get(u).expect(200)).body, tt = async (id: number) => (await xem()).hoc_vien.find((h: any) => h.id === id).tt;
    await n8n().get(u).expect(401);
    // tài khoản Sắp lịch: sửa ngày của khóa được, tên lớp giữ nguyên
    const st = await prisma.staff.create({ data: { fullName: 'NV Khai Giảng', role: 'sap_lich', phone: '0955449999' } });
    await prisma.account.create({ data: { username: 'nvkhaigiang', passwordHash: await hashPassword(PW), role: 'sap_lich', entityId: st.id } });
    const sched = request.agent(app.getHttpServer()); await sched.post('/api/auth/login').send({ username: 'nvkhaigiang', password: PW }).expect(200);
    await sched.post(`/api/class-form/${cls.id}/save`).send({ ten_lop: 'Tên khác', khoa_truong_id: '1', khoa_lt_online: '2026-12-30', khoa_dat_tu: '2027-01-05', khoa_thi_tn: '2027-01-20', khoa_thi_sh: '2027-01-10' }).expect(400);
    await sched.post(`/api/class-form/${cls.id}/save`).send({ ten_lop: 'Tên khác', khoa_truong_id: '1', khoa_lt_online: '2026-12-30', khoa_dat_tu: '2027-01-05', khoa_thi_tn: '2027-01-20', khoa_thi_sh: '2027-01-31' }).expect(201);
    const row = (await prisma.class.findUnique({ where: { id: cls.id } }))!; expect(row.name).toBe('CEK216'); expect((row.data as any).khoa).toMatchObject({ truongId: 1, thiTn: '2027-01-20', thiSh: '2027-01-31', dot: 0 });
    // xem trước khi chưa gửi; loại tin tắt thì không gửi, không tăng đợt
    let x = await xem(); expect(x).toMatchObject({ dot: 0, loai_tin_bat: false, chua_nhan: 3, tong: 3, da_doi: false });
    expect(x.hoc_vien[0].tin).toContain('thi sát hạch ngày 31/01/2027'); expect(JSON.stringify(x)).not.toContain('079444444444'); expect(x.hoc_vien[1].thieu[0]).toContain('CCCD');
    await sched.post(u).send({ cho: 'chua_nhan' }).expect(400); expect((await xem()).dot).toBe(0);
    await setRules({ loaiBat: { thong_bao_khoa: true } });
    expect((await sched.post(u).send({ cho: 'chua_nhan' }).expect(200)).body).toMatchObject({ so_hoc_vien: 3, gui_ngay: false });
    const v = mine(await jobs(), a, 'thong_bao_khoa')[0]; expect(v.ma_viec).toBe(`thong_bao_khoa:${hv(a)}:${cls.id}-1`); expect(v.du_lieu).toMatchObject({ thang_thi: '2027-01', ngay_thi_tot_nghiep: '2027-01-20', ngay_thi_sat_hach: '2027-01-31' });
    expect(v.du_lieu.tin_nhan).toBe(x.hoc_vien[0].tin);   // xem trước đúng bằng tin gửi đi
    // A nhận; B chưa quan tâm Zalo
    await post('/api/n8n/da-gui', { request_id: rid(), ma_viec: v.ma_viec, hv_id: hv(a), kenh: 'oa', ok: true }).expect(200);
    await post('/api/n8n/da-gui', { request_id: rid(), ma_viec: `thong_bao_khoa:${hv(b)}:${cls.id}-1`, hv_id: hv(b), trang_thai: 'bo_qua', ly_do: 'khong_quan_tam_oa' }).expect(200);
    expect([await tt(a), await tt(b), await tt(c)]).toEqual(['da_nhan', 'loi', 'cho_gui']); expect(mine(await jobs(), b, 'thong_bao_khoa')).toHaveLength(0);
    // gửi người chưa nhận: không tăng đợt, A không nhận lại, B được gửi lại
    expect((await admin.post(u).send({ cho: 'chua_nhan' }).expect(200)).body.so_hoc_vien).toBe(2);
    expect((await xem()).dot).toBe(1); expect(mine(await jobs(), a, 'thong_bao_khoa')).toHaveLength(0); expect(mine(await jobs(), b, 'thong_bao_khoa')).toHaveLength(1);
    // B thiếu SĐT: vào Cần báo Zalo kèm nguyên nội dung tin, không gửi lại nữa
    await post('/api/n8n/da-gui', { request_id: rid(), ma_viec: `thong_bao_khoa:${hv(b)}:${cls.id}-1`, hv_id: hv(b), trang_thai: 'bo_qua', ly_do: 'khong_co_sdt' }).expect(200);
    expect(await tt(b)).toBe('can_bao_tay'); expect(JSON.stringify((await prisma.zaloTask.findFirst({ where: { studentId: b } }))!.items)).toContain('CEK216');
    await admin.post(`${u}/da-bao`).send({ hoc_vien: b }).expect(400);
    // C: nhân viên báo tay
    await sched.post(`${u}/da-bao`).send({ hoc_vien: c }).expect(200); expect(await tt(c)).toBe('da_bao_tay'); expect(mine(await jobs(), c, 'thong_bao_khoa')).toHaveLength(0);
    await admin.post(u).send({ cho: 'chua_nhan' }).expect(400);
    // người xếp vào sau tự nhận, không cần gửi lại
    const d = await mkHv('Tin D', '0955440004', { classId: cls.id }); expect(mine(await jobs(), d, 'thong_bao_khoa')).toHaveLength(1);
    // sửa ngày: nhắc gửi lại; gửi lại cả lớp mở đợt 2
    await sched.post(`/api/class-form/${cls.id}/save`).send({ khoa_dat_tu: '2027-01-06' }).expect(201);
    x = await xem(); expect(x).toMatchObject({ da_doi: true, dot: 1 }); expect((await prisma.class.findUnique({ where: { id: cls.id } }))!.data).toMatchObject({ khoa: { ltOnline: '2026-12-30', datTu: '2027-01-06', truongId: 1 } });
    expect((await admin.post(u).send({ cho: 'ca_lop' }).expect(200)).body.so_hoc_vien).toBe(4);
    expect(await xem()).toMatchObject({ dot: 2, da_doi: false, da_nhan: 0 }); expect(mine(await jobs(), a, 'thong_bao_khoa')[0].ma_viec).toBe(`thong_bao_khoa:${hv(a)}:${cls.id}-2`);
    // gửi ngay lỗi rồi gửi lại được
    hookStatus = 400; await setRules({ xacNhanLich: { webhookKhoa: `http://127.0.0.1:${hookPort}/hook` } });
    await admin.post(u).send({ cho: 'chua_nhan' }).expect(200);
    const ma = `thong_bao_khoa:${hv(a)}:${cls.id}-2`, dong = async () => (await prisma.xacNhanLich.findUnique({ where: { maViec: ma } }))?.status;
    expect(await until(async () => (await dong()) === 'api1', 6000)).toBe(true); expect(await tt(a)).toBe('cho_gui');
    hookStatus = 200; expect((await admin.post(u).send({ cho: 'chua_nhan', hoc_vien: a }).expect(200)).body.so_hoc_vien).toBe(1);
    expect(await until(async () => (await dong()) === 'da_gui', 6000)).toBe(true); expect(await tt(a)).toBe('dang_gui');
    await setRules({ xacNhanLich: { webhookKhoa: '' } });
  });
  it('hồ sơ mới tạo trong lớp có lịch lý thuyết theo khóa: webhook ho_so_moi báo ly_thuyet_theo_khoa', async () => {
    gotHooks.length = 0; hookStatus = 200;
    await setRules({ loaiBat: { ho_so_moi: true }, xacNhanLich: { webhookHoSoMoi: `http://127.0.0.1:${hookPort}/hook` } });
    const cls = await prisma.class.create({ data: { name: 'Khóa có LT', licenseClass: 'B', status: 'Đang mở', startDate: dateToDb(nowVN().date), capacity: 30, data: { khoa: { ltOnline: '2026-12-29' } } } });
    await admin.post('/api/students').send({ tinh_noi_o: 'Cần Thơ', fullName: 'Vào Khóa Sẵn', licenseClass: 'B', phone: '0769628660', classId: cls.id }).expect(201);
    expect(await until(() => gotHooks.length === 1)).toBe(true);
    expect(gotHooks[0].body).toMatchObject({ su_kien: 'ho_so_moi', ly_thuyet_theo_khoa: true, ngay_ly_thuyet_online: '2026-12-29' });
  });
});
