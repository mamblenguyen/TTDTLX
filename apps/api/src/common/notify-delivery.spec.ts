import { canEmail, daysUntil, isoWeekKey, isoWeekday, smsRequest, studentCanBeReminded, teacherCanBeReminded } from './notify-delivery';

describe('notify-delivery', () => {
  it('canEmail cần bật + xác nhận mailer + địa chỉ hợp lệ', () => {
    expect(canEmail({ email_enabled: 1, email_delivery_verified: 1 }, 'a@b.vn')).toBe(true);
    expect(canEmail({ email_enabled: 1, email_delivery_verified: 0 }, 'a@b.vn')).toBe(false);
    expect(canEmail({ email_enabled: 1, email_delivery_verified: 1 }, 'khong-hop-le')).toBe(false);
    expect(canEmail({ email_enabled: 0, email_delivery_verified: 1 }, 'a@b.vn')).toBe(false);
  });
  it('smsRequest đổi đầu 0 → 84, cắt 900 ký tự, bỏ qua khi thiếu cấu hình', () => {
    const s = { sms_enabled: 1, sms_api_key: 'k', sms_api_secret: 's', sms_brandname: 'TT' };
    expect(smsRequest(s, '0912 345 678', 'xin chào')).toMatchObject({ Phone: '84912345678', Content: 'xin chào', Brandname: 'TT', SmsType: 2 });
    expect(smsRequest(s, '0912345678', 'a'.repeat(1000))!.Content.length).toBe(900);
    expect(smsRequest({ ...s, sms_enabled: 0 }, '0912345678', 'x')).toBeNull();
    expect(smsRequest({ ...s, sms_api_key: '' }, '0912345678', 'x')).toBeNull();
    expect(smsRequest(s, '', 'x')).toBeNull();
  });
  it('trạng thái không nhận nhắc', () => {
    expect(['Đang học', 'Chờ thi', 'Mới tiếp nhận'].every(studentCanBeReminded)).toBe(true);
    expect(['Bảo lưu', 'Nghỉ', 'Lưu trữ', 'Đã thi đạt', 'Đã cấp GPLX'].some(studentCanBeReminded)).toBe(false);
    expect([teacherCanBeReminded('Đang làm việc'), teacherCanBeReminded('Tạm ngưng'), teacherCanBeReminded('Ngừng công tác')]).toEqual([true, false, false]);
  });
  it('daysUntil / tuần ISO', () => {
    expect([daysUntil('2026-11-09', '2026-11-12'), daysUntil('2026-11-09', '2026-11-09'), daysUntil('2026-11-09', '2026-11-08'), daysUntil('2026-11-09', '2026-11-02')]).toEqual([3, 0, -1, -7]);
    expect(isoWeekday('2026-11-09')).toBe(1); expect(isoWeekday('2026-11-15')).toBe(7);
    expect(isoWeekKey('2026-11-09')).toBe('202646'); expect(isoWeekKey('2026-11-15')).toBe('202646'); expect(isoWeekKey('2026-12-31')).toBe('202653'); expect(isoWeekKey('2027-01-01')).toBe('202653');
  });
});
