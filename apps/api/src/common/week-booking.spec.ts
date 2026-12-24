import { bookingWindow, isoDow, normalizeWeekCfg, weekStart, weeksIn, windowFromExp, WEEK_CFG_DEFAULT } from './week-booking';

describe('chọn lịch theo tuần', () => {
  it('thứ trong tuần, đầu tuần (Thứ 2 → Chủ nhật)', () => {
    expect(isoDow('2026-12-25')).toBe(5);   // Thứ 6
    expect(isoDow('2026-12-27')).toBe(7);   // Chủ nhật
    expect(weekStart('2026-12-27')).toBe('2026-12-21'); expect(weekStart('2026-12-28')).toBe('2026-12-28');
    expect(weeksIn('2026-12-25', '2027-01-03')).toEqual(['2026-12-21', '2026-12-28']);
  });
  it('khoảng hiển thị: chỉ tuần sau / tuần này + sau / N ngày', () => {
    const c = { ...WEEK_CFG_DEFAULT, bat: true };
    expect(bookingWindow(c, '2026-12-25')).toEqual({ from: '2026-12-28', until: '2027-01-03' });
    expect(bookingWindow({ ...c, hienThi: 'tuan_nay_va_sau' }, '2026-12-25')).toEqual({ from: '2026-12-25', until: '2027-01-03' });
    expect(bookingWindow({ ...c, hienThi: 'n_ngay', soNgay: 7 }, '2026-12-25')).toEqual({ from: '2026-12-25', until: '2027-01-01' });
  });
  it('chuẩn hóa cấu hình: mặc định tắt, 1 buổi, mời Thứ 6; giá trị sai về mặc định', () => {
    expect(normalizeWeekCfg(null)).toEqual({ bat: false, soBuoi: 1, ngayMoi: [5], hienThi: 'tuan_sau', soNgay: 10, moiNgay1: true, moiDauNgay: true });
    expect(normalizeWeekCfg({ bat: true, soBuoi: '2', ngayMoi: ['5', 7, 9, 5], hienThi: 'n_ngay', soNgay: 14 })).toEqual({ bat: true, soBuoi: 2, ngayMoi: [5, 7], hienThi: 'n_ngay', soNgay: 14, moiNgay1: true, moiDauNgay: true });
    expect(normalizeWeekCfg({ soBuoi: 0, ngayMoi: [], hienThi: 'x', soNgay: 99 })).toEqual(WEEK_CFG_DEFAULT);
  });
});

describe('khoảng ngày theo link mời', () => {
  it('link theo tuần hết hạn Chủ nhật: mở trễ vẫn đúng tuần trong tin; link khác mẫu → null', () => {
    const c = { ...WEEK_CFG_DEFAULT, bat: true };
    expect(windowFromExp(c, '2026-12-28', '2027-01-03')).toEqual({ from: '2026-12-28', until: '2027-01-03' });   // tin Thứ 6 25/12, mở Thứ 2 28/12
    expect(windowFromExp(c, '2026-12-30', '2027-01-03')).toEqual({ from: '2026-12-30', until: '2027-01-03' });   // ngày đã qua bị bỏ
    expect(windowFromExp(c, '2026-12-28', '2027-01-02')).toBeNull();   // hạn không phải Chủ nhật (link cũ)
    expect(windowFromExp({ ...c, hienThi: 'n_ngay' }, '2026-12-28', '2027-01-03')).toBeNull();
  });
});
