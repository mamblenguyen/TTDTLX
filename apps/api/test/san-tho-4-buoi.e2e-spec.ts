import { TEST_DB } from './test-db'; // phải import đầu tiên: đổi DATABASE_URL sang database _test
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.config';
import { hashPassword } from '../src/auth/auth.service';
import { addDays, dateToDb, nowVN } from '../src/common/time';

/** 02/01/2027: sân thô 4 buổi bắt buộc, học thêm tới 6 hoặc chuyển DAT; sa hình, cảm ứng nhân viên báo tay. */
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
const setRules = (b: Record<string, any>) => admin.put('/api/n8n-rules').send(b).expect(200);
const row = (loai: string, so_luong: number, don_vi: string) => ({ id: loai, ten: loai, loai, so_luong, don_vi, bat_buoc: true });

beforeAll(async () => {
  process.env.WEB_ORIGIN = 'http://localhost:3000'; process.env.N8N_XAC_NHAN_RETRY_MS = '50'; process.env.N8N_HOOK_TIMEOUT_MS = '2000';
  await truncateAll();
  // khóa và hồ sơ theo quy tắc cũ: API khởi động tự đổi sang 4 buổi bắt buộc, sa hình không bắt buộc
  ids.khoaCu = (await prisma.course.create({ data: { title: 'B cũ', licenseClass: 'B', curriculum: [{ ...row('san_tho', 4, 'buoi'), toi_da: 6, bat_buoc: false }, row('sa_hinh', 4, 'buoi'), row('duong_truong', 24, 'gio')] as any } })).id;
  ids.hvCu = (await prisma.student.create({ data: { fullName: 'HV Cũ', status: 'Đang học', licenseClass: 'B', curriculumSnapshot: { rows: [{ ...row('san_tho', 4, 'buoi'), toi_da: 6, bat_buoc: false }, row('sa_hinh', 4, 'buoi')] } as any } })).id;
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
afterAll(async () => { await app?.close(); await prisma.$disconnect(); });

const mkHv = async (name: string, phone: string, extra: Record<string, any> = {}) => (await prisma.student.create({ data: { fullName: name, status: 'Đang học', licenseClass: 'B', phone, ...extra } })).id;


const HOM_NAY = nowVN().date, CT = { rows: [row('ly_thuyet_online', 120, 'gio'), { ...row('san_tho', 4, 'buoi'), toi_da: 6 }, { ...row('sa_hinh', 4, 'buoi'), bat_buoc: false }, { ...row('duong_truong', 810, 'km'), gio_kem: 24 }, row('ban_dem', 4, 'gio'), row('cam_ung', 2, 'gio')] };
const LT = { mode: 'online', startDate: addDays(HOM_NAY, -60), endDate: addDays(HOM_NAY, -25) };
let sdt = 0;
const mk = (name: string, data: Record<string, any> = {}, extra: Record<string, any> = {}) => mkHv(name, `09557700${String(++sdt).padStart(2, '0')}`, { curriculumSnapshot: CT as any, data: { theory: LT, treoGio: { trang_thai: 'da_xong', at: '2026-12-01' }, ...data }, ...extra });
const buoi = async (id: number, cat: string, ngay: string) => (await prisma.session.create({ data: { type: 'Thực hành', category: cat, date: dateToDb(ngay), startTime: '07:00', endTime: '08:30', teacherId: ids.gv, vehicleId: ids.xe, studentId: id } })).id;
const sanTho = async (id: number, n: number, tu = -20) => { for (let i = 0; i < n; i++) await buoi(id, 'san_tho', addDays(HOM_NAY, tu + i)); };
const gui = (v: any) => post('/api/n8n/da-gui', { request_id: rid(), ma_viec: v.ma_viec, hv_id: v.hv_id, kenh: 'oa', ok: true });
const baoTay = async (id: number, status = 'pending') => (await prisma.zaloTask.findMany({ where: { studentId: id, status } })).flatMap((t) => t.items as any[]).filter((x) => x.type === 'bao_tay').map((x) => x.ly_do as string);
const maT = (link: string) => new URL(link).searchParams.get('t')!;
const LINK_ST = /dang-ky-san-tho\?t=/, LINK_DAT = /dang-ky-dat\?t=/, CAU = 'Anh/chị đã chuyển sang học DAT, không chọn thêm buổi sân thô được. Cần học thêm sân thô, anh/chị liên hệ trung tâm.';

describe('chuyển dữ liệu cũ', () => {
  it('khóa và hồ sơ cũ: sân thô 4 buổi bắt buộc, tối đa 6; sa hình không bắt buộc; mục khác giữ nguyên; chỉ chạy một lần', async () => {
    const r = (x: any[], k: string) => x.find((y) => y.loai === k), kh = (await prisma.course.findUniqueOrThrow({ where: { id: ids.khoaCu } })).curriculum as any[], hs = ((await prisma.student.findUniqueOrThrow({ where: { id: ids.hvCu } })).curriculumSnapshot as any).rows;
    for (const x of [kh, hs]) { expect(r(x, 'san_tho')).toMatchObject({ so_luong: 4, toi_da: 6, bat_buoc: true }); expect(r(x, 'sa_hinh').bat_buoc).toBe(false); }
    expect(r(kh, 'duong_truong')).toMatchObject({ so_luong: 24, bat_buoc: true });
  });
});

describe('tin "học thêm sân thô hoặc đăng ký DAT"', () => {
  let a = 0, v1: any;
  beforeAll(async () => { a = await mk('Bốn Buổi', { hoSoThu: true }); await sanTho(a, 3); });
  it('mới học 3 buổi: vẫn là tin mời sân thô, cần đủ 4', async () => {
    const j = mine(await jobs(), a); expect(j).toHaveLength(1); expect(j[0]).toMatchObject({ loai: 'moi_san_tho', du_lieu: { da_hoc: 3, can: 4, toi_thieu: 4, toi_da: 6 } });
    const t = (await get(`/api/n8n/hoc-vien/tom-tat?hv_id=${hv(a)}`)).body; if (t.tien_do) expect(t.tien_do.san_tho).toMatchObject({ da_hoc: 3, toi_thieu: 4, toi_da: 6, xong: false, da_chuyen_dat: false });
  });
  it('câu tiến độ ghi "Bắt buộc 4, tối đa 6", không ghi "Cần 6 buổi"; lý do trả cho n8n không kèm tiến độ', async () => {
    const t = maT((await admin.get(`/api/san-tho-link/${a}?cat=san_tho`).expect(200)).body.url), w = (await n8n().get(`/api/san-tho-public/${t}?cat=san_tho`).expect(200)).body;
    expect(w.note).toContain('Bắt buộc 4 buổi, học được tối đa 6 buổi'); expect(w.note).not.toContain('Cần 6');
    const moi = await mk('Chưa Học Lý Thuyết', { theory: { mode: 'online', startDate: addDays(HOM_NAY, 2), endDate: addDays(HOM_NAY, 40) } }), ngay = addDays(HOM_NAY, 3);
    const r = (await get(`/api/n8n/lich-hoc/buoi-trong?hv_id=${hv(moi)}&loai=san_tho&tu_ngay=${ngay}`).expect(200)).body;
    expect(r.duoc_chon).toBe(false); expect(r.ly_do_khong).toMatch(/lý thuyết/); expect(r.ly_do_khong).not.toMatch(/Tiến độ|Cần 6/);
    await prisma.student.delete({ where: { id: moi } });
  });
  it('đủ 4 buổi, chưa xác nhận 120 giờ: gửi ngay một tin, chỉ có link sân thô và lý do', async () => {
    await buoi(a, 'san_tho', addDays(HOM_NAY, -2));
    const j = mine(await jobs(), a); expect(j).toHaveLength(1); v1 = j[0];
    expect(v1).toMatchObject({ ma_viec: `moi_san_tho_hoac_dat:${hv(a)}:4-0-1`, loai: 'moi_san_tho_hoac_dat', lan: 1, kenh_gui: 'oa_zbs', du_lieu: { da_hoc_san_tho: 4, buoi_tiep: 5, toi_thieu_san_tho: 4, toi_da_san_tho: 6, link_dat: '', ly_do_chua_dat: 'Chờ trung tâm xác nhận đủ 120 giờ', km_can: 810, gio_can: 24, gio_dem_can: 4 } });
    expect(v1.du_lieu.link_san_tho).toMatch(LINK_ST); expect(v1.du_lieu.han_link).toMatch(/^\d{4}-\d{2}-\d{2}$/); expect(v1.du_lieu.link_chon_tiep).toMatch(/\/admin\/chon-tiep\?t=/);
    await gui(v1).expect(200); expect(mine(await jobs(), a)).toHaveLength(0);   // vừa gửi: không có tin mời nào khác chen vào
  });
  it('nhân viên xác nhận 120 giờ: gửi lại ngay với đủ hai link; nhắc lại sau 3 ngày', async () => {
    await prisma.student.update({ where: { id: a }, data: { onlineHours: 120 } });
    const j = mine(await jobs(), a); expect(j).toHaveLength(1); expect(j[0]).toMatchObject({ ma_viec: `moi_san_tho_hoac_dat:${hv(a)}:4-1-1`, du_lieu: { ly_do_chua_dat: '' } });
    expect(j[0].du_lieu.link_san_tho).toMatch(LINK_ST); expect(j[0].du_lieu.link_dat).toMatch(LINK_DAT);
    await gui(j[0]).expect(200); expect(mine(await jobs(), a)).toHaveLength(0);
    const lui = (n: number) => prisma.n8nJob.updateMany({ where: { jobCode: j[0].ma_viec }, data: { sentAt: new Date(Date.now() - n * 86400e3) } });
    await lui(2); expect(mine(await jobs(), a)).toHaveLength(0);
    await lui(3); expect(mine(await jobs(), a).map((x) => x.ma_viec)).toEqual([`moi_san_tho_hoac_dat:${hv(a)}:4-1-2`]);
    // gửi tổng cộng 3 lần mà chưa chọn thì dừng; sang tình trạng mới (học xong buổi 5) vẫn mời lại
    for (const [lan, n] of [[2, 9], [3, 6]]) await prisma.n8nJob.create({ data: { studentId: a, kind: 'moi_san_tho_hoac_dat', jobCode: `moi_san_tho_hoac_dat:${hv(a)}:4-1-${lan}`, channel: 'oa', ok: true, error: '', sentAt: new Date(Date.now() - n * 86400e3) } });
    await lui(12); expect(mine(await jobs(), a)).toHaveLength(0);
  });
  it('trang "Chọn tiếp": hai lựa chọn mở; trang mẫu chỉ có dữ liệu giả', async () => {
    const c = (await n8n().get(`/api/san-tho-public/${maT(v1.du_lieu.link_chon_tiep)}/chon-tiep`).expect(200)).body;
    expect(c).toMatchObject({ name: 'Bốn Buổi', da_hoc: 4, toi_thieu: 4, toi_da: 6, san_tho: { mo: true, nhan: 'Chọn lịch sân thô buổi 5' }, dat: { mo: true, nhan: 'Đăng ký học DAT' } });
    const d = (await n8n().get('/api/san-tho-public/demo/chon-tiep').expect(200)).body; expect(d).toMatchObject({ mau: true, name: 'Học viên Mẫu' }); expect(d.san_tho.duong_dan).toMatch(/t=demo$/);
  });
  it('đã có buổi sân thô sắp học thì chưa mời; học xong buổi 5 thì mời lại; đủ 6 buổi chỉ còn mời DAT', async () => {
    const s = await buoi(a, 'san_tho', addDays(HOM_NAY, 3)); expect(mine(await jobs(), a)).toHaveLength(0);
    await prisma.session.update({ where: { id: s }, data: { date: dateToDb(addDays(HOM_NAY, -1)) } });
    expect(mine(await jobs(), a).map((x) => x.ma_viec)).toEqual([`moi_san_tho_hoac_dat:${hv(a)}:5-1-1`]);
    await buoi(a, 'san_tho', addDays(HOM_NAY, -30));
    const j = mine(await jobs(), a); expect(j).toHaveLength(1); expect(j[0].loai).toBe('moi_dat'); expect(j[0].du_lieu.link).toMatch(LINK_DAT);
  });
  it('có buổi DAT đầu tiên (nhân viên xếp): khóa link sân thô đúng câu, giữ buổi sân thô đã có; hủy buổi DAT thì mở lại', async () => {
    const b = await mk('Chuyển Dat', { hoSoThu: true }, { onlineHours: 120 }); await sanTho(b, 4); const giu = await buoi(b, 'san_tho', addDays(HOM_NAY, 4)), dat = await buoi(b, 'duong_truong', addDays(HOM_NAY, 6));
    const l = (await get(`/api/n8n/link-thuc-hanh?hv_id=${hv(b)}&cat=san_tho`).expect(200)).body; expect(l).toMatchObject({ state: 'closed', message: CAU, da_chuyen_dat: true });
    const info = (await n8n().get(`/api/san-tho-public/${maT(l.url)}?cat=san_tho`).expect(200)).body; expect(info.state).toBe('closed'); expect(info.message).toContain(CAU);
    expect(await prisma.session.findUnique({ where: { id: giu } })).not.toBeNull();
    const c = (await n8n().get(`/api/san-tho-public/${maT(l.url)}/chon-tiep`).expect(200)).body; expect(c.san_tho).toMatchObject({ mo: false, ly_do: CAU }); expect(c.dat.mo).toBe(true);
    const j = mine(await jobs(), b); expect(j.map((x) => x.loai)).not.toContain('moi_san_tho'); expect(j.map((x) => x.loai)).not.toContain('moi_san_tho_hoac_dat');
    await prisma.session.delete({ where: { id: dat } }); expect((await get(`/api/n8n/link-thuc-hanh?hv_id=${hv(b)}&cat=san_tho`).expect(200)).body.state).toBe('open');
  });
  it('công tắc đang tắt: học viên thật đủ 120 giờ chỉ được mời DAT, chưa đủ thì vẫn mời sân thô tới 6; bật lên thì nhận tin mới', async () => {
    const du = await mk('Thật Đủ Giờ', {}, { onlineHours: 120 }), chua = await mk('Thật Chưa Đủ'); await sanTho(du, 4); await sanTho(chua, 4);
    expect((await admin.get('/api/n8n-rules').expect(200)).body.loaiBat.moi_san_tho_hoac_dat).toBe(false);
    let b = await jobs(); expect(mine(b, du).map((x) => x.loai)).toEqual(['moi_dat']); expect(mine(b, chua)).toHaveLength(1); expect(mine(b, chua)[0]).toMatchObject({ loai: 'moi_san_tho', du_lieu: { da_hoc: 4, can: 6 } });
    await setBat({ moi_san_tho_hoac_dat: true }); b = await jobs(); expect([...mine(b, du), ...mine(b, chua)].map((x) => x.loai)).toEqual(['moi_san_tho_hoac_dat', 'moi_san_tho_hoac_dat']);
    await setBat({ moi_san_tho_hoac_dat: false });
  });
});

describe('miễn sân thô', () => {
  it('nhân viên miễn: coi như đủ, mở DAT khi đủ 120 giờ, không mời sân thô; bỏ miễn thì như cũ; học viên không tự miễn được', async () => {
    const m = await mk('Được Miễn', {}, { onlineHours: 120 }); expect((await get(`/api/n8n/link-thuc-hanh?hv_id=${hv(m)}&cat=dat`).expect(200)).body.message).toBe('Cần học đủ 4 buổi sân thô (đã học 0 buổi) trước khi đăng ký DAT.');
    await admin.post(`/api/practice/san-tho/${m}`).send({ want: 'no' }).expect(201); expect((await admin.get(`/api/practice/san-tho/${m}`).expect(200)).body).toMatchObject({ co: true, mien: true, du: false });
    expect(mine(await jobs(), m).map((x) => x.loai)).toEqual(['moi_dat']);
    await admin.post(`/api/practice/san-tho/${m}`).send({ want: '' }).expect(201); expect(mine(await jobs(), m).map((x) => x.loai)).toEqual(['moi_san_tho']);
    await prisma.account.create({ data: { username: 'hvmien', passwordHash: hashPassword(PW), role: 'hoc_vien', entityId: m } });
    const h = request.agent(app.getHttpServer()); await h.post('/api/auth/login').send({ username: 'hvmien', password: PW }).expect(200);
    await h.post('/api/practice-me/san-tho').send({ want: 'no' }).expect(403);
  });
});

describe('việc nhân viên tự báo', () => {
  it('đủ 4 buổi: "Có thể mời học sa hình" một lần, không vào tin n8n gửi; xếp sa hình thì tự gỡ', async () => {
    const s = await mk('Mời Sa Hình'); await sanTho(s, 4); await get('/api/n8n/viec-can-nhan?ngay=' + addDays(HOM_NAY, 1)).expect(200); expect(await baoTay(s)).toEqual([]);   // xem ngày khác: không ghi
    const b = await jobs(); await jobs(); expect(await baoTay(s)).toEqual(['Có thể mời học sa hình']); expect(mine(b, s, 'thong_bao')).toHaveLength(0); expect(b.viec.some((x) => x.loai === 'moi_sa_hinh')).toBe(false);
    const ds = (await admin.get('/api/zalo-tasks').expect(200)).body.items.find((x: any) => x.studentId === s);
    expect(ds).toMatchObject({ reasonLabel: 'Nhân viên chủ động báo', overdue: false, tuDong: { state: 'can_gui_tay', nhan: 'Có thể mời học sa hình' } }); expect(ds.text).toMatch(/đủ 4 buổi sân thô.*sa hình/s);
    await buoi(s, 'sa_hinh', addDays(HOM_NAY, 5)); await jobs(); expect(await baoTay(s)).toEqual([]); expect(await baoTay(s, 'skipped')).toEqual(['Có thể mời học sa hình']);
    const ba = await mk('Mới Ba Buổi'); await sanTho(ba, 3); await jobs(); expect(await baoTay(ba)).toEqual([]);
  });
  it('mời hai tuần liền chưa chọn: "Chưa chọn lịch" một lần; học viên chọn buổi thì tự gỡ', async () => {
    const k = await mk('Chưa Chọn'), moi = (n: number, lan: number) => prisma.n8nJob.create({ data: { studentId: k, kind: 'moi_san_tho', jobCode: `moi_san_tho:${hv(k)}:${lan}`, channel: 'oa', ok: true, error: '', sentAt: new Date(Date.now() - n * 86400e3) } });
    await moi(13, 1); await moi(6, 2); await jobs(); expect(await baoTay(k)).toEqual([]);
    await prisma.n8nJob.updateMany({ where: { studentId: k, jobCode: { endsWith: ':1' } }, data: { sentAt: new Date(Date.now() - 14 * 86400e3) } });
    await jobs(); await jobs(); expect(await baoTay(k)).toEqual(['Chưa chọn lịch']);
    await new Promise((r) => setTimeout(r, 1100)); await buoi(k, 'san_tho', addDays(HOM_NAY, 4)); await jobs(); expect(await baoTay(k)).toEqual([]);
  });
});
