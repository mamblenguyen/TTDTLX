import { CS_URL, csRequest, csText, keysFromText, parseZaloEvent, signatureOk, windowOk, zaloSignature } from './zalo-cs';

describe('Zalo OA tin tư vấn (hàm thuần)', () => {
  it('đọc sự kiện webhook: nhắn tin, theo dõi, bỏ theo dõi; bỏ qua sự kiện lạ', () => {
    expect(parseZaloEvent({ event_name: 'user_send_text', sender: { id: '1234567890' }, message: { text: 'Em chào ạ' }, timestamp: '1760000000000' })).toMatchObject({ kind: 'text', userId: '1234567890', text: 'Em chào ạ' });
    expect(parseZaloEvent({ event_name: 'follow', follower: { id: 'abcDEF123' }, timestamp: 1760000000 })).toMatchObject({ kind: 'follow', userId: 'abcDEF123' });
    expect(parseZaloEvent({ event_name: 'unfollow', sender: { id: 'u12345' } })?.kind).toBe('unfollow');
    expect(parseZaloEvent({ event_name: 'user_send_image', sender: { id: 'u12345' } })?.kind).toBe('other');
    expect(parseZaloEvent({ event_name: 'oa_send_text', sender: { id: 'u12345' } })).toBeNull();
    expect(parseZaloEvent({ event_name: 'user_send_text', sender: { id: '' } })).toBeNull();
    expect(parseZaloEvent(null)).toBeNull();
  });
  it('lấy số điện thoại và mã hồ sơ trong tin nhắn', () => {
    expect(keysFromText('Em tên An, sđt 0912 345 678 ạ').phones).toEqual(['0912345678']);
    expect(keysFromText('SĐT +84 912.345.678').phones).toEqual(['0912345678']);
    expect(keysFromText('mã hồ sơ hv-000070 và HV 12345').codes).toEqual(['HV-000070', 'HV-12345']);
    expect(keysFromText('không có gì')).toEqual({ phones: [], codes: [] });
    expect(keysFromText('số 12345 không phải điện thoại').phones).toEqual([]);
  });
  it('chữ ký webhook: đúng thì qua, sai/thiếu thì chặn; chưa cấu hình khóa thì bỏ qua xác thực', () => {
    const raw = '{"event_name":"follow"}', sig = zaloSignature('app1', raw, '1760000000000', 'bimat');
    expect(signatureOk('app1', raw, '1760000000000', 'bimat', sig)).toBe(true);
    expect(signatureOk('app1', raw, '1760000000000', 'bimat', 'mac=' + sig.toUpperCase())).toBe(true);
    expect(signatureOk('app1', raw + ' ', '1760000000000', 'bimat', sig)).toBe(false);
    expect(signatureOk('app1', raw, '1760000000000', 'bimat', undefined)).toBe(false);
    expect(signatureOk('app1', raw, '1', '', undefined)).toBe(true);
  });
  it('khung gửi: trong giờ cho phép thì được, quá khung hoặc chưa từng tương tác thì không', () => {
    const now = new Date('2026-11-29T10:00:00Z');
    expect(windowOk(new Date('2026-11-29T05:00:00Z'), now, 24)).toBe(true);
    expect(windowOk(new Date('2026-11-27T05:00:00Z'), now, 24)).toBe(false);
    expect(windowOk(new Date('2026-11-27T05:00:00Z'), now, 72)).toBe(true);
    expect(windowOk(null, now, 24)).toBe(false);
  });
  it('dựng yêu cầu gửi đúng định dạng của Zalo', () => {
    expect(csRequest('u1', 'xin chào')).toEqual({ url: CS_URL, body: { recipient: { user_id: 'u1' }, message: { text: 'xin chào' } } });
    expect(csText('Lịch học', 'Thứ 5 18:00')).toBe('Lịch học\nThứ 5 18:00');
  });
});
