import { TEST_DB } from './test-db'; // phải import đầu tiên: đổi DATABASE_URL sang database _test
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.config';
import { hashPassword } from '../src/auth/auth.service';
import { addDays, dateToDb, dbToDate, nowVN, overlaps, toMinutes } from '../src/common/time';
import { BookingService } from '../src/booking/booking.service';
import { SessionsService } from '../src/sessions/sessions.service';
import { SheetSyncService, tabTitle } from '../src/sheets/sheet-sync.service';
import { SheetGocService } from '../src/sheets/sheet-goc.service';
import { N8nTuHuyService } from '../src/n8n/n8n-tu-huy.service';
import { SanThoPublicService } from '../src/booking/san-tho-public.service';
import { hvIdOf } from '../src/common/n8n-api';
import { gocSlots, gocRows } from '../src/common/sheet-goc';

/** Mọi khung giờ mời học viên phải đặt được thật, không trùng thầy, không trùng xe, kể cả với lịch làm việc chung trên Google Sheet (chỉ đọc). */
const PW = 'Mat-khau-test-1', SID = 'sheet-goc-thu-nghiem-0123456789', prisma = new PrismaClient();
let app: INestApplication, booking: BookingService, sessions: SessionsService, goc: SheetGocService, sync: SheetSyncService;
let admin: ReturnType<typeof request.agent>, sched: ReturnType<typeof request.agent>;
const today = nowVN().date, d = (n: number) => addDays(today, n), ids: Record<string, number> = {}, hv: number[] = [], T = ['Thầy Một', 'Thầy Hai', 'Thầy Ba', 'Thầy Bốn'], XE = ['65A-111.11', '65A-222.22', '65A-333.33', '65A-444.44'];
let seed = 20270102; const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
const grids: Record<string, string[][]> = {}, at = new Map<string, [string, number]>(); let down = false, writes = 0, reads = 0;
function newSheet() {
  for (const k of Object.keys(grids)) delete grids[k]; at.clear();
  for (let x = d(0); x <= d(70); x = addDays(x, 1)) {
    const title = tabTitle(+x.slice(5, 7), +x.slice(0, 4)), g = (grids[title] ??= [['', 'Buổi', ...T]]);
    at.set(x, [title, g.length]); ['Sáng', 'Chiều', 'Tối', ''].forEach((b, i) => g.push([i ? '' : `T2 (${+x.slice(8)}/${+x.slice(5, 7)})`, b, '', '', '', '']));
  }
}
const put = (date: string, row: 0 | 1 | 2 | 3, teacher: number, text: string) => { const [t, r] = at.get(date)!; grids[t][r + row][teacher + 2] = text; };
const anon = () => request(app.getHttpServer());
const tokenOf = async (id: number, cat: string) => new URL((await sched.get(`/api/san-tho-link/${id}?cat=${cat}`).expect(200)).body.url).searchParams.get('t')!;
const offers = async (t: string, cat: string, date: string): Promise<string[]> => ((await anon().get(`/api/san-tho-public/${t}/slots?cat=${cat}&date=${date}`).expect(200)).body.items as any[]).flatMap((w) => w.options.map((o: any) => o.slot));
const u = (id: number): any => ({ accountId: 0, role: 'hoc_vien', entityId: id, name: 'HV', username: 'x', superAdmin: false, modulePermissions: null });
/** Mọi ô được mời đều qua đúng bước kiểm tra lúc đặt. */
async function everyOfferIsBookable(id: number, t: string, cat: string, date: string) {
  const list = await offers(t, cat, date);
  for (const s of list) {
    const [teacher, vehicle, , start, end] = s.split('|'), slot = { teacher: +teacher, vehicle: +vehicle, date, start, end };
    expect({ s, e: await booking.checkSlot(prisma, id, slot, 120, 0, 0, cat) }).toEqual({ s, e: [] });
    await expect((booking as any).assertStudentPick(prisma, id, slot)).resolves.toBeUndefined();
  }
  return list;
}

beforeAll(async () => {
  process.env.WEB_ORIGIN = 'http://localhost:3000';
  const [{ db }] = await prisma.$queryRaw<{ db: string }[]>`SELECT DATABASE() AS db`;
  if (!/_test$/.test(db) || db !== TEST_DB) throw new Error(`Từ chối xóa dữ liệu: database hiện tại là "${db}".`);
  const tables = await prisma.$queryRaw<{ t: string }[]>`SELECT TABLE_NAME AS t FROM information_schema.tables WHERE table_schema = DATABASE() AND TABLE_NAME <> '_prisma_migrations'`;
  await prisma.$transaction(async (tx) => { await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 0'); try { for (const { t } of tables) await tx.$executeRawUnsafe(`TRUNCATE TABLE \`${t}\``); } finally { await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 1'); } }, { timeout: 60000, maxWait: 30000 });
  await prisma.dataVersion.create({ data: { moduleName: 'option:practice_config', entityId: 0, actionName: 'set', snapshot: { chuaCoLichLyThuyet: 'mo', datCanXongSanTho: false, sanThoLinkAuto: true } as any, accountId: 0 } });
  app = configureApp((await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication()); await app.init(); await app.listen(0);
  booking = app.get(BookingService); sessions = app.get(SessionsService); goc = app.get(SheetGocService); sync = app.get(SheetSyncService);
  const mk = async (fullName: string, role: string, username: string, specialty: string | null = null) => { const s = await prisma.staff.create({ data: { fullName, role, teacherType: role === 'giao_vien' ? 'Cả hai' : null, specialty } }); await prisma.account.create({ data: { username, passwordHash: hashPassword(PW), role, entityId: s.id } }); return s.id; };
  await mk('Quản trị', 'admin', 'qt'); await mk('Sắp lịch', 'sap_lich', 'sl');
  for (let i = 0; i < 4; i++) { ids[`t${i}`] = await mk(T[i], 'giao_vien', `gv${i}`, i === 3 ? 'C1' : 'B'); ids[`v${i}`] = (await prisma.vehicle.create({ data: { plateNumber: XE[i], licenseClass: i === 3 ? 'C1' : 'B' } })).id; }
  const row = (loai: string, so_luong: number, don_vi: string) => ({ id: loai, ten: loai, loai, so_luong, don_vi, bat_buoc: true });
  for (let i = 0; i < 10; i++) hv.push((await prisma.student.create({ data: { fullName: `Học Viên ${'Một Hai Ba Bốn Năm Sáu Bảy Tám Chín Mười'.split(' ')[i]}`, status: 'Đang học', licenseClass: 'B', curriculumSnapshot: { rows: [row('san_tho', 6, 'buoi'), row('sa_hinh', 6, 'buoi'), row('duong_truong', 20, 'gio')] } as any } })).id);
  admin = request.agent(app.getHttpServer()); await admin.post('/api/auth/login').send({ username: 'qt', password: PW }).expect(200);
  sched = request.agent(app.getHttpServer()); await sched.post('/api/auth/login').send({ username: 'sl', password: PW }).expect(200);
  newSheet();
  sync.client = { configured: () => true, serviceEmail: () => '', tabs: async () => { reads++; if (down) throw new Error('Google không phản hồi'); return Object.keys(grids).map((title) => ({ title, merges: [] })); }, values: async (_i, t) => grids[t].map((r) => [...r]), write: async () => { writes++; }, layout: async () => { writes++; }, writeNotes: async () => { writes++; }, notes: async () => [] };
});
afterAll(async () => { expect(writes).toBe(0); await app?.close(); await prisma.$disconnect(); });   // không có lệnh ghi sheet nào trong cả bộ kiểm thử

const buoi = (o: any) => prisma.session.create({ data: { type: 'Thực hành', category: 'san_tho', startTime: '07:30', endTime: '11:00', ...o, date: dateToDb(o.date), participants: { create: (o.hv ?? []).map((studentId: number) => ({ studentId, kind: 'participant' })) }, hv: undefined } as any });

describe('Gợi ý ghép nhóm', () => {
  it('không mời vào buổi nhóm khi thầy đã nghỉ, thầy không dạy hạng, hoặc xe hết hạn', async () => {
    const t = await tokenOf(hv[0], 'san_tho'), day = d(5);
    const ok = await buoi({ date: day, teacherId: ids.t0, vehicleId: ids.v0, hv: [hv[1]] });
    expect((await offers(t, 'san_tho', day)).some((s) => s.startsWith(`${ids.t0}|${ids.v0}|${day}|07:30`))).toBe(true);
    const leave = await prisma.teacherSlot.create({ data: { teacherId: ids.t0, slotType: 'unavailable', dateFrom: dateToDb(day), dateTo: dateToDb(day), timeFrom: '00:00', timeTo: '12:00', status: 'approved' } });
    expect((await offers(t, 'san_tho', day)).some((s) => s.startsWith(`${ids.t0}|`) && s.includes('|07:30|'))).toBe(false);
    await prisma.teacherSlot.delete({ where: { id: leave.id } });
    await prisma.vehicle.update({ where: { id: ids.v0 }, data: { inspectionExpiry: dateToDb(d(1)) } });
    expect((await offers(t, 'san_tho', day)).some((s) => s.startsWith(`${ids.t0}|`) && s.includes('|07:30|'))).toBe(false);
    await prisma.vehicle.update({ where: { id: ids.v0 }, data: { inspectionExpiry: null } });
    await prisma.session.update({ where: { id: ok.id }, data: { teacherId: ids.t3 } });
    expect((await offers(t, 'san_tho', day)).some((s) => s.startsWith(`${ids.t3}|`))).toBe(false);
    await prisma.session.delete({ where: { id: ok.id } });
  });
});

describe('Lịch làm việc chung (chỉ đọc)', () => {
  it('chưa bật: không đọc Google; đọc thử không lưu gì', async () => {
    const t = await tokenOf(hv[0], 'san_tho'), n = reads; await offers(t, 'san_tho', d(6)); expect(reads).toBe(n);
    put(d(6), 0, 0, 'DAT (7H30-17h30) Người Cũ Ngoài'); put(d(6), 3, 0, '11'); put(d(6), 3, 1, 'Xe lạ');
    const r = (await admin.post('/api/sheet-goc/xem-thu').send({ spreadsheetId: SID }).expect(201)).body;
    expect(r).toMatchObject({ busy: 2, cars: 1, unknownCars: ['Xe lạ'], unreadDays: [], unknownTeachers: [] });
    expect((await admin.get('/api/sheet-goc').expect(200)).body.enabled).toBe(false);
    await sched.get('/api/sheet-goc').expect(403);
  });
  it('bật: thầy và xe trên sheet không được mời; người đặt thẳng khung cũ cũng bị từ chối', async () => {
    const t = await tokenOf(hv[0], 'san_tho'), old = await offers(t, 'san_tho', d(6));
    await admin.put('/api/sheet-goc').send({ enabled: true, spreadsheetId: SID }).expect(200);
    const now = await offers(t, 'san_tho', d(6));
    expect(now.filter((s) => s.startsWith(`${ids.t0}|`)).map((s) => s.split('|')[3])).toEqual(['17:30']);   // thầy Một bận tới 17h30
    expect(now.some((s) => s.split('|')[1] === String(ids.v0) && !s.startsWith(`${ids.t0}|`))).toBe(false);   // xe 11 của thầy Một
    const gone = old.find((s) => s.startsWith(`${ids.t0}|`) && s.includes('|07:30|'))!;
    await expect(booking.createBooking(u(hv[0]), { hangMuc: 'san_tho', slot: gone })).rejects.toThrow(/không còn phù hợp/);
  });
  it('nhân viên vừa ghi thêm trên sheet sau khi học viên mở trang: lúc đặt đọc lại và từ chối', async () => {
    const t = await tokenOf(hv[0], 'san_tho'), s = (await offers(t, 'san_tho', d(7)))[0], [teacher, , , start] = s.split('|');
    put(d(7), start === '07:30' ? 0 : start === '13:00' ? 1 : 2, [0, 1, 2, 3].find((i) => ids[`t${i}`] === +teacher)!, 'DAT Khách Vãng Lai'); (goc as any).at -= 30_000;   // bản đang giữ đã quá 20 giây
    await expect(booking.createBooking(u(hv[0]), { hangMuc: 'san_tho', slot: s })).rejects.toThrow(/không còn phù hợp/);
  });
  it('không đọc được Google: không mời, không đặt, nói rõ lý do; đọc lại được thì mở lại', async () => {
    const t = await tokenOf(hv[0], 'san_tho'); down = true; (goc as any).at = 1;
    expect((await anon().get(`/api/san-tho-public/${t}/slots?cat=san_tho&date=${d(8)}`).expect(200)).body).toMatchObject({ items: [], message: expect.stringContaining('đối chiếu lịch') });
    await anon().get(`/api/san-tho-public/${t}/days?cat=san_tho`).expect(400);
    expect((await anon().post(`/api/san-tho-public/${t}/book-parts`).send({ cat: 'san_tho', parts: [`${d(8)}|sang`] }).expect(201)).body.results[0]).toMatchObject({ ok: false, message: expect.stringContaining('đối chiếu lịch') });
    const tuHuy: any = app.get(N8nTuHuyService); (goc as any).failAt = 0;   // API n8n: câu lý do, không phải lỗi 400
    expect(await tuHuy.buoiTrong({ hv_id: hvIdOf(hv[0]), loai: 'san_tho', tu_ngay: d(8), den_ngay: d(8) })).toMatchObject({ ok: true, duoc_chon: false, buoi_trong: [], ly_do_khong: expect.stringContaining('đối chiếu lịch') });
    (goc as any).failAt = 0; await goc.ensure(0);   // vẫn lỗi: không báo thêm lần nữa
    const bao = (title: string) => prisma.notification.groupBy({ by: ['recipientRole'], where: { title }, _count: true, orderBy: { recipientRole: 'asc' } }).then((r) => r.map((x) => [x.recipientRole, x._count]));
    expect(await bao('Tạm ngưng cho học viên chọn giờ')).toEqual([['admin', 1], ['sap_lich', 1]]); expect(await bao('Học viên đã chọn giờ lại được')).toEqual([]);
    down = false; (goc as any).failAt = 0; expect((await offers(t, 'san_tho', d(8))).length).toBeGreaterThan(0);
    expect(await bao('Học viên đã chọn giờ lại được')).toEqual([['admin', 1], ['sap_lich', 1]]);
    down = true; (goc as any).at = 1; (goc as any).failAt = 0; await goc.ensure(0); down = false; (goc as any).failAt = 0; await goc.ensure(0);   // hỏng lần khác trong ngày: báo lại
    expect(await bao('Tạm ngưng cho học viên chọn giờ')).toEqual([['admin', 2], ['sap_lich', 2]]); expect(await bao('Học viên đã chọn giờ lại được')).toEqual([['admin', 2], ['sap_lich', 2]]);
  });
  it('ngày đọc không ra trên sheet thì không mời ngày đó', async () => {
    const t = await tokenOf(hv[0], 'san_tho'), [tab, r] = at.get(d(9))!, old = grids[tab][r][0];
    for (let i = 0; i < 4; i++) grids[tab][r + i][1] = '?'; await goc.ensure(0);
    expect(await offers(t, 'san_tho', d(9))).toEqual([]);
    ['Sáng', 'Chiều', 'Tối', ''].forEach((b, i) => { grids[tab][r + i][1] = b; }); grids[tab][r][0] = old; await goc.ensure(0);
    expect((await offers(t, 'san_tho', d(9))).length).toBeGreaterThan(0);
  });
  it('nhân viên chép buổi của hệ thống lên sheet: vẫn ghép thêm người được', async () => {
    const day = d(9), s = await buoi({ date: day, teacherId: ids.t1, vehicleId: ids.v1, hv: [hv[1]] });
    put(day, 0, 1, '7h30-11h | Sân thô | Học Viên Hai | 01/01/2000 | B | 0900000000'); await goc.ensure(0);
    expect(await offers(await tokenOf(hv[0], 'san_tho'), 'san_tho', day)).toContain(`${ids.t1}|${ids.v1}|${day}|07:30|11:00`);
    put(day, 0, 1, 'DAT 7h30-11h Một Người Khác'); await goc.ensure(0);
    expect((await offers(await tokenOf(hv[0], 'san_tho'), 'san_tho', day)).some((x) => x.startsWith(`${ids.t1}|`) && x.includes('|07:30|'))).toBe(false);
    await prisma.session.delete({ where: { id: s.id } });
  });
});

describe('Ghép rước DAT', () => {
  it('chỉ mời chuyến mà học viên vào được thật', async () => {
    const day = d(6), s = await buoi({ date: day, category: 'duong_truong', teacherId: ids.t1, vehicleId: ids.v1, hv: [hv[1]] }), san = app.get(SanThoPublicService);
    expect(await san.vaoDuocBuoiDat(hv[0], s)).toBe(true);
    put(day, 0, 1, 'DAT Khách Vãng Lai'); await goc.ensure(0); expect(await san.vaoDuocBuoiDat(hv[0], s)).toBe(false);
    put(day, 0, 1, ''); await goc.ensure(0); expect(await san.vaoDuocBuoiDat(hv[0], s)).toBe(true);
    await prisma.session.delete({ where: { id: s.id } });
  });
});

describe('Thử ngẫu nhiên: mời gì đặt được nấy', () => {
  for (const cat of ['san_tho', 'sa_hinh', 'duong_truong'] as const) it(`${cat}: mọi khung được mời đều đặt được, nhiều người đặt cùng lúc không trùng`, async () => {
    await prisma.sessionParticipant.deleteMany(); await prisma.session.deleteMany(); await prisma.request.deleteMany(); await prisma.teacherSlot.deleteMany(); newSheet();
    const text = ['DAT (7H30-17h30) Người A', 'Sân Thô 7h30-11h Người B', 'NGHỈ', 'CẢM ỨNG', 'DAT 13h-20h30 Người C', '7h30-11h | KDC | Người D | 01/01/2000 | B | 0900000009'], G = [['07:30', '11:00'], ['13:00', '17:00'], ['17:30', '20:30']];
    const lo = 3, hi = 8;
    for (let n = lo; n <= hi; n++) for (let i = 0; i < 4; i++) { for (const p of [0, 1, 2] as const) if (!rnd(6)) put(d(n), p, i, text[rnd(text.length)]); if (rnd(3)) put(d(n), 3, i, XE[rnd(4)].slice(-2)); }
    for (let k = 0; k < 8; k++) { const [startTime, endTime] = G[rnd(3)], c = { date: d(lo + rnd(hi - lo + 1)), teacherId: ids[`t${rnd(4)}`], vehicleId: ids[`v${rnd(4)}`] }; const clash = (await prisma.session.findMany({ where: { date: dateToDb(c.date), startTime }, include: { participants: true } })).some((x) => x.teacherId === c.teacherId || x.vehicleId === c.vehicleId || x.participants.some((p) => p.studentId === hv[8 + (k % 2)])); if (!clash) await buoi({ ...c, startTime, endTime, category: cat, hv: [hv[8 + (k % 2)]] }).catch(() => undefined); }
    for (let k = 0; k < 4; k++) await prisma.teacherSlot.create({ data: { teacherId: ids[`t${rnd(4)}`], slotType: 'unavailable', dateFrom: dateToDb(d(lo + rnd(6))), dateTo: dateToDb(d(hi)), timeFrom: '12:00', timeTo: '17:30', status: 'approved' } });
    await goc.ensure(0);
    const before = new Set((await prisma.session.findMany({ select: { id: true } })).map((x) => x.id)), toks = await Promise.all(hv.slice(0, 8).map((id) => tokenOf(id, cat)));
    let seen = 0, booked = 0;
    for (let n = lo; n <= hi; n++) seen += (await everyOfferIsBookable(hv[0], toks[0], cat, d(n))).length;
    expect(seen).toBeGreaterThan(10);
    for (let i = 0; i < 6; i++) {   // đặt thật một khung bất kỳ trong danh sách: phải được ngay
      const day = d(lo + rnd(hi - lo + 1)), list = await everyOfferIsBookable(hv[i], toks[i], cat, day); if (!list.length) continue;
      const r = await booking.createBooking(u(hv[i]), { hangMuc: cat, slot: list[rnd(list.length)] }, { auto: true, maxPending: 10 }); expect(await booking.autoApprove(r.id)).toMatchObject({ ok: true }); booked++;
    }
    expect(booked).toBeGreaterThan(2);
    const parts = [`${d(lo)}|sang`, `${d(lo + 1)}|chieu`, `${d(hi)}|toi`];
    await Promise.all(toks.map((t) => anon().post(`/api/san-tho-public/${t}/book-parts`).send({ cat, parts }).expect(201)));   // 8 người cùng bấm ba buổi giống nhau
    const mine = await prisma.session.findMany({ where: { id: { notIn: [...before] } } }); expect(mine.length).toBeGreaterThanOrEqual(booked);
    const conf = (await (sessions as any).findConflicts(today)) as any[]; expect(conf).toEqual([]);
    for (const s of mine) { const x = dbToDate(s.date), hit = (f: string, t: string) => overlaps(toMinutes(s.startTime), toMinutes(s.endTime), toMinutes(f), toMinutes(t)); expect(gocSlots(s.teacherId!, x).some((b) => hit(b.timeFrom, b.timeTo))).toBe(false); expect(gocRows(x).some((b) => b.vehicleId === s.vehicleId && hit(b.start, b.end))).toBe(false); }
  }, 120_000);
});
