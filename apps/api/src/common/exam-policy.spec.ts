import { debtOf, examIssues, normalizeExamPolicy } from './exam-policy';

describe('điều kiện dự thi: học phí còn nợ', () => {
  it('chuẩn hóa chính sách; sai hoặc thiếu thì mặc định cảnh báo', () => {
    expect(normalizeExamPolicy(undefined)).toEqual({ debt: 'warn' });
    expect(normalizeExamPolicy({ debt: 'block' })).toEqual({ debt: 'block' });
    expect(normalizeExamPolicy({ debt: 'off' })).toEqual({ debt: 'off' });
    expect(normalizeExamPolicy({ debt: 'abc' })).toEqual({ debt: 'warn' });
  });
  it('số nợ không âm; đóng dư thì 0', () => {
    expect(debtOf(10_000_000, 7_500_000)).toBe(2_500_000);
    expect(debtOf(10_000_000, 12_000_000)).toBe(0);
    expect(debtOf(0, 0)).toBe(0);
  });
  it('mức chặn thêm lý do, mức cảnh báo chỉ thêm lưu ý, mức tắt bỏ qua', () => {
    const ok = { ready: true, reasons: [] as string[] };
    expect(examIssues({ debt: 'block' }, ok, 2_000_000).blockers).toEqual(['Còn nợ học phí 2,000,000 VNĐ']);
    expect(examIssues({ debt: 'warn' }, ok, 2_000_000)).toEqual({ blockers: [], warnings: ['Còn nợ học phí 2,000,000 VNĐ'] });
    expect(examIssues({ debt: 'off' }, ok, 2_000_000)).toEqual({ blockers: [], warnings: [] });
    expect(examIssues({ debt: 'block' }, ok, 0)).toEqual({ blockers: [], warnings: [] });
    expect(examIssues({ debt: 'warn' }, { ready: false, reasons: ['Thiếu giấy khám'] }, 0).blockers).toEqual(['Thiếu giấy khám']);
  });
});
