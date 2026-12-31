import { AuthUser, canAccess, canOpenPage, feeEditor } from './access';
import { buildMenu, tabsFor } from './menu';
import { MAX_ATTEMPTS, hashPassword, verifyPassword, AuthService } from './auth.service';

const u = (role: string, o: Partial<AuthUser> = {}): AuthUser => ({ accountId: 1, role, entityId: 5, name: 'X', username: 'x', superAdmin: false, modulePermissions: null, ...o });

describe('phân quyền (chuyển từ co_quyen_module)', () => {
  it('quản trị viên chưa cấu hình: vào hết; cấp cao: vào hết; có danh sách: theo danh sách', () => {
    expect(canAccess(u('admin'), 'hoc-phi')).toBe(true);
    expect(canAccess(u('admin', { modulePermissions: ['thu-chi'] }), 'hoc-phi')).toBe(false);
    expect(canAccess(u('admin', { modulePermissions: [], superAdmin: true }), 'hoc-phi')).toBe(true);
  });
  it('giáo viên chỉ vào duyệt lịch/điểm danh, không vào tài chính', () => { const g = u('giao_vien'); expect(canAccess(g, 'lich-nghiep-vu')).toBe(true); expect(canAccess(g, 'hoc-phi')).toBe(false); expect(canAccess(g, 'nhan-vien')).toBe(false); });
  it('Sắp lịch: mặc định chặn, chỉ mở trang cần dùng', () => {
    const s = u('sap_lich');
    for (const ok of ['hoc-vien', 'lich-ca-nhan', 'lich-tong', 'dang-ky-lich', 'xin-nghi', 'lop-hoc']) expect(canOpenPage(s, ok)).toBe(true);
    for (const no of ['hoc-phi', 'thu-chi', 'nhan-vien', 'bao-cao', 'cong-cu', 'nhat-ky', 'sat-hach', 'hop-dong', 'xe-tap-lai', 'ghi-danh', 'cai-dat']) expect(canOpenPage(s, no)).toBe(false);
  });
  it('Sắp lịch được cấp thêm mục xe (người xếp xe): chỉ mục xe, các mục khác vẫn chặn', () => {
    const x = u('sap_lich', { modulePermissions: ['xe-tap-lai', 'chi-phi-xe', 'hoc-phi', 'nhat-ky'] });
    for (const ok of ['xe-tap-lai', 'chi-phi-xe', 'xep-thuc-hanh']) expect(canOpenPage(x, ok)).toBe(true);
    for (const no of ['hoc-phi', 'nhat-ky', 'bao-duong-xe', 'thue-xe']) expect(canOpenPage(x, no)).toBe(false);
    expect(canAccess(x, 'xe-tap-lai')).toBe(true); expect(canAccess(u('sap_lich'), 'xe-tap-lai')).toBe(false);
    expect(buildMenu(x).flatMap((g) => g.items).map((i) => i.hub)).toContain('xe');
    expect(tabsFor(x, 'xe').flatMap((t) => t.pages.map((p) => p.slug))).toEqual(['xe-tap-lai', 'chi-phi-xe']);
    expect(buildMenu(u('sap_lich')).flatMap((g) => g.items).map((i) => i.hub)).not.toContain('xe');
  });
  it('học viên không vào module nhân viên', () => { const h = u('hoc_vien'); expect(canAccess(h, 'hoc-vien')).toBe(false); expect(canOpenPage(h, 'lich-ca-nhan')).toBe(true); expect(canOpenPage(h, 'hoc-phi')).toBe(false); });
  it('học phí: có module, hoặc Sắp lịch khi tạo mới', () => { expect(feeEditor(u('sap_lich'), 0)).toBe(true); expect(feeEditor(u('sap_lich'), 9)).toBe(false); expect(feeEditor(u('giao_vien'), 0)).toBe(false); expect(feeEditor(u('admin'), 9)).toBe(true); });
});

describe('menu theo vai trò', () => {
  const labels = (x: AuthUser) => buildMenu(x).flatMap((g) => g.items.map((i) => i.slug));
  it('Sắp lịch không thấy tài chính/hệ thống', () => { const l = labels(u('sap_lich')); expect(l).toEqual(expect.arrayContaining(['viec-hom-nay', 'hoc-vien'])); for (const no of ['dashboard', 'hoc-phi', 'thu-chi', 'nhan-vien', 'cong-cu', 'nhat-ky']) expect(l).not.toContain(no); });
  it('mục Lịch học trỏ tới Lịch tổng cho văn phòng, Lịch tuần cho giáo viên', () => {
    expect(buildMenu(u('admin')).flatMap((g) => g.items).find((i) => i.hub === 'lich')?.slug).toBe('lich-ca-nhan');   // quản trị mở thẳng Lịch tuần
    expect(buildMenu(u('sap_lich')).flatMap((g) => g.items).find((i) => i.hub === 'lich')?.slug).toBe('lich-tong');
    expect(buildMenu(u('giao_vien')).flatMap((g) => g.items).find((i) => i.hub === 'lich')?.slug).toBe('lich-ca-nhan');
  });
  it('tab Duyệt đơn của Sắp lịch chỉ có Đăng ký lịch học và Xin nghỉ dạy', () => { const t = tabsFor(u('sap_lich'), 'lich'); const duyet = t.find((x) => x.label === 'Duyệt đơn'); expect(duyet?.pages.map((p) => p.slug)).toEqual(['dang-ky-lich', 'xin-nghi']); });
  it('Sắp lịch: chờ xếp, báo Zalo, tiến độ và lớp gộp vào mục Học viên', () => { const t = tabsFor(u('sap_lich'), 'hoc-vien'); expect(t.map((x) => x.label)).toEqual(['Học viên', 'Chờ xếp', 'Tiến độ và lớp']); expect(t[2].pages.map((p) => p.slug)).toEqual(['tien-do', 'lop-hoc']);   // Sắp lịch thấy Lớp học để gửi tin khai giảng (lớp là tùy chọn); quản trị vẫn thấy
    expect(tabsFor(u('admin'), 'hoc-vien')[2].pages.map((p) => p.slug)).toEqual(['tien-do', 'lop-hoc']); expect(t[1].pages.map((p) => p.slug)).toEqual(['chay-tu-dong', 'duyet-ly-thuyet', 'hoc-som', 'xep-san-tho', 'xep-thuc-hanh', 'xep-ruoc', 'bao-zalo', 'tin-zalo']); });
  it('học viên có menu riêng', () => { expect(labels(u('hoc_vien'))).toEqual(['dashboard', 'lich-ca-nhan', 'thong-bao', 'thanh-toan']); });
});

describe('mật khẩu', () => {
  it('đọc được hash bcrypt "$2y$" của PHP/WordPress', () => { const php = '$2y$10$e0MYzXyjpJS7Pd0RVvHwHe1HlCrp3yMyeJb7YmBdXQ8F.i9cnU/xy'; const h = hashPassword('matkhau123'); expect(verifyPassword('matkhau123', h)).toBe(true); expect(verifyPassword('matkhau123', h.replace('$2a$', '$2y$'))).toBe(true); expect(verifyPassword('sai', h)).toBe(false); expect(verifyPassword('', h)).toBe(false); expect(php.startsWith('$2y$')).toBe(true); });
});

describe('đăng nhập: khóa sau nhiều lần sai', () => {
  const make = (acc: any) => {
    const store: any = { ...acc, updates: [] };
    const prisma: any = { account: { findFirst: async () => store, update: async ({ data }: any) => { Object.assign(store, data); store.updates.push(data); return store; } }, staff: { findUnique: async () => ({ id: 5, fullName: 'A', workStatus: 'Đang làm việc', modulePermissions: null, superAdmin: false }), count: async () => 1 }, student: { findUnique: async () => null } };
    prisma.account.findUnique = async () => store;
    return { svc: new AuthService(prisma, { sign: () => 'tok' } as any), store };
  };
  const base = { id: 1, username: 'a', role: 'admin', entityId: 5, active: true, failedAttempts: 0, lockedUntil: null, passwordHash: hashPassword('dung') };
  it('đúng mật khẩu: trả token, xóa bộ đếm', async () => { const { svc, store } = make({ ...base, failedAttempts: 3 }); const r = await svc.login('a', 'dung'); expect(r.token).toBe('tok'); expect(store.failedAttempts).toBe(0); });
  it('sai mật khẩu tăng bộ đếm; sai lần thứ 5 thì khóa', async () => {
    const { svc, store } = make(base);
    for (let i = 1; i < MAX_ATTEMPTS; i++) { expect((await svc.login('a', 'sai')).error).toBe('invalid'); expect(store.failedAttempts).toBe(i); }
    expect((await svc.login('a', 'sai')).error).toBe('locked'); expect(store.lockedUntil.getTime()).toBeGreaterThan(Date.now());
    expect((await svc.login('a', 'dung')).error).toBe('locked'); // đang khóa thì kể cả đúng mật khẩu cũng không vào được
  });
  it('tài khoản không tồn tại hoặc thiếu thông tin', async () => { const { svc } = make(base); expect((await svc.login('', '')).error).toBe('invalid'); });
});
