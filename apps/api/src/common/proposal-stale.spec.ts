import { NEED_REPLAN_WARNING, isStaleProposal, withoutReplanWarning } from './proposal-stale';

describe('đề xuất thực hành quá hạn', () => {
  it('có buổi hôm nay hoặc đã qua → quá hạn; toàn buổi từ mai → còn hạn', () => {
    expect(isStaleProposal([{ date: '2026-12-12' }, { date: '2026-12-30' }], '2026-12-26')).toBe(true);
    expect(isStaleProposal([{ date: '2026-12-26' }], '2026-12-26')).toBe(true);
    expect(isStaleProposal([{ date: '2026-12-27' }, { date: '2027-01-02' }], '2026-12-26')).toBe(false);
  });
  it('không còn buổi nào → coi như quá hạn', () => { expect(isStaleProposal([], '2026-12-26')).toBe(true); expect(isStaleProposal(null, '2026-12-26')).toBe(true); });
  it('bỏ cảnh báo cần chọn lại, giữ cảnh báo khác', () => { expect(withoutReplanWarning(['Nợ học phí', NEED_REPLAN_WARNING])).toEqual(['Nợ học phí']); });
});
