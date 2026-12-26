import { TEST_DB } from './test-db'; // phải import đầu tiên: đổi DATABASE_URL sang database _test
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.config';
import { hashPassword } from '../src/auth/auth.service';
import { addDays, dateToDb, nowVN } from '../src/common/time';

/** Ghép rước khi học DAT (yêu cầu 25/12): R1–R4, W1 (qua API 1 khi chưa có webhook), API 6, tóm tắt, trang nhân viên, việc chờ quá hạn. */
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
const post = (path: string, body: any) => n8n().post(path).set('x-schedule-key', KEY).send(body);
const hv = (id: number) => id.toString(36);
let rq = 0; const rid = () => `req-gr-${Date.now()}-${++rq}`;
const Z: Record<string, string> = { b: '4203173465690430002', c: '4203173465690430003', p: '4203173465690430004' };
const NEAR = { lat: 10.0452, lng: 105.7469 }, HOME_B = { lat: 10.06, lng: 105.75 };   // điểm đón DD01 gần nhà học viên B
const today = nowVN().date, d1 = addDays(today, 1), d2 = addDays(today, 2);
const viec = async () => (await get('/api/n8n/viec-can-nhan').expect(200)).body.viec as any[];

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
  ids.gv = (await prisma.staff.create({ data: { fullName: 'Thầy Chín', role: 'giao_vien', teacherType: 'Cả hai', specialty: 'B', phone: '0909000111' } })).id;
  ids.xe = (await prisma.vehicle.create({ data: { plateNumber: '65C-201.18', licenseClass: 'B' } })).id;
  const row = { id: 'duong_truong', ten: 'DAT', loai: 'duong_truong', so_luong: 40, don_vi: 'gio', bat_buoc: true };
  const mk = async (fullName: string, phone: string, province: string | null = null) => (await prisma.student.create({ data: { fullName, status: 'Đang học', licenseClass: 'B', phone, province, curriculumSnapshot: { rows: [row] } as any, data: { theory: { startDate: addDays(today, -40), endDate: addDays(today, -3) } } } })).id;
  ids.a = await mk('HV Đang Lái A', '0955888001'); ids.b = await mk('HV Được Rước B', '0955888002'); ids.c = await mk('HV Chờ C', '0955888003'); ids.p = await mk('HV Tỉnh P', '0955888004', 'Bến Tre');
  for (const k of ['b', 'c', 'p']) await prisma.zaloContact.create({ data: { userId: Z[k], studentId: ids[k], following: true } });
  ids.s1 = (await prisma.session.create({ data: { type: 'Thực hành', category: 'duong_truong', date: dateToDb(d1), startTime: '13:00', endTime: '17:00', teacherId: ids.gv, vehicleId: ids.xe, studentId: ids.a } })).id;
  await admin.put('/api/n8n-rules').send({ loaiBat: { ghep_ruoc: true, cho_ghep_ruoc_qua_han: true } }).expect(200);
});
afterAll(async () => { await app?.close(); await prisma.$disconnect(); });

describe('Ghép rước DAT', () => {
  it('điểm đón: thêm bằng link Google Maps / tọa độ, sai tọa độ thì 400; cấu hình mặc định TẮT', async () => {
    expect((await admin.get('/api/ghep-ruoc-dat/config').expect(200)).body).toMatchObject({ bat: false, banKinhKm: 10 });
    const p1 = (await admin.post('/api/ghep-ruoc-dat/points').send({ ten: 'Bến Ninh Kiều', dia_chi: 'Hai Bà Trưng', khu_vuc: 'Ninh Kiều, Cần Thơ', toa_do: `https://www.google.com/maps/place/X/@${NEAR.lat},${NEAR.lng},17z` }).expect(201)).body;
    expect(p1).toMatchObject({ code: 'DD01', lat: NEAR.lat, lng: NEAR.lng, active: true });
    expect((await admin.post('/api/ghep-ruoc-dat/points').send({ ten: 'Sân bay', toa_do: '10.085, 105.711' }).expect(201)).body.code).toBe('DD02');
    await admin.post('/api/ghep-ruoc-dat/points').send({ ten: 'Xa', toa_do: '10.5, 106.2' }).expect(201);
    await admin.post('/api/ghep-ruoc-dat/points').send({ ten: 'Sai', toa_do: 'Ninh Kiều' }).expect(400);
    // tắt: R1 trả không được rước
    const r = (await get(`/api/n8n/ghep-ruoc/tim?hv_id=${hv(ids.b)}&zalo_id=${Z.b}&lat=${HOME_B.lat}&lng=${HOME_B.lng}`).expect(200)).body;
    expect(r).toMatchObject({ duoc_ruoc: false, chuyen: [] }); expect(r.ly_do_khong).toMatch(/chưa mở/);
    await admin.put('/api/ghep-ruoc-dat/config').send({ bat: true, trung_tam: '10.03, 105.78' }).expect(200);
  });

  it('R1: học viên tỉnh không được rước; Zalo sai 403; trả chuyến gần nhà kèm kịp giờ, SĐT thầy, can_dat_buoi', async () => {
    const p = (await get(`/api/n8n/ghep-ruoc/tim?hv_id=${hv(ids.p)}&zalo_id=${Z.p}&lat=10&lng=105.7`).expect(200)).body;
    expect(p.duoc_ruoc).toBe(false); expect(p.ly_do_khong).toMatch(/văn phòng tỉnh/);
    await get(`/api/n8n/ghep-ruoc/tim?hv_id=${hv(ids.b)}&zalo_id=${Z.c}&lat=10&lng=105.7`).expect(403);
    await get(`/api/n8n/ghep-ruoc/tim?hv_id=${hv(ids.b)}&zalo_id=${Z.b}`).expect(400);
    const r = (await get(`/api/n8n/ghep-ruoc/tim?hv_id=${hv(ids.b)}&zalo_id=${Z.b}&lat=${HOME_B.lat}&lng=${HOME_B.lng}&ngay=${d1}&khung=chieu`).expect(200)).body;
    expect(r.duoc_ruoc).toBe(true);
    expect(r.chuyen).toHaveLength(1);
    expect(r.chuyen[0]).toMatchObject({ ma_chuyen: `gr-${ids.s1}-dd01`, ngay: d1, bat_dau: '13:00', ket_thuc: '17:00', diem_don: { ma: 'DD01', ten: 'Bến Ninh Kiều' }, kip_gio: true, giao_vien: 'Thầy Chín', sdt_giao_vien: '0909000111', xe: '65C-201.18', con_cho: 1, can_dat_buoi: true });
    expect(r.chuyen[0].gio_don >= '13:00' && r.chuyen[0].gio_don <= '13:30').toBe(true);
    expect(r.chuyen[0].khoang_cach_km).toBeLessThan(10);
    expect(JSON.stringify(r)).not.toMatch(/Đang Lái A|0955888001/);   // không lộ học viên A
    expect((await get(`/api/n8n/ghep-ruoc/tim?hv_id=${hv(ids.b)}&zalo_id=${Z.b}&lat=${HOME_B.lat}&lng=${HOME_B.lng}&ngay=${d1}&khung=sang`).expect(200)).body.chuyen).toEqual([]);
  });

  it('R3: chọn chuyến → B vào buổi DAT ghép, rước đã xếp, báo thầy, W1 vào API 1 khi chưa có webhook; gửi lại cùng request_id không xếp lần 2', async () => {
    const body = { request_id: rid(), hv_id: hv(ids.b), zalo_id: Z.b, ma_chuyen: `gr-${ids.s1}-dd01`, ma_diem_don: 'DD01', lat: HOME_B.lat, lng: HOME_B.lng };
    const r = (await post('/api/n8n/ghep-ruoc/chon', body).expect(200)).body;
    expect(r).toMatchObject({ ok: true, ma_ghep: expect.stringMatching(/^GR-\d{6}$/), trang_thai: 'da_xep', diem_don: { ma: 'DD01' }, buoi: { ngay: d1, bat_dau: '13:00', sdt_giao_vien: '0909000111' } });
    ids.rideB = Number(r.ma_ghep.slice(3));
    expect((await post('/api/n8n/ghep-ruoc/chon', body).expect(200)).body).toEqual(r);
    const s = await prisma.session.findUnique({ where: { id: ids.s1 }, include: { participants: true } });
    expect(s!.participants.filter((p) => p.kind === 'participant').map((p) => p.studentId)).toContain(ids.b);
    expect(await prisma.session.count({ where: { category: 'duong_truong' } })).toBe(1);   // không tạo buổi mới
    expect(await prisma.notification.count({ where: { recipientRole: 'giao_vien', recipientId: ids.gv, title: 'Đón học viên khi chạy DAT' } })).toBe(1);
    const w = (await viec()).filter((v) => v.loai === 'ghep_ruoc');
    expect(w).toHaveLength(1);
    expect(w[0]).toMatchObject({ hv_id: hv(ids.b), du_lieu: { kieu: 'ghep_ruoc_dat', hanh_dong: 'da_xep', nguon: 'hoc_vien_chon', ma_ghep: r.ma_ghep, ngay: d1, gio_don: r.gio_don, sdt_giao_vien: '0909000111', diem_don: { ten: 'Bến Ninh Kiều' } } });
    expect(JSON.stringify(w[0])).not.toMatch(/Đang Lái A/);
    await post('/api/n8n/da-gui', { request_id: rid(), ma_viec: w[0].ma_viec, ok: true, kenh: 'oa' }).expect(200);
    expect((await viec()).filter((v) => v.loai === 'ghep_ruoc')).toHaveLength(0);
    // chuyến đã đủ người: C không thấy nữa; chọn thẳng thì het_cho
    expect((await get(`/api/n8n/ghep-ruoc/tim?hv_id=${hv(ids.c)}&zalo_id=${Z.c}&lat=${HOME_B.lat}&lng=${HOME_B.lng}&ngay=${d1}`).expect(200)).body.chuyen).toEqual([]);
    expect((await post('/api/n8n/ghep-ruoc/chon', { request_id: rid(), hv_id: hv(ids.c), zalo_id: Z.c, ma_chuyen: `gr-${ids.s1}-dd01` }).expect(200)).body).toMatchObject({ ok: false, ma_loi: 'het_cho' });
  });

  it('API 6 và tóm tắt: B có giờ đón, điểm đón, SĐT thầy; A chỉ có SĐT thầy', async () => {
    const b = (await get(`/api/n8n/buoi-hoc?ngay=${d1}`).expect(200)).body.buoi as any[];
    const rb = b.find((x) => x.hv_id === hv(ids.b)), ra = b.find((x) => x.hv_id === hv(ids.a));
    expect(rb).toMatchObject({ loai: 'dat', sdt_giao_vien: '0909000111', ruoc: { diem_don: { ten: 'Bến Ninh Kiều' }, sdt_giao_vien: '0909000111' } });
    expect(rb.tin_nhan).toMatch(/Đón lúc \d\d:\d\d tại Bến Ninh Kiều/);
    expect(ra).toMatchObject({ loai: 'dat', sdt_giao_vien: '0909000111' }); expect(ra.ruoc).toBeUndefined();
    const t = (await get(`/api/n8n/hoc-vien/tom-tat?hv_id=${hv(ids.b)}`).expect(200)).body;
    expect(t.ghep_ruoc).toEqual([expect.objectContaining({ ma_ghep: `GR-${String(ids.rideB).padStart(6, '0')}`, trang_thai: 'da_xep', buoi: expect.objectContaining({ ngay: d1 }) })]);
    expect((await get('/api/n8n/thong-tin-trung-tam').expect(200)).body.ghep_ruoc).toMatchObject({ bat: true, ban_kinh_toi_da_km: 10, diem_don: expect.arrayContaining([expect.objectContaining({ ma: 'DD01' })]) });
  });

  it('R4: đồng ý giữ nguyên; không đi → từ chối nhưng vẫn giữ buổi DAT; trả lời lại khi đã từ chối thì báo không đổi được', async () => {
    const ma = `GR-${String(ids.rideB).padStart(6, '0')}`;
    await post('/api/n8n/ghep-ruoc/tra-loi', { request_id: rid(), hv_id: hv(ids.b), zalo_id: Z.b, ma_ghep: ma, tra_loi: 'sai' }).expect(400);
    expect((await post('/api/n8n/ghep-ruoc/tra-loi', { request_id: rid(), hv_id: hv(ids.b), zalo_id: Z.b, ma_ghep: ma, tra_loi: 'dong_y' }).expect(200)).body).toMatchObject({ ok: true, trang_thai: 'da_xep' });
    expect((await post('/api/n8n/ghep-ruoc/tra-loi', { request_id: rid(), hv_id: hv(ids.b), zalo_id: Z.b, ma_ghep: ma, tra_loi: 'khong_di', ly_do: 'tự đi' }).expect(200)).body).toMatchObject({ ok: true, trang_thai: 'tu_choi', giu_buoi_dat: true });
    expect(await prisma.sessionParticipant.count({ where: { sessionId: ids.s1, studentId: ids.b, kind: 'participant' } })).toBe(1);
    expect((await post('/api/n8n/ghep-ruoc/tra-loi', { request_id: rid(), hv_id: hv(ids.b), zalo_id: Z.b, ma_ghep: ma, tra_loi: 'dong_y' }).expect(200)).body).toMatchObject({ ok: false, ma_loi: 'khong_doi_duoc' });
  });

  it('R2 + trang nhân viên: tạo yêu cầu chờ (không trùng), gợi ý buổi, xếp và báo học viên, hủy; chờ quá hạn báo nhóm', async () => {
    const a2 = (await prisma.session.create({ data: { type: 'Thực hành', category: 'duong_truong', date: dateToDb(d2), startTime: '07:30', endTime: '11:00', teacherId: ids.gv, vehicleId: ids.xe, studentId: ids.a } })).id;
    const body = { hv_id: hv(ids.c), zalo_id: Z.c, lat: HOME_B.lat, lng: HOME_B.lng, ten_vi_tri: 'Ninh Kiều', ngay: d2, khung: 'sang', ghi_chu: 'tin học viên: xin rước' };
    const r1 = (await post('/api/n8n/ghep-ruoc/cho', { ...body, request_id: rid() }).expect(200)).body, r2 = (await post('/api/n8n/ghep-ruoc/cho', { ...body, request_id: rid() }).expect(200)).body;
    expect(r1).toMatchObject({ ok: true, cap_nhat: false }); expect(r2).toMatchObject({ ok: true, ma_yeu_cau: r1.ma_yeu_cau, cap_nhat: true });
    const id = Number(r1.ma_yeu_cau.slice(3));
    expect((await post('/api/n8n/ghep-ruoc/cho', { ...body, hv_id: hv(ids.p), zalo_id: Z.p, request_id: rid() }).expect(200)).body).toMatchObject({ ok: false, ma_loi: 'khong_duoc_ruoc' });
    const list = (await admin.get('/api/ghep-ruoc-dat/rides?tab=cho').expect(200)).body;
    expect(list).toEqual([expect.objectContaining({ id, ma_ghep: r1.ma_yeu_cau, vi_tri: 'Ninh Kiều', ngay_muon: d2, khung_muon: 'sang', hoc_vien: expect.objectContaining({ ho_ten: 'HV Chờ C' }) })]);
    const sug = (await admin.get(`/api/ghep-ruoc-dat/rides/${id}/suggest`).expect(200)).body.items;
    expect(sug).toEqual([expect.objectContaining({ session_id: a2, ngay: d2, kip_gio: true, diem_khac: expect.arrayContaining([expect.objectContaining({ ma: 'DD01' })]) })]);
    const p1 = sug[0].diem_khac[0];
    const done = (await admin.post(`/api/ghep-ruoc-dat/rides/${id}/assign`).send({ sessionId: a2, pointId: p1.point_id, gioDon: '07:55' }).expect(201)).body;
    expect(done).toMatchObject({ ok: true, trang_thai: 'da_xep', gio_don: '07:55', buoi: { ngay: d2, bat_dau: '07:30' } });
    expect(await prisma.sessionParticipant.count({ where: { sessionId: a2, studentId: ids.c, kind: 'participant' } })).toBe(1);
    expect((await viec()).filter((v) => v.loai === 'ghep_ruoc' && v.hv_id === hv(ids.c)).map((v) => v.du_lieu)).toEqual([expect.objectContaining({ hanh_dong: 'da_xep', nguon: 'nhan_vien', gio_don: '07:55' })]);
    await admin.post(`/api/ghep-ruoc-dat/rides/${id}/assign`).send({ sessionId: a2, pointId: p1.point_id, gioDon: '7h' }).expect(400);
    await admin.post(`/api/ghep-ruoc-dat/rides/${id}/cancel`).send({ ly_do: 'thử' }).expect(201);
    expect((await prisma.datRide.findUnique({ where: { id } }))!.status).toBe('huy');
    expect((await viec()).filter((v) => v.loai === 'ghep_ruoc' && v.hv_id === hv(ids.c)).map((v) => v.du_lieu.hanh_dong)).toEqual(['da_xep', 'da_huy']);
    // chờ quá hạn (24 giờ): một việc nhóm
    const w = (await post('/api/n8n/ghep-ruoc/cho', { ...body, ngay: addDays(today, 5), khung: 'chieu', request_id: rid() }).expect(200)).body;
    expect((await viec()).filter((v) => v.loai === 'cho_ghep_ruoc_qua_han')).toHaveLength(0);
    await prisma.datRide.update({ where: { id: Number(w.ma_yeu_cau.slice(3)) }, data: { createdAt: new Date(Date.now() - 25 * 3600e3) } });
    const o = (await viec()).filter((v) => v.loai === 'cho_ghep_ruoc_qua_han');
    expect(o).toEqual([expect.objectContaining({ doi_tuong: 'nhom', du_lieu: expect.objectContaining({ so_hoc_vien: 1, tin_nhan: expect.stringMatching(/HV Chờ C/) }) })]);
    await post('/api/n8n/da-gui', { request_id: rid(), ma_viec: o[0].ma_viec, ok: true, kenh: 'nhom' }).expect(200);
    expect((await viec()).filter((v) => v.loai === 'cho_ghep_ruoc_qua_han')).toHaveLength(0);
  });

  it('nơi đăng ký + ô Rước: văn phòng tỉnh chỉnh ở cài đặt; Không rước thì không được rước; trang chi tiết học viên thấy luồng và các chuyến', async () => {
    expect((await admin.get('/api/ghep-ruoc-dat/config').expect(200)).body.vanPhong).toEqual(['Bến Tre', 'Trà Vinh', 'Rạch Giá']);
    expect((await admin.put('/api/ghep-ruoc-dat/config').send({ vanPhong: 'Bến Tre\nTrà Vinh\n Rạch Giá \nVĩnh Long\nBến Tre' }).expect(200)).body.vanPhong).toEqual(['Bến Tre', 'Trà Vinh', 'Rạch Giá', 'Vĩnh Long']);
    expect((await admin.get(`/api/students/${ids.b}/form`).expect(200)).body.values).toMatchObject({ tinh: '', ruoc: 'co' });
    const pb = (await admin.get(`/api/ghep-ruoc-dat/student/${ids.b}`).expect(200)).body;
    expect(pb).toMatchObject({ noi_dang_ky: 'Cần Thơ', ruoc: 'co', luong: expect.stringMatching(/Cần Thơ: rước khi học DAT/) });
    expect(pb.ghep_ruoc_dat.length).toBeGreaterThan(0); expect(pb.ghep_ruoc_dat[0]).toMatchObject({ ma_ghep: expect.stringMatching(/^GR-/), trang_thai_ten: expect.any(String) });
    expect((await admin.get(`/api/ghep-ruoc-dat/student/${ids.p}`).expect(200)).body).toMatchObject({ noi_dang_ky: 'Bến Tre', luong: expect.stringMatching(/Văn phòng Bến Tre: rước khi học sân thô, cảm ứng và đi thi/), ruoc_tinh: [] });
    // Không rước (học viên tự đi): R1 trả không được rước, R2 từ chối
    const st = await prisma.student.findUnique({ where: { id: ids.c } });
    await prisma.student.update({ where: { id: ids.c }, data: { data: { ...(st!.data as any), ruoc: 'khong' } } });
    const r = (await get(`/api/n8n/ghep-ruoc/tim?hv_id=${hv(ids.c)}&zalo_id=${Z.c}&lat=${HOME_B.lat}&lng=${HOME_B.lng}`).expect(200)).body;
    expect(r.duoc_ruoc).toBe(false); expect(r.ly_do_khong).toMatch(/tự đi/);
    expect((await admin.get(`/api/ghep-ruoc-dat/student/${ids.c}`).expect(200)).body).toMatchObject({ ruoc: 'khong', luong: 'Không rước (học viên tự đi)' });
    expect((await admin.get(`/api/students/${ids.c}/form`).expect(200)).body.values.ruoc).toBe('khong');
    await prisma.student.update({ where: { id: ids.c }, data: { data: st!.data as any } });
  });

  it('điểm đến (tỉnh) của buổi DAT: lưu từ trang Lịch, đổi giờ không mất; ghép rước chỉ ghép cùng tỉnh', async () => {
    const c = (await admin.get('/api/calendar/config').expect(200)).body;
    expect(c).toMatchObject({ destination_default: 'Cần Thơ', destinations: expect.arrayContaining(['Cần Thơ', 'Vĩnh Long']) });
    const d4 = addDays(today, 4);
    const w = await admin.post('/api/calendar/write').send({ operation_token: c.token, calendar_action: 'save', loai: 'Thực hành', hang_muc: 'duong_truong', ngay: d4, gio_bat_dau: '13:00', gio_ket_thuc: '17:00', giao_vien_id: ids.gv, xe_id: ids.xe, participants_csv: String(ids.a), noi_dung: '', so_km: 0, diem_den: 'Vĩnh Long' });
    expect(w.status).toBeLessThan(300);
    const sid = w.body.id;
    expect(w.body.event).toMatchObject({ destination: 'Vĩnh Long' });
    const mv = await admin.post('/api/calendar/write').send({ operation_token: w.body.operation_token, calendar_action: 'move', id: String(sid), revision: w.body.event.revision, ngay: d4, gio_bat_dau: '13:30', gio_ket_thuc: '17:30' });
    expect(mv.status).toBeLessThan(300);
    expect((await prisma.session.findUnique({ where: { id: sid } }))!.destination).toBe('Vĩnh Long');   // đổi giờ không gửi điểm đến: giữ nguyên
    const tim = async () => (await get(`/api/n8n/ghep-ruoc/tim?hv_id=${hv(ids.b)}&zalo_id=${Z.b}&lat=${HOME_B.lat}&lng=${HOME_B.lng}&ngay=${d4}`).expect(200)).body.chuyen;
    expect(await tim()).toEqual([]);   // chỉ có điểm đón ở Cần Thơ (mặc định), buổi đi Vĩnh Long: không ghép
    await admin.post('/api/ghep-ruoc-dat/points').send({ ten: 'Sai tỉnh', tinh: 'Hà Nội', toa_do: '10.05, 105.75' }).expect(400);
    const p = (await admin.post('/api/ghep-ruoc-dat/points').send({ ten: 'Ngã ba Vĩnh Long', tinh: 'Vĩnh Long', toa_do: '10.055, 105.755' }).expect(201)).body;
    const ch = await tim();
    expect(ch).toEqual([expect.objectContaining({ ma_chuyen: `gr-${sid}-${p.code.toLowerCase()}`, diem_den: 'Vĩnh Long', diem_don: expect.objectContaining({ ma: p.code, tinh: 'Vĩnh Long' }) })]);
    // chọn điểm đón khác tỉnh cho buổi này: không được
    expect((await post('/api/n8n/ghep-ruoc/chon', { request_id: rid(), hv_id: hv(ids.b), zalo_id: Z.b, ma_chuyen: `gr-${sid}-dd01`, lat: HOME_B.lat, lng: HOME_B.lng }).expect(200)).body).toMatchObject({ ok: false, ma_loi: 'khong_duoc_chon' });
    expect((await get('/api/n8n/thong-tin-trung-tam').expect(200)).body.ghep_ruoc).toMatchObject({ diem_den_mac_dinh: 'Cần Thơ', tinh_diem_den: expect.arrayContaining(['Vĩnh Long']) });
    await admin.put(`/api/ghep-ruoc-dat/points/${p.id}`).send({ ten: p.name, tinh: 'Vĩnh Long', toa_do: '10.055, 105.755', bat: false }).expect(200);   // tắt để không ảnh hưởng test sau
  });

  it('rước học viên văn phòng tỉnh (Chờ xếp rước): W1 xep_ruoc_tinh khi ghép / gỡ; API 6 ngày học và ngày đón; tóm tắt có rước, nơi đăng ký', async () => {
    const d7 = addDays(today, 7), d8 = addDays(today, 8);
    const t = (await prisma.student.create({ data: { fullName: 'HV Tỉnh Trà Vinh', status: 'Đang học', licenseClass: 'B', phone: '0955888010', province: 'Trà Vinh', address: 'Bến xe Trà Vinh' } })).id;
    await prisma.zaloContact.create({ data: { userId: '4203173465690430010', studentId: t, following: true } });
    await prisma.session.create({ data: { type: 'Thực hành', category: 'san_tho', date: dateToDb(d8), startTime: '07:30', endTime: '11:00', studentId: t, participants: { create: [{ studentId: t, kind: 'participant' }] } } });
    const dat7 = (await prisma.session.create({ data: { type: 'Thực hành', category: 'duong_truong', date: dateToDb(d7), startTime: '08:00', endTime: '10:00', teacherId: ids.gv, vehicleId: ids.xe, studentId: ids.a } })).id;
    await admin.get('/api/pickup/queue').expect(200);   // đồng bộ yêu cầu rước
    const req = await prisma.pickupRequest.findFirstOrThrow({ where: { studentId: t, kind: 'san_tho' } });
    await admin.post(`/api/pickup/${req.id}/assign`).send({ datSessionId: dat7, extraMinutes: 90, address: 'Bến xe Trà Vinh' }).expect(201);
    const w = (await viec()).filter((v) => v.loai === 'ghep_ruoc' && v.hv_id === hv(t));
    expect(w).toHaveLength(1);
    expect(w[0].du_lieu).toMatchObject({ kieu: 'xep_ruoc_tinh', hanh_dong: 'da_xep', nguon: 'nhan_vien', ma_ghep: `XR-${String(req.id).padStart(6, '0')}`, ngay_don: d7, gio_ve: '11:30', gio_don: expect.stringMatching(/^\d\d:\d\d$/),
      buoi_hoc: { loai: 'san_tho', ngay: d8, bat_dau: '07:30', ket_thuc: '11:00', ma_buoi: `st-${hv(t)}-${d8.replace(/-/g, '')}-0730` }, diem_don: { ten: 'Bến xe Trà Vinh', tinh: 'Trà Vinh' }, giao_vien: 'Thầy Chín', sdt_giao_vien: '0909000111', xe: '65C-201.18' });
    expect(JSON.stringify(w[0])).not.toMatch(/Đang Lái A|0955888001/);
    // API 6 ngày học: buổi sân thô có rước; ngày đón (khác ngày học): một dòng don_ruoc
    const b8 = (await get(`/api/n8n/buoi-hoc?ngay=${d8}`).expect(200)).body.buoi.find((x: any) => x.hv_id === hv(t));
    expect(b8).toMatchObject({ loai: 'san_tho', ruoc: { kieu: 'xep_ruoc_tinh', ngay_don: d7, gio_ve: '11:30', diem_don: { ten: 'Bến xe Trà Vinh' } } });
    expect(b8.tin_nhan).toMatch(/Đón lúc \d\d:\d\d ngày .* tại Bến xe Trà Vinh\. Thầy Thầy Chín: 0909000111|Đón lúc \d\d:\d\d ngày .* tại Bến xe Trà Vinh/);
    const b7 = (await get(`/api/n8n/buoi-hoc?ngay=${d7}`).expect(200)).body.buoi.filter((x: any) => x.hv_id === hv(t));
    expect(b7).toEqual([expect.objectContaining({ loai: 'don_ruoc', ma_buoi: expect.stringMatching(new RegExp(`^dr-${hv(t)}-${d7.replace(/-/g, '')}-\\d{4}$`)), ruoc: expect.objectContaining({ ngay_don: d7 }), buoi_hoc: { loai: 'san_tho', ngay: d8 } })]);
    await post('/api/n8n/da-gui', { request_id: rid(), ma_viec: b7[0].ma_buoi, ok: true, kenh: 'oa' }).expect(200);   // API 2 nhận mã dr-
    // tóm tắt hồ sơ
    const s = (await get(`/api/n8n/hoc-vien/tom-tat?hv_id=${hv(t)}`).expect(200)).body;
    expect(s).toMatchObject({ noi_dang_ky: 'Trà Vinh', co_ruoc: true });
    expect(s.cac_buoi.find((x: any) => x.loai === 'san_tho')).toMatchObject({ ruoc: { kieu: 'xep_ruoc_tinh', ngay_don: d7 } });
    expect(s.cac_buoi.find((x: any) => x.loai === 'dat')).toBeUndefined();
    // gỡ ghép → da_huy
    await admin.post(`/api/pickup/${req.id}/cancel`).expect(201);
    expect((await viec()).filter((v) => v.loai === 'ghep_ruoc' && v.hv_id === hv(t)).map((v) => v.du_lieu.hanh_dong)).toEqual(['da_xep', 'da_huy']);
    expect((await get(`/api/n8n/hoc-vien/tom-tat?hv_id=${hv(t)}`).expect(200)).body.cac_buoi.find((x: any) => x.loai === 'san_tho').ruoc).toBeNull();
  });

  it('hồ sơ đổi sang văn phòng tỉnh: yêu cầu chờ ghép rước DAT tự hủy; điểm đón chưa chọn tỉnh trả tỉnh mặc định', async () => {
    const r = (await post('/api/n8n/ghep-ruoc/cho', { request_id: rid(), hv_id: hv(ids.c), zalo_id: Z.c, lat: HOME_B.lat, lng: HOME_B.lng, ngay: addDays(today, 9), khung: 'toi' }).expect(200)).body;
    const id = Number(r.ma_yeu_cau.slice(3));
    await prisma.student.update({ where: { id: ids.c }, data: { province: 'Bến Tre' } });
    expect((await admin.get('/api/ghep-ruoc-dat/rides?tab=cho').expect(200)).body.find((x: any) => x.id === id)).toBeUndefined();
    expect(await prisma.datRide.findUnique({ where: { id } })).toMatchObject({ status: 'huy', ghiChu: expect.stringMatching(/Tự hủy: Hồ sơ đổi sang văn phòng Bến Tre/) });
    await prisma.student.update({ where: { id: ids.c }, data: { province: null } });
    for (const p of (await get('/api/n8n/thong-tin-trung-tam').expect(200)).body.ghep_ruoc.diem_don) expect(p.tinh).not.toBe('');
  });

  it('trang Lịch: buổi DAT có rước hiện học viên được đón, giờ đón, điểm đón; học viên chỉ thấy lượt của mình', async () => {
    const d6 = addDays(today, 6);
    const s6 = (await prisma.session.create({ data: { type: 'Thực hành', category: 'duong_truong', date: dateToDb(d6), startTime: '13:00', endTime: '17:00', teacherId: ids.gv, vehicleId: ids.xe, studentId: ids.a } })).id;
    const r = (await post('/api/n8n/ghep-ruoc/chon', { request_id: rid(), hv_id: hv(ids.b), zalo_id: Z.b, ma_chuyen: `gr-${s6}-dd01`, lat: HOME_B.lat, lng: HOME_B.lng }).expect(200)).body;
    expect(r).toMatchObject({ ok: true });
    const ev = (await admin.get(`/api/calendar/config?ngay=${d6}`).expect(200)).body.events.find((e: any) => e.id === s6);
    expect(ev.dat_rides).toEqual([expect.objectContaining({ ma_ghep: r.ma_ghep, trang_thai: 'da_xep', gio_don: r.gio_don, hoc_vien: 'HV Được Rước B', sdt: '0955888002', diem_don: expect.objectContaining({ ten: 'Bến Ninh Kiều' }) })]);
    // học viên A (đang lái) và B đăng nhập xem lịch
    const login = async (sid: number, user: string) => { await prisma.account.create({ data: { username: user, passwordHash: hashPassword(PW), role: 'hoc_vien', entityId: sid } }); const ag = request.agent(app.getHttpServer()); await ag.post('/api/auth/login').send({ username: user, password: PW }).expect(200); return ag; };
    const evOf = async (ag: ReturnType<typeof request.agent>) => (await ag.get(`/api/calendar/config?ngay=${d6}`).expect(200)).body.events.find((e: any) => e.id === s6);
    const eb = await evOf(await login(ids.b, 'hv-duoc-ruoc-b'));
    expect(eb.dat_rides).toEqual([expect.objectContaining({ gio_don: r.gio_don, diem_don: expect.objectContaining({ ten: 'Bến Ninh Kiều' }) })]);
    expect(eb.dat_rides[0].hoc_vien).toBeUndefined(); expect(eb.dat_rides[0].sdt).toBeUndefined();
    const ea = await evOf(await login(ids.a, 'hv-dang-lai-a'));
    expect(ea.dat_rides).toBeUndefined();   // học viên đang lái không thấy thông tin người được đón
  });

  it('nhập lịch học từ Google Sheet (quản trị): buổi đã qua, chưa có xe, không thông báo, không tạo trùng, xem trước không ghi', async () => {
    const past = addDays(today, -10), fut = addDays(today, 11);
    const items = [
      { teacherId: ids.gv, date: past, startTime: '13:00', endTime: '17:30', category: 'san_tho', studentIds: [ids.c] },
      { teacherId: ids.gv, date: fut, startTime: '07:30', endTime: '11:00', category: 'san_tho', studentIds: [ids.b, ids.c] },
      { teacherId: ids.gv, date: past, startTime: '13:00', endTime: '19:00', category: 'xe_bay', studentIds: [ids.c] },
    ];
    const n0 = await prisma.notification.count();
    const dry = (await admin.post('/api/sessions/import-sheet').send({ items, dryRun: true }).expect(201)).body;
    expect(dry).toMatchObject({ dryRun: true, created: 0 });
    expect(dry.results.map((r: any) => r.ok)).toEqual([true, true, false]);
    expect(await prisma.session.count({ where: { date: dateToDb(past), category: 'san_tho', studentId: ids.c } })).toBe(0);
    const real = (await admin.post('/api/sessions/import-sheet').send({ items: items.slice(0, 2) }).expect(201)).body;
    expect(real.created).toBe(2);
    const s1 = await prisma.session.findUniqueOrThrow({ where: { id: real.results[0].sessionId } });
    expect(s1).toMatchObject({ category: 'san_tho', vehicleId: null, startTime: '13:00', studentId: ids.c, content: 'Nhập từ Google Sheet (LLV)' });
    const s2 = await prisma.session.findUniqueOrThrow({ where: { id: real.results[1].sessionId }, include: { participants: true } });
    expect(s2.participants.filter((p) => p.kind === 'participant').map((p) => p.studentId).sort()).toEqual([ids.b, ids.c].sort());
    expect(await prisma.notification.count()).toBe(n0);   // không báo ai
    const again = (await admin.post('/api/sessions/import-sheet').send({ items: items.slice(0, 2) }).expect(201)).body;
    expect(again.created).toBe(0); expect(again.results.every((r: any) => r.skipped)).toBe(true);
    // người không phải quản trị: bị chặn
    const st = await prisma.staff.create({ data: { fullName: 'Sắp Lịch Thử', role: 'sap_lich' } });
    await prisma.account.create({ data: { username: 'sl-nhap-sheet', passwordHash: hashPassword(PW), role: 'sap_lich', entityId: st.id } });
    const sl = request.agent(app.getHttpServer()); await sl.post('/api/auth/login').send({ username: 'sl-nhap-sheet', password: PW }).expect(200);
    await sl.post('/api/sessions/import-sheet').send({ items }).expect(403);
    // tạo buổi thường vẫn chặn thời điểm đã qua
    await admin.post('/api/sessions').send({ ...items[0], type: 'Thực hành', participantIds: [ids.c], vehicleId: ids.xe }).expect(400);
  });

  it('buổi DAT bị hủy: rước đã xếp quay về Chờ', async () => {
    const s3 = (await prisma.session.create({ data: { type: 'Thực hành', category: 'duong_truong', date: dateToDb(addDays(today, 3)), startTime: '13:00', endTime: '17:00', teacherId: ids.gv, vehicleId: ids.xe, studentId: ids.a } })).id;
    const r = (await post('/api/n8n/ghep-ruoc/chon', { request_id: rid(), hv_id: hv(ids.b), zalo_id: Z.b, ma_chuyen: `gr-${s3}-dd01`, lat: HOME_B.lat, lng: HOME_B.lng }).expect(200)).body;
    expect(r).toMatchObject({ ok: true, trang_thai: 'da_xep' });
    await admin.delete(`/api/sessions/${s3}?khong_bao=1`).expect(200);
    const list = (await admin.get('/api/ghep-ruoc-dat/rides?tab=cho').expect(200)).body;
    expect(list.find((x: any) => x.ma_ghep === r.ma_ghep)).toMatchObject({ trang_thai: 'cho', ghi_chu: expect.stringMatching(/cần xếp lại/) });
  });
});
