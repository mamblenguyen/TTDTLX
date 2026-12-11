import { openSecret, sealSecret } from './secret-box';

describe('secret-box', () => {
  const old = process.env.JWT_SECRET;
  afterEach(() => { if (old === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = old; });
  it('mã hóa rồi giải mã đúng; bản mã không chứa nội dung gốc; mỗi lần mã hóa ra chuỗi khác nhau', () => {
    process.env.JWT_SECRET = 'khoa-thu-nghiem-aaaaaaaaaaaaaaaaaaaaaaaa';
    const s = sealSecret('-----BEGIN PRIVATE KEY-----bí mật'); expect(s.startsWith('v1:')).toBe(true); expect(s).not.toContain('PRIVATE'); expect(openSecret(s)).toBe('-----BEGIN PRIVATE KEY-----bí mật'); expect(sealSecret('x')).not.toBe(sealSecret('x'));
  });
  it('bị sửa, sai định dạng hoặc đổi JWT_SECRET thì không giải mã được (trả null, không ném lỗi)', () => {
    process.env.JWT_SECRET = 'khoa-thu-nghiem-aaaaaaaaaaaaaaaaaaaaaaaa';
    const s = sealSecret('bí mật'); expect(openSecret(s.slice(0, -2) + 'AA')).toBeNull(); expect(openSecret('v2:a:b:c')).toBeNull(); expect(openSecret('')).toBeNull();
    process.env.JWT_SECRET = 'khoa-khac-hoan-toan-bbbbbbbbbbbbbbbbbbbbbb'; expect(openSecret(s)).toBeNull();
  });
});
