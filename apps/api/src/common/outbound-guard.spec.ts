import { outboundEnabled } from './outbound-guard';

describe('outboundEnabled: không đẩy thông báo thật từ máy dev', () => {
  it('máy dev (không đặt NODE_ENV hoặc development) → tắt', () => {
    expect(outboundEnabled({})).toBe(false);
    expect(outboundEnabled({ NODE_ENV: 'development' })).toBe(false);
  });
  it('server thật (production) và test → bật', () => {
    expect(outboundEnabled({ NODE_ENV: 'production' })).toBe(true);
    expect(outboundEnabled({ NODE_ENV: 'test' })).toBe(true);
  });
  it('NOTIFY_SEND_ENABLED luôn thắng NODE_ENV', () => {
    expect(outboundEnabled({ NODE_ENV: 'production', NOTIFY_SEND_ENABLED: '0' })).toBe(false);
    expect(outboundEnabled({ NODE_ENV: 'production', NOTIFY_SEND_ENABLED: 'false' })).toBe(false);
    expect(outboundEnabled({ NOTIFY_SEND_ENABLED: '1' })).toBe(true);
    expect(outboundEnabled({ NODE_ENV: 'development', NOTIFY_SEND_ENABLED: 'true' })).toBe(true);
  });
});

describe('outboundState: nút ở Cài đặt', () => {
  const { outboundState } = require('./outbound-guard');
  it('nút có hiệu lực trên đúng máy đã bấm; sang máy khác (sao chép DB) thì quay về mặc định', () => {
    expect(outboundState({ on: true, host: 'may-toi' }, {}, 'may-toi')).toEqual({ enabled: true, source: 'switch', locked: false });
    expect(outboundState({ on: true, host: 'may-toi' }, {}, 'may-khac')).toEqual({ enabled: false, source: 'default', locked: false });
    expect(outboundState({ on: false, host: 'sv' }, { NODE_ENV: 'production' }, 'sv').enabled).toBe(false);   // tắt khẩn cấp trên server thật
    expect(outboundState({ on: false, host: 'sv' }, { NODE_ENV: 'production' }, 'khac').enabled).toBe(true);
  });
  it('biến môi trường khóa cứng, nút không đổi được', () => {
    expect(outboundState({ on: true, host: 'a' }, { NOTIFY_SEND_ENABLED: '0' }, 'a')).toEqual({ enabled: false, source: 'env', locked: true });
  });
});
