import { ProgressService } from './progress.service';

const row = { id: '1', ten: 'Lý thuyết tại lớp', loai: 'ly_thuyet', so_luong: 6, don_vi: 'buoi', bat_buoc: true };
const att = (type: string, category: string) => ({ attendanceStatus: 'co_mat', hours: 3, distanceKm: 0, session: { type, category, content: '', date: new Date('2026-11-29T00:00:00Z'), startTime: '07:00', endTime: '10:00', vehicle: null } });
function svc(student: any, attendance: any[], sanTho: any[] = []) {
  const prisma: any = { student: { findUnique: async () => student }, attendance: { findMany: async () => attendance }, session: { findMany: async () => sanTho, findFirst: async () => null }, request: { findMany: async () => [] }, sessionParticipant: { findMany: async () => [] } };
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

describe('sân thô tự tính tiến độ; giờ chạy tối do giáo viên báo cáo', () => {
  const rows = [
    { id: 's', ten: 'Sân thô', loai: 'san_tho', so_luong: 4, toi_da: 6, don_vi: 'buoi', bat_buoc: false },
    { id: 'n', ten: 'Chạy ban đêm', loai: 'ban_dem', so_luong: 2, don_vi: 'gio', bat_buoc: true },
  ];
  const st = { ...base, curriculumSnapshot: { rows }, data: {} };
  const sess = (date: string, s = '15:00', e = '16:30') => ({ type: 'Thực hành', category: 'san_tho', content: '', date: new Date(date + 'T00:00:00Z'), startTime: s, endTime: e });
  it('buổi sân thô đã kết thúc tự tính đã học (đủ thời lượng), không cần điểm danh; buổi chưa diễn ra thì chưa', async () => {
    const p: any = await svc(st, [], [sess('2020-01-05'), sess('2020-01-06'), sess('2999-01-01')]).forStudent(1);
    expect(p.items[0].value).toBe(2); expect(p.items[0].hours).toBe(3);
  });
  it('sân thô không có buổi nào đã xếp thì 0', async () => {
    const p: any = await svc(st, [], []).forStudent(1);
    expect(p.items[0].value).toBe(0);
  });
  const dat = (hours: number, night: number | null) => ({ attendanceStatus: 'co_mat', hours, distanceKm: 40, nightHours: night, session: { type: 'Thực hành', category: 'duong_truong', content: '', date: new Date('2026-11-29T00:00:00Z'), startTime: '08:00', endTime: '10:00', vehicle: null } });
  it('giờ chạy tối: lấy theo số giáo viên nhập; không nhập (null) thì tự tính theo giờ của buổi', async () => {
    const a: any = await svc(st, [dat(2, 1.5)]).forStudent(1);
    expect(a.items[1].value).toBe(1.5);                       // buổi sáng nhưng giáo viên báo 1,5 giờ tối → tính theo báo cáo
    const b: any = await svc(st, [dat(2, null)]).forStudent(1);
    expect(b.items[1].value).toBe(0);                         // buổi 08:00–10:00 không có giờ tối
  });
});
