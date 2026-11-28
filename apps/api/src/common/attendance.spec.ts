import { attendanceDefaults, rosterRevision, sessionEnded, validateAttendance } from './attendance';

const th = { type: 'Thực hành', date: '2026-01-05', start: '08:00', end: '10:00', km: 40 };
const lt = { type: 'Lý thuyết', date: '2026-01-05', start: '08:00', end: '10:00', km: 0 };
const now = { date: '2026-01-05', time: '10:30' };
const ok = () => null;

describe('điểm danh (attendance-ui.php)', () => {
  it('kết thúc buổi', () => { expect(sessionEnded(lt, now)).toBe(true); expect(sessionEnded(lt, { date: '2026-01-05', time: '09:59' })).toBe(false); expect(sessionEnded({ ...lt, end: '07:00' }, now)).toBe(false); });
  it('gợi ý giờ/km', () => {
    expect(attendanceDefaults(lt, 30, null, false)).toEqual({ hours: 2, km: '' });
    expect(attendanceDefaults(th, 2, null, false)).toEqual({ hours: '', km: '' });
    expect(attendanceDefaults(th, 1, null, false)).toEqual({ hours: 2, km: 40 });
    expect(attendanceDefaults(lt, 3, null, true)).toEqual({ hours: '', km: '' });
    expect(attendanceDefaults(lt, 3, { hours: 1, km: 0 }, true)).toEqual({ hours: 1, km: 0 });
  });
  it('kiểm tra', () => {
    const e = (id: number, status: string, hours = '2', km = '') => ({ id, status, hours, km });
    expect(validateAttendance(lt, { date: '2026-01-05', time: '09:00' }, [e(1, 'co_mat')], [], ok)).toEqual({ error: 'Chỉ điểm danh buổi đã diễn ra, có giờ hợp lệ.' });
    expect(validateAttendance(lt, now, [], [], ok)).toEqual({ error: 'Cần nhập danh sách điểm danh.' });
    expect(validateAttendance(lt, now, [e(1, 'x')], [], ok)).toEqual({ error: 'Trạng thái điểm danh không hợp lệ.' });
    expect(validateAttendance(lt, now, [e(1, 'co_mat', '3')], [], ok)).toEqual({ error: 'Giờ vượt thời lượng hoặc học viên vắng còn được cộng giờ/km.' });
    expect(validateAttendance(lt, now, [e(1, 'co_mat', '2', '5')], [], ok)).toEqual({ error: 'Chỉ thực hành mới ghi quãng đường.' });
    expect(validateAttendance(lt, now, [e(1, 'vang', '2')], [], ok)).toMatchObject({ rows: expect.any(Map) });
    expect(validateAttendance(lt, now, [e(1, 'co_mat')], [2], ok)).toEqual({ error: 'Không được bỏ mất điểm danh cũ; cần ghi trạng thái mới.' });
    expect(validateAttendance(th, now, [e(1, 'co_mat', '1.5', '50'), e(2, 'co_mat', '1', '10')], [], ok)).toEqual({ error: 'Tổng giờ của các học viên vượt thời lượng buổi (2 giờ).' });
    expect(validateAttendance(th, now, [e(1, 'co_mat', '1', '500')], [], ok)).toEqual({ error: 'Số km quá lớn so với số giờ thực học (tối đa 120 km/giờ). Hãy kiểm tra lại.' });
    expect(validateAttendance(th, now, [e(1, 'co_mat', '1', '40')], [], (id) => (id === 1 ? 'Học viên không thuộc buổi này.' : null))).toEqual({ error: 'Học viên không thuộc buổi này.' });
    const good = validateAttendance(th, now, [e(1, 'co_mat', '1', '40'), e(2, 'vang')], [], ok) as any;
    expect([good.rows.get(1), good.rows.get(2)]).toEqual([{ status: 'co_mat', hours: 1, km: 40 }, { status: 'vang', hours: 0, km: 0 }]);
  });
  it('revision danh sách không phụ thuộc thứ tự', () => { expect(rosterRevision([3, 1, 2])).toBe(rosterRevision([1, 2, 3])); });
});

import { attendanceDefaults as defaultsG, validateAttendance as validateG } from './attendance';
describe('điểm danh buổi sân thô (nhóm)', () => {
  const g = { type: 'Thực hành', category: 'san_tho', date: '2026-12-01', start: '07:00', end: '08:30', km: 0 };
  const now = { date: '2026-12-02', time: '09:00' };
  it('mỗi học viên mặc định đủ thời lượng buổi (không để trống như buổi thực hành nhiều người khác)', () => {
    expect(defaultsG(g, 3, null, false)).toEqual({ hours: 1.5, km: '' });
    expect(defaultsG({ ...g, category: 'sa_hinh' }, 3, null, false)).toEqual({ hours: '', km: '' });
  });
  it('3 học viên mỗi người 1,5 giờ: hợp lệ (không cộng dồn); buổi sa hình nhiều người thì vẫn chặn tổng giờ', () => {
    const entries = [1, 2, 3].map((id) => ({ id, status: 'co_mat', hours: '1.5', km: '' }));
    expect('rows' in validateG(g, now, entries, [], () => null)).toBe(true);
    expect(validateG({ ...g, category: 'sa_hinh' }, now, entries, [], () => null)).toMatchObject({ error: expect.stringContaining('Tổng giờ') });
    expect(validateG(g, now, [{ id: 1, status: 'co_mat', hours: '2', km: '' }], [], () => null)).toMatchObject({ error: expect.stringContaining('vượt thời lượng') });
  });
});
