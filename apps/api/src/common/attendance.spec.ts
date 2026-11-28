import { isDatSession,  attendanceDefaults, rosterRevision, sessionEnded, validateAttendance } from './attendance';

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
    expect([good.rows.get(1), good.rows.get(2)]).toEqual([{ status: 'co_mat', hours: 1, km: 40, night: null }, { status: 'vang', hours: 0, km: 0, night: null }]);
  });
  it('báo cáo DAT: giờ chạy tối hợp lệ, không vượt giờ thực học, chỉ buổi DAT mới nhận', () => {
    const dat = { type: 'Thực hành', date: '2026-01-05', start: '07:00', end: '09:00', km: 0, category: 'duong_truong' };
    const now = { date: '2026-01-06', time: '09:00' }, ok = () => null;
    const e = (night: string | undefined, status = 'co_mat', hours = '2', km = '80') => ({ id: 1, status, hours, km, ...(night === undefined ? {} : { night }) });
    expect(isDatSession(dat)).toBe(true); expect(isDatSession({ ...dat, category: 'sa_hinh' })).toBe(false);
    expect((validateAttendance(dat, now, [e('1.5')], [], ok) as any).rows.get(1)).toEqual({ status: 'co_mat', hours: 2, km: 80, night: 1.5 });
    expect((validateAttendance(dat, now, [e('')], [], ok) as any).rows.get(1).night).toBe(0);        // để trống = báo cáo 0 giờ tối
    expect((validateAttendance(dat, now, [e(undefined)], [], ok) as any).rows.get(1).night).toBeNull(); // không gửi = tự tính theo giờ buổi
    expect(validateAttendance(dat, now, [e('2.5')], [], ok)).toEqual({ error: 'Giờ chạy tối không được lớn hơn giờ thực học.' });
    expect(validateAttendance(dat, now, [e('-1')], [], ok)).toMatchObject({ error: expect.stringContaining('Giờ chạy tối') });
    expect((validateAttendance(dat, now, [e('1', 'vang', '0', '0')], [], ok) as any).rows.get(1).night).toBe(0);   // vắng: không cộng gì
    expect((validateAttendance({ ...dat, category: 'sa_hinh' }, now, [e('1')], [], ok) as any).rows.get(1).night).toBeNull(); // buổi khác bỏ qua giờ tối
  });
  it('DAT: giờ thực học theo phiên chạy, vượt giờ đã xếp vẫn hợp lệ đến 8 giờ; buổi khác vẫn bị giới hạn theo thời lượng', () => {
    const dat = { type: 'Thực hành', date: '2026-01-05', start: '13:00', end: '15:00', km: 0, category: 'duong_truong' }, now = { date: '2026-01-06', time: '09:00' }, ok = () => null;
    const e = (hours: string, km = '100') => ({ id: 1, status: 'co_mat', hours, km, night: '0' });
    expect((validateAttendance(dat, now, [e('5')], [], ok) as any).rows.get(1).hours).toBe(5);
    expect((validateAttendance(dat, now, [e('8', '300')], [], ok) as any).rows.get(1).hours).toBe(8);
    expect(validateAttendance(dat, now, [e('8.5')], [], ok)).toMatchObject({ error: expect.stringContaining('tối đa 8 giờ') });
    expect(validateAttendance(dat, now, [e('4', '600')], [], ok)).toMatchObject({ error: expect.stringContaining('Số km quá lớn') });
    expect(validateAttendance({ ...dat, category: 'sa_hinh' }, now, [e('3')], [], ok)).toMatchObject({ error: expect.stringContaining('Giờ vượt thời lượng') });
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
