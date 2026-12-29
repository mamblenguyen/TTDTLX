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

/** Yêu cầu tổng hợp 29/12: làm mới tin lúc gửi, giữ việc khác tới khi chào, buổi đầu, treo giờ, xem trước, bỏ qua việc cũ. */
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

const mkHv = async (name: string, phone: string, extra: Record<string, any> = {}) => (await prisma.student.create({ data: { fullName: name, status: 'Đang học', licenseClass: 'B', phone, ...extra } })).id;

const today = () => nowVN().date;
const task = (studentId: number, items: any[]) => prisma.zaloTask.create({ data: { studentId, reason: 'no_push', items: items as any } });
const it = (type: string, title: string, message: string, key: string) => ({ type, title, message, at: new Date().toISOString(), key });
const queue = async () => (await admin.get('/api/zalo-tasks').expect(200)).body.items as any[];

describe('M1-M4: làm mới tin trong hàng chờ lúc gửi', () => {
  it('link localhost → địa chỉ công khai, che số CCCD, tính lại số nợ, bỏ tin hết nợ / chưa tới hạn / hồ sơ mới', async () => {
    process.env.PUBLIC_ORIGIN = 'https://admin.thu-nghiem.vn';
    const t0 = today(), sched = (d1: number, d2: number) => [{ date: addDays(t0, d1), amount: 8000000 }, { date: addDays(t0, d2), amount: 8000000 }];
    const debt = (id: number) => it('debt', 'Nhắc học phí còn thiếu', 'Học viên: A\nBạn còn nợ 14,000,000 VNĐ học phí. Vui lòng liên hệ trung tâm để đóng học phí.', `debt-${id}-2026W52`);
    const mk = (name: string, phone: string, extra: Record<string, any>) => mkHv(name, phone, { tuitionTotal: 16000000, data: { openingPaid: 8000000 }, ...extra });
    const due = await mk('Nợ Đến Hạn', '0955110001', { feeSchedule: sched(-10, -2) }), notDue = await mk('Nợ Chưa Hạn', '0955110002', { feeSchedule: sched(-10, 40) });
    const fresh = await mk('Hồ Sơ Mới', '0955110003', { status: 'Mới tiếp nhận', feeSchedule: sched(-10, -2) }), paid = await mk('Đã Đóng Đủ', '0955110004', { data: { openingPaid: 16000000 }, feeSchedule: sched(-10, -2) });
    const tDue = await task(due, [debt(due), it('schedule', 'Lịch học mới', 'Bấm vào link: http://localhost:3000/admin/xac-nhan-ly-thuyet?t=abc. Tài khoản: số CCCD của bạn (079111111111)', 'k-s-1')]);
    const tNot = await task(notDue, [debt(notDue)]), tNew = await task(fresh, [debt(fresh)]), tPaid = await task(paid, [debt(paid)]);
    const rows = await queue(), mine = rows.find((r) => r.id === tDue.id);
    expect(mine).toBeTruthy();
    expect(mine.text).toContain('còn nợ 8,000,000 VNĐ'); expect(mine.text).not.toContain('14,000,000');
    expect(mine.text).toContain('https://admin.thu-nghiem.vn/admin/xac-nhan-ly-thuyet?t=abc'); expect(mine.text).not.toContain('localhost');
    expect(mine.text).toContain('(…1111)'); expect(mine.text).not.toContain('079111111111');
    for (const id of [tNot.id, tNew.id, tPaid.id]) { expect(rows.some((r) => r.id === id)).toBe(false); expect((await prisma.zaloTask.findUnique({ where: { id } }))!.status).toBe('skipped'); }
    expect((await prisma.zaloTask.findUnique({ where: { id: tDue.id } }))!.status).toBe('pending');
  });
  it('tin lịch lý thuyết: lấy lại lịch hệ thống, chỉ buổi chưa diễn ra, giờ đúng giờ buổi; hết buổi thì bỏ qua', async () => {
    const t0 = today();
    const id = await mkHv('Lịch Cũ', '0955110010', { data: { theory: { mode: 'online', startDate: addDays(t0, -14), endDate: addDays(t0, 21), enrolledAt: new Date().toISOString() } } });
    const days = [-14, -7, 7, 14, 21];
    for (const [i, d] of days.entries()) {
      const s = await prisma.session.create({ data: { type: 'Lý thuyết', category: 'ly_thuyet', classId: null, date: dateToDb(addDays(t0, d)), startTime: '19:00', endTime: '21:00', data: { theory: true, mode: 'online' } } });
      await prisma.sessionParticipant.create({ data: { sessionId: s.id, studentId: id, kind: 'guest' } }); void i;
    }
    const t = await task(id, [it('schedule', 'Lịch học lý thuyết (học online)', '6 buổi lý thuyết, mỗi tuần một buổi:\nBuổi 1: Thứ Năm 10/12/2026 lúc 18:00\nBuổi 2: Thứ Năm 17/12/2026 lúc 18:00', `theory-${id}-1`)]);
    const r = (await queue()).find((x) => x.id === t.id);
    expect(r).toBeTruthy();
    const noiDung: string = r.tin[0].noi_dung;
    expect(noiDung).toContain('19:00'); expect(noiDung).not.toContain('18:00'); expect(noiDung).toContain('Còn 3 buổi');
    expect(noiDung).toContain(addDays(t0, 7).split('-').reverse().join('/')); expect(noiDung).not.toContain(addDays(t0, -7).split('-').reverse().join('/'));
    // mọi buổi đã qua → bỏ qua
    const old = await mkHv('Lịch Qua Hết', '0955110011', { data: { theory: { mode: 'online', startDate: addDays(t0, -30), endDate: addDays(t0, -9), enrolledAt: new Date().toISOString() } } });
    for (const d of [-30, -23, -16, -9]) { const s = await prisma.session.create({ data: { type: 'Lý thuyết', category: 'ly_thuyet', classId: null, date: dateToDb(addDays(t0, d)), startTime: '19:00', endTime: '21:00', data: { theory: true, mode: 'online' } } }); await prisma.sessionParticipant.create({ data: { sessionId: s.id, studentId: old, kind: 'guest' } }); }
    const t2 = await task(old, [it('schedule', 'Lịch học lý thuyết (học online)', '4 buổi lý thuyết', `theory-${old}-1`)]);
    expect((await queue()).some((x) => x.id === t2.id)).toBe(false); expect((await prisma.zaloTask.findUnique({ where: { id: t2.id } }))!.status).toBe('skipped');
  });
});

describe('M5: bỏ qua việc tạo trước mốc', () => {
  it('nút bỏ qua: việc cũ chuyển Bỏ qua, việc tạo sau mốc giữ nguyên; tắt môi trường thử cũng tự bỏ qua', async () => {
    const a = await mkHv('Việc Cũ', '0955110020'), t1 = await task(a, [it('schedule', 'Lịch', 'x', 'k-old')]);
    await new Promise((r) => setTimeout(r, 30));
    const r = (await admin.post('/api/test-env/bo-qua-truoc').send({}).expect(201)).body;
    expect(r.ok).toBe(true); expect(r.tasks).toBeGreaterThanOrEqual(1);
    expect(await prisma.zaloTask.findUnique({ where: { id: t1.id } })).toMatchObject({ status: 'skipped', note: expect.stringContaining('Bỏ qua') });
    const b = await mkHv('Việc Mới', '0955110021'), t2 = await task(b, [it('schedule', 'Lịch', 'x', 'k-new')]);
    expect((await prisma.zaloTask.findUnique({ where: { id: t2.id } }))!.status).toBe('pending');
    // bật rồi tắt môi trường thử: việc đang chờ khi tắt bị bỏ qua
    await admin.put('/api/test-env').send({ enabled: true, hoSo: hv(a) }).expect(200);
    const t3 = await task(b, [it('schedule', 'Lịch khác', 'y', 'k-new-2')]);
    await new Promise((res) => setTimeout(res, 30));
    await admin.put('/api/test-env').send({ enabled: false }).expect(200);
    expect(await prisma.zaloTask.findUnique({ where: { id: t3.id } })).toMatchObject({ status: 'skipped' });
    await admin.post('/api/test-env/bo-qua-truoc').send({ truoc: 'sai' }).expect(400);
  });
});

describe('M6: chào học viên mới trước, giữ các việc khác', () => {
  it('chưa được chào: API 1 chỉ trả tin chào; n8n báo xong thì trả các việc còn lại', async () => {
    await setRules({ loaiBat: { ho_so_moi: true, thong_bao_khoa: true }, xacNhanLich: { hoSoMoiTu: '2000-01-01', webhookHoSoMoi: '' } });
    const cls = await prisma.class.create({ data: { name: 'Khóa giữ việc', licenseClass: 'B', status: 'Đang mở', startDate: dateToDb(today()), capacity: 30, data: { khoa: { ltOnline: '2027-01-05' } } } });
    const a = await mkHv('Chưa Chào', '0955110030', { classId: cls.id, cccd: '079555555555' }), a1 = await mkHv('Hạng A1', '0955110031', { classId: cls.id });
    await prisma.student.update({ where: { id: a1 }, data: { licenseClass: 'A1' } });
    await admin.post(`/api/class-form/${cls.id}/gui-tin-khoa`).expect(201);
    const j1 = await jobs();
    expect(mine(j1, a).map((v) => v.loai)).toEqual(['ho_so_moi']);
    expect(mine(j1, a)[0]).toMatchObject({ ma_viec: `ho_so_moi:${hv(a)}:1`, du_lieu: { ly_thuyet_theo_khoa: true, ngay_ly_thuyet_online: '2027-01-05' } });
    expect(mine(j1, a1, 'thong_bao_khoa')).toHaveLength(0);   // hạng A1 không chào, nhưng khóa vẫn gửi theo quy tắc khóa (A1 không học lý thuyết theo lịch: không bị giữ)
    await post('/api/n8n/da-gui', { request_id: rid(), ma_viec: `ho_so_moi:${hv(a)}:1`, hv_id: hv(a), kenh: 'oa', ok: true }).expect(200);
    const j2 = await jobs();
    expect(mine(j2, a, 'ho_so_moi')).toHaveLength(0); expect(mine(j2, a, 'thong_bao_khoa')).toHaveLength(1);
    // bỏ qua cũng thả việc
    const b = await mkHv('Bỏ Qua Chào', '0955110032', { classId: cls.id });
    expect(mine(await jobs(), b).map((v) => v.loai)).toEqual(['ho_so_moi']);
    await post('/api/n8n/da-gui', { request_id: rid(), ma_viec: `ho_so_moi:${hv(b)}:1`, hv_id: hv(b), trang_thai: 'bo_qua', ly_do: 'khong_co_zalo' }).expect(200);
    expect(mine(await jobs(), b, 'thong_bao_khoa')).toHaveLength(1);
  });
});

describe('M7-M9: buổi đầu, đổi lịch, treo giờ', () => {
  let courseId = 0;
  beforeAll(async () => {
    courseId = (await prisma.course.create({ data: { title: 'B thử', licenseClass: 'B', curriculum: [{ id: 'lt', ten: 'Lý thuyết tại lớp', loai: 'ly_thuyet', so_luong: 6, don_vi: 'buoi', bat_buoc: true }, { id: 'on', ten: 'Lý thuyết online', loai: 'ly_thuyet_online', so_luong: 120, don_vi: 'gio', bat_buoc: true }, { id: 'st', ten: 'Sân thô', loai: 'san_tho', so_luong: 4, don_vi: 'buoi', bat_buoc: false }] as any } })).id;
  });
  it('chọn buổi đầu đã qua: xếp đủ 6 buổi từ ngày đó, buổi đã qua tính là đã học (không cần điểm danh)', async () => {
    const cfg = (await admin.get('/api/theory/config').expect(200)).body.config, wd = Number(cfg.online.weekday);
    let d = addDays(today(), -14); while ((new Date(d + 'T12:00:00Z').getUTCDay() || 7) !== wd) d = addDays(d, -1);
    const id = await mkHv('Buổi Đầu', '0955110040', { courseId });
    await admin.post(`/api/theory/students/${id}/enroll`).send({ mode: 'online', batDau: addDays(d, 1) }).expect(400);   // sai thứ
    const r = (await admin.post(`/api/theory/students/${id}/enroll`).send({ mode: 'online', batDau: d }).expect(201)).body;
    expect(r.sessions).toHaveLength(6); expect(r.sessions[0].date).toBe(d);
    expect((await prisma.student.findUnique({ where: { id } }))!.data).toMatchObject({ theory: { startDate: d, endDate: addDays(d, 35) } });
    const lt = (await admin.get(`/api/students/${id}`).expect(200)).body.progress.items.find((x: any) => x.row.loai === 'ly_thuyet');
    const qua = [0, 1, 2, 3, 4, 5].map((i) => addDays(d, 7 * i)).filter((x) => x < today()).length;
    expect(lt.value).toBeGreaterThanOrEqual(qua); expect(qua).toBeGreaterThanOrEqual(2);
  });
  it('xếp lại sang hình thức khác tạo tin xác nhận "đổi" (buổi cũ → buổi mới) khi bật loại tin; tom-tat có san_tho.mo_tu', async () => {
    await setRules({ loaiBat: { xac_nhan_lich: true } });
    const id = await mkHv('Đổi Hình Thức', '0955110041', { courseId });
    await admin.post(`/api/theory/students/${id}/enroll`).send({ mode: 'online' }).expect(201);
    await admin.post(`/api/theory/students/${id}/enroll`).send({ mode: 'offline' }).expect(201);
    const row = await until(async () => !!(await prisma.xacNhanLich.findFirst({ where: { studentId: id, suKien: 'doi' } })), 3000);
    expect(row).toBe(true);
    const p = (await prisma.xacNhanLich.findFirst({ where: { studentId: id, suKien: 'doi' } }))!.payload as any;
    expect(p).toMatchObject({ su_kien: 'doi', buoi_cu: { loai: 'lt_online' }, buoi_moi: { loai: 'lt_truc_tiep' } });
    const th: any = (await prisma.student.findUnique({ where: { id } }))!.data;
    const cfg = (await admin.get('/api/theory/config').expect(200)).body.config, byDays = cfg.earlyAfterDays > 0 ? addDays(th.theory.startDate, cfg.earlyAfterDays) : '9999-12-31', byEnd = addDays(th.theory.endDate, 1);
    const tt = (await get(`/api/n8n/hoc-vien/tom-tat?hv_id=${hv(id)}`).expect(200)).body;
    expect(tt.tien_do.san_tho.mo_tu).toBe(byDays < byEnd ? byDays : byEnd);
  });
  it('đánh dấu đã cấp tài khoản treo giờ và ghi ngày bắt đầu treo giờ; tom-tat trả ngày; ngày sai bị từ chối', async () => {
    const id = await mkHv('Treo Giờ', '0955110042', { courseId });
    const r1 = (await admin.post(`/api/students/${id}/tk-treo-gio`).send({ on: true }).expect(201)).body;
    expect(r1.changed).toBe(true);
    expect((await admin.get(`/api/tien-do/${id}`).expect(200)).body.tk).toMatchObject({ trang_thai: 'da_cap' });
    expect((await prisma.auditLog.findFirst({ where: { entityId: id, moduleName: 'hoc-vien', actionName: 'update' }, orderBy: { id: 'desc' } }))?.entityTitle ?? '').toContain('cấp tài khoản');
    await admin.post(`/api/students/${id}/treo-gio-bat-dau`).send({ ngay: 'abc' }).expect(400);
    expect((await admin.post(`/api/students/${id}/treo-gio-bat-dau`).send({ ngay: '2026-12-24' }).expect(201)).body.changed).toBe(true);
    expect((await admin.get(`/api/tien-do/${id}`).expect(200)).body.treoGioBatDau).toBe('2026-12-24');
    expect((await get(`/api/n8n/hoc-vien/tom-tat?hv_id=${hv(id)}`).expect(200)).body.tien_do.treo_gio.ngay_bat_dau).toBe('2026-12-24');
    expect((await admin.post(`/api/students/${id}/treo-gio-bat-dau`).send({ ngay: '' }).expect(201)).body.changed).toBe(true);
  });
});

describe('M11: xem trước theo từng học viên', () => {
  it('chi_tiet có tên, loại, kênh, nội dung dự kiến; lọc theo hv_ids; không lộ số CCCD', async () => {
    const cls = await prisma.class.create({ data: { name: 'Khóa xem trước', licenseClass: 'B', status: 'Đang mở', startDate: dateToDb(today()), capacity: 30, data: { khoa: { ltOnline: '2027-01-05' } } } });
    const a = await mkHv('Xem Trước A', '0955110050', { classId: cls.id, cccd: '079777777777' }), b = await mkHv('Xem Trước B', '0955110051', { classId: cls.id });
    await setRules({ loaiBat: { ho_so_moi: false, thong_bao_khoa: true } });
    await admin.post(`/api/class-form/${cls.id}/gui-tin-khoa`).expect(201);
    const all = (await admin.get('/api/n8n-tinh-trang/xem-truoc').expect(200)).body;
    expect(all.chi_tiet.length).toBeGreaterThanOrEqual(2);
    const f = (await admin.get(`/api/n8n-tinh-trang/xem-truoc?hv_ids=${hv(a)}`).expect(200)).body;
    expect(f.loc_theo_hv).toEqual([hv(a)]); expect(f.chi_tiet.every((x: any) => x.hv_id === hv(a))).toBe(true);
    const x = f.chi_tiet.find((y: any) => y.loai === 'thong_bao_khoa');
    expect(x).toMatchObject({ ho_ten: 'Xem Trước A', kenh_gui: 'oa_zbs', co_zalo_id: false, ten_loai: expect.any(String) });
    expect(x.noi_dung_du_kien).toContain('05/01/2027'); expect(JSON.stringify(f)).not.toContain('079777777777');
    void b;
  });
});
