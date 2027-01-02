import { TEST_DB } from './test-db'; // phải import đầu tiên: đổi DATABASE_URL sang database _test
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.config';
import { hashPassword } from '../src/auth/auth.service';
import { NotifyService } from '../src/common/notify.service';
import { addDays, dateToDb, nowVN } from '../src/common/time';

/** Khung "Tin Zalo" trong hồ sơ, tạm dừng tin, nút chuyển "Đang học", trang điều kiện gửi tin và quyền chỉnh. */
const PW = 'Mat-khau-test-1', KEY = 'khoa-thu-nghiem-tin-zalo';
const prisma = new PrismaClient();
type Ag = ReturnType<typeof request.agent>;
let app: INestApplication, admin: Ag, lich: Ag, lichChinh: Ag;
async function truncateAll() {
  const [{ db }] = await prisma.$queryRaw<{ db: string }[]>`SELECT DATABASE() AS db`;
  if (!/_test$/.test(db) || db !== TEST_DB) throw new Error(`Từ chối xóa dữ liệu: database hiện tại là "${db}".`);
  const tables = await prisma.$queryRaw<{ t: string }[]>`SELECT TABLE_NAME AS t FROM information_schema.tables WHERE table_schema = DATABASE() AND TABLE_NAME <> '_prisma_migrations'`;
  await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 0');
    try { for (const { t } of tables) await tx.$executeRawUnsafe(`TRUNCATE TABLE \`${t}\``); } finally { await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 1'); }
  }, { timeout: 60000, maxWait: 30000 });
}
const hv = (id: number) => id.toString(36);
const mkHv = async (name: string, phone: string | null, extra: Record<string, any> = {}) => (await prisma.student.create({ data: { fullName: name, status: 'Đang học', licenseClass: 'B', phone, ...extra } })).id;
const viec = async (id: number) => ((await request(app.getHttpServer()).get('/api/n8n/viec-can-nhan').set('x-schedule-key', KEY).expect(200)).body.viec as any[]).filter((v) => v.hv_id === hv(id));
const khung = async (id: number, ag: Ag = admin) => (await ag.get(`/api/tin-zalo/hoc-vien/${id}`).expect(200)).body;
const loai = (k: any, ma: string) => k.loai.find((x: any) => x.ma === ma);
const dk = async (ag: Ag = admin) => (await ag.get('/api/tin-zalo/dieu-kien').expect(200)).body;
const the = (b: any, ma: string) => b.nhom.flatMap((g: any) => g.tin).find((t: any) => t.ma === ma);

beforeAll(async () => {
  process.env.WEB_ORIGIN = 'http://localhost:3000';
  await truncateAll();
  app = configureApp((await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication());
  await app.init(); await app.listen(0);
  const tk = async (username: string, role: string, extra: Record<string, any> = {}) => {
    const st = await prisma.staff.create({ data: { fullName: username, role, ...extra } as any }); await prisma.account.create({ data: { username, passwordHash: hashPassword(PW), role, entityId: st.id } });
    const ag = request.agent(app.getHttpServer()); await ag.post('/api/auth/login').send({ username, password: PW }).expect(200); return ag;
  };
  admin = await tk('admin', 'admin', { superAdmin: true }); lich = await tk('lich', 'sap_lich'); lichChinh = await tk('lichchinh', 'sap_lich', { modulePermissions: ['chinh-dieu-kien-tin'] });
  await admin.put('/api/n8n-hook/key').send({ key: KEY }).expect(200);
});
afterAll(async () => { await app?.close(); await prisma.$disconnect(); });

describe('khung Tin Zalo trong hồ sơ học viên', () => {
  it('đủ điều kiện mời lý thuyết: báo "sẽ gửi", trùng với việc n8n nhận; chưa đóng tiền thì nói rõ lý do', async () => {
    const a = await mkHv('Trần Đủ Điều Kiện', '0901000001', { tuitionTotal: 10000000, feeSchedule: [{ date: '2026-12-01', amount: 5000000 }, { date: '2027-02-01', amount: 5000000 }] });
    await prisma.payment.create({ data: { receiptCode: 'PT-TZ-1', studentId: a, amount: 5000000, paidDate: dateToDb(nowVN().date), method: 'Tiền mặt' } as any });
    const b = await mkHv('Lê Chưa Đóng Tiền', '0901000002', { tuitionTotal: 10000000, feeSchedule: [{ date: '2026-12-01', amount: 5000000 }] });
    expect((await viec(a)).map((v) => v.loai)).toEqual(['moi_ly_thuyet']);
    const ka = await khung(a), kb = await khung(b, lich);
    expect(ka).toMatchObject({ gui_duoc: true, tam_dung: null }); expect(ka.sap_gui.map((x: any) => x.ten)).toEqual(['Mời đăng ký lý thuyết']);
    expect(loai(ka, 'moi_ly_thuyet').tt).toBe('se_gui'); expect(loai(ka, 'moi_san_tho').ly_do).toContain('Chưa có lịch lý thuyết');
    expect(kb.sap_gui).toEqual([]); expect(loai(kb, 'moi_ly_thuyet')).toMatchObject({ tt: 'cho', ly_do: 'Chưa đóng đủ học phí đợt 1.' });
    // xem khung không ghi gì xuống CSDL
    expect(await prisma.n8nJob.count()).toBe(0); expect(await prisma.xacNhanLich.count()).toBe(0);
  });
  it('lịch sử gửi: tới, bỏ qua, lỗi đều đọc được bằng câu thường', async () => {
    const a = await mkHv('Phạm Có Lịch Sử', '0901000003'), at = (h: number) => new Date(Date.now() - h * 3600e3);
    await prisma.n8nJob.createMany({ data: [{ jobCode: `ho_so_moi:${hv(a)}:1`, studentId: a, kind: 'ho_so_moi', channel: 'oa', ok: true, sentAt: at(5) }, { jobCode: `moi_ly_thuyet:${hv(a)}:1`, studentId: a, kind: 'moi_ly_thuyet', channel: 'oa', ok: true, sentAt: at(5) },
      { jobCode: `xac_nhan_lich:${hv(a)}:x`, studentId: a, kind: 'xac_nhan_lich', channel: 'bo_qua', ok: false, error: 'khong_quan_tam_oa', sentAt: at(1) }] });
    const k = await khung(a);
    expect(k.da_gui.map((x: any) => [x.ten, x.kq])).toEqual([['Báo thay đổi lịch học', 'khong_gui'], ['Tin chào học viên mới', 'da_gui']]);
    expect(k.da_gui[0].cau).toBe('Không gửi được: học viên chưa quan tâm Zalo của trung tâm');
  });
  it('lý do chung: hạng A, nhập trước ngày bắt đầu, nghỉ học, thiếu số điện thoại', async () => {
    const a1 = await mkHv('Hạng A', '0901000004', { licenseClass: 'A1' }), cu = await mkHv('Hồ Sơ Cũ', '0901000005', { createdAt: new Date('2026-01-05T00:00:00Z') }), nghi = await mkHv('Đã Nghỉ', '0901000006', { status: 'Nghỉ' }), ko = await mkHv('Không Số', null);
    const r = (await admin.get('/api/n8n-rules')).body; await admin.put('/api/n8n-rules').send({ ...r, chiGuiTuNgay: '2026-12-01' }).expect(200);
    expect((await khung(a1)).ly_do_chung).toContain('Hạng A'); expect((await khung(cu)).ly_do_chung).toContain('01/12/2026'); expect((await khung(nghi)).ly_do_chung).toContain('Nghỉ');
    const k = await khung(ko); expect(k.gui_duoc).toBe(true); expect(k.luu_y).toContain('chưa có số điện thoại');
    await admin.put('/api/n8n-rules').send({ ...r, chiGuiTuNgay: '' }).expect(200);
    await request(app.getHttpServer()).get(`/api/tin-zalo/hoc-vien/${ko}`).expect(401); await admin.get('/api/tin-zalo/hoc-vien/999999').expect(404);
  });
});

describe('tạm dừng tin', () => {
  it('dừng thì n8n không nhận việc nào, tin lịch vẫn vào "Cần báo Zalo" với nhãn riêng; bật lại thì gửi tiếp', async () => {
    const a = await mkHv('Võ Tạm Dừng', '0901000010'), mai = addDays(nowVN().date, 1);
    await prisma.session.create({ data: { type: 'Thực hành', category: 'san_tho', date: dateToDb(mai), startTime: '07:30', endTime: '11:00', studentId: a } });
    const buoi = async () => ((await request(app.getHttpServer()).get(`/api/n8n/buoi-hoc?ngay=${mai}`).set('x-schedule-key', KEY).expect(200)).body.buoi as any[]).filter((x) => x.hv_id === hv(a));
    expect(await buoi()).toHaveLength(1);
    await prisma.zaloTask.create({ data: { studentId: a, reason: 'no_push', items: [{ type: 'finance', title: 'Nhắc học phí', message: 'Còn 1 đợt', at: new Date().toISOString(), key: 'hp1' }] as any } });
    expect((await viec(a)).map((v) => v.loai)).toEqual(['thong_bao']);
    const hom = addDays(nowVN().date, -1);
    expect((await lich.post(`/api/tin-zalo/hoc-vien/${a}/tam-dung`).send({ den: hom }).expect(400)).body.loi.den).toBeTruthy();
    const r = (await lich.post(`/api/tin-zalo/hoc-vien/${a}/tam-dung`).send({ den: addDays(nowVN().date, 7), lyDo: 'Học viên đi công tác' }).expect(200)).body; expect(r.message).toContain('đến hết ngày');
    expect(await viec(a)).toEqual([]); expect(await buoi()).toEqual([]);
    const k = await khung(a); expect(k).toMatchObject({ gui_duoc: false, sap_gui: [], cho_nhan_vien: 1, tam_dung: { ly_do: 'Học viên đi công tác', nguoi: 'lich' } });
    await app.get(NotifyService).deliver('hoc_vien', a, 'Lịch học thay đổi', `Buổi ngày ${mai.split('-').reverse().join('/')} 07:30`, 'schedule', 'tam-dung-1');
    await new Promise((x) => setTimeout(x, 400));
    const t = (await admin.get('/api/zalo-tasks').expect(200)).body.items.find((x: any) => x.studentId === a); expect(t.tuDong).toMatchObject({ state: 'can_gui_tay', nhan: 'Đang tạm dừng tin' });
    expect((await admin.get('/api/tin-zalo/dang-tam-dung').expect(200)).body.items.map((x: any) => x.id)).toEqual([a]);
    await lich.post(`/api/tin-zalo/hoc-vien/${a}/tam-dung`).send({ bat: true }).expect(200);
    expect((await viec(a)).map((v) => v.loai)).toEqual(['thong_bao']); expect((await admin.get('/api/tin-zalo/dang-tam-dung')).body.items).toEqual([]);
    expect((await khung(a)).sap_gui.length).toBeGreaterThan(0);
    expect((await prisma.auditLog.findMany({ where: { entityId: a, moduleName: 'hoc-vien' } })).map((x) => x.entityTitle)).toEqual(expect.arrayContaining([expect.stringContaining('Tạm dừng tin Zalo'), 'Bật lại tin Zalo tự động']));
  });
});

describe('chuyển sang Đang học', () => {
  it('liệt kê người đã có lịch, nêu thứ còn thiếu, bấm một nút là chuyển; hồ sơ giữ nguyên các ô khác', async () => {
    const a = await mkHv('Ngô Có Lịch', '0901000020', { status: 'Mới tiếp nhận', note: 'ghi chú cũ', data: { theory: { mode: 'online' }, gks_so: 'G1' } }), b = await mkHv('Đỗ Thiếu Số', null, { status: 'Mới tiếp nhận' }), c = await mkHv('Chưa Có Lịch', '0901000022', { status: 'Mới tiếp nhận' });
    for (const id of [a, b]) await prisma.session.create({ data: { type: 'Lý thuyết', date: dateToDb(addDays(nowVN().date, -2)), startTime: '19:00', endTime: '21:00', participants: { create: [{ studentId: id, kind: 'guest' }] } } });
    const ds = (await lich.get('/api/students/can-vao-hoc').expect(200)).body.items;
    expect(ds.map((x: any) => [x.id, x.da_bat_dau, x.thieu])).toEqual([[a, true, []], [b, true, ['số điện thoại']]]); expect(ds.some((x: any) => x.id === c)).toBe(false);
    expect((await admin.get('/api/inbox').expect(200)).body.sections.find((s: any) => s.key === 'vao-hoc').count).toBe(2);
    expect(loai(await khung(a), 'moi_san_tho').ly_do).toContain('chưa chuyển sang "Đang học"');
    expect((await lich.post(`/api/students/${b}/vao-hoc`).send({}).expect(400)).body.message).toContain('số điện thoại');
    await lich.post(`/api/students/${a}/vao-hoc`).send({}).expect(200);
    const s: any = await prisma.student.findUniqueOrThrow({ where: { id: a } });
    expect(s).toMatchObject({ status: 'Đang học', note: 'ghi chú cũ', phone: '0901000020' }); expect(s.data).toMatchObject({ ho_so_du: true, gks_so: 'G1', theory: { mode: 'online' } }); expect(s.data.events.at(-1).reason).toContain('Đã có lịch học');
    expect((await lich.get('/api/students/can-vao-hoc')).body.items.map((x: any) => x.id)).toEqual([b]);
    const nghi = await mkHv('Nghỉ Rồi', '0901000023', { status: 'Nghỉ' }); await lich.post(`/api/students/${nghi}/vao-hoc`).send({}).expect(400);
  });
});

describe('trang điều kiện gửi tin', () => {
  it('câu chữ lấy đúng số đang dùng; ai cũng xem được, chỉ người được cấp mới sửa', async () => {
    const x = await dk(lich); expect(x.duoc_sua).toBe(false); expect(the(x, 'hoi_treo_gio').dieu_kien.join(' ')).toContain('Sau buổi lý thuyết cuối 1 ngày');
    await lich.put('/api/tin-zalo/dieu-kien').send({ o: { treoGioSauXongLyThuyetNgay: 2 } }).expect(403);
    const y = await dk(lichChinh); expect(y.duoc_sua).toBe(true); expect(y.o.remindEveryDays.sua).toBe(true); expect(y.o.chiGuiTuNgay.sua).toBe(false);
    await lichChinh.put('/api/tin-zalo/dieu-kien').send({ o: { chiGuiTuNgay: '' } }).expect(403);
  });
  it('sửa một ô: chỉ ô đó đổi, mọi cài đặt khác giữ nguyên, có ghi lại ai đổi gì', async () => {
    await admin.put('/api/n8n-rules').send({ ...(await admin.get('/api/n8n-rules')).body, remindEveryDays: 4, chiGuiTuNgay: '2026-12-01', kenhGui: { hoi_treo_gio: 'oa_zbs' }, loaiBat: { moi_sa_hinh: true } }).expect(200);
    await admin.put('/api/theory/config').send({ ...(await admin.get('/api/theory/config')).body, earlyAfterDays: 36 });
    const truoc = (await admin.get('/api/n8n-rules')).body;
    const r = (await lichChinh.put('/api/tin-zalo/dieu-kien').send({ o: { treoGioSauXongLyThuyetNgay: '3' } }).expect(200)).body;
    expect(r.message).toContain('1 ngày → 3 ngày'); expect(the(r, 'hoi_treo_gio').dieu_kien.join(' ')).toContain('Sau buổi lý thuyết cuối 3 ngày');
    const sau = (await admin.get('/api/n8n-rules')).body; expect(sau).toEqual({ ...truoc, treoGioSauXongLyThuyetNgay: 3 });
    expect((await dk()).lich_su[0]).toMatchObject({ nguoi: 'lichchinh', gi: 'Hỏi sau buổi lý thuyết cuối: 1 ngày → 3 ngày' });
    await admin.put('/api/tin-zalo/dieu-kien').send({ o: { chaoGiuNgay: 5, nhacLichTruocNgay: 2, sanThoAfterTheoryDays: 20 } }).expect(200);
    const z = await dk(); expect([z.o.chaoGiuNgay.gia_tri, z.o.nhacLichTruocNgay.gia_tri, z.o.sanThoAfterTheoryDays.gia_tri]).toEqual([5, 2, 20]); expect(the(z, 'moi_san_tho').dieu_kien.join(' ')).toContain('Sau buổi lý thuyết đầu 20 ngày');
  });
  it('nhập sai: báo đúng ô, không lưu gì (kể cả ô đúng gửi cùng)', async () => {
    const truoc = (await admin.get('/api/n8n-rules')).body;
    const r = (await admin.put('/api/tin-zalo/dieu-kien').send({ o: { remindEveryDays: '99', chaoGiuNgay: 'ba', maxReminders: 6 } }).expect(400)).body;
    expect(Object.keys(r.loi).sort()).toEqual(['chaoGiuNgay', 'remindEveryDays']); expect(r.loi.remindEveryDays).toContain('từ 1 đến 60'); expect((await admin.get('/api/n8n-rules')).body).toEqual(truoc);
    await admin.put('/api/tin-zalo/dieu-kien').send({ o: { matKhau: 'x' } }).expect(400); await admin.put('/api/tin-zalo/dieu-kien').send({}).expect(400);
  });
  it('bật tắt loại tin; đổi ngày bắt đầu thì báo trước số học viên', async () => {
    const r = (await lichChinh.put('/api/tin-zalo/dieu-kien').send({ bat: { moi_dat: false } }).expect(200)).body; expect(the(r, 'moi_dat').bat).toBe(false); expect(the(r, 'moi_san_tho').bat).toBe(true); expect(the(r, 'moi_sa_hinh').bat_tat).toBe(false);
    expect(loai(await khung(await mkHv('Xem Loại Tắt', '0901000030')), 'moi_dat').tt).toBe('tat');
    await lichChinh.put('/api/tin-zalo/dieu-kien').send({ bat: { moi_dat: true } }).expect(200);
    const t = (await admin.post('/api/tin-zalo/tac-dong').send({ ngay: '' }).expect(200)).body; expect(t.sau_khi_doi).toBe(t.hien_tai + 1);   // "Hồ Sơ Cũ" tạo trước 01/12
    await lich.post('/api/tin-zalo/tac-dong').send({ ngay: '' }).expect(403);
  });
});
