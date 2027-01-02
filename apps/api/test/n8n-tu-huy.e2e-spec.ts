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
let rq = 0; const rid = () => `req-th-${Date.now()}-${++rq}`;
const hv = (id: number) => id.toString(36);
const ZA = '4203173465690420001', ZB = '4203173465690420002', ZC = '4203173465690420003';
const setRules = (tuHuyDoi: Record<string, any>) => admin.put('/api/n8n-rules').send({ tuHuyDoi }).expect(200);
const L1 = (q: string) => get(`/api/n8n/hoc-vien?${q}`);
// giờ Việt Nam của một thời điểm (test chạy TZ=Asia/Ho_Chi_Minh)
const vn = (ts: number) => { const d = new Date(ts + 7 * 3600e3).toISOString(); return { date: d.slice(0, 10), time: d.slice(11, 16) }; };
let sess: Record<string, { id: number; date: string; time: string; code: string }> = {};

async function mkSession(key: string, loai: 'dat' | 'san_tho', ts: number, members: { owner?: number; parts?: number[] }) {
  const { date, time } = vn(ts), end = vn(ts + 3600e3).time;
  const s = await prisma.session.create({ data: { type: 'Thực hành', category: loai === 'dat' ? 'duong_truong' : 'san_tho', date: dateToDb(date), startTime: time, endTime: end, teacherId: ids.gv, vehicleId: ids.xe, location: 'Sân A', studentId: members.owner ?? null, ...(members.parts ? { participants: { create: members.parts.map((studentId) => ({ studentId, kind: 'participant' })) } } : {}) } });
  const who = members.owner ?? members.parts![0];
  sess[key] = { id: s.id, date, time, code: buoiCode(loai, hv(who), date, time) };
  return s;
}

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
  ids.gv = (await prisma.staff.create({ data: { fullName: 'Thầy Bình', role: 'giao_vien', teacherType: 'Cả hai', specialty: 'B' } })).id;
  ids.xe = (await prisma.vehicle.create({ data: { plateNumber: '65A-123.45', licenseClass: 'B' } })).id;
  const mk = async (fullName: string, phone: string) => (await prisma.student.create({ data: { fullName, status: 'Đang học', licenseClass: 'B', phone } })).id;
  ids.a = await mk('HV Tự Hủy A', '0955777001'); ids.b = await mk('HV Tự Hủy B', '0955777002'); ids.c = await mk('HV Tự Hủy C', '0955777003');
  await prisma.zaloContact.create({ data: { userId: ZA, studentId: ids.a, following: true } });
  await prisma.zaloContact.create({ data: { userId: ZB, studentId: ids.b, following: true } });
  await prisma.zaloContact.create({ data: { userId: ZC, studentId: ids.c, following: true } });
  const day = 86400e3, now = Date.now();
  await mkSession('dat', 'dat', now + 3 * day, { owner: ids.a });
  await mkSession('nhom', 'san_tho', now + 4 * day, { parts: [ids.a, ids.b] });
  await mkSession('gan', 'san_tho', now + 5 * 3600e3, { owner: ids.a });       // còn 5 giờ: quá hạn hủy (12 giờ)
  await mkSession('dat2', 'dat', now + 6 * day, { owner: ids.a });
  await mkSession('dat3', 'dat', now + 7 * day, { owner: ids.a });
  await mkSession('xa', 'dat', now + 20 * day, { owner: ids.a });              // ngoài 14 ngày
  const e = vn(now + 5 * day);
  await prisma.examSession.create({ data: { examDate: dateToDb(e.date), location: 'Sân thi A', data: { hoc_vien_ids: [ids.a], exam_parts: ['ly_thuyet'], gio: '07:30' } } });
});
afterAll(async () => { await app?.close(); await prisma.$disconnect(); });

describe('L4 + L1: tra học viên và buổi sắp tới', () => {
  it('mặc định TẮT: L1 vẫn trả buổi nhưng không buổi nào được hủy; L2 trả tinh_nang_tat; xác thực khóa', async () => {
    const r = (await admin.get('/api/n8n-rules').expect(200)).body.tuHuyDoi;
    expect(r).toEqual({ bat: false, loaiDuocHuy: ['dat', 'san_tho', 'sa_hinh', 'cam_ung'], huyTruocGio: 12, soLanHuy: 3, soLanDoi: 3, doiTrongNgay: 7, chiHoSo: '4t3h' });
    const b = (await L1(`zalo_id=${ZA}`).expect(200)).body;
    expect(b).toMatchObject({ hv_id: hv(ids.a), ho_ten: 'HV Tự Hủy A', da_xac_thuc_zalo: true, tinh_nang_bat: false, con_lai: { huy: 3, doi: 3 } });
    expect(b.buoi.length).toBeGreaterThanOrEqual(4); expect(b.buoi.every((x: any) => x.duoc_huy === false && x.duoc_doi === false)).toBe(true);
    expect(b.buoi[0].ly_do_khong).toContain('chưa áp dụng');
    expect((await post('/api/n8n/huy-buoi', { request_id: rid(), hv_id: hv(ids.a), ma_buoi: sess.dat.code, zalo_id: ZA }).expect(409)).body.code).toBe('tinh_nang_tat');
    await n8n().get(`/api/n8n/hoc-vien?zalo_id=${ZA}`).expect(401);
  });
  it('bật cho mọi học viên: buổi trong 14 ngày, đúng trường; buổi gần giờ, buổi thi, buổi xa không được hủy hoặc không hiện; tra theo SĐT chưa xác thực', async () => {
    const th = (await setRules({ bat: true, chiHoSo: '' })).body.tuHuyDoi; expect(th).toMatchObject({ bat: true, chiHoSo: '' });
    const b = (await L1(`zalo_id=${ZA}`).expect(200)).body, by = (c: string) => b.buoi.find((x: any) => x.ma_buoi === c);
    expect(b.tinh_nang_bat).toBe(true);
    expect(by(sess.dat.code)).toMatchObject({ loai: 'dat', ten_loai: 'DAT', ngay: sess.dat.date, bat_dau: sess.dat.time, dia_diem: 'Sân A', giao_vien: 'Thầy Bình', xe: '65A-123.45', duoc_huy: true, duoc_doi: true, ly_do_khong: '', ly_do_khong_doi: '' });
    expect(by(sess.dat.code).han_huy).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+07:00$/);
    expect(by(sess.nhom.code)).toMatchObject({ loai: 'san_tho', duoc_huy: true });
    expect(by(sess.gan.code)).toMatchObject({ duoc_huy: false }); expect(by(sess.gan.code).ly_do_khong).toContain('quá hạn');
    expect(by(sess.xa.code)).toBeUndefined();
    const thi = b.buoi.find((x: any) => x.loai === 'thi'); expect(thi).toMatchObject({ duoc_huy: false, bat_dau: '07:30' }); expect(thi.ly_do_khong).toContain('thi');
    const phone = (await L1('sdt=0955777001').expect(200)).body;
    expect(phone).toMatchObject({ hv_id: hv(ids.a), da_xac_thuc_zalo: false }); expect(phone.buoi.every((x: any) => x.duoc_huy === false)).toBe(true); expect(phone.buoi[0].ly_do_khong).toContain('xác minh');
    expect((await L1('sdt=0999999999').expect(404)).body.code).toBe('khong_thay_hoc_vien');
    expect((await L1('').expect(400)).body.code).toBe('du_lieu_sai');
    const both = (await L1(`zalo_id=${ZB}&sdt=0955777001`).expect(200)).body; expect(both.hv_id).toBe(hv(ids.b));   // ưu tiên zalo_id
  });
  it('30/12: tra bằng hv_id trả cùng dạng như zalo_id, chưa xác thực Zalo; hồ sơ mới tiếp nhận cũng tra được; lưu trữ, sai mã thì 404', async () => {
    const z = (await L1(`zalo_id=${ZA}`).expect(200)).body, h = (await L1(`hv_id=${hv(ids.a)}`).expect(200)).body;
    expect(Object.keys(h).sort()).toEqual(Object.keys(z).sort()); expect(h.buoi.map((x: any) => x.ma_buoi)).toEqual(z.buoi.map((x: any) => x.ma_buoi));
    expect(h).toMatchObject({ hv_id: hv(ids.a), da_xac_thuc_zalo: false }); expect(h.buoi.every((x: any) => x.duoc_huy === false)).toBe(true);
    const moi = await prisma.student.create({ data: { fullName: 'HV Mới Tiếp Nhận', status: 'Mới tiếp nhận', licenseClass: 'B', phone: '0955777991' } }), luu = await prisma.student.create({ data: { fullName: 'HV Lưu Trữ', status: 'Lưu trữ', licenseClass: 'B' } });
    expect((await L1(`hv_id=${hv(moi.id)}`).expect(200)).body).toMatchObject({ hv_id: hv(moi.id), buoi: [] });
    await L1(`hv_id=${hv(luu.id)}`).expect(404); await L1('hv_id=zzzzzz').expect(404); await L1('sdt=0955777991').expect(404);
    await n8n().get(`/api/n8n/hoc-vien?hv_id=${hv(ids.a)}`).expect(401);
  });
  it('chiHoSo giới hạn hồ sơ được tự hủy', async () => {
    await setRules({ chiHoSo: hv(ids.b) });
    expect((await L1(`zalo_id=${ZA}`).expect(200)).body.tinh_nang_bat).toBe(false);
    expect((await L1(`zalo_id=${ZB}`).expect(200)).body.tinh_nang_bat).toBe(true);
    await setRules({ chiHoSo: '' });
  });
});

describe('L2: học viên tự hủy một buổi', () => {
  it('kiểm tra dữ liệu: ma_buoi sai, thiếu hv_id, Zalo ID chưa gắn đúng, buổi của người khác, quá hạn, buổi thi', async () => {
    const base = { hv_id: hv(ids.a), zalo_id: ZA };
    expect((await post('/api/n8n/huy-buoi', { ...base, request_id: rid(), ma_buoi: 'xx' }).expect(400)).body.code).toBe('du_lieu_sai');
    expect((await post('/api/n8n/huy-buoi', { request_id: rid(), ma_buoi: sess.dat.code, zalo_id: ZA }).expect(400)).body.code).toBe('du_lieu_sai');
    expect((await post('/api/n8n/huy-buoi', { ...base, request_id: rid(), ma_buoi: sess.dat.code, zalo_id: ZB }).expect(409)).body.code).toBe('chua_xac_thuc');   // Zalo ID của người khác
    expect((await post('/api/n8n/huy-buoi', { hv_id: hv(ids.a), request_id: rid(), ma_buoi: sess.dat.code }).expect(409)).body.code).toBe('chua_xac_thuc');           // không có Zalo ID
    expect((await post('/api/n8n/huy-buoi', { hv_id: hv(ids.c), zalo_id: ZC, request_id: rid(), ma_buoi: sess.dat.code }).expect(404)).body.code).toBe('khong_thay_buoi');   // mã buổi của học viên khác
    const q = (await post('/api/n8n/huy-buoi', { ...base, request_id: rid(), ma_buoi: sess.gan.code }).expect(409)).body; expect(q.code).toBe('qua_han_huy'); expect(q.message).toContain('12 giờ');
    const exam = buoiCode('thi', hv(ids.a), vn(Date.now() + 5 * 86400e3).date, '07:30');
    expect((await post('/api/n8n/huy-buoi', { ...base, request_id: rid(), ma_buoi: exam }).expect(409)).body.code).toBe('loai_khong_duoc_huy');
    expect(await prisma.session.count({ where: { id: { in: [sess.dat.id, sess.gan.id] } } })).toBe(2);   // không buổi nào bị hủy
  });
  it('hủy buổi cá nhân: buổi bị xóa, trừ lượt, báo giáo viên (không báo thừa học viên), rút đề nghị liên kết, ghi bảng lượt; gọi lại cùng request_id không hủy lần hai', async () => {
    const rq = await prisma.request.create({ data: { studentId: ids.a, requestType: 'booking', status: 'approved', makeupSessionId: sess.dat.id, proposedData: { auto: true, history: [] } as any } });
    const body = { request_id: rid(), hv_id: hv(ids.a), ma_buoi: sess.dat.code, zalo_id: ZA, ly_do: 'bận việc riêng', nguon: 'zalo' };
    const r = (await post('/api/n8n/huy-buoi', body).expect(200)).body;
    expect(r).toMatchObject({ ok: true, ma_buoi: sess.dat.code, con_lai: { huy: 2, doi: 3 } }); expect(r.message).toContain('DAT'); expect(r.link_chon_lich).toMatch(/dang-ky-dat\?t=/);
    expect(await prisma.session.findUnique({ where: { id: sess.dat.id } })).toBeNull();
    expect((await prisma.request.findUnique({ where: { id: rq.id } }))!.status).toBe('withdrawn');
    expect((await prisma.studentSelfAction.findMany({ where: { studentId: ids.a } })).map((x) => [x.action, x.maBuoi, x.reason])).toEqual([['huy', sess.dat.code, 'bận việc riêng']]);
    expect(await prisma.notification.count({ where: { recipientRole: 'giao_vien', recipientId: ids.gv, title: 'Học viên tự hủy buổi' } })).toBe(1);
    expect(await prisma.notification.count({ where: { recipientRole: 'hoc_vien', recipientId: ids.a } })).toBe(0);   // học viên chỉ nhận câu trả lời của n8n
    expect(await prisma.zaloTask.count({ where: { studentId: ids.a } })).toBe(0);
    expect((await post('/api/n8n/huy-buoi', body).expect(200)).body).toMatchObject({ ok: true, con_lai: { huy: 2 } });   // cùng request_id
    expect((await post('/api/n8n/huy-buoi', { ...body, request_id: rid() }).expect(409)).body.code).toBe('da_huy');       // request_id mới, buổi đã hủy
    expect(await prisma.studentSelfAction.count({ where: { studentId: ids.a } })).toBe(1);
    const l1 = (await L1(`zalo_id=${ZA}`).expect(200)).body; expect(l1.con_lai.huy).toBe(2); expect(l1.buoi.find((x: any) => x.ma_buoi === sess.dat.code)).toBeUndefined();
  });
  it('buổi nhóm: chỉ bỏ học viên hủy, giữ buổi cho người còn lại; người cuối hủy thì buổi mất', async () => {
    const r = (await post('/api/n8n/huy-buoi', { request_id: rid(), hv_id: hv(ids.a), ma_buoi: sess.nhom.code, zalo_id: ZA }).expect(200)).body;
    expect(r).toMatchObject({ ok: true, con_lai: { huy: 1 } }); expect(r.link_chon_lich).toMatch(/dang-ky-san-tho\?t=/);
    const s = await prisma.session.findUnique({ where: { id: sess.nhom.id }, include: { participants: true } });
    expect(s).not.toBeNull(); expect(s!.participants.map((p) => [p.studentId, p.kind])).toEqual([[ids.b, 'participant']]);
    expect(JSON.stringify(s!.history)).toContain('tự hủy qua Zalo');
    const bView = (await L1(`zalo_id=${ZB}`).expect(200)).body; expect(bView.buoi.map((x: any) => x.ma_buoi)).toContain(buoiCode('san_tho', hv(ids.b), sess.nhom.date, sess.nhom.time));
    expect((await L1(`zalo_id=${ZA}`).expect(200)).body.buoi.map((x: any) => x.loai + x.ngay + x.bat_dau)).not.toContain('san_tho' + sess.nhom.date + sess.nhom.time);
    const rb = (await post('/api/n8n/huy-buoi', { request_id: rid(), hv_id: hv(ids.b), ma_buoi: buoiCode('san_tho', hv(ids.b), sess.nhom.date, sess.nhom.time), zalo_id: ZB }).expect(200)).body;
    expect(rb.ok).toBe(true); expect(await prisma.session.findUnique({ where: { id: sess.nhom.id } })).toBeNull();
  });
  it('hết lượt: hủy đủ số lần thì trả het_luot; đổi số lượt ở CMS có hiệu lực ngay; loại buổi không cho tự hủy bị từ chối', async () => {
    expect((await post('/api/n8n/huy-buoi', { request_id: rid(), hv_id: hv(ids.a), ma_buoi: sess.dat2.code, zalo_id: ZA }).expect(200)).body.con_lai.huy).toBe(0);   // lượt thứ 3
    const x = (await post('/api/n8n/huy-buoi', { request_id: rid(), hv_id: hv(ids.a), ma_buoi: sess.dat3.code, zalo_id: ZA }).expect(409)).body; expect(x.code).toBe('het_luot'); expect(x.message).toContain('hết lượt');
    expect(await prisma.session.findUnique({ where: { id: sess.dat3.id } })).not.toBeNull();
    await setRules({ soLanHuy: 4 });
    expect((await L1(`zalo_id=${ZA}`).expect(200)).body.con_lai.huy).toBe(1);
    await setRules({ loaiDuocHuy: ['san_tho'] });
    expect((await post('/api/n8n/huy-buoi', { request_id: rid(), hv_id: hv(ids.a), ma_buoi: sess.dat3.code, zalo_id: ZA }).expect(409)).body.code).toBe('loai_khong_duoc_huy');
    await setRules({ loaiDuocHuy: ['dat', 'san_tho', 'sa_hinh', 'cam_ung'], huyTruocGio: 168 });
    expect((await post('/api/n8n/huy-buoi', { request_id: rid(), hv_id: hv(ids.a), ma_buoi: sess.dat3.code, zalo_id: ZA }).expect(409)).body.code).toBe('qua_han_huy');
    await setRules({ huyTruocGio: 12 });
  });
  it('buổi đã điểm danh không hủy được; thống kê trong ngày ở CMS', async () => {
    await prisma.attendance.create({ data: { sessionId: sess.dat3.id, studentId: ids.a, attendanceStatus: 'co_mat' } });
    expect((await post('/api/n8n/huy-buoi', { request_id: rid(), hv_id: hv(ids.a), ma_buoi: sess.dat3.code, zalo_id: ZA }).expect(409)).body.code).toBe('da_dien_ra');
    expect((await L1(`zalo_id=${ZA}`).expect(200)).body.buoi.find((x: any) => x.ma_buoi === sess.dat3.code)).toMatchObject({ duoc_huy: false });
    const st = (await admin.get('/api/n8n-tinh-trang').expect(200)).body; expect(st.tu_huy_doi).toEqual({ huy: 4, doi: 0 });
  });
});

describe('L3: học viên tự đổi buổi (hủy buổi cũ + link chọn lịch mới)', () => {
  const row = (loai: string, so_luong: number, don_vi: string) => ({ id: loai, ten: loai, loai, so_luong, don_vi, bat_buoc: true });
  const snap = { rows: [row('san_tho', 3, 'buoi'), row('duong_truong', 4, 'gio')] };
  const mkHv = async (name: string, phone: string, zalo: string, extra: Record<string, any> = {}) => {
    const s = await prisma.student.create({ data: { fullName: name, status: 'Đang học', licenseClass: 'B', phone, curriculumSnapshot: snap as any, ...extra } });
    await prisma.zaloContact.create({ data: { userId: zalo, studentId: s.id, following: true } });
    return s.id;
  };
  beforeAll(async () => { await setRules({ soLanHuy: 3, soLanDoi: 3 }); });
  const doi = (id: number, zalo: string, code: string, extra: Record<string, any> = {}) => post('/api/n8n/doi-buoi', { request_id: rid(), hv_id: hv(id), ma_buoi: code, zalo_id: zalo, ...extra });

  it('đổi: buổi cũ bị hủy, trừ lượt đổi (không trừ lượt hủy), link chọn lịch mở dùng trong doiTrongNgay ngày, ghi bảng lượt; L1 báo duoc_doi', async () => {
    const d = await mkHv('HV Đổi D', '0955777011', '4203173465690420011');
    await mkSession('doiD', 'dat', Date.now() + 3 * 86400e3, { owner: d });
    const l1 = (await L1('zalo_id=4203173465690420011').expect(200)).body;
    expect(l1.buoi.find((x: any) => x.ma_buoi === sess.doiD.code)).toMatchObject({ duoc_huy: true, duoc_doi: true, ly_do_khong_doi: '' });
    const r = (await doi(d, '4203173465690420011', sess.doiD.code, { ly_do: 'trùng lịch làm' }).expect(200)).body;
    expect(r).toMatchObject({ ok: true, con_lai: { huy: 3, doi: 2 }, trang_thai_link: 'open' }); expect(r.link_chon_lich).toMatch(/dang-ky-dat\?t=/); expect(r.message).toContain('chọn buổi mới');
    expect(r.han_link).toBe(addDays(nowVN().date, 7));   // doiTrongNgay = 7
    expect(await prisma.session.findUnique({ where: { id: sess.doiD.id } })).toBeNull();
    expect((await prisma.studentSelfAction.findMany({ where: { studentId: d } })).map((x) => [x.action, x.reason])).toEqual([['doi', 'trùng lịch làm']]);
    expect(await prisma.notification.count({ where: { recipientRole: 'giao_vien', recipientId: ids.gv, title: 'Học viên tự đổi buổi' } })).toBe(1);
    expect(await prisma.notification.count({ where: { recipientRole: 'hoc_vien', recipientId: d } })).toBe(0);
    // link mới chọn được buổi cùng loại
    const t = new URL(r.link_chon_lich).searchParams.get('t')!;
    const days = (await n8n().get(`/api/san-tho-public/${t}/days?cat=duong_truong`).expect(200)).body.days as any[];
    expect(days.length).toBeGreaterThan(0);
    expect((await post('/api/n8n/doi-buoi', { request_id: rid(), hv_id: hv(d), ma_buoi: sess.doiD.code, zalo_id: '4203173465690420011' }).expect(409)).body.code).toBe('da_huy');
  });

  it('không còn buổi trống: KHÔNG hủy buổi cũ, không trừ lượt', async () => {
    const f = await mkHv('HV Hạng C Không Xe', '0955777012', '4203173465690420012', { licenseClass: 'C' });   // không có xe hạng C → không có khung trống
    await mkSession('doiF', 'dat', Date.now() + 3 * 86400e3, { owner: f });
    const x = (await doi(f, '4203173465690420012', sess.doiF.code).expect(409)).body;
    expect(x.code).toBe('khong_co_lich_trong'); expect(x.message).toContain('7 ngày');
    expect(await prisma.session.findUnique({ where: { id: sess.doiF.id } })).not.toBeNull();
    expect(await prisma.studentSelfAction.count({ where: { studentId: f } })).toBe(0);
    expect((await L1('zalo_id=4203173465690420012').expect(200)).body.con_lai).toEqual({ huy: 3, doi: 3 });
  });

  it('mở lại link khi quy tắc điều kiện đang khóa (chưa xong lý thuyết); chọn được buổi mới; hết hạn thì khóa lại', async () => {
    const start = addDays(nowVN().date, -2), g = await mkHv('HV Đang Học Lý Thuyết', '0955777013', '4203173465690420013', { data: { theory: { startDate: start, endDate: addDays(start, 20) } } });
    await mkSession('doiG', 'dat', Date.now() + 3 * 86400e3, { owner: g });   // nhân viên xếp sớm
    const t0 = await link(g, 'dat'); expect(t0.state).toBe('closed');
    const r = (await doi(g, '4203173465690420013', sess.doiG.code).expect(200)).body;
    expect(r.trang_thai_link).toBe('open');
    const l = await link(g, 'dat'); expect(l.state).toBe('open');
    const t = new URL(r.link_chon_lich).searchParams.get('t')!;
    const days = (await n8n().get(`/api/san-tho-public/${t}/days?cat=duong_truong`).expect(200)).body.days as any[];
    const slot = days[0].items[0], part = slot.start < '12:00' ? 'sang' : slot.start < '17:00' ? 'chieu' : 'toi';
    const bk = (await n8n().post(`/api/san-tho-public/${t}/book-parts`).send({ cat: 'duong_truong', parts: [`${days[0].date}|${part}`] }).expect(201)).body.results[0];
    expect(bk.ok).toBe(true);   // chọn lại được buổi mới dù chưa xong lý thuyết
    // hết hạn: khóa lại như trước
    const sd: any = (await prisma.student.findUnique({ where: { id: g } }))!.data;
    await prisma.student.update({ where: { id: g }, data: { data: { ...sd, doiBuoi: { duong_truong: addDays(nowVN().date, -1) } } } });
    expect((await link(g, 'dat')).state).toBe('closed');
  });

  it('hết lượt đổi và đổi lượt ở CMS; số lượt hủy và đổi tách riêng', async () => {
    await setRules({ soLanDoi: 1 });
    const h = await mkHv('HV Đổi Hai Lần', '0955777014', '4203173465690420014');
    await mkSession('h1', 'dat', Date.now() + 3 * 86400e3, { owner: h }); await mkSession('h2', 'dat', Date.now() + 4 * 86400e3, { owner: h });
    expect((await doi(h, '4203173465690420014', sess.h1.code).expect(200)).body.con_lai).toEqual({ huy: 3, doi: 0 });
    const x = (await doi(h, '4203173465690420014', sess.h2.code).expect(409)).body; expect(x.code).toBe('het_luot'); expect(x.message).toContain('đổi');
    expect((await L1('zalo_id=4203173465690420014').expect(200)).body.buoi.find((b: any) => b.ma_buoi === sess.h2.code)).toMatchObject({ duoc_huy: true, duoc_doi: false });
    expect((await post('/api/n8n/huy-buoi', { request_id: rid(), hv_id: hv(h), ma_buoi: sess.h2.code, zalo_id: '4203173465690420014' }).expect(200)).body.con_lai).toEqual({ huy: 2, doi: 0 });   // vẫn hủy được
    await setRules({ soLanDoi: 3 });
  });
});

describe('API A + API B: đổi / đặt buổi ngay trong tin nhắn Zalo', () => {
  const row = (loai: string, so_luong: number, don_vi: string) => ({ id: loai, ten: loai, loai, so_luong, don_vi, bat_buoc: true });
  const ZE = '4203173465690420031';
  let e = 0;
  const A = (q: string) => get(`/api/n8n/lich-hoc/buoi-trong?${q}`);
  const B = (body: any) => post('/api/n8n/lich-hoc/doi-buoi', body);
  beforeAll(async () => {
    await setRules({ bat: true, chiHoSo: '', soLanHuy: 3, soLanDoi: 3 });
    e = (await prisma.student.create({ data: { fullName: 'HV Đổi Qua Tin', status: 'Đang học', licenseClass: 'B', phone: '0955777031', curriculumSnapshot: { rows: [row('san_tho', 3, 'buoi'), row('duong_truong', 40, 'gio')] } as any, data: { theory: { startDate: addDays(nowVN().date, -40), endDate: addDays(nowVN().date, -3) } } } })).id;
    await prisma.zaloContact.create({ data: { userId: ZE, studentId: e, following: true } });
    await mkSession('eDat', 'dat', Date.now() + 3 * 86400e3, { owner: e });
    await mkSession('eDat2', 'dat', Date.now() + 2 * 86400e3, { owner: e });
  });

  it('API A: buổi trống theo khối, đúng mã slot; cảm ứng / chưa xác minh Zalo thì không được chọn; dữ liệu sai 400', async () => {
    const d = addDays(nowVN().date, 5);
    const a = (await A(`hv_id=${hv(e)}&loai=dat&tu_ngay=${d}&den_ngay=${addDays(d, 2)}`).expect(200)).body;
    expect(a).toMatchObject({ ok: true, hv_id: hv(e), loai: 'dat', duoc_chon: true, ly_do_khong: '' });
    expect(a.buoi_trong.length).toBeGreaterThan(0);
    for (const x of a.buoi_trong) { expect(x.ma_slot).toMatch(/^dat-\d{8}-(sang|chieu|toi)$/); expect(x.ngay >= d && x.ngay <= addDays(d, 2)).toBe(true); expect(x.giao_vien).toBe('Thầy Bình'); }
    const k = (await A(`hv_id=${hv(e)}&loai=dat&tu_ngay=${d}&khung=sang`).expect(200)).body;
    expect(k.buoi_trong.every((x: any) => x.khung === 'sang')).toBe(true);
    expect((await A(`hv_id=${hv(e)}&loai=cam_ung&tu_ngay=${d}`).expect(200)).body).toMatchObject({ duoc_chon: false, buoi_trong: [] });
    expect((await A(`hv_id=${hv(e)}&loai=dat&tu_ngay=${d}&ma_buoi_doi=${sess.eDat.code}`).expect(200)).body.ly_do_khong).toMatch(/xác minh tài khoản Zalo/);   // thiếu zalo_id
    expect((await A(`hv_id=${hv(e)}&loai=dat&tu_ngay=${d}&ma_buoi_doi=${sess.eDat.code}&zalo_id=${ZE}`).expect(200)).body).toMatchObject({ duoc_chon: true, con_lai_doi: 3 });
    expect((await A(`hv_id=${hv(e)}&loai=xe&tu_ngay=${d}`).expect(400)).body.code).toBe('du_lieu_sai');
    expect((await A(`hv_id=${hv(e)}&loai=dat&tu_ngay=${d}&den_ngay=${addDays(d, 12)}`).expect(400)).body.code).toBe('du_lieu_sai');
  });

  it('API B đổi: nguyên khối (buổi mới có, buổi cũ mất), tính 1 lượt đổi, gửi lại cùng request_id không đổi lần 2', async () => {
    const d = addDays(nowVN().date, 5);
    const slot = (await A(`hv_id=${hv(e)}&loai=dat&tu_ngay=${d}&ma_buoi_doi=${sess.eDat.code}&zalo_id=${ZE}`).expect(200)).body.buoi_trong[0];
    const body = { request_id: rid(), hv_id: hv(e), ma_buoi_cu: sess.eDat.code, ma_slot_moi: slot.ma_slot, zalo_id: ZE };
    const r = (await B(body).expect(200)).body;
    expect(r).toMatchObject({ ok: true, ket_qua: 'da_doi', con_lai_doi: 2, con_lai_huy: 3, buoi_moi: { ngay: slot.ngay, bat_dau: slot.bat_dau, ket_thuc: slot.ket_thuc, giao_vien: 'Thầy Bình' } });
    expect(r.buoi_moi.ma_buoi).toBe(`dat-${hv(e)}-${slot.ngay.replace(/-/g, '')}-${slot.bat_dau.replace(':', '')}`);
    expect(await prisma.session.findUnique({ where: { id: sess.eDat.id } })).toBeNull();
    const mine = () => prisma.session.count({ where: { date: dateToDb(slot.ngay), OR: [{ studentId: e }, { participants: { some: { studentId: e, kind: 'participant' } } }] } });
    expect(await mine()).toBe(1);
    expect((await B(body).expect(200)).body).toEqual(r);   // cùng request_id: trả kết quả cũ
    expect(await mine()).toBe(1);
    expect(await prisma.studentSelfAction.count({ where: { studentId: e, action: 'doi' } })).toBe(1);
    expect(await prisma.notification.count({ where: { recipientRole: 'hoc_vien', recipientId: e, title: 'Giờ học đã được xếp' } })).toBe(0);   // n8n nhắn kết quả, không gửi lặp
    const l1 = (await L1(`zalo_id=${ZE}`).expect(200)).body;
    expect(l1.buoi.some((x: any) => x.ma_buoi === r.buoi_moi.ma_buoi)).toBe(true);
  });

  it('API B không làm được: giữ nguyên buổi cũ, không trừ lượt; sai mã → 400; khác loại → khong_duoc_chon', async () => {
    const xa = `dat-${addDays(nowVN().date, 25).replace(/-/g, '')}-sang`;   // ngoài khoảng được chọn
    const f = (await B({ request_id: rid(), hv_id: hv(e), ma_buoi_cu: sess.eDat2.code, ma_slot_moi: xa, zalo_id: ZE }).expect(200)).body;
    expect(f).toMatchObject({ ok: false, ma_loi: 'khong_duoc_chon' });
    expect(await prisma.session.findUnique({ where: { id: sess.eDat2.id } })).not.toBeNull();
    expect(await prisma.studentSelfAction.count({ where: { studentId: e, action: 'doi' } })).toBe(1);
    const st = `st-${addDays(nowVN().date, 5).replace(/-/g, '')}-sang`;
    expect((await B({ request_id: rid(), hv_id: hv(e), ma_buoi_cu: sess.eDat2.code, ma_slot_moi: st, zalo_id: ZE }).expect(200)).body).toMatchObject({ ok: false, ma_loi: 'khong_duoc_chon' });
    expect((await B({ request_id: rid(), hv_id: hv(e), ma_buoi_cu: 'dat-xx', ma_slot_moi: st, zalo_id: ZE }).expect(200)).body).toMatchObject({ ok: false, ma_loi: 'khong_tim_thay' });
    expect((await B({ request_id: rid(), hv_id: hv(e), ma_slot_moi: 'abc', zalo_id: ZE }).expect(400)).body.code).toBe('du_lieu_sai');
    expect((await B({ hv_id: hv(e), ma_slot_moi: st, zalo_id: ZE }).expect(400)).body.code).toBe('thieu_request_id');
  });

  it('API B đặt thêm (không có ma_buoi_cu): cần Zalo đã xác minh; đặt được thì ket_qua da_dat', async () => {
    const d = addDays(nowVN().date, 6);
    const st = (await A(`hv_id=${hv(e)}&loai=san_tho&tu_ngay=${d}`).expect(200)).body; expect(st.buoi_trong).toEqual([]); expect(JSON.stringify(st)).toContain('đã chuyển sang học DAT');   // đã có buổi DAT: không chọn thêm sân thô
    const s = (await A(`hv_id=${hv(e)}&loai=dat&tu_ngay=${d}`).expect(200)).body.buoi_trong[0];
    expect(s.ma_slot).toMatch(/^dat-\d{8}-(sang|chieu|toi)$/);
    const q = rid(); expect((await B({ request_id: q, hv_id: hv(e), ma_slot_moi: s.ma_slot }).expect(200)).body).toMatchObject({ ok: false, ma_loi: 'khong_duoc_chon' });   // chưa xác minh Zalo
    const r = (await B({ request_id: q, hv_id: hv(e), ma_slot_moi: s.ma_slot, zalo_id: ZE }).expect(200)).body;
    expect(r).toMatchObject({ ok: true, ket_qua: 'da_dat', buoi_moi: { loai: 'dat', ngay: s.ngay, bat_dau: s.bat_dau }, con_lai_doi: 2 });   // cùng request_id, lần trước không thành công: xử lý lại
    expect((await B({ request_id: q, hv_id: hv(e), ma_slot_moi: s.ma_slot, zalo_id: ZE }).expect(200)).body).toEqual(r);   // đã thành công: trả kết quả cũ, không đặt lần 2
  });
});

describe('Chọn theo tuần + đổi qua tin nhắn (bổ sung 2.4, 2.5)', () => {
  const row = (loai: string, so_luong: number, don_vi: string) => ({ id: loai, ten: loai, loai, so_luong, don_vi, bat_buoc: true });
  const ZW = '4203173465690420041';
  it('tuần đã vượt giới hạn (xếp sẵn 2 buổi): đổi sang ngày khác CÙNG tuần vẫn được; đặt thêm trong tuần đó → tuan_du', async () => {
    const w = (await prisma.student.create({ data: { fullName: 'HV Tuần Vượt', status: 'Đang học', licenseClass: 'B', phone: '0955777041', curriculumSnapshot: { rows: [row('duong_truong', 40, 'gio')] } as any, data: { theory: { startDate: addDays(nowVN().date, -40), endDate: addDays(nowVN().date, -3) } } } })).id;
    await prisma.zaloContact.create({ data: { userId: ZW, studentId: w, following: true } });
    await setRules({ bat: true, chiHoSo: '', soLanDoi: 3 });
    // tuần sau: 2 buổi DAT xếp sẵn (Thứ 3, Thứ 5 tuần sau, 14:00)
    const { weekStart } = await import('../src/common/week-booking');
    const ws = addDays(weekStart(nowVN().date), 7), t3 = addDays(ws, 1), t5 = addDays(ws, 3);
    const mk = async (d: string, key: string) => { const s2 = await prisma.session.create({ data: { type: 'Thực hành', category: 'duong_truong', date: dateToDb(d), startTime: '14:00', endTime: '15:00', teacherId: ids.gv, vehicleId: ids.xe, studentId: w } }); sess[key] = { id: s2.id, date: d, time: '14:00', code: buoiCode('dat', hv(w), d, '14:00') }; };
    await mk(t3, 'w1'); await mk(t5, 'w2');
    await admin.put('/api/practice/config').send({ tuanDat: { bat: true, soBuoi: 1, ngayMoi: [5], hienThi: 'tuan_sau', moiNgay1: true } }).expect(200);
    const dat = (await get(`/api/n8n/lich-hoc/buoi-trong?hv_id=${hv(w)}&loai=dat&tu_ngay=${ws}&den_ngay=${addDays(ws, 6)}`).expect(200)).body;
    expect(dat).toMatchObject({ duoc_chon: false, ma_ly_do: 'tuan_du' }); expect(dat.ly_do_khong).toMatch(/đã có đủ 1 buổi dat/i);
    const ngoai = (await get(`/api/n8n/lich-hoc/buoi-trong?hv_id=${hv(w)}&loai=dat&tu_ngay=${addDays(ws, 21)}&den_ngay=${addDays(ws, 22)}`).expect(200)).body;   // ngày hỏi ngoài khoảng mời
    expect(ngoai).toMatchObject({ duoc_chon: false, ma_ly_do: 'ngoai_khoang', buoi_trong: [] }); expect(ngoai.ly_do_khong).toMatch(/Chỉ chọn được lịch từ/);
    const doi = (await get(`/api/n8n/lich-hoc/buoi-trong?hv_id=${hv(w)}&loai=dat&tu_ngay=${ws}&den_ngay=${addDays(ws, 6)}&ma_buoi_doi=${sess.w1.code}&zalo_id=${ZW}`).expect(200)).body;
    expect(doi.duoc_chon).toBe(true);
    const cand = doi.buoi_trong.find((x: any) => x.ngay !== t3 && x.ngay !== t5);
    expect(cand).toBeTruthy(); expect(cand.ngay >= ws && cand.ngay <= addDays(ws, 6)).toBe(true);
    const r = (await post('/api/n8n/lich-hoc/doi-buoi', { request_id: rid(), hv_id: hv(w), ma_buoi_cu: sess.w1.code, ma_slot_moi: cand.ma_slot, zalo_id: ZW }).expect(200)).body;
    expect(r).toMatchObject({ ok: true, ket_qua: 'da_doi', buoi_moi: { ngay: cand.ngay } });
    await admin.put('/api/practice/config').send({ tuanDat: { bat: false } }).expect(200);
  });
});

describe('Tóm tắt hồ sơ + thông tin trung tâm (n8n tự trả lời học viên)', () => {
  const row = (loai: string, so_luong: number, don_vi: string, extra: Record<string, any> = {}) => ({ id: loai, ten: loai, loai, so_luong, don_vi, bat_buoc: true, ...extra });
  it('API 1: đủ học phí / tiến độ / các buổi; Zalo chưa gắn thì không trả; sân thô chưa mở báo đúng ngày mở', async () => {
    const start = addDays(nowVN().date, -2);
    const t = (await prisma.student.create({ data: { fullName: 'HV Tóm Tắt', status: 'Đang học', licenseClass: 'C1', phone: '0955777051', tuitionTotal: 17400000, feeSchedule: [{ date: addDays(nowVN().date, -1), amount: 7000000 }, { date: '', amount: 10400000 }] as any, ownerId: ids.gv,
      curriculumSnapshot: { rows: [row('ly_thuyet', 6, 'buoi'), row('ly_thuyet_online', 120, 'gio'), row('san_tho', 4, 'buoi', { toi_da: 6, bat_buoc: false }), row('sa_hinh', 4, 'buoi'), row('duong_truong', 825, 'km', { gio_kem: 24 })] } as any,
      data: { theory: { mode: 'offline', startDate: start, endDate: addDays(nowVN().date, 30) } } } })).id;
    await prisma.payment.create({ data: { receiptCode: 'PT-TT-1', studentId: t, amount: 7000000, paidDate: dateToDb(nowVN().date) } });
    const ZT = '4203173465690420051';
    await prisma.zaloContact.create({ data: { userId: ZT, studentId: t, following: true } });
    await prisma.session.create({ data: { type: 'Thực hành', category: 'san_tho', date: dateToDb(addDays(nowVN().date, 9)), startTime: '13:00', endTime: '17:00', teacherId: ids.gv, vehicleId: ids.xe, studentId: t } });
    const r = (await get(`/api/n8n/hoc-vien/tom-tat?zalo_id=${ZT}`).expect(200)).body;
    expect(r).toMatchObject({ ok: true, hv_id: hv(t), da_xac_thuc_zalo: true, hang: 'C1', giai_doan: 'ly_thuyet', giai_doan_ten: 'Đang học lý thuyết',
      hoc_phi: { tong: 17400000, da_dong: 7000000, con_lai: 10400000, cac_dot: [{ dot: 1, so_tien: 7000000, da_dong: 7000000, xong: true }, { dot: 2, so_tien: 10400000, han: null, da_dong: 0, xong: false }] },
      tien_do: { ly_thuyet: { hinh_thuc: 'offline', can: 6, xong: false }, treo_gio: { can_gio: 120, da_xac_nhan_du: false }, san_tho: { dang_ky: true, can: 4, toi_thieu: 4, toi_da: 6, da_chuyen_dat: false, da_xep: 1, mo: false, ngay_mo: addDays(start, 7) }, dat: { km_can: 825, gio_can: 24, mo: false } },
      tu_huy_doi: { truoc_gio: expect.any(Number) } });
    expect(r.tien_do.san_tho.ly_do_chua_mo).toContain(`thì mới đăng ký sân thô, dự kiến từ ngày ${addDays(start, 7).split('-').reverse().join('/')}`); expect(r.tien_do.san_tho.mo_tu).toBe(addDays(start, 7));
    expect(r.buoc_tiep_theo).toMatch(/^Học sân thô từ /);
    expect(r.phu_trach).toMatchObject({ ten: expect.any(String) });
    expect(r.con_thieu.some((x: string) => /ly_thuyet_online: còn 120 giờ/.test(x))).toBe(true);
    expect(r.cac_buoi.find((b: any) => b.loai === 'san_tho')).toMatchObject({ trang_thai: 'sap_hoc', bat_dau: '13:00' });
    expect(JSON.stringify(r)).not.toMatch(/"(link|url|t|token|cccd|mat_khau)":/i);
    const l = await link(t, 'san_tho');
    expect(l).toMatchObject({ state: 'closed', ngay_mo: addDays(start, 7) }); expect(l.message).toMatch(/học xong \d+ buổi lý thuyết thì mới đăng ký sân thô, dự kiến từ ngày/);
    // Zalo chưa gắn hồ sơ: không trả dữ liệu; gọi nội bộ bằng hv_id vẫn được
    expect((await get('/api/n8n/hoc-vien/tom-tat?zalo_id=4203173465690420059').expect(403)).body.ma_loi ?? 'chua_xac_thuc_zalo').toBe('chua_xac_thuc_zalo');
    expect((await get(`/api/n8n/hoc-vien/tom-tat?hv_id=${hv(t)}`).expect(200)).body).toMatchObject({ hv_id: hv(t), da_xac_thuc_zalo: false });
    await n8n().get(`/api/n8n/hoc-vien/tom-tat?hv_id=${hv(t)}`).expect(401);
  });
  it('API 2: đọc từ CMS, đổi CMS thì API đổi theo', async () => {
    await admin.post('/api/notify-settings').send({ contact_center_name: 'TT Thử', contact_address: 'Số 1 Đường A', contact_phone: '0900000000', contact_hours: '7h–17h', contact_sa_hinh_place: 'Sân B', contact_exam_place: 'Sân C' });
    const a = (await get('/api/n8n/thong-tin-trung-tam').expect(200)).body;
    expect(a).toMatchObject({ ok: true, ten: 'TT Thử', dia_chi: 'Số 1 Đường A', hotline: '0900000000', gio_lam_viec: '7h–17h', dia_diem_sa_hinh: 'Sân B', dia_diem_thi: 'Sân C',
      ly_thuyet: { online: { thu: expect.any(String) }, truc_tiep: { thu: expect.any(String) }, so_buoi: expect.any(Number) }, khung_gio_thuc_hanh: [{ khung: 'sang', bat_dau: '07:30', ket_thuc: '11:00' }, { khung: 'chieu' }, { khung: 'toi' }],
      chon_lich_theo_tuan: { san_tho: { bat: expect.any(Boolean) } }, tu_huy_doi: { truoc_gio: expect.any(Number) } });
    await admin.post('/api/notify-settings').send({ contact_center_name: 'TT Đổi', contact_address: 'Số 1 Đường A' });
    expect((await get('/api/n8n/thong-tin-trung-tam').expect(200)).body.ten).toBe('TT Đổi');
  });
});

describe('Rà soát 25/12: tiến độ lý thuyết theo ngày, lý do DAT, gợi ý ngày, hủy không báo, khung OA', () => {
  const row = (loai: string, so_luong: number, don_vi: string, extra: Record<string, any> = {}) => ({ id: loai, ten: loai, loai, so_luong, don_vi, bat_buoc: true, ...extra });
  it('tóm tắt: buổi lý thuyết đã qua giờ tính đã học theo ngày; tên theo hình thức; DAT ghi đủ điều kiện; sa hình chờ xong sân thô; cảm ứng có đơn vị', async () => {
    const today = nowVN().date;
    const t = (await prisma.student.create({ data: { fullName: 'HV Lý Thuyết Online', status: 'Đang học', licenseClass: 'B', phone: '0955777061',
      curriculumSnapshot: { rows: [row('ly_thuyet', 6, 'buoi'), row('ly_thuyet_online', 120, 'gio'), row('san_tho', 4, 'buoi', { toi_da: 6, bat_buoc: false }), row('sa_hinh', 4, 'buoi'), row('cam_ung', 2, 'gio'), row('duong_truong', 810, 'km', { gio_kem: 20 })] } as any,
      data: { theory: { mode: 'online', startDate: addDays(today, -3), endDate: addDays(today, 20) } } } })).id;
    for (const d of [-3, -1]) await prisma.session.create({ data: { type: 'Lý thuyết', date: dateToDb(addDays(today, d)), startTime: '19:00', endTime: '21:00', teacherId: ids.gv, studentId: t, data: { mode: 'online' } } });
    await prisma.session.create({ data: { type: 'Lý thuyết', date: dateToDb(addDays(today, 2)), startTime: '19:00', endTime: '21:00', teacherId: ids.gv, studentId: t, data: { mode: 'online' } } });
    const r = (await get(`/api/n8n/hoc-vien/tom-tat?hv_id=${hv(t)}`).expect(200)).body;
    expect(r.tien_do.ly_thuyet).toMatchObject({ hinh_thuc: 'online', ten: 'Lý thuyết học online theo lịch', da_hoc: 2, da_diem_danh: 0, can: 6, xong: false });
    expect(r.cac_buoi.filter((b: any) => b.loai === 'lt_online').map((b: any) => b.trang_thai)).toEqual(['da_hoc', 'da_hoc', 'sap_hoc']);
    expect(r.con_thieu).toContain('Lý thuyết học online theo lịch: còn 4 buổi');
    expect(r.buoc_tiep_theo).toBe('Học sân thô từ ' + addDays(addDays(today, -3), 7).split('-').reverse().join('/'));
    expect(r.buoc_tiep_theo_ghi_chu).toBe('Mở đăng ký sau buổi lý thuyết đầu 7 ngày');
    expect(r.tien_do.dat.ly_do_chua_mo).toBe('Để đăng ký DAT cần: học xong lý thuyết; hoàn thành học lý thuyết online (treo giờ) đủ 120 giờ.');
    expect(r.tien_do.sa_hinh).toMatchObject({ don_vi: 'buổi', cho_xong_san_tho: false, ghi_chu_moi: expect.stringMatching(/nhân viên trung tâm sắp xếp/) });
    expect(r.tien_do.cam_ung).toMatchObject({ can: 2, don_vi: 'giờ' });
    // mục treo_gio (n8n trả lời "gửi lại tài khoản treo giờ", "em học trường nào"): chưa chọn trường, không trả số CCCD
    expect(r.treo_gio).toMatchObject({ ap_dung: true, truong: '', ten_dang_nhap_kieu: 'so_cccd', co_cccd: false, mat_khau_mac_dinh: '123456', trang_thai_tk: 'chua_tra_loi', gio_da_hoc: 0, gio_can: 120 });
    expect(r.treo_gio).toMatchObject({ link_hoc: '', cho_chon_truong: true });   // khóa và hồ sơ đều chưa chọn trường
    expect(JSON.stringify(r.treo_gio)).not.toMatch(/\d{12}/);
    const dt0 = (await prisma.student.findUniqueOrThrow({ where: { id: t }, select: { data: true } })).data as any;
    await prisma.student.update({ where: { id: t }, data: { cccd: '079300000099', data: { ...dt0, truong_id: 2, tkTreoGio: { trang_thai: 'chua_co' } } } });
    const r2 = (await get(`/api/n8n/hoc-vien/tom-tat?hv_id=${hv(t)}`).expect(200)).body.treo_gio;
    expect(r2).toMatchObject({ truong: 'Vị Thanh', link_hoc: 'https://ttdtvithanh.huelms.com', cho_chon_truong: false, co_cccd: true, trang_thai_tk: 'chua_co' }); expect(JSON.stringify(r2)).not.toContain('079300000099');
    // trường của khóa ưu tiên trước trường trong hồ sơ
    const lop = await prisma.class.create({ data: { name: 'Khóa Tây Đô', licenseClass: 'B', status: 'Đang mở', startDate: dateToDb(today), capacity: 30, data: { khoa: { truongId: 3 } } } }), lop0 = (await prisma.student.findUniqueOrThrow({ where: { id: t }, select: { classId: true } })).classId;
    await prisma.student.update({ where: { id: t }, data: { classId: lop.id } });
    expect((await get(`/api/n8n/hoc-vien/tom-tat?hv_id=${hv(t)}`).expect(200)).body.treo_gio).toMatchObject({ truong: 'Tây Đô', link_hoc: 'https://shlxcgdbtaydo.huelms.com', cho_chon_truong: false });
    await prisma.student.update({ where: { id: t }, data: { cccd: null, data: dt0, classId: lop0 } });
    // link-thuc-hanh: message chỉ còn lý do, tiến độ tách sang tien_do
    const l = await link(t, 'dat');
    expect(l).toMatchObject({ state: 'closed', message: 'Để đăng ký DAT cần: học xong lý thuyết; hoàn thành học lý thuyết online (treo giờ) đủ 120 giờ.' });
    expect(l.message).not.toMatch(/Tiến độ/); expect(typeof l.tien_do).toBe('string');
  });

  it('API A: ngày hỏi nằm sau khoảng mời vẫn gợi ý được ngày còn trống trong khoảng', async () => {
    const w = (await prisma.student.create({ data: { fullName: 'HV Gợi Ý Ngày', status: 'Đang học', licenseClass: 'B', phone: '0955777062', curriculumSnapshot: { rows: [row('duong_truong', 40, 'gio')] } as any, data: { theory: { startDate: addDays(nowVN().date, -40), endDate: addDays(nowVN().date, -3) } } } })).id;
    await admin.put('/api/practice/config').send({ tuanDat: { bat: true, soBuoi: 1, ngayMoi: [5], hienThi: 'tuan_sau', moiNgay1: true } }).expect(200);
    try {
      const { weekStart } = await import('../src/common/week-booking');
      const ws = addDays(weekStart(nowVN().date), 7);
      const a = (await get(`/api/n8n/lich-hoc/buoi-trong?hv_id=${hv(w)}&loai=dat&tu_ngay=${addDays(ws, 21)}&den_ngay=${addDays(ws, 22)}`).expect(200)).body;
      expect(a).toMatchObject({ duoc_chon: false, ma_ly_do: 'ngoai_khoang', buoi_trong: [] });
      expect(a.ngay_gan_nhat_con_trong.length).toBeGreaterThan(0);
      for (const d of a.ngay_gan_nhat_con_trong) expect(d >= a.tuan_tu && d <= a.tuan_den).toBe(true);
    } finally { await admin.put('/api/practice/config').send({ tuanDat: { bat: false } }).expect(200); }
  });

  it('hủy buổi "không báo học viên": học viên không nhận thông báo, thầy vẫn nhận; hủy thường vẫn báo', async () => {
    const s = (await prisma.student.create({ data: { fullName: 'HV Hủy Im Lặng', status: 'Đang học', licenseClass: 'B', phone: '0955777063' } })).id;
    const mkS = (d: number) => prisma.session.create({ data: { type: 'Thực hành', category: 'duong_truong', date: dateToDb(addDays(nowVN().date, d)), startTime: '08:00', endTime: '09:00', teacherId: ids.gv, vehicleId: ids.xe, studentId: s } });
    const a = await mkS(8), b = await mkS(9);
    const hvN = () => prisma.notification.count({ where: { recipientRole: 'hoc_vien', recipientId: s } }), gvN = () => prisma.notification.count({ where: { recipientRole: 'giao_vien', recipientId: ids.gv } });
    const g0 = await gvN();
    await admin.delete(`/api/sessions/${a.id}?khong_bao=1`).expect(200);
    expect(await hvN()).toBe(0); expect(await gvN()).toBeGreaterThan(g0);
    expect(await prisma.session.count({ where: { id: a.id } })).toBe(0);
    await admin.delete(`/api/sessions/${b.id}`).expect(200);
    expect(await hvN()).toBeGreaterThan(0);
  });

  it('trang chọn lịch: khung OA khi học viên chưa gắn Zalo, ẩn khi đã gắn hoặc CMS để trống; số buổi còn theo từng tuần', async () => {
    const mkSt = async (phone: string) => (await prisma.student.create({ data: { fullName: 'HV Khung OA', status: 'Đang học', licenseClass: 'B', phone, curriculumSnapshot: { rows: [row('duong_truong', 40, 'gio')] } as any, data: { theory: { startDate: addDays(nowVN().date, -40), endDate: addDays(nowVN().date, -3) } } } })).id;
    const x = await mkSt('0955777064'), y = await mkSt('0955777065');
    await prisma.zaloContact.create({ data: { userId: '4203173465690420065', studentId: y, following: true } });
    const info = async (id: number) => (await n8n().get(`/api/san-tho-public/${(await link(id, 'dat')).t}?cat=duong_truong`).expect(200)).body;
    await admin.post('/api/notify-settings').send({ contact_zalo_oa: 'https://zalo.me/3330060893425270376' });
    expect((await info(x)).zalo_oa).toBe('https://zalo.me/3330060893425270376');
    expect((await info(y)).zalo_oa).toBeNull();
    expect([(await info(x)).zalo_oa_ve, (await info(y)).zalo_oa_ve]).toEqual(Array(2).fill('https://zalo.me/3330060893425270376'));   // đăng ký xong quay về OA: cả học viên đã quan tâm
    // hồ sơ thử (link gắn trong mẫu ZBS gửi Zalo duyệt) và link mẫu ?t=demo: không thẻ OA, không tự chuyển
    const truoc = (await prisma.student.findUniqueOrThrow({ where: { id: x } })).data as any;
    await prisma.student.update({ where: { id: x }, data: { data: { ...truoc, hoSoThu: true } } });
    expect(await info(x)).toMatchObject({ state: 'open', zalo_oa: null, zalo_oa_ve: null });
    await prisma.student.update({ where: { id: x }, data: { data: truoc } });
    for (const cat of ['san_tho', 'sa_hinh', 'duong_truong']) { const m = (await n8n().get(`/api/san-tho-public/demo?cat=${cat}`).expect(200)).body; expect(m.state).toBe('open'); expect(m.zalo_oa ?? null).toBeNull(); expect(m.zalo_oa_ve ?? null).toBeNull(); }
    await admin.put('/api/practice/config').send({ tuanDat: { bat: true, soBuoi: 1, ngayMoi: [5], hienThi: 'tuan_sau', moiNgay1: true } }).expect(200);
    try {
      const i = await info(x);
      expect(Object.values(i.tuan.con)).toEqual([1]);
      expect(Object.keys(i.tuan.con)[0]).toBe(i.tuan.tu);
    } finally { await admin.put('/api/practice/config').send({ tuanDat: { bat: false } }).expect(200); }
    await admin.post('/api/notify-settings').send({ contact_zalo_oa: '' });
    expect((await info(x)).zalo_oa).toBeNull(); expect((await info(x)).zalo_oa_ve).toBeNull();
    await admin.post('/api/notify-settings').send({ contact_zalo_oa: 'https://zalo.me/123' });
    expect((await info(x)).zalo_oa).toBe('https://zalo.me/123');
    await admin.post('/api/notify-settings').send({ contact_zalo_oa: 'https://lua-dao.example/zalo' });
    expect((await info(x)).zalo_oa).toBeNull();
  });
});

describe('Môi trường thử → Mở DAT để thử', () => {
  const row = (loai: string, so_luong: number, don_vi: string, extra: Record<string, any> = {}) => ({ id: loai, ten: loai, loai, so_luong, don_vi, bat_buoc: true, ...extra });
  it('bỏ điều kiện mở DAT cho riêng hồ sơ thử; chỉ nhận hồ sơ trong danh sách thử; xóa mã là khóa lại', async () => {
    const today = nowVN().date;
    const mkSt = async (phone: string) => (await prisma.student.create({ data: { fullName: 'HV Mở DAT Thử', status: 'Đang học', licenseClass: 'B', phone,
      curriculumSnapshot: { rows: [row('ly_thuyet', 6, 'buoi'), row('ly_thuyet_online', 120, 'gio'), row('san_tho', 4, 'buoi', { toi_da: 6, bat_buoc: false }), row('duong_truong', 40, 'gio')] } as any,
      data: { theory: { mode: 'online', startDate: addDays(today, -3), endDate: addDays(today, 20) } } } })).id;
    const s = await mkSt('0955777071'), other = await mkSt('0955777072');
    await prisma.session.create({ data: { type: 'Thực hành', category: 'san_tho', date: dateToDb(addDays(today, 6)), startTime: '07:30', endTime: '09:00', teacherId: ids.gv, vehicleId: ids.xe, studentId: s } });
    const A = (id: number) => get(`/api/n8n/lich-hoc/buoi-trong?hv_id=${hv(id)}&loai=dat&tu_ngay=${addDays(today, 2)}&den_ngay=${addDays(today, 5)}`).expect(200);
    expect((await link(s, 'dat')).state).toBe('closed');
    expect((await A(s)).body.duoc_chon).toBe(false);
    // mã không nằm trong danh sách hồ sơ thử → từ chối
    expect((await admin.put('/api/test-env').send({ enabled: false, hoSo: hv(other), moDat: hv(s) }).expect(400)).body.message).toMatch(/Chưa có: /);
    // môi trường thử TẮT vẫn áp cho hồ sơ trong ô; hồ sơ khác không bị ảnh hưởng
    expect((await admin.put('/api/test-env').send({ enabled: false, hoSo: hv(s), moDat: hv(s) }).expect(200)).body).toMatchObject({ moDat: hv(s) });
    expect((await link(s, 'dat')).state).toBe('open');
    const a = (await A(s)).body; expect(a.duoc_chon).toBe(true); expect(a.buoi_trong.length).toBeGreaterThan(0);
    expect((await link(other, 'dat')).state).toBe('closed');
    expect((await link(s, 'san_tho')).state).toBe('closed');   // chỉ DAT được mở
    // trả lại như cũ
    await admin.put('/api/test-env').send({ enabled: false, hoSo: '', moDat: '' }).expect(200);
    expect((await link(s, 'dat')).state).toBe('closed');
  });
});
