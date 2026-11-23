import { changeParts, recentChange } from './schedule-change';

describe('schedule-change', () => {
  const e = { at: '2026-11-21T07:58:00.000Z', from: { ngay: '2026-11-25', gio_bat_dau: '09:30', gio_ket_thuc: '13:30', giao_vien_id: 4, xe_id: 1 }, to: { ngay: '2026-11-26', gio_bat_dau: '12:00', gio_ket_thuc: '16:00', giao_vien_id: 5, xe_id: 1 } };
  it('liệt kê đúng phần thay đổi', () => {
    const p = changeParts(e, new Map([[4, 'Thầy Một'], [5, 'Thầy Hai']]), new Map([[1, '51A']]));
    expect(p).toEqual(['Giờ: Thứ Tư 25/11 · 09:30–13:30  →  Thứ Năm 26/11 · 12:00–16:00', 'Giáo viên: Thầy Một  →  Thầy Hai']);
  });
  it('chỉ lấy lần đổi gần nhất trong 14 ngày', () => {
    const now = Date.parse('2026-11-22T00:00:00Z');
    expect(recentChange([e], 14, now)).toBe(e); expect(recentChange([e], 14, Date.parse('2027-01-01T00:00:00Z'))).toBeNull(); expect(recentChange(null)).toBeNull();
  });
});
