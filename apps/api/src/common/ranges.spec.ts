import { RANGE_PRESETS, buildRevenueSeries, rangeFromPreset } from './ranges';

const T = '2026-10-30';
describe('rangeFromPreset (giờ Việt Nam)', () => {
  it('các bộ lọc nhanh', () => {
    expect(rangeFromPreset('homnay', '', '', T)).toEqual([T, T]);
    expect(rangeFromPreset('homqua', '', '', T)).toEqual(['2026-10-29', '2026-10-29']);
    expect(rangeFromPreset('7ngay', '', '', T)).toEqual(['2026-10-24', T]);
    expect(rangeFromPreset('30ngay', '', '', T)).toEqual(['2026-10-01', T]);
    expect(rangeFromPreset('90ngay', '', '', T)).toEqual(['2026-08-02', T]);
    expect(rangeFromPreset('thangnay', '', '', T)).toEqual(['2026-10-01', T]);
    expect(rangeFromPreset('thangtruoc', '', '', T)).toEqual(['2026-09-01', '2026-09-30']);
    expect(rangeFromPreset('namnay', '', '', T)).toEqual(['2026-01-01', T]);
    expect(rangeFromPreset('namtruoc', '', '', T)).toEqual(['2025-01-01', '2025-12-31']);
  });
  it('tháng trước qua năm và năm nhuận', () => {
    expect(rangeFromPreset('thangtruoc', '', '', '2026-01-15')).toEqual(['2025-12-01', '2025-12-31']);
    expect(rangeFromPreset('thangtruoc', '', '', '2024-03-05')).toEqual(['2024-02-01', '2024-02-29']);
  });
  it('tùy chọn: đảo ngày, giới hạn 1100 ngày, giá trị sai → mặc định', () => {
    expect(rangeFromPreset('tuychon', '2026-10-10', '2026-10-01', T)).toEqual(['2026-10-01', '2026-10-10']);
    expect(rangeFromPreset('tuychon', 'x', '', T)).toEqual(['2026-10-01', T]);
    const [a, b] = rangeFromPreset('tuychon', '2020-01-01', '2026-10-30', T);
    expect(b).toBe('2026-10-30'); expect(a).toBe('2023-10-26');
    expect(rangeFromPreset('khong-co', '', '', T)).toEqual(['2026-10-01', T]);
  });
  it('đủ 10 bộ lọc', () => { expect(Object.keys(RANGE_PRESETS)).toHaveLength(10); });
});

describe('buildRevenueSeries', () => {
  it('≤ 62 ngày: theo ngày, nhãn dd/mm, ngày không có thu = 0', () => {
    const s = buildRevenueSeries('2026-10-28', '2026-11-02', { '2026-10-29': 1000, '2026-11-01': 500.5 });
    expect(s.byDay).toBe(true); expect(s.labels).toEqual(['28/10', '29/10', '30/10', '31/10', '01/11', '02/11']);
    expect(s.values).toEqual([0, 1000, 0, 0, 500.5, 0]); expect(s.total).toBe(1500.5);
  });
  it('> 62 ngày: theo tháng, nhãn mm/yyyy, gộp các ngày cùng tháng', () => {
    const s = buildRevenueSeries('2026-08-02', '2026-10-30', { '2026-08-05': 100, '2026-08-20': 50, '2026-10-01': 7 });
    expect(s.byDay).toBe(false); expect(s.labels).toEqual(['08/2026', '09/2026', '10/2026']); expect(s.values).toEqual([150, 0, 7]); expect(s.total).toBe(157);
  });
  it('đúng 62 ngày vẫn theo ngày, 63 ngày chuyển theo tháng', () => {
    expect(buildRevenueSeries('2026-09-01', '2026-11-01', {}).byDay).toBe(true);
    expect(buildRevenueSeries('2026-09-01', '2026-11-02', {}).byDay).toBe(false);
  });
});
