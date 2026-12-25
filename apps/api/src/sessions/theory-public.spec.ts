import { TheoryService } from './theory.service';
import { makeConfirmToken } from '../common/theory';
import { jwtSecret } from '../auth/auth.service';
import { nowVN } from '../common/time';

const hm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
function make(startOffsetMin: number, enrolledAt = '2026-11-30T01:00:00.000Z') {
  const now = nowVN(), start = Math.min(23 * 60, Math.max(0, now.minutes + startOffsetMin));
  const session = { id: 77, classId: null, type: 'Lý thuyết', date: new Date(now.date + 'T00:00:00Z'), startTime: hm(start), endTime: hm(Math.min(23 * 60 + 59, start + 180)), location: 'https://zoom.us/j/1', data: { theory: true, mode: 'online' } };
  const created: any[] = [];
  const prisma: any = {
    student: { findUnique: async () => ({ id: 5, fullName: 'Nguyễn Văn Dũng', status: 'Đang học', data: { theory: { mode: 'online', enrolledAt, endDate: '2999-01-01', endTime: '10:00' } } }) },
    zaloContact: { findFirst: async () => null },
    sessionParticipant: { findMany: async () => [{ kind: 'guest', sessionId: 77, session }, ...created.map((c) => ({ kind: 'confirmed', sessionId: c.sessionId, session }))], createMany: async ({ data }: any) => { created.push(...data); } },
  };
  const svc = new TheoryService(prisma, { get: async () => null } as any, {} as any, {} as any, {} as any, {} as any);
  return { svc, created, token: makeConfirmToken(5, enrolledAt, jwtSecret()) };
}
// Cố định giờ (10:00 giờ VN) để test không phụ thuộc lúc chạy, nhất là gần nửa đêm.
beforeAll(() => { jest.useFakeTimers({ now: new Date('2026-12-06T03:00:00Z') }); });
afterAll(() => { jest.useRealTimers(); });
describe('trang xác nhận công khai (link Zalo)', () => {
  it('trong khung giờ: xem được buổi, bấm thì ghi nhận; bấm lại không ghi trùng trạng thái', async () => {
    const { svc, created, token } = make(10); // buổi bắt đầu sau 10 phút → đang mở xác nhận
    const info: any = await svc.publicInfo(token);
    expect(info.state).toBe('open'); expect(info.name).toBe('Dũng');
    const r: any = await svc.publicConfirm(token);
    expect(created).toEqual([{ sessionId: 77, studentId: 5, kind: 'confirmed' }]);
    expect(r.state).toBe('confirmed');
  });
  it('buổi còn xa vẫn xác nhận được ngay (chỉ để báo sẽ đến), bấm lại không ghi trùng', async () => {
    const { svc, created, token } = make(120);
    expect((await svc.publicInfo(token) as any).state).toBe('open');
    await svc.publicConfirm(token);
    expect(created).toHaveLength(1);
    await svc.publicConfirm(token); // đã xác nhận rồi → giữ nguyên
    expect(created).toHaveLength(1);
  });
  it('mã sai, mã của lần xếp lịch cũ hoặc mã giả đều bị từ chối như nhau', async () => {
    const { svc, token } = make(10);
    await expect(svc.publicInfo('abc')).rejects.toThrow(/không hợp lệ/);
    await expect(svc.publicInfo(token.slice(0, -2) + 'zz')).rejects.toThrow(/không hợp lệ/);
    await expect(svc.publicInfo(makeConfirmToken(5, 'lan-xep-cu', jwtSecret()))).rejects.toThrow(/không hợp lệ/);
  });
});
