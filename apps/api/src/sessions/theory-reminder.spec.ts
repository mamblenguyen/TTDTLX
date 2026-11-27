import { TheoryService } from './theory.service';

const stu = (id: number, branchId: number, choice?: string) => ({ id, fullName: 'HV' + id, phone: '', licenseClass: 'B', profileCode: '', status: 'Đang học', intakeDate: null, branchId, data: choice ? { theoryChoice: { mode: choice } } : {} });
function make(rows: any[], staff: any[]) {
  const send = jest.fn(async () => true);
  const prisma: any = { student: { findMany: async () => rows }, staff: { findMany: async () => staff } };
  const svc = new TheoryService(prisma, { get: async () => null } as any, {} as any, { send } as any, {} as any, { defaultId: async () => 1, all: async () => [{ id: 1, name: 'A' }, { id: 2, name: 'B' }] } as any);
  return { svc, send };
}
// 2026-11-30 là thứ Hai; 2026-12-01 là thứ Ba
describe('nhắc thứ Hai duyệt lịch lý thuyết', () => {
  const rows = [stu(1, 1, 'online'), stu(2, 0), stu(3, 2, 'offline'), stu(4, 2)];
  const staff = [{ id: 10, role: 'admin', superAdmin: true, branchIds: null }, { id: 11, role: 'sap_lich', superAdmin: false, branchIds: [2] }, { id: 12, role: 'sap_lich', superAdmin: false, branchIds: null }, { id: 13, role: 'admin', superAdmin: false, branchIds: [9] }];
  it('chỉ chạy vào thứ Hai', async () => { const { svc, send } = make(rows, staff); expect(await svc.mondayReminders('2026-12-01')).toBe(0); expect(send).not.toHaveBeenCalled(); });
  it('mỗi người một thông báo, đếm đúng theo chi nhánh phụ trách; người không có học viên chờ thì không nhận', async () => {
    const { svc, send } = make(rows, staff);
    expect(await svc.mondayReminders('2026-11-30')).toBe(3);
    const calls = send.mock.calls as any[];
    const by = Object.fromEntries(calls.map((c) => [c[1], c[4]]));
    expect(by[10]).toContain('Có 4 học viên'); expect(by[10]).toContain('2 đã chọn');   // super admin: tất cả chi nhánh
    expect(by[11]).toContain('Có 2 học viên');                                         // chi nhánh 2
    expect(by[12]).toContain('Có 2 học viên');                                         // chưa cấu hình = chi nhánh mặc định (1 và 0)
    expect(by[13]).toBeUndefined();                                                    // chi nhánh 9 không có ai chờ
    expect(calls.every((c) => c[2] === 'theory_approval' && /^theory-approve-2026\d\d-/.test(c[5]))).toBe(true);
  });
  it('không có học viên chờ thì không gửi', async () => { const { svc, send } = make([], staff); expect(await svc.mondayReminders('2026-11-30')).toBe(0); expect(send).not.toHaveBeenCalled(); });
});
