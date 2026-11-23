import { ZALO_DEFAULT_TYPES, maskTarget, typeAllowed, zaloPhone, zaloRequest, zaloReady } from './notify-delivery';

describe('Zalo ZNS', () => {
  const s = { zalo_oa_enabled: 1, zalo_oa_token: 'tok', zalo_template_id: '123456' };
  it('chuẩn hóa số điện thoại sang 84…', () => {
    expect(zaloPhone('0912 345 678')).toBe('84912345678'); expect(zaloPhone('+84912345678')).toBe('84912345678'); expect(zaloPhone('12345')).toBeNull(); expect(zaloPhone('')).toBeNull();
  });
  it('chỉ sẵn sàng khi bật + có token + có mẫu tin', () => {
    expect(zaloReady(s)).toBe(true); expect(zaloReady({ ...s, zalo_oa_enabled: 0 })).toBe(false); expect(zaloReady({ ...s, zalo_template_id: '' })).toBe(false); expect(zaloReady({ ...s, zalo_oa_token: '' })).toBe(false);
  });
  it('dựng yêu cầu: tên tham số theo cấu hình, cắt độ dài, chế độ thử', () => {
    const r = zaloRequest({ ...s, zalo_param_name: 'customer_name', zalo_dev_mode: 1 }, '0912345678', { name: 'N'.repeat(50), title: 'Nhắc học phí', content: 'x'.repeat(500), trackingId: 'debt-1' })!;
    expect(r.body.phone).toBe('84912345678'); expect(r.body.template_id).toBe('123456'); expect(r.body.mode).toBe('development');
    expect(Object.keys(r.body.template_data)).toEqual(['customer_name', 'tieu_de', 'noi_dung']); expect(r.body.template_data.customer_name.length).toBe(30); expect(r.body.template_data.noi_dung.length).toBe(400);
    expect(zaloRequest(s, 'abc', { name: 'A', title: 'B', content: 'C', trackingId: 't' })).toBeNull(); expect(zaloRequest({ ...s, zalo_oa_enabled: 0 }, '0912345678', { name: 'A', title: 'B', content: 'C', trackingId: 't' })).toBeNull();
  });
  it('lọc loại thông báo; email mặc định gửi tất cả, Zalo mặc định chỉ nhóm báo nợ/lịch', () => {
    expect(typeAllowed('', 'feedback')).toBe(true); expect(typeAllowed('debt,schedule', 'schedule')).toBe(true); expect(typeAllowed('debt,schedule', 'feedback')).toBe(false);
    expect(typeAllowed(undefined, 'debt', ZALO_DEFAULT_TYPES)).toBe(true); expect(typeAllowed(undefined, 'feedback', ZALO_DEFAULT_TYPES)).toBe(false); expect(typeAllowed('*', 'feedback', ZALO_DEFAULT_TYPES)).toBe(true);
  });
  it('che số điện thoại và email trong nhật ký', () => { expect(maskTarget('0912345678')).toBe('*******678'); expect(maskTarget('hocvien@example.vn')).toBe('ho***@example.vn'); });
});

import { zaloTemplateFor, zaloTemplateMap } from './notify-delivery';
describe('Mẫu tin ZNS theo loại thông báo', () => {
  it('đọc "loại=ID"; loại không khai báo dùng mẫu mặc định; chỉ có mẫu riêng vẫn sẵn sàng', () => {
    expect(zaloTemplateMap('debt=111, schedule:222; bad=abc,,x')).toEqual({ debt: '111', schedule: '222' });
    const s = { zalo_oa_enabled: 1, zalo_oa_token: 't', zalo_template_id: '999', zalo_templates: 'debt=111' };
    expect(zaloTemplateFor(s, 'debt')).toBe('111'); expect(zaloTemplateFor(s, 'schedule')).toBe('999');
    expect(zaloRequest(s, '0912345678', { name: 'A', title: 'B', content: 'C', trackingId: 't', type: 'debt' })!.body.template_id).toBe('111');
    expect(zaloReady({ zalo_oa_enabled: 1, zalo_oa_token: 't', zalo_templates: 'debt=111' })).toBe(true);
    expect(zaloRequest({ zalo_oa_enabled: 1, zalo_oa_token: 't', zalo_templates: 'debt=111' }, '0912345678', { name: 'A', title: 'B', content: 'C', trackingId: 't', type: 'schedule' })).toBeNull();
  });
});
