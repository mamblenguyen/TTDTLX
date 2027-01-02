import { TEST_DB } from './test-db'; // phải import đầu tiên: đổi DATABASE_URL sang database _test
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.config';
import { hashPassword } from '../src/auth/auth.service';
import { addDays, dateToDb, nowVN } from '../src/common/time';
import http from 'http';

/** 02/01/2027: link học online 120 giờ gửi khi đã biết trường của học viên (khóa, chưa có thì hồ sơ). */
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

const post = (path: string, body: any) => n8n().post(path).set('x-schedule-key', KEY).send(body);
let rq = 0; const rid = () => `req-xn-${Date.now()}-${++rq}`;
const hv = (id: number) => id.toString(36);
const dmy = (d: string) => d.split('-').reverse().join('/');
const until = async (fn: () => Promise<boolean> | boolean, ms = 4000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };
const setRules = (b: Record<string, any>) => admin.put('/api/n8n-rules').send(b).expect(200);
const row = (loai: string, so_luong: number, don_vi: string) => ({ id: loai, ten: loai, loai, so_luong, don_vi, bat_buoc: true });
const gotHooks: any[] = []; let server: http.Server, hookPort = 0, hookStatus = 200;
const ZB = '4203173465690430001';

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

const ONLINE = { curriculumSnapshot: { rows: [row('ly_thuyet_online', 120, 'gio')] } }, TD = 'https://shlxcgdbtaydo.huelms.com', VT = 'https://ttdtvithanh.huelms.com', TITLE = 'Học lý thuyết online 120 giờ';
const mkLop = async (name: string, truongId: number, extra: Record<string, any> = {}) => (await prisma.class.create({ data: { name, licenseClass: 'B', status: 'Đang mở', startDate: dateToDb(nowVN().date), capacity: 30, data: { khoa: { truongId } }, ...extra } })).id;
const tin = (id: number) => prisma.notification.findMany({ where: { recipientRole: 'hoc_vien', recipientId: id, title: TITLE }, orderBy: { id: 'asc' } });
const cho = async (id: number) => mine(await jobs(), id, 'thong_bao').flatMap((v) => v.du_lieu.cac_tin as any[]).filter((t) => t.tieu_de === TITLE);
const hang = async (id: number) => (await prisma.zaloTask.findMany({ where: { studentId: id, status: 'pending' } })).flatMap((t) => t.items as any[]).filter((x) => x.title === TITLE);

describe('gửi link học online khi xếp khóa', () => {
  let sched: ReturnType<typeof request.agent>;
  beforeAll(async () => {
    await setRules({ loaiBat: { link_treo_gio: true }, xacNhanLich: { guiMatKhauKhaiGiang: true } });
    const st = await prisma.staff.create({ data: { fullName: 'NV Xếp Lớp', role: 'sap_lich', phone: '0955669999' } });
    await prisma.account.create({ data: { username: 'nvxeplop', passwordHash: hashPassword(PW), role: 'sap_lich', entityId: st.id } });
    sched = request.agent(app.getHttpServer()); await sched.post('/api/auth/login').send({ username: 'nvxeplop', password: PW }).expect(200);
  });
  const luu = async (id: number, b: Record<string, any>) => (await sched.post(`/api/class-form/${id}/save`).send(b).expect(201)).body.message as string;

  it('xếp vào khóa có trường: mỗi người một tin có link trường, tài khoản che số, mật khẩu; lưu lại không gửi trùng; n8n nhận ở thong_bao', async () => {
    const k = await mkLop('Khóa Tây Đô A', 3), a = await mkHv('Link A', '0955660001', { ...ONLINE, cccd: '079300001234' }), b = await mkHv('Link B', '0955660002', { curriculumSnapshot: { rows: [row('san_tho', 4, 'buoi')] } }), c = await mkHv('Link C', '0955660003', { ...ONLINE, status: 'Mới tiếp nhận' });
    expect(await cho(a)).toHaveLength(0);                                             // chưa xếp khóa: không có link
    expect(await luu(k, { hoc_vien_ids: [a, b, c] })).toBe('Đã cập nhật danh sách học viên của lớp và xếp 3 học viên vào lớp. Link học online sẽ gửi cho 1 học viên vào khoảng 8h05 sáng kế tiếp. 1 học viên chưa chuyển "Đang học": link sẽ gửi sau khi chuyển. 1 học viên không có phần học online 120 giờ trong chương trình nên không gửi link.');
    const v = mine(await jobs(), a, 'thong_bao'); expect(v).toHaveLength(1); const t = v[0].du_lieu.tin_nhan as string;
    expect(t).toContain(`Link học: ${TD}`); expect(t).toContain('…1234'); expect(t).not.toContain('079300001234'); expect(t).toContain('Mật khẩu mặc định: 123456');
    expect(await tin(b)).toHaveLength(0); expect(await tin(c)).toHaveLength(0);       // không có phần học online / chưa vào học
    expect(await luu(k, {})).not.toContain('Link học online sẽ gửi'); expect(await tin(a)).toHaveLength(1);
    // n8n báo đã gửi: không trả lại, những lần lấy việc và lưu lớp sau cũng không tạo tin mới
    await post('/api/n8n/da-gui', { request_id: rid(), ma_viec: v[0].ma_viec, hv_id: hv(a), kenh: 'oa', ok: true }).expect(200);
    await luu(k, {}); expect(await cho(a)).toHaveLength(0); expect(await tin(a)).toHaveLength(1);
    // chuyển "Đang học" bằng nút: có tin ngay; đổi trạng thái đường khác: lần n8n lấy việc kế tiếp tự có tin
    await prisma.student.update({ where: { id: c }, data: { phone: '0955660003' } });
    expect((await sched.post(`/api/students/${c}/vao-hoc`).expect(200)).body.message).toContain('Link học online sẽ gửi cho 1 học viên'); expect(await cho(c)).toHaveLength(1);
    const d = await mkHv('Link D', '0955660004', { ...ONLINE, classId: k }); expect(await cho(d)).toHaveLength(1); expect(await cho(d)).toHaveLength(1); expect(await tin(d)).toHaveLength(1);
  });

  it('khóa và hồ sơ đều chưa chọn trường: không gửi và nhắc nhân viên; chọn trường sau thì gửi; khóa trống không gửi gì', async () => {
    const k = await mkLop('Khóa Chưa Trường', 0), a = await mkHv('Chưa Trường', '0955660011', ONLINE);
    expect(await luu(k, {})).not.toContain('chưa có trường');
    expect(await luu(k, { hoc_vien_ids: [a] })).toContain('Còn 1 học viên chưa có trường nên chưa được gửi link học online'); expect(await cho(a)).toHaveLength(0);
    expect((await admin.get('/api/class-form?s=Khóa Chưa Trường').expect(200)).body.rows[0]).toMatchObject({ truong: '', thieuTruong: 1 });
    expect(await luu(k, { khoa_truong_id: '3' })).toContain('Link học online sẽ gửi cho 1 học viên'); expect((await cho(a))[0].noi_dung).toContain(TD);
    expect((await admin.get('/api/class-form?s=Khóa Chưa Trường').expect(200)).body.rows[0]).toMatchObject({ truong: 'Tây Đô', thieuTruong: 0 });
  });

  it('chọn nhầm trường rồi sửa trước giờ gửi: chỉ còn link đúng; gỡ khỏi khóa thì thu lại tin; xếp lại thì có tin', async () => {
    const k = await mkLop('Khóa Nhầm', 3), a = await mkHv('Nhầm Trường', '0955660021', ONLINE);
    await luu(k, { hoc_vien_ids: [a] }); await luu(k, { khoa_truong_id: '2' });
    expect((await hang(a)).map((x) => x.message.includes(VT))).toEqual([true]); expect(await tin(a)).toHaveLength(1);
    await luu(k, { go_hoc_vien_ids: [a] }); expect(await hang(a)).toHaveLength(0); expect(await tin(a)).toHaveLength(0); expect(await cho(a)).toHaveLength(0);
    await luu(k, { hoc_vien_ids: [a] }); expect((await cho(a))[0].noi_dung).toContain(VT);
  });

  it('đã gửi rồi: chuyển sang khóa trường khác thì nhận link mới; sửa link của trường không gửi lại cả khóa', async () => {
    const k = await mkLop('Khóa Cũ', 3), k2 = await mkLop('Khóa Mới', 2), a = await mkHv('Chuyển Khóa', '0955660031', ONLINE);
    await luu(k, { hoc_vien_ids: [a] }); const v = mine(await jobs(), a, 'thong_bao')[0];
    await post('/api/n8n/da-gui', { request_id: rid(), ma_viec: v.ma_viec, hv_id: hv(a), kenh: 'oa', ok: true }).expect(200);
    const sc = (await admin.get('/api/schools').expect(200)).body.items.find((x: any) => x.id === 3);
    await admin.post('/api/schools/save').send({ id: 3, ten: sc.name, link: TD + '/moi' }).expect(201); expect(await cho(a)).toHaveLength(0);
    await admin.post('/api/schools/save').send({ id: 3, ten: sc.name, link: TD }).expect(201);
    await prisma.student.update({ where: { id: a }, data: { classId: k2 } });
    expect((await cho(a)).map((t) => t.noi_dung.includes(VT))).toEqual([true]); expect(await tin(a)).toHaveLength(2);
  });

  it('nhập danh sách từ Excel cũng gửi; hồ sơ trước mốc gửi tự động thì để nhân viên gửi; hạng A1 và lớp đã kết thúc không gửi', async () => {
    const k = await mkLop('Khóa Excel', 3), a = await mkHv('Nhập Từ Excel', '0955660041', { ...ONLINE, dob: dateToDb('1999-02-03') }), cu = await mkHv('Hồ Sơ Cũ', '0955660042', { ...ONLINE, dob: dateToDb('1998-02-03'), createdAt: new Date('2025-01-01T00:00:00Z') });
    const r0 = (await admin.get('/api/n8n-rules').expect(200)).body; await setRules({ chiGuiTuNgay: '2026-01-01' });
    const r = (await sched.post(`/api/class-form/${k}/nhap-danh-sach`).send({ text: 'Nhập Từ Excel\t03/02/1999\nHồ Sơ Cũ\t03/02/1998', apply: true }).expect(201)).body;
    expect(r.message).toContain('Link học online sẽ gửi cho 1 học viên'); expect(r.message).toContain('1 học viên không thuộc diện gửi tự động');
    expect(await cho(a)).toHaveLength(1); expect(await cho(cu)).toHaveLength(0); expect(await hang(cu)).toHaveLength(1);
    await setRules({ chiGuiTuNgay: r0.chiGuiTuNgay ?? '' });
    const a1 = await mkHv('Hạng A1', '0955660043', { ...ONLINE, licenseClass: 'A1', classId: await mkLop('Lớp A1', 3, { licenseClass: 'A1' }) }), xong = await mkHv('Lớp Xong', '0955660044', { ...ONLINE, classId: await mkLop('Lớp Kết Thúc', 3, { status: 'Đã kết thúc' }) });
    await jobs(); expect(await tin(a1)).toHaveLength(0); expect(await tin(xong)).toHaveLength(0);
  });

  it('nút gửi tay vẫn dùng được; xem trước danh sách tin không tạo tin', async () => {
    const a = await mkHv('Gửi Tay', '0955660051', ONLINE);
    await sched.post(`/api/students/${a}/online-info`).expect(201); expect(await tin(a)).toHaveLength(1);
    const k = await mkLop('Khóa Xem Trước', 3), b = await mkHv('Xem Trước', '0955660052', { ...ONLINE, classId: k });
    await admin.get('/api/tin-zalo').catch(() => undefined); await get(`/api/n8n/viec-can-nhan?ngay=${addDays(nowVN().date, 1)}`).expect(200); expect(await tin(b)).toHaveLength(0);
  });

  it('chưa có khóa nhưng hồ sơ có trường: gửi theo hồ sơ; khóa chưa chọn trường vẫn theo hồ sơ; đổi trường trong hồ sơ làm link đổi thì gửi lại đúng một lần', async () => {
    const a = await mkHv('Theo Hồ Sơ', '0955660061', { ...ONLINE, cccd: '079300005678', data: { truong_id: 3 } });
    const v = mine(await jobs(), a, 'thong_bao'); expect(v).toHaveLength(1); expect(v[0].kenh_gui).toBe('chi_oa');
    expect(v[0].du_lieu).toMatchObject({ loai_tin: 'link_treo_gio', truong: 'Tây Đô', link: TD, ten_dang_nhap: 'số CCCD của bạn (…5678)', mat_khau: '123456' });
    expect(v[0].du_lieu.tin_nhan).toContain(TD); expect(v[0].du_lieu.tin_nhan).not.toContain('•'); expect(JSON.stringify(v[0].du_lieu)).not.toContain('079300005678');
    await post('/api/n8n/da-gui', { request_id: rid(), ma_viec: v[0].ma_viec, hv_id: hv(a), kenh: 'zbs', ok: true }).expect(200); expect(await hang(a)).toHaveLength(0);
    await luu(await mkLop('Khóa Theo Hồ Sơ', 0), { hoc_vien_ids: [a] }); expect(await cho(a)).toHaveLength(0); expect(await tin(a)).toHaveLength(1);   // link không đổi
    await prisma.student.update({ where: { id: a }, data: { data: { truong_id: 2 } } });
    expect((await cho(a)).map((t) => t.noi_dung.includes(VT))).toEqual([true]); await jobs(); expect(await tin(a)).toHaveLength(2);
    // học viên xóa thông báo trong ứng dụng: không gửi lại
    const w = mine(await jobs(), a, 'thong_bao')[0]; await post('/api/n8n/da-gui', { request_id: rid(), ma_viec: w.ma_viec, hv_id: hv(a), kenh: 'oa', ok: true }).expect(200);
    await prisma.notification.deleteMany({ where: { recipientId: a } }); expect(await cho(a)).toHaveLength(0);
  });

  it('tin link là việc riêng với tin khác; n8n báo chưa quan tâm OA thì tin nằm lại "Cần báo Zalo" kèm lý do, không trả lại mỗi ngày', async () => {
    const a = await mkHv('Chưa Quan Tâm', '0955660071', { ...ONLINE, data: { truong_id: 3 } }); await jobs();
    const t = await prisma.zaloTask.findFirstOrThrow({ where: { studentId: a, status: 'pending' } }), khac = { type: 'other_notice', title: 'Thông báo nghỉ lễ', message: 'Trung tâm nghỉ một ngày.', at: new Date().toISOString(), key: 'khac-1' };
    await prisma.zaloTask.update({ where: { id: t.id }, data: { items: [...(t.items as any[]), khac] as any } });
    const v = mine(await jobs(), a, 'thong_bao'), lk = v.find((x) => x.du_lieu.loai_tin), kh = v.find((x) => !x.du_lieu.loai_tin);
    expect(v).toHaveLength(2); expect(lk.ma_viec).not.toBe(kh.ma_viec); expect(lk.du_lieu.cac_tin).toHaveLength(1); expect(kh.du_lieu.tin_nhan).not.toContain(TD); expect(kh.du_lieu).not.toHaveProperty('link');
    await post('/api/n8n/da-gui', { request_id: rid(), ma_viec: lk.ma_viec, hv_id: hv(a), trang_thai: 'bo_qua', ly_do: 'khong_quan_tam_oa' }).expect(200);
    await post('/api/n8n/da-gui', { request_id: rid(), ma_viec: kh.ma_viec, hv_id: hv(a), kenh: 'oa', ok: true }).expect(200);   // gửi được tin khác không làm mất tin link
    expect(await hang(a)).toHaveLength(1); expect(mine(await jobs(), a, 'thong_bao')).toHaveLength(0);
    const xem = async () => (await sched.get('/api/zalo-tasks').expect(200)).body.items.find((x: any) => x.studentId === a);
    expect((await xem()).tuDong).toMatchObject({ state: 'can_gui_tay', nhan: 'Chưa quan tâm OA' }); expect((await xem()).count).toBe(1);
    // tin quá 36 giờ vẫn còn đúng lý do; nhân viên bấm "Đã báo" thì 7 ngày sau mới hỏi tài khoản
    const it = (await prisma.zaloTask.findUniqueOrThrow({ where: { id: t.id } })).items as any[]; await prisma.zaloTask.update({ where: { id: t.id }, data: { items: it.map((x) => ({ ...x, at: new Date(Date.now() - 50 * 3600e3).toISOString() })) as any } });
    expect((await xem()).tuDong).toMatchObject({ nhan: 'Chưa quan tâm OA' });
    await setRules({ tkTreoGio: { enabled: true, link: 'https://treo-gio.example.vn', chiHoSo: hv(a) } });
    const hoi = async () => mine(await jobs(), a, 'hoi_tk_treo_gio'); expect(await hoi()).toHaveLength(0);
    await sched.post(`/api/zalo-tasks/${t.id}/done`).send({}).expect(201); expect(await hoi()).toHaveLength(0);
    await prisma.zaloTask.update({ where: { id: t.id }, data: { doneAt: new Date(Date.now() - 7 * 86400e3) } }); expect(await hoi()).toHaveLength(1);
    await setRules({ tkTreoGio: { enabled: false } });
  });

  it('tắt "Gửi kèm mật khẩu": tin và du_lieu không có mật khẩu', async () => {
    await setRules({ xacNhanLich: { guiMatKhauKhaiGiang: false } });
    const a = await mkHv('Không Mật Khẩu', '0955660081', { ...ONLINE, data: { truong_id: 3 } }), d = mine(await jobs(), a, 'thong_bao')[0].du_lieu;
    expect(d).not.toHaveProperty('mat_khau'); expect(d.tin_nhan).toContain('Mật khẩu: trung tâm gửi riêng cho bạn'); expect(JSON.stringify(d)).not.toContain('123456');
    await setRules({ xacNhanLich: { guiMatKhauKhaiGiang: true } });
  });

  it('loại tin đang tắt: chỉ hồ sơ thử tự nhận, nhân viên được báo rõ; tin đang chờ bị thu lại; bật lên thì mọi người đã biết trường nhận', async () => {
    const cho0 = await mkHv('Đang Chờ', '0955660091', { ...ONLINE, data: { truong_id: 3 } }); expect(await cho(cho0)).toHaveLength(1);
    await setBat({ link_treo_gio: false });
    const a = await mkHv('Học Viên Thật', '0955660092', ONLINE), th = await mkHv('Hồ Sơ Thử', '0955660093', { ...ONLINE, data: { truong_id: 2, hoSoThu: true } }), k = await mkLop('Khóa Khi Tắt', 3);
    expect(await luu(k, { hoc_vien_ids: [a] })).toContain('đang tắt nên chưa tự gửi cho 1 học viên');
    expect(await cho(a)).toHaveLength(0); expect(await tin(a)).toHaveLength(0); expect(await cho(cho0)).toHaveLength(0); expect(await hang(cho0)).toHaveLength(0);
    expect(mine(await jobs(), th, 'thong_bao')[0].du_lieu).toMatchObject({ loai_tin: 'link_treo_gio', truong: 'Vị Thanh' });
    await sched.post(`/api/students/${a}/online-info`).expect(201); expect(mine(await jobs(), a, 'thong_bao')[0].du_lieu).toMatchObject({ loai_tin: 'link_treo_gio', truong: 'Tây Đô' });   // nút gửi tay vẫn dùng được
    await setBat({ link_treo_gio: true }); expect(await cho(cho0)).toHaveLength(1); expect(await cho(a)).toHaveLength(1); expect(await tin(a)).toHaveLength(1);
  });

  it('nhắc chọn trường ở việc hôm nay, danh sách học viên và bộ lọc; chọn trường xong thì hết nhắc', async () => {
    const a = await mkHv('Thiếu Trường', '0955660101', ONLINE), b = await mkHv('Không Học Online', '0955660102', { curriculumSnapshot: { rows: [row('san_tho', 4, 'buoi')] } });
    const loc = async () => ((await sched.get('/api/students?truong=chua&limit=100').expect(200)).body.items as any[]).map((x) => x.id);
    const muc = async () => ((await sched.get('/api/inbox').expect(200)).body.sections as any[]).find((x) => x.key === 'chua-truong');
    expect(await loc()).toContain(a); expect(await loc()).not.toContain(b); const n = (await muc()).count; expect(n).toBeGreaterThan(0);
    expect(((await sched.get('/api/students?q=Thiếu Trường').expect(200)).body.items[0]).thieuTruong).toBe(true);
    await prisma.student.update({ where: { id: a }, data: { data: { truong_id: 1 } } }); expect(await loc()).not.toContain(a); expect((await muc())?.count ?? 0).toBe(n - 1);
  });
});
