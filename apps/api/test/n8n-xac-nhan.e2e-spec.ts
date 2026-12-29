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
const task = (studentId: number, items: any[]) => prisma.zaloTask.create({ data: { studentId, reason: 'no_push', items: items as any } });
const tin = (title: string, message: string, key: string) => ({ type: 'schedule', title, message, at: new Date().toISOString(), key });

describe('X1: chỉ gửi lịch mới, gỡ tin của buổi cũ', () => {
  it('thong_bao: tin của buổi đã đổi/hủy bị bỏ; chỉ còn tin buổi mới (kèm ma_buoi); tin hủy của buổi đã có buổi thay thế cũng bỏ', async () => {
    const a = await mkHv('HV Đổi Lịch A', '0955880001'), d1 = addDays(nowVN().date, 5), d2 = addDays(nowVN().date, 7);
    await prisma.session.create({ data: { type: 'Thực hành', category: 'duong_truong', date: dateToDb(d2), startTime: '13:00', endTime: '17:00', studentId: a, teacherId: ids.gv, vehicleId: ids.xe, location: 'Văn phòng' } });
    await task(a, [
      tin('Lịch học thực hành mới', `Thực hành đường trường (DAT): ${dmy(d1)}, 07:00–08:00. Giáo viên: Thầy An`, 'k-old-new'),
      tin('Lịch học đã hủy', `Buổi Thực hành đường trường (DAT) ngày ${dmy(d1)} 07:00–08:00 đã được hủy.`, 'k-old-cancel'),
      tin('Giờ học đã được xếp', `Lịch chính thức: Thực hành đường trường (DAT) ${dmy(d2)} · 13:00–17:00 · GV Thầy Dũng`, 'k-new'),
    ]);
    const j = ((await get('/api/n8n/viec-can-nhan').expect(200)).body.viec as any[]).filter((v) => v.hv_id === hv(a) && v.loai === 'thong_bao');
    expect(j).toHaveLength(1);
    expect(j[0].du_lieu.cac_tin.map((x: any) => x.tieu_de)).toEqual(['Giờ học đã được xếp']);
    expect(j[0].du_lieu.cac_tin[0].ma_buoi).toBe(buoiCode('dat', hv(a), d2, '13:00'));
    expect(j[0].du_lieu.tin_nhan).toContain('13:00'); expect(j[0].du_lieu.tin_nhan).not.toContain('07:00');
    // học viên chỉ có tin hủy của buổi họ đã biết (không có tin mới thay thế): vẫn báo
    const b = await mkHv('HV Chỉ Hủy B', '0955880002');
    await task(b, [tin('Lịch học đã hủy', `Buổi Thực hành sân thô ngày ${dmy(d1)} 08:00–09:30 đã được hủy.`, 'k-cancel-only')]);
    const jb = ((await get('/api/n8n/viec-can-nhan').expect(200)).body.viec as any[]).filter((v) => v.hv_id === hv(b) && v.loai === 'thong_bao');
    expect(jb).toHaveLength(1); expect(jb[0].du_lieu.cac_tin[0].tieu_de).toBe('Lịch học đã hủy');
  });
  it('nhân viên hủy buổi trên web: tin lịch chưa gửi của buổi đó được gỡ khỏi hàng đợi "Cần báo Zalo"', async () => {
    const c = await mkHv('HV Nhân Viên Hủy C', '0955880003'), d = addDays(nowVN().date, 6);
    const s = await prisma.session.create({ data: { type: 'Thực hành', category: 'duong_truong', date: dateToDb(d), startTime: '09:00', endTime: '10:00', studentId: c, teacherId: ids.gv, vehicleId: ids.xe } });
    const t = await task(c, [tin('Lịch học thực hành mới', `Thực hành đường trường (DAT): ${dmy(d)}, 09:00–10:00. Giáo viên: Thầy Dũng`, 'k-c-new')]);
    await admin.delete(`/api/sessions/${s.id}`).expect(200);
    expect(await until(async () => (await prisma.zaloTask.findUnique({ where: { id: t.id } }))!.status === 'skipped')).toBe(true);   // tin mới của buổi đã hủy và tin "đã hủy" (học viên chưa từng biết buổi này) đều gỡ
  });
});

describe('X2: tin xác nhận đăng ký / đổi / hủy', () => {
  const setup = async () => { await new Promise((r) => setTimeout(r, 600)); gotHooks.length = 0;   // chờ việc nền (tin hủy của buổi vừa xóa ở test trước) chạy xong rồi mới bật lại
    hookStatus = 200; await setRules({ loaiBat: { xac_nhan_lich: true }, xacNhanLich: { dangKy: true, doi: true, huy: true, webhook: `http://127.0.0.1:${hookPort}/hook` }, tuHuyDoi: { bat: true, chiHoSo: '' } }); };
  let L = 0, doneRow: any;
  it('cài đặt: mặc định tắt, kênh chi_oa_bo_qua; webhook sai bị từ chối; tắt thì chọn buổi trên link không gọi webhook', async () => {
    const r = (await admin.get('/api/n8n-rules').expect(200)).body;
    expect(r.loaiBat.xac_nhan_lich).toBe(false); expect(r.kenhGui.xac_nhan_lich).toBe('chi_oa_bo_qua'); expect(r.xacNhanLich).toEqual({ dangKy: true, doi: true, huy: true, webhook: '', webhookHoSoMoi: '', webhookKhoa: '', hoSoMoiTu: '', chaoGiuNgay: 3, guiMatKhauKhaiGiang: false });
    expect((await admin.put('/api/n8n-rules').send({ xacNhanLich: { webhook: 'http://10.0.0.5/x' } }).expect(400)).body.message).toContain('webhook');
    L = await mkHv('HV Xác Nhận L', '0955880010', { curriculumSnapshot: { rows: [row('duong_truong', 4, 'gio')] } as any, data: { theory: { startDate: addDays(nowVN().date, -40), endDate: addDays(nowVN().date, -3) } } });
    await prisma.zaloContact.create({ data: { userId: ZB, studentId: L, following: true } });
    gotHooks.length = 0; await setRules({ xacNhanLich: { webhook: `http://127.0.0.1:${hookPort}/hook` } });
    const b = await bookViaLink(L); expect(b.r.ok).toBe(true);
    await new Promise((r) => setTimeout(r, 400)); expect(gotHooks).toHaveLength(0);   // đang tắt
    expect(await prisma.xacNhanLich.count()).toBe(0);
    await admin.delete(`/api/sessions/${(await sessionOf(L))!.id}`).expect(200);
  });
  it('đăng ký trên link: webhook nhận ngay, đúng khóa và nội dung; ghi trạng thái da_gui; n8n báo API 2 thì xong', async () => {
    await setup();
    const b = await bookViaLink(L); expect(b.r.ok).toBe(true);
    expect(await until(() => gotHooks.length === 1)).toBe(true);
    const h = gotHooks[0]; expect(h.headers['x-schedule-key']).toBe(KEY);
    expect(h.body).toMatchObject({ loai: 'xac_nhan_lich', su_kien: 'dang_ky', nguon: 'link', kenh_gui: 'chi_oa_bo_qua', hv_id: hv(L), ho_ten: 'HV Xác Nhận L', sdt: '0955880010', zalo_id: ZB, ho_so_thu: false });
    expect(h.body.buoi_moi).toMatchObject({ loai: 'dat', ten_loai: 'DAT', ngay: b.date, giao_vien: 'Thầy Dũng', xe: '65A-348.36' }); expect(h.body.buoi_cu).toBeUndefined();
    expect(h.body.ma_viec).toMatch(new RegExp(`^xac_nhan_lich:${hv(L)}:dang_ky-${h.body.buoi_moi.ma_buoi}-[0-9a-z]{5}$`)); expect(h.body.request_id).toBe(`xn-dang_ky-${hv(L)}-${h.body.buoi_moi.ma_buoi}-${h.body.ma_viec.slice(-5)}`);
    expect(await until(async () => (await prisma.xacNhanLich.findUnique({ where: { maViec: h.body.ma_viec } }))?.status === 'da_gui')).toBe(true);
    expect((await get('/api/n8n/viec-can-nhan').expect(200)).body.viec.filter((v: any) => v.loai === 'xac_nhan_lich')).toHaveLength(0);   // đã gửi webhook: không đưa vào API 1
    await post('/api/n8n/da-gui', { request_id: rid(), ma_viec: h.body.ma_viec, hv_id: hv(L), kenh: 'oa', ok: true }).expect(200);
    expect((await prisma.xacNhanLich.findUnique({ where: { maViec: h.body.ma_viec } }))!.status).toBe('xong');
  });
  it('tự đổi qua Zalo (L3) rồi chọn buổi mới trên link: MỘT tin "doi" có buoi_cu và buoi_moi; L2/L3 trả gui_xac_nhan', async () => {
    gotHooks.length = 0;
    const cu = (await sessionOf(L))!, cuDate = dbToDateStr(cu.date), maCu = buoiCode('dat', hv(L), cuDate, cu.startTime);
    const r = (await post('/api/n8n/doi-buoi', { request_id: rid(), hv_id: hv(L), ma_buoi: maCu, zalo_id: ZB }).expect(200)).body;
    expect(r.ok).toBe(true); expect(r.gui_xac_nhan).toBe(true);
    await new Promise((x) => setTimeout(x, 300)); expect(gotHooks).toHaveLength(0);   // hủy qua Zalo: n8n tự trả lời, không webhook
    const b = await bookViaLink(L); expect(b.r.ok).toBe(true);
    expect(await until(() => gotHooks.length === 1)).toBe(true);
    expect(gotHooks[0].body).toMatchObject({ su_kien: 'doi', nguon: 'link', buoi_cu: { ma_buoi: maCu, giao_vien: 'Thầy Dũng' }, buoi_moi: { ngay: b.date } });
    expect(gotHooks[0].body.ma_viec).toMatch(new RegExp(`^xac_nhan_lich:${hv(L)}:doi-${gotHooks[0].body.buoi_moi.ma_buoi}-[0-9a-z]{5}$`));
    // chọn thêm buổi nữa thì chỉ là đăng ký mới (mốc đổi đã dùng)
    expect(((await prisma.student.findUnique({ where: { id: L } }))!.data as any).doiCho ?? {}).toEqual({});
  });
  it('nhân viên hủy buổi trên web: webhook "huy" có buoi_cu; tắt công tắc con "huy" thì không gửi; khi bật kênh oa_zbs vẫn trả kenh_gui đúng', async () => {
    gotHooks.length = 0; const s = (await sessionOf(L))!, ma = buoiCode('dat', hv(L), dbToDateStr(s.date), s.startTime);
    await setRules({ xacNhanLich: { huy: false } });
    await prisma.session.create({ data: { type: 'Thực hành', category: 'duong_truong', date: dateToDb(addDays(nowVN().date, 9)), startTime: '10:00', endTime: '11:00', studentId: L, teacherId: ids.gv, vehicleId: ids.xe } }).then((x) => admin.delete(`/api/sessions/${x.id}`).expect(200));
    await new Promise((x) => setTimeout(x, 300));   expect(gotHooks).toHaveLength(0);
    await setRules({ xacNhanLich: { huy: true }, kenhGui: { xac_nhan_lich: 'oa_zbs' } });
    await admin.delete(`/api/sessions/${s.id}`).expect(200);
    expect(await until(() => gotHooks.length === 1)).toBe(true);
    expect(gotHooks[0].body).toMatchObject({ su_kien: 'huy', nguon: 'nhan_vien', kenh_gui: 'oa_zbs', buoi_cu: { ma_buoi: ma } }); expect(gotHooks[0].body.buoi_moi).toBeUndefined();
    await setRules({ kenhGui: { xac_nhan_lich: 'chi_oa_bo_qua' } });
  });
  it('webhook lỗi: thử lại 3 lần rồi đưa vào API 1 với cùng ma_viec; n8n báo API 2 thì hết; tin lịch cùng buổi không lọt vào thong_bao', async () => {
    gotHooks.length = 0; hookStatus = 503;
    const b = await bookViaLink(L); expect(b.r.ok).toBe(true);
    const s = (await sessionOf(L))!, ma = buoiCode('dat', hv(L), dbToDateStr(s.date), s.startTime);
    const okk = await until(async () => (await prisma.xacNhanLich.count({ where: { studentId: L, suKien: 'dang_ky', status: 'api1' } })) === 1, 6000);
    expect(okk).toBe(true);
    const maViec = (await prisma.xacNhanLich.findFirst({ where: { studentId: L, suKien: 'dang_ky', status: 'api1' } }))!.maViec; expect(maViec).toMatch(new RegExp(`^xac_nhan_lich:${hv(L)}:dang_ky-${ma}-[0-9a-z]{5}$`));
    expect(gotHooks.length).toBe(3); expect((await prisma.xacNhanLich.findUnique({ where: { maViec } }))).toMatchObject({ attempts: 3, lastError: expect.stringContaining('503') });
    const j = ((await get('/api/n8n/viec-can-nhan').expect(200)).body.viec as any[]).filter((v) => v.loai === 'xac_nhan_lich');
    expect(j).toHaveLength(1); expect(j[0]).toMatchObject({ ma_viec: maViec, hv_id: hv(L), zalo_id: ZB, kenh_gui: 'chi_oa_bo_qua', du_lieu: { su_kien: 'dang_ky', nguon: 'link', buoi_moi: { ma_buoi: ma } } });
    // tin "Giờ học đã được xếp" của đúng buổi này không được đưa thêm vào thong_bao (đã có tin xác nhận)
    await task(L, [tin('Giờ học đã được xếp', `Lịch chính thức: Thực hành đường trường (DAT) ${dmy(dbToDateStr(s.date))} · ${s.startTime}–${s.endTime}`, 'k-dup')]);
    expect(((await get('/api/n8n/viec-can-nhan').expect(200)).body.viec as any[]).filter((v) => v.hv_id === hv(L) && v.loai === 'thong_bao')).toHaveLength(0);
    await post('/api/n8n/da-gui', { request_id: rid(), ma_viec: maViec, hv_id: hv(L), trang_thai: 'bo_qua', ly_do: 'khong_quan_tam_oa' }).expect(200);
    expect(((await get('/api/n8n/viec-can-nhan').expect(200)).body.viec as any[]).filter((v) => v.loai === 'xac_nhan_lich')).toHaveLength(0);
    expect((await prisma.xacNhanLich.findUnique({ where: { maViec } }))!.status).toBe('xong');
  });
  it('chưa nhập địa chỉ webhook: vào API 1 ngay (không gọi ra ngoài); môi trường thử chỉ cho hồ sơ thử', async () => {
    await setRules({ xacNhanLich: { webhook: '' } }); gotHooks.length = 0; hookStatus = 200;
    const m = await mkHv('HV Không Webhook M', '0955880011', { curriculumSnapshot: { rows: [row('duong_truong', 4, 'gio')] } as any, data: { theory: { startDate: addDays(nowVN().date, -40), endDate: addDays(nowVN().date, -3) } } });
    expect((await bookViaLink(m)).r.ok).toBe(true);
    expect(await until(async () => (await prisma.xacNhanLich.count({ where: { studentId: m, status: 'api1' } })) === 1)).toBe(true);
    expect(gotHooks).toHaveLength(0);
    await admin.put('/api/test-env').send({ enabled: true, hoSo: 'khongco', chanPush: false }).expect(200);
    const n = await mkHv('HV Ngoài Thử N', '0955880012', { curriculumSnapshot: { rows: [row('duong_truong', 4, 'gio')] } as any, data: { theory: { startDate: addDays(nowVN().date, -40), endDate: addDays(nowVN().date, -3) } } });
    await prisma.session.create({ data: { type: 'Thực hành', category: 'duong_truong', date: dateToDb(addDays(nowVN().date, 11)), startTime: '10:00', endTime: '11:00', studentId: n, teacherId: ids.gv, vehicleId: ids.xe } }).then((x) => admin.delete(`/api/sessions/${x.id}`).expect(200));
    await new Promise((x) => setTimeout(x, 300)); expect(await prisma.xacNhanLich.count({ where: { studentId: n } })).toBe(0);
    await admin.put('/api/test-env').send({ enabled: false, hoSo: '', chanPush: false }).expect(200);
  });
});
function dbToDateStr(d: Date) { return d.toISOString().slice(0, 10); }

describe('Chọn lịch DAT theo tuần (link học viên tự đặt)', () => {
  it('trang chọn chỉ hiện khoảng tuần, mỗi tuần tối đa 1 buổi (BE chặn buổi thứ 2), tắt lại thì như cũ', async () => {
    const M = await mkHv('HV Chọn Theo Tuần', '0955880099', { curriculumSnapshot: { rows: [row('duong_truong', 40, 'gio')] } as any, data: { theory: { startDate: addDays(nowVN().date, -40), endDate: addDays(nowVN().date, -3) } } });
    const ws = weekStart(nowVN().date), from = addDays(ws, 7), until = addDays(ws, 13);
    await admin.put('/api/practice/config').send({ tuanDat: { bat: true, soBuoi: 1, ngayMoi: [5], hienThi: 'tuan_sau' } }).expect(200);
    const t = (await get(`/api/n8n/link-thuc-hanh?hv_id=${hv(M)}&cat=dat`).expect(200)).body.t as string;
    const info = (await n8n().get(`/api/san-tho-public/${t}?cat=duong_truong`).expect(200)).body;
    expect(info).toMatchObject({ state: 'open', from, until, tuan: { so_buoi: 1, tu: from, den: until }, maxPick: 1 });
    const days = (await n8n().get(`/api/san-tho-public/${t}/days?cat=duong_truong`).expect(200)).body.days as any[];
    expect(days.length).toBeGreaterThan(1); expect(days.every((d) => d.date >= from && d.date <= until)).toBe(true);
    const part = (d: any) => `${d.date}|${d.items[0].start < '12:00' ? 'sang' : d.items[0].start < '17:00' ? 'chieu' : 'toi'}`;
    const r = (await n8n().post(`/api/san-tho-public/${t}/book-parts`).send({ cat: 'duong_truong', parts: [part(days[0]), part(days[1])] }).expect(201)).body;
    expect(r.ok).toBe(1); expect(r.results.find((x: any) => !x.ok).message).toMatch(/đã có đủ 1 buổi/);
    expect((await n8n().get(`/api/san-tho-public/${t}?cat=duong_truong`).expect(200)).body).toMatchObject({ maxPick: 0, maxReason: 'tuan' });
    // Đổi qua L3 (buổi cũ ở tuần KHÁC): tuần đã đủ thì vẫn không cho chọn; buổi cũ CÙNG tuần thì cho chọn 1
    const setCho = async (date: string) => { const cur: any = (await prisma.student.findUniqueOrThrow({ where: { id: M } })).data; await prisma.student.update({ where: { id: M }, data: { data: { ...cur, doiCho: { dat: { den: addDays(nowVN().date, 7), cu: { date, start: '07:30', end: '11:00', type: 'Thực hành', category: 'duong_truong' } } } } } }); };
    await setCho(addDays(from, -3));
    const full = (await n8n().get(`/api/san-tho-public/${t}?cat=duong_truong`).expect(200)).body;
    expect(full).toMatchObject({ maxPick: 0, maxReason: 'tuan' }); expect(full.note).not.toMatch(/CÒN ĐĂNG KÝ THÊM/);
    const r4 = (await n8n().post(`/api/san-tho-public/${t}/book-parts`).send({ cat: 'duong_truong', parts: [part(days[1])] }).expect(201)).body;   // vào link vẫn không đặt được buổi vượt tuần
    expect(r4.ok).toBe(0); expect(r4.results[0].message).toMatch(/đã có đủ 1 buổi/);
    await setCho(addDays(from, 2));
    expect((await n8n().get(`/api/san-tho-public/${t}?cat=duong_truong`).expect(200)).body.maxPick).toBe(1);
    await setCho('2000-01-01');
    // 2.1: 2 buổi/tuần nhưng mỗi ngày tối đa 1 buổi: 2 khối cùng ngày thì nhận 1
    await admin.put('/api/practice/config').send({ tuanDat: { bat: true, soBuoi: 2, ngayMoi: [5], hienThi: 'tuan_sau', moiNgay1: true } }).expect(200);
    const d2 = days.find((d) => d.date !== days[0].date && d.items.length >= 2);
    if (d2) {
      const p = (st: string) => `${d2.date}|${st < '12:00' ? 'sang' : st < '17:00' ? 'chieu' : 'toi'}`;
      const r2 = (await n8n().post(`/api/san-tho-public/${t}/book-parts`).send({ cat: 'duong_truong', parts: [p(d2.items[0].start), p(d2.items[1].start)] }).expect(201)).body;
      expect(r2.ok).toBe(1); expect(r2.results.find((x: any) => !x.ok).message).toMatch(/mỗi ngày tối đa 1 buổi/);
    }
    await admin.put('/api/practice/config').send({ tuanDat: { bat: false } }).expect(200);
    const off = (await n8n().get(`/api/san-tho-public/${t}?cat=duong_truong`).expect(200)).body;
    expect(off.tuan).toBeNull(); expect(off.from).toBe(nowVN().date); expect(off.maxPick).toBeGreaterThan(0);
  });
});
