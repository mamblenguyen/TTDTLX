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
import { ZaloQueueService } from '../src/common/zalo-queue.service';
import { SheetSyncService } from '../src/sheets/sheet-sync.service';

/** Yêu cầu 30/12: trạng thái quan tâm Zalo OA, bỏ hạng A/A1, hỏi treo giờ sau lý thuyết, chỉ gửi theo ngày nhập hồ sơ. */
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

const post = (path: string, body: any) => n8n().post(path).set('x-schedule-key', KEY).send(body);
let rq = 0; const rid = () => `req-xn-${Date.now()}-${++rq}`;
const hv = (id: number) => id.toString(36);
const until = async (fn: () => Promise<boolean> | boolean, ms = 4000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };
const setRules = (b: Record<string, any>) => admin.put('/api/n8n-rules').send(b).expect(200);
const row = (loai: string, so_luong: number, don_vi: string) => ({ id: loai, ten: loai, loai, so_luong, don_vi, bat_buoc: true });
const gotHooks: any[] = []; let server: http.Server, hookPort = 0, hookStatus = 200;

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
/** Xếp học viên vào các buổi lý thuyết cách hôm nay `days` ngày. */
async function xepLt(id: number, days: number[], mode = 'online') {
  for (const d of days) { const s = await prisma.session.create({ data: { type: 'Lý thuyết', category: 'ly_thuyet', classId: null, date: dateToDb(addDays(today(), d)), startTime: '19:00', endTime: '21:00', data: { theory: true, mode } } }); await prisma.sessionParticipant.create({ data: { sessionId: s.id, studentId: id, kind: 'guest' } }); }
  await prisma.student.update({ where: { id }, data: { data: { theory: { mode, startDate: addDays(today(), days[0]), endDate: addDays(today(), days[days.length - 1]), endTime: '21:00', count: 6, enrolledAt: new Date().toISOString() } } } });
}
const zaloId = (b: any) => post('/api/n8n/zalo-id', { request_id: rid(), ...b });
const daGui = (b: any) => post('/api/n8n/da-gui', { request_id: rid(), ...b });
const ct = async (id: number) => (await admin.get(`/api/students/${id}/detail`).expect(200)).body.zaloOa;
const nhatKy = async (id: number) => (await prisma.auditLog.findMany({ where: { moduleName: 'hoc-vien', entityId: id, entityTitle: { contains: 'uan tâm Zalo OA' } }, orderBy: { id: 'asc' } })).map((x) => x.entityTitle);
const loc = async (zalo: string) => { const b = (await admin.get(`/api/students?zalo=${zalo}&per_page=100`).expect(200)).body; return (b.items ?? b.data) as any[]; };

let khoaHoc = 0;
/** Học viên đã học xong lý thuyết hôm trước: đến hạn hỏi 120 giờ treo giờ. */
const mkDenHan = async (name: string, phone: string, extra: Record<string, any> = {}) => {
  khoaHoc ||= (await prisma.course.create({ data: { title: 'B treo giờ', licenseClass: 'B', curriculum: [row('ly_thuyet_online', 120, 'gio'), row('san_tho', 6, 'buoi')] as any } })).id;
  const id = await mkHv(name, phone, { courseId: khoaHoc, ...extra }); await xepLt(id, [-8, -1]); return id;
};

describe('1. API 8: lưu trạng thái và giờ quan tâm', () => {
  const Z = '4203173465690430101'; let a = 0;
  it('quan tâm → bỏ → quan tâm lại: giữ zalo_id, giờ đầu tiên, giờ bỏ gần nhất; nhật ký một dòng mỗi lần đổi', async () => {
    a = await mkHv('Quan Tâm OA', '0955330001');
    expect(await ct(a)).toMatchObject({ trang_thai: 'chua', zalo_id: '' });
    const at = (n: number) => new Date(Date.now() - n * 60e3).toISOString(); const [g1, g2, g3] = [at(60), at(40), at(20)];
    expect((await zaloId({ hv_id: hv(a), zalo_id: Z, quan_tam: true, luc: g1 }).expect(200)).body).toEqual({ ok: true, hv_id: hv(a), quan_tam_oa: true });
    expect(await ct(a)).toEqual({ trang_thai: 'quan_tam', zalo_id: Z, quan_tam_oa: true, quan_tam_luc: g1, bo_quan_tam_luc: null, quan_tam_cap_nhat: g1 });
    const bo = { request_id: rid(), hv_id: hv(a), zalo_id: Z, quan_tam: false, luc: g2 };
    await post('/api/n8n/zalo-id', bo).expect(200);
    expect(await ct(a)).toMatchObject({ trang_thai: 'bo', zalo_id: Z, quan_tam_luc: g1, bo_quan_tam_luc: g2 });
    await zaloId({ hv_id: hv(a), zalo_id: Z, quan_tam: true, luc: g3 }).expect(200);
    await post('/api/n8n/zalo-id', bo).expect(200);   // gửi lại request_id cũ: không đổi gì
    expect(await ct(a)).toMatchObject({ trang_thai: 'quan_tam', quan_tam_luc: g1, bo_quan_tam_luc: g2, quan_tam_cap_nhat: g3 });
    await zaloId({ hv_id: hv(a), zalo_id: Z, quan_tam: true }).expect(200);   // báo lặp
    const nk = await nhatKy(a); expect(nk.map((x) => x!.replace(/ lúc.*/, ''))).toEqual(['Quan tâm Zalo OA', 'Bỏ quan tâm Zalo OA', 'Quan tâm Zalo OA']); expect(nk[0]).toMatch(/lúc \d\d:\d\d \d\d\/\d\d\/\d{4}$/);
  });
  it('báo đến muộn không ghi đè trạng thái mới hơn; giờ tương lai lấy giờ hiện tại', async () => {
    const r = (await zaloId({ hv_id: hv(a), zalo_id: Z, quan_tam: false, luc: new Date(Date.now() - 86400e3).toISOString() }).expect(200)).body;
    expect(r).toMatchObject({ ok: true, bo_qua: true, quan_tam_oa: true }); expect((await ct(a)).trang_thai).toBe('quan_tam');
    await zaloId({ hv_id: hv(a), zalo_id: Z, quan_tam: false, luc: '2099-01-01T00:00:00Z' }).expect(200);
    const v = await ct(a); expect(v.trang_thai).toBe('bo'); expect(Date.parse(v.bo_quan_tam_luc)).toBeLessThanOrEqual(Date.now());
  });
  it('API 2 báo gửi được tin không đổi học viên đã bỏ quan tâm thành đang quan tâm', async () => {
    await daGui({ ma_viec: `moi_ly_thuyet:${hv(a)}:1`, hv_id: hv(a), kenh: 'zbs', ok: true, zalo_user_id: Z }).expect(200);
    expect((await ct(a)).trang_thai).toBe('bo');
  });
});

describe('2. Danh sách và thống kê', () => {
  it('lọc ba trạng thái, có cột trạng thái; số thống kê đúng, bỏ hạng A/A1 và hồ sơ thử', async () => {
    await prisma.zaloContact.deleteMany(); await prisma.n8nJob.deleteMany(); await prisma.student.deleteMany();
    const vao = (d: string) => ({ createdAt: new Date(d + 'T05:00:00+07:00') });
    const q = await mkHv('Có Theo Dõi', '0955330011', vao('2026-12-05')), b = await mkHv('Đã Bỏ', '0955330012', vao('2026-12-06')), c = await mkHv('Chưa Gắn', '0955330013', vao('2026-12-07'));
    const x = await mkHv('Hạng A1', '0955330014', { licenseClass: 'A1', ...vao('2026-12-07') }), t = await mkHv('Hồ Sơ Thử', '0955330015', { data: { hoSoThu: true }, ...vao('2026-12-07') }), cu = await mkHv('Tháng Trước', '0955330016', vao('2026-11-30'));
    let n = 0; for (const [id, qt] of [[q, true], [b, true], [b, false], [x, true], [t, true], [cu, true]] as [number, boolean][]) await zaloId({ hv_id: hv(id), zalo_id: `42031734656904302${id}`, quan_tam: qt, luc: new Date(Date.now() - 3600e3 + ++n * 1000).toISOString() }).expect(200);
    for (const [id, kenh] of [[q, 'oa'], [b, 'zbs'], [c, 'zbs'], [x, 'oa'], [cu, 'oa']] as [number, string][]) await daGui({ ma_viec: `moi_ly_thuyet:${hv(id)}:1`, hv_id: hv(id), kenh, ok: true }).expect(200);
    expect((await loc('bo')).map((s) => s.id)).toEqual([b]); expect((await loc('chua')).map((s) => s.id)).toEqual([c]);
    const qt = await loc('quan_tam'); expect(qt.map((s) => s.id).sort()).toEqual([q, x, t, cu].sort()); expect(qt[0].zaloOa.trang_thai).toBe('quan_tam');
    const tk = (await admin.get('/api/zalo-oa/thong-ke?tu=2026-12-01&den=2026-12-31').expect(200)).body;
    expect(tk).toMatchObject({ tong_hoc_vien: 3, ho_so_thu_bo_ra: 1, da_nhan_tin: 3, da_quan_tam: 1, da_bo_quan_tam: 1, chua_quan_tam: 1, ty_le: 33.3 });
    expect(tk.moi_theo_ngay.reduce((s: number, r: any) => s + r.so, 0)).toBe(2);
    expect((await admin.get('/api/zalo-oa/thong-ke').expect(200)).body).toMatchObject({ tong_hoc_vien: 4, da_quan_tam: 2 });
    await admin.get('/api/zalo-oa/thong-ke?tu=2026-12-31&den=2026-12-01').expect(400); await admin.get('/api/zalo-oa/thong-ke?tu=abc').expect(400); await n8n().get('/api/zalo-oa/thong-ke').expect(401);
  });
});

describe('3. Hạng A, A1 không vào luồng Zalo', () => {
  it('API 1, hàng đợi báo khách, API 6 đều bỏ; n8n báo hang_A_khong_gui được nhận', async () => {
    const b = await mkDenHan('Hạng B', '0955330021'), a = await mkDenHan('Hạng A', '0955330022', { licenseClass: 'A' }), a1 = await mkDenHan('Hạng A1', '0955330023', { licenseClass: 'A1' });
    const j = await jobs(); expect(mine(j, b).length).toBeGreaterThan(0); expect([...mine(j, a), ...mine(j, a1)]).toEqual([]);
    const q = app.get(ZaloQueueService); for (const id of [b, a1]) await q.enqueue(id, 'staff_manual' as any, { kind: 'x', title: 'Tin', message: 'Nội dung' } as any);
    expect(await prisma.zaloTask.count({ where: { studentId: b } })).toBe(1); expect(await prisma.zaloTask.count({ where: { studentId: a1 } })).toBe(0);
    for (const id of [b, a]) await prisma.session.create({ data: { type: 'Thực hành', category: 'san_tho', studentId: id, teacherId: ids.gv, vehicleId: ids.xe, date: dateToDb(addDays(today(), 1)), startTime: id === b ? '07:30' : '13:00', endTime: id === b ? '11:00' : '16:30' } });
    const buoi = (await get(`/api/n8n/buoi-hoc?ngay=${addDays(today(), 1)}`).expect(200)).body.buoi.map((x: any) => x.hv_id); expect(buoi).toContain(hv(b)); expect(buoi).not.toContain(hv(a));
    await daGui({ ma_viec: `moi_ly_thuyet:${hv(a)}:1`, hv_id: hv(a), trang_thai: 'bo_qua', ly_do: 'hang_A_khong_gui' }).expect(200);
  });
  it('không ghi lên sheet CÁC HẠNG', async () => {
    const mk = async (name: string, phone: string, licenseClass: string) => { const id = await mkHv(name, phone, { licenseClass }); await prisma.session.create({ data: { type: 'Thực hành', category: 'san_tho', studentId: id, date: dateToDb(addDays(today(), 5)), startTime: '07:30', endTime: '11:00' } }); };
    await mk('Sheet Hạng B', '0355000031', 'B'); await mk('Sheet Hạng A', '0355000032', 'A');
    const grid = [['STT', 'HỌ TÊN', 'SĐT', 'LT', '', 'SÂN THÔ', ''], ['', '', '', 'B1', 'B2', 'B1', 'B2'], ['1', 'Sheet Hạng B', '355000031'], ['2', 'Sheet Hạng A', '355000032']];
    const svc = app.get(SheetSyncService), prev = svc.client; svc.client = { configured: () => true, serviceEmail: () => '', tabs: async () => [], values: async (_i: string, tab: string) => (tab === 'CÁC HẠNG' ? grid.map((r) => [...r]) : [['STT', 'HỌ TÊN', 'SĐT']]), write: async () => undefined } as any;
    try { await admin.put('/api/profile-sheet').send({ spreadsheetId: 'sheet-ho-so-thu-nghiem-000001' }).expect(200); const p = (await admin.post('/api/profile-sheet/preview').expect(201)).body; expect(p.matched).toBe(1); expect(p.edits.every((e: any) => e.row === 2 || !/Hạng A/.test(JSON.stringify(e)))).toBe(true); } finally { svc.client = prev; }
  });
});

describe('4. Chỉ gửi cho học viên nhập từ ngày', () => {
  it('gui_tu_ngay trong API tóm tắt, API 1, API 6 đổi theo ô trên CMS; để trống thì null', async () => {
    const x = (await prisma.student.create({ data: { fullName: 'HV Mốc Gửi', status: 'Đang học', licenseClass: 'B', phone: '0955888123' } })).id;
    // hồ sơ tạo 01/12 lúc 00:30 giờ VN (vẫn là 30/11 giờ quốc tế); ngày nhập học ghi khác không ảnh hưởng
    await prisma.student.update({ where: { id: x }, data: { createdAt: new Date('2026-11-30T17:30:00Z'), intakeDate: dateToDb('2026-10-05') } });
    expect((await get(`/api/n8n/hoc-vien/tom-tat?hv_id=${hv(x)}`).expect(200)).body).toMatchObject({ ngay_tao_ho_so: '2026-12-01', ngay_nhap_hoc: '2026-10-05' });
    const ba = async () => Promise.all([`/api/n8n/hoc-vien/tom-tat?hv_id=${hv(x)}`, '/api/n8n/viec-can-nhan', '/api/n8n/buoi-hoc'].map(async (p) => (await get(p).expect(200)).body.gui_tu_ngay));
    try {
      await setRules({ chiGuiTuNgay: '' }); expect(await ba()).toEqual([null, null, null]);
      await setRules({ chiGuiTuNgay: '2026-12-01' }); expect(await ba()).toEqual(['2026-12-01', '2026-12-01', '2026-12-01']);
      await setRules({ chiGuiTuNgay: '2026-12-15', loaiBat: { nhac_buoi_hoc: false } }); expect(await ba()).toEqual(['2026-12-15', '2026-12-15', '2026-12-15']);   // tắt nhắc buổi học vẫn có mốc
    } finally { await setRules({ chiGuiTuNgay: '', loaiBat: { nhac_buoi_hoc: true } }); await prisma.student.delete({ where: { id: x } }); }
  });

  it('API 1 bỏ hồ sơ nhập trước ngày; môi trường thử bật thì theo danh sách; ngày sai bị từ chối', async () => {
    const cu = await mkDenHan('Nhập Trước', '0955330041', { createdAt: new Date('2026-11-30T23:00:00+07:00') }), moi = await mkDenHan('Nhập Sau', '0955330042', { createdAt: new Date('2026-12-01T00:10:00+07:00') });
    expect(mine(await jobs(), cu).length).toBeGreaterThan(0);
    expect((await setRules({ chiGuiTuNgay: '2026-12-01' })).body).toBeTruthy(); expect((await admin.get('/api/n8n-rules').expect(200)).body.chiGuiTuNgay).toBe('2026-12-01');
    let j = await jobs(); expect(mine(j, cu)).toEqual([]); expect(mine(j, moi).length).toBeGreaterThan(0);
    await admin.put('/api/n8n-rules').send({ chiGuiTuNgay: '2026-02-30' }).expect(400);
    await setRules({ remindEveryDays: 2 }); expect((await admin.get('/api/n8n-rules').expect(200)).body.chiGuiTuNgay).toBe('2026-12-01');   // lưu mục khác không làm mất ngày
    const env = (await admin.get('/api/test-env').expect(200)).body;
    await admin.put('/api/test-env').send({ ...env, enabled: true, hoSo: hv(cu) }).expect(200);
    const c2 = await jobs(); expect(mine(c2, moi)).toEqual([]); expect(mine(c2, cu).length).toBeGreaterThan(0);   // trong danh sách thử thì không xét ngày nhập
    await admin.put('/api/test-env').send({ ...env, enabled: false }).expect(200);
    await setRules({ chiGuiTuNgay: '' }); expect((await admin.get('/api/n8n-rules').expect(200)).body.chiGuiTuNgay).toBe('');
  });
});

describe('5. Hỏi treo giờ ngay sau lý thuyết, trước mời sân thô', () => {
  it('còn buổi lý thuyết thì chưa hỏi; xong buổi cuối thì hỏi trước lời mời sân thô, lượt sau vẫn mời sân thô', async () => {
    const con = await mkDenHan('Còn Buổi', '0955330051'), xong = await mkHv('Xong Lý Thuyết', '0955330052', { courseId: khoaHoc });
    await xepLt(con, [1, 8]); await xepLt(xong, [-15, -8, -1]);
    let j = await jobs(); expect(mine(j, con, 'hoi_treo_gio')).toEqual([]);
    const v = mine(j, xong); expect(v.map((x) => x.loai)).toEqual(['hoi_treo_gio']); expect(v[0].du_lieu).toMatchObject({ ngay_ly_thuyet_cuoi: addDays(today(), -1) });
    await daGui({ ma_viec: v[0].ma_viec, hv_id: hv(xong), kenh: 'oa', ok: true }).expect(200);
    j = await jobs(); expect(mine(j, xong, 'hoi_treo_gio')).toEqual([]);
    expect(mine(await jobs(addDays(today(), 1)), xong).map((x) => x.loai)).toEqual(['moi_san_tho']);
    expect(mine(await jobs(addDays(today(), 9)), con, 'hoi_treo_gio')).toHaveLength(1);
  });
});
