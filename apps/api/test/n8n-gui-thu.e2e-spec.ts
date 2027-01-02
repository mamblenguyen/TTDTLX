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
const got: any[] = []; let server: http.Server, port = 0, status = 200;
const reply = { ok: true, da_gui: false, kenh: 'oa', loi: '', tin: [{ den: 'hoc_vien', text: 'Tin thử', nut: ['Nút A'] }] };

beforeAll(async () => {
  process.env.WEB_ORIGIN = 'http://localhost:3000';
  server = http.createServer((req, res) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { got.push({ headers: req.headers, body: JSON.parse(b || '{}') }); res.statusCode = status; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(status === 200 ? reply : { ok: false, loi: 'thiếu trường' })); }); });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r)); port = (server.address() as any).port;
  await truncateAll();
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = configureApp(mod.createNestApplication());
  await app.init(); await app.listen(0);
  const st = await prisma.staff.create({ data: { fullName: 'Quản trị cấp cao', role: 'admin', superAdmin: true } });
  await prisma.account.create({ data: { username: 'admin', passwordHash: hashPassword(PW), role: 'admin', entityId: st.id } });
  const st2 = await prisma.staff.create({ data: { fullName: 'Quản trị thường', role: 'admin', superAdmin: false } });
  await prisma.account.create({ data: { username: 'admin2', passwordHash: hashPassword(PW), role: 'admin', entityId: st2.id } });
  admin = request.agent(app.getHttpServer());
  await admin.post('/api/auth/login').send({ username: 'admin', password: PW }).expect(200);
  await admin.put('/api/n8n-hook/key').send({ key: KEY }).expect(200);
  ids.gv = (await prisma.staff.create({ data: { fullName: 'Thầy Dũng', role: 'giao_vien', teacherType: 'Cả hai', specialty: 'B' } })).id;
  ids.xe = (await prisma.vehicle.create({ data: { plateNumber: '65A-348.36', licenseClass: 'B' } })).id;
  ids.thu = (await prisma.student.create({ data: { fullName: 'HV Thử Tin', status: 'Đang học', licenseClass: 'B', phone: '0955990001', tuitionTotal: 15_000_000, data: { hoSoThu: true } } })).id;
  ids.that = (await prisma.student.create({ data: { fullName: 'HV Thật', status: 'Đang học', licenseClass: 'B', phone: '0955990002' } })).id;
  await prisma.zaloContact.create({ data: { userId: '636838079347192888', studentId: ids.thu, following: true } });
  ids.s = (await prisma.session.create({ data: { type: 'Thực hành', category: 'duong_truong', date: dateToDb(addDays(nowVN().date, 3)), startTime: '13:00', endTime: '17:00', studentId: ids.thu, teacherId: ids.gv, vehicleId: ids.xe, location: 'Văn phòng' } })).id;
});
afterAll(async () => { await app?.close(); server?.close(); await prisma.$disconnect(); });
const hv = (id: number) => id.toString(36);

describe('Trang "Thử tin Zalo"', () => {
  it('chỉ quản trị cấp cao; chỉ hồ sơ thử; hiện đủ 53 tình huống', async () => {
    const a2 = request.agent(app.getHttpServer()); await a2.post('/api/auth/login').send({ username: 'admin2', password: PW }).expect(200);
    await a2.get(`/api/n8n-gui-thu?hv_id=${hv(ids.thu)}`).expect(403);
    expect((await admin.get(`/api/n8n-gui-thu?hv_id=${hv(ids.that)}`).expect(400)).body.message).toContain('không phải hồ sơ thử');
    await admin.post('/api/n8n-gui-thu').send({ hv_id: hv(ids.that), ma: 'A01', xem_truoc: true }).expect(400);
    const c = (await admin.get(`/api/n8n-gui-thu?hv_id=${hv(ids.thu)}`).expect(200)).body;
    expect(c.tinh_huong).toHaveLength(53);
    const by = (n: string) => c.tinh_huong.filter((t: any) => t.nhom === n).length;
    expect([by('viec'), by('buoi_hoc'), by('xac_nhan'), by('nut'), by('tin')]).toEqual([25, 8, 4, 10, 6]);
    expect(c.hoc_vien).toMatchObject({ hv_id: hv(ids.thu), ho_ten: 'HV Thử Tin', da_gan_zalo: true, quan_tam_oa: true, ho_so_thu: true });
    expect(c.hoc_vien.buoi_sap_toi[0].ma_buoi).toBe(buoiCode('dat', hv(ids.thu), addDays(nowVN().date, 3), '13:00'));
    expect(c.webhook_da_nhap).toBe(false);
  });
  it('chưa nhập webhook: báo lỗi rõ ràng, không gọi ra ngoài', async () => {
    const r = (await admin.post('/api/n8n-gui-thu').send({ hv_id: hv(ids.thu), ma: 'A01', xem_truoc: true }).expect(201)).body;
    expect(r.ok).toBe(false); expect(r.loi).toContain('webhook'); expect(got).toHaveLength(0);
  });
  it('xem trước đủ 51 tình huống: đúng khóa, đúng nhóm, đúng khuôn; không đánh dấu đã gửi', async () => {
    await admin.put('/api/n8n-rules').send({ guiThuWebhook: `http://127.0.0.1:${port}/thu` }).expect(200);
    const list = (await admin.get(`/api/n8n-gui-thu?hv_id=${hv(ids.thu)}`).expect(200)).body.tinh_huong as any[];
    const maBuoi = buoiCode('dat', hv(ids.thu), addDays(nowVN().date, 3), '13:00');
    for (const t of list) {
      got.length = 0;
      const r = (await admin.post('/api/n8n-gui-thu').send({ hv_id: hv(ids.thu), ma: t.ma, xem_truoc: true, ma_buoi: maBuoi, ...(t.ma === 'E06' ? { tin: 'Câu thử' } : {}) }).expect(201)).body;
      expect([t.ma, r.ok, r.loi]).toEqual([t.ma, true, '']); expect(got).toHaveLength(1);
      const b = got[0].body; expect(got[0].headers['x-schedule-key']).toBe(KEY);
      expect(b).toMatchObject({ ma_tinh_huong: t.ma, hv_id: hv(ids.thu), nhom: t.nhom, xem_truoc: true, kenh_ep: '', zalo_id: '636838079347192888' });
      expect(b.request_id).toMatch(new RegExp(`^thu-${hv(ids.thu)}-${t.ma}-\\d+$`));
      if (t.nhom === 'viec') { expect(b.viec).toMatchObject({ hv_id: expect.any(String), ho_so_thu: true }); expect(typeof b.viec.kenh_gui).toBe('string'); expect(b.viec.ma_viec).toMatch(/^[a-z_]+:[0-9a-z]*:thu-a\d\d-[0-9a-z]{5}$/); expect(Object.keys(b).filter((k) => ['buoi_hoc', 'xac_nhan', 'nut', 'tin'].includes(k))).toEqual([]); }
      if (t.nhom === 'buoi_hoc') { expect(Array.isArray(b.buoi_hoc.buoi)).toBe(true); expect(b.buoi_hoc.kenh_gui).toBe('chi_oa'); }
      if (t.nhom === 'xac_nhan') expect(b.xac_nhan).toMatchObject({ loai: 'xac_nhan_lich', hv_id: hv(ids.thu) });
      if (t.nhom === 'nut') expect(b.nut).toMatch(/^#LH /);
      if (t.nhom === 'tin') expect(typeof b.tin).toBe('string');
      expect(r.phan_hoi.tin[0].text).toBe('Tin thử');
    }
    expect(await prisma.n8nJob.count()).toBe(0);
  });
  it('dữ liệu từng tình huống lấy từ hồ sơ thật', async () => {
    const send = async (ma: string, extra: any = {}) => { got.length = 0; await admin.post('/api/n8n-gui-thu').send({ hv_id: hv(ids.thu), ma, xem_truoc: true, ...extra }).expect(201); return got[0].body; };
    expect((await send('A01')).viec).toMatchObject({ loai: 'moi_ly_thuyet', lan: 1, kenh_gui: 'oa_zbs' }); expect((await send('A02')).viec.lan).toBe(3);
    expect((await send('A03')).viec.du_lieu.link).toMatch(/dang-ky-san-tho\?t=/);
    expect((await send('A06')).viec.du_lieu.link).toMatch(/dang-ky-dat\?t=/);
    expect((await send('A08')).viec.du_lieu).toMatchObject({ hoi_lai: true, tra_loi_truoc: 'chua_co' });
    // tin gửi thử hỏi tài khoản treo giờ dùng link theo trường đào tạo như việc thật (API 1)
    expect((await send('A07')).viec.du_lieu).toMatchObject({ truong: '' });
    const d0 = (await prisma.student.findUniqueOrThrow({ where: { id: ids.thu }, select: { data: true } })).data as any;
    await prisma.student.update({ where: { id: ids.thu }, data: { data: { ...d0, truong_id: 2 } } });
    expect((await send('A07')).viec.du_lieu).toMatchObject({ link: 'https://ttdtvithanh.huelms.com', link_khac: '', truong: 'Vị Thanh' });
    const lop = await prisma.class.create({ data: { name: 'Khóa Tây Đô', licenseClass: 'B', status: 'Đang mở', startDate: dateToDb(nowVN().date), capacity: 30, data: { khoa: { truongId: 3 } } } }), lop0 = (await prisma.student.findUniqueOrThrow({ where: { id: ids.thu }, select: { classId: true } })).classId;
    await prisma.student.update({ where: { id: ids.thu }, data: { classId: lop.id } });
    expect((await send('A08')).viec.du_lieu).toMatchObject({ link: 'https://shlxcgdbtaydo.huelms.com', link_khac: '', truong: 'Tây Đô' });   // trường của khóa ưu tiên
    await prisma.student.update({ where: { id: ids.thu }, data: { data: d0, classId: lop0 } });
    expect((await send('A10')).viec.du_lieu.hoc_san_tho).toBe(false);
    const a11 = (await send('A11')).viec; expect(a11.loai).toBe('thong_bao'); expect(a11.du_lieu.cac_tin[0].tieu_de).toBe('Nhắc tiến độ học'); expect(a11.kenh_gui).toBe('chi_oa');
    expect((await send('A13')).viec.du_lieu.cac_tin[0].ma_buoi).toBe(buoiCode('dat', hv(ids.thu), addDays(nowVN().date, 3), '13:00'));
    expect((await send('A14')).viec.du_lieu.cac_tin[0].noi_dung).toContain('15.000.000');
    expect((await send('A20')).viec.du_lieu).toMatchObject({ ket_qua: 'khong_dat', noi_dung_rot: ['Sa hình'] });
    expect((await send('A22')).viec.doi_tuong).toBe('nhom'); expect((await send('A23')).viec).toMatchObject({ doi_tuong: 'nhom', loai: 'canh_bao_tien_do', kenh_gui: '' });
    const b06 = (await send('B06')).buoi_hoc.buoi[0]; expect(b06).toMatchObject({ loai: 'dat', giao_vien: 'Thầy Dũng', xe: '65A-348.36', bat_dau: '13:00', buoi_mau: false });
    const b03 = (await send('B03')).buoi_hoc.buoi[0]; expect(b03).toMatchObject({ loai: 'san_tho', buoi_mau: true });
    expect((await send('B08')).buoi_hoc.buoi.map((x: any) => x.loai)).toEqual(['lt_online', 'dat']);
    expect((await send('C02')).xac_nhan).toMatchObject({ su_kien: 'doi', nguon: 'link', buoi_moi: { giao_vien: 'Thầy Dũng' }, buoi_cu: { loai: 'dat' } });
    expect((await send('C04')).xac_nhan).toMatchObject({ su_kien: 'huy', nguon: 'zalo' });
    expect((await send('D04')).nut).toBe(`#LH TK DACO ${hv(ids.thu)}`);
    expect((await send('D10')).nut).toMatch(/^#LH HUY dat-.*-20000101-0000 /);
    expect((await send('E06', { tin: 'Câu tự nhập' })).tin).toBe('Câu tự nhập');
    expect((await send('A03', { kenh_ep: 'nhom' })).kenh_ep).toBe('nhom');
  });
  it('gửi thử dòng đổi dữ liệu thật phải xác nhận; D08 phải chọn buổi; lỗi n8n hiện nguyên văn; nhật ký ghi đủ', async () => {
    expect((await admin.post('/api/n8n-gui-thu').send({ hv_id: hv(ids.thu), ma: 'D04', xem_truoc: false }).expect(400)).body.message).toContain('xác nhận');
    expect((await admin.post('/api/n8n-gui-thu').send({ hv_id: hv(ids.thu), ma: 'D08', xem_truoc: false, xac_nhan_doi_du_lieu: true }).expect(400)).body.message).toContain('Chọn một buổi');
    got.length = 0;
    const ok = (await admin.post('/api/n8n-gui-thu').send({ hv_id: hv(ids.thu), ma: 'D04', xem_truoc: false, xac_nhan_doi_du_lieu: true }).expect(201)).body; expect(ok.ok).toBe(true); expect(got[0].body.xem_truoc).toBe(false);
    status = 400;
    const bad = (await admin.post('/api/n8n-gui-thu').send({ hv_id: hv(ids.thu), ma: 'A01', xem_truoc: false }).expect(201)).body; expect(bad).toMatchObject({ ok: false, http: 400, loi: 'thiếu trường' });
    status = 200;
    const log = (await admin.get(`/api/n8n-gui-thu?hv_id=${hv(ids.thu)}`).expect(200)).body.nhat_ky;
    expect(log.length).toBe(20); expect(log[0].ket_qua).toContain('A01'); expect(log[0].ket_qua).toContain('lỗi'); expect(log[1].ket_qua).toContain('D04 ·');
    expect(await prisma.n8nJob.count()).toBe(0);
  });
});
