import { TEST_DB } from './test-db'; // phải import đầu tiên: đổi DATABASE_URL sang database _test
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.config';
import { hashPassword } from '../src/auth/auth.service';
import { addDays, dateToDb, dbToDate, nowVN } from '../src/common/time';
import { SheetSyncService } from '../src/sheets/sheet-sync.service';
import { SettingsService } from '../src/common/settings.service';
import { BookingService } from '../src/booking/booking.service';
import type { SheetsApi } from '../src/sheets/google-sheets.client';

const PW = 'Mat-khau-test-1';
const prisma = new PrismaClient();
let app: INestApplication;
const d = (n: number) => addDays(nowVN().date, n);
const ids: Record<string, number> = {};
const anon = () => request(app.getHttpServer());
async function truncateAll() {
  const [{ db }] = await prisma.$queryRaw<{ db: string }[]>`SELECT DATABASE() AS db`;
  if (!/_test$/.test(db) || db !== TEST_DB) throw new Error(`Từ chối xóa dữ liệu: database hiện tại là "${db}".`);
  const tables = await prisma.$queryRaw<{ t: string }[]>`SELECT TABLE_NAME AS t FROM information_schema.tables WHERE table_schema = DATABASE() AND TABLE_NAME <> '_prisma_migrations'`;
  await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 0');
    try { for (const { t } of tables) await tx.$executeRawUnsafe(`TRUNCATE TABLE \`${t}\``); } finally { await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 1'); }
  }, { timeout: 60000, maxWait: 30000 });
}
let sched: ReturnType<typeof request.agent>;
const row = (loai: string, so_luong: number, don_vi: string) => ({ id: loai, ten: loai, loai, so_luong, don_vi, bat_buoc: true });
const tokenOf = async (studentId: number, cat: string) => new URL((await sched.get(`/api/san-tho-link/${studentId}?cat=${cat}`).expect(200)).body.url).searchParams.get('t')!;

beforeAll(async () => {
  process.env.WEB_ORIGIN = 'http://localhost:3000';
  await truncateAll();
  await prisma.dataVersion.create({ data: { moduleName: 'option:practice_config', entityId: 0, actionName: 'set', snapshot: { chuaCoLichLyThuyet: 'mo', datCanXongSanTho: false } as any, accountId: 0 } });   // các test cũ dùng học viên chưa có lịch lý thuyết (R1 mặc định đóng)
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = configureApp(mod.createNestApplication());
  await app.init(); await app.listen(0);
  const mk = async (fullName: string, role: string, username: string) => {
    const s = await prisma.staff.create({ data: { fullName, role, teacherType: role === 'giao_vien' ? 'Cả hai' : null, specialty: role === 'giao_vien' ? 'B' : null } });
    await prisma.account.create({ data: { username, passwordHash: hashPassword(PW), role, entityId: s.id } });
    return s.id;
  };
  ids.sched = await mk('Sắp lịch', 'sap_lich', 'sl1'); ids.t1 = await mk('Thầy Một', 'giao_vien', 'gv1'); ids.t2 = await mk('Thầy Hai', 'giao_vien', 'gv2');
  for (const [k, plate] of [['v1', '65A-111.11'], ['v2', '65A-222.22'], ['v3', '65A-333.33']]) ids[k] = (await prisma.vehicle.create({ data: { plateNumber: plate, licenseClass: 'B' } })).id;
  const snap = { rows: [row('san_tho', 3, 'buoi'), row('sa_hinh', 2, 'buoi'), row('duong_truong', 10, 'gio')] };
  const hv = async (name: string, extra: Record<string, any> = {}) => (await prisma.student.create({ data: { fullName: name, status: 'Đang học', licenseClass: 'B', curriculumSnapshot: snap as any, ...extra } })).id;
  ids.a = await hv('HV Link A'); ids.b = await hv('HV Link B'); ids.tinh = await hv('HV Ở Tỉnh', { province: 'Cà Mau', address: '12 Lý Thường Kiệt, Cà Mau' }); ids.nha = await hv('HV Gần');
  sched = request.agent(app.getHttpServer());
  await sched.post('/api/auth/login').send({ username: 'sl1', password: PW }).expect(200);
});
afterAll(async () => { await app?.close(); await prisma.$disconnect(); });

describe('Link đăng ký SA HÌNH (1-1) và DAT: cùng luồng với sân thô, tự xếp luôn', () => {
  for (const [cat, page] of [['sa_hinh', 'dang-ky-sa-hinh'], ['duong_truong', 'dang-ky-dat']] as const) {
    it(`${cat}: link riêng mở đúng trang; chọn buổi → xếp luôn (chính thức), một học viên một buổi`, async () => {
      const link = (await sched.get(`/api/san-tho-link/${ids.a}?cat=${cat}`).expect(200)).body;
      expect(link.url).toMatch(new RegExp(`^http://localhost:3000/admin/${page}\\?t=`));
      const t = await tokenOf(ids.a, cat);
      const info = (await anon().get(`/api/san-tho-public/${t}?cat=${cat}`).expect(200)).body;
      expect(info).toMatchObject({ state: 'open', auto: true });
      const days = (await anon().get(`/api/san-tho-public/${t}/days?cat=${cat}`).expect(200)).body.days as any[];
      expect(days.length).toBeGreaterThan(0);
      const day = days[days.length - 1], start = day.items[0].start, part = start < '12:00' ? 'sang' : start < '17:00' ? 'chieu' : 'toi';
      const r = (await anon().post(`/api/san-tho-public/${t}/book-parts`).send({ cat, parts: [`${day.date}|${part}`] }).expect(201)).body;
      expect(r.results[0]).toMatchObject({ ok: true, official: true });
      const s = await prisma.session.findFirstOrThrow({ where: { category: cat, date: dateToDb(day.date) }, include: { participants: true } });
      expect(s.type).toBe('Thực hành'); expect(s.teacherId).toBeTruthy(); expect(s.vehicleId).toBeTruthy();
      expect([...new Set([s.studentId, ...s.participants.filter((p) => p.kind === 'participant').map((p) => p.studentId)].filter(Boolean))]).toEqual([ids.a]);
      // sa hình 1-1: học viên khác không vào buổi này. DAT: học viên CÙNG HẠNG chọn cùng khung thì học chung (tối đa 2)
      const t2 = await tokenOf(ids.b, cat);
      await anon().post(`/api/san-tho-public/${t2}/book-parts`).send({ cat, parts: [`${day.date}|${part}`] }).expect(201);
      expect(await prisma.sessionParticipant.count({ where: { sessionId: s.id, kind: 'participant', studentId: ids.b } })).toBe(cat === 'duong_truong' ? 1 : 0);
    });
  }

  it('hạng mục không có link bị từ chối; sân thô vẫn chạy như trước', async () => {
    const t = await tokenOf(ids.nha, 'san_tho');
    for (const cat of ['thi_thu', 'cam_ung', 'abc']) await anon().get(`/api/san-tho-public/${t}/days?cat=${cat}`).expect(400);
    expect((await anon().get(`/api/san-tho-public/${t}`).expect(200)).body.state).toBe('open');
    await sched.get(`/api/san-tho-link/${ids.nha}?cat=thi_thu`).expect(400);
  });
});

describe('Link GHÉP RƯỚC XE cho học viên ở tỉnh', () => {
  it('chỉ học viên ở tỉnh; chọn buổi DAT → hệ thống ghép luôn (kéo dài buổi DAT, báo thầy); không động vào yêu cầu của người khác', async () => {
    const day = d(6);
    // học viên ở tỉnh có buổi sân thô tối; một học viên khác có buổi DAT sáng cùng ngày (thầy + xe có sẵn)
    await sched.post('/api/practice/schedule').send({ studentId: ids.tinh, category: 'san_tho', date: day, start: '18:00', end: '20:00', teacherId: ids.t1, vehicleId: ids.v1 }).expect(201);
    const dat = (await sched.post('/api/practice/schedule').send({ studentId: ids.nha, category: 'duong_truong', date: day, start: '07:30', end: '09:30', teacherId: ids.t2, vehicleId: ids.v2 }).expect(201)).body.session.id as number;

    // học viên không ở tỉnh: đóng
    const tNha = await tokenOf(ids.nha, 'ghep_ruoc');
    expect((await anon().get(`/api/ghep-ruoc-public/${tNha}`).expect(200)).body).toMatchObject({ state: 'closed' });

    const t = await tokenOf(ids.tinh, 'ghep_ruoc');
    const info = (await anon().get(`/api/ghep-ruoc-public/${t}`).expect(200)).body;
    expect(info.state).toBe('open'); expect(info.requests).toHaveLength(1);
    expect(info.zalo_oa_ve).toMatch(/^https:\/\/zalo\.me\//);   // ghép xong tự quay về OA; hồ sơ thử thì không
    const cu = (await prisma.student.findUniqueOrThrow({ where: { id: ids.tinh } })).data as any;
    await prisma.student.update({ where: { id: ids.tinh }, data: { data: { ...(cu ?? {}), hoSoThu: true } } });
    expect((await anon().get(`/api/ghep-ruoc-public/${t}`).expect(200)).body).toMatchObject({ state: 'open', zalo_oa_ve: null });
    await prisma.student.update({ where: { id: ids.tinh }, data: { data: cu ?? {} } });
    const req = info.requests[0]; expect(req).toMatchObject({ kind: 'san_tho', date: day, dat: null });
    // đợt 2: buổi DAT chưa chốt tuyến (điểm đến trống) không hiện cho học viên tự chọn (đặt tuyến là việc của nhân viên)
    expect((await anon().get(`/api/ghep-ruoc-public/${t}/${req.id}/candidates`).expect(200)).body.items.find((x: any) => x.sessionId === dat)).toBeUndefined();
    await anon().post(`/api/ghep-ruoc-public/${t}/chon`).send({ requestId: req.id, datSessionId: dat, address: 'Ấp 1' }).expect(400);
    const tinhSt = await prisma.student.findUniqueOrThrow({ where: { id: ids.tinh }, select: { province: true } });
    await prisma.session.update({ where: { id: dat }, data: { destination: tinhSt.province } });   // nhân viên chốt tuyến đúng tỉnh
    const c = (await anon().get(`/api/ghep-ruoc-public/${t}/${req.id}/candidates`).expect(200)).body;
    const pick = c.items.find((x: any) => x.sessionId === dat);
    expect(pick).toBeTruthy(); expect(pick.reasons).toEqual([]); expect(pick.ok).toBe(true);
    // yêu cầu của người khác: không xem, không ghép được
    await anon().get(`/api/ghep-ruoc-public/${tNha}/${req.id}/candidates`).expect(404);
    await anon().post(`/api/ghep-ruoc-public/${tNha}/chon`).send({ requestId: req.id, datSessionId: dat }).expect(404);
    await anon().post(`/api/ghep-ruoc-public/${t}/chon`).send({ requestId: req.id }).expect(400);   // chưa chọn buổi DAT
    const ok = (await anon().post(`/api/ghep-ruoc-public/${t}/chon`).send({ requestId: req.id, datSessionId: dat, address: '12 Lý Thường Kiệt, Cà Mau' }).expect(201)).body;
    expect(ok.message).toContain('Đã ghép');
    const after = await prisma.pickupRequest.findUniqueOrThrow({ where: { id: req.id } });
    expect(after.datSessionId).toBe(dat); expect(after.extraMinutes).toBeGreaterThan(0); expect(after.address).toBe('12 Lý Thường Kiệt, Cà Mau');
    const ds = await prisma.session.findUniqueOrThrow({ where: { id: dat } }); expect(ds.endTime > '09:30').toBe(true);   // buổi DAT kéo dài thêm thời gian đi rước
    expect(await prisma.notification.count({ where: { recipientRole: 'giao_vien', recipientId: ids.t2 } })).toBeGreaterThan(0);   // báo thầy
    await anon().post(`/api/ghep-ruoc-public/${t}/chon`).send({ requestId: req.id, datSessionId: dat }).expect(400);   // đã ghép rồi
    const info2 = (await anon().get(`/api/ghep-ruoc-public/${t}`).expect(200)).body; expect(info2.requests[0].dat).toMatchObject({ sessionId: dat });
    expect(dbToDate(ds.date)).toBe(day);
  });
});

describe('Ghi lên Google Sheet: buổi sa hình và DAT đăng ký bằng link', () => {
  it('ghi đúng loại ở cột 2 (Sa hình / DAT), chạy lại không ghi thêm; buổi do nhân viên xếp tay (không qua đăng ký) thì không ghi', async () => {
    const svc = app.get(SheetSyncService), prev = svc.client;
    await prisma.staff.create({ data: { fullName: 'Thầy Ba', role: 'giao_vien', teacherType: 'Cả hai', specialty: 'B' } });   // tab cần ít nhất 3 cột thầy để nhận ra cấu trúc
    const names = (await prisma.staff.findMany({ where: { role: 'giao_vien' }, orderBy: { id: 'asc' } })).map((t) => t.fullName);
    const today = nowVN().date, grids: Record<string, string[][]> = {}, months = new Set<string>(); for (let i = -7; i <= 60; i++) months.add(addDays(today, i).slice(0, 7));
    for (const ym of months) {
      const y = +ym.slice(0, 4), m = +ym.slice(5, 7), rows: string[][] = Array.from({ length: 8 }, () => []);
      rows.push(['', 'Buổi', ...names], ['', 'Buổi', ...names.map(() => '0900')], []);
      for (let day = 1; day <= new Date(y, m, 0).getDate(); day++) rows.push([`T2 (${day}/${m})`, 'Sáng'], ['', 'Chiều'], ['', 'Tối'], ['', 'Tối']);
      grids[`LLV T${m}.${String(y % 100).padStart(2, '0')}`] = rows;
    }
    const fake: SheetsApi = { configured: () => true, serviceEmail: () => 'bot@du-an.iam.gserviceaccount.com', tabs: async () => Object.keys(grids).map((title) => ({ title, merges: [] })), values: async (_i, tab) => grids[tab].map((r) => [...r]),
      write: async (_i, tab, edits) => { for (const e of edits) (grids[tab][e.row] ??= [])[e.col] = e.value; } };
    const cells = (needle: string) => Object.values(grids).flat().flatMap((r) => r.filter((c) => typeof c === 'string' && c.includes(needle)));
    try {
      const admin = request.agent(app.getHttpServer());
      await prisma.account.create({ data: { username: 'qt', passwordHash: hashPassword(PW), role: 'admin', entityId: (await prisma.staff.create({ data: { fullName: 'QT', role: 'admin', superAdmin: true } })).id } });
      await admin.post('/api/auth/login').send({ username: 'qt', password: PW }).expect(200);
      await admin.put('/api/sheet-sync').send({ enabled: true, spreadsheetId: 'TestSheetId1234567890abcdefghij' }).expect(200);
      svc.client = fake;
      // học viên mới: một buổi sa hình + một buổi DAT bằng link; thêm một buổi DAT do người sắp lịch xếp tay (không ghi)
      const C = (await prisma.student.create({ data: { fullName: 'Sheet Link Gamma', status: 'Đang học', licenseClass: 'B', phone: '0933111222', dob: new Date('2003-02-01T00:00:00Z'), curriculumSnapshot: { rows: [row('sa_hinh', 3, 'buoi'), row('duong_truong', 20, 'gio')] } as any } })).id;
      for (const cat of ['sa_hinh', 'duong_truong'] as const) {
        const t = await tokenOf(C, cat), days = (await anon().get(`/api/san-tho-public/${t}/days?cat=${cat}`).expect(200)).body.days as any[];
        const day = days[days.length - (cat === 'sa_hinh' ? 1 : 2)], start = day.items[0].start, part = start < '12:00' ? 'sang' : start < '17:00' ? 'chieu' : 'toi';
        expect((await anon().post(`/api/san-tho-public/${t}/book-parts`).send({ cat, parts: [`${day.date}|${part}`] }).expect(201)).body.results[0].ok).toBe(true);
      }
      const manual = (await sched.post('/api/practice/schedule').send({ studentId: C, category: 'duong_truong', date: d(20), start: '07:30', end: '09:30', teacherId: ids.t1, vehicleId: ids.v1 }).expect(201)).body.session.id as number;
      const run = (await admin.post('/api/sheet-sync/run').expect(201)).body; expect(run.ok).toBe(true);
      const mine = cells('Sheet Link Gamma').flatMap((c) => c.split('\n')).filter((l) => l.includes('Sheet Link Gamma'));
      expect(mine.some((l) => /\| Sa hình \| Sheet Link Gamma \| 01\/02\/2003 \| B \| 0933111222 \| - \| Xe /.test(l))).toBe(true);
      expect(mine.some((l) => /\| DAT \| Sheet Link Gamma \|/.test(l))).toBe(true);
      expect(mine).toHaveLength(2);   // buổi DAT xếp tay không được ghi
      expect((await prisma.session.findUniqueOrThrow({ where: { id: manual } })).requestId).toBeNull();
      const again = (await admin.post('/api/sheet-sync/run').expect(201)).body; expect(again.written).toBe(0); expect(again.removed).toBe(0);
      // chiều Sheet → hệ thống: bật phát hiện thay đổi; dòng do HỆ THỐNG vừa ghi (Sa hình, DAT) KHÔNG bị coi là thay đổi mới cần duyệt
      await admin.put('/api/sheet-sync').send({ enabled: true, spreadsheetId: 'TestSheetId1234567890abcdefghij', delayMin: 0, detectChanges: true }).expect(200);
      const run3 = (await admin.post('/api/sheet-sync/run').expect(201)).body; expect(run3.ok).toBe(true);
      const chg = (await admin.get('/api/sheet-sync/changes').expect(200)).body; expect(chg.items.filter((i: any) => i.studentId === C)).toEqual([]);
      // người sắp lịch gõ tay một dòng Sa hình cho học viên khác → được phát hiện (loại sa_hinh), chưa tự tạo buổi
      const G2 = (await prisma.student.create({ data: { fullName: 'Sheet Gõ Tay Delta', status: 'Đang học', licenseClass: 'B', phone: '0933999888', dob: new Date('2002-03-04T00:00:00Z'), curriculumSnapshot: { rows: [row('sa_hinh', 3, 'buoi')] } as any } })).id;
      const dayT = d(24), tabT = grids[Object.keys(grids).find((k) => k === `LLV T${+dayT.slice(5, 7)}.${dayT.slice(2, 4)}`)!], rT = tabT.findIndex((r) => String(r[0]).includes(`(${+dayT.slice(8, 10)}/${+dayT.slice(5, 7)})`));
      (tabT[rT] ??= [])[2] = '7h30-11h | Sa hình | Sheet Gõ Tay Delta | 04/03/2002 | B | 0933999888 | - | -';
      const before = await prisma.session.count({ where: { OR: [{ studentId: G2 }, { participants: { some: { studentId: G2 } } }] } });
      await admin.post('/api/sheet-sync/run').expect(201);
      const chg2 = (await admin.get('/api/sheet-sync/changes').expect(200)).body.items.filter((i: any) => i.studentId === G2);
      expect(chg2).toHaveLength(1); expect(chg2[0]).toMatchObject({ kind: 'them' }); expect(JSON.stringify(chg2[0])).toMatch(/sa_hinh|Sa hình/);
      expect(await prisma.session.count({ where: { OR: [{ studentId: G2 }, { participants: { some: { studentId: G2 } } }] } })).toBe(before);   // chưa tự tạo buổi: chờ người duyệt bấm
      const ap = await admin.post(`/api/sheet-sync/changes/${encodeURIComponent(chg2[0].id)}/apply`).send({}); expect(ap.status).toBeLessThan(300);
      const made = await prisma.session.findFirstOrThrow({ where: { OR: [{ studentId: G2 }, { participants: { some: { studentId: G2 } } }] } }); expect(made.category).toBe('sa_hinh'); expect(made.startTime).toBe('07:30'); expect(dbToDate(made.date)).toBe(dayT);   // bấm duyệt → tạo đúng buổi sa hình
    } finally { svc.client = prev; }
  });
});

describe('Tự mở sân thô sau N ngày: chỉ cho học viên tự đăng ký, không đổi danh sách của người sắp lịch', () => {
  it('học viên đang học lý thuyết 10 ngày đăng ký sân thô được bằng link; người sắp lịch vẫn bị chặn nếu chưa bật học sớm', async () => {
    const mid = (await prisma.student.create({ data: { fullName: 'HV Giữa Chừng', status: 'Đang học', licenseClass: 'B', curriculumSnapshot: { rows: [row('san_tho', 3, 'buoi')] } as any, data: { theory: { mode: 'online', count: 6, startDate: d(-10), endDate: d(32), endTime: '21:00' } } } })).id;
    const young = (await prisma.student.create({ data: { fullName: 'HV Mới Học Lý Thuyết', status: 'Đang học', licenseClass: 'B', curriculumSnapshot: { rows: [row('san_tho', 3, 'buoi')] } as any, data: { theory: { mode: 'online', count: 6, startDate: d(-3), endDate: d(39), endTime: '21:00' } } } })).id;
    const t = await tokenOf(mid, 'san_tho'), days = (await anon().get(`/api/san-tho-public/${t}/days?cat=san_tho`).expect(200)).body.days as any[];
    expect((await anon().get(`/api/san-tho-public/${t}?cat=san_tho`).expect(200)).body.state).toBe('open');
    const day = days[days.length - 1], start = day.items[0].start, part = start < '12:00' ? 'sang' : start < '17:00' ? 'chieu' : 'toi';
    const r = (await anon().post(`/api/san-tho-public/${t}/book-parts`).send({ cat: 'san_tho', parts: [`${day.date}|${part}`] }).expect(201)).body.results[0];
    expect(r.ok).toBe(true);
    // "tự xếp luôn" bật (như production): học viên giữa chừng lý thuyết được xếp thật, không bị chặn ở bước duyệt tự động
    const settings = app.get(SettingsService); await settings.set(null, 'practice_config', { chuaCoLichLyThuyet: 'mo', datCanXongSanTho: false, sanThoLinkAuto: true, sanThoMax: 3 });
    const mid2 = (await prisma.student.create({ data: { fullName: 'HV Giữa Chừng Hai', status: 'Đang học', licenseClass: 'B', curriculumSnapshot: { rows: [row('san_tho', 3, 'buoi')] } as any, data: { theory: { mode: 'online', count: 6, startDate: d(-8), endDate: d(34), endTime: '21:00' } } } })).id;
    const t2 = await tokenOf(mid2, 'san_tho'), days2 = (await anon().get(`/api/san-tho-public/${t2}/days?cat=san_tho`).expect(200)).body.days as any[], day2 = days2[days2.length - 2];
    const r2 = (await anon().post(`/api/san-tho-public/${t2}/book-parts`).send({ cat: 'san_tho', parts: [`${day2.date}|${day2.items[0].start < '12:00' ? 'sang' : day2.items[0].start < '17:00' ? 'chieu' : 'toi'}`] }).expect(201)).body.results[0];
    expect(r2).toMatchObject({ ok: true, official: true });
    await settings.set(null, 'practice_config', { chuaCoLichLyThuyet: 'mo', datCanXongSanTho: false, sanThoLinkAuto: false, sanThoMax: 3 });
    // mới 3 ngày: link đóng
    const ty = await tokenOf(young, 'san_tho');
    expect((await anon().get(`/api/san-tho-public/${ty}?cat=san_tho`).expect(200)).body.state).toBe('closed');
    // người sắp lịch: không tự xếp cho học viên chưa bật "học sớm" (danh sách xếp lịch không đổi)
    await sched.post('/api/practice/schedule').send({ studentId: mid, category: 'san_tho', date: d(9), start: '08:00', end: '10:00', teacherId: ids.t1, vehicleId: ids.v1 }).expect(400);
  });
});

describe('Thầy không dạy buổi tối và xe đúng loại số khi hệ thống TỰ chọn', () => {
  const hvWith = async (name: string, courseId: number) => (await prisma.student.create({ data: { fullName: name, status: 'Đang học', licenseClass: 'B', courseId, curriculumSnapshot: { rows: [row('san_tho', 6, 'buoi'), row('duong_truong', 20, 'gio')] } as any } })).id;
  const evening = async (t: string, cat: string) => ((await anon().get(`/api/san-tho-public/${t}/days?cat=${cat}`).expect(200)).body.days as any[]).flatMap((x) => x.items.filter((i: any) => i.start >= '17:00').map((i: any) => ({ date: x.date, start: i.start, options: i.options as any[] })));

  it('thầy bỏ tick "dạy buổi tối": không hiện và không được xếp buổi tối; buổi ngày vẫn như cũ; người sắp lịch vẫn xếp tay được', async () => {
    await prisma.staff.update({ where: { id: ids.t1 }, data: { data: { day_toi: false } } });
    const course = (await prisma.course.create({ data: { title: 'Khóa chưa rõ loại số', licenseClass: 'B', curriculum: [] } as any })).id;
    const hv = await hvWith('HV Buổi Tối', course), t = await tokenOf(hv, 'san_tho');
    const eve = await evening(t, 'san_tho'); expect(eve.length).toBeGreaterThan(0);
    for (const e of eve) expect(e.options.map((o: any) => o.teacher)).not.toContain('Thầy Một');
    const days = (await anon().get(`/api/san-tho-public/${t}/days?cat=san_tho`).expect(200)).body.days as any[];
    expect(days.flatMap((x) => x.items.filter((i: any) => i.start < '17:00').flatMap((i: any) => i.options.map((o: any) => o.teacher)))).toContain('Thầy Một');   // ban ngày vẫn có
    const last = eve[eve.length - 1];
    const r = (await anon().post(`/api/san-tho-public/${t}/book-parts`).send({ cat: 'san_tho', parts: [`${last.date}|toi`] }).expect(201)).body.results[0];
    expect(r.ok).toBe(true); expect(r.teacher).not.toBe('Thầy Một');
    await sched.post('/api/practice/schedule').send({ studentId: hv, category: 'san_tho', date: d(25), start: '18:00', end: '21:00', teacherId: ids.t1, vehicleId: ids.v3 }).expect(201);   // xếp tay không bị chặn
    await prisma.staff.update({ where: { id: ids.t1 }, data: { data: {} } });
  });

  it('học viên số sàn không tự xếp xe số tự động; học viên số tự động chỉ xe tự động (sân thô và DAT)', async () => {
    const auto = (await prisma.vehicle.create({ data: { plateNumber: '65C-999.99', licenseClass: 'B', vehicleType: 'VinFast VF5 · Xe điện · Số tự động' } })).id;
    const course = async (title: string) => (await prisma.course.create({ data: { title, licenseClass: 'B', curriculum: [] } as any })).id;
    const cSan = await course('Học và thi sát hạch B số sàn'), cAuto = await course('Học và thi sát hạch B số tự động');
    for (const cat of ['san_tho', 'duong_truong'] as const) {
      // mỗi hạng mục một học viên riêng: đã đăng ký sân thô thì phải xong sân thô mới mở link DAT (R7)
      const manual = await hvWith('HV Số Sàn ' + cat, cSan), at = await hvWith('HV Số Tự Động ' + cat, cAuto);
      for (const [hv, want] of [[manual, false], [at, true]] as const) {
        const t = await tokenOf(hv, cat), days = (await anon().get(`/api/san-tho-public/${t}/days?cat=${cat}`).expect(200)).body.days as any[];
        const used = days.flatMap((x) => x.items.flatMap((i: any) => i.options.map((o: any) => Number(o.slot.split('|')[1]))));
        expect(used.length).toBeGreaterThan(0);
        expect(used.every((v) => (v === auto) === want)).toBe(true);
        const day = days[days.length - (cat === 'san_tho' ? 1 : 3)], start = day.items[0].start, part = start < '12:00' ? 'sang' : start < '17:00' ? 'chieu' : 'toi';
        const r = (await anon().post(`/api/san-tho-public/${t}/book-parts`).send({ cat, parts: [`${day.date}|${part}`] }).expect(201)).body.results[0];
        expect(r.ok).toBe(true); expect(r.vehicle === '65C-999.99').toBe(want);
      }
    }
    // gửi khung giờ dựng tay với xe sai loại: bị từ chối
    const t = await tokenOf(await hvWith('HV Số Sàn Dựng Tay', cSan), 'san_tho'), days = (await anon().get(`/api/san-tho-public/${t}/days?cat=san_tho`).expect(200)).body.days as any[];
    const [teacher, , date, a, b] = days[0].items[0].options[0].slot.split('|');
    await anon().post(`/api/san-tho-public/${t}/book`).send({ cat: 'san_tho', slot: `${teacher}|${auto}|${date}|${a}|${b}` }).expect(400);
  });

  it('DAT ghép: tối đa 2 người cùng hạng và loại số; mỗi người tạm tính nửa số giờ; đặt datMax = 1 thì không ghép', async () => {
    const course = async (title: string) => (await prisma.course.create({ data: { title, licenseClass: 'B', curriculum: [] } as any })).id;
    const san = await course('B số sàn (ghép DAT)'), tudong = await course('B số tự động (ghép DAT)');
    const m1 = await hvWith('Ghép Sàn 1', san), m2 = await hvWith('Ghép Sàn 2', san), m3 = await hvWith('Ghép Sàn 3', san), at = await hvWith('Ghép Tự Động', tudong);
    await prisma.vehicle.upsert({ where: { plateNumber: '65C-999.99' }, update: {}, create: { plateNumber: '65C-999.99', licenseClass: 'B', vehicleType: 'VinFast VF5 · Xe điện · Số tự động' } });
    const day = d(9), queued = async (hv: number) => (await app.get(BookingService).planned(hv)).duong_truong?.hours ?? 0;
    const book = async (hv: number) => (await anon().post(`/api/san-tho-public/${await tokenOf(hv, 'duong_truong')}/book-parts`).send({ cat: 'duong_truong', parts: [`${day}|sang`] }).expect(201)).body.results[0];
    const r1 = await book(m1); expect(r1).toMatchObject({ ok: true, members: 1 }); expect(await queued(m1)).toBeCloseTo(3.5);
    const r2 = await book(m2); expect(r2).toMatchObject({ ok: true, members: 2, teacherId: r1.teacherId, vehicle: r1.vehicle });
    expect(await queued(m1)).toBeCloseTo(1.75); expect(await queued(m2)).toBeCloseTo(1.75);
    const r3 = await book(m3); if (r3.ok) { expect(r3.members).toBe(1); expect(r3.teacherId).not.toBe(r1.teacherId); }   // buổi đã đủ 2 → sang thầy khác
    const ra = await book(at); if (ra.ok) { expect(ra.members).toBe(1); expect(ra.teacherId).not.toBe(r1.teacherId); }   // số tự động không ghép với số sàn
    await app.get(SettingsService).set(null, 'practice_config', { chuaCoLichLyThuyet: 'mo', datCanXongSanTho: false, sanThoLinkAuto: true, datMax: 1 });
    const day2 = d(8);
    const n1 = await hvWith('Không Ghép 1', san), n2 = await hvWith('Không Ghép 2', san);
    const one = async (hv: number) => (await anon().post(`/api/san-tho-public/${await tokenOf(hv, 'duong_truong')}/book-parts`).send({ cat: 'duong_truong', parts: [`${day2}|chieu`] }).expect(201)).body.results[0];
    const s1 = await one(n1), s2 = await one(n2); expect(s1).toMatchObject({ ok: true, members: 1 }); if (s2.ok) expect(s2.members).toBe(1);
  });

  it('người sắp lịch kéo đổi giờ buổi DAT đăng ký bằng link: vẫn ghi lên sheet LLV, giữ đủ học viên', async () => {
    const course = (await prisma.course.create({ data: { title: 'B số sàn (kéo lịch)', licenseClass: 'B', curriculum: [] } as any })).id;
    const x = await hvWith('Kéo Lịch 1', course), y = await hvWith('Kéo Lịch 2', course), day = d(7);
    await app.get(SettingsService).set(null, 'practice_config', { chuaCoLichLyThuyet: 'mo', datCanXongSanTho: false, sanThoLinkAuto: true, datMax: 2 });
    for (const hv of [x, y]) await anon().post(`/api/san-tho-public/${await tokenOf(hv, 'duong_truong')}/book-parts`).send({ cat: 'duong_truong', parts: [`${day}|sang`] }).expect(201);
    const s = await prisma.session.findFirstOrThrow({ where: { category: 'duong_truong', date: dateToDb(day), participants: { some: { studentId: x } } } });
    const lines = async () => (await app.get(SheetSyncService).desired(day, day)).filter((l) => l.id.startsWith(`${s.id}:`)).length;
    expect(await lines()).toBe(2);
    const rev = (await sched.get(`/api/calendar/event?id=${s.id}`).expect(200)).body;
    await sched.post('/api/calendar/write').send({ calendar_action: 'move', id: s.id, revision: (rev.event ?? rev).revision, ngay: day, gio_bat_dau: '08:00', gio_ket_thuc: '11:00' }).expect(201);
    const after = await prisma.session.findUniqueOrThrow({ where: { id: s.id } });
    expect(after.startTime).toBe('08:00'); expect(after.requestId).toBe(s.requestId); expect(after.requestId).toBeTruthy(); expect(await lines()).toBe(2);
  });

  it('buổi DAT ghép: người đặt trước được báo; tách một người thì đơn đi theo, hủy không đụng buổi người còn lại', async () => {
    const course = (await prisma.course.create({ data: { title: 'B số sàn (tách)', licenseClass: 'B', curriculum: [] } as any })).id;
    const x = await hvWith('Tách Một', course), y = await hvWith('Tách Hai', course), day = d(5);
    await app.get(SettingsService).set(null, 'practice_config', { chuaCoLichLyThuyet: 'mo', datCanXongSanTho: false, sanThoLinkAuto: true, datMax: 2 });
    for (const hv of [x, y]) await anon().post(`/api/san-tho-public/${await tokenOf(hv, 'duong_truong')}/book-parts`).send({ cat: 'duong_truong', parts: [`${day}|toi`] }).expect(201);
    const s = await prisma.session.findFirstOrThrow({ where: { category: 'duong_truong', date: dateToDb(day), participants: { some: { studentId: x } } }, include: { participants: true } });
    expect(await prisma.sessionParticipant.count({ where: { sessionId: s.id, kind: 'participant' } })).toBe(2);
    const told = async (id: number) => prisma.notification.count({ where: { recipientRole: 'hoc_vien', recipientId: id, title: { contains: 'thêm bạn học ghép' } } });
    expect(await told(x)).toBe(1); expect(await told(y)).toBe(0);
    const rq = await prisma.request.findFirstOrThrow({ where: { studentId: y, status: 'approved', makeupSessionId: s.id } });
    const rev = (await sched.get(`/api/calendar/event?id=${s.id}`).expect(200)).body;
    await sched.post('/api/calendar/write').send({ calendar_action: 'move_student', id: s.id, student_id: y, revision: (rev.event ?? rev).revision, ngay: d(6), gio_bat_dau: '08:00', gio_ket_thuc: '11:00' }).expect(201);
    const moved = await prisma.request.findUniqueOrThrow({ where: { id: rq.id } }); expect(moved.makeupSessionId).not.toBe(s.id);
    await sched.post(`/api/booking/auto/${rq.id}/cancel`).expect(201);
    expect(await prisma.session.findUnique({ where: { id: s.id } })).toBeTruthy(); expect(await prisma.session.findUnique({ where: { id: moved.makeupSessionId! } })).toBeNull();
    // đơn cũ còn trỏ vào buổi mà học viên không còn (dữ liệu trước bản sửa): không được xóa buổi của người khác
    await prisma.request.update({ where: { id: rq.id }, data: { status: 'approved', makeupSessionId: s.id } });
    await sched.post(`/api/booking/auto/${rq.id}/cancel`).expect(400);
    expect(await prisma.session.findUnique({ where: { id: s.id } })).toBeTruthy();
    // liên kết trên buổi đã mất từ trước: sheet LLV vẫn ghi dòng nhờ đơn đăng ký
    await prisma.session.update({ where: { id: s.id }, data: { requestId: null } });
    expect((await app.get(SheetSyncService).desired(day, day)).filter((l) => l.id.startsWith(`${s.id}:`)).length).toBe(1);
  });
});
