import { TEST_DB } from './test-db'; // phải import đầu tiên: đổi DATABASE_URL sang database _test
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import http from 'http';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.config';
import { hashPassword } from '../src/auth/auth.service';
import { PROGRESS_ALERT_TITLE } from '../src/common/progress-alert';
import { addDays, dateToDb, nowVN } from '../src/common/time';

/** Trang "Báo khách qua Zalo": mục đích từng tin, tình trạng gửi (n8n sẽ gửi / cần gửi tay), bộ lọc + số đếm, nút Gửi ngay (OA / ZBS có xác nhận phí). */
const PW = 'Mat-khau-test-1', KEY = 'khoa-thu-nghiem-n8n-bao-zalo';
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
let rq = 0; const rid = () => `req-bz-${Date.now()}-${++rq}`;
const hv = (id: number) => id.toString(36);
const got: any[] = []; let server: http.Server, port = 0, reply: { status: number; body: any } = { status: 200, body: { ok: true, kenh: 'oa' } };
const mkHv = async (name: string, phone: string, extra: Record<string, any> = {}) => (await prisma.student.create({ data: { fullName: name, status: 'Đang học', licenseClass: 'B', phone, ...extra } })).id;
const task = async (studentId: number, items: any[]) => (await prisma.zaloTask.create({ data: { studentId, reason: 'no_push', items: items as any } })).id;
const ago = (h: number) => new Date(Date.now() - h * 3600e3).toISOString();
const it_ = (type: string, title: string, message: string, key: string, at = new Date().toISOString()) => ({ type, title, message, at, key });
const list = async (q = '') => (await admin.get(`/api/zalo-tasks${q}`).expect(200)).body;
const byId = (b: any, id: number) => b.items.find((x: any) => x.id === id);

beforeAll(async () => {
  process.env.WEB_ORIGIN = 'http://localhost:3000'; process.env.N8N_GUI_NHANH_TIMEOUT_MS = '3000';
  server = http.createServer((req, res) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { got.push({ headers: req.headers, body: JSON.parse(b || '{}') }); res.statusCode = reply.status; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(reply.body)); }); });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r)); port = (server.address() as any).port;
  await truncateAll();
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = configureApp(mod.createNestApplication());
  await app.init(); await app.listen(0);
  const st = await prisma.staff.create({ data: { fullName: 'Quản trị', role: 'admin', superAdmin: true } });
  await prisma.account.create({ data: { username: 'admin', passwordHash: hashPassword(PW), role: 'admin', entityId: st.id } });
  admin = request.agent(app.getHttpServer());
  await admin.post('/api/auth/login').send({ username: 'admin', password: PW }).expect(200);
  await admin.put('/api/n8n-hook/key').send({ key: KEY }).expect(200);
  ids.sl = (await prisma.staff.create({ data: { fullName: 'Chị Lan', role: 'sap_lich' } })).id;
  ids.a = await mkHv('HV Lịch Mới', '0911000001');
  ids.b = await mkHv('HV Bảo Lưu', '0911000002', { status: 'Bảo lưu' });
  ids.c = await mkHv('HV Nợ Phí', '0911000003', { ownerId: ids.sl });
  ids.d = await mkHv('HV Tin Cũ', '0911000004');
  ids.e = await mkHv('HV Tiến Độ', '0911000005');
  ids.ta = await task(ids.a, [it_('schedule', 'Lịch học mới', 'Buổi thực hành sân thô 25/12 7:00', 'a1')]);
  ids.tb = await task(ids.b, [it_('schedule', 'Lịch học mới', 'Buổi 26/12', 'b1')]);
  ids.tc = await task(ids.c, [it_('debt', 'Nhắc học phí', 'Còn nợ 2.000.000đ', 'c1')]);
  ids.td = await task(ids.d, [it_('schedule', 'Đổi lịch học', 'Buổi đổi sang 27/12', 'd1', ago(72))]);
  ids.te = await task(ids.e, [it_('schedule', PROGRESS_ALERT_TITLE, 'Em còn thiếu 2 buổi sân thô', 'e1')]);
});
afterAll(async () => { await app?.close(); server?.close(); await prisma.$disconnect(); });

describe('Danh sách: mục đích tin, tình trạng gửi, số đếm, bộ lọc', () => {
  it('mỗi việc có nhóm + mục đích tin và tình trạng gửi đúng luồng n8n', async () => {
    const b = await list();
    expect(byId(b, ids.ta).tin[0]).toMatchObject({ nhom: 'lich_moi', nhan: 'Lịch học mới', tieu_de: 'Lịch học mới' });
    expect(byId(b, ids.ta).tin[0].muc_dich).toMatch(/lịch học/);
    expect(byId(b, ids.ta).tuDong.state).toBe('cho_n8n');
    expect(byId(b, ids.tb).tuDong).toMatchObject({ state: 'can_gui_tay' }); expect(byId(b, ids.tb).tuDong.note).toMatch(/Đang học hoặc Chờ thi/);
    expect(byId(b, ids.tc).nhom).toEqual(['hoc_phi']);
    expect(byId(b, ids.td)).toMatchObject({ nhom: ['doi_lich'], tuDong: { state: 'can_gui_tay' } }); expect(byId(b, ids.td).tuDong.note).toMatch(/36 giờ/);
    expect(byId(b, ids.te)).toMatchObject({ nhom: ['tien_do'], giaZbs: expect.any(Number) });
    expect(byId(b, ids.ta).giaZbs).toBeNull();   // lịch học mới chưa có mẫu ZBS
    expect(b.counts).toMatchObject({ total: 5, can_gui_tay: 2, cho_n8n: 3, loai: { lich_moi: 2, hoc_phi: 1, doi_lich: 1, tien_do: 1, huy_lich: 0 } });
    expect(b.items.slice(0, 2).map((x: any) => x.tuDong.state)).toEqual(['can_gui_tay', 'can_gui_tay']);   // cần gửi tay lên đầu
    expect(b.guiNhanh).toBe(false);
    expect((await admin.get('/api/zalo-tasks/count').expect(200)).body).toEqual({ pending: 5, can_gui_tay: 2 });
  });

  it('Việc hôm nay chỉ nhắc báo tay người hệ thống không tự gửi (không để nhân viên gửi trùng)', async () => {
    const z = (await admin.get('/api/inbox').expect(200)).body.sections.find((x: any) => x.key === 'zalo');
    expect(z.count).toBe(2); expect(z.hint).toContain('Còn 3 người hệ thống sẽ tự gửi'); expect(z.more.args).toEqual({ tu_dong: 'can_gui_tay' });
  });
  it('lọc theo loại tin, tình trạng gửi, người phụ trách, tìm tên/SĐT/mã; số đếm giữ trên toàn bộ', async () => {
    expect((await list('?loai=hoc_phi')).items.map((x: any) => x.id)).toEqual([ids.tc]);
    expect((await list('?tu_dong=can_gui_tay')).items.map((x: any) => x.id).sort()).toEqual([ids.tb, ids.td].sort());
    expect((await list(`?owner=${ids.sl}`)).items.map((x: any) => x.id)).toEqual([ids.tc]);
    expect((await list(`?tim=${encodeURIComponent('tiến độ')}`)).items.map((x: any) => x.id)).toEqual([ids.te]);
    expect((await list('?tim=0911000004')).items.map((x: any) => x.id)).toEqual([ids.td]);
    const f = await list('?loai=lich_moi&tu_dong=cho_n8n');
    expect(f.items.map((x: any) => x.id)).toEqual([ids.ta]); expect(f.counts.total).toBe(5);
    expect((await list('?status=done')).items).toHaveLength(0);
  });

  it('n8n báo bỏ qua tin → việc chuyển "Cần gửi tay" kèm lý do', async () => {
    const v = (await n8n().get('/api/n8n/viec-can-nhan').set('x-schedule-key', KEY).expect(200)).body.viec.find((x: any) => x.loai === 'thong_bao' && x.hv_id === hv(ids.a));
    expect(v).toBeTruthy();
    await n8n().post('/api/n8n/da-gui').set('x-schedule-key', KEY).send({ request_id: rid(), ma_viec: v.ma_viec, hv_id: hv(ids.a), trang_thai: 'bo_qua', ly_do: 'khong_quan_tam_oa' }).expect(200);
    const t = byId(await list(), ids.ta);
    expect(t.tuDong.state).toBe('can_gui_tay'); expect(t.tuDong.note).toMatch(/không quan tâm OA/);
    expect((await admin.get('/api/zalo-tasks/count').expect(200)).body.can_gui_tay).toBe(3);
  });
});

describe('Nút Gửi ngay', () => {
  it('chưa có webhook → báo rõ, không đổi việc', async () => {
    expect((await admin.post(`/api/zalo-tasks/${ids.tc}/send`).send({ kenh: 'oa' }).expect(400)).body.message).toMatch(/webhook/);
  });

  it('OA: gọi webhook n8n kèm khóa và nội dung; thành công → Đã báo', async () => {
    await admin.put('/api/n8n-rules').send({ guiNhanhWebhook: `http://127.0.0.1:${port}/gui-nhanh` }).expect(200);
    expect((await list()).guiNhanh).toBe(true);
    got.length = 0; reply = { status: 200, body: { ok: true, kenh: 'oa' } };
    const r = (await admin.post(`/api/zalo-tasks/${ids.tc}/send`).send({ kenh: 'oa' }).expect(201)).body;
    expect(r).toMatchObject({ ok: true, kenh: 'oa' });
    expect(got).toHaveLength(1); expect(got[0].headers['x-schedule-key']).toBe(KEY);
    expect(got[0].body).toMatchObject({ nguon: 'bao_zalo', id: ids.tc, hv_id: hv(ids.c), ho_ten: 'HV Nợ Phí', sdt: '0911000003', loai: 'thong_bao', ma_viec: `bao_zalo:${hv(ids.c)}:${ids.tc}`, kenh: 'oa', cac_tin: [{ loai: 'debt', nhom: 'hoc_phi', tieu_de: 'Nhắc học phí' }] });
    expect(got[0].body.noi_dung).toMatch(/HV Nợ Phí/); expect(got[0].body.zbs).toBeUndefined();
    const t = await prisma.zaloTask.findUniqueOrThrow({ where: { id: ids.tc } });
    expect(t.status).toBe('done'); expect(t.note).toMatch(/OA bằng nút Gửi ngay/);
    await admin.post(`/api/zalo-tasks/${ids.tc}/send`).send({ kenh: 'oa' }).expect(404);   // đã báo thì không gửi lại
  });

  it('lỗi từ n8n → giữ Đang chờ, ghi lần gửi lỗi; n8n chuyển nhóm gửi tay cũng không tính là đã gửi', async () => {
    reply = { status: 200, body: { ok: false, loi: 'Hết hạn tương tác OA' } };
    expect((await admin.post(`/api/zalo-tasks/${ids.td}/send`).send({ kenh: 'oa' }).expect(201)).body).toMatchObject({ ok: false, loi: 'Hết hạn tương tác OA' });
    let t = byId(await list(), ids.td); expect(t.status).toBe('pending'); expect(t.lanGuiCuoi).toMatch(/Gửi OA lỗi lúc \d\d:\d\d: Hết hạn tương tác OA/);
    reply = { status: 500, body: {} };
    expect((await admin.post(`/api/zalo-tasks/${ids.td}/send`).send({ kenh: 'oa' }).expect(201)).body.loi).toMatch(/HTTP 500/);
    reply = { status: 200, body: { ok: true, kenh: 'gui_tay' } };
    expect((await admin.post(`/api/zalo-tasks/${ids.td}/send`).send({ kenh: 'oa' }).expect(201)).body.ok).toBe(false);
    t = await prisma.zaloTask.findUniqueOrThrow({ where: { id: ids.td } }); expect(t.status).toBe('pending'); expect(t.note).toMatch(/chuyển nhóm nhân viên/);
  });

  it('ZBS: loại tin chưa có mẫu → 400; chưa xác nhận phí → 400; đã xác nhận → gửi kèm mẫu và giá', async () => {
    got.length = 0; reply = { status: 200, body: { ok: true, kenh: 'zbs' } };
    expect((await admin.post(`/api/zalo-tasks/${ids.ta}/send`).send({ kenh: 'zbs', xac_nhan_phi: true }).expect(400)).body.message).toMatch(/chưa có mẫu ZBS/);
    expect((await admin.post(`/api/zalo-tasks/${ids.te}/send`).send({ kenh: 'zbs' }).expect(400)).body.message).toMatch(/xác nhận/);
    expect(got).toHaveLength(0);
    const gia = byId(await list(), ids.te).giaZbs;
    expect((await admin.post(`/api/zalo-tasks/${ids.te}/send`).send({ kenh: 'zbs', xac_nhan_phi: true }).expect(201)).body).toMatchObject({ ok: true, kenh: 'zbs' });
    expect(got[0].body).toMatchObject({ kenh: 'zbs', zbs: { mau: 'thong_bao_tien_do', gia } });
    expect((await prisma.zaloTask.findUniqueOrThrow({ where: { id: ids.te } })).note).toMatch(/ZBS bằng nút Gửi ngay/);
  });

  it('n8n báo chuyển nhóm gửi tay: việc vẫn chờ nhân viên (tin chưa tới học viên), không trả lại n8n', async () => {
    const sid = await mkHv('HV Đóng Qua n8n', '0911000009'), tid = await task(sid, [it_('schedule', 'Lịch học mới', 'Buổi 28/12', 'z1')]);
    const v = (await n8n().get('/api/n8n/viec-can-nhan').set('x-schedule-key', KEY).expect(200)).body.viec.find((x: any) => x.loai === 'thong_bao' && x.hv_id === hv(sid));
    await n8n().post('/api/n8n/da-gui').set('x-schedule-key', KEY).send({ request_id: rid(), ma_viec: v.ma_viec, hv_id: hv(sid), kenh: 'nhom', ok: true, loi: '', luc: new Date().toISOString() }).expect(200);
    const t = await prisma.zaloTask.findUniqueOrThrow({ where: { id: tid } });
    expect(t.status).toBe('pending'); expect(byId(await list(), tid).tuDong).toMatchObject({ state: 'can_gui_tay', nhan: 'n8n chuyển gửi tay' });
    expect((await n8n().get('/api/n8n/viec-can-nhan').set('x-schedule-key', KEY).expect(200)).body.viec.filter((x: any) => x.loai === 'thong_bao' && x.hv_id === hv(sid))).toHaveLength(0);
  });
});

describe('Tin đã qua ngày và buổi lý thuyết theo lịch cố định', () => {
  it('việc chỉ có tin về buổi đã diễn ra: Gửi ngay bị chặn, không tính cần gửi tay, mở danh sách thì tự chuyển Bỏ qua', async () => {
    const sid = await mkHv('HV Tin Qua Ngày', '0911000010'), d = addDays(nowVN().date, -3).split('-').reverse().join('/');
    const tid = await task(sid, [it_('reminder', 'Nhắc lịch học ngày mai', `Ngày mai (${d}) bạn có buổi sân thô 07:30–09:00`, 'p1', ago(80))]);
    const before = (await admin.get('/api/zalo-tasks/count').expect(200)).body.can_gui_tay;
    expect((await admin.post(`/api/zalo-tasks/${tid}/send`).send({ kenh: 'oa' }).expect(400)).body.message).toMatch(/đã diễn ra/);
    expect((await admin.get('/api/zalo-tasks/count').expect(200)).body.can_gui_tay).toBe(before);
    expect((await list()).items.map((x: any) => x.id)).not.toContain(tid);
    expect(await prisma.zaloTask.findUniqueOrThrow({ where: { id: tid } })).toMatchObject({ status: 'skipped', note: expect.stringContaining('buổi học đã qua') });
  });

  it('trang thử và "Lịch học sắp tới" (L1) thấy buổi lý thuyết của học viên lịch cố định (guest)', async () => {
    const sid = await mkHv('HV Lý Thuyết Cố Định', '0911000011', { data: { hoSoThu: true } }), ngay = addDays(nowVN().date, 4);
    const gv = await prisma.staff.create({ data: { fullName: 'Thầy Tùng', role: 'giao_vien', teacherType: 'Cả hai', specialty: 'B' } });
    await prisma.session.create({ data: { type: 'Lý thuyết', category: 'ly_thuyet', date: dateToDb(ngay), startTime: '09:30', endTime: '12:30', teacherId: gv.id, location: 'Phòng học A', data: { mode: 'offline', theory: true } as any, participants: { create: [{ studentId: sid, kind: 'guest' }] } } });
    const card = (await admin.get(`/api/n8n-gui-thu?hv_id=${hv(sid)}`).expect(200)).body;
    expect(card.hoc_vien.buoi_sap_toi).toEqual([expect.objectContaining({ loai: 'lt_truc_tiep', ngay, bat_dau: '09:30', ma_buoi: `lt-${hv(sid)}-${ngay.replace(/-/g, '')}-0930` })]);
    await admin.put('/api/n8n-rules').send({ tuHuyDoi: { bat: true, chiHoSo: '' } }).expect(200);
    const z = '42031734656904999' + sid; await prisma.zaloContact.create({ data: { userId: z, studentId: sid, following: true } });
    const l1 = (await n8n().get(`/api/n8n/hoc-vien?hv_id=${hv(sid)}&zalo_id=${z}`).set('x-schedule-key', KEY).expect(200)).body;
    const lt = (l1.buoi ?? []).find((x: any) => x.loai === 'lt_truc_tiep');
    expect(lt).toBeTruthy(); expect(lt.duoc_huy).toBe(false); expect(lt.ly_do_khong).toBeTruthy();
  });
});

describe('Nội dung gửi bỏ tin đã qua', () => {
  it('việc có tin đã qua + tin còn giá trị: nội dung soạn sẵn và Gửi ngay chỉ gồm tin còn giá trị', async () => {
    const sid = await mkHv('HV Tin Lẫn', '0911000012'), d = addDays(nowVN().date, -2).split('-').reverse().join('/');
    const tid = await task(sid, [it_('reminder', 'Nhắc lịch học ngày mai', `Ngày mai (${d}) bạn có buổi sân thô 07:30–09:00`, 'm1', ago(60)), it_('debt', 'Nhắc học phí còn thiếu', 'Còn nợ 1.500.000đ', 'm2')]);
    const t = byId(await list(), tid);
    expect(t.tuDong.state).not.toBe('het_han'); expect(t.soTinGui).toBe(1); expect(t.count).toBe(2);
    expect(t.text).toContain('Nhắc học phí còn thiếu'); expect(t.text).not.toContain('Nhắc lịch học ngày mai');
    got.length = 0; reply = { status: 200, body: { ok: true, kenh: 'oa' } };
    expect((await admin.post(`/api/zalo-tasks/${tid}/send`).send({ kenh: 'oa' }).expect(201)).body.ok).toBe(true);
    expect(got[0].body.cac_tin).toEqual([expect.objectContaining({ nhom: 'hoc_phi', tieu_de: 'Nhắc học phí còn thiếu' })]);
    expect(got[0].body.noi_dung).not.toContain('Nhắc lịch học ngày mai');
  });
});

describe('Z1–Z3: Zalo ID của hồ sơ đã xóa / lưu trữ', () => {
  const zid = (p: any) => n8n().post('/api/n8n/zalo-id').set('x-schedule-key', KEY).send({ request_id: rid(), ...p });
  it('Z2: xóa vĩnh viễn hồ sơ có Zalo ID → gỡ Zalo ID; hồ sơ mới cùng SĐT gắn lại được ngay', async () => {
    const a = await mkHv('HV Xóa Có Zalo', '0911000021'), z = '4203173465690500021';
    await prisma.zaloContact.create({ data: { userId: z, studentId: a, following: true } });
    await admin.post(`/api/students/${a}/delete`).send({ confirm: '1' }).expect(201);
    expect((await prisma.zaloContact.findUniqueOrThrow({ where: { userId: z } })).studentId).toBe(0);
    const b = await mkHv('HV Tạo Lại', '0911000021');
    expect((await zid({ hv_id: hv(b), zalo_id: z }).expect(200)).body).toEqual({ ok: true, hv_id: hv(b), quan_tam_oa: true });
  });
  it('Z3: Zalo ID còn dính hồ sơ đã xóa (dữ liệu cũ) → chuyển được, có ghi nhật ký', async () => {
    const z = '4203173465690500022'; await prisma.zaloContact.create({ data: { userId: z, studentId: 987654, following: true } });
    const b = await mkHv('HV Mồ Côi', '0911000022');
    await zid({ hv_id: hv(b), zalo_id: z }).expect(200);
    expect((await prisma.zaloContact.findUniqueOrThrow({ where: { userId: z } })).studentId).toBe(b);
    expect(await prisma.auditLog.count({ where: { entityId: b, entityTitle: { contains: 'Chuyển Zalo ID' } } })).toBe(1);
  });
  it('Z3: hồ sơ cũ Lưu trữ/Nghỉ cùng 9 số cuối SĐT → chuyển; khác SĐT hoặc hồ sơ cũ đang học → 409', async () => {
    const z1 = '4203173465690500023', z2 = '4203173465690500024', z3 = '4203173465690500025';
    const old1 = await mkHv('HV Cũ Lưu Trữ', '0911000023', { status: 'Lưu trữ' }), old2 = await mkHv('HV Cũ Nghỉ Khác Số', '0911000099', { status: 'Nghỉ' }), old3 = await mkHv('HV Cũ Đang Học', '0911000024');
    await prisma.zaloContact.createMany({ data: [{ userId: z1, studentId: old1, following: true }, { userId: z2, studentId: old2, following: true }, { userId: z3, studentId: old3, following: true }] });
    const nw = await mkHv('HV Mới', '+84 911 000 023'), nw2 = await mkHv('HV Mới 2', '0911000024');
    await zid({ hv_id: hv(nw), zalo_id: z1 }).expect(200);
    expect((await prisma.zaloContact.findUniqueOrThrow({ where: { userId: z1 } })).studentId).toBe(nw);
    expect((await zid({ hv_id: hv(nw), zalo_id: z2 }).expect(409)).body.code).toBe('zalo_id_da_gan');    // khác số điện thoại
    expect((await zid({ hv_id: hv(nw2), zalo_id: z3 }).expect(409)).body.code).toBe('zalo_id_da_gan');   // hồ sơ cũ đang học
    // học nâng hạng: hồ sơ cũ đã cấp GPLX cùng số → chuyển
    const z4 = '4203173465690500026', old4 = await mkHv('HV Đã Có Bằng', '0911000026', { status: 'Đã cấp GPLX' }); await prisma.zaloContact.create({ data: { userId: z4, studentId: old4, following: true } });
    const nw4 = await mkHv('HV Nâng Hạng', '0911000026'); await zid({ hv_id: hv(nw4), zalo_id: z4 }).expect(200);
  });
});
