import { planFeeSchedule, scheduleBalance, isEmail, normalizePhone, sanitizeText, sanitizeUser, splitTuition, validateSchedule } from './fee-schedule';

describe('splitTuition (workflow.php)', () => {
  it('chia đều, phần dư dồn vào đợt cuối', () => {
    expect(splitTuition(10_000_000, 3)).toEqual({ ok: true, value: [3333333, 3333333, 3333334] });
    expect(splitTuition('900', '3')).toEqual({ ok: true, value: [300, 300, 300] }); expect(splitTuition(5, 1)).toEqual({ ok: true, value: [5] });
  });
  it('từ chối số đợt sai, học phí lẻ/âm/quá lớn, không đủ chia', () => {
    const msg = 'Học phí phải là số nguyên VNĐ dương và đủ để chia số đợt đã chọn.';
    for (const [t, c] of [[100, 0], [100, 101], [100, 'abc'], [100, '01'], [100.5, 2], [-5, 1], [2, 3], [9_000_000_000_001, 1], [NaN, 2]] as const) expect(splitTuition(t, c)).toEqual({ ok: false, error: msg });
    expect(splitTuition(100, 100).ok).toBe(true);
  });
});

describe('validateSchedule', () => {
  const ok = (d: any, a: any, t: number) => { const r = validateSchedule(d, a, t); return r.ok ? r.value : r.error; };
  it('hợp lệ: bỏ dòng trống, sắp theo hạn, tổng khớp', () => {
    expect(ok(['2026-12-01', '', '2026-11-01'], [600, '', 400], 1000)).toEqual([{ date: '2026-11-01', amount: 400 }, { date: '2026-12-01', amount: 600 }]);
    expect(ok([], [], 1000)).toEqual([]); expect(ok(['2026-11-01'], [1000.005], 1000)).toEqual([{ date: '2026-11-01', amount: 1000.005 }]);
  });
  it('các lỗi đúng câu chữ gốc', () => {
    expect(ok('x', [], 1)).toBe('Lịch đóng học phí không hợp lệ.'); expect(ok(['2026-11-01'], [], 1)).toBe('Lịch đóng học phí không hợp lệ.');
    expect(ok(Array(101).fill('2026-11-01'), Array(101).fill(1), 101)).toBe('Lịch đóng học phí không hợp lệ.');
    expect(ok(['2026-02-30'], [1000], 1000)).toBe('Mỗi đợt cần số tiền dương; hạn đóng nhập đúng ngày hoặc để trống.'); expect(ok(['2026-11-01'], [0], 0)).toBe('Mỗi đợt cần số tiền dương; hạn đóng nhập đúng ngày hoặc để trống.');
    expect(ok(['2026-11-01'], [-1], 1000)).toBe('Mỗi đợt cần số tiền dương; hạn đóng nhập đúng ngày hoặc để trống.'); expect(ok(['', '2026-11-01'], [5, 1000], 1005)).toEqual([{ date: '2026-11-01', amount: 1000 }, { date: '', amount: 5 }]);
    expect(ok(['2026-11-01'], [900], 1000)).toBe('Tổng các đợt phải bằng tổng học phí.');
  });
});

describe('sanitize', () => {
  it('sanitizeText / sanitizeUser / phone / email', () => {
    expect(sanitizeText('  <b>Nguyễn</b>\n Văn\tA ')).toBe('Nguyễn Văn A');
    expect(sanitizeText('<script>x</script>Hi')).toBe('xHi'); expect(sanitizeUser('Nguyễn.Văn_A@x-1 !')).toBe('Nguyn.Vn_A@x-1');
    expect(normalizePhone(' (090) 123-4567 ')).toBe('0901234567'); expect(normalizePhone('+84 90.123.4567')).toBe('+84901234567');
    expect(normalizePhone('12345')).toBeNull(); expect(normalizePhone('09012345ab')).toBeNull(); expect(normalizePhone('')).toBe('');
    expect(isEmail('a@b.vn')).toBe(true); expect(isEmail('a@b')).toBe(false); expect(isEmail('a b@c.vn')).toBe(false);
  });
});

describe('planFeeSchedule', () => {
  const plan = (t: any, d: any, i: any) => { const r = planFeeSchedule(t, d, i); return r.ok ? r.value : r.error; };
  it('đóng đủ một lần', () => expect(plan(15_500_000, 15_500_000, '0')).toEqual({ deposit: 15_500_000, parts: [], singleLump: true }));
  it('đóng trước một phần chia N đợt, đợt cuối nhận phần dư', () => {
    expect(plan(15_500_000, 8_000_000, '2')).toEqual({ deposit: 8_000_000, parts: [3_750_000, 3_750_000], singleLump: false });
    expect(plan(1000, 1, '3')).toEqual({ deposit: 1, parts: [333, 333, 333], singleLump: false });
    expect(plan(1000, 0, '3')).toEqual({ deposit: 0, parts: [333, 333, 334], singleLump: false });
  });
  it('không đóng trước: không chia đợt = chưa lập lịch', () => expect(plan(1000, '', '0')).toEqual({ deposit: 0, parts: [], singleLump: false }));
  it('các lỗi chặn', () => {
    expect(plan(1000, 2000, '1')).toMatch(/lớn hơn tổng/);
    expect(plan(1000, 500, '0')).toMatch(/chọn số đợt/);
    expect(plan(1000, 1000, '2')).toMatch(/Không chia đợt/);
    expect(plan(1000, 999, '2')).toMatch(/không nhỏ hơn số đợt/);
    expect(plan(1000, 'abc', '2')).toBe('Số tiền đóng trước không hợp lệ.');
  });
  it('đợt không ngày không bao giờ quá hạn', () => {
    const r = scheduleBalance([{ date: '', amount: 100 }, { date: '2020-01-01', amount: 100 }], 0, '2026-01-01');
    expect(r.map((x) => x.overdue)).toEqual([false, true]);
  });
});
