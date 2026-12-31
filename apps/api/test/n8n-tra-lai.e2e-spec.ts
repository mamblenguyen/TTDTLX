import { TEST_DB } from './test-db'; // phải import đầu tiên: đổi DATABASE_URL sang database _test
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import http from 'http';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.config';
import { hashPassword } from '../src/auth/auth.service';
import { buoiCode } from '../src/common/n8n-jobs';
import { NotifyService } from '../src/common/notify.service';
import { addDays, dateToDb, nowVN } from '../src/common/time';

/** 31/12: tin n8n không tới được học viên phải nằm ở "Cần báo Zalo" kèm lý do; tin chào không đếm hai lần; webhook hồ sơ mới có da_dong_dot_1. */
const PW = 'Mat-khau-test-1', KEY = 'khoa-thu-nghiem-n8n-tra-lai';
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
let rq = 0; const rid = () => `req-tl-${Date.now()}-${++rq}`;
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
  ids.gv = (await prisma.staff.create({ data: { fullName: 'Thầy Dũng', role: 'giao_vien', teacherType: 'Cả hai', specialty: 'B' } })).id;
  ids.xe = (await prisma.vehicle.create({ data: { plateNumber: '65A-348.36', licenseClass: 'B' } })).id;
});
afterAll(async () => { await app?.close(); server?.close(); await prisma.$disconnect(); });

const daGui = (b: Record<string, any>) => n8n().post('/api/n8n/da-gui').set('x-schedule-key', KEY).send({ request_id: rid(), ...b });
const viec = async (id: number) => ((await n8n().get('/api/n8n/viec-can-nhan').set('x-schedule-key', KEY).expect(200)).body.viec as any[]).filter((v) => v.hv_id === hv(id));
const setRules = (b: Record<string, any>) => admin.put('/api/n8n-rules').send(b).expect(200);
const cua = async (id: number) => (await list()).items.find((x: any) => x.studentId === id);
const until = async (fn: () => Promise<boolean>, ms = 5000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };
const mai = addDays(nowVN().date, 1), dmy = (d: string) => d.split('-').reverse().join('/');
const buoiMai = (sid: number, start = '19:00', end = '21:00') => prisma.session.create({ data: { type: 'Lý thuyết', category: 'ly_thuyet', date: dateToDb(mai), startTime: start, endTime: end, teacherId: ids.gv, data: { mode: 'online', theory: true } as any, participants: { create: [{ studentId: sid, kind: 'guest' }] } } });
const nhac = (sess: { id: number }, sid: number, start = '19:00') => it_('reminder', 'Nhắc lịch học ngày mai', `Ngày mai (${mai}) bạn có buổi Lý thuyết ${start}-21:00`, `theory-reminder-${sess.id}-x-hv-${sid}`);

describe('Nhắc buổi học n8n không gửi được', () => {
  const ca: [string, Record<string, any>, string][] = [
    ['gui_tay', { ok: true, kenh: 'gui_tay' }, 'n8n chuyển gửi tay'], ['nhom', { ok: true, kenh: 'nhom' }, 'n8n chuyển gửi tay'],
    ['zbs_loi -118', { trang_thai: 'bo_qua', ly_do: 'zbs_loi', loi: '-118 Zalo account not existed' }, 'Số không dùng Zalo'],
    ['zbs_loi khác', { trang_thai: 'bo_qua', ly_do: 'zbs_loi', loi: '-124 invalid token' }, 'Gửi ZBS lỗi'],
    ['ok false', { ok: false, kenh: 'zbs', loi: 'quá thời gian' }, 'n8n gửi lỗi'],
  ];
  it.each(ca)('%s: việc vẫn nằm ở Cần báo Zalo với nhãn đúng', async (ten, kq, nhan) => {
    const sid = await mkHv(`HV Nhắc ${ten}`, `09120001${String(ca.findIndex((c) => c[0] === ten)).padStart(2, '0')}`), s = await buoiMai(sid), tid = await task(sid, [nhac(s, sid)]);
    await daGui({ ma_viec: buoiCode('lt_online', hv(sid), mai, '19:00'), hv_id: hv(sid), ...kq }).expect(200);
    expect((await prisma.zaloTask.findUniqueOrThrow({ where: { id: tid } })).status).toBe('pending');
    expect((await cua(sid)).tuDong).toMatchObject({ state: 'can_gui_tay', nhan });
  });
  it('gửi được (ZBS) thì đóng việc như trước', async () => {
    const sid = await mkHv('HV Nhắc Được', '0912000120'), s = await buoiMai(sid), tid = await task(sid, [nhac(s, sid)]);
    await daGui({ ma_viec: buoiCode('lt_online', hv(sid), mai, '19:00'), hv_id: hv(sid), ok: true, kenh: 'zbs' }).expect(200);
    expect(await prisma.zaloTask.findUniqueOrThrow({ where: { id: tid } })).toMatchObject({ status: 'done', note: 'n8n đã nhắc buổi học' });
  });
  it('tin thông báo gửi được sau đó không làm mất tin nhắc chưa tới học viên', async () => {
    const sid = await mkHv('HV Nhắc Kèm Tin', '0912000121'), s = await buoiMai(sid), tid = await task(sid, [nhac(s, sid), it_('debt', 'Nhắc học phí', 'Còn nợ 1.000.000đ', 'np1')]);
    await daGui({ ma_viec: buoiCode('lt_online', hv(sid), mai, '19:00'), hv_id: hv(sid), ok: true, kenh: 'gui_tay' }).expect(200);
    const v = (await viec(sid)).find((x) => x.loai === 'thong_bao'); expect(v.du_lieu.cac_tin.map((x: any) => x.loai)).toEqual(['debt']);
    await daGui({ ma_viec: v.ma_viec, hv_id: hv(sid), ok: true, kenh: 'zbs' }).expect(200);
    const t = await prisma.zaloTask.findUniqueOrThrow({ where: { id: tid } }); expect(t.status).toBe('pending'); expect((t.items as any[]).map((x) => x.type)).toEqual(['reminder']);
  });
});

describe('Học viên thiếu số điện thoại', () => {
  it('tin nhắc, tin lịch vẫn vào Cần báo Zalo với nhãn Thiếu SĐT; hạng A thì không; có quan tâm OA thì n8n gửi như thường', async () => {
    const notify = app.get(NotifyService), a = await mkHv('HV Thiếu Số', '', { phone: null, status: 'Mới tiếp nhận' }), hangA = await mkHv('HV Thiếu Số A1', '', { phone: null, licenseClass: 'A1' }), oa = await mkHv('HV Thiếu Số Có OA', '', { phone: null });
    await prisma.zaloContact.create({ data: { userId: '7770000000000000001', studentId: oa, following: true } });
    for (const id of [a, hangA, oa]) await notify.send('hoc_vien', id, 'schedule', 'Lịch học mới', `Sân thô ${dmy(mai)} 07:30`, `ls-${id}`);
    const t = await cua(a); expect(t).toMatchObject({ reasonLabel: 'Thiếu số điện thoại', tuDong: { state: 'can_gui_tay', nhan: 'Thiếu SĐT' } });
    expect(await prisma.zaloTask.count({ where: { studentId: hangA } })).toBe(0);
    expect((await cua(oa)).tuDong.state).toBe('cho_n8n');
    await prisma.student.update({ where: { id: a }, data: { phone: '0912000130', status: 'Đang học' } });
    expect((await cua(a)).tuDong.state).toBe('cho_n8n');   // bổ sung SĐT xong thì n8n gửi được
  });
  it('API 2 nhận khong_co_sdt; việc hỏi 120 giờ vào Cần báo Zalo một lần, nhân viên bấm Đã báo thì báo lại không tạo thêm', async () => {
    const d0 = addDays(nowVN().date, -40), sid = await mkHv('HV Hỏi 120 Giờ', '', { phone: null, data: { theory: { mode: 'online', startDate: d0, endDate: addDays(nowVN().date, -3) } }, curriculumSnapshot: { rows: [{ id: 'on', ten: 'Lý thuyết online', loai: 'ly_thuyet_online', so_luong: 120, don_vi: 'gio', bat_buoc: true }] } as any });
    await prisma.session.create({ data: { type: 'Lý thuyết', category: 'ly_thuyet', date: dateToDb(addDays(nowVN().date, -3)), startTime: '19:00', endTime: '21:00', data: { mode: 'online', theory: true } as any, participants: { create: [{ studentId: sid, kind: 'guest' }] } } });
    const v = (await viec(sid)).find((x) => x.loai === 'hoi_treo_gio'); expect(v).toBeTruthy();
    const bao = () => daGui({ ma_viec: v.ma_viec, hv_id: hv(sid), trang_thai: 'bo_qua', ly_do: 'khong_co_sdt' }).expect(200);
    await bao(); await bao();
    const t = await cua(sid); expect(t.tin).toHaveLength(1); expect(t.tin[0]).toMatchObject({ ly_do: 'Thiếu SĐT', tieu_de: 'Hỏi đã đủ 120 giờ treo giờ chưa' }); expect(t.tuDong).toMatchObject({ state: 'can_gui_tay', nhan: 'Thiếu SĐT' });
    expect((await viec(sid)).filter((x) => ['hoi_treo_gio', 'thong_bao'].includes(x.loai))).toHaveLength(0);   // không quay lại n8n dưới dạng khác
    await admin.post(`/api/zalo-tasks/${t.id}/done`).send({}).expect(201);
    await bao(); expect(await cua(sid)).toBeUndefined();
  });
});

describe('Số không dùng Zalo, bỏ qua do cài đặt', () => {
  const du = () => ({ data: { theory: { mode: 'online', startDate: addDays(nowVN().date, -40), endDate: addDays(nowVN().date, -3) } }, curriculumSnapshot: { rows: [{ id: 'on', ten: 'Lý thuyết online', loai: 'ly_thuyet_online', so_luong: 120, don_vi: 'gio', bat_buoc: true }] } as any });
  const xong = (sid: number) => prisma.session.create({ data: { type: 'Lý thuyết', category: 'ly_thuyet', date: dateToDb(addDays(nowVN().date, -3)), startTime: '19:00', endTime: '21:00', data: { mode: 'online', theory: true } as any, participants: { create: [{ studentId: sid, kind: 'guest' }] } } });
  it('zbs_loi -118 → nhãn Số không dùng Zalo; tat_trong_n8n, khong_quan_tam_oa của tin mời → không đưa cho nhân viên', async () => {
    const a = await mkHv('HV Số Lạ', '0912000140', du()), b = await mkHv('HV Tắt Tin', '0912000141', du()); await xong(a); await xong(b);
    const va = (await viec(a))[0], vb = (await viec(b))[0];
    await daGui({ ma_viec: va.ma_viec, hv_id: hv(a), trang_thai: 'bo_qua', ly_do: 'zbs_loi', loi: '-118 Zalo account not existed' }).expect(200);
    expect((await cua(a)).tuDong).toMatchObject({ state: 'can_gui_tay', nhan: 'Số không dùng Zalo' });
    await daGui({ ma_viec: vb.ma_viec, hv_id: hv(b), trang_thai: 'bo_qua', ly_do: 'khong_quan_tam_oa' }).expect(200); expect(await cua(b)).toBeUndefined();
  });
  it('trang tình trạng: cột lỗi có lý do; bỏ qua hiện lý do rõ', async () => {
    const c = await mkHv('HV Báo Lỗi', '0912000142', du()); await xong(c); const v = (await viec(c))[0];
    await daGui({ ma_viec: v.ma_viec, hv_id: hv(c), ok: false, kenh: 'zbs', loi: 'hết hạn mức' }).expect(200);
    const l = (await admin.get('/api/n8n-tinh-trang').expect(200)).body.loai.find((x: any) => x.ma === 'hoi_treo_gio');
    expect(l.dem.loi).toBe(1); expect(l.ds.loi[0]).toMatchObject({ ten: 'HV Báo Lỗi', ghi_chu: 'hết hạn mức' });
    expect(l.ds.bo_qua.map((x: any) => x.ghi_chu)).toContain('Số không dùng Zalo');
  });
});

describe('Nhân viên đổi / hủy buổi mà học viên chưa quan tâm OA', () => {
  const buoi = (sid: number, ngay: string) => prisma.session.create({ data: { type: 'Thực hành', category: 'san_tho', date: dateToDb(ngay), startTime: '07:30', endTime: '09:00', studentId: sid, teacherId: ids.gv, vehicleId: ids.xe, participants: { create: [{ studentId: sid, kind: 'participant' }] } } });
  const xn = async (sid: number, su: string) => { let r: any; await until(async () => !!(r = await prisma.xacNhanLich.findFirst({ where: { studentId: sid, suKien: su }, orderBy: { id: 'desc' } }))); return r; };
  it('hủy buổi: bo_qua khong_quan_tam_oa → một tin "Hủy buổi" chờ nhân viên, không trùng tin lịch có sẵn', async () => {
    await setRules({ loaiBat: { xac_nhan_lich: true } });
    const sid = await mkHv('HV Bị Hủy Buổi', '0912000150'), ngay = addDays(nowVN().date, 5), s = await buoi(sid, ngay);
    await admin.delete(`/api/sessions/${s.id}`).expect(200);
    const r = await xn(sid, 'huy'); expect(r).toMatchObject({ nguon: 'nhan_vien' });
    await daGui({ ma_viec: r.maViec, hv_id: hv(sid), trang_thai: 'bo_qua', ly_do: 'khong_quan_tam_oa' }).expect(200);
    const t = await cua(sid); expect(t.nhom).toEqual(['huy_lich']); expect(t.tin).toHaveLength(1);
    expect(t.tuDong).toMatchObject({ state: 'can_gui_tay', nhan: 'Chưa quan tâm OA' }); expect(t.text).toContain(dmy(ngay)); expect(t.text).toContain('đã được hủy'); expect(t.text).toContain('phản hồi để xác nhận');
    expect((await viec(sid)).filter((x) => x.loai === 'thong_bao')).toHaveLength(0);
  });
  it('đổi giờ: tin ghi cả buổi cũ và buổi mới; n8n gửi được thì không tạo việc này', async () => {
    const sid = await mkHv('HV Đổi Giờ', '0912000151'), ok = await mkHv('HV Đổi Giờ Có OA', '0912000152'), n1 = addDays(nowVN().date, 6), n2 = addDays(nowVN().date, 7);
    const payload = (id: number) => ({ su_kien: 'doi', hv_id: hv(id), buoi_cu: { ten_loai: 'Sân thô', ngay: n1, bat_dau: '07:30', ket_thuc: '09:00' }, buoi_moi: { ten_loai: 'Sân thô', ngay: n2, bat_dau: '13:00', ket_thuc: '14:30', giao_vien: 'Thầy Dũng', xe: '65A-348.36' } });
    for (const id of [sid, ok]) await prisma.xacNhanLich.create({ data: { maViec: `xac_nhan_lich:${hv(id)}:doi-x-1`, studentId: id, suKien: 'doi', nguon: 'nhan_vien', moiKey: `${n2} 13:00`, cuKey: `${n1} 07:30`, payload: payload(id) as any, status: 'da_gui' } });
    await task(sid, [it_('schedule', 'Lịch học đã thay đổi', `Sân thô ${dmy(n1)} 07:30 đổi sang ${dmy(n2)} 13:00`, 'dl1')]);
    await daGui({ ma_viec: `xac_nhan_lich:${hv(sid)}:doi-x-1`, hv_id: hv(sid), trang_thai: 'bo_qua', ly_do: 'khong_co_zalo' }).expect(200);
    await daGui({ ma_viec: `xac_nhan_lich:${hv(ok)}:doi-x-1`, hv_id: hv(ok), ok: true, kenh: 'oa' }).expect(200);
    const t = await cua(sid); expect(t.tin).toHaveLength(1); expect(t.nhom).toEqual(['doi_lich']); for (const x of [dmy(n1), '07:30-09:00', dmy(n2), '13:00-14:30', 'Thầy Dũng']) expect(t.text).toContain(x);
    expect(await cua(ok)).toBeUndefined();
  });
  it('học viên tự đăng ký trên link: bỏ qua vì chưa quan tâm OA thì không đưa cho nhân viên', async () => {
    const sid = await mkHv('HV Tự Đăng Ký', '0912000153'); await prisma.xacNhanLich.create({ data: { maViec: `xac_nhan_lich:${hv(sid)}:doi-y-1`, studentId: sid, suKien: 'doi', nguon: 'link', payload: { su_kien: 'doi', buoi_moi: { ngay: mai, bat_dau: '07:30' } } as any, status: 'da_gui' } });
    await daGui({ ma_viec: `xac_nhan_lich:${hv(sid)}:doi-y-1`, hv_id: hv(sid), trang_thai: 'bo_qua', ly_do: 'khong_quan_tam_oa' }).expect(200);
    expect(await cua(sid)).toBeUndefined();
  });
});

describe('Tin chào hồ sơ mới', () => {
  it('webhook có da_dong_dot_1; chưa đóng thì không tính là đã mời lý thuyết; tin chào chỉ đếm MỘT tin ZBS', async () => {
    await setRules({ loaiBat: { ho_so_moi: true }, xacNhanLich: { webhookHoSoMoi: `http://127.0.0.1:${port}/hsm` } }); got.length = 0; reply = { status: 200, body: { ok: true } };
    const tao = async (ten: string, phone: string) => (await admin.post('/api/students').send({ tinh_noi_o: 'Cần Thơ', fullName: ten, licenseClass: 'B', phone, tuitionTotal: 10_000_000 }).expect(201)).body.id as number;
    const chua = await tao('HV Chưa Đóng', '0912000160'); expect(await until(async () => got.some((g) => g.body.hv_id === hv(chua)))).toBe(true);
    expect(Number((await prisma.student.findUniqueOrThrow({ where: { id: chua } })).tuitionTotal)).toBe(10_000_000); expect(got.find((g) => g.body.hv_id === hv(chua)).body.da_dong_dot_1).toBe(false);
    await prisma.student.update({ where: { id: chua }, data: { tuitionTotal: 10_000_000 } });
    const luc = new Date().toISOString();
    await daGui({ ma_viec: `ho_so_moi:${hv(chua)}:1`, hv_id: hv(chua), ok: true, kenh: 'zbs', luc }).expect(200);
    expect(await prisma.n8nJob.count({ where: { studentId: chua, kind: 'moi_ly_thuyet' } })).toBe(0);
    const du = await mkHv('HV Đã Đóng', '0912000161', { tuitionTotal: 10_000_000, data: { openingPaid: 10_000_000 } });
    await daGui({ ma_viec: `ho_so_moi:${hv(du)}:1`, hv_id: hv(du), ok: true, kenh: 'zbs', luc }).expect(200);
    expect(await prisma.n8nJob.count({ where: { studentId: du, kind: 'moi_ly_thuyet', ok: true } })).toBe(1);
    const b = (await admin.get('/api/n8n-tinh-trang').expect(200)).body, dem = (k: string) => b.loai.find((x: any) => x.ma === k)?.dem.da_zbs ?? 0;
    expect(dem('ho_so_moi')).toBe(2); expect(dem('moi_ly_thuyet')).toBe(0);
  });
});
