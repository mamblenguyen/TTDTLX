import { EXTRA_FEE_TYPES, dropExtraFeeError, extraFeeDescription, extraFeeStatus, reconcileExtraFee, validateExtraFees } from './extra-fees';

const row = (o: any = {}) => ({ id: 0, type: 'exam', amount: '500000', due_date: '2026-12-01', note: '', ...o });
const v = (rows: any, old: any = []) => { const r = validateExtraFees(rows, old); return r.ok ? r.value : r.error; };
const BAD = 'Chọn loại phí, số tiền nguyên dương và hạn đóng hợp lệ cho từng khoản.';

describe('validateExtraFees (port student-extra-fees.php)', () => {
  it('12 loại phí đúng nhãn gốc', () => { expect(Object.keys(EXTRA_FEE_TYPES)).toHaveLength(12); expect(EXTRA_FEE_TYPES.exam).toBe('Phí sát hạch (thu hộ)'); expect(EXTRA_FEE_TYPES.other).toBe('Khoản khác theo thỏa thuận'); });
  it('hợp lệ: số tiền chuyển sang số, ghi chú được làm sạch; nhận cả mảng lẫn đối tượng {0:{…}}', () => {
    expect(v([row({ note: '<b>Hẹn</b> sau' })])).toEqual([{ id: 0, type: 'exam', amount: 500000, due_date: '2026-12-01', note: 'Hẹn sau' }]);
    expect(v({ 0: row(), 1: row({ type: 'other', amount: '1' }) })).toHaveLength(2); expect(v(undefined)).toEqual([]); expect(v([])).toEqual([]);
  });
  it('các thông báo lỗi đúng câu chữ gốc', () => {
    expect(v(Array(51).fill(row()))).toBe('Tối đa 50 khoản phí khác.'); expect(v('x')).toBe('Tối đa 50 khoản phí khác.');
    expect(v(['x'])).toBe('Khoản phí không hợp lệ.'); expect(v([row({ amount: { a: 1 } })])).toBe('Dữ liệu khoản phí không hợp lệ.');
    for (const bad of [{ type: '' }, { type: 'lạ' }, { amount: '0' }, { amount: '-5' }, { amount: '12.5' }, { amount: '1234567890123' }, { amount: '' }, { due_date: '2026-02-30' }, { due_date: '' }]) expect(v([row(bad)])).toBe(BAD);
  });
  it('id: chỉ nhận id thuộc học viên, không trùng; id lạ bị từ chối', () => {
    const old = [{ id: 7 }, { id: 9 }];
    expect(v([row({ id: '7' }), row({ id: 9 })], old)).toHaveLength(2); expect(v([row({ id: 8 })], old)).toBe(BAD); expect(v([row({ id: 7 }), row({ id: 7 })], old)).toBe(BAD);
  });
});

describe('đối soát công nợ khoản phí', () => {
  it('mô tả công nợ', () => { expect(extraFeeDescription(12, { type: 'medical', note: '' })).toBe('Hồ sơ #12 — Khám sức khỏe (thu hộ)'); expect(extraFeeDescription(12, { type: 'other', note: 'Hẹn 2 đợt' })).toBe('Hồ sơ #12 — Khoản khác theo thỏa thuận — Hẹn 2 đợt'); });
  it('chưa thu tiền: sửa tự do; đã thu: khóa số tiền / hạn / mô tả', () => {
    const ex = { amount: 500000, settledAmount: 0, dueDate: '2026-12-01', description: 'a' }, next = { amount: 600000, due_date: '2027-01-01', description: 'b' };
    expect(reconcileExtraFee(ex, next)).toBeNull();
    expect(reconcileExtraFee({ ...ex, settledAmount: 1 }, next)).toBe('Khoản phí đã thu tiền: cần đối soát chứng từ trước khi sửa.');
    expect(reconcileExtraFee({ ...ex, settledAmount: 100 }, { amount: 500000, due_date: '2026-12-01', description: 'a' })).toBeNull(); // không đổi gì thì được
    expect(dropExtraFeeError(0)).toBeNull(); expect(dropExtraFeeError(5)).toBe('Không được bỏ khoản phí đã thu tiền.');
  });
  it('trạng thái hiển thị', () => { expect(extraFeeStatus(100, 100, '2026-01-01', '2026-10-30')).toBe('Đã đóng đủ'); expect(extraFeeStatus(100, 40, '2026-01-01', '2026-10-30')).toBe('Quá hạn'); expect(extraFeeStatus(100, 40, '2026-12-01', '2026-10-30')).toBe('Chưa đóng đủ'); });
});

import { allocationLabel, scheduleBalance } from './fee-schedule';
describe('scheduleBalance / allocationLabel (port workflow.php, payment-options.php)', () => {
  it('phân bổ lần lượt, đánh dấu quá hạn', () => {
    const r = scheduleBalance([{ date: '2026-01-01', amount: 100 }, { date: '2026-02-01', amount: 100 }, { date: '2099-01-01', amount: 50 }], 150, '2026-06-01');
    expect(r).toEqual([{ date: '2026-01-01', amount: 100, paid: 100, remaining: 0, overdue: false }, { date: '2026-02-01', amount: 100, paid: 50, remaining: 50, overdue: true }, { date: '2099-01-01', amount: 50, paid: 0, remaining: 50, overdue: false }]);
    expect(scheduleBalance(null, 5, '2026-01-01')).toEqual([]); expect(scheduleBalance([{ date: '2020-01-01', amount: 10 }], -5, '2026-01-01')[0].paid).toBe(0);
  });
  it('nhãn phân bổ', () => { expect(allocationLabel(null)).toBe('Theo thứ tự hạn đóng'); expect(allocationLabel([{ installment: 2, amount: 1500000 }, { installment: 3, amount: 5 }])).toBe('Đợt 2: 1,500,000 VNĐ; Đợt 3: 5 VNĐ'); });
});

import { HUB_DOCUMENT_TYPES, reviewBlockers } from './document-hub';
describe('reviewBlockers (biz_document_review)', () => {
  const base = { expiry: '', type: 'CCCD', no: '', hasNewerValid: false };
  it('thứ tự kiểm tra và câu chữ gốc', () => {
    expect(reviewBlockers(base, '2026-10-30')).toBeNull();
    expect(reviewBlockers({ ...base, expiry: '2026-10-29' }, '2026-10-30')).toBe('Tài liệu đã hết hạn.');
    expect(reviewBlockers({ ...base, expiry: '2026-10-30' }, '2026-10-30')).toBeNull();
    expect(reviewBlockers({ ...base, type: 'Giấy khám sức khỏe' }, '2026-10-30')).toBe('Giấy khám sức khỏe cần số giấy và hạn sử dụng trước khi duyệt.');
    expect(reviewBlockers({ ...base, hasNewerValid: true }, '2026-10-30')).toBe('Đã có phiên bản mới hơn được duyệt. Không duyệt lùi phiên bản cũ.');
  });
  it('19 loại giấy tờ', () => { expect(HUB_DOCUMENT_TYPES).toHaveLength(19); expect(HUB_DOCUMENT_TYPES).toContain('Giấy phép xe tập lái'); });
});
