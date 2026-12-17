import { eveningOffSlot, gearOk, studentGear, teachesEvening } from './auto-limits';
import { availabilityErrors } from './rules';

describe('giới hạn tự chọn thầy/xe', () => {
  it('thầy chưa khai báo thì vẫn dạy tối; khai "không" thì chặn đúng buổi tối, không chặn buổi chiều kết thúc 17:30', () => {
    expect(teachesEvening(null)).toBe(true); expect(teachesEvening({})).toBe(true); expect(teachesEvening({ day_toi: false })).toBe(false);
    const s = [eveningOffSlot('2027-01-05')];
    expect(availabilityErrors(s, '2027-01-05', '18:00', '21:00').length).toBeGreaterThan(0);
    expect(availabilityErrors(s, '2027-01-05', '13:00', '17:30')).toEqual([]);
    expect(availabilityErrors(s, '2027-01-05', '07:30', '11:00')).toEqual([]);
    expect(availabilityErrors(s, '2027-01-06', '18:00', '21:00')).toEqual([]);
  });
  it('loại số theo tên khóa học', () => {
    expect(studentGear('B', 'Học và thi sát hạch B số sàn')).toBe('manual');
    expect(studentGear('B', 'Học và thi sát hạch B số tự động')).toBe('auto');
    expect(studentGear('B1', null)).toBe('auto');
    expect(studentGear('C1', 'Học và thi sát hạch C1')).toBeNull();
    expect(studentGear('B', null)).toBeNull();
  });
  it('xe hợp loại số', () => {
    expect(gearOk('auto', true)).toBe(true); expect(gearOk('auto', false)).toBe(false);
    expect(gearOk('manual', false)).toBe(true); expect(gearOk('manual', true)).toBe(false);
    expect(gearOk('manual', true, 'duong_truong', true)).toBe(true);    // còn thiếu giờ xe số tự động
    expect(gearOk('manual', true, 'san_tho', true)).toBe(false);
    expect(gearOk(null, true)).toBe(true); expect(gearOk(null, false)).toBe(true);
  });
});
