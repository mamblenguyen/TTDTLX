import { clientIpOf } from './request-context';

describe('clientIpOf', () => {
  it('ưu tiên x-forwarded-for (phần tử đầu), bỏ tiền tố IPv4-mapped', () => {
    expect(clientIpOf({ 'x-forwarded-for': '203.0.113.7, 10.0.0.1' }, '127.0.0.1')).toBe('203.0.113.7');
    expect(clientIpOf({}, '::ffff:192.168.1.5')).toBe('192.168.1.5');
    expect(clientIpOf({}, '::1')).toBe('::1');
  });
  it('giá trị lạ hoặc rỗng → null', () => {
    expect(clientIpOf({ 'x-forwarded-for': '<script>' }, null)).toBeNull();
    expect(clientIpOf({}, undefined)).toBeNull();
  });
});
