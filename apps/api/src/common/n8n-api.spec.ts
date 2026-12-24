import { firstInstallmentPaid, hvIdOf, onlineLicenseOk, parseHvId, phoneTail, sameKey } from './n8n-api';

describe('API n8n: hàm thuần', () => {
  it('hv_id cơ số 36', () => {
    expect(parseHvId('4t25')).toBe(224285);
    expect(hvIdOf(224285)).toBe('4t25');
    expect(parseHvId('4T25')).toBe(224285);
    for (const bad of ['', '0', '-1', 'a b', 'x'.repeat(11), null, undefined]) expect(parseHvId(bad)).toBe(0);
  });
  it('số điện thoại lấy 9 số cuối', () => {
    expect(phoneTail('0352423133')).toBe('352423133');
    expect(phoneTail('+84 352 423 133')).toBe('352423133');
    expect(phoneTail('84352423133')).toBe('352423133');
    expect(phoneTail('12345')).toBe('');
  });
  it('online: B, C1 hoặc nâng hạng', () => {
    expect(onlineLicenseOk('B', null)).toBe(true);
    expect(onlineLicenseOk('c1', '')).toBe(true);
    expect(onlineLicenseOk('C', null)).toBe(false);
    expect(onlineLicenseOk('C', 'B')).toBe(true);
    expect(onlineLicenseOk('D', '  ')).toBe(false);
  });
  it('học phí lần 1', () => {
    const sch = [{ date: '2026-02-01', amount: 5_000_000 }, { date: '2026-01-01', amount: 3_000_000 }];
    expect(firstInstallmentPaid(0, 0, [])).toBe(true);
    expect(firstInstallmentPaid(10_000_000, 0, sch)).toBe(false);
    expect(firstInstallmentPaid(10_000_000, 2_999_000, sch)).toBe(false);
    expect(firstInstallmentPaid(10_000_000, 3_000_000, sch)).toBe(true);
    expect(firstInstallmentPaid(10_000_000, 0, [])).toBe(false);
    expect(firstInstallmentPaid(10_000_000, 1, [])).toBe(true);
    expect(firstInstallmentPaid(2_000_000, 2_000_000, [{ date: '2026-01-01', amount: 9_000_000 }])).toBe(true);
    // 4t3k: đợt 1 500.000 có hạn, đợt 2 15.000.000 chưa định ngày; đã thu 8.000.000 (nhiều phiếu, nhãn đợt nào cũng được) → đủ đợt 1
    expect(firstInstallmentPaid(15_500_000, 8_000_000, [{ date: '2026-12-24', amount: 500_000 }, { date: '', amount: 15_000_000 }])).toBe(true);
    expect(firstInstallmentPaid(15_500_000, 8_000_000, [{ date: '', amount: 15_000_000 }, { date: '2026-12-24', amount: 500_000 }])).toBe(true);
    expect(firstInstallmentPaid(15_500_000, 400_000, [{ date: '2026-12-24', amount: 500_000 }, { date: '', amount: 15_000_000 }])).toBe(false);
  });
  it('so khóa', () => {
    expect(sameKey('abc', 'abc')).toBe(true);
    expect(sameKey('abd', 'abc')).toBe(false);
    expect(sameKey(undefined, 'abc')).toBe(false);
    expect(sameKey('abc', '')).toBe(false);
  });
});

import { hangLabel } from './n8n-api';
describe('hạng gửi n8n', () => {
  it('thêm loại số theo tên khóa học', () => {
    expect(hangLabel('B', 'Học và thi sát hạch B số sàn')).toBe('B số sàn');
    expect(hangLabel('B', 'Học và thi sát hạch B số tự động')).toBe('B số tự động');
    expect(hangLabel('C1', 'Học và thi sát hạch C1')).toBe('C1');
    expect(hangLabel('C', null)).toBe('C');
    expect(hangLabel('', 'B số sàn')).toBe('');
  });
});
