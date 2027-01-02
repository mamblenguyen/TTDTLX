import { TEST_DB } from './test-db'; // phải import đầu tiên: đổi DATABASE_URL sang database _test
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { createHash } from 'crypto';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.config';
import { hashPassword } from '../src/auth/auth.service';
import { addDays, dateToDb, nowVN } from '../src/common/time';
import { DEFAULT_THEORY, theoryDates } from '../src/common/theory';
import { N8nApiService, KEY_FAIL_PER_IP } from '../src/n8n/n8n-api.service';
import { isoDow, weekStart } from '../src/common/week-booking';

const PW = 'Mat-khau-test-1', KEY = 'khoa-thu-nghiem-n8n-123456';
const prisma = new PrismaClient();
let app: INestApplication;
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
const post = (path: string, body: any, key: string | null = KEY) => { const r = n8n().post(path); if (key) r.set('x-schedule-key', key); return r.send(body); };
const get = (path: string, key: string | null = KEY) => { const r = n8n().get(path); if (key) r.set('x-schedule-key', key); return r; };
let rid = 0; const newRid = () => `req-e2e-${Date.now()}-${++rid}`;

beforeAll(async () => {
  process.env.WEB_ORIGIN = 'http://localhost:3000';
  await truncateAll();
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = configureApp(mod.createNestApplication());
  await app.init(); await app.listen(0);
  const st = await prisma.staff.create({ data: { fullName: 'Quản trị', role: 'admin', superAdmin: true } });
  await prisma.account.create({ data: { username: 'admin', passwordHash: hashPassword(PW), role: 'admin', entityId: st.id } });
  const mk = async (fullName: string, licenseClass: string, extra: Record<string, any> = {}) => (await prisma.student.create({ data: { fullName, status: 'Đang học', licenseClass, ...extra } })).id;
  ids.a = await mk('HV N8n A', 'B', { phone: '0352423133', tuitionTotal: 10_000_000, feeSchedule: [{ date: '2026-01-01', amount: 3_000_000 }] });
  ids.c = await mk('HV N8n C', 'C', { phone: '0911000222' });
  ids.d1 = await mk('HV Trùng Một', 'B', { phone: '0988777666' });
  ids.d2 = await mk('HV Trùng Hai', 'B', { phone: '+84 988 777 666' });
  ids.paused = await mk('HV Bảo lưu', 'B', { status: 'Bảo lưu' });
});
afterAll(async () => { await app?.close(); await prisma.$disconnect(); });

describe('API cho n8n gọi vào (/api/n8n/*)', () => {
  it('xác thực bằng x-schedule-key: chưa có khóa / thiếu / sai đều 401 {message, code}', async () => {
    let r = await post('/api/n8n/ly-thuyet/dang-ky', {}, KEY).expect(401); expect(r.body.code).toBe('sai_khoa');   // chưa nhập khóa trong CMS
    const admin = request.agent(app.getHttpServer());
    await admin.post('/api/auth/login').send({ username: 'admin', password: PW }).expect(200);
    await admin.put('/api/n8n-hook/key').send({ key: KEY }).expect(200);
    r = await post('/api/n8n/ly-thuyet/dang-ky', {}, null).expect(401); expect(r.body.code).toBe('sai_khoa');
    await post('/api/n8n/ly-thuyet/dang-ky', {}, 'khoa-sai-khoa-sai-1234').expect(401);
    await get('/api/n8n/link-thuc-hanh?hv_id=1', null).expect(401);
    expect(JSON.stringify(r.body)).not.toContain(KEY);
  });

  it('API 4: link thực hành — theo hv_id hoặc sdt (84…), mã t dùng được ở trang công khai; sai dữ liệu → mã lỗi đúng', async () => {
    const hv = ids.a.toString(36);
    const r = await get(`/api/n8n/link-thuc-hanh?hv_id=${hv}&cat=san_tho`).expect(200);
    expect(r.body).toMatchObject({ hv_id: hv, state: expect.stringMatching(/^(open|closed)$/) });
    expect(r.body.url).toBe(`http://localhost:3000/admin/dang-ky-san-tho?t=${r.body.t}`);
    expect(r.body.han).toMatch(/^\d{4}-\d{2}-\d{2}$/); expect(typeof r.body.da_hoc + typeof r.body.da_xep + typeof r.body.can).toBe('numbernumbernumber');
    await n8n().get(`/api/san-tho-public/${r.body.t}`).expect(200);
    const again = await get(`/api/n8n/link-thuc-hanh?sdt=84352423133`).expect(200);   // cùng ngày → cùng mã
    expect(again.body.t).toBe(r.body.t);
    expect((await get('/api/n8n/link-thuc-hanh?hv_id=zzzzz').expect(404)).body.code).toBe('khong_thay_hoc_vien');
    expect((await get('/api/n8n/link-thuc-hanh').expect(400)).body.code).toBe('du_lieu_sai');
    expect((await get(`/api/n8n/link-thuc-hanh?hv_id=${hv}&cat=thi_thu`).expect(400)).body.code).toBe('cat_chua_ho_tro');
    // các loại link khác: đúng trang, cùng mã t; cảm ứng dùng chung trang sa hình
    for (const [cat, page] of [['sa_hinh', 'dang-ky-sa-hinh'], ['cam_ung', 'dang-ky-sa-hinh'], ['dat', 'dang-ky-dat'], ['ghep_ruoc', 'dang-ky-ghep-ruoc']] as const) {
      const x = (await get(`/api/n8n/link-thuc-hanh?hv_id=${hv}&cat=${cat}`).expect(200)).body;
      expect(x.url).toBe(`http://localhost:3000/admin/${page}?t=${x.t}`); expect(x.t).toBe(r.body.t); expect(x.state).toMatch(/^(open|closed)$/);
    }
    expect((await get(`/api/n8n/link-thuc-hanh?hv_id=${hv}&cat=ghep_ruoc`).expect(200)).body).toMatchObject({ state: 'closed' });   // học viên không ở tỉnh
    expect((await get('/api/n8n/link-thuc-hanh?sdt=0988777666').expect(409)).body.code).toBe('nhieu_hoc_vien');
    expect((await get('/api/n8n/link-thuc-hanh?sdt=0123456780').expect(404)).body.code).toBe('khong_thay_hoc_vien');
  });

  it('API 3: kiểm tra đầu vào và điều kiện (request_id, hình thức, bảo lưu, học phí lần 1, hạng online)', async () => {
    const base = { hv_id: ids.a.toString(36), hinh_thuc: 'online' };
    expect((await post('/api/n8n/ly-thuyet/dang-ky', base).expect(400)).body.code).toBe('thieu_request_id');
    expect((await post('/api/n8n/ly-thuyet/dang-ky', { ...base, request_id: newRid(), hinh_thuc: 'zoom' }).expect(400)).body.code).toBe('du_lieu_sai');
    expect((await post('/api/n8n/ly-thuyet/dang-ky', { ...base, request_id: newRid(), hv_id: 'zzzzzz' }).expect(404)).body.code).toBe('khong_thay_hoc_vien');
    expect((await post('/api/n8n/ly-thuyet/dang-ky', { ...base, request_id: newRid(), hv_id: ids.paused.toString(36) }).expect(409)).body.code).toBe('chua_du_dieu_kien');
    expect((await post('/api/n8n/ly-thuyet/dang-ky', { ...base, request_id: newRid() }).expect(409)).body.code).toBe('chua_du_dieu_kien');   // chưa đóng 3 triệu lần 1
    expect((await post('/api/n8n/ly-thuyet/dang-ky', { hv_id: ids.c.toString(36), hinh_thuc: 'online', request_id: newRid() }).expect(409)).body.code).toBe('khong_ho_tro_online');
    expect(await prisma.sessionParticipant.count({ where: { studentId: ids.a } })).toBe(0);   // các lần bị từ chối không xếp gì
  });

  it('API 3: đăng ký online xếp ngay đủ 6 buổi, không báo học viên; gọi lại cùng request_id trả đúng kết quả cũ; đã đăng ký → 409 kèm lịch', async () => {
    await prisma.payment.create({ data: { receiptCode: 'PT-N8N-1', studentId: ids.a, amount: 3_000_000, paidDate: new Date() } });
    const body = { hv_id: ids.a.toString(36), hinh_thuc: 'online', request_id: newRid() };
    const r = await post('/api/n8n/ly-thuyet/dang-ky', body).expect(201);
    expect(r.body.hinh_thuc).toBe('online'); expect(r.body.cac_buoi).toHaveLength(6);
    expect(r.body.cac_buoi[0]).toMatchObject({ stt: 1, bat_dau: '18:00', ket_thuc: '21:00' });
    const dates: string[] = r.body.cac_buoi.map((b: any) => b.ngay); expect([...dates].sort()).toEqual(dates);
    for (const dt of dates) expect(new Date(dt + 'T00:00:00Z').getUTCDay()).toBe(4);   // tối thứ Năm
    expect(dates[0] > nowVN().date || dates[0] === nowVN().date).toBe(true);
    expect(await prisma.sessionParticipant.count({ where: { studentId: ids.a, kind: 'guest' } })).toBe(6);
    expect(await prisma.notification.count({ where: { recipientRole: 'hoc_vien', recipientId: ids.a } })).toBe(0);   // không báo học viên
    const before = await prisma.session.count();
    const replay = await post('/api/n8n/ly-thuyet/dang-ky', body).expect(201);
    expect(replay.body).toEqual(r.body); expect(await prisma.session.count()).toBe(before);
    const dup = await post('/api/n8n/ly-thuyet/dang-ky', { ...body, request_id: newRid(), hinh_thuc: 'truc_tiep' }).expect(409);
    expect(dup.body.code).toBe('da_dang_ky'); expect(dup.body.cac_buoi).toHaveLength(6);
    const dupSame = await post('/api/n8n/ly-thuyet/dang-ky', { ...body, request_id: body.request_id + '-x' }).expect(409);
    expect(dupSame.body.code).toBe('da_dang_ky');
    // cùng request_id nhưng dùng cho việc khác (API khác) → không trả nhầm kết quả
    expect(await prisma.n8nRequest.count({ where: { requestId: body.request_id } })).toBe(1);
  });

  it('API 3: học trực tiếp — sáng Chủ nhật 09:30, mọi hạng được học; nhận học viên theo số điện thoại', async () => {
    const r = await post('/api/n8n/ly-thuyet/dang-ky', { sdt: '0911000222', hinh_thuc: 'truc_tiep', request_id: newRid() }).expect(201);
    expect(r.body.hinh_thuc).toBe('truc_tiep'); expect(r.body.cac_buoi).toHaveLength(6);
    expect(r.body.cac_buoi[0]).toMatchObject({ bat_dau: '09:30', ket_thuc: '12:30' });
    for (const b of r.body.cac_buoi) expect(new Date(b.ngay + 'T00:00:00Z').getUTCDay()).toBe(0);
    expect(r.body).toHaveProperty('dia_chi');
    // đặc tả: buổi đầu là buổi gần nhất CHƯA DIỄN RA tính từ lúc đăng ký (không áp giờ báo trước 3 giờ của lịch lý thuyết)
    const now = nowVN(); expect(r.body.cac_buoi[0].ngay).toBe(theoryDates(now.date, now.minutes, DEFAULT_THEORY.offline, 6, 0)[0]);
    expect(addDays(r.body.cac_buoi[0].ngay, 0)).toBe(r.body.cac_buoi[0].ngay);
  });
});

describe('API 1 + API 2: việc cần nhắn và báo đã gửi', () => {
  const today = () => nowVN().date;
  const jobs = async (ngay?: string) => (await get(`/api/n8n/viec-can-nhan${ngay ? `?ngay=${ngay}` : ''}`).expect(200)).body as { ngay: string; viec: any[] };
  const mine = (b: { viec: any[] }, id: number) => b.viec.filter((v) => v.hv_id === id.toString(36));

  it('xác thực và kiểm tra tham số', async () => {
    await get('/api/n8n/viec-can-nhan', null).expect(401);
    expect((await get('/api/n8n/viec-can-nhan?ngay=15-12-2026').expect(400)).body.code).toBe('du_lieu_sai');
    expect((await jobs()).ngay).toBe(today());
  });

  it('mời lý thuyết → báo đã gửi (lưu Zalo ID) → không trả lại trong 3 ngày → nhắc lần 2 → báo lỗi không tính', async () => {
    const e = (await prisma.student.create({ data: { fullName: 'HV Mời Lý Thuyết', status: 'Đang học', licenseClass: 'B', phone: '0933000111', tuitionTotal: 10_000_000, feeSchedule: [{ date: '2026-01-01', amount: 3_000_000 }] } })).id;
    expect(mine(await jobs(), e)).toHaveLength(0);   // chưa đóng lần 1
    await prisma.payment.create({ data: { receiptCode: 'PT-N8N-E1', studentId: e, amount: 3_000_000, paidDate: new Date() } });
    const hv = e.toString(36), b1 = await jobs();
    expect(mine(b1, e)).toEqual([{ ma_viec: `moi_ly_thuyet:${hv}:1`, loai: 'moi_ly_thuyet', doi_tuong: 'hoc_vien', hv_id: hv, ho_ten: 'HV Mời Lý Thuyết', sdt: '0933000111', zalo_id: '', hang: 'B', lan: 1, du_lieu: {}, ho_so_thu: false, kenh_gui: 'oa_zbs' }]);
    expect(mine(b1, ids.a)).toHaveLength(0); expect(mine(b1, ids.c)).toHaveLength(0);   // đã/không đủ điều kiện

    // báo lỗi trước: không tính là đã gửi
    const rq = () => ({ request_id: newRid(), ma_viec: `moi_ly_thuyet:${hv}:1`, hv_id: hv, kenh: 'oa', ok: false, loi: 'Hết hạn tương tác', zalo_id: '4203173465690424506', luc: new Date().toISOString() });
    expect((await post('/api/n8n/da-gui', rq()).expect(200)).body).toEqual({ ok: true });
    expect(mine(await jobs(), e)).toHaveLength(1);
    expect(await prisma.zaloContact.count({ where: { userId: '4203173465690424506' } })).toBe(0);   // lỗi thì chưa lưu Zalo ID

    const okBody = { ...rq(), ok: true, loi: '' };
    expect((await post('/api/n8n/da-gui', okBody).expect(200)).body).toEqual({ ok: true });
    expect((await post('/api/n8n/da-gui', okBody).expect(200)).body).toEqual({ ok: true });   // gọi lại cùng request_id
    expect(await prisma.n8nJob.count({ where: { jobCode: `moi_ly_thuyet:${hv}:1` } })).toBe(1);
    const z = await prisma.zaloContact.findUniqueOrThrow({ where: { userId: '4203173465690424506' } }); expect(z.studentId).toBe(e);
    expect(z.lastInteractAt).toBeNull();   // chỉ là Zalo ID n8n tìm được, KHÔNG phải lần học viên nhắn cho OA (không làm hệ thống tưởng còn trong cửa sổ nhắn)
    // báo lỗi muộn không làm mất trạng thái đã gửi
    await post('/api/n8n/da-gui', rq()).expect(200); expect((await prisma.n8nJob.findUniqueOrThrow({ where: { jobCode: `moi_ly_thuyet:${hv}:1` } })).ok).toBe(true);

    expect(mine(await jobs(), e)).toHaveLength(0);                                  // vừa nhắn xong
    expect(mine(await jobs(addDays(today(), 2)), e)).toHaveLength(0);               // chưa đủ 3 ngày
    const later = mine(await jobs(addDays(today(), 3)), e);
    expect(later).toHaveLength(1); expect(later[0]).toMatchObject({ ma_viec: `moi_ly_thuyet:${hv}:2`, lan: 2, zalo_id: '4203173465690424506' });
    // đã chọn hình thức thì ngừng mời
    await post('/api/n8n/ly-thuyet/dang-ky', { hv_id: hv, hinh_thuc: 'truc_tiep', request_id: newRid() }).expect(201);
    expect(mine(await jobs(addDays(today(), 3)), e)).toHaveLength(0);
  });

  it('H1 + T1: hồ sơ chưa vào học, đóng nhiều phiếu (đợt 2 chưa định ngày) đủ đợt 1 → có moi_ly_thuyet ngay, chỉ việc này; đăng ký được', async () => {
    const k = (await prisma.student.create({ data: { fullName: 'HV Hai Phiếu', status: 'Mới tiếp nhận', licenseClass: 'B', phone: '0933000777', tuitionTotal: 15_500_000, feeSchedule: [{ date: today(), amount: 500_000 }, { date: '', amount: 15_000_000 }], data: { gks_han: addDays(today(), 5) } } })).id, hv = k.toString(36);
    expect(mine(await jobs(), k)).toHaveLength(0);   // chưa đóng
    await prisma.payment.create({ data: { receiptCode: 'PT-H1-1', studentId: k, amount: 1_000_000, paidDate: new Date(), data: { allocation: [{ installment: 1, amount: 1_000_000 }], ghi_chu: 'đợt 1 — Đóng trước khi tạo hồ sơ' } } });
    await prisma.payment.create({ data: { receiptCode: 'PT-H1-2', studentId: k, amount: 7_000_000, paidDate: new Date(), data: { allocation: [{ installment: 2, amount: 7_000_000 }], ghi_chu: 'đợt 2' } } });
    const j = mine(await jobs(), k);
    expect(j.map((x: any) => x.loai)).toEqual(['moi_ly_thuyet']);   // không có việc khác (giấy khám sắp hết hạn…) cho hồ sơ chưa vào học
    expect((await post('/api/n8n/ly-thuyet/dang-ky', { hv_id: hv, hinh_thuc: 'truc_tiep', request_id: newRid() }).expect(201)).body.cac_buoi.length).toBeGreaterThan(0);
  });

  it('API 2: kiểm tra dữ liệu và không cướp Zalo ID của học viên khác', async () => {
    const hv = ids.a.toString(36), ok = { ma_viec: `moi_san_tho:${hv}:1`, hv_id: hv, kenh: 'zbs', ok: true };
    expect((await post('/api/n8n/da-gui', { ...ok, request_id: newRid(), ma_viec: 'tuy_tien' }).expect(400)).body.code).toBe('du_lieu_sai');
    expect((await post('/api/n8n/da-gui', { ...ok, request_id: newRid(), ma_viec: `loai_la:${hv}:1` }).expect(400)).body.code).toBe('du_lieu_sai');
    expect((await post('/api/n8n/da-gui', { ...ok, request_id: newRid(), kenh: 'sms' }).expect(400)).body.code).toBe('du_lieu_sai');
    expect((await post('/api/n8n/da-gui', { ...ok, request_id: newRid(), ok: 'true' }).expect(400)).body.code).toBe('du_lieu_sai');
    expect((await post('/api/n8n/da-gui', { ...ok, request_id: newRid(), hv_id: 'zz' }).expect(400)).body.code).toBe('du_lieu_sai');
    expect((await post('/api/n8n/da-gui', { ...ok, request_id: newRid(), zalo_id: 'abc' }).expect(400)).body.code).toBe('du_lieu_sai');
    expect((await post('/api/n8n/da-gui', { ...ok, request_id: newRid(), ma_viec: 'moi_san_tho:zzzzzz:1', hv_id: 'zzzzzz' }).expect(404)).body.code).toBe('khong_thay_hoc_vien');
    expect((await post('/api/n8n/da-gui', { ...ok }).expect(400)).body.code).toBe('thieu_request_id');
    const owner = (await prisma.zaloContact.findUniqueOrThrow({ where: { userId: '4203173465690424506' } })).studentId;
    await post('/api/n8n/da-gui', { ...ok, request_id: newRid(), zalo_id: '4203173465690424506' }).expect(200);
    expect((await prisma.zaloContact.findUniqueOrThrow({ where: { userId: '4203173465690424506' } })).studentId).toBe(owner);   // giữ nguyên chủ cũ
  });

  it('mời sân thô (sau 7 ngày kể từ buổi lý thuyết đầu, còn đăng ký được) và hỏi treo giờ', async () => {
    const hv = ids.a.toString(36);
    const row = (loai: string, so_luong: number, don_vi: string) => ({ id: loai, ten: loai, loai, so_luong, don_vi, bat_buoc: true });
    const st0 = await prisma.student.findUniqueOrThrow({ where: { id: ids.a } });
    await prisma.student.update({ where: { id: ids.a }, data: { curriculumSnapshot: { rows: [{ ...row('san_tho', 2, 'buoi'), toi_da: 3 }, row('ly_thuyet_online', 120, 'gio'), row('duong_truong', 10, 'gio'), row('ban_dem', 3, 'gio')] } } });   // không bật "học sớm" thủ công: sau 7 ngày hệ thống tự mở sân thô
    // trang sân thô tính "mở/đóng" theo ngày thật nên đặt buổi lý thuyết đầu lùi về quá khứ
    const setStart = async (n: number) => { const cur = await prisma.student.findUniqueOrThrow({ where: { id: ids.a } }); const d: any = cur.data; await prisma.student.update({ where: { id: ids.a }, data: { data: { ...d, theory: { ...d.theory, startDate: addDays(today(), -n), endDate: addDays(today(), 40) } } } }); };
    await setStart(6); expect(mine(await jobs(addDays(today(), 3)), ids.a)).toHaveLength(0);              // chưa đủ 7 ngày
    await setStart(7);
    const j = mine(await jobs(addDays(today(), 3)), ids.a);   // lần 1 đã báo gửi hôm nay → ngày thử là 3 ngày sau
    expect(j).toHaveLength(1);
    expect(j[0]).toMatchObject({ ma_viec: `moi_san_tho:${hv}:2`, loai: 'moi_san_tho', doi_tuong: 'hoc_vien', lan: 2 });   // lần 1 đã báo gửi ở test trước
    expect(j[0].du_lieu).toMatchObject({ da_hoc: 0, da_xep: 0, can: 2, toi_thieu: 2, toi_da: 3 });   // khóa ghi 2–3 buổi: cần đủ 2, học thêm được tới 3
    expect(j[0].du_lieu.link).toMatch(/^http:\/\/localhost:3000\/admin\/dang-ky-san-tho\?t=/); expect(j[0].du_lieu.han_link).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    {   // Chọn theo tuần (sân thô): chỉ mời vào thứ đã cài; du_lieu có tuần được chọn; tắt lại thì như cũ
      const admin = request.agent(app.getHttpServer()); await admin.post('/api/auth/login').send({ username: 'admin', password: PW }).expect(200);
      const d3 = addDays(today(), 3), other = (isoDow(d3) % 7) + 1;
      await admin.put('/api/practice/config').send({ tuanSanTho: { bat: true, soBuoi: 1, ngayMoi: [isoDow(d3)], hienThi: 'tuan_sau' } }).expect(200);
      const w = mine(await jobs(d3), ids.a);
      expect(w.map((x: any) => x.loai)).toEqual(['moi_san_tho']);
      expect(w[0].du_lieu).toMatchObject({ tuan_tu: addDays(weekStart(d3), 7), tuan_den: addDays(weekStart(d3), 13), so_buoi_toi_da_tuan: 1 });
      // 2.7: mời liên tiếp đủ 3 lần mà không chọn → dừng; có chọn (buổi mới) → đếm lại từ 0, mời tiếp (lan vẫn tăng)
      const fake = []; for (let i = 0; i < 2; i++) fake.push((await prisma.n8nJob.create({ data: { jobCode: `moi_san_tho:${hv}:fake${i}`, studentId: ids.a, kind: 'moi_san_tho', channel: 'oa', ok: true, sentAt: new Date(Date.now() - (10 - i) * 86400e3) } })).id);
      expect(mine(await jobs(d3), ids.a).filter((x: any) => x.loai === 'moi_san_tho')).toHaveLength(0);
      const booked = await prisma.session.create({ data: { type: 'Thực hành', category: 'san_tho', date: new Date(addDays(today(), 20) + 'T00:00:00Z'), startTime: '08:00', endTime: '10:00', studentId: ids.a } });
      const again = mine(await jobs(d3), ids.a).filter((x: any) => x.loai === 'moi_san_tho');
      expect(again).toHaveLength(1); expect(again[0].lan).toBeGreaterThan(3);
      await prisma.session.delete({ where: { id: booked.id } }); await prisma.n8nJob.deleteMany({ where: { id: { in: fake } } });
      await admin.put('/api/practice/config').send({ tuanSanTho: { bat: true, soBuoi: 1, ngayMoi: [other], hienThi: 'tuan_sau' } }).expect(200);
      expect(mine(await jobs(d3), ids.a).filter((x: any) => x.loai === 'moi_san_tho')).toHaveLength(0);   // không phải ngày mời
      await admin.put('/api/practice/config').send({ tuanSanTho: { bat: false } }).expect(200);
      expect(mine(await jobs(d3), ids.a).map((x: any) => x.loai)).toEqual(['moi_san_tho']);
    }
    await n8n().get(`/api/san-tho-public/${j[0].du_lieu.link.split('t=')[1]}`).expect(200);
    // đã xong sân thô (2 buổi đã kết thúc) mà chưa treo giờ → sau 15 ngày hỏi treo giờ
    const base = addDays(today(), -30);
    for (let i = 0; i < 2; i++) {
      const s = await prisma.session.create({ data: { type: 'Thực hành', category: 'san_tho', date: new Date(addDays(base, i) + 'T00:00:00Z'), startTime: '08:00', endTime: '10:00', studentId: ids.a } });
      await prisma.sessionParticipant.create({ data: { sessionId: s.id, studentId: ids.a, kind: 'participant' } });
    }
    // S5: mới học 2/3 (đủ tối thiểu, chưa đủ tối đa) → chưa coi là xong sân thô, chưa hỏi treo giờ
    expect(mine(await jobs(), ids.a).filter((x: any) => x.loai === 'hoi_treo_gio')).toHaveLength(0);
    { const s3 = await prisma.session.create({ data: { type: 'Thực hành', category: 'san_tho', date: new Date(addDays(base, 2) + 'T00:00:00Z'), startTime: '08:00', endTime: '10:00', studentId: ids.a } }); await prisma.sessionParticipant.create({ data: { sessionId: s3.id, studentId: ids.a, kind: 'participant' } }); }
    // 30/12: còn buổi lý thuyết sắp tới thì chưa hỏi, kể cả đã đủ sân thô; học xong buổi cuối mới hỏi
    expect(mine(await jobs(), ids.a).filter((x: any) => x.loai === 'hoi_treo_gio')).toHaveLength(0);
    const lt = await prisma.session.findMany({ where: { type: 'Lý thuyết', participants: { some: { studentId: ids.a, kind: 'guest' } } }, select: { id: true, date: true } }); expect(lt.length).toBeGreaterThan(0);
    for (const s of lt) await prisma.session.update({ where: { id: s.id }, data: { date: new Date(s.date.getTime() - 120 * 86400e3) } });
    const t1 = mine(await jobs(), ids.a);
    for (const s of lt) await prisma.session.update({ where: { id: s.id }, data: { date: s.date } });   // trả lại lịch cho các test sau
    expect(t1).toHaveLength(1); expect(t1[0]).toMatchObject({ loai: 'hoi_treo_gio', ma_viec: `hoi_treo_gio:${hv}:1`, du_lieu: { ngay_xong_san_tho: addDays(base, 2), hoc_san_tho: true } });
    // DAT chỉ mở khi đã xong lý thuyết: đặt chuỗi lý thuyết đã kết thúc
    const cur: any = (await prisma.student.findUniqueOrThrow({ where: { id: ids.a } })).data;
    await prisma.student.update({ where: { id: ids.a }, data: { onlineHours: 120, data: { ...cur, theory: { ...cur.theory, startDate: addDays(today(), -50), endDate: addDays(today(), -8) } } } });   // đã treo giờ xong → mời DAT
    const t2 = mine(await jobs(), ids.a);
    expect(t2).toHaveLength(1); expect(t2[0]).toMatchObject({ loai: 'moi_dat', ma_viec: `moi_dat:${hv}:1`, lan: 1 });
    expect(t2[0].du_lieu).toMatchObject({ km: 0, gio: 0, gio_dem: 0, km_can: 0, gio_can: 10, gio_dem_can: 3 });
    expect(t2[0].du_lieu.link).toMatch(/^http:\/\/localhost:3000\/admin\/dang-ky-dat\?t=/); expect(t2[0].du_lieu.han_link).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    await post('/api/n8n/da-gui', { request_id: newRid(), ma_viec: t2[0].ma_viec, hv_id: hv, kenh: 'oa', ok: true }).expect(200);
    expect(mine(await jobs(), ids.a)).toHaveLength(0);   // vừa nhắn xong
  });

  it('giấy tờ sắp hết hạn: báo nhóm một lần cho mỗi (học viên, ngày hết hạn)', async () => {
    const han = addDays(today(), 10), hv = ids.d1.toString(36);
    await prisma.document.create({ data: { ownerType: 'student', ownerId: ids.d1, documentType: 'Khám sức khỏe', status: 'valid', expiryDate: new Date(han + 'T00:00:00Z') } as any });
    await prisma.document.create({ data: { ownerType: 'student', ownerId: ids.d2, documentType: 'CCCD', status: 'valid', expiryDate: new Date(addDays(today(), 90) + 'T00:00:00Z') } as any });
    const j = mine(await jobs(), ids.d1);
    expect(j).toEqual([{ ma_viec: `het_han_giay_to:${hv}:${han}`, loai: 'het_han_giay_to', doi_tuong: 'nhom', hv_id: hv, ho_ten: 'HV Trùng Một', sdt: '0988777666', du_lieu: { giay_to: 'Khám sức khỏe', han }, ho_so_thu: false, kenh_gui: '' }]);
    expect(mine(await jobs(), ids.d2)).toHaveLength(0);   // còn xa
    // hạn giấy khám sức khỏe lưu trong hồ sơ (gks_han), như bộ quét hạn giấy tờ của hệ thống
    const han2 = addDays(today(), 12), hv2 = ids.d2.toString(36);
    await prisma.student.update({ where: { id: ids.d2 }, data: { data: { gks_han: han2 } } });
    expect(mine(await jobs(), ids.d2)).toEqual([expect.objectContaining({ ma_viec: `het_han_giay_to:${hv2}:${han2}`, du_lieu: { giay_to: 'Giấy khám sức khỏe', han: han2 } })]);
    await post('/api/n8n/da-gui', { request_id: newRid(), ma_viec: j[0].ma_viec, hv_id: hv, kenh: 'nhom', ok: true }).expect(200);
    expect(mine(await jobs(), ids.d1)).toHaveLength(0);
  });
});

describe('Mốc nhắc việc chỉnh ở CMS và tự mở sân thô sớm', () => {
  it('chỉ quản trị chỉnh mốc; mốc đổi thì việc đổi theo; giá trị sai quay về mặc định', async () => {
    const admin = request.agent(app.getHttpServer());
    await n8n().get('/api/n8n-rules').expect(401);
    await admin.post('/api/auth/login').send({ username: 'admin', password: PW }).expect(200);
    expect((await admin.get('/api/n8n-rules').expect(200)).body).toMatchObject({ remindEveryDays: 3, sanThoAfterTheoryDays: 7, treoGioAfterSanThoDays: 15, maxReminders: 3, docWarnDays: 30, noticeMaxAgeHours: 36, nhacLichTruocNgay: 1, hoiTkTreoGioDays: 7, hoiLaiTkDays: 3, tkTreoGio: { enabled: false, link: '', link2: '', dangDung: 1, matKhau: '', coMatKhau: true, chiHoSo: '' } });
    expect((await admin.get('/api/n8n-rules').expect(200)).body).toMatchObject({ treoGioSauLyThuyetNgay: 30, loaiBat: { moi_ly_thuyet: true, moi_dat: true, du_dieu_kien_thi: false, moi_sa_hinh: false, bo_sung_ho_so: false } });
    const cur0: any = (await prisma.student.findUniqueOrThrow({ where: { id: ids.a } })).data;
    await prisma.student.update({ where: { id: ids.a }, data: { data: { ...cur0, theory: { ...cur0.theory, startDate: addDays(nowVN().date, -45), endDate: addDays(nowVN().date, 40) } } } });
    await prisma.student.update({ where: { id: ids.a }, data: { onlineHours: 0 } });
    await prisma.session.deleteMany({ where: { category: 'san_tho', studentId: ids.a } });   // chưa đi buổi sân thô nào
    const mine = async (ngay: string) => ((await get(`/api/n8n/viec-can-nhan?ngay=${ngay}`).expect(200)).body.viec as any[]).filter((v) => v.hv_id === ids.a.toString(36) && v.loai === 'moi_san_tho');
    expect(await mine(addDays(nowVN().date, 3))).toHaveLength(1);
    const r = (await admin.put('/api/n8n-rules').send({ sanThoAfterTheoryDays: 50 }).expect(200)).body;
    const sai = await admin.put('/api/n8n-rules').send({ sanThoAfterTheoryDays: 20, remindEveryDays: 'abc', maxReminders: 0 }).expect(400);   // ô sai: báo đúng ô, không lưu gì
    expect(Object.keys(sai.body.loi).sort()).toEqual(['maxReminders', 'remindEveryDays']);
    expect(r).toMatchObject({ remindEveryDays: 3, sanThoAfterTheoryDays: 50, treoGioAfterSanThoDays: 15, maxReminders: 3, docWarnDays: 30, noticeMaxAgeHours: 36, nhacLichTruocNgay: 1, hoiTkTreoGioDays: 7, hoiLaiTkDays: 3, tkTreoGio: { enabled: false, link: '', link2: '', dangDung: 1, matKhau: '', coMatKhau: true, chiHoSo: '' } });
    expect(await mine(addDays(nowVN().date, 3))).toHaveLength(0);   // chưa đến mốc 50 ngày
    await admin.put('/api/n8n-rules').send({ sanThoAfterTheoryDays: 35 }).expect(200);
    expect(await mine(addDays(nowVN().date, 3))).toHaveLength(1);
    await admin.put('/api/n8n-rules').send({}).expect(200);
    expect((await admin.get('/api/n8n-rules').expect(200)).body.sanThoAfterTheoryDays).toBe(7);
  });

  it('cấu hình lý thuyết: tự mở sân thô sớm sau 7 ngày (đặt 0 để tắt); trước mốc thì link vẫn đóng', async () => {
    const admin = request.agent(app.getHttpServer());
    await admin.post('/api/auth/login').send({ username: 'admin', password: PW }).expect(200);
    const a = await prisma.student.findUniqueOrThrow({ where: { id: ids.a } }), th = (a.data as any).theory;
    const key = ids.a.toString(36), link = async () => (await get(`/api/n8n/link-thuc-hanh?hv_id=${key}`).expect(200)).body;
    expect((await admin.get('/api/theory/config').expect(200)).body.config.earlyAfterDays).toBe(7);
    // dời buổi lý thuyết đầu về 3 ngày trước: chưa đủ 7 ngày → đóng; 8 ngày trước → mở
    const setStart = (n: number) => prisma.student.update({ where: { id: ids.a }, data: { data: { ...(a.data as any), theory: { ...th, startDate: addDays(nowVN().date, -n), endDate: addDays(nowVN().date, 40) } } } });
    await setStart(3); expect((await link()).state).toBe('closed');
    await setStart(8); expect((await link()).state).toBe('open');
    await admin.put('/api/theory/config').send({ earlyAfterDays: 0 }).expect(200);
    await setStart(8); expect((await link()).state).toBe('closed');
    await admin.put('/api/theory/config').send({ earlyAfterDays: 7 }).expect(200);
  });
});

describe('Chặn dò khóa, dọn bảng chống trùng, độ dài khóa', () => {
  it('sai khóa quá 20 lần/10 phút → 429 cho người sai; khóa ĐÚNG vẫn vào bình thường; địa chỉ khác không bị vạ lây', async () => {
    const ip = '203.0.113.9', bad = (addr = ip) => n8n().get('/api/n8n/viec-can-nhan').set('cf-connecting-ip', addr).set('x-schedule-key', 'khoa-sai-khoa-sai-12345');
    for (let i = 0; i < KEY_FAIL_PER_IP; i++) expect((await bad()).status).toBe(401);
    const r = await bad(); expect(r.status).toBe(429); expect(r.body.code).toBe('qua_nhanh');
    expect((await get('/api/n8n/viec-can-nhan').set('cf-connecting-ip', ip)).status).toBe(200);   // khóa đúng không bị chặn
    expect((await bad('203.0.113.77')).status).toBe(401);                                          // người khác vẫn thấy 401 bình thường
  });
  it('bản ghi chống trùng cũ hơn 30 ngày được dọn, bản mới giữ nguyên', async () => {
    const old = await prisma.n8nRequest.create({ data: { requestId: 'req-cu-40-ngay', endpoint: 'da-gui', status: 200, response: {} as any, createdAt: new Date(Date.now() - 40 * 86_400_000) } });
    const fresh = await prisma.n8nRequest.create({ data: { requestId: 'req-moi-1-ngay', endpoint: 'da-gui', status: 200, response: {} as any, createdAt: new Date(Date.now() - 86_400_000) } });
    (app.get(N8nApiService) as any).lastClean = 0;
    await post('/api/n8n/da-gui', { request_id: 'req-kich-hoat-don', ma_viec: 'moi_ly_thuyet:zz:1', kenh: 'oa', ok: true });   // lỗi 4xx cũng đi qua bước dọn
    for (let i = 0; i < 20 && (await prisma.n8nRequest.count({ where: { id: old.id } })); i++) await new Promise((r) => setTimeout(r, 100));
    expect(await prisma.n8nRequest.count({ where: { id: old.id } })).toBe(0);
    expect(await prisma.n8nRequest.count({ where: { id: fresh.id } })).toBe(1);
  });
  it('khóa mới lưu ở CMS phải từ 24 ký tự', async () => {
    const admin = request.agent(app.getHttpServer());
    await admin.post('/api/auth/login').send({ username: 'admin', password: PW }).expect(200);
    expect((await admin.put('/api/n8n-hook/key').send({ key: 'a'.repeat(23) }).expect(400)).body.message).toContain('24');
    await admin.put('/api/n8n-hook/key').send({ key: KEY }).expect(200);   // khóa hiện dùng của test (26 ký tự) vẫn nhận
  });

  it('API 5: học viên báo treo giờ — đánh dấu chờ xác nhận, không tự ghi nhận hoàn thành, chống trùng', async () => {
    const hv = ids.a.toString(36), rid = newRid();
    await post('/api/n8n/treo-gio', { hv_id: hv, trang_thai: 'da_xong', request_id: rid }, null).expect(401);
    expect((await post('/api/n8n/treo-gio', { hv_id: hv, trang_thai: 'xong_roi', request_id: newRid() }).expect(400)).body.code).toBe('du_lieu_sai');
    expect((await post('/api/n8n/treo-gio', { hv_id: hv, trang_thai: 'da_xong' }).expect(400)).body.code).toBe('thieu_request_id');
    const before = await prisma.student.findUniqueOrThrow({ where: { id: ids.a } });
    expect((await post('/api/n8n/treo-gio', { hv_id: hv, trang_thai: 'da_xong', request_id: rid }).expect(200)).body).toEqual({ ok: true });
    expect((await post('/api/n8n/treo-gio', { hv_id: hv, trang_thai: 'da_xong', request_id: rid }).expect(200)).body).toEqual({ ok: true });
    const after = await prisma.student.findUniqueOrThrow({ where: { id: ids.a } });
    expect((after.data as any).treoGio.trang_thai).toBe('da_xong'); expect(Number(after.onlineHours)).toBe(Number(before.onlineHours));
    expect(await prisma.notification.count({ where: { title: 'Học viên báo đã treo đủ giờ' } })).toBe(1);
  });
});

describe('API 6: buổi học của một ngày (nhắc học viên) và việc thong_bao', () => {
  const today = () => nowVN().date, tomorrow = () => addDays(today(), 1);
  const jobs = async () => (await get('/api/n8n/viec-can-nhan').expect(200)).body as { viec: any[] };
  const buoi = async (ngay?: string) => (await get(`/api/n8n/buoi-hoc${ngay ? '?ngay=' + ngay : ''}`).expect(200)).body as { ngay: string; buoi: any[] };
  const mine = (b: { viec: any[] }, id: number, loai: string) => b.viec.filter((v) => v.hv_id === id.toString(36) && v.loai === loai);
  const mkStudent = async (name: string, phone: string) => (await prisma.student.create({ data: { fullName: name, status: 'Đang học', licenseClass: 'B', phone } })).id;
  const mkSession = (studentId: number, date: string, start = '08:00', extra: Record<string, any> = {}) => prisma.session.create({ data: { studentId, date: dateToDb(date), startTime: start, endTime: '10:00', type: 'Thực hành', category: 'san_tho', location: 'Sân thô A', ...extra } });
  const ack = (code: string, ok = true) => post('/api/n8n/da-gui', { ma_viec: code, kenh: 'oa', ok, request_id: newRid() }).expect(200);

  it('buổi lý thuyết DÙNG CHUNG do hệ thống xếp (học viên là người tham gia, không phải buổi cá nhân): đúng loại online / trực tiếp, giờ, link xác nhận', async () => {
    for (const mode of ['online', 'offline']) {
      const rows = await prisma.session.findMany({ where: { type: 'Lý thuyết', classId: null, participants: { some: { kind: 'guest' } } }, include: { participants: true } });
      const sess = rows.find((r) => (r.data as any)?.mode === mode); expect(sess).toBeDefined();
      const sid = sess!.participants.find((x) => x.kind === 'guest')!.studentId, date = sess!.date.toISOString().slice(0, 10);
      const mineRows = (await buoi(date)).buoi.filter((x) => x.hv_id === sid.toString(36) && x.bat_dau === sess!.startTime);
      expect(mineRows).toHaveLength(1);
      expect(mineRows[0]).toMatchObject({ loai: mode === 'online' ? 'lt_online' : 'lt_truc_tiep', ket_thuc: sess!.endTime, ma_buoi: expect.stringMatching(/^lt-/) });
      expect(mineRows[0].link_xac_nhan).toContain('http');
      expect(mineRows[0].tin_nhan).toContain(mode === 'online' ? 'Lý thuyết online' : 'Lý thuyết trực tiếp');
    }
  });

  it('xác thực, ngày sai → 400, mặc định là ngày mai', async () => {
    await get('/api/n8n/buoi-hoc', null).expect(401);
    expect((await get('/api/n8n/buoi-hoc?ngay=24-12-2026').expect(400)).body.code).toBe('du_lieu_sai');
    expect((await buoi()).ngay).toBe(tomorrow());
    expect((await buoi('2030-01-01')).buoi).toEqual([]);
  });

  it('trả đủ 4 loại buổi, đúng trường theo đặc tả; buổi loại khác (sa hình) chưa trả; mã buổi cố định; báo đã gửi thì không trả lại; dời giờ thì mã mới', async () => {
    const th = await mkStudent('HV Buổi Lý Thuyết', '0933222111'), st = await mkStudent('HV Buổi Sân Thô', '0933222222'), dat = await mkStudent('HV Buổi DAT', '0933222333'), sh = await mkStudent('HV Buổi Sa Hình', '0933222444');
    const teacher = await prisma.staff.create({ data: { fullName: 'Thầy Thử Buổi', role: 'giao_vien' } }), veh = await prisma.vehicle.create({ data: { plateNumber: '51A-123.45' } });
    const d = tomorrow(), ngay = d.replace(/-/g, '');
    const lt = await mkSession(th, d, '19:00', { type: 'Lý thuyết', category: null, location: null, data: { mode: 'online', joinUrl: 'https://zoom.example/phong-hoc' } });
    const s1 = await mkSession(st, d, '08:00', { teacherId: teacher.id, vehicleId: veh.id });
    const s2 = await mkSession(dat, d, '14:00', { category: 'duong_truong', location: 'Điểm hẹn DAT' });
    await prisma.pickupRequest.create({ data: { studentId: dat, kind: 'san_tho', sourceId: s1.id, date: dateToDb(d), label: 'rước', datSessionId: s2.id, address: '12 Lê Lợi, Huế' } });
    await mkSession(sh, d, '09:00', { category: 'sa_hinh' });
    const b = await buoi(d), by = (id: number) => b.buoi.filter((x) => x.hv_id === id.toString(36));
    expect(b.ngay).toBe(d); expect(by(sh)).toHaveLength(0);
    expect(by(th)).toHaveLength(1); expect(by(th)[0]).toMatchObject({ ma_buoi: `lt-${th.toString(36)}-${ngay}-1900`, loai: 'lt_online', bat_dau: '19:00', ket_thuc: '10:00', dia_diem: '', link_hoc: 'https://zoom.example/phong-hoc', hang: expect.any(String), sdt: '0933222111' });
    expect(by(st)[0]).toMatchObject({ ma_buoi: `st-${st.toString(36)}-${ngay}-0800`, loai: 'san_tho', dia_diem: 'Sân thô A', giao_vien: 'Thầy Thử Buổi', xe: '51A-123.45', link_hoc: '' });
    expect(by(dat)[0]).toMatchObject({ loai: 'dat', dia_diem: '12 Lê Lợi, Huế' });   // DAT: điểm đón học viên đã khai
    expect(by(st)[0].tin_nhan).toContain('ngày mai'); expect(by(st)[0].tin_nhan).toContain('08:00');
    const code = by(st)[0].ma_buoi;
    await ack(code, false);
    expect((await buoi(d)).buoi.some((x) => x.ma_buoi === code)).toBe(true);    // gửi lỗi: còn để thử lại
    await ack(code);
    expect((await buoi(d)).buoi.some((x) => x.ma_buoi === code)).toBe(false);
    await prisma.session.update({ where: { id: s1.id }, data: { startTime: '09:30' } });
    expect(by(st)).toBeDefined(); expect((await buoi(d)).buoi.filter((x) => x.hv_id === st.toString(36))[0].ma_buoi).toBe(`st-${st.toString(36)}-${ngay}-0930`);
    expect((await post('/api/n8n/da-gui', { ma_viec: 'st-zzzz-20261224-0800', kenh: 'oa', ok: true, request_id: newRid() }).expect(404)).body.code).toBe('khong_thay_hoc_vien');
    expect((await post('/api/n8n/da-gui', { ma_viec: 'xx-' + st.toString(36) + '-20261224-0800', kenh: 'oa', ok: true, request_id: newRid() }).expect(400)).body.code).toBe('du_lieu_sai');
    await prisma.session.delete({ where: { id: s2.id } });
    expect((await buoi(d)).buoi.filter((x) => x.hv_id === dat.toString(36))).toHaveLength(0);   // buổi đã hủy thì không trả
  });

  it('học viên bảo lưu / không còn học thì không có buổi; nhắc buổi không lọt vào việc của API 1', async () => {
    const hv = await mkStudent('HV Tạm Nghỉ', '0933222555'); await mkSession(hv, tomorrow(), '11:00');
    await prisma.student.update({ where: { id: hv }, data: { status: 'Bảo lưu' } });
    expect((await buoi()).buoi.filter((x) => x.hv_id === hv.toString(36))).toHaveLength(0);
    expect((await jobs()).viec.filter((v) => v.loai === 'nhac_buoi_hoc')).toHaveLength(0);
  });

  it('tin trong hàng đợi "Cần báo Zalo": gộp thành một việc thong_bao (bỏ tin nhắc buổi học và tin quá cũ); báo đã gửi thì hàng đợi đóng', async () => {
    const hv = await mkStudent('HV Tin Chờ', '0933111555'), old = await mkStudent('HV Tin Cũ', '0933111666');
    const now = new Date().toISOString(), older = new Date(Date.now() - 3 * 86400e3).toISOString();
    const t = await prisma.zaloTask.create({ data: { studentId: hv, reason: 'no_push', items: [{ type: 'schedule', title: 'Đổi giờ học', message: 'Chuyển sang 9h', at: now, key: 'k-1' }, { type: 'reminder', title: 'Nhắc lịch học', message: 'x', at: now, key: 'reminder-999-abc-hv-1' }] as any } });
    await prisma.zaloTask.create({ data: { studentId: old, reason: 'no_push', items: [{ type: 'schedule', title: 'Cũ', message: '', at: older, key: 'k-old' }] as any } });
    const b = await jobs(), j = mine(b, hv, 'thong_bao');
    expect(j).toHaveLength(1); expect(mine(b, old, 'thong_bao')).toHaveLength(0);
    expect(j[0].du_lieu.cac_tin).toHaveLength(1); expect(j[0].du_lieu.tin_nhan).toContain('Đổi giờ học'); expect(j[0].du_lieu.tin_nhan).not.toContain('Nhắc lịch học');
    await ack(j[0].ma_viec);
    expect((await prisma.zaloTask.findUniqueOrThrow({ where: { id: t.id } })).status).toBe('done');
    expect(mine(await jobs(), hv, 'thong_bao')).toHaveLength(0);
  });

  it('R2: học viên có 3 tin chờ (tiến độ, đổi lịch, học phí): tin_nhan có đúng một lời chào, mỗi tin một đoạn, giữ xuống dòng, không dấu đầu dòng', async () => {
    const hv = await mkStudent('HV Ba Tin Chờ', '0933111777'), now = new Date().toISOString();
    const progress = 'Đã xong lý thuyết 11 ngày, chưa có lịch thực hành. Hãy đăng ký lịch thực hành.\n\nBạn còn thiếu:\n- DAT: còn 20 giờ\n\nHãy sắp xếp học bổ sung hoặc liên hệ trung tâm để được hỗ trợ.';
    const t = await prisma.zaloTask.create({ data: { studentId: hv, reason: 'no_push', items: [{ type: 'schedule', title: 'Nhắc tiến độ học', message: progress, at: now, key: 'r2-a' }, { type: 'schedule', title: 'Giờ học đã đổi', message: 'Buổi sân thô chuyển sang 14:00–17:00.', at: now, key: 'r2-b' }, { type: 'debt', title: 'Nhắc học phí còn thiếu', message: 'Học viên: HV Ba Tin Chờ\nBạn còn nợ 1,000,000 VNĐ học phí.', at: now, key: 'r2-c' }] as any } });
    const j = mine(await jobs(), hv, 'thong_bao');
    expect(j).toHaveLength(1);
    const tn: string = j[0].du_lieu.tin_nhan;
    expect(tn).toBe(['Chào HV Ba Tin Chờ, trung tâm xin thông báo:', '', 'Nhắc tiến độ học:', ...progress.split('\n'), '', 'Giờ học đã đổi: Buổi sân thô chuyển sang 14:00–17:00.', '', 'Nhắc học phí còn thiếu:', 'Học viên: HV Ba Tin Chờ', 'Bạn còn nợ 1,000,000 VNĐ học phí.', '', 'Anh/chị vui lòng phản hồi để xác nhận đã nhận tin. Cảm ơn!'].join('\n'));
    expect(tn.match(/Chào /g)).toHaveLength(1); expect(tn).not.toContain('•');
    expect(j[0].du_lieu.cac_tin).toHaveLength(3);
    await prisma.zaloTask.update({ where: { id: t.id }, data: { status: 'done' } });
  });

  it('tin mới gộp vào sau lúc n8n lấy việc thì hàng đợi KHÔNG bị đóng nhầm; báo đã gửi nhắc buổi học thì gỡ tin nhắc trùng khỏi hàng đợi', async () => {
    const hv = await mkStudent('HV Tin Gộp', '0933111777'), now = new Date().toISOString();
    const t = await prisma.zaloTask.create({ data: { studentId: hv, reason: 'no_push', items: [{ type: 'debt', title: 'Nhắc học phí', message: 'a', at: now, key: 'k-a' }] as any } });
    const first = mine(await jobs(), hv, 'thong_bao')[0];
    await prisma.zaloTask.update({ where: { id: t.id }, data: { items: [{ type: 'debt', title: 'Nhắc học phí', message: 'a', at: now, key: 'k-a' }, { type: 'schedule', title: 'Hủy buổi', message: 'b', at: now, key: 'k-b' }] as any } });
    await ack(first.ma_viec);
    expect((await prisma.zaloTask.findUniqueOrThrow({ where: { id: t.id } })).status).toBe('pending');
    const second = mine(await jobs(), hv, 'thong_bao'); expect(second).toHaveLength(1); expect(second[0].ma_viec).not.toBe(first.ma_viec);
    await prisma.zaloTask.update({ where: { id: t.id }, data: { status: 'skipped' } });
    const s = await mkSession(hv, tomorrow(), '07:00');
    const r = await prisma.zaloTask.create({ data: { studentId: hv, reason: 'no_push', items: [{ type: 'reminder', title: 'Nhắc lịch học ngày mai', message: 'x', at: now, key: `reminder-${s.id}-zz-hv-${hv}` }] as any } });
    const j = (await buoi()).buoi.find((x) => x.hv_id === hv.toString(36) && x.bat_dau === '07:00')!;
    await ack(j.ma_buoi);
    expect((await prisma.zaloTask.findUniqueOrThrow({ where: { id: r.id } })).status).toBe('done');
  });
});

describe('Mốc nhắc việc: cấu hình một chỗ ở CMS, đồng bộ với cài đặt gốc', () => {
  const login = async () => { const a = request.agent(app.getHttpServer()); await a.post('/api/auth/login').send({ username: 'admin', password: PW }).expect(200); return a; };
  const today = () => nowVN().date;

  it('mốc sân thô là MỘT giá trị: đổi ở thẻ n8n thì cài đặt lý thuyết đổi theo (và ngược lại); 0 = chỉ sau khi xong lý thuyết', async () => {
    const admin = await login();
    await admin.put('/api/n8n-rules').send({ sanThoAfterTheoryDays: 9 }).expect(200);
    expect((await admin.get('/api/theory/config').expect(200)).body.config.earlyAfterDays).toBe(9);
    await admin.put('/api/theory/config').send({ earlyAfterDays: 5 }).expect(200);   // chỉnh từ trang lý thuyết (hoặc bản cũ) vẫn đồng bộ
    expect((await admin.get('/api/n8n-rules').expect(200)).body.sanThoAfterTheoryDays).toBe(5);
    await admin.put('/api/n8n-rules').send({ sanThoAfterTheoryDays: 0 }).expect(200);
    expect((await admin.get('/api/n8n-rules').expect(200)).body.sanThoAfterTheoryDays).toBe(0);
    expect((await admin.get('/api/theory/config').expect(200)).body.config.earlyAfterDays).toBe(0);
    await admin.put('/api/n8n-rules').send({}).expect(200);
    expect((await admin.get('/api/theory/config').expect(200)).body.config.earlyAfterDays).toBe(7);
  });

  it('số ngày nhắc buổi học: một giá trị chung với thông báo trong ứng dụng; API buoi-hoc mặc định theo đó', async () => {
    const admin = await login();
    expect((await get('/api/n8n/buoi-hoc').expect(200)).body.ngay).toBe(addDays(today(), 1));
    expect((await admin.put('/api/n8n-rules').send({ nhacLichTruocNgay: 0 }).expect(200)).body.nhacLichTruocNgay).toBe(0);
    expect((await admin.get('/api/notify-schedule').expect(200)).body.config.classReminder.daysBefore).toBe(0);
    expect((await get('/api/n8n/buoi-hoc').expect(200)).body.ngay).toBe(today());
    expect((await get('/api/n8n/buoi-hoc?ngay=2030-01-01').expect(200)).body.ngay).toBe('2030-01-01');   // n8n vẫn tự chọn ngày được
    await admin.put('/api/notify-schedule').send({ ...(await admin.get('/api/notify-schedule')).body.config, classReminder: { enabled: true, time: '18:00', daysBefore: 3 } }).expect(200);
    expect((await admin.get('/api/n8n-rules').expect(200)).body.nhacLichTruocNgay).toBe(3);   // chỉnh ở Lịch gửi thông báo cũng đồng bộ
    await admin.put('/api/n8n-rules').send({ nhacLichTruocNgay: 'abc' }).expect(400);
    expect((await admin.get('/api/n8n-rules').expect(200)).body.nhacLichTruocNgay).toBe(3);   // sai: không lưu, giữ giá trị cũ
    await admin.put('/api/n8n-rules').send({ nhacLichTruocNgay: 1 }).expect(200);
  });

  it('chỉ lấy tin thông báo trong N giờ: đổi ở CMS thì việc thong_bao đổi theo', async () => {
    const admin = await login();
    const hv = (await prisma.student.create({ data: { fullName: 'HV Tin Hai Ngày', status: 'Đang học', licenseClass: 'B', phone: '0933999111' } })).id;
    const at = new Date(Date.now() - 48 * 3600e3).toISOString();
    await prisma.zaloTask.create({ data: { studentId: hv, reason: 'no_push', items: [{ type: 'schedule', title: 'Đổi giờ', message: '', at, key: 'k-48' }] as any } });
    const mine = async () => ((await get('/api/n8n/viec-can-nhan').expect(200)).body.viec as any[]).filter((v) => v.hv_id === hv.toString(36) && v.loai === 'thong_bao');
    expect(await mine()).toHaveLength(0);                       // 48 giờ > 36 giờ mặc định
    await admin.put('/api/n8n-rules').send({ noticeMaxAgeHours: 72 }).expect(200);
    expect(await mine()).toHaveLength(1);
    await admin.put('/api/n8n-rules').send({ noticeMaxAgeHours: 9999 }).expect(400);   // ngoài khoảng: không lưu
    expect((await admin.get('/api/n8n-rules').expect(200)).body.noticeMaxAgeHours).toBe(72);
    await admin.put('/api/n8n-rules').send({ noticeMaxAgeHours: 36 }).expect(200);
  });
});

/** Học viên đã nhận tin gửi link của trường `truong` cách đây `truoc` ngày (n8n đã báo gửi được). */
const daNhanLink = async (id: number, truong: number, truoc: number) => {
  const key = `lms-khoa-${id}-${truong}-1`, at = new Date(Date.now() - truoc * 86400e3);
  await prisma.notification.create({ data: { recipientRole: 'hoc_vien', recipientId: id, notificationType: 'schedule', title: 'Học lý thuyết online 120 giờ', message: 'x', sourceKey: key, createdAt: at } });
  await prisma.n8nJob.create({ data: { jobCode: `thong_bao:${id.toString(36)}:9${truong}-${createHash('md5').update(key).digest('hex').slice(0, 8)}`, studentId: id, kind: 'thong_bao', channel: 'oa', ok: true, error: '', sentAt: at } });
};

describe('API 1 + API 7: hỏi tài khoản học online treo giờ', () => {
  const today = () => nowVN().date;
  const TK_OFF = { enabled: false, link: '', link2: '', dangDung: 1, matKhau: '', coMatKhau: true, laMacDinh: true, chiHoSo: '', cheTenDangNhap: false };
  const LINK = 'https://hoc.example.vn/treo-gio';
  const row = (loai: string, so_luong: number, don_vi: string) => ({ id: loai, ten: loai, loai, so_luong, don_vi, bat_buoc: true });
  const jobs = async () => ((await get('/api/n8n/viec-can-nhan').expect(200)).body.viec as any[]).filter((v) => v.loai === 'hoi_tk_treo_gio');
  const mineTk = async (id: number) => (await jobs()).filter((v) => v.hv_id === id.toString(36));
  let ag: ReturnType<typeof request.agent>;
  const rules = async () => (await ag.get('/api/n8n-rules').expect(200)).body;
  const save = (patch: Record<string, any>, tk?: Record<string, any>) => rules().then((r) => ag.put('/api/n8n-rules').send({ ...r, ...patch, tkTreoGio: { ...r.tkTreoGio, ...(tk ?? {}) } }));
  const BXT = 'https://shlxcgdbcantho.huelms.com', TRUONG = { link: BXT, link_khac: '', truong: 'Cần Thơ (BXT)' };   // chỉ hỏi học viên đã nhận tin gửi link
  let s1 = 0, s2 = 0, s3 = 0, k0 = 0;
  const mk = async (name: string, cccd: string, curriculum: any[], startAgo: number | null) => {
    const st = await prisma.student.create({ data: { fullName: name, status: 'Đang học', licenseClass: 'B', classId: k0, phone: '09' + cccd.slice(-8), cccd, curriculumSnapshot: { rows: curriculum } } });
    if (startAgo !== null) await prisma.student.update({ where: { id: st.id }, data: { data: { theory: { mode: 'online', startDate: addDays(today(), -startAgo), endDate: addDays(today(), 30), count: 6 } } } });
    if (startAgo) await daNhanLink(st.id, 1, startAgo);
    return st.id;
  };

  beforeAll(async () => {
    ag = request.agent(app.getHttpServer());
    await ag.post('/api/auth/login').send({ username: 'admin', password: PW }).expect(200);
    k0 = (await prisma.class.create({ data: { name: 'Khóa Hỏi TK', licenseClass: 'B', status: 'Đang mở', startDate: dateToDb(today()), capacity: 30, data: { khoa: { truongId: 1 } } } })).id;
    s1 = await mk('HV Treo Giờ Test Một', '079300000001', [row('ly_thuyet_online', 120, 'gio')], 8);
    s2 = await mk('HV Treo Giờ Test Hai', '079300000002', [row('ly_thuyet_online', 120, 'gio')], 8);
    s3 = await mk('HV Không Treo Giờ Test', '079300000003', [row('san_tho', 2, 'buoi')], 8);   // chương trình không có mục treo giờ
  });

  it('mặc định TẮT: có học viên đủ điều kiện nhưng API 1 không trả việc; chỉ quản trị đổi cấu hình', async () => {
    expect((await rules()).tkTreoGio).toEqual(TK_OFF);
    expect((await rules())).toMatchObject({ hoiTkTreoGioDays: 7, hoiLaiTkDays: 3 });
    expect(await jobs()).toHaveLength(0);
    await n8n().put('/api/n8n-rules').send({}).expect(401);
  });

  it('lưu cấu hình: link phải http(s), không trùng link Zoom lý thuyết, bật thì phải có link; lỗi thì không đổi gì', async () => {
    const bad = async (tk: any) => expect((await save({}, tk)).status).toBe(400);
    await bad({ enabled: true, link: '' });
    await bad({ enabled: false, link: 'ftp://hoc.example.vn/x' });
    await bad({ enabled: false, link: 'hoc.example.vn' });
    const on0 = (await ag.get('/api/theory/config').expect(200)).body.config.online;
    await ag.put('/api/theory/config').send({ online: { ...on0, joinUrl: 'https://zoom.us/j/123456789' } }).expect(200);
    const z = await save({}, { enabled: false, link: 'https://zoom.us/j/123456789/' });
    expect(z.status).toBe(400); expect(String(z.body.message)).toContain('Zoom');
    await ag.put('/api/theory/config').send({ online: on0 }).expect(200);
    expect((await rules()).tkTreoGio).toEqual(TK_OFF);
    const ok = await save({}, { enabled: true, link: LINK, matKhau: '  123456 ', chiHoSo: ` ${s1.toString(36).toUpperCase()}, zz!! ` });
    expect(ok.status).toBe(200); expect(ok.body.tkTreoGio).toEqual({ enabled: true, link: LINK, link2: '', dangDung: 1, matKhau: '', coMatKhau: true, laMacDinh: true, chiHoSo: s1.toString(36), cheTenDangNhap: false });
    expect(ok.body).toMatchObject({ sanThoAfterTheoryDays: 7, remindEveryDays: 3 });   // các mốc khác giữ nguyên khi chỉ đổi phần này
  });

  it('chỉ hồ sơ thử được hỏi; việc có link, tên đăng nhập là CCCD, mật khẩu; bỏ qua hạng không có mục treo giờ', async () => {
    const j = await jobs();
    expect(j.map((v) => v.hv_id)).toEqual([s1.toString(36)]);   // s2 đủ điều kiện nhưng nằm ngoài danh sách thử
    expect(j[0]).toEqual({ ma_viec: `hoi_tk_treo_gio:${s1.toString(36)}:1`, loai: 'hoi_tk_treo_gio', doi_tuong: 'hoc_vien', hv_id: s1.toString(36), ho_ten: 'HV Treo Giờ Test Một', sdt: '0900000001', zalo_id: '', hang: 'B', ho_so_thu: false, kenh_gui: 'chi_oa', lan: 1, du_lieu: { ...TRUONG, ten_dang_nhap: '079300000001', tai_khoan: 'số CCCD của bạn (…0001)', cccd_4_so_cuoi: '…0001', mat_khau: '123456', tra_loi_truoc: '' } });
    // bỏ danh sách thử → mọi học viên đủ điều kiện; học viên không có mục treo giờ vẫn không bị hỏi
    await save({}, { chiHoSo: '' });
    const all = (await jobs()).map((v) => v.hv_id);
    expect(all).toEqual(expect.arrayContaining([s1.toString(36), s2.toString(36)])); expect(all).not.toContain(s3.toString(36));
    // n8n báo gửi link lỗi / bỏ qua: coi như chưa nhận, không hỏi; nhận được 6 ngày: chưa tới mốc; đủ 7 ngày: hỏi
    const wl = { studentId: s2, kind: 'thong_bao' }, ngayTruoc = (n: number) => new Date(Date.now() - n * 86400e3);
    await prisma.n8nJob.updateMany({ where: wl, data: { ok: false, channel: 'bo_qua' } }); expect(await mineTk(s2)).toHaveLength(0);
    await prisma.n8nJob.updateMany({ where: wl, data: { ok: true, channel: 'gui_tay' } }); expect(await mineTk(s2)).toHaveLength(0);
    await prisma.n8nJob.updateMany({ where: wl, data: { channel: 'zbs', sentAt: ngayTruoc(6) } }); expect(await mineTk(s2)).toHaveLength(0);
    await prisma.n8nJob.updateMany({ where: wl, data: { sentAt: ngayTruoc(7) } }); expect(await mineTk(s2)).toHaveLength(1);
    await save({}, { chiHoSo: s1.toString(36) });
  });

  it('hai link chung và chọn link đang dùng: kiểm tra nhập sai; việc hỏi luôn dùng link trường của khóa, không dùng link chung', async () => {
    const A = 'https://shlxcgdbtaydo.huelms.com', B = 'https://shlxcgdbcantho.huelms.com';
    await save({}, { enabled: true, link: LINK, link2: '', dangDung: 1, chiHoSo: s1.toString(36) });
    const bad = async (tk: any, hint: string) => { const r = await save({}, tk); expect(r.status).toBe(400); expect(String(r.body.message)).toContain(hint); };
    await bad({ link: A, link2: A + '/', dangDung: 1 }, 'trùng nhau');
    await bad({ link: A, link2: 'ftp://x.vn/y', dangDung: 1 }, 'Link 2');
    await bad({ link: '', link2: B, dangDung: 1 }, 'chưa nhập');                 // đang dùng link 1 nhưng link 1 trống, link 2 có
    await bad({ link: '', link2: '', dangDung: 2, enabled: true }, 'trước khi bật');
    expect((await rules()).tkTreoGio).toMatchObject({ link: LINK, link2: '', dangDung: 1 });   // lỗi thì không đổi gì
    const r1 = await save({}, { link: A, link2: B, dangDung: 1 });
    expect(r1.status).toBe(200); expect(r1.body.tkTreoGio).toMatchObject({ link: A, link2: B, dangDung: 1 });
    expect((await jobs())[0].du_lieu).toMatchObject(TRUONG);
    const r2 = await save({}, { dangDung: 2 });
    expect(r2.status).toBe(200); expect(r2.body.tkTreoGio.dangDung).toBe(2);
    expect((await jobs())[0].du_lieu).toMatchObject(TRUONG);
    await save({}, { link: LINK, link2: '', dangDung: 1 });
  });

  it('trường đào tạo: việc hỏi theo trường của khóa dù hồ sơ chọn trường khác; nút gửi tay theo trường của khóa, rồi hồ sơ, rồi link chung; không xóa được trường đang dùng', async () => {
    const list0 = (await ag.get('/api/schools').expect(200)).body.items;
    expect(list0.map((x: any) => x.name)).toEqual(['Cần Thơ (BXT)', 'Vị Thanh', 'Tây Đô']);   // ba trường có sẵn
    expect((await ag.post('/api/schools/save').send({ id: 0, ten: 'Tay Do', link: 'https://x.huelms.com' })).status).toBe(400);   // trùng tên
    const added = await ag.post('/api/schools/save').send({ id: 0, ten: 'Trường Thử', link: 'truongthu.huelms.com' }).expect(201);
    const sid = added.body.item.id; expect(added.body.item.link).toBe('https://truongthu.huelms.com');
    const cur = await prisma.student.findUniqueOrThrow({ where: { id: s1 }, select: { data: true } });
    await prisma.student.update({ where: { id: s1 }, data: { data: { ...((cur.data as any) ?? {}), truong_id: sid } } });
    expect((await jobs())[0].du_lieu).toMatchObject(TRUONG);
    expect((await ag.get('/api/schools').expect(200)).body.items.find((x: any) => x.id === sid).students).toBe(1);
    const del = await ag.post('/api/schools/delete').send({ id: sid }); expect(del.status).toBe(400); expect(String(del.body.message)).toContain('còn 1 học viên');
    // khóa đã chọn trường: việc hỏi tài khoản, tin gửi tay và hồ sơ đều theo trường của khóa, dù hồ sơ chọn trường khác
    const cls = await prisma.class.create({ data: { name: 'CEK216 Thử', licenseClass: 'B', status: 'Đang mở', startDate: dateToDb(nowVN().date), capacity: 30, data: { khoa: { truongId: 3 } } } });
    await prisma.student.update({ where: { id: s1 }, data: { classId: cls.id } });
    expect(await jobs()).toHaveLength(0);   // trường mới: chưa nhận link mới thì chưa hỏi
    await daNhanLink(s1, 3, 7); expect((await jobs())[0].du_lieu).toMatchObject({ link: 'https://shlxcgdbtaydo.huelms.com', link_khac: '', truong: 'Tây Đô' });
    expect((await ag.get(`/api/students/${s1}/detail`).expect(200)).body.meta).toMatchObject({ truong: 'Tây Đô', truong_theo_khoa: '1' });
    expect((await ag.get(`/api/students/${s1}/form`).expect(200)).body.values).toMatchObject({ truong_id: String(sid), truong_khoa: 'Tây Đô' });
    await ag.post(`/api/students/${s1}/online-info`).expect(201);
    expect((await prisma.notification.findFirstOrThrow({ where: { recipientId: s1, title: 'Học lý thuyết online 120 giờ' }, orderBy: { id: 'desc' } })).message).toContain('https://shlxcgdbtaydo.huelms.com');
    expect((await ag.get('/api/schools').expect(200)).body.items.find((x: any) => x.id === 3).khoa).toEqual(['CEK216 Thử']);
    const delK = await ag.post('/api/schools/delete').send({ id: 3 }); expect(delK.status).toBe(400); expect(String(delK.body.message)).toContain('CEK216 Thử');
    // khóa chưa chọn trường: theo hồ sơ; hồ sơ cũng chưa chọn: link chung
    await prisma.class.update({ where: { id: cls.id }, data: { data: { khoa: { truongId: 0 } } } });
    expect(await jobs()).toHaveLength(0);
    expect((await ag.get(`/api/tien-do/${s1}`).expect(200)).body.coTruong).toBe(true);   // theo hồ sơ
    expect((await ag.get(`/api/students/${s1}/detail`).expect(200)).body.meta).toMatchObject({ truong: 'Trường Thử', truong_theo_khoa: '' });
    await prisma.student.update({ where: { id: s1 }, data: { data: cur.data as any, classId: null } }); await prisma.class.delete({ where: { id: cls.id } });
    expect((await ag.get(`/api/tien-do/${s1}`).expect(200)).body.coTruong).toBe(false);
    await prisma.student.update({ where: { id: s1 }, data: { classId: k0 } });
    expect((await jobs())[0].du_lieu).toMatchObject(TRUONG);
    await ag.post('/api/schools/delete').send({ id: sid }).expect(201);
    expect((await ag.get('/api/schools').expect(200)).body.items).toHaveLength(3);
  });

  it('chưa có lịch lý thuyết, chưa xếp khóa: vẫn hỏi sau ngày nhận link; chưa nhận link thì không hỏi dù đã học lý thuyết lâu', async () => {
    const a = await mk('HV Nhận Link Theo Hồ Sơ', '079300000094', [row('ly_thuyet_online', 120, 'gio')], null), c = await mk('HV Chưa Nhận Link', '079300000095', [row('ly_thuyet_online', 120, 'gio')], 30);
    await prisma.student.update({ where: { id: a }, data: { classId: null, data: { truong_id: 3 } } }); await daNhanLink(a, 3, 7);
    await prisma.notification.deleteMany({ where: { recipientId: c } }); await prisma.n8nJob.deleteMany({ where: { studentId: c } });
    await save({}, { chiHoSo: [a, c].map((x) => x.toString(36)).join(',') });
    const j = await jobs(); expect(j.map((v) => v.hv_id)).toEqual([a.toString(36)]);
    expect(j[0]).toMatchObject({ lan: 1, du_lieu: { link: 'https://shlxcgdbtaydo.huelms.com', link_khac: '', truong: 'Tây Đô' } });
    await save({}, { chiHoSo: s1.toString(36) });
  });

  it('chưa đến mốc (7 ngày sau ngày nhận link): chưa hỏi; chỉnh mốc ở CMS thì việc đổi theo', async () => {
    const early = await mk('HV Treo Giờ Test Sớm', '079300000004', [row('ly_thuyet_online', 120, 'gio')], 3);
    await save({}, { chiHoSo: `${s1.toString(36)},${early.toString(36)}` });
    expect(await mineTk(early)).toHaveLength(0);
    await save({ hoiTkTreoGioDays: 3 });
    expect(await mineTk(early)).toHaveLength(1);
    await save({ hoiTkTreoGioDays: 7 }); await save({}, { chiHoSo: s1.toString(36) });
    expect(await mineTk(early)).toHaveLength(0);
  });

  it('luồng đầy đủ: gửi → báo đã gửi → "chưa có" (cần cấp, chống trùng request_id) → hỏi lại sau mốc → "đã có" thì ngừng', async () => {
    const hv = s1.toString(36), sent = (code: string) => post('/api/n8n/da-gui', { request_id: newRid(), ma_viec: code, hv_id: hv, kenh: 'oa', ok: true }).expect(200);
    await sent(`hoi_tk_treo_gio:${hv}:1`);
    expect(await mineTk(s1)).toHaveLength(0);                       // vừa gửi xong
    const ans = (body: any) => post('/api/n8n/tk-treo-gio', body);
    // kiểm tra dữ liệu
    expect((await ans({ request_id: newRid(), hv_id: hv, trang_thai: 'khac' }).expect(400)).body.code).toBe('du_lieu_sai');
    expect((await ans({ request_id: newRid(), hv_id: 'zzzzzz', trang_thai: 'da_co' }).expect(404)).body.code).toBe('khong_thay_hoc_vien');
    expect((await ans({ hv_id: hv, trang_thai: 'da_co' }).expect(400)).body.code).toBe('thieu_request_id');
    await get('/api/n8n/viec-can-nhan', null).expect(401); await n8n().post('/api/n8n/tk-treo-gio').send({ request_id: newRid(), hv_id: hv, trang_thai: 'da_co' }).expect(401);
    // chưa có
    const rq = `tk-${hv}-chua_co-${Date.now()}`;
    expect((await ans({ request_id: rq, hv_id: hv, trang_thai: 'chua_co' }).expect(200)).body).toEqual({ ok: true });
    expect((await ans({ request_id: rq, hv_id: hv, trang_thai: 'chua_co' }).expect(200)).body).toEqual({ ok: true });   // gọi lại cùng request_id
    expect(((await prisma.student.findUniqueOrThrow({ where: { id: s1 } })).data as any).tkTreoGio).toMatchObject({ trang_thai: 'chua_co', nguon: 'n8n' });
    const at1 = ((await prisma.student.findUniqueOrThrow({ where: { id: s1 } })).data as any).tkTreoGio.at;
    await ans({ request_id: newRid(), hv_id: hv, trang_thai: 'chua_co' }).expect(200);   // bấm lại trong ngày: giữ mốc cũ
    expect(((await prisma.student.findUniqueOrThrow({ where: { id: s1 } })).data as any).tkTreoGio.at).toBe(at1);
    expect(await mineTk(s1)).toHaveLength(0);                       // mới trả lời: chưa hỏi lại ngay (mặc định 3 ngày)
    await save({ hoiLaiTkDays: 0 });
    const again = await mineTk(s1);
    expect(again).toHaveLength(1); expect(again[0]).toMatchObject({ ma_viec: `hoi_tk_treo_gio:${hv}:2`, lan: 2, du_lieu: { tra_loi_truoc: 'chua_co', link: BXT } });
    await sent(again[0].ma_viec);
    // đã hỏi lại, chưa trả lời: nhắc theo remindEveryDays (3 ngày) chứ không hỏi liên tục
    expect(await mineTk(s1)).toHaveLength(0);
    const later = ((await get(`/api/n8n/viec-can-nhan?ngay=${addDays(today(), 3)}`).expect(200)).body.viec as any[]).filter((v) => v.loai === 'hoi_tk_treo_gio' && v.hv_id === hv);
    expect(later).toHaveLength(1); expect(later[0].ma_viec).toBe(`hoi_tk_treo_gio:${hv}:3`);
    // đã có → ngừng hẳn
    await ans({ request_id: newRid(), hv_id: hv, trang_thai: 'da_co' }).expect(200);
    expect(((await prisma.student.findUniqueOrThrow({ where: { id: s1 } })).data as any).tkTreoGio.trang_thai).toBe('da_co');
    expect(await mineTk(s1)).toHaveLength(0);
    expect(((await get(`/api/n8n/viec-can-nhan?ngay=${addDays(today(), 30)}`).expect(200)).body.viec as any[]).filter((v) => v.loai === 'hoi_tk_treo_gio' && v.hv_id === hv)).toHaveLength(0);
    await save({ hoiLaiTkDays: 3 });
  });

  it('nhân viên đánh dấu đã cấp (da_cap) thì ngừng hỏi; đủ giờ treo cũng ngừng; học viên nghỉ không bị hỏi; tắt công tắc thì hết việc', async () => {
    await save({}, { chiHoSo: '' });
    expect((await mineTk(s2)).length).toBe(1);
    const d: any = (await prisma.student.findUniqueOrThrow({ where: { id: s2 } })).data;
    await prisma.student.update({ where: { id: s2 }, data: { data: { ...d, tkTreoGio: { trang_thai: 'da_cap', at: new Date().toISOString() } } } });
    expect(await mineTk(s2)).toHaveLength(0);
    await prisma.student.update({ where: { id: s2 }, data: { data: d } });
    expect((await mineTk(s2)).length).toBe(1);
    await prisma.student.update({ where: { id: s2 }, data: { onlineHours: 120 } });   // đủ giờ treo
    expect(await mineTk(s2)).toHaveLength(0);
    await prisma.student.update({ where: { id: s2 }, data: { onlineHours: 0 } });
    expect((await mineTk(s2)).length).toBe(1);
    await prisma.student.update({ where: { id: s2 }, data: { status: 'Bảo lưu' } });
    expect(await mineTk(s2)).toHaveLength(0);
    await prisma.student.update({ where: { id: s2 }, data: { status: 'Đang học' } });
    await save({}, { enabled: false });
    expect(await jobs()).toHaveLength(0);
    expect((await rules()).tkTreoGio).toMatchObject({ enabled: false, link: LINK });   // tắt nhưng giữ link
  });
});

describe('CMS: nhân viên đánh dấu "đã cấp tài khoản" học treo giờ', () => {
  const today = () => nowVN().date;
  let ag: ReturnType<typeof request.agent>, id = 0;
  const jobs = async () => ((await get('/api/n8n/viec-can-nhan').expect(200)).body.viec as any[]).filter((v) => v.loai === 'hoi_tk_treo_gio' && v.hv_id === id.toString(36));
  const row = async () => ((await ag.get('/api/tien-do').expect(200)).body.rows as any[]).find((r) => r.id === id);
  const dataOf = async () => (await prisma.student.findUniqueOrThrow({ where: { id } })).data as any;

  beforeAll(async () => {
    ag = request.agent(app.getHttpServer());
    await ag.post('/api/auth/login').send({ username: 'admin', password: PW }).expect(200);
    const st = await prisma.student.create({ data: { fullName: 'HV Cấp TK Test', status: 'Đang học', licenseClass: 'B', classId: (await prisma.class.create({ data: { name: 'Khóa Cấp TK', licenseClass: 'B', status: 'Đang mở', startDate: dateToDb(today()), capacity: 30, data: { khoa: { truongId: 1 } } } })).id, phone: '0900000099', cccd: '079300000099', curriculumSnapshot: { rows: [{ id: 'lt', ten: 'lt', loai: 'ly_thuyet_online', so_luong: 120, don_vi: 'gio', bat_buoc: true }] }, data: { theory: { mode: 'online', startDate: addDays(today(), -10), endDate: addDays(today(), 30), count: 6 } } } });
    id = st.id; await daNhanLink(id, 1, 8);
    const r = (await ag.get('/api/n8n-rules').expect(200)).body;
    await ag.put('/api/n8n-rules').send({ ...r, tkTreoGio: { ...r.tkTreoGio, enabled: true, link: 'https://hoc.example.vn/treo-gio', chiHoSo: id.toString(36) } }).expect(200);
  });
  afterAll(async () => { const r = (await ag.get('/api/n8n-rules')).body; await ag.put('/api/n8n-rules').send({ ...r, tkTreoGio: { ...r.tkTreoGio, enabled: false, chiHoSo: '' } }); });

  it('học viên báo "chưa có" → hiện "cần cấp" ở danh sách và chi tiết Tiến độ; nhân viên đánh dấu đã cấp → n8n ngừng hỏi; bỏ đánh dấu → hỏi lại', async () => {
    expect(await jobs()).toHaveLength(1);
    expect((await row()).tk).toBe('');
    await post('/api/n8n/tk-treo-gio', { request_id: newRid(), hv_id: id.toString(36), trang_thai: 'chua_co' }).expect(200);
    expect((await row()).tk).toBe('chua_co');
    expect((await ag.get(`/api/tien-do/${id}`).expect(200)).body.tk).toMatchObject({ trang_thai: 'chua_co' });

    const on = await ag.post(`/api/students/${id}/tk-treo-gio`).send({ on: true }).expect(201);
    expect(on.body).toMatchObject({ changed: true }); expect((await dataOf()).tkTreoGio).toMatchObject({ trang_thai: 'da_cap', nguon: 'nhan_vien' });
    expect((await ag.post(`/api/students/${id}/tk-treo-gio`).send({ on: true }).expect(201)).body.changed).toBe(false);   // bấm lại không đổi
    expect((await row()).tk).toBe('da_cap');
    const r1 = (await ag.get('/api/n8n-rules').expect(200)).body; await ag.put('/api/n8n-rules').send({ ...r1, hoiLaiTkDays: 0 }).expect(200);
    expect(await jobs()).toHaveLength(0);   // đã cấp: ngừng hỏi dù đã quá mốc hỏi lại

    expect((await ag.post(`/api/students/${id}/tk-treo-gio`).send({ on: false }).expect(201)).body.changed).toBe(true);
    expect((await dataOf()).tkTreoGio).toBeUndefined();
    expect((await ag.post(`/api/students/${id}/tk-treo-gio`).send({ on: false }).expect(201)).body.changed).toBe(false);
    expect(await jobs()).toHaveLength(1);
    await ag.put('/api/n8n-rules').send({ ...r1, hoiLaiTkDays: 3 }).expect(200);
    expect(await prisma.auditLog.count({ where: { moduleName: 'hoc-vien', entityId: id, actionName: 'update', entityTitle: { contains: 'tài khoản học treo giờ' } } })).toBe(3);   // học viên báo chưa có (n8n) + nhân viên đánh dấu + bỏ đánh dấu
  });

  it('học viên đã báo "đã có" thì nút của nhân viên không ghi đè; chỉ nhân viên văn phòng được bấm', async () => {
    await post('/api/n8n/tk-treo-gio', { request_id: newRid(), hv_id: id.toString(36), trang_thai: 'da_co' }).expect(200);
    expect((await ag.post(`/api/students/${id}/tk-treo-gio`).send({ on: false }).expect(201)).body.changed).toBe(false);
    expect((await dataOf()).tkTreoGio.trang_thai).toBe('da_co');
    await n8n().post(`/api/students/${id}/tk-treo-gio`).send({ on: true }).expect(401);
    const stu = request.agent(app.getHttpServer());
    await prisma.account.create({ data: { username: 'hv_cap_tk', passwordHash: hashPassword(PW), role: 'hoc_vien', entityId: id } });
    await stu.post('/api/auth/login').send({ username: 'hv_cap_tk', password: PW }).expect(200);
    await stu.post(`/api/students/${id}/tk-treo-gio`).send({ on: true }).expect(403);
  });
});

describe('Việc canh_bao_tien_do: báo nhóm nhân viên về học viên chậm tiến độ', () => {
  let ag: ReturnType<typeof request.agent>, owner = 0;
  const jobs = async () => ((await get('/api/n8n/viec-can-nhan').expect(200)).body.viec as any[]).filter((v) => v.loai === 'canh_bao_tien_do');
  const setMode = (mode: string, extra: Record<string, any> = {}) => ag.get('/api/notify-schedule').then((r) => ag.put('/api/notify-schedule').send({ ...r.body.config, progressAlert: { ...r.body.config.progressAlert, zaloNhanVien: mode, ...extra } }));
  const mkNote = (role: string, rid: number, title: string, message: string, key: string, createdAt?: Date) => prisma.notification.create({ data: { recipientRole: role, recipientId: rid, notificationType: 'progress_alert', title, message, sourceKey: key, ...(createdAt ? { createdAt } : {}) } });
  const sent = (code: string, ok = true) => post('/api/n8n/da-gui', { request_id: newRid(), ma_viec: code, kenh: 'nhom', ok });

  beforeAll(async () => {
    ag = request.agent(app.getHttpServer());
    await ag.post('/api/auth/login').send({ username: 'admin', password: PW }).expect(200);
    owner = (await prisma.staff.create({ data: { fullName: 'Sắp lịch Zalo Test', role: 'sap_lich' } })).id;
    await mkNote('sap_lich', owner, 'Học viên chậm tiến độ (2)', '• HV Một Test: vắng\n• HV Hai Test: chậm', 'prog-nv-zalo-1');
    await mkNote('admin', 0, 'Học viên chậm tiến độ (1)', '• HV Ba Test: chậm', 'prog-nv-zalo-2');
    await mkNote('sap_lich', owner, 'Học viên chậm tiến độ (9)', '• HV Cũ Test', 'prog-nv-zalo-old', new Date(Date.now() - 3 * 86400e3));   // quá 36 giờ
  });
  afterAll(async () => { await setMode('tat'); });

  it('mặc định tắt: n8n không nhận việc; cấu hình sai bị chặn; chỉ quản trị đổi', async () => {
    expect(await jobs()).toHaveLength(0);
    const bad = await setMode('tung_nguoi', { baoNhanVien: false });
    expect(bad.status).toBe(400); expect(String(bad.body.message)).toContain('báo người phụ trách');
    expect((await ag.get('/api/notify-schedule').expect(200)).body.config.progressAlert.zaloNhanVien).toBe('tat');
    expect((await setMode('khong_hop_le')).body.config.progressAlert.zaloNhanVien).toBe('tat');
    await n8n().put('/api/notify-schedule').send({}).expect(401);
  });

  it('mỗi người phụ trách một việc: đúng dạng, tin nhắn soạn sẵn, tin quá 36 giờ không đưa; báo đã gửi thì không trả lại, báo lỗi thì còn', async () => {
    expect((await setMode('tung_nguoi', { zaloNhom: 'Nhóm Zalo Test' })).status).toBe(200);
    const j = await jobs();
    expect(j).toHaveLength(2);
    const one = j.find((x) => x.ma_viec.startsWith(`canh_bao_tien_do:nv${owner.toString(36)}:`))!, adm = j.find((x) => x.ma_viec.startsWith('canh_bao_tien_do:ad:'))!;
    expect(one).toMatchObject({ loai: 'canh_bao_tien_do', doi_tuong: 'nhom', hv_id: '', ho_ten: 'Sắp lịch Zalo Test', du_lieu: { che_do: 'tung_nguoi', nhom: 'Nhóm Zalo Test', so_hoc_vien: 2 } });
    expect(one.du_lieu.tin_nhan).toBe('Người phụ trách: Sắp lịch Zalo Test\nHọc viên chậm tiến độ (2)\n• HV Một Test: vắng\n• HV Hai Test: chậm');
    expect(one.du_lieu.cac_tin).toEqual([{ nguoi_phu_trach: 'Sắp lịch Zalo Test', tieu_de: 'Học viên chậm tiến độ (2)', noi_dung: '• HV Một Test: vắng\n• HV Hai Test: chậm' }]);
    expect(adm.ho_ten).toBe('Quản trị'); expect(adm.du_lieu.so_hoc_vien).toBe(1);
    expect(JSON.stringify(j)).not.toContain('HV Cũ Test');
    expect((await sent(one.ma_viec, false).expect(200)).body).toEqual({ ok: true });
    expect(await jobs()).toHaveLength(2);                                        // báo lỗi: còn để thử lại
    expect((await sent(one.ma_viec).expect(200)).body).toEqual({ ok: true });
    expect((await jobs()).map((x) => x.ma_viec)).toEqual([adm.ma_viec]);         // đã gửi: không trả lại
    expect(await prisma.n8nJob.findUniqueOrThrow({ where: { jobCode: one.ma_viec } })).toMatchObject({ ok: true, kind: 'canh_bao_tien_do', studentId: 0, channel: 'nhom' });
    expect((await post('/api/n8n/da-gui', { request_id: newRid(), ma_viec: 'canh_bao_tien_do:nvzz:1', kenh: 'nhom', ok: 'true' }).expect(400)).body.code).toBe('du_lieu_sai');
    expect((await post('/api/n8n/da-gui', { request_id: newRid(), ma_viec: 'canh_bao_tien_do:@@:1', kenh: 'nhom', ok: true }).expect(400)).body.code).toBe('du_lieu_sai');
  });

  it('một tin tổng hợp mỗi ngày: gộp mọi người phụ trách; báo đã gửi thì không trả lại; có tin mới trong ngày thì việc mới', async () => {
    await prisma.n8nJob.deleteMany({ where: { kind: 'canh_bao_tien_do' } });
    expect((await setMode('tong')).status).toBe(200);
    const j = await jobs();
    expect(j).toHaveLength(1);
    expect(j[0]).toMatchObject({ doi_tuong: 'nhom', ho_ten: 'Nhóm nhân viên', du_lieu: { che_do: 'tong', so_hoc_vien: 3 } });
    expect(j[0].ma_viec).toMatch(/^canh_bao_tien_do:all:\d{8}-\d+$/);
    expect(j[0].du_lieu.tin_nhan.split('\n')[0]).toBe('Học viên chậm tiến độ (3)');
    for (const t of ['Sắp lịch Zalo Test', 'Quản trị', 'HV Một Test', 'HV Ba Test']) expect(j[0].du_lieu.tin_nhan).toContain(t);
    expect(j[0].du_lieu.cac_tin).toHaveLength(2);
    await sent(j[0].ma_viec).expect(200);
    expect(await jobs()).toHaveLength(0);
    await mkNote('sap_lich', owner, 'Học viên chậm tiến độ (1)', '• HV Bốn Test: chậm', 'prog-nv-zalo-3');
    const j2 = await jobs();
    expect(j2).toHaveLength(1); expect(j2[0].ma_viec).not.toBe(j[0].ma_viec); expect(j2[0].du_lieu.so_hoc_vien).toBe(4);
  });

  it('gửi thử: bật Zalo nhân viên + ô chỉ áp cho hồ sơ + bấm gửi thử thì có việc canh_bao_tien_do mang nội dung (THỬ); ô trống thì không gửi được', async () => {
    await prisma.n8nJob.deleteMany({ where: { kind: 'canh_bao_tien_do' } }); await prisma.notification.deleteMany({ where: { notificationType: 'progress_alert' } });
    const stId = (await prisma.student.findFirstOrThrow({ where: { fullName: 'HV N8n A' } })).id;
    expect((await setMode('tung_nguoi', { chiHoSo: '' })).status).toBe(200);
    expect((await ag.post('/api/notify-schedule/progress-test')).status).toBe(400);
    expect(await jobs()).toHaveLength(0);
    expect((await setMode('tung_nguoi', { chiHoSo: stId.toString(36) })).status).toBe(200);
    const t = await ag.post('/api/notify-schedule/progress-test').expect(201);
    expect(t.body).toMatchObject({ ok: true, hv_id: stId.toString(36) });
    const j = await jobs();
    expect(j).toHaveLength(1); expect(j[0].ma_viec).toMatch(/^canh_bao_tien_do:ad:\d+$/);
    expect(j[0].du_lieu.tin_nhan).toContain('(THỬ) kiểm tra luồng cảnh báo'); expect(j[0].du_lieu.so_hoc_vien).toBe(1);
    await ag.post('/api/notify-schedule/progress-test').expect(201);
    expect(await jobs()).toHaveLength(2);   // mỗi lần bấm một mã nguồn khác
    await setMode('tat', { chiHoSo: '' });
  });

  it('tắt lại thì không còn việc; không ảnh hưởng việc của học viên', async () => {
    await setMode('tat');
    expect(await jobs()).toHaveLength(0);
    const all = ((await get('/api/n8n/viec-can-nhan').expect(200)).body.viec as any[]);
    expect(all.every((v) => v.loai !== 'canh_bao_tien_do')).toBe(true);
  });
});
