import { StudentFacts, pickStudentJob } from './n8n-jobs';

const base: StudentFacts = { paidFirst: true, theoryEligible: true, hasTheory: false, hasChoice: false, theoryStart: null, sanTho: null, sanThoDone: false, sanThoDoneDate: null, treoGioDone: false };
const T = '2026-12-15';
describe('việc nhắn n8n', () => {
  it('mời lý thuyết: cần đóng lần 1, chưa chọn; nhắc lại sau 3 ngày; tối đa 5 lần', () => {
    expect(pickStudentJob(base, T, {})).toEqual({ loai: 'moi_ly_thuyet', lan: 1 });
    expect(pickStudentJob({ ...base, paidFirst: false }, T, {})).toBeNull();
    expect(pickStudentJob({ ...base, hasChoice: true }, T, {})).toBeNull();
    expect(pickStudentJob({ ...base, theoryEligible: false }, T, {})).toBeNull();
    expect(pickStudentJob(base, T, { moi_ly_thuyet: { count: 1, lastOk: '2026-12-13' } })).toBeNull();
    expect(pickStudentJob(base, T, { moi_ly_thuyet: { count: 1, lastOk: '2026-12-12' } })).toEqual({ loai: 'moi_ly_thuyet', lan: 2 });
    expect(pickStudentJob(base, T, { moi_ly_thuyet: { count: 5, lastOk: '2026-01-01' } })).toBeNull();
  });
  it('mời sân thô: sau buổi lý thuyết đầu 7 ngày, còn thiếu và còn đăng ký được', () => {
    const f: StudentFacts = { ...base, hasTheory: true, theoryStart: '2026-12-08', sanTho: { open: true, daHoc: 0, daXep: 0, can: 6 } };
    expect(pickStudentJob(f, T, {})).toEqual({ loai: 'moi_san_tho', lan: 1 });
    expect(pickStudentJob({ ...f, theoryStart: '2026-12-09' }, T, {})).toBeNull();
    expect(pickStudentJob({ ...f, sanTho: { open: false, daHoc: 0, daXep: 0, can: 6 } }, T, {})).toBeNull();
    expect(pickStudentJob({ ...f, sanTho: { open: true, daHoc: 2, daXep: 4, can: 6 } }, T, {})).toBeNull();   // đã xếp đủ
    expect(pickStudentJob(f, T, { moi_san_tho: { count: 1, lastOk: '2026-12-12' } })).toEqual({ loai: 'moi_san_tho', lan: 2 });
  });
  it('hỏi treo giờ: 15 ngày sau khi đủ sân thô, chưa treo giờ', () => {
    const f: StudentFacts = { ...base, hasTheory: true, theoryStart: '2026-10-01', sanThoDone: true, sanThoDoneDate: '2026-11-30', sanTho: { open: false, daHoc: 6, daXep: 0, can: 6 } };
    expect(pickStudentJob(f, T, {})).toEqual({ loai: 'hoi_treo_gio', lan: 1 });
    expect(pickStudentJob({ ...f, sanThoDoneDate: '2026-12-01' }, T, {})).toBeNull();
    expect(pickStudentJob({ ...f, treoGioDone: true }, T, {})).toBeNull();
    expect(pickStudentJob({ ...f, treoGioDone: null }, T, {})).toBeNull();
  });
});

import { N8N_RULES, normalizeN8nRules } from './n8n-jobs';
describe('mốc nhắc chỉnh được', () => {
  it('chuẩn hóa: thiếu/sai quay về mặc định, có kẹp biên', () => {
    expect(normalizeN8nRules(null)).toEqual(N8N_RULES);
    expect(normalizeN8nRules({ remindEveryDays: 5, maxReminders: 0, docWarnDays: 'abc', sanThoAfterTheoryDays: '' })).toEqual({ ...N8N_RULES, remindEveryDays: 5 });
    expect(normalizeN8nRules({ remindEveryDays: 1000 }).remindEveryDays).toBe(N8N_RULES.remindEveryDays);
  });
  it('dùng mốc truyền vào', () => {
    const f = { paidFirst: true, theoryEligible: true, hasTheory: false, hasChoice: false, theoryStart: null, sanTho: null, sanThoDone: false, sanThoDoneDate: null, treoGioDone: false } as StudentFacts;
    const rules = { ...N8N_RULES, remindEveryDays: 1 };
    expect(pickStudentJob(f, '2026-12-15', { moi_ly_thuyet: { count: 1, lastOk: '2026-12-14' } }, rules)).toEqual({ loai: 'moi_ly_thuyet', lan: 2 });
    expect(pickStudentJob(f, '2026-12-15', { moi_ly_thuyet: { count: 1, lastOk: '2026-12-14' } })).toBeNull();
  });
});

describe('học viên đã tự báo treo giờ', () => {
  it('không hỏi treo giờ nữa', () => {
    const f: any = { paidFirst: true, theoryEligible: true, hasTheory: true, hasChoice: false, theoryStart: '2026-10-01', sanTho: null, sanThoDone: true, sanThoDoneDate: '2026-11-01', treoGioDone: false };
    const rules = normalizeN8nRules(null);
    expect(pickStudentJob(f, '2026-12-17', {}, rules)?.loai).toBe('hoi_treo_gio');
    expect(pickStudentJob({ ...f, treoGioReported: true }, '2026-12-17', {}, rules)).toBeNull();
  });
});
