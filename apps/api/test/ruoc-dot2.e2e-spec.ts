import { TEST_DB } from './test-db'; // phải import đầu tiên: đổi DATABASE_URL sang database _test
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.config';
import { hashPassword } from '../src/auth/auth.service';
import { addDays, dateToDb, nowVN } from '../src/common/time';
import { PickupRouteService } from '../src/sessions/pickup-route.service';
import { PickupService } from '../src/sessions/pickup.service';

/**
 * Ghép rước học viên tỉnh, đợt 2–3 (27/12/2026): giờ học thật của buổi DAT, chặng về, tuyến DAT (a/b/c), tự gỡ + báo khi buổi DAT / buổi học đổi,
 * R4 nhận XR-…, API n8n khong-can / ve-sau / ngay-co-xe, câu hỏi về hôm sau, cảnh báo rước lúc đặt buổi.
 */
const PW = 'Mat-khau-test-1', KEY = 'khoa-thu-nghiem-n8n-123456';
const prisma = new PrismaClient();
let app: INestApplication, sched: ReturnType<typeof request.agent>, admin: ReturnType<typeof request.agent>;
const ids: Record<string, number> = {};
const L = addDays(nowVN().date, 5), L1 = addDays(L, 1);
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
let rq = 0; const rid = () => `req-xr-${Date.now()}-${++rq}`;
const dat = (date: string, start: string, end: string, teacherId: number, vehicleId: number, studentId: number, destination: string | null = null) =>
  prisma.session.create({ data: { date: dateToDb(date), startTime: start, endTime: end, type: 'Thực hành', category: 'duong_truong', teacherId, vehicleId, studentId, destination, participants: { create: [{ studentId, kind: 'participant' }] } } });
const sanTho = (date: string, start: string, end: string, studentId: number) =>
  prisma.session.create({ data: { date: dateToDb(date), startTime: start, endTime: end, type: 'Thực hành', category: 'san_tho', studentId, participants: { create: [{ studentId, kind: 'participant' }] } } });
const req = async (studentId: number, chieu: 'di' | 've', sourceId?: number) => prisma.pickupRequest.findFirstOrThrow({ where: { studentId, chieu, ...(sourceId ? { sourceId } : {}) } });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const w1 = async (studentId: number) => { await sleep(300); return w1now(studentId); };
const w1now = async (studentId: number) => (await prisma.xacNhanLich.findMany({ where: { studentId, suKien: 'ghep_ruoc' }, orderBy: { id: 'asc' } })).map((r) => ({ ...(r.payload as any), _nextAt: r.nextAt }));
const queue = async () => (await sched.get('/api/pickup/queue').expect(200)).body;

beforeAll(async () => {
  process.env.WEB_ORIGIN = 'http://localhost:3000';
  await truncateAll();
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = configureApp(mod.createNestApplication());
  await app.init(); await app.listen(0);
  const mkStaff = async (fullName: string, role: string, username: string, extra: any = {}) => {
    const s = await prisma.staff.create({ data: { fullName, role, ...extra } });
    await prisma.account.create({ data: { username, passwordHash: hashPassword(PW), role, entityId: s.id } });
    return s.id;
  };
  await mkStaff('Quản trị', 'admin', 'admin', { superAdmin: true });
  await mkStaff('Sắp lịch', 'sap_lich', 'sl1');
  admin = request.agent(app.getHttpServer()); await admin.post('/api/auth/login').send({ username: 'admin', password: PW }).expect(200);
  sched = request.agent(app.getHttpServer()); await sched.post('/api/auth/login').send({ username: 'sl1', password: PW }).expect(200);
  await admin.put('/api/n8n-hook/key').send({ key: KEY }).expect(200);
  await admin.put('/api/n8n-rules').send({ loaiBat: { ghep_ruoc: true } }).expect(200);
  ids.gv = (await prisma.staff.create({ data: { fullName: 'Thầy Chín', role: 'giao_vien', teacherType: 'Cả hai', specialty: 'B', phone: '0909000111' } })).id;
  ids.gv2 = (await prisma.staff.create({ data: { fullName: 'Thầy Mười', role: 'giao_vien', teacherType: 'Cả hai', specialty: 'B', phone: '0909000222' } })).id;
  ids.xe = (await prisma.vehicle.create({ data: { plateNumber: '65C-201.18', licenseClass: 'B' } })).id;
  ids.xe2 = (await prisma.vehicle.create({ data: { plateNumber: '65C-202.28', licenseClass: 'B' } })).id;
  const km = (n: number) => ({ rows: [{ id: 'duong_truong', ten: 'DAT', loai: 'duong_truong', so_luong: n, don_vi: 'km', bat_buoc: true }] });
  const mk = async (fullName: string, phone: string, province: string | null, cur: any = null, address = '') => (await prisma.student.create({ data: { fullName, status: 'Đang học', licenseClass: 'B', phone, province, address, ...(cur ? { curriculumSnapshot: cur } : {}), data: { theory: { startDate: addDays(L, -40), endDate: addDays(L, -10) } } as any } })).id;
  ids.a = await mk('HV Lái A', '0955777001', null, km(810));
  ids.a2 = await mk('HV Lái A2', '0955777002', null, km(810));
  ids.p = await mk('HV Trà Vinh P', '0955777003', 'Trà Vinh', null, 'Ấp 1, Trà Vinh');
  await prisma.zaloContact.create({ data: { userId: '4203173465690439003', studentId: ids.p, following: true } });
  ids.st = (await sanTho(L, '15:30', '17:00', ids.p)).id;
  ids.dat1 = (await dat(L, '07:30', '09:30', ids.gv, ids.xe, ids.a)).id;   // tuyến mở (chưa ghi điểm đến)
});
afterAll(async () => { await app?.close(); await prisma.$disconnect(); });

describe('Ghép rước đợt 2–3', () => {
  it('mỗi buổi sân thô có 2 chặng; chặng đi được đề xuất buổi DAT tuyến mở (bước b)', async () => {
    const q = await queue();
    const di = q.items.find((x: any) => x.studentId === ids.p && x.chieu === 'di'), ve = q.items.find((x: any) => x.studentId === ids.p && x.chieu === 've');
    expect(di).toBeTruthy(); expect(ve).toBeTruthy();
    expect(di.proposal).toMatchObject({ sessionId: ids.dat1, mode: 'b', sameDay: true });
    expect(q.pendingReturn).toBeGreaterThanOrEqual(1);
  });

  it('ghép vào tuyến mở: đặt điểm đến = tỉnh, báo học viên DAT tuyến mới; W1 có hậu tố -di-; buổi DAT kéo dài giờ thầy bận', async () => {
    const r = await sched.post(`/api/pickup/${(await req(ids.p, 'di')).id}/assign`).send({ datSessionId: ids.dat1 }).expect(201);
    expect(r.body.setRoute).toBe(true);
    const s = await prisma.session.findUniqueOrThrow({ where: { id: ids.dat1 } });
    expect(s.destination).toBe('Trà Vinh'); expect(s.endTime).toBe('12:50');   // 09:30 + 200 phút (Trà Vinh 100 phút một chiều)
    const n = await prisma.notification.findFirst({ where: { recipientRole: 'hoc_vien', recipientId: ids.a, title: 'Tuyến buổi DAT' } });
    expect(n?.message).toContain('Trà Vinh'); expect(n?.message).toContain('không đổi');
    const w = await w1(ids.p);
    expect(w).toHaveLength(1); expect(w[0]).toMatchObject({ hanh_dong: 'da_xep', chieu: 'di', don_truoc_ngay: false, gio_tra: null });
    expect(w[0].ma_viec).toMatch(/:XR\d+-di-da_xep-/);
  });

  it('kịch bản 16: học viên DAT thấy giờ học thật (tóm tắt, API 6), thầy bận tới giờ có rước', async () => {
    const t = (await get(`/api/n8n/hoc-vien/tom-tat?hv_id=${hv(ids.a)}`).expect(200)).body;
    expect(t.cac_buoi.find((b: any) => b.loai === 'dat')).toMatchObject({ bat_dau: '07:30', ket_thuc: '09:30', ket_thuc_thay: '12:50', phut_ruoc: 200 });
    const b = (await get(`/api/n8n/buoi-hoc?ngay=${L}`).expect(200)).body.buoi.find((x: any) => x.hv_id === hv(ids.a) && x.loai === 'dat');
    expect(b).toMatchObject({ ket_thuc: '09:30', ket_thuc_thay: '12:50', phut_ruoc: 200 }); expect(b.tin_nhan).toContain('07:30–09:30');
    expect(await prisma.notification.count({ where: { recipientRole: 'hoc_vien', recipientId: ids.a, title: { contains: 'Lịch' } } })).toBe(0);   // không gửi lại tin lịch cho học viên DAT
  });

  it('chặng về: chỉ buổi DAT bắt đầu sau giờ học xong; ghép xong có ruoc_ve, trạng thái 2 chặng, dòng tra_ruoc', async () => {
    ids.dat2 = (await dat(L, '17:30', '19:30', ids.gv2, ids.xe2, ids.a2, 'Trà Vinh')).id;
    const veId = (await req(ids.p, 've')).id;
    const c = (await sched.get(`/api/pickup/${veId}/candidates`).expect(200)).body.items;
    expect(c.find((x: any) => x.sessionId === ids.dat2)).toMatchObject({ ok: true, mode: 'a' });
    expect(c.find((x: any) => x.sessionId === ids.dat1)?.ok).not.toBe(true);   // buổi sáng: chưa học xong
    await sched.post(`/api/pickup/${veId}/assign`).send({ datSessionId: ids.dat2 }).expect(201);
    const w = (await w1(ids.p)).filter((x) => x.chieu === 've');
    expect(w[0]).toMatchObject({ hanh_dong: 'da_xep', chieu: 've', gio_don: '19:30', gio_tra: '21:10', gio_ve: null, ve_sau_ngay: false }); expect(w[0].ma_viec).toMatch(/-ve-da_xep-/);
    const t = (await get(`/api/n8n/hoc-vien/tom-tat?hv_id=${hv(ids.p)}`).expect(200)).body.cac_buoi.find((x: any) => x.loai === 'san_tho');
    expect(t.ruoc).toMatchObject({ chieu: 'di' }); expect(t.ruoc_ve).toMatchObject({ chieu: 've', gio_tra: '21:10' }); expect(t.ruoc_trang_thai).toEqual({ di: 'da_ghep', ve: 'da_ghep', da_nhan: false });
    const rows = (await get(`/api/n8n/buoi-hoc?ngay=${L}`).expect(200)).body.buoi.filter((x: any) => x.hv_id === hv(ids.p));
    expect(rows.find((x: any) => x.loai === 'tra_ruoc')).toMatchObject({ bat_dau: '19:30', ket_thuc: '21:10', ruoc_ve: { chieu: 've' } });
    expect(rows.find((x: any) => x.loai === 'san_tho').ruoc_ve).toMatchObject({ chieu: 've' });
    const tin = await prisma.notification.findFirst({ where: { recipientRole: 'giao_vien', recipientId: ids.gv2 }, orderBy: { id: 'desc' } });
    expect(tin?.message).toContain('chở về');
  });

  it('kịch bản 18: đổi xe buổi DAT có rước → W1 da_sua có xe mới, ghép giữ nguyên', async () => {
    const xe3 = (await prisma.vehicle.create({ data: { plateNumber: '65C-303.38', licenseClass: 'B' } })).id;
    await prisma.session.update({ where: { id: ids.dat2 }, data: { vehicleId: xe3 } });
    await queue();   // mở trang: đối chiếu
    const s = (await w1(ids.p)).filter((x) => x.chieu === 've' && x.hanh_dong === 'da_sua');
    expect(s).toHaveLength(1); expect(s[0].xe).toBe('65C-303.38');
    expect((await req(ids.p, 've')).datSessionId).toBe(ids.dat2);
  });

  it('kịch bản 30: R4 nhận XR-… (đã nhận, xin đổi giờ)', async () => {
    const di = await req(ids.p, 'di'), code = `XR-${String(di.id).padStart(6, '0')}`;
    expect((await post('/api/n8n/ghep-ruoc/tra-loi', { request_id: rid(), hv_id: hv(ids.p), ma_ghep: code, tra_loi: 'dong_y' }).expect(200)).body).toMatchObject({ ok: true, trang_thai: 'da_xep', ma_ghep: code });
    await post('/api/n8n/ghep-ruoc/tra-loi', { request_id: rid(), hv_id: hv(ids.p), ma_ghep: code, tra_loi: 'doi_gio', ly_do: 'đón trễ 30 phút' }).expect(200);
    const it = (await queue()).items.find((x: any) => x.id === di.id);
    expect(it.daNhan).toBeTruthy(); expect(it.xinDoi).toMatchObject({ loai: 'gio', noiDung: 'đón trễ 30 phút' });
    await post('/api/n8n/ghep-ruoc/tra-loi', { request_id: rid(), hv_id: hv(ids.a), ma_ghep: code, tra_loi: 'dong_y' }).expect(404);   // không phải của mình
  });

  it('kịch bản 17: buổi DAT bị xóa → chặng đi tự gỡ, W1 da_huy gửi chậm (sau tin đổi / hủy buổi), cờ cần ghép lại', async () => {
    await sched.delete(`/api/sessions/${ids.dat1}`).expect(200);
    const di = await req(ids.p, 'di');
    expect(di.datSessionId).toBeNull(); expect((di.meta as any)?.canGhepLai).toContain('ghép lại');
    const h = (await w1(ids.p)).filter((x) => x.chieu === 'di' && x.hanh_dong === 'da_huy');
    expect(h).toHaveLength(1); expect(new Date(h[0]._nextAt).getTime()).toBeGreaterThan(Date.now() + 20_000);
    expect((await queue()).items.find((x: any) => x.id === di.id)).toMatchObject({ planned: false });
  });

  it('kịch bản 28: n8n báo học viên tự về → gỡ chặng về, trả lại giờ buổi DAT, không ghép lại', async () => {
    const r = (await post('/api/n8n/ruoc/khong-can', { request_id: rid(), hv_id: hv(ids.p), ma_buoi: `st-${hv(ids.p)}-${L.replace(/-/g, '')}-1530`, chieu: 've' }).expect(200)).body;
    expect(r).toMatchObject({ ok: true, da_go: ['ve'] });
    expect((await prisma.session.findUniqueOrThrow({ where: { id: ids.dat2 } })).endTime).toBe('19:30');
    const ve = await req(ids.p, 've'); expect(ve.datSessionId).toBeNull(); expect((ve.meta as any)?.tuLo).toBe(true);
    expect((await w1(ids.p)).filter((x) => x.chieu === 've' && x.hanh_dong === 'da_huy')).toHaveLength(1);
    const t = (await get(`/api/n8n/hoc-vien/tom-tat?hv_id=${hv(ids.p)}`).expect(200)).body.cac_buoi.find((x: any) => x.loai === 'san_tho');
    expect(t.ruoc_trang_thai.ve).toBe('tu_ve');
    await post('/api/n8n/ruoc/khong-can', { request_id: rid(), hv_id: hv(ids.p), ma_buoi: 'st-xx-20990101-0700' }).expect(404);
  });

  it('kịch bản 31: buổi DAT đã chốt tuyến tỉnh khác không bao giờ được đề xuất', async () => {
    ids.st2 = (await sanTho(L1, '13:00', '14:30', ids.p)).id;
    ids.dat3 = (await dat(L1, '07:00', '09:00', ids.gv, ids.xe, ids.a, 'Cần Thơ')).id;
    await queue();   // mở trang: hệ thống tạo yêu cầu rước cho buổi mới
    const c = (await sched.get(`/api/pickup/${(await req(ids.p, 'di', ids.st2)).id}/candidates`).expect(200)).body.items.find((x: any) => x.sessionId === ids.dat3);
    expect(c).toMatchObject({ ok: false, mode: null }); expect(c.reasons.join(' ')).toContain('tuyến Cần Thơ');
  });

  it('kịch bản 25: không có buổi DAT phù hợp → gợi ý xếp DAT mới cho học viên đang chờ DAT; bấm một lần là xếp DAT + ghép', async () => {
    await prisma.session.delete({ where: { id: ids.dat3 } });
    await prisma.session.delete({ where: { id: ids.dat2 } });   // buổi DAT tối hôm trước (tuyến Trà Vinh) cũng bỏ: không còn chuyến nào
    await queue();
    const id = (await req(ids.p, 'di', ids.st2)).id;
    const o = (await sched.get(`/api/pickup-route/${id}/options`).expect(200)).body;
    expect(o.hasAB).toBe(false); expect(o.newDat.length).toBeGreaterThan(0);
    const pick = o.newDat[0];
    expect([ids.a, ids.a2]).toContain(pick.studentId);
    const r = await sched.post(`/api/pickup-route/${id}/new-dat`).send({ studentId: pick.studentId, teacherId: pick.teacherId, vehicleId: pick.vehicleId, date: pick.date, start: pick.start }).expect(201);
    const s = await prisma.session.findUniqueOrThrow({ where: { id: r.body.datSessionId } });
    expect(s).toMatchObject({ destination: 'Trà Vinh', category: 'duong_truong', studentId: pick.studentId });
    expect((await prisma.pickupRequest.findUniqueOrThrow({ where: { id } })).datSessionId).toBe(s.id);
  });

  it('kịch bản 29: ngày có xe đi / về cho học viên tỉnh, không lộ học viên khác', async () => {
    const r = (await get(`/api/n8n/ruoc/ngay-co-xe?hv_id=${hv(ids.p)}&loai=san_tho&tu=${L}&den=${L1}`).expect(200)).body;
    expect(r).toMatchObject({ hv_id: hv(ids.p), tinh: 'Trà Vinh', loai: 'san_tho' });
    expect(r.ngay).toHaveLength(2); expect(r.ngay[0].khung.map((k: any) => k.khung)).toEqual(['sang', 'chieu', 'toi']);
    for (const k of r.ngay.flatMap((x: any) => x.khung)) { expect(typeof k.co_xe_di).toBe('boolean'); expect([null, 'a', 'b', 'c']).toContain(k.cach_di); }
    expect(JSON.stringify(r)).not.toMatch(/HV Lái|0955777001|0955777002/);
    const near = (await get(`/api/n8n/ruoc/ngay-co-xe?hv_id=${hv(ids.a)}&loai=san_tho`).expect(200)).body;
    expect(near.ngay).toEqual([]); expect(near.ly_do).toBeTruthy();
    await get(`/api/n8n/ruoc/ngay-co-xe?hv_id=${hv(ids.p)}&tu=${L}&den=${addDays(L, 20)}`).expect(400);
  });

  it('kịch bản 27: chặng về không có chuyến → W1 hoi_ve_sau (một lần); học viên chọn về hôm sau', async () => {
    ids.st3 = (await sanTho(addDays(nowVN().date, 1), '13:00', '14:30', ids.p)).id;   // học ngày mai, không có buổi DAT nào chở về
    await queue();
    await sleep(300);
    const sent = await app.get(PickupService).askReturnNextDay(ids.p, true);
    expect(sent).toBe(1);
    expect(await app.get(PickupService).askReturnNextDay(ids.p, true)).toBe(0);   // chỉ hỏi một lần
    const h = (await w1(ids.p)).filter((x) => x.kieu === 'hoi_ve_sau');
    expect(h).toHaveLength(1); expect(h[0]).toMatchObject({ hanh_dong: 'hoi', lua_chon: ['ve_hom_sau', 'tu_ve'], buoi_hoc: { loai: 'san_tho', bat_dau: '13:00', ket_thuc: '14:30' } });
    expect(h[0].ma_viec).toMatch(/-ve-hoi_ve_sau-/); expect(h[0].hom_sau_co_hoc).toBeNull();
    const r = (await post('/api/n8n/ruoc/ve-sau', { request_id: rid(), hv_id: hv(ids.p), ma_ghep: h[0].ma_ghep_ve, lua_chon: 've_hom_sau' }).expect(200)).body;
    expect(r).toEqual({ ok: true, lua_chon: 've_hom_sau', ngay_ve: addDays(nowVN().date, 2) });
    // hôm sau còn buổi sân thô → trang nhân viên gợi ý về hôm sau (chặng về của buổi ngày mai, trước khi học viên chọn)
    ids.st4 = (await sanTho(addDays(nowVN().date, 2), '08:00', '09:30', ids.p)).id;
    await post('/api/n8n/ruoc/ve-sau', { request_id: rid(), hv_id: hv(ids.p), ma_buoi: `st-${hv(ids.p)}-${addDays(nowVN().date, 2).replace(/-/g, '')}-0800`, lua_chon: 'tu_ve' }).expect(200);
    const it = (await queue()).items.find((x: any) => x.chieu === 've' && x.date === addDays(nowVN().date, 1) && x.studentId === ids.p);
    expect(it.veHomSau).toBe(true); expect(it.hocHomSau).toBe('Sân thô 08:00');   // hôm sau còn học: gợi ý ở lại
    const c = (await sched.get(`/api/pickup/${it.id}/candidates`).expect(200)).body;
    expect(c.request.returnDate).toBe(addDays(nowVN().date, 2));
  });

  it('kịch bản 24: buổi sân thô bị hủy → chặng đã ghép tự gỡ, trả lại giờ buổi DAT, báo hủy', async () => {
    const di = await req(ids.p, 'di', ids.st2); const dsId = di.datSessionId!;
    const before = (await prisma.session.findUniqueOrThrow({ where: { id: dsId } })).endTime;
    await sched.delete(`/api/sessions/${ids.st2}`).expect(200);
    expect(await prisma.pickupRequest.count({ where: { sourceId: ids.st2 } })).toBe(0);
    const after = (await prisma.session.findUniqueOrThrow({ where: { id: dsId } })).endTime;
    expect(after < before).toBe(true);
    expect((await w1(ids.p)).filter((x) => x.hanh_dong === 'da_huy' && x.ma_ghep === `XR-${String(di.id).padStart(6, '0')}`)).toHaveLength(1);
  });

  it('cảnh báo rước lúc đặt buổi: học viên tỉnh có / chưa có chuyến; học viên không ở tỉnh thì không áp dụng', async () => {
    const route = app.get(PickupRouteService);
    const none = await route.canhBao(ids.p, { kind: 'san_tho', date: addDays(L, 10), start: '15:30', end: '17:00' });
    expect(none).toEqual({ can_ruoc: true, co_chuyen: false, co_chuyen_ve: false, loi_nhan: 'Trung tâm sẽ sắp xe rước và báo lại bạn qua Zalo.' });
    await dat(addDays(L, 10), '07:30', '09:30', ids.gv, ids.xe, ids.a, 'Trà Vinh');
    expect((await route.canhBao(ids.p, { kind: 'san_tho', date: addDays(L, 10), start: '15:30', end: '17:00' })).co_chuyen).toBe(true);
    expect(await route.canhBao(ids.a, { kind: 'san_tho', date: addDays(L, 10), start: '15:30', end: '17:00' })).toEqual({ can_ruoc: false, co_chuyen: null, co_chuyen_ve: null, loi_nhan: null });
    expect((await route.canhBao(ids.p, { kind: null, date: addDays(L, 10), start: '15:30', end: '17:00' })).can_ruoc).toBe(false);   // sa hình / DAT: không rước
  });
});
