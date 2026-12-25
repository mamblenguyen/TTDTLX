import { normalizeTestEnv, testAllowsGroupText, testAllowsHv, testAllowsStudent, TEST_ENV_DEFAULT } from './test-env';

describe('môi trường thử', () => {
  it('mặc định tắt; chuẩn hóa danh sách hồ sơ (chữ thường, không trùng, bỏ ký tự lạ)', () => {
    expect(normalizeTestEnv(null)).toEqual(TEST_ENV_DEFAULT);
    expect(normalizeTestEnv({ enabled: 'on', hoSo: ' 4T3H, 4t3h; 4t35 ?? ', chanPush: 'true' })).toEqual({ enabled: true, hoSo: '4t3h,4t35', chanPush: true, moDat: '' });
    expect(normalizeTestEnv({ enabled: 'false', hoSo: '' }).enabled).toBe(false);
  });
  it('tắt thì ai cũng được nhận tin; bật thì chỉ hồ sơ trong danh sách', () => {
    const off = normalizeTestEnv({ enabled: false, hoSo: '4t3h' }), on = normalizeTestEnv({ enabled: true, hoSo: '4t3h' });
    expect(testAllowsStudent(off, 1)).toBe(true); expect(testAllowsHv(off, 'zz')).toBe(true); expect(testAllowsGroupText(off, 'bất kỳ')).toBe(true);
    expect(testAllowsStudent(on, 224333)).toBe(true); expect(testAllowsStudent(on, 224321)).toBe(false);
    expect(testAllowsHv(on, '4T3H')).toBe(true); expect(testAllowsHv(on, '4t35')).toBe(false);
    expect(testAllowsGroupText(on, '• X: (THỬ) kiểm tra luồng cảnh báo')).toBe(true); expect(testAllowsGroupText(on, '• X: xong lý thuyết 11 ngày')).toBe(false);
    expect(testAllowsStudent(normalizeTestEnv({ enabled: true, hoSo: '' }), 224333)).toBe(false);   // bật mà danh sách rỗng: chặn tất cả (API không cho lưu trạng thái này)
  });
});
