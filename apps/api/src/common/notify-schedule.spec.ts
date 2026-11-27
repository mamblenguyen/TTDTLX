import { DEFAULT_SCHEDULE, dayWord, dueNow, normalizeSchedule, parseMarks, scheduleErrors } from './notify-schedule';

describe('lịch gửi thông báo', () => {
  it('mặc định giữ hành vi cũ: nhắc lịch 18:00 trước 1 ngày, duyệt lý thuyết 08:00 thứ Hai, nợ thứ Hai, hạn đợt 3/0/-1/-7, hết hạn 30 ngày', () => {
    expect(DEFAULT_SCHEDULE.classReminder).toEqual({ enabled: true, time: '18:00', daysBefore: 1 });
    expect(DEFAULT_SCHEDULE.theoryApproval).toEqual({ enabled: true, time: '08:00', weekday: 1 });
    expect(DEFAULT_SCHEDULE.debt.weekday).toBe(1); expect(DEFAULT_SCHEDULE.installment.marks).toEqual([3, 0, -1, -7]); expect(DEFAULT_SCHEDULE.expiry.withinDays).toBe(30);
  });
  it('chuẩn hóa: giá trị sai quay về mặc định, giữ phần hợp lệ', () => {
    const c = normalizeSchedule({ classReminder: { time: '7:5', daysBefore: 99 }, debt: { time: '09:15', weekday: 5, enabled: '0' }, installment: { marks: '5, 1, 1, abc, -3' }, expiry: { withinDays: '45' } });
    expect(c.classReminder).toEqual({ enabled: true, time: '18:00', daysBefore: 1 });
    expect(c.debt).toEqual({ enabled: false, time: '09:15', weekday: 5 });
    expect(c.installment.marks).toEqual([5, 1, -3]); expect(c.expiry.withinDays).toBe(45);
    expect(normalizeSchedule(null)).toEqual(DEFAULT_SCHEDULE);
  });
  it('danh sách ngày: bỏ trùng, sắp giảm dần, rỗng/sai → mặc định', () => { expect(parseMarks('0 3 -1,3', [9])).toEqual([3, 0, -1]); expect(parseMarks('', [9])).toEqual([9]); expect(parseMarks('x', [9])).toEqual([9]); });
  it('báo lỗi nhập', () => {
    expect(scheduleErrors({ debt: { time: '25:00' } })).toHaveLength(1);
    expect(scheduleErrors({ classReminder: { time: '18:00', daysBefore: 20 }, expiry: { withinDays: 0 } })).toHaveLength(2);
    expect(scheduleErrors({ classReminder: { time: '18:00', daysBefore: 2 } })).toEqual([]);
  });
  it('đến giờ chạy: chưa tới giờ thì không; đúng giờ thì chạy; trễ chỉ chạy bù ban ngày; mỗi ngày một lần', () => {
    const at = (m: number) => ({ date: '2026-12-07', minutes: m });
    expect(dueNow('08:00', at(479), undefined, true)).toBe(false);
    expect(dueNow('08:00', at(480), undefined, false)).toBe(true);
    expect(dueNow('08:00', at(483), undefined, false)).toBe(true);
    expect(dueNow('08:00', at(600), undefined, false)).toBe(false);   // trễ 2 giờ ban đêm: bỏ qua
    expect(dueNow('08:00', at(600), undefined, true)).toBe(true);     // chạy bù ban ngày
    expect(dueNow('08:00', at(600), '2026-12-07', true)).toBe(false); // hôm nay đã chạy
    expect(dueNow('08:00', at(600), '2026-12-06', true)).toBe(true);
  });
  it('câu chỉ ngày', () => { expect([0, 1, 3].map(dayWord)).toEqual(['hôm nay', 'ngày mai', '3 ngày nữa']); });
});
