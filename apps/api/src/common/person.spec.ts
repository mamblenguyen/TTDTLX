import { centsToDecimal, identityChanged, toCents, validatePerson } from './person';

const ok = { full_name: 'Nguyễn A', cccd: '079198000111', ngay_sinh: '1998-03-04', sdt: '0901112233', dia_chi: 'Q1', gioi_tinh: 'Nam', email: '', cccd_ngay_cap: '2021-01-01', cccd_noi_cap: 'CA', emergency_name: '', emergency_phone: '' };
describe('person (business-enrollment.php)', () => {
  it('toCents / centsToDecimal', () => {
    expect(toCents('1500000')).toEqual({ ok: true, value: 150000000 }); expect(toCents('12.5')).toEqual({ ok: true, value: 1250 }); expect(toCents('0.05')).toEqual({ ok: true, value: 5 });
    for (const x of ['', '-1', '1.234', 'abc', '12345678901234', { a: 1 }]) expect(toCents(x)).toEqual({ ok: false, error: 'Số tiền không hợp lệ.' });
    expect(toCents('0', true)).toEqual({ ok: false, error: 'Số tiền phải lớn hơn 0.' }); expect(centsToDecimal(1250)).toBe('12.50'); expect(centsToDecimal(5)).toBe('0.05'); expect(centsToDecimal(-150)).toBe('-1.50');
  });
  it('validatePerson: hợp lệ và các lỗi đúng câu chữ gốc', () => {
    expect(validatePerson(ok, '2026-11-01')).toMatchObject({ ok: true, value: { name: 'Nguyễn A' } });
    const err = (o: any) => { const r = validatePerson({ ...ok, ...o }, '2026-11-01'); return r.ok ? null : r.error; };
    expect(err({ full_name: '' })).toBe('Vui lòng kiểm tra full_name.'); expect(err({ cccd: '123' })).toBe('CCCD phải có 12 chữ số.'); expect(err({ cccd: '' })).toBe('Vui lòng kiểm tra cccd.');
    expect(err({ ngay_sinh: '2026-12-01' })).toBe('Ngày cá nhân không hợp lệ.'); expect(err({ cccd_ngay_cap: '2027-01-01' })).toBe('Ngày cá nhân không hợp lệ.'); expect(err({ ngay_sinh: '2026-11-01' })).toBe('Ngày sinh không hợp lệ.');
    expect(err({ sdt: '123' })).toBe('Số điện thoại không hợp lệ.'); expect(err({ sdt: '+84901112233' })).toBeNull(); expect(err({ emergency_phone: 'abc' })).toBe('Số điện thoại không hợp lệ.'); expect(err({ email: 'x' })).toBe('Email không hợp lệ.'); expect(err({ dia_chi: '' })).toBe('Vui lòng kiểm tra dia_chi.');
  });
  it('identityChanged: tên hoặc trường nhận dạng đổi thì true; trường không gửi thì bỏ qua', () => {
    const before = { name: 'A', values: { cccd: '1', sdt: '09' } };
    expect(identityChanged('A', before, { sdt: '09' })).toBe(false); expect(identityChanged('B', before, {})).toBe(true); expect(identityChanged('A', before, { sdt: '08' })).toBe(true); expect(identityChanged('A', before, { email: '' })).toBe(false); expect(identityChanged('A', before, { email: 'a@b.co' })).toBe(true);
  });
});
