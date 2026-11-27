import { catchUpAllowed, dailyAt, msUntilNext } from './jobs.service';

const vn = (iso: string) => Date.parse(iso + '+07:00');   // mốc theo giờ Việt Nam

describe('giờ chạy việc hằng ngày', () => {
  it('mặc định 18:00; đọc được HH:MM hợp lệ; sai định dạng thì về 18:00', () => {
    expect(dailyAt('')).toEqual([18, 0]); expect(dailyAt(undefined)).toEqual([18, 0]);
    expect(dailyAt('07:30')).toEqual([7, 30]); expect(dailyAt('7:05')).toEqual([7, 5]);
    expect(dailyAt('25:00')).toEqual([18, 0]); expect(dailyAt('abc')).toEqual([18, 0]); expect(dailyAt('18:75')).toEqual([18, 0]);
  });
  it('lần chạy kế tiếp: hôm nay nếu chưa tới giờ, ngày mai nếu đã qua', () => {
    expect(msUntilNext(vn('2026-11-23T10:00:00'), 18, 0)).toBe(8 * 3600e3);
    expect(msUntilNext(vn('2026-11-23T18:00:00'), 18, 0)).toBe(24 * 3600e3);   // đúng giờ: tính cho ngày mai, không chạy lặp
    expect(msUntilNext(vn('2026-11-23T20:30:00'), 18, 0)).toBe(21.5 * 3600e3);
    expect(msUntilNext(vn('2026-11-23T00:05:00'), 18, 0)).toBe((17 * 60 + 55) * 60e3);
  });
  it('chạy bù khi khởi động chỉ trong 07:00–21:00 giờ Việt Nam', () => {
    expect(catchUpAllowed(vn('2026-11-23T03:00:00'))).toBe(false); expect(catchUpAllowed(vn('2026-11-23T06:59:00'))).toBe(false);
    expect(catchUpAllowed(vn('2026-11-23T07:00:00'))).toBe(true); expect(catchUpAllowed(vn('2026-11-23T20:59:00'))).toBe(true);
    expect(catchUpAllowed(vn('2026-11-23T21:00:00'))).toBe(false); expect(catchUpAllowed(vn('2026-11-23T00:10:00'))).toBe(false);
  });
});

import { morningAt } from './jobs.service';
describe('morningAt', () => {
  it('mặc định 08:00, đọc được HH:MM, sai thì về mặc định', () => {
    expect(morningAt(undefined)).toEqual([8, 0]);
    expect(morningAt('07:30')).toEqual([7, 30]);
    expect(morningAt('25:00')).toEqual([8, 0]);
  });
});
