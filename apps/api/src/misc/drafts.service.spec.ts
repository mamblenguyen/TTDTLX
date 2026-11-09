import { DraftsService } from './drafts.service';

const u = (accountId: number) => ({ accountId } as any);

describe('DraftsService', () => {
  it('lưu theo tài khoản, lấy một lần, tài khoản khác không thấy', () => {
    const s = new DraftsService(), t = 1_000_000;
    s.save(u(1), { id: 5, action: 'sua', values: { ho_ten: 'A' } }, t);
    expect(s.take(u(2), t)).toBeNull();
    expect(s.take(u(1), t + 1000)).toEqual({ id: 5, action: 'sua', values: { ho_ten: 'A' } });
    expect(s.take(u(1), t + 1000)).toBeNull();
  });
  it('hết hạn sau 30 phút', () => {
    const s = new DraftsService(), t = 5_000_000;
    s.save(u(1), { id: 0, action: 'them', values: { x: '1' } }, t);
    expect(s.take(u(1), t + 31 * 60_000)).toBeNull();
  });
  it('từ chối nháp không phải đối tượng hoặc quá lớn', () => {
    const s = new DraftsService();
    expect(() => s.save(u(1), { values: 'x' })).toThrow();
    expect(() => s.save(u(1), { values: { a: 'x'.repeat(300_000) } })).toThrow();
  });
});
