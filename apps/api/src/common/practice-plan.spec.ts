import { PlanInput, PlanStudent, planPackage, sessionsToPlan } from './practice-plan';

const teacher = (id: number, name: string, extra: any = {}) => ({ id, name, role: 'giao_vien', workStatus: 'Đang làm việc', teacherType: 'Thực hành', specialty: 'B', ...extra });
const vehicle = (id: number, plate: string, extra: any = {}) => ({ id, plateNumber: plate, licenseClass: 'B', auto: false, ...extra });
const need = (loai: string, o: any = {}) => ({ loai, label: loai, sessions: 0, km: 0, hours: 0, text: loai, ...o });
const student = (id: number, needs: any[], o: Partial<PlanStudent> = {}): PlanStudent => ({ id, name: 'HV' + id, classId: 5, classHang: 'B', needs, sanThoRemaining: 0, teachers: [teacher(1, 'Thầy A')], preferAuto: false, ...o });
const DAYS = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13'];
const base = (students: PlanStudent[], o: Partial<PlanInput> = {}): PlanInput => ({ students, days: DAYS, durations: { san_tho: 90, sa_hinh: 120, duong_truong: 120, thi_thu: 90 }, sanThoMax: 3, vehicles: [vehicle(3, '65A-1'), vehicle(4, '65A-2')], rowsByDay: {}, slotsByTeacherDay: {}, groups: [], ...o });

describe('Xếp trọn gói: số buổi cần xếp', () => {
  it('sa hình theo số buổi còn thiếu; DAT theo giờ hoặc km (lấy số lớn hơn); giờ chạy đêm thêm buổi DAT buổi tối', () => {
    const d = { san_tho: 90, sa_hinh: 120, duong_truong: 120, thi_thu: 90 };
    expect(sessionsToPlan(student(1, [need('sa_hinh', { sessions: 3 }), need('duong_truong', { km: 30, hours: 2 })], { sanThoRemaining: 2 }), d)).toMatchObject({ san_tho: 2, sa_hinh: 3, duong_truong: 1 });
    expect(sessionsToPlan(student(1, [need('duong_truong', { km: 810, hours: 20 })]), d).duong_truong).toBe(11);   // 810 km / 80 km mỗi buổi 2 giờ = 11 > 10 theo giờ
    expect(sessionsToPlan(student(1, [need('duong_truong', { km: 30, hours: 2 }), need('ban_dem', { hours: 4 })]), d)).toMatchObject({ duong_truong: 2, nightSessions: 2 });
    expect(sessionsToPlan(student(1, []), d)).toMatchObject({ san_tho: 0, sa_hinh: 0, duong_truong: 0 });
  });
});

describe('Xếp trọn gói: đề xuất', () => {
  it('xếp đủ sa hình + DAT, mỗi ngày một buổi cho mỗi học viên, không trùng thầy/xe giữa các học viên', () => {
    const r = planPackage(base([student(1, [need('sa_hinh', { sessions: 3 }), need('duong_truong', { km: 30, hours: 2 })]), student(2, [need('sa_hinh', { sessions: 2 })])]));
    expect(r.shortfalls).toEqual([]);
    const mine = (id: number) => r.items.filter((x) => x.studentId === id);
    expect(mine(1).filter((x) => x.category === 'sa_hinh')).toHaveLength(3);
    expect(mine(1).filter((x) => x.category === 'duong_truong')).toHaveLength(1);
    expect(mine(2)).toHaveLength(2);
    for (const id of [1, 2]) { const days = mine(id).map((x) => x.date); expect(new Set(days).size).toBe(days.length); }   // một buổi mỗi ngày
    // một thầy + hai xe: không có hai buổi cùng thầy chồng giờ
    const busy = r.items.map((x) => `${x.teacherId}|${x.date}|${x.start}`); expect(new Set(busy).size).toBe(busy.length);
  });
  it('không đủ giờ trong khoảng ngày thì báo phần còn thiếu thay vì xếp bừa', () => {
    const r = planPackage(base([student(1, [need('sa_hinh', { sessions: 5 })])], { days: DAYS.slice(0, 2) }));
    expect(r.items).toHaveLength(2); expect(r.shortfalls).toEqual([{ studentId: 1, category: 'sa_hinh', missing: 3 }]);
  });
  it('thầy nghỉ / xe hết hạn thì không đề xuất', () => {
    const slots = { ['1|' + DAYS[0]]: [{ slotType: 'unavailable', timeFrom: '00:00', timeTo: '23:59', dateFrom: DAYS[0], dateTo: DAYS[0] }] };
    const r = planPackage(base([student(1, [need('sa_hinh', { sessions: 1 })])], { slotsByTeacherDay: slots as any, vehicles: [vehicle(3, 'X', { inspectionExpiry: '2026-01-01' })] }));
    expect(r.items).toEqual([]); expect(r.shortfalls).toHaveLength(1);
  });
  it('tránh buổi đã có của thầy/xe/học viên trong lịch', () => {
    const rows = { [DAYS[0]]: [{ id: 50, label: '', date: DAYS[0], classId: 9, teacherId: 1, vehicleId: null, start: '07:00', end: '09:00', studentId: null, participants: [], excluded: [], guests: [], attended: [] }] };
    const r = planPackage(base([student(1, [need('sa_hinh', { sessions: 1 })])], { rowsByDay: rows as any }));
    expect(r.items[0]).toMatchObject({ date: DAYS[0], start: '09:00' });   // 07:00 thầy A đã bận
  });
  it('buổi tối cho học viên còn thiếu giờ chạy đêm', () => {
    const r = planPackage(base([student(1, [need('duong_truong', { km: 80, hours: 2 }), need('ban_dem', { hours: 2 })])]));
    expect(r.items).toHaveLength(1); expect(r.items[0]).toMatchObject({ category: 'duong_truong', night: true, start: '18:00' });
  });
});

describe('Xếp trọn gói: sân thô nhóm', () => {
  const san = (id: number, n: number, extra: Partial<PlanStudent> = {}) => student(id, [], { sanThoRemaining: n, ...extra });
  it('gom học viên vào cùng buổi nhóm, tối đa số học viên mỗi buổi; người tạo đứng trước người ghép', () => {
    const r = planPackage(base([san(1, 1), san(2, 1), san(3, 1), san(4, 1)], { sanThoMax: 3 }));
    const g = r.items.filter((x) => x.category === 'san_tho');
    expect(g).toHaveLength(4);
    const slot = (x: any) => `${x.date} ${x.start}`;
    expect(new Set(g.slice(0, 3).map(slot)).size).toBe(1);               // ba người đầu cùng một buổi
    expect(slot(g[3])).not.toBe(slot(g[0]));                              // người thứ tư sang buổi khác
    const first = r.items.findIndex((x) => x.group === g[0].group && x.seats === 1);
    expect(first).toBeLessThan(r.items.findIndex((x) => x.group === g[0].group && x.seats === 2));
  });
  it('ghép vào buổi sân thô đã có còn chỗ', () => {
    const grp = { id: 77, date: DAYS[0], start: '08:00', end: '09:30', teacherId: 1, teacherName: 'Thầy A', vehicleId: 3, plate: '65A-1', members: [10] };
    const rows = { [DAYS[0]]: [{ id: 77, label: '', date: DAYS[0], classId: 5, teacherId: 1, vehicleId: 3, start: '08:00', end: '09:30', studentId: null, participants: [10], excluded: [], guests: [], attended: [] }] };
    const r = planPackage(base([san(1, 1)], { groups: [grp], rowsByDay: rows as any }));
    expect(r.items).toHaveLength(1); expect(r.items[0]).toMatchObject({ joinSessionId: 77, date: DAYS[0], start: '08:00', seats: 2 });
  });
  it('buổi nhóm đã đủ người thì mở buổi mới', () => {
    const grp = { id: 77, date: DAYS[0], start: '08:00', end: '09:30', teacherId: 1, teacherName: 'Thầy A', vehicleId: 3, plate: '65A-1', members: [10, 11, 12] };
    const rows = { [DAYS[0]]: [{ id: 77, label: '', date: DAYS[0], classId: 5, teacherId: 1, vehicleId: 3, start: '08:00', end: '09:30', studentId: null, participants: [10, 11, 12], excluded: [], guests: [], attended: [] }] };
    const r = planPackage(base([san(1, 1)], { groups: [grp], rowsByDay: rows as any }));
    expect(r.items[0].joinSessionId).toBeUndefined(); expect(r.items[0].group).toBeDefined();
  });
  it('học viên không học sân thô (0 buổi) thì không xếp', () => {
    expect(planPackage(base([san(1, 0)])).items).toEqual([]);
  });
});

describe('Xếp trọn gói: học viên ở tỉnh', () => {
  const datRow = (date: string) => ({ id: 900, dat: true, label: 'DAT', date, classId: null, teacherId: 2, vehicleId: 4, start: '07:00', end: '09:00', studentId: null, participants: [99], excluded: [], guests: [], attended: [] });
  it('sân thô ưu tiên ngày đã có buổi DAT (để ghép rước), học viên ở gần thì không bị ràng buộc', () => {
    const rows = { [DAYS[3]]: [datRow(DAYS[3])] };
    const far = planPackage(base([student(1, [], { sanThoRemaining: 1, needsRide: true })], { rowsByDay: rows as any }));
    expect(far.items).toHaveLength(1); expect(far.items[0].date).toBe(DAYS[3]);
    const near = planPackage(base([student(2, [], { sanThoRemaining: 1 })], { rowsByDay: rows as any }));
    expect(near.items[0].date).toBe(DAYS[0]);   // ngày sớm nhất như cũ
  });
  it('không có ngày nào đã có DAT thì vẫn xếp sân thô (phần rước xử lý sau)', () => {
    const r = planPackage(base([student(1, [], { sanThoRemaining: 1, needsRide: true })]));
    expect(r.items).toHaveLength(1); expect(r.shortfalls).toEqual([]);
  });
});

describe('Xếp trọn gói: người sắp lịch tự quyết số buổi', () => {
  const s = () => student(1, [need('sa_hinh', { sessions: 4 }), need('duong_truong', { km: 810, hours: 20 })], { sanThoRemaining: 3 });
  const count = (r: ReturnType<typeof planPackage>, c: string) => r.items.filter((x) => x.category === c).length;
  it('caps: chỉ xếp đúng số buổi đã chọn cho từng hạng mục (không vượt phần còn thiếu)', () => {
    const r = planPackage(base([s()], { caps: { 1: { san_tho: 1, duong_truong: 2, sa_hinh: 99 } } }));
    expect([count(r, 'san_tho'), count(r, 'sa_hinh'), count(r, 'duong_truong')]).toEqual([1, 4, 2]);
    expect(r.shortfalls).toEqual([]);
  });
  it('caps = 0 thì bỏ hạng mục đó; only chỉ xếp hạng mục được chọn', () => {
    expect(count(planPackage(base([s()], { caps: { 1: { duong_truong: 0 } } })), 'duong_truong')).toBe(0);
    const r = planPackage(base([s()], { only: ['san_tho'], caps: { 1: { san_tho: 2 } } }));
    expect(r.items.every((x) => x.category === 'san_tho')).toBe(true); expect(r.items).toHaveLength(2);
  });
});

describe('Xếp trọn gói: học viên ở xa ghép buổi sân thô có sẵn', () => {
  it('chưa có buổi DAT nào trong khoảng ngày thì vẫn ghép vào buổi nhóm còn chỗ (không mở buổi mới riêng)', () => {
    const groups = [{ id: 77, date: DAYS[0], start: '08:00', end: '09:30', teacherId: 1, teacherName: 'Thầy A', vehicleId: 1, plate: '65A-1', members: [9] }];
    const r = planPackage(base([student(1, [], { sanThoRemaining: 1, needsRide: true })], { groups }));
    expect(r.items).toHaveLength(1); expect(r.items[0]).toMatchObject({ joinSessionId: 77, seats: 2 });
  });
});

describe('Xếp trọn gói: lịch chung (chọn thầy và giờ cho cả nhóm)', () => {
  const two = (o: Partial<PlanInput> = {}) => base([student(1, [], { sanThoRemaining: 2, teachers: [teacher(1, 'Thầy A'), teacher(2, 'Thầy B')] as any }), student(2, [], { sanThoRemaining: 2, teachers: [teacher(1, 'Thầy A'), teacher(2, 'Thầy B')] as any })], { vehicles: [vehicle(1, '65A-1'), vehicle(2, '65A-2')] as any, ...o });
  it('chọn thầy: mọi buổi đều của thầy đó và hai học viên vẫn vào chung buổi', () => {
    const r = planPackage(two({ teacherId: 2 }));
    expect(r.items).toHaveLength(4); expect(r.items.every((x) => x.teacherId === 2)).toBe(true);
    const keys = new Set(r.items.map((x) => `${x.date}|${x.start}`)); expect(keys.size).toBe(2);   // 2 buổi chung, mỗi buổi 2 người
  });
  it('chọn giờ bắt đầu: mọi buổi bắt đầu đúng giờ đó', () => {
    const r = planPackage(two({ startTime: '09:00' }));
    expect(r.items).toHaveLength(4); expect(r.items.every((x) => x.start === '09:00')).toBe(true);
  });
});

describe('Xếp trọn gói: thi thử thực hành hạng A/A1 (buổi chung, không giới hạn số người)', () => {
  const thi = (id: number) => student(id, [need('thi_thu', { sessions: 1 })], { classHang: 'A1', teachers: [teacher(1, 'Thầy A', { specialty: 'A1' })] });
  it('chỉ xếp thi thử; 6 học viên cùng một buổi dù vượt mức sân thô', () => {
    const r = planPackage(base([1, 2, 3, 4, 5, 6].map(thi), { sanThoMax: 3, vehicles: [vehicle(3, '65A-1', { licenseClass: 'A1' })] }));
    expect(r.items).toHaveLength(6);
    expect(r.items.every((x) => x.category === 'thi_thu')).toBe(true);
    expect(new Set(r.items.map((x) => `${x.date} ${x.start}`)).size).toBe(1);
    expect(r.shortfalls).toEqual([]);
  });
  it('còn sa hình/đường trường thì chưa xếp thi thử', () => {
    expect(sessionsToPlan(student(1, [need('sa_hinh', { sessions: 1 }), need('thi_thu', { sessions: 1 })]), { san_tho: 90, sa_hinh: 120, duong_truong: 120, thi_thu: 90 }).thi_thu).toBe(0);
  });
});

describe('Thi thử thực hành: không bắt buộc có xe', () => {
  const thi = student(1, [need('thi_thu', { sessions: 1 })], { classHang: 'A1', teachers: [teacher(1, 'Thầy A', { specialty: 'A1' })] });
  it('không có xe hạng A1 vẫn đề xuất được buổi thi thử (không gắn xe); sa hình thì không', () => {
    const noCar = { vehicles: [vehicle(3, '65A-1')] };   // chỉ có xe hạng B
    const r = planPackage(base([thi], noCar));
    expect(r.items).toHaveLength(1); expect(r.items[0]).toMatchObject({ category: 'thi_thu', vehicleId: 0 });
    const sa = planPackage(base([student(2, [need('sa_hinh', { sessions: 1 })], { classHang: 'A1', teachers: [teacher(1, 'Thầy A', { specialty: 'A1' })] })], noCar));
    expect(sa.items).toHaveLength(0);
  });
});

describe('Xếp trọn gói: ghép nhóm không lẫn hạng với xe', () => {
  it('không ghép học viên C1 vào buổi sân thô của xe hạng B (mở buổi riêng khi có xe C1)', () => {
    const grp = { id: 9, date: DAYS[1], start: '07:00', end: '08:30', teacherId: 1, teacherName: 'Thầy A', vehicleId: 3, plate: '65A-1', members: [1] };
    const c1 = student(2, [], { classHang: 'C1', sanThoRemaining: 1, teachers: [teacher(1, 'Thầy A', { specialty: 'B, C1' })] });
    const r = planPackage(base([c1], { groups: [grp], vehicles: [vehicle(3, '65A-1'), vehicle(4, '65C-1', { licenseClass: 'C1' })] } as any));
    expect(r.items).toHaveLength(1);
    expect(r.items[0].joinSessionId).toBeUndefined();   // không ghép vào buổi xe B
    expect(r.items[0].vehicleId).toBe(4);               // mà dùng xe hạng C1
  });
});
