import { ProgressService } from './progress.service';

const row = { id: '1', ten: 'Lý thuyết tại lớp', loai: 'ly_thuyet', so_luong: 6, don_vi: 'buoi', bat_buoc: true };
const att = (type: string, category: string) => ({ attendanceStatus: 'co_mat', hours: 3, distanceKm: 0, session: { type, category, content: '', date: new Date('2026-11-29T00:00:00Z'), startTime: '07:00', endTime: '10:00', vehicle: null } });
function svc(student: any, attendance: any[]) {
  const prisma: any = { student: { findUnique: async () => student }, attendance: { findMany: async () => attendance } };
  return new ProgressService(prisma);
}
const base = { id: 1, curriculumSnapshot: { rows: [row] }, courseId: null, currentLicense: null, classId: null, onlineHours: 0 };

describe('tiến độ lý thuyết không theo điểm danh', () => {
  it('có lịch lý thuyết cố định: điểm danh buổi lý thuyết không làm tăng tiến độ', async () => {
    const p: any = await svc({ ...base, data: { theory: { endDate: '2999-01-01', endTime: '10:00' } } }, [att('Lý thuyết', 'ly_thuyet'), att('Lý thuyết', 'ly_thuyet')]).forStudent(1);
    expect(p.items[0].value).toBe(0);
  });
  it('xong chuỗi buổi theo lịch thì mặc định đủ, kể cả không điểm danh buổi nào', async () => {
    const p: any = await svc({ ...base, data: { theory: { endDate: '2020-01-01', endTime: '10:00' } } }, []).forStudent(1);
    expect(p.items[0].value).toBe(6); expect(p.items[0].ok).toBe(true);
  });
  it('học viên không có lịch cố định (vd. hạng A): vẫn tính theo điểm danh như cũ', async () => {
    const p: any = await svc({ ...base, data: {} }, [att('Lý thuyết', 'ly_thuyet')]).forStudent(1);
    expect(p.items[0].value).toBe(1);
  });
});
