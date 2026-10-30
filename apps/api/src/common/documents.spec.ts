import { ageOn, checklist, cleanDocRequirements, effectiveRequirements, legalWarnings } from './documents';

const T = '2026-06-15';

describe('cleanDocRequirements', () => {
  it('chuẩn hóa loại, bỏ trùng và dòng rỗng, mặc định bắt buộc', () => {
    const r = cleanDocRequirements([{ type: ' GKSK ' }, { type: 'gksk' }, { type: '' }, null, { type: 'cccd', required: false, label: 'CCCD gốc' }, { type: 'a b', maxAgeMonths: '6' }]);
    expect(r.map((x) => x.type)).toEqual(['gksk', 'cccd', 'a_b']);
    expect(r[0]).toMatchObject({ label: 'Giấy khám sức khỏe', required: true, maxAgeMonths: null });
    expect(r[1]).toMatchObject({ label: 'CCCD gốc', required: false });
    expect(r[2].maxAgeMonths).toBe(6);
  });
  it('đầu vào không phải mảng → rỗng', () => { expect(cleanDocRequirements('x')).toEqual([]); expect(cleanDocRequirements(undefined)).toEqual([]); });
});

describe('effectiveRequirements', () => {
  it('gộp theo loại: quy tắc pháp lý làm giấy tờ thành bắt buộc và lấy hạn nhỏ hơn', () => {
    const e = effectiveRequirements([{ type: 'gksk', label: 'GKSK', required: false, maxAgeMonths: 12 }, { type: 'anh', label: 'Ảnh', required: true }], { requiredDocuments: [{ type: 'gksk', maxAgeMonths: 6 }, { type: 'cccd' }] });
    expect(e.find((x) => x.type === 'gksk')).toMatchObject({ required: true, maxAgeMonths: 6 });
    expect(e.map((x) => x.type).sort()).toEqual(['anh', 'cccd', 'gksk']);
  });
  it('không có quy tắc → giữ nguyên cấu hình khóa', () => { expect(effectiveRequirements([{ type: 'anh', label: 'Ảnh', required: true }], undefined)).toHaveLength(1); });
});

describe('checklist', () => {
  const req = [{ type: 'gksk', label: 'GKSK', required: true, maxAgeMonths: 6 }];
  it('thiếu / hợp lệ / hết hạn / sắp hết hạn / quá hạn giá trị / chờ duyệt / bị từ chối', () => {
    const c = (docs: any[]) => checklist(req, docs, T)[0].status;
    expect(c([])).toBe('missing');
    expect(c([{ id: 1, type: 'gksk', status: 'valid', issueDate: '2026-05-01' }])).toBe('ok');
    expect(c([{ id: 1, type: 'gksk', status: 'valid', issueDate: '2026-05-01', expiryDate: '2026-06-01' }])).toBe('expired');
    expect(c([{ id: 1, type: 'gksk', status: 'valid', issueDate: '2026-05-01', expiryDate: '2026-07-10' }])).toBe('expiring');
    expect(c([{ id: 1, type: 'gksk', status: 'valid', issueDate: '2025-11-01' }])).toBe('stale');
    expect(c([{ id: 1, type: 'gksk', status: 'pending', issueDate: '2026-05-01' }])).toBe('pending');
    expect(c([{ id: 1, type: 'gksk', status: 'rejected' }])).toBe('rejected');
  });
  it('bỏ qua giấy đã thay thế/đã gỡ và lấy bản mới nhất', () => {
    const r = checklist(req, [{ id: 1, type: 'gksk', status: 'superseded' }, { id: 3, type: 'gksk', status: 'removed' }, { id: 2, type: 'gksk', status: 'valid', issueDate: '2026-06-01' }], T)[0];
    expect(r).toMatchObject({ status: 'ok', documentId: 2 });
  });
});

describe('ageOn', () => {
  it('tính tuổi tròn theo ngày', () => {
    expect(ageOn('2008-06-15', '2026-06-15')).toBe(18);
    expect(ageOn('2008-06-16', '2026-06-15')).toBe(17);
    expect(ageOn('2000-12-31', '2026-01-01')).toBe(25);
  });
});

describe('legalWarnings', () => {
  const rules = { rules: { B: { minAge: 18, requiresCurrentLicense: [] as string[] }, C: { minAge: 21, requiresCurrentLicense: ['B'] } } };
  it('quy tắc trống/không có hạng → không cảnh báo pháp lý', () => {
    expect(legalWarnings({ licenseClass: 'B', dob: '2020-01-01' }, { rules: {} }, [], T)).toEqual([]);
    expect(legalWarnings({ licenseClass: null }, rules, [], T)).toEqual([]);
    expect(legalWarnings({ licenseClass: 'B', dob: '2020-01-01' }, null, [], T)).toEqual([]);
  });
  it('chưa đủ tuổi, thiếu ngày sinh, thiếu bằng cũ', () => {
    expect(legalWarnings({ licenseClass: 'B', dob: '2010-01-01' }, rules, [], T)[0]).toMatchObject({ level: 'error', code: 'min_age' });
    expect(legalWarnings({ licenseClass: 'B' }, rules, [], T)[0]).toMatchObject({ level: 'warn', code: 'dob_missing' });
    expect(legalWarnings({ licenseClass: 'C', dob: '1990-01-01' }, rules, [], T).map((x) => x.code)).toEqual(['current_license']);
    expect(legalWarnings({ licenseClass: 'C', dob: '1990-01-01', currentLicense: 'B' }, rules, [], T)).toEqual([]);
  });
  it('cảnh báo theo trạng thái giấy tờ (không phụ thuộc quy tắc luật)', () => {
    const items = checklist([{ type: 'gksk', label: 'GKSK', required: true }, { type: 'cccd', label: 'CCCD', required: false }], [{ id: 1, type: 'gksk', status: 'valid', expiryDate: '2026-01-01' }], T);
    const w = legalWarnings({ licenseClass: 'B', dob: '2000-01-01' }, null, items, T);
    expect(w.map((x) => x.code)).toEqual(['doc_expired']);
  });
});
