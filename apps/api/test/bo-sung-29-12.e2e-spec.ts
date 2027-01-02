import { TEST_DB } from './test-db'; // phải import đầu tiên: đổi DATABASE_URL sang database _test
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { hashTin } from '../src/common/link-khoa';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.config';
import { hashPassword } from '../src/auth/auth.service';
import { addDays, dateToDb, nowVN } from '../src/common/time';
import { buoiCode } from '../src/common/n8n-jobs';
import http from 'http';
import { SettingsService } from '../src/common/settings.service';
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


const today = () => nowVN().date;
const task = (studentId: number, items: any[]) => prisma.zaloTask.create({ data: { studentId, reason: 'no_push', items: items as any } });
const tin = (type: string, title: string, message: string, key: string) => ({ type, title, message, at: new Date().toISOString(), key });
const queue = async () => (await admin.get('/api/zalo-tasks').expect(200)).body.items as any[];


const ago = (d: number) => new Date(Date.now() - d * 86400e3);
const daGui = (b: any) => post('/api/n8n/da-gui', { request_id: rid(), ...b }).expect(200);
const xemTruoc = async (id: number, ngay = '') => (await admin.get(`/api/n8n-tinh-trang/xem-truoc?hv_ids=${hv(id)}${ngay ? `&ngay=${ngay}` : ''}`).expect(200)).body;
/** Xếp học viên vào các buổi lý thuyết cách hôm nay `days` ngày. */
async function xepLt(id: number, days: number[], mode = 'online') {
  for (const d of days) { const s = await prisma.session.create({ data: { type: 'Lý thuyết', category: 'ly_thuyet', classId: null, date: dateToDb(addDays(today(), d)), startTime: '19:00', endTime: '21:00', data: { theory: true, mode } } }); await prisma.sessionParticipant.create({ data: { sessionId: s.id, studentId: id, kind: 'guest' } }); }
  await prisma.student.update({ where: { id }, data: { data: { theory: { mode, startDate: addDays(today(), days[0]), endDate: addDays(today(), days[days.length - 1]), endTime: '21:00', count: 6, enrolledAt: new Date().toISOString() } } } });
}
const chao = (id: number) => `ho_so_moi:${hv(id)}:1`;
const taoLop = async (name: string) => { const c = await prisma.class.create({ data: { name, licenseClass: 'B', status: 'Đang mở', startDate: dateToDb(today()), capacity: 30, data: { khoa: { ltOnline: '2027-01-05' } } } }); return c.id; };
const guiKhoa = (cls: number) => admin.post(`/api/class-form/${cls}/gui-tin-khoa`).expect(201);
/** Loại tin chào đã bật từ lâu (mốc "bật từ" không nằm sau các dòng lùi ngày trong test). */
const batTuLau = async () => { const s = app.get(SettingsService), r = await s.get<any>('n8n_rules', null); await s.set({ entityId: 0, role: 'admin' } as any, 'n8n_rules', { ...r, batTu: { ...r.batTu, ho_so_moi: ago(30).toISOString() } }); };

describe('1. Tin chào: học viên đã có lịch lý thuyết', () => {
  beforeAll(async () => { await setRules({ loaiBat: { ho_so_moi: true, thong_bao_khoa: true }, xacNhanLich: { hoSoMoiTu: '2000-01-01', webhookHoSoMoi: '' } }); const c = (await admin.get('/api/theory/config').expect(200)).body.config; await admin.put('/api/theory/config').send({ online: { ...c.online, joinUrl: 'https://zoom.us/j/111' } }).expect(200); });
  it('API 1 và xem trước có cờ, buổi tiếp theo, số buổi còn lại; báo ok thì KHÔNG tính là đã mời lý thuyết lần 1', async () => {
    const a = await mkHv('Có Lịch', '0955220001'), b = await mkHv('Chưa Lịch', '0955220002'), c = await mkHv('Học Xong LT', '0955220003');
    await xepLt(a, [-7, 1, 8]); await xepLt(c, [-14, -7]);
    const j = await jobs(), du = { da_co_lich_ly_thuyet: true, so_buoi_con_lai: 2, buoi_ly_thuyet_tiep_theo: { ngay: addDays(today(), 1), bat_dau: '19:00', ket_thuc: '21:00', hinh_thuc: 'online', link_hoc: 'https://zoom.us/j/111', dia_diem: '' } };
    expect(mine(j, a)).toHaveLength(1); expect(mine(j, a, 'ho_so_moi')[0].du_lieu).toMatchObject(du);
    expect(mine(j, b, 'ho_so_moi')[0].du_lieu).toMatchObject({ da_co_lich_ly_thuyet: false }); expect(mine(j, b, 'ho_so_moi')[0].du_lieu).not.toHaveProperty('buoi_ly_thuyet_tiep_theo');
    expect(mine(j, c, 'ho_so_moi')[0].du_lieu).toMatchObject({ da_co_lich_ly_thuyet: true, so_buoi_con_lai: 0, buoi_ly_thuyet_tiep_theo: null });
    expect((await xemTruoc(a, '2026-12-01')).chi_tiet.find((x: any) => x.loai === 'ho_so_moi').du_lieu).toMatchObject(du);
    for (const x of [a, b]) await daGui({ ma_viec: chao(x), hv_id: hv(x), kenh: 'oa', ok: true });
    expect(await prisma.n8nJob.count({ where: { jobCode: `moi_ly_thuyet:${hv(a)}:1` } })).toBe(0);
    expect(await prisma.n8nJob.count({ where: { jobCode: `moi_ly_thuyet:${hv(b)}:1` } })).toBe(1);
    expect(mine(await jobs(), a, 'moi_ly_thuyet')).toHaveLength(0);
  });
  it('webhook: lịch lấy đúng lúc gửi', async () => {
    gotHooks.length = 0; hookStatus = 200;
    const a = await mkHv('Webhook Có Lịch', '0955220004'); await xepLt(a, [2, 9], 'offline');
    await setRules({ xacNhanLich: { webhookHoSoMoi: `http://127.0.0.1:${hookPort}/hook` } });   // nhập địa chỉ trước: vòng gửi lại (50 ms) gặp dòng chờ mà chưa có địa chỉ thì thôi gửi
    const row = await prisma.xacNhanLich.create({ data: { maViec: chao(a), studentId: a, suKien: 'ho_so_moi', nguon: 'nhan_vien', payload: { hv_id: hv(a), job_id: chao(a) } as any, status: 'cho', nextAt: new Date(Date.now() - 1000) } });
    expect(await until(() => gotHooks.some((h) => h.body.hv_id === hv(a)))).toBe(true);
    expect(gotHooks.find((h) => h.body.hv_id === hv(a)).body).toMatchObject({ da_co_lich_ly_thuyet: true, so_buoi_con_lai: 2, buoi_ly_thuyet_tiep_theo: { ngay: addDays(today(), 2), hinh_thuc: 'truc_tiep', link_hoc: '' } });
    await prisma.xacNhanLich.delete({ where: { id: row.id } }); await setRules({ xacNhanLich: { webhookHoSoMoi: '' } });
  });
});

describe('2. Giữ việc khác chờ tin chào: có hạn', () => {
  beforeAll(batTuLau);
  it('lần lấy việc đầu tiên bắt đầu tính hạn; quá 3 ngày thì thả việc khác, tin chào vẫn còn; xem trước và trang tình trạng không ghi gì', async () => {
    const cls = await taoLop('Khóa giữ hạn'), a = await mkHv('Giữ Hạn', '0955220010', { classId: cls }), row = () => prisma.xacNhanLich.findUnique({ where: { maViec: chao(a) } }); await guiKhoa(cls);
    const x = await xemTruoc(a); await admin.get('/api/n8n-tinh-trang').expect(200);
    expect(await row()).toBeNull();
    expect(x.dang_giu).toBe(1); expect(x.tong_viec).toBe(1);
    expect(x.chi_tiet.map((v: any) => [v.loai, v.trang_thai, v.ghi_chu])).toEqual([['ho_so_moi', 'se_gui', ''], ['thong_bao_khoa', 'dang_giu_cho_tin_chao', 'đang giữ chờ tin chào']]);
    expect(mine(await jobs(), a).map((v) => v.loai)).toEqual(['ho_so_moi']);
    expect(await row()).toMatchObject({ status: 'api1' });
    expect(mine(await jobs(), a).map((v) => v.loai)).toEqual(['ho_so_moi']);
    await prisma.xacNhanLich.update({ where: { maViec: chao(a) }, data: { createdAt: ago(3.1) } });
    expect(mine(await jobs(), a).map((v) => v.loai).sort()).toEqual(['ho_so_moi', 'thong_bao_khoa']);
    expect((await xemTruoc(a)).dang_giu).toBe(0);
    await setRules({ xacNhanLich: { chaoGiuNgay: 5 } }); expect(mine(await jobs(), a).map((v) => v.loai)).toEqual(['ho_so_moi']);
    await setRules({ xacNhanLich: { chaoGiuNgay: 3 } });
  });
  it('webhook đã nhận mà n8n không báo: quá hạn thì thả (moi_san_tho trở lại API 1)', async () => {
    const courseId = (await prisma.course.create({ data: { title: 'B sân thô', licenseClass: 'B', curriculum: [{ id: 'st', ten: 'Sân thô', loai: 'san_tho', so_luong: 4, don_vi: 'buoi', bat_buoc: true }] as any } })).id;
    const a = await mkHv('Chờ Mời Sân', '0955220011', { courseId }); await xepLt(a, [-40, -33, -26, -19, -12, -5]);
    await prisma.xacNhanLich.create({ data: { maViec: chao(a), studentId: a, suKien: 'ho_so_moi', nguon: 'nhan_vien', payload: {}, status: 'da_gui', createdAt: ago(1) } });
    expect(mine(await jobs(), a, 'moi_san_tho')).toHaveLength(0);
    await prisma.xacNhanLich.update({ where: { maViec: chao(a) }, data: { createdAt: ago(4) } });
    expect(mine(await jobs(), a, 'moi_san_tho')).toHaveLength(1);
  });
  it('bo_qua zbs_loi thả ngay; báo ok:false thì tin chào quay lại API 1; việc chào bị bỏ qua hàng loạt cũng không giữ mãi', async () => {
    const cls = await taoLop('Khóa zbs lỗi'), a = await mkHv('ZBS Lỗi', '0955220012', { classId: cls }), b = await mkHv('Gửi Lỗi', '0955220013', { classId: cls }), c = await mkHv('Bị Bỏ Qua', '0955220014', { classId: cls }); await guiKhoa(cls);
    await jobs();
    await daGui({ ma_viec: chao(a), hv_id: hv(a), trang_thai: 'bo_qua', ly_do: 'zbs_loi' });
    await post('/api/n8n/da-gui', { request_id: rid(), ma_viec: chao(a), hv_id: hv(a), trang_thai: 'bo_qua', ly_do: 'ly_do_la' }).expect(400);
    await daGui({ ma_viec: chao(b), hv_id: hv(b), kenh: 'zbs', ok: false, loi: 'x' });
    await prisma.xacNhanLich.update({ where: { maViec: chao(c) }, data: { status: 'xong' } });
    const j = await jobs();
    expect(mine(j, a).map((v) => v.loai)).toEqual(['thong_bao_khoa']); expect(mine(j, b).map((v) => v.loai)).toEqual(['ho_so_moi']); expect(mine(j, c).map((v) => v.loai)).toEqual(['thong_bao_khoa']);
  });
});

describe('3. Thêm mã vào hồ sơ thử', () => {
  it('chỉ bỏ qua việc của mã vừa thêm, không đổi mốc bật từ; đếm trước đúng số; tắt thì bỏ qua tất cả', async () => {
    const [a, b, c] = [await mkHv('Thử Cũ', '0955220020'), await mkHv('Thử Mới', '0955220021'), await mkHv('Ngoài', '0955220022')];
    await admin.put('/api/test-env').send({ enabled: true, hoSo: hv(a) }).expect(200);
    const t: any[] = []; for (const id of [a, b, c]) t.push(await task(id, [tin('schedule', 'Lịch', 'x', `k3-${id}`)]));
    await prisma.xacNhanLich.create({ data: { maViec: `xac_nhan_lich:${hv(b)}:doi-x-1`, studentId: b, suKien: 'doi', nguon: 'nhan_vien', payload: {}, status: 'api1' } });
    await new Promise((r) => setTimeout(r, 30));
    const st = async () => Promise.all(t.map(async (x) => (await prisma.zaloTask.findUniqueOrThrow({ where: { id: x.id } })).status)), batTu = async () => ((await app.get(SettingsService).get<any>('n8n_rules', null)) ?? {}).batTu ?? {};
    const dem = async (x: any) => (await admin.post('/api/test-env/dem-bo-qua').send(x).expect(200)).body, truoc = await batTu();
    expect(await dem({ enabled: true, hoSo: `${hv(a)},${hv(b)}` })).toEqual({ kieu: 'them', so_viec: 2, ma: [hv(b)] });
    expect(await dem({ enabled: true, hoSo: hv(a) })).toMatchObject({ kieu: 'khong', so_viec: 0 });
    expect(await st()).toEqual(['pending', 'pending', 'pending']);
    await admin.put('/api/test-env').send({ enabled: true, hoSo: `${hv(a)},${hv(b)}` }).expect(200);
    expect(await st()).toEqual(['pending', 'skipped', 'pending']); expect(await batTu()).toEqual(truoc);
    expect((await dem({ enabled: false })).so_viec).toBeGreaterThanOrEqual(2);
    await admin.put('/api/test-env').send({ enabled: false }).expect(200);
    expect(await st()).toEqual(['skipped', 'skipped', 'skipped']);
  });
});

describe('4. Đổi lịch lý thuyết: một tin duy nhất', () => {
  const ltItems = async (id: number) => (await prisma.zaloTask.findMany({ where: { studentId: id, status: 'pending' } })).flatMap((x) => x.items as any[]).filter((x) => /lý thuyết/i.test(x.title));
  const doi = (id: number) => prisma.xacNhanLich.findMany({ where: { studentId: id, suKien: 'doi' }, orderBy: { id: 'asc' } });
  const enroll = (id: number, b: any, code = 201) => admin.post(`/api/theory/students/${id}/enroll`).send(b).expect(code);
  const thu = async () => Number((await admin.get('/api/theory/config').expect(200)).body.config.online.weekday);
  it('có Zalo ID: tin xác nhận kèm toàn bộ buổi mới, gỡ tin "Lịch học lý thuyết" đang chờ; vẫn báo trong ứng dụng', async () => {
    await setRules({ loaiBat: { xac_nhan_lich: true, ho_so_moi: false } });
    const id = await mkHv('Đổi Một Tin', '0955220030'); await prisma.zaloContact.create({ data: { userId: '9990000000000000030', studentId: id, following: true } });
    await enroll(id, { mode: 'offline' }); expect(await ltItems(id)).toHaveLength(1);
    await enroll(id, { mode: 'online' });
    expect(await until(async () => (await doi(id)).length === 1 && (await ltItems(id)).length === 0)).toBe(true);
    const p = (await doi(id))[0].payload as any;
    expect(p).toMatchObject({ su_kien: 'doi', hinh_thuc_moi: 'online', hinh_thuc_cu: 'truc_tiep', so_buoi_con_lai: 6, link_hoc: 'https://zoom.us/j/111' });
    expect(p.buoi_moi_ds).toHaveLength(6); expect(p.buoi_moi_ds[0]).toEqual(p.buoi_moi); expect(p.buoi_moi_ds.every((x: any) => x.loai === 'lt_online' && x.ngay >= today())).toBe(true);
    const j = await jobs(); expect(mine(j, id, 'thong_bao')).toHaveLength(0); expect(mine(j, id, 'xac_nhan_lich')[0].du_lieu).toMatchObject({ hinh_thuc_moi: 'online' }); expect(mine(j, id, 'xac_nhan_lich')[0].du_lieu.buoi_moi_ds).toHaveLength(6);
    expect(await prisma.notification.count({ where: { recipientId: id, title: { startsWith: 'Lịch học lý thuyết' } } })).toBe(2);
  });
  it('tin lịch lý thuyết: link học online theo trường của khóa, rồi trường trong hồ sơ; đổi khóa thì tin đang chờ đổi theo', async () => {
    const lop = await prisma.class.create({ data: { name: 'CEK216', licenseClass: 'B', status: 'Đang mở', startDate: dateToDb(today()), capacity: 30, data: { khoa: { truongId: 3 } } } });
    const id = await mkHv('Khóa Tây Đô', '0955220039', { classId: lop.id }), d = ((await prisma.student.findUniqueOrThrow({ where: { id } })).data as any) ?? {};
    await prisma.student.update({ where: { id }, data: { data: { ...d, truong_id: 2 } } });
    await enroll(id, { mode: 'online' });
    const t1 = (await prisma.notification.findFirstOrThrow({ where: { recipientId: id, title: { startsWith: 'Lịch học lý thuyết' } }, orderBy: { id: 'desc' } })).message ?? '';
    expect(t1).not.toMatch(/huelms|120 giờ/); expect(t1).toContain('https://zoom.us/j/111');   // link Zoom của 6 buổi giữ nguyên
    const cho = JSON.stringify(mine(await jobs(), id, 'thong_bao')); expect(cho).not.toContain('huelms');   // chương trình của học viên không có mục học online: không gửi link
  });
  it('chưa có Zalo ID (kênh chỉ OA): không tạo tin xác nhận, học viên nhận đúng một tin thong_bao với lịch mới', async () => {
    const id = await mkHv('Đổi Không Zalo', '0955220031'); await enroll(id, { mode: 'offline' }); await enroll(id, { mode: 'online' });
    await new Promise((r) => setTimeout(r, 200)); expect(await doi(id)).toHaveLength(0);
    const v = mine(await jobs(), id, 'thong_bao'); expect(v).toHaveLength(1); expect(v[0].du_lieu.cac_tin).toHaveLength(1); expect(v[0].du_lieu.tin_nhan).toContain('học online');
    await daGui({ ma_viec: v[0].ma_viec, hv_id: hv(id), kenh: 'oa', ok: true }); expect(await ltItems(id)).toHaveLength(0);   // báo đã gửi khớp mã việc
  });
  it('khai lại buổi đầu đã học: buổi tới không đổi thì không có tin "đổi"; lịch y hệt thì không báo gì; buổi đầu sau buổi đã học bị từ chối', async () => {
    const id = await mkHv('Khai Buổi Đầu', '0955220032'); await prisma.zaloContact.create({ data: { userId: '9990000000000000032', studentId: id, following: true } });
    await enroll(id, { mode: 'online' });
    const dau = (await admin.get(`/api/theory/students/${id}`).expect(200)).body.sessions[0].date as string; expect((new Date(dau + 'T12:00:00Z').getUTCDay() || 7)).toBe(await thu());
    const n = () => prisma.notification.count({ where: { recipientId: id } }), n0 = await n();
    await enroll(id, { mode: 'online', batDau: dau }); expect(await n()).toBe(n0);
    let truoc = addDays(dau, -7); while (truoc >= today()) truoc = addDays(truoc, -7);
    const r = (await enroll(id, { mode: 'online', batDau: truoc })).body; expect(r.sessions).toHaveLength(6); expect(r.sessions[0].date).toBe(truoc);
    await new Promise((x) => setTimeout(x, 200));
    if (addDays(truoc, 7) === dau) { expect(await doi(id)).toHaveLength(0); const it = await ltItems(id); expect(it).toHaveLength(1); expect(it[0].message).toContain('Còn 5 buổi'); expect(it[0].message).not.toContain(truoc.split('-').reverse().join('/')); }
    const e = (await enroll(id, { mode: 'online', batDau: addDays(truoc, 7) }, 400)).body; expect(e.message).toContain('trước ngày buổi đầu');
    expect((await prisma.student.findUniqueOrThrow({ where: { id } })).data).toMatchObject({ theory: { startDate: truoc, endDate: addDays(truoc, 35) } });
  });
});

describe('7. Che số CCCD trong ten_dang_nhap (công tắc)', () => {
  it('mặc định gửi đủ số; bật thì chỉ còn 4 số cuối', async () => {
    const lop = await prisma.class.create({ data: { name: 'Khóa có trường', licenseClass: 'B', status: 'Đang mở', startDate: dateToDb(today()), capacity: 30, data: { khoa: { truongId: 1 } } } });
    const id = await mkHv('Tên Đăng Nhập', '0955220040', { classId: lop.id, cccd: '079300009999', curriculumSnapshot: { rows: [row('ly_thuyet_online', 120, 'gio')] } }); await xepLt(id, [-10, 4]);
    const khoaTin = `lms-khoa-${id}-1-1`, luc = new Date(Date.now() - 8 * 86400e3);   // đã nhận link 8 ngày trước
    await prisma.notification.create({ data: { recipientRole: 'hoc_vien', recipientId: id, notificationType: 'schedule', title: 'Học lý thuyết online 120 giờ', message: 'x', sourceKey: khoaTin, createdAt: luc } });
    await prisma.n8nJob.create({ data: { jobCode: `thong_bao:${id.toString(36)}:1-${hashTin([khoaTin])}`, studentId: id, kind: 'thong_bao', channel: 'oa', ok: true, error: '', sentAt: luc } });
    const lay = async () => mine(await jobs(), id, 'hoi_tk_treo_gio')[0]?.du_lieu;
    await setRules({ loaiBat: { hoi_tk_treo_gio: true }, tkTreoGio: { enabled: true, link: 'https://treo-gio.example.vn' } });
    expect(await lay()).toMatchObject({ ten_dang_nhap: '079300009999', tai_khoan: 'số CCCD của bạn (…9999)' });
    await setRules({ tkTreoGio: { enabled: true, link: 'https://treo-gio.example.vn', cheTenDangNhap: true } });
    expect(await lay()).toMatchObject({ ten_dang_nhap: '…9999' }); expect(JSON.stringify(await lay())).not.toContain('079300009999');
    await setRules({ tkTreoGio: { enabled: false } });
  });
});
