import { PUBLIC_ORIGIN_DEFAULT, cccdCuoi, cleanTinText, fixLocalLinks, maskCccdInText, publicOrigin, taiKhoanCccd } from './tin-text';

describe('làm sạch nội dung tin', () => {
  it('địa chỉ công khai: bỏ localhost, production có mặc định', () => {
    expect(publicOrigin({ WEB_ORIGIN: 'https://a.vn/' })).toBe('https://a.vn');
    expect(publicOrigin({ WEB_ORIGIN: 'http://localhost:3000,https://b.vn' })).toBe('https://b.vn');
    expect(publicOrigin({ WEB_ORIGIN: 'http://localhost:3000', PUBLIC_ORIGIN: 'https://c.vn' })).toBe('https://c.vn');
    expect(publicOrigin({ WEB_ORIGIN: 'http://localhost:3000', NODE_ENV: 'production' })).toBe(PUBLIC_ORIGIN_DEFAULT);
    expect(publicOrigin({ NODE_ENV: 'production' })).toBe(PUBLIC_ORIGIN_DEFAULT);
    expect(publicOrigin({ WEB_ORIGIN: 'http://localhost:3000' })).toBe('http://localhost:3000');   // ngoài production giữ nguyên để thử
    expect(publicOrigin({})).toBe('');
  });
  it('thay link localhost trong tin cũ', () => {
    expect(fixLocalLinks('Bấm: http://localhost:3000/admin/xac-nhan-ly-thuyet?t=1', 'https://a.vn')).toBe('Bấm: https://a.vn/admin/xac-nhan-ly-thuyet?t=1');
    expect(fixLocalLinks('x http://127.0.0.1:4000/a', 'https://a.vn')).toBe('x https://a.vn/a');
    expect(fixLocalLinks('http://localhost:3000/a', 'http://localhost:3000')).toBe('http://localhost:3000/a');
    expect(fixLocalLinks('http://localhost:3000/a', '')).toBe('http://localhost:3000/a');
  });
  it('che số CCCD, không đụng số điện thoại hay số khác', () => {
    expect(cccdCuoi('079123456789')).toBe('…6789'); expect(cccdCuoi('')).toBe(''); expect(cccdCuoi('123')).toBe('');
    expect(taiKhoanCccd('079123456789')).toBe('số CCCD của bạn (…6789)'); expect(taiKhoanCccd(null)).toBe('số CCCD của bạn');
    expect(maskCccdInText('Tài khoản: số CCCD của bạn (079123456789). SĐT 0901234567, nợ 14000000')).toBe('Tài khoản: số CCCD của bạn (…6789). SĐT 0901234567, nợ 14000000');
    expect(maskCccdInText('1234567890123')).toBe('1234567890123');
    expect(cleanTinText('http://localhost:3000/x 079123456789', 'https://a.vn')).toBe('https://a.vn/x …6789');
  });
});
