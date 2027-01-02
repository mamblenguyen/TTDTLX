import { TEST_DB } from './test-db'; // phải import đầu tiên: đổi DATABASE_URL sang database _test
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.config';
import { hashPassword } from '../src/auth/auth.service';
import { addDays, dateToDb, nowVN } from '../src/common/time';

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
  ids.course = (await prisma.course.create({ data: { title: 'B (test R)', licenseClass: 'B', curriculum: [
    { id: 'lt', ten: 'Lý thuyết', loai: 'ly_thuyet_online', so_luong: 120, don_vi: 'gio', bat_buoc: true },
    { id: 'st', ten: 'Sân thô', loai: 'san_tho', so_luong: 2, don_vi: 'buoi', bat_buoc: true },
    { id: 'dat', ten: 'DAT', loai: 'duong_truong', so_luong: 4, don_vi: 'gio', bat_buoc: true },
  ] as any } })).id;
  const mk = async (fullName: string, extra: Record<string, any> = {}) => (await prisma.student.create({ data: { fullName, status: 'Đang học', licenseClass: 'B', courseId: ids.course, ...extra } })).id;
  ids.chua = await mk('HV Chưa Có Lịch LT', { phone: '0955000001' });
  ids.xong = await mk('HV Xong Lý Thuyết', { phone: '0955000002', data: { theory: { endDate: addDays(nowVN().date, -3), startDate: addDays(nowVN().date, -40) } } });
  ids.bs = await mk('HV Chờ Bổ Sung', { phone: '0955000003', status: 'Chờ bổ sung' });
  ids.bang = await mk('HV Bằng Về', { phone: '0955000004', status: 'Đã thi đạt' });
  ids.bang2 = await mk('HV Bằng Về Hai', { phone: '0955000005', status: 'Đã thi đạt' });
});
afterAll(async () => { await app?.close(); await prisma.$disconnect(); });

const daGui = (body: any) => n8n().post('/api/n8n/da-gui').set('x-schedule-key', KEY).send(body);
let rq = 0; const rid = () => `req-bt-${Date.now()}-${++rq}`;

describe('B1: công tắc từng loại tin', () => {
  it('mặc định bật các loại cũ + nhac_buoi_hoc, hoi_tk_treo_gio, canh_bao_tien_do; API 1 trả loai_tat', async () => {
    const r = (await admin.get('/api/n8n-rules').expect(200)).body;
    expect(r.loaiBat).toMatchObject({ nhac_buoi_hoc: true, hoi_tk_treo_gio: true, canh_bao_tien_do: true, moi_ly_thuyet: true });
    expect(r.boQuaNgay).toBe(7);
    const b = (await get('/api/n8n/viec-can-nhan').expect(200)).body;
    expect(b.loai_tat).toEqual(expect.arrayContaining(['nhan_bang', 'bo_sung_ho_so']));
    expect(b.loai_tat).not.toContain('moi_ly_thuyet');
  });
  it('tắt nhac_buoi_hoc thì API 6 trả []; bật lại thì trả bình thường', async () => {
    const ngay = addDays(nowVN().date, 2);
    await setBat({ nhac_buoi_hoc: false });
    const off = (await get(`/api/n8n/buoi-hoc?ngay=${ngay}`).expect(200)).body; expect(off.buoi).toEqual([]);
    await setBat({ nhac_buoi_hoc: true });
    expect((await get(`/api/n8n/buoi-hoc?ngay=${ngay}`).expect(200)).body.buoi).toBeInstanceOf(Array);
  });
  it('bật lại một loại KHÔNG gửi bù: bằng báo về trước lúc bật không xuất hiện; bằng báo sau khi bật thì có', async () => {
    await admin.post(`/api/students/${ids.bang}/bang-ve`).send({ on: true }).expect(201);   // lúc này nhan_bang đang tắt
    await new Promise((r) => setTimeout(r, 30));
    await setBat({ nhan_bang: true });
    expect(mine(await jobs(), ids.bang, 'nhan_bang')).toHaveLength(0);
    await new Promise((r) => setTimeout(r, 30));
    await admin.post(`/api/students/${ids.bang2}/bang-ve`).send({ on: true }).expect(201);
    expect(mine(await jobs(), ids.bang2, 'nhan_bang')).toHaveLength(1);
    await setBat({ nhan_bang: false });
    expect((await get('/api/n8n/viec-can-nhan').expect(200)).body.loai_tat).toContain('nhan_bang');
  });
});

describe('B2: API 2 nhận trạng thái bo_qua', () => {
  it('bo_qua → việc không trả lại; ly_do sai → 400; việc đã gửi không bị đổi; hết hạn thì trả lại', async () => {
    await setBat({ bo_sung_ho_so: true });
    const j = mine(await jobs(), ids.bs, 'bo_sung_ho_so'); expect(j).toHaveLength(1);
    const code = j[0].ma_viec, hv = j[0].hv_id;
    expect((await daGui({ request_id: rid(), ma_viec: code, hv_id: hv, trang_thai: 'bo_qua', ly_do: 'khong_ro' }).expect(400)).body.code).toBe('du_lieu_sai');
    expect((await daGui({ request_id: rid(), ma_viec: code, hv_id: hv, trang_thai: 'khac' }).expect(400)).body.code).toBe('du_lieu_sai');
    const body = { request_id: rid(), ma_viec: code, hv_id: hv, trang_thai: 'bo_qua', ly_do: 'tat_trong_n8n' };
    expect((await daGui(body).expect(200)).body).toEqual({ ok: true });
    expect((await daGui(body).expect(200)).body).toEqual({ ok: true });   // gọi lại cùng request_id
    expect(mine(await jobs(), ids.bs, 'bo_sung_ho_so')).toHaveLength(0);
    // CMS: tình trạng hiển thị "bo_qua" kèm lý do
    const st = (await admin.get('/api/n8n-tinh-trang').expect(200)).body;
    const l = st.loai.find((x: any) => x.ma === 'bo_sung_ho_so');
    expect(l.dem.bo_qua).toBe(1); expect(l.ds.bo_qua[0]).toMatchObject({ ten: 'HV Chờ Bổ Sung', ghi_chu: 'Tắt trong n8n' });
    // hết 7 ngày thì việc được tạo lại
    await prisma.n8nJob.update({ where: { jobCode: code }, data: { sentAt: new Date(Date.now() - 8 * 86400e3) } });
    expect(mine(await jobs(), ids.bs, 'bo_sung_ho_so')).toHaveLength(1);
    await setBat({ bo_sung_ho_so: false });
  });
  it('đổi boQuaNgay ở CMS; báo đã gửi thành công rồi thì bo_qua không đè lại', async () => {
    expect((await admin.put('/api/n8n-rules').send({ boQuaNgay: 3 }).expect(200)).body.boQuaNgay).toBe(3);
    expect((await admin.put('/api/n8n-rules').send({ loaiBat: {} }).expect(200)).body.boQuaNgay).toBe(3);   // thiếu khóa thì giữ
    await admin.put('/api/n8n-rules').send({ boQuaNgay: 7 }).expect(200);
    const code = `nhan_bang:${ids.bang.toString(36)}:1`;
    await daGui({ request_id: rid(), ma_viec: code, hv_id: ids.bang.toString(36), kenh: 'zbs', ok: true }).expect(200);
    await daGui({ request_id: rid(), ma_viec: code, hv_id: ids.bang.toString(36), trang_thai: 'bo_qua', ly_do: 'tat_trong_n8n' }).expect(200);
    expect((await prisma.n8nJob.findUnique({ where: { jobCode: code } }))!.channel).toBe('zbs');
  });
});

describe('B3: tình trạng tin theo ngày (CMS)', () => {
  it('đếm theo trạng thái, ZBS tính phí, danh sách học viên; chỉ nhân viên văn phòng xem; ngày sai → 400', async () => {
    const st = (await admin.get('/api/n8n-tinh-trang').expect(200)).body;
    expect(st.ngay).toBe(nowVN().date); expect(st.tong_zbs).toBeGreaterThanOrEqual(1);
    const nb = st.loai.find((x: any) => x.ma === 'nhan_bang');
    expect(nb.dem.da_zbs).toBe(1); expect(nb.ds.da_zbs[0]).toMatchObject({ ten: 'HV Bằng Về' }); expect(nb.tat).toBe(true);
    await admin.get('/api/n8n-tinh-trang?ngay=xx').expect(400);
    await n8n().get('/api/n8n-tinh-trang').expect(401);
  });
});

describe('C1 + C3: loaiBat đủ mã, bo_qua chuyển sang việc kế tiếp', () => {
  it('GET /api/n8n-rules có đủ mã mới và KHÔNG trả mật khẩu; để trống khi lưu thì giữ mật khẩu cũ', async () => {
    const r = (await admin.get('/api/n8n-rules').expect(200)).body;
    expect(Object.keys(r.loaiBat)).toEqual(expect.arrayContaining(['hoi_tk_treo_gio', 'canh_bao_tien_do', 'buoi_ly_thuyet', 'buoi_san_tho']));
    expect(r.tkTreoGio.matKhau).toBe(''); expect(r.tkTreoGio.coMatKhau).toBe(true);
    await admin.put('/api/n8n-rules').send({ tkTreoGio: { enabled: false, link: 'https://hoc.example.vn/a', matKhau: 'Mk-moi-77', dangDung: 1 } }).expect(200);
    await admin.put('/api/n8n-rules').send({ tkTreoGio: { enabled: false, link: 'https://hoc.example.vn/a', matKhau: '', dangDung: 1 } }).expect(200);
    const ntk = JSON.parse(JSON.stringify((await admin.get('/api/n8n-rules').expect(200)).body));
    expect(JSON.stringify(ntk)).not.toContain('Mk-moi-77');
    const row = await prisma.dataVersion.findFirst({ where: { moduleName: 'option:n8n_tk_treo_gio' }, orderBy: { id: 'desc' } });
    expect((row!.snapshot as any).matKhau).toBe('Mk-moi-77');
  });
  it('bo_qua một việc: học viên nhận việc xếp kế tiếp (bổ sung hồ sơ → giấy khám); sa hình, cảm ứng không tự gửi; loại đang tắt thì không bị chọn', async () => {
    ids.course2 = (await prisma.course.create({ data: { title: 'B (sa hình + cảm ứng)', licenseClass: 'B', curriculum: [
      { id: 'sh', ten: 'Sa hình', loai: 'sa_hinh', so_luong: 2, don_vi: 'buoi', bat_buoc: true },
      { id: 'cu', ten: 'Cảm ứng', loai: 'cam_ung', so_luong: 2, don_vi: 'gio', bat_buoc: true },
    ] as any } })).id;
    ids.sh = (await prisma.student.create({ data: { fullName: 'HV Sa Hình Cảm Ứng', status: 'Đang học', licenseClass: 'B', courseId: ids.course2, phone: '0955000006', data: { theory: { endDate: addDays(nowVN().date, -3), startDate: addDays(nowVN().date, -40) }, gks_han: addDays(nowVN().date, 10) } } })).id;
    expect(mine(await jobs(), ids.sh, 'moi_sa_hinh')).toHaveLength(0);   // loại mới mặc định tắt
    await setBat({ moi_sa_hinh: true, moi_cam_ung: true }); expect(mine(await jobs(), ids.sh).filter((v) => v.doi_tuong === 'hoc_vien')).toHaveLength(0);   // nhân viên báo tay: bật cũng không tự gửi
    expect((await admin.get('/api/n8n-rules').expect(200)).body.loaiBat).toMatchObject({ moi_sa_hinh: false, moi_cam_ung: false });
    await setBat({ bo_sung_ho_so: true, kham_suc_khoe_het_han: true });
    const a = mine(await jobs(), ids.sh).filter((v) => v.doi_tuong === 'hoc_vien');
    expect(a).toHaveLength(1); expect(a[0].loai).toBe('bo_sung_ho_so');
    await daGui({ request_id: rid(), ma_viec: a[0].ma_viec, hv_id: a[0].hv_id, trang_thai: 'bo_qua', ly_do: 'khong_co_zalo' }).expect(200);
    const b = mine(await jobs(), ids.sh).filter((v) => v.doi_tuong === 'hoc_vien');
    expect(b).toHaveLength(1); expect(b[0].loai).toBe('kham_suc_khoe_het_han');
    await setBat({ kham_suc_khoe_het_han: false });
    expect(mine(await jobs(), ids.sh).filter((v) => v.doi_tuong === 'hoc_vien')).toHaveLength(0);   // bổ sung hồ sơ đang bị bỏ qua, giấy khám đang tắt
    await setBat({ bo_sung_ho_so: false });
  });
  it('K2: khóa nâng hạng (không sa hình) có cảm ứng → không tự mời cảm ứng; xong lý thuyết thì vào "Cần báo Zalo" cho nhân viên', async () => {
    const c = (await prisma.course.create({ data: { title: 'Nâng hạng B lên C (thử)', licenseClass: 'C', curriculum: [
      { id: 'dt-b', ten: 'DAT', loai: 'duong_truong', so_luong: 210, don_vi: 'km', bat_buoc: true, ap_dung_tu: ['B'] },
      { id: 'cu', ten: 'Cảm ứng', loai: 'cam_ung', so_luong: 2, don_vi: 'gio', bat_buoc: true },
    ] as any } })).id;
    const done = (await prisma.student.create({ data: { fullName: 'HV Nâng Hạng Xong LT', status: 'Đang học', licenseClass: 'C', currentLicense: 'B', courseId: c, phone: '0955000016', data: { theory: { endDate: addDays(nowVN().date, -3), startDate: addDays(nowVN().date, -40) } } } })).id;
    const dang = (await prisma.student.create({ data: { fullName: 'HV Nâng Hạng Đang LT', status: 'Đang học', licenseClass: 'C', currentLicense: 'B', courseId: c, phone: '0955000017', data: { theory: { endDate: addDays(nowVN().date, 20), startDate: addDays(nowVN().date, -5) } } } })).id;
    await setBat({ moi_cam_ung: true });
    await prisma.student.update({ where: { id: done }, data: { onlineHours: 120 } });
    const j = await jobs(); expect(j.viec.filter((v: any) => v.loai === 'moi_cam_ung')).toHaveLength(0);
    const nhan = async (id: number) => (await prisma.zaloTask.findMany({ where: { studentId: id } })).flatMap((t) => t.items as any[]).filter((x) => x.type === 'bao_tay').map((x) => x.ly_do);
    expect(await nhan(done)).toEqual(['Có thể mời học cảm ứng']); expect(await nhan(dang)).toEqual([]);
    await setBat({ moi_cam_ung: false });
  });
  it('D1–D5: công tắc "Sân thô cần điểm danh": tắt = buổi đã qua tự tính; bật = chỉ tính có mặt, báo nhóm buổi chưa điểm danh; có nhật ký; n8n-rules trả trạng thái', async () => {
    const c = (await prisma.course.create({ data: { title: 'B (sân thô 2 buổi)', licenseClass: 'B', curriculum: [{ id: 'st', ten: 'Sân thô', loai: 'san_tho', so_luong: 2, don_vi: 'buoi', bat_buoc: false }] as any } })).id;
    const sid = (await prisma.student.create({ data: { fullName: 'HV Điểm Danh Sân Thô', status: 'Đang học', licenseClass: 'B', courseId: c, phone: '0955000018', data: { theory: { endDate: addDays(nowVN().date, -3), startDate: addDays(nowVN().date, -40) } } } })).id;
    const gv = await prisma.staff.create({ data: { fullName: 'Thầy Sân Thô', role: 'giao_vien' } });
    const ss = await prisma.session.create({ data: { type: 'Thực hành', category: 'san_tho', date: new Date(addDays(nowVN().date, -2) + 'T00:00:00Z'), startTime: '08:00', endTime: '10:00', studentId: sid, teacherId: gv.id } });
    await prisma.sessionParticipant.create({ data: { sessionId: ss.id, studentId: sid, kind: 'participant' } });
    expect((await admin.get('/api/n8n-rules').expect(200)).body.sanThoCanDiemDanh).toBe(false);   // mặc định tắt = như trước
    expect((await link(sid, 'san_tho')).da_hoc).toBe(1);   // buổi đã qua, chưa điểm danh: vẫn tính
    await setBat({ san_tho_chua_diem_danh: true });
    expect((await jobs()).viec.filter((v: any) => v.loai === 'san_tho_chua_diem_danh')).toHaveLength(0);   // tắt công tắc: không báo
    await admin.put('/api/practice/config').send({ sanThoCanDiemDanh: true }).expect(200);
    expect((await admin.get('/api/n8n-rules').expect(200)).body.sanThoCanDiemDanh).toBe(true);
    expect(await prisma.auditLog.count({ where: { entityTitle: { contains: 'Bật "Sân thô cần điểm danh"' } } })).toBe(1);
    expect((await link(sid, 'san_tho')).da_hoc).toBe(0);   // bật: chưa điểm danh thì chưa tính
    const j = (await jobs()).viec.filter((v: any) => v.loai === 'san_tho_chua_diem_danh');
    expect(j).toHaveLength(1); expect(j[0]).toMatchObject({ doi_tuong: 'nhom', hv_id: '', du_lieu: { so_buoi: 1 } });
    expect(j[0].du_lieu.tin_nhan).toContain('HV Điểm Danh Sân Thô'); expect(j[0].du_lieu.cac_buoi[0]).toMatchObject({ bat_dau: '08:00', giao_vien: 'Thầy Sân Thô' });
    await daGui({ request_id: rid(), ma_viec: j[0].ma_viec, kenh: 'nhom', ok: true }).expect(200);
    expect((await jobs()).viec.filter((v: any) => v.loai === 'san_tho_chua_diem_danh')).toHaveLength(0);   // đã báo hôm nay
    await prisma.attendance.create({ data: { sessionId: ss.id, studentId: sid, attendanceStatus: 'co_mat', hours: 2 } });
    expect((await link(sid, 'san_tho')).da_hoc).toBe(1);   // điểm danh có mặt: tính
    await admin.put('/api/practice/config').send({ sanThoCanDiemDanh: false }).expect(200);
    await setBat({ san_tho_chua_diem_danh: false });
  });
  it('tắt hoi_tk_treo_gio thì không còn việc loại đó (dù tkTreoGio bật)', async () => {
    const LINK = 'https://hoc.example.vn/a';
    await admin.put('/api/n8n-rules').send({ tkTreoGio: { enabled: true, link: LINK, dangDung: 1, chiHoSo: '' }, loaiBat: { hoi_tk_treo_gio: false } }).expect(200);
    expect((await jobs()).viec.filter((v) => v.loai === 'hoi_tk_treo_gio')).toHaveLength(0);
    expect((await get('/api/n8n/viec-can-nhan').expect(200)).body.loai_tat).toContain('hoi_tk_treo_gio');
    await admin.put('/api/n8n-rules').send({ tkTreoGio: { enabled: false, link: LINK, dangDung: 1 }, loaiBat: { hoi_tk_treo_gio: true } }).expect(200);
  });
});

describe('C2 + C6: kết quả thi, nhắc qua app', () => {
  it('ket_qua_thi: chỉ kết quả mới sau khi bật (trong 3 ngày); kết quả cũ không gửi bù; báo bo_qua thì xong luôn', async () => {
    const ex = await prisma.examSession.create({ data: { examDate: dateToDb(nowVN().date), location: 'Sân thi B', data: { hoc_vien_ids: [ids.xong, ids.bang], exam_parts: ['ly_thuyet'], loai_thi: 'sat_hach' } } });
    const old = await prisma.examResult.create({ data: { examSessionId: ex.id, studentId: ids.bang, overallResult: 'khong_dat', attemptNo: 1, data: { exam_parts: ['ly_thuyet'], ly_thuyet: 'khong_dat' } as any } });
    await new Promise((r) => setTimeout(r, 30));
    await setBat({ ket_qua_thi: true });
    expect(mine(await jobs(), ids.bang, 'ket_qua_thi')).toHaveLength(0);   // tạo trước lúc bật
    await new Promise((r) => setTimeout(r, 30));
    const res = await prisma.examResult.create({ data: { examSessionId: ex.id, studentId: ids.xong, overallResult: 'khong_dat', attemptNo: 2, data: { exam_parts: ['ly_thuyet'], ly_thuyet: 'khong_dat' } as any } });
    const j = mine(await jobs(), ids.xong, 'ket_qua_thi');
    expect(j).toHaveLength(1); expect(j[0]).toMatchObject({ ma_viec: `ket_qua_thi:${ids.xong.toString(36)}:r${res.id}`, du_lieu: { lan_thi: 2, ket_qua: 'khong_dat', loai_thi: 'sat_hach' } });
    expect(j[0].du_lieu.noi_dung_rot.length).toBe(1);
    await daGui({ request_id: rid(), ma_viec: j[0].ma_viec, hv_id: j[0].hv_id, trang_thai: 'bo_qua', ly_do: 'tat_trong_n8n' }).expect(200);
    await prisma.n8nJob.update({ where: { jobCode: j[0].ma_viec }, data: { sentAt: new Date(Date.now() - 30 * 86400e3) } });
    expect(mine(await jobs(), ids.xong, 'ket_qua_thi')).toHaveLength(0);   // việc báo một lần: bo_qua = đã xử lý, không trả lại sau 7 ngày
    await prisma.examResult.update({ where: { id: res.id }, data: { updatedAt: new Date(Date.now() - 5 * 86400e3) } }).catch(() => undefined);
    await prisma.examResult.delete({ where: { id: old.id } });
    await setBat({ ket_qua_thi: false });
  });
  it('da_nhac_qua_app: true khi học viên đã được nhắc qua ứng dụng cho đúng buổi, false khi chưa; buổi sân thô tắt thì API 6 không trả', async () => {
    const ngay = addDays(nowVN().date, 3);
    const s = await prisma.session.create({ data: { type: 'Thực hành', category: 'san_tho', date: dateToDb(ngay), startTime: '08:00', endTime: '10:00', studentId: ids.xong, location: 'Sân thô A' } });
    const s2 = await prisma.session.create({ data: { type: 'Thực hành', category: 'san_tho', date: dateToDb(ngay), startTime: '10:30', endTime: '12:00', studentId: ids.sh, location: 'Sân thô A' } });
    const rows = async () => (await get(`/api/n8n/buoi-hoc?ngay=${ngay}`).expect(200)).body.buoi as any[];
    let b = await rows();
    expect(b.find((x) => x.hv_id === ids.xong.toString(36))).toMatchObject({ loai: 'san_tho', da_nhac_qua_app: false });
    await prisma.notificationDelivery.create({ data: { recipientRole: 'hoc_vien', recipientId: ids.xong, notificationType: 'reminder', channel: 'push', status: 'sent', title: 'Nhắc', sourceKey: `reminder-${s.id}-${'a'.repeat(32)}-hv-${ids.xong}` } });
    b = await rows();
    expect(b.find((x) => x.hv_id === ids.xong.toString(36))!.da_nhac_qua_app).toBe(true);
    expect(b.find((x) => x.hv_id === ids.sh.toString(36))!.da_nhac_qua_app).toBe(false);   // buổi khác, chưa nhắc
    await setBat({ buoi_san_tho: false });
    expect(await rows()).toEqual([]);
    await setBat({ buoi_san_tho: true });
    await prisma.session.deleteMany({ where: { id: { in: [s.id, s2.id] } } });
  });
});

describe('K1 + K3: kênh gửi từng loại tin', () => {
  const kenh = async (kenhGui: Record<string, any>) => (await admin.put('/api/n8n-rules').send({ kenhGui }).expect(200)).body;
  it('mặc định đúng yêu cầu; PUT từng phần giữ khóa khác; giá trị lạ báo lỗi, không lưu; giá ZBS theo loại', async () => {
    const r = (await admin.get('/api/n8n-rules').expect(200)).body;
    expect(r.kenhGui).toMatchObject({ moi_ly_thuyet: 'oa_zbs', moi_san_tho: 'oa_zbs', moi_dat: 'oa_zbs', moi_sa_hinh: 'chi_oa', nhac_buoi_hoc: 'chi_oa', thong_bao_tien_do: 'chi_oa', thong_bao_khac: 'chi_oa', hoi_tk_treo_gio: 'chi_oa', nhan_bang: 'chi_oa' });
    expect(r.kenhGui.het_han_giay_to).toBeUndefined(); expect(r.kenhGui.canh_bao_tien_do).toBeUndefined();
    expect(r.giaZbsLoai).toEqual({ moi_ly_thuyet: 500, moi_san_tho: 400, moi_dat: 400, moi_san_tho_hoac_dat: 400, ho_so_moi: 500, thong_bao_khoa: 500, nhac_buoi_hoc: 300, thong_bao_tien_do: 300, hoi_tk_treo_gio: 500 });
    const a = await kenh({ moi_san_tho: 'chi_oa' });
    expect(a.kenhGui).toMatchObject({ moi_san_tho: 'chi_oa', moi_ly_thuyet: 'oa_zbs' });
    const sai = (await admin.put('/api/n8n-rules').send({ kenhGui: { moi_san_tho: 'tat', moi_dat: 'chi_oa_bo_qua' } }).expect(400)).body;
    expect(Object.keys(sai.loi)).toHaveLength(1);
    expect((await admin.get('/api/n8n-rules').expect(200)).body.kenhGui).toMatchObject({ moi_san_tho: 'chi_oa', moi_dat: 'oa_zbs' });   // một ô sai: không lưu gì
    const b = await kenh({ moi_dat: 'chi_oa_bo_qua', khong_co: 'chi_oa' });
    expect(b.kenhGui).toMatchObject({ moi_san_tho: 'chi_oa', moi_dat: 'chi_oa_bo_qua' }); expect(b.kenhGui.khong_co).toBeUndefined();
    await admin.put('/api/n8n-rules').send({ giaZbsLoai: { moi_san_tho: 450, moi_dat: -5 } }).expect(400);
    const g = (await admin.put('/api/n8n-rules').send({ giaZbsLoai: { moi_san_tho: 450 } }).expect(200)).body;
    expect(g.giaZbsLoai).toMatchObject({ moi_san_tho: 450, moi_dat: 400, moi_ly_thuyet: 500 });
    expect((await admin.put('/api/n8n-rules').send({ loaiBat: {} }).expect(200)).body.kenhGui.moi_dat).toBe('chi_oa_bo_qua');   // lưu mục khác không làm mất kênh
    await kenh({ moi_san_tho: 'oa_zbs', moi_dat: 'oa_zbs' });
    await admin.put('/api/n8n-rules').send({ giaZbsLoai: { moi_san_tho: 400 } }).expect(200);
  });
  it('API 1: mỗi việc có kenh_gui theo CMS, đổi là đổi ngay; thong_bao tự chọn tiến độ / khác; việc báo nhóm không có kênh', async () => {
    await prisma.n8nJob.deleteMany({ where: { studentId: ids.sh, channel: 'bo_qua' } });   // bỏ qua ở bài trước
    await setBat({ bo_sung_ho_so: true });
    let j = mine(await jobs(), ids.sh, 'bo_sung_ho_so'); expect(j).toHaveLength(1); expect(j[0].kenh_gui).toBe('chi_oa');
    await kenh({ bo_sung_ho_so: 'oa_zbs' });
    expect(mine(await jobs(), ids.sh, 'bo_sung_ho_so')[0].kenh_gui).toBe('oa_zbs');
    await kenh({ bo_sung_ho_so: 'chi_oa_bo_qua' });
    expect(mine(await jobs(), ids.sh, 'bo_sung_ho_so')[0].kenh_gui).toBe('chi_oa_bo_qua');
    await kenh({ bo_sung_ho_so: 'chi_oa' }); await setBat({ bo_sung_ho_so: false });
    const now = new Date().toISOString();
    const t1 = await prisma.zaloTask.create({ data: { studentId: ids.sh, reason: 'no_push', items: [{ type: 'schedule', title: 'Nhắc tiến độ học', message: 'Anh/chị còn thiếu 2 buổi sân thô', at: now, key: 'kg-1' }] as any } });
    await kenh({ thong_bao_tien_do: 'oa_zbs', thong_bao_khac: 'chi_oa_bo_qua' });
    let tb = mine(await jobs(), ids.sh, 'thong_bao'); expect(tb).toHaveLength(1); expect(tb[0].kenh_gui).toBe('oa_zbs');
    await prisma.zaloTask.update({ where: { id: t1.id }, data: { items: [{ type: 'schedule', title: 'Nhắc tiến độ học', message: 'x', at: now, key: 'kg-1' }, { type: 'schedule', title: 'Đổi giờ học', message: 'Chuyển sang 9h', at: now, key: 'kg-2' }] as any } });
    tb = mine(await jobs(), ids.sh, 'thong_bao'); expect(tb[0].kenh_gui).toBe('chi_oa_bo_qua');   // có tin khác thì dùng kênh tin khác
    await prisma.zaloTask.delete({ where: { id: t1.id } }); await kenh({ thong_bao_tien_do: 'chi_oa', thong_bao_khac: 'chi_oa' });
    for (const v of (await jobs()).viec.filter((x) => x.doi_tuong === 'nhom')) expect(v.kenh_gui).toBeDefined();
  });
  it('API 6: kenh_gui ở cấp gốc theo nhac_buoi_hoc, kể cả khi tắt', async () => {
    const ngay = addDays(nowVN().date, 4);
    expect((await get(`/api/n8n/buoi-hoc?ngay=${ngay}`).expect(200)).body.kenh_gui).toBe('chi_oa');
    await kenh({ nhac_buoi_hoc: 'chi_oa_bo_qua' });
    expect((await get(`/api/n8n/buoi-hoc?ngay=${ngay}`).expect(200)).body.kenh_gui).toBe('chi_oa_bo_qua');
    await setBat({ nhac_buoi_hoc: false });
    expect((await get(`/api/n8n/buoi-hoc?ngay=${ngay}`).expect(200)).body).toMatchObject({ buoi: [], kenh_gui: 'chi_oa_bo_qua' });
    await setBat({ nhac_buoi_hoc: true }); await kenh({ nhac_buoi_hoc: 'chi_oa' });
  });
  it('tình trạng theo ngày: tiền ZBS tính theo giá từng loại', async () => {
    await prisma.n8nJob.create({ data: { jobCode: `moi_san_tho:${ids.sh.toString(36)}:9`, studentId: ids.sh, kind: 'moi_san_tho', channel: 'zbs', ok: true, sentAt: new Date() } });
    await prisma.n8nJob.create({ data: { jobCode: `moi_ly_thuyet:${ids.sh.toString(36)}:9`, studentId: ids.sh, kind: 'moi_ly_thuyet', channel: 'zbs', ok: true, sentAt: new Date() } });
    const st = (await admin.get('/api/n8n-tinh-trang').expect(200)).body;
    expect(st.tong_zbs).toBe(3);   // 1 từ nhan_bang (bài trước) + 2 vừa tạo
    expect(st.tong_tien_zbs).toBe(400 + 500 + 400);   // nhan_bang dùng đơn giá chung 400
  });
});
