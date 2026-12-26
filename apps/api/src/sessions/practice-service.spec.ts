import { PracticeService } from './practice.service';

const items = (saHinhDone: number) => [{ row: { id: 's', ten: 'Thực hành sa hình', loai: 'sa_hinh', so_luong: 4, don_vi: 'buoi', bat_buoc: true }, value: saHinhDone, hours: 0, tracked: true, ok: saHinhDone >= 4 }];
const stu = (id: number, opts: any = {}) => ({ id, fullName: 'HV' + id, profileCode: 'HV-' + id, licenseClass: 'B', classId: 5, ownerId: opts.ownerId ?? null, phone: '', class: { name: 'B-K1' }, owner: opts.ownerId ? { fullName: 'Sắp lịch' } : null,
  data: { theory: { mode: 'online', enrolledAt: '2026-10-01T01:00:00.000Z', endDate: opts.endDate ?? '2026-11-05', endTime: '21:00' } } });

function make(rows: any[], done: Record<number, number>, upcoming: Record<number, number> = {}) {
  const send = jest.fn(async () => true);
  const prisma: any = {
    student: { findMany: async ({ where }: any) => rows.filter((r) => !where.ownerId || r.ownerId === where.ownerId) },
    session: { count: async ({ where }: any) => upcoming[where.OR[0].studentId] ?? 0, findFirst: async () => null, findMany: async () => [] },
  };
  const progress: any = { forStudent: async (id: number) => ({ items: items(done[id] ?? 0) }) };
  const theory: any = { config: async () => ({ enabled: true, licenses: ['B'] }) };
  const svc = new PracticeService(prisma, progress, { send } as any, { log: async () => undefined } as any, { practiceConfig: async () => ({ earlyDat: false }) } as any, theory, { get: async () => null, set: async () => undefined } as any);
  return { svc, send };
}
const office: any = { role: 'sap_lich', entityId: 7, accountId: 1 };

describe('chờ xếp thực hành', () => {
  it('chỉ gồm học viên đã xong lý thuyết và còn thiếu thực hành; chưa có buổi sắp tới lên đầu', async () => {
    const { svc } = make([stu(1), stu(2), stu(3, { endDate: '2999-01-01' }), stu(4)], { 2: 4 }, { 1: 2 });
    const r = await svc.queue(office, {});
    expect(r.items.map((x: any) => x.id)).toEqual([4, 1]);          // 2 đủ thực hành, 3 chưa xong lý thuyết; 4 chưa có buổi sắp tới
    expect(r.items[1]).toMatchObject({ upcoming: 2, needs: [expect.objectContaining({ text: 'Thực hành sa hình: còn 4 buổi' })] });
  });
  it('học viên đang học lý thuyết chỉ vào danh sách khi được bật học sớm (và đang học); hạng không học lý thuyết cố định vào ngay', async () => {
    const ongoing = (id: number, extra: any = {}, lic = 'B') => ({ ...stu(id, { endDate: '2999-01-01' }), licenseClass: lic, status: 'Đang học', ...extra });
    const early = ongoing(10); early.data = { ...early.data, practiceEarly: true } as any;
    const earlyButPaused = ongoing(11, { status: 'Bảo lưu' }); earlyButPaused.data = { ...earlyButPaused.data, practiceEarly: true } as any;
    const noTheory = { ...stu(12), licenseClass: 'A', status: 'Đang học', data: {} };
    const { svc } = make([ongoing(9), early, earlyButPaused, noTheory], {});
    const r = await svc.queue(office, {});
    expect(r.items.map((x: any) => x.id).sort()).toEqual([10, 12]);   // 9 chưa bật; 11 đang bảo lưu
    expect(r.items.find((x: any) => x.id === 10)).toMatchObject({ early: true, access: 'early' });
    expect(r.items.find((x: any) => x.id === 12)).toMatchObject({ early: false, access: 'full' });   // hạng A: không có lịch lý thuyết cố định
  });
  it('"chỉ của tôi" lọc theo người sắp lịch phụ trách', async () => {
    const { svc } = make([stu(1, { ownerId: 7 }), stu(2, { ownerId: 8 })], {});
    expect((await svc.queue(office, { mine: '1' })).items.map((x: any) => x.id)).toEqual([1]);
  });
  it('người không phải văn phòng không xem được', async () => {
    const { svc } = make([], {});
    await expect(svc.queue({ role: 'giao_vien', entityId: 3 } as any, {})).rejects.toThrow();
  });
  it('xong lý thuyết: báo học viên + người phụ trách (không có thì báo quản trị); khóa nguồn cố định để chỉ báo một lần', async () => {
    const { svc, send } = make([stu(1, { ownerId: 7 }), stu(2), stu(3, { endDate: '2999-01-01' })], {});
    expect(await svc.readyNotifications()).toBe(4);
    const calls = send.mock.calls as any[];
    expect(calls.map((c) => [c[0], c[1], c[2]])).toEqual([['hoc_vien', 1, 'reminder'], ['sap_lich', 7, 'practice_ready'], ['hoc_vien', 2, 'reminder'], ['admin', 0, 'practice_ready']]);
    expect(calls[0][4]).toContain('Thực hành sa hình: còn 4 buổi');
    expect(calls[0][5]).toBe('practice-ready-1-20261001010000');
    expect(calls[1][4]).toContain('HV1 (HV-1) đã xong lý thuyết');
  });
});

describe('đề xuất sân thô vs đề nghị tự đặt', () => {
  it('học viên đang có đề nghị đặt sân thô chờ duyệt: không duyệt đề xuất tự động (tránh xếp trùng)', async () => {
    const prisma: any = { request: { findMany: async () => [{ proposedData: { hang_muc: 'san_tho' } }] } };
    const settings: any = { get: async () => ({ '5': { items: [] } }), set: jest.fn(async () => undefined) };
    const svc = new PracticeService(prisma, {} as any, {} as any, {} as any, {} as any, {} as any, settings);
    await expect(svc.proposalApprove(office, 5)).rejects.toThrow('đề nghị tự đặt sân thô chờ duyệt');
    expect(settings.set).not.toHaveBeenCalled();
  });
});

describe('chỉnh đề xuất sân thô', () => {
  const san = { row: { id: 'st', ten: 'Sân thô', loai: 'san_tho', so_luong: 4, toi_da: 6, don_vi: 'buoi', bat_buoc: false }, value: 0, hours: 0, tracked: true, ok: false };
  const mk = (store: any) => {
    const settings: any = { get: async () => store, set: jest.fn(async () => undefined) };
    const svc = new PracticeService({} as any, { forStudent: async () => ({ items: [san] }) } as any, {} as any, {} as any, {} as any, {} as any, settings);
    return { svc, settings };
  };
  const p = { studentId: 5, fromDate: '2999-01-01', items: [{}, {}, {}, {}] };
  it('số buổi vượt tối đa 6 hoặc dưới 1 bị từ chối', async () => {
    const { svc, settings } = mk({ '5': p });
    await expect(svc.proposalReplan(office, 5, { count: 7 })).rejects.toThrow('từ 1 đến 6');
    await expect(svc.proposalReplan(office, 5, { count: 0 })).rejects.toThrow('từ 1 đến 6');
    expect(settings.set).not.toHaveBeenCalled();
  });
  it('ngày bắt đầu phải từ ngày mai; không còn đề xuất thì báo không tìm thấy', async () => {
    await expect(mk({ '5': p }).svc.proposalReplan(office, 5, { count: 5, fromDate: '2000-01-01' })).rejects.toThrow('từ ngày mai');
    await expect(mk({}).svc.proposalReplan(office, 5, { count: 5 })).rejects.toThrow('Không còn đề xuất');
  });
});

describe('đề xuất tách riêng sân thô / sa hình / DAT', () => {
  it('mỗi phần một khóa riêng: đề xuất sân thô không bị nhầm với sa hình, DAT', async () => {
    const settings: any = { get: async () => ({ '5': { studentId: 5, items: [] } }), set: jest.fn(async () => undefined) };
    const svc = new PracticeService({} as any, {} as any, {} as any, {} as any, {} as any, {} as any, settings);
    await expect(svc.proposalApprove(office, 5, 'sa_hinh')).rejects.toThrow('Không còn đề xuất');
    await expect(svc.proposalApprove(office, 5, 'duong_truong')).rejects.toThrow('Không còn đề xuất');
    await expect(svc.proposalReplan(office, 5, { category: 'duong_truong', count: 2 })).rejects.toThrow('Không còn đề xuất');
  });
});

describe('đề xuất thực hành quá hạn và duyệt hàng loạt', () => {
  const today = '2026-12-26';
  const mk = (store: Record<string, any>, owe: Record<number, boolean> = {}) => {
    const prisma: any = {
      request: { findMany: async () => [] },
      student: { findUnique: async ({ where }: any) => ({ tuitionTotal: owe[where.id] ? 10 : 0, data: {}, status: 'Đang học' }) },
      payment: { aggregate: async () => ({ _sum: { amount: 0 }, _count: { _all: 0 } }) },
    };
    const settings: any = { get: async () => store, set: jest.fn(async () => undefined) };
    const svc: any = new PracticeService(prisma, {} as any, {} as any, { log: async () => undefined } as any, {} as any, {} as any, settings);
    return { svc, settings };
  };

  it('đề xuất có buổi đã qua: dời từ ngày mai, giữ thầy cũ nếu còn trống; ghi ngày cũ', async () => {
    const store: any = { '5': { studentId: 5, name: 'HV5', category: 'san_tho', fromDate: '2026-12-12', items: [{ date: '2026-12-12', teacherId: 3, category: 'san_tho' }], warnings: [] } };
    const { svc } = mk(store);
    svc.leftOf = async () => 2;
    const calls: any[] = []; svc.planPreview = async (_u: any, b: any) => { calls.push(b); return { items: [{ date: '2026-12-28', teacherId: b.teacherId ?? 9, category: 'san_tho' }] }; };
    expect(await svc.refreshStale(store, today)).toBe(true);
    expect(calls[0]).toMatchObject({ fromDate: '2026-12-27', teacherId: 3 });
    expect(store['5']).toMatchObject({ fromDate: '2026-12-27', needReplan: false, rescheduledFrom: '2026-12-12', items: [{ date: '2026-12-28', teacherId: 3 }] });
  });

  it('không tìm được giờ mới (kể cả đổi thầy): giữ lại, gắn "Cần chọn lại"; nút duyệt bị chặn', async () => {
    const store: any = { '6': { studentId: 6, name: 'HV6', category: 'san_tho', fromDate: '2026-12-15', items: [{ date: '2026-12-15', teacherId: 3, category: 'san_tho' }], warnings: ['Nợ'] } };
    const { svc } = mk(store);
    svc.leftOf = async () => 1; svc.planPreview = async () => ({ items: [] }); svc.pendingBooking = async () => false;
    await svc.refreshStale(store, today);
    expect(store['6'].needReplan).toBe(true); expect(store['6'].items).toEqual([]); expect(store['6'].warnings[0]).toBe('Nợ'); expect(store['6'].warnings[1]).toMatch(/^Cần chọn lại/);
    await expect(svc.proposalApprove(office, 6)).rejects.toThrow('có buổi đã qua ngày');
  });

  it('đã đủ phần đó: bỏ đề xuất quá hạn', async () => {
    const store: any = { '7': { studentId: 7, category: 'san_tho', items: [{ date: '2026-12-01' }], warnings: [] } };
    const { svc } = mk(store); svc.leftOf = async () => 0;
    await svc.refreshStale(store, today); expect(store['7']).toBeUndefined();
  });

  it('duyệt hàng loạt: bỏ qua học viên còn nợ (khi bật lọc), lỗi người này không chặn người khác', async () => {
    const { svc } = mk({}, { 2: true });
    svc.proposalApprove = jest.fn(async (_u: any, id: number) => { if (id === 3) throw new Error('Có buổi đã qua'); return { message: 'ok', failCount: 0 }; });
    const r = await svc.proposalApproveMany(office, 'san_tho', [1, 2, 3, 1], true);
    expect(r.results.map((x: any) => [x.studentId, x.ok])).toEqual([[1, true], [2, false], [3, false]]);
    expect(r.results[1].message).toContain('nợ học phí'); expect(r.okCount).toBe(1); expect(svc.proposalApprove).toHaveBeenCalledTimes(2);
  });
});
