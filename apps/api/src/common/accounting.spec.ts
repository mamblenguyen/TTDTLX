import { depreciation, rentalBalance } from './accounting';

const a = (o: any = {}) => ({ costCents: 12_000_000_00, residualCents: 0, usefulMonths: 12, startDate: '2026-01-01', endDate: null, ...o });

describe('kế toán quản trị (business-reporting.php)', () => {
  it('khấu hao đúng theo tháng đầy đủ', () => {
    expect(depreciation(a(), '2026-01-01', '2026-01-31')).toBe(1_000_000_00);
    expect(depreciation(a(), '2026-01-01', '2026-03-31')).toBe(3_000_000_00);
    expect(depreciation(a(), '2026-01-01', '2027-12-31')).toBe(12_000_000_00); // dừng khi hết thời gian sử dụng
  });
  it('phân bổ theo số ngày thực tế của tháng', () => {
    expect(depreciation(a(), '2026-01-16', '2026-01-31')).toBe(Math.round(1_000_000_00 * 16 / 31));
    expect(depreciation(a({ costCents: 10_000_000_00, residualCents: 1_000_000_00 }), '2026-02-01', '2026-02-28')).toBe(Math.round(9_000_000_00 / 12));
  });
  it('ngày bắt đầu giữa tháng, ngừng khấu hao, ngoài khoảng', () => {
    expect(depreciation(a({ startDate: '2026-01-31' }), '2026-02-01', '2026-02-28')).toBe(Math.round(1_000_000_00 * 27 / 28 + 1_000_000_00 / 31)); // kỳ 31/1–27/2 (27 ngày) + kỳ 28/2–30/3 (1 ngày)
    expect(depreciation(a({ endDate: '2026-02-14' }), '2026-01-01', '2026-12-31')).toBe(1_000_000_00 + Math.round(1_000_000_00 * 14 / 28));
    expect(depreciation(a(), '2025-01-01', '2025-12-31')).toBe(0); expect(depreciation(a(), '2026-02-01', '2026-01-01')).toBe(0); expect(depreciation(a({ usefulMonths: 0 }), '2026-01-01', '2026-12-31')).toBe(0);
  });
  it('số dư thuê xe: cọc là khoản giữ hộ, trừ cọc thành tiền thuê', () => {
    expect(rentalBalance([{ type: 'deposit_in', cents: 500 }, { type: 'deposit_apply', cents: 200 }, { type: 'rent_pay', cents: 100 }, { type: 'rent_refund', cents: 50 }, { type: 'deposit_return', cents: 100 }])).toEqual({ deposit: 200, paid: 250 });
  });
});
