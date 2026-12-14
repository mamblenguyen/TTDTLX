import { buildN8nBody, hookUrlError, teacherShort } from './n8n-payload';

describe('n8n-payload', () => {
  const spec = { ma_link: 'hegsytvrx5', sdt: '0352423133', su_kien: 'dang_ky', cac_buoi: [{ ngay: '2026-12-13', buoi: 'sang', giao_vien: 'Dũng', xe: '65A-123.45' }, { ngay: '2026-12-14', buoi: 'chieu', giao_vien: 'Lập', xe: '65A-678.90' }] };
  const results = [
    { key: '2026-12-14|chieu', ok: true, official: true, teacher: 'Thầy Lập', vehicle: '65A-678.90' },
    { key: '2026-12-13|sang', ok: true, official: true, teacher: 'Thầy Dũng', vehicle: '65A-123.45' },
    { key: '2026-12-15|toi', ok: false },
  ];
  it('đúng định dạng họ yêu cầu: ma_link, sdt, su_kien, cac_buoi (ngay, buoi, giao_vien không có chữ Thầy, xe); xếp theo ngày; bỏ buổi hết chỗ', () => {
    expect(buildN8nBody({ token: 'hegsytvrx5', phone: '0352423133', results, includeStatus: false })).toEqual(spec);
  });
  it('trang_thai: đã xếp khi mọi buổi chính thức, chờ duyệt khi còn buổi chờ; có thể tắt', () => {
    expect(buildN8nBody({ token: 't', phone: 'p', results })!.trang_thai).toBe('da_xep');
    expect(buildN8nBody({ token: 't', phone: 'p', results: [{ key: '2026-12-13|sang', ok: true, official: false, teacher: 'Thầy A', vehicle: 'X' }] })!.trang_thai).toBe('cho_duyet');
    expect(buildN8nBody({ token: 't', phone: 'p', results, includeStatus: false })).not.toHaveProperty('trang_thai');
  });
  it('không có buổi nào xếp được, hoặc khóa buổi lạ: không gọi (null); thiếu số điện thoại vẫn gửi chuỗi rỗng', () => {
    expect(buildN8nBody({ token: 't', phone: 'p', results: [{ key: '2026-12-13|sang', ok: false }] })).toBeNull(); expect(buildN8nBody({ token: 't', phone: 'p', results: [{ key: 'abc|khuya', ok: true }] })).toBeNull();
    expect(buildN8nBody({ token: 't', phone: null, results })!.sdt).toBe('');
  });
  it('tên thầy ngắn', () => { expect(teacherShort('Thầy Lê Dũng')).toBe('Lê Dũng'); expect(teacherShort('  thầy   Khoa ')).toBe('Khoa'); expect(teacherShort('Khương')).toBe('Khương'); expect(teacherShort('')).toBe(''); });
  it('địa chỉ webhook: https công khai; chặn mạng nội bộ, http, có mật khẩu; http localhost chỉ khi không phải production', () => {
    expect(hookUrlError('https://n8n-dev.365home.vn/webhook/lich-hoc-santho', true)).toBeNull();
    expect(hookUrlError('http://n8n.example.com/x', false)).not.toBeNull(); expect(hookUrlError('https://192.168.1.5/x', true)).not.toBeNull(); expect(hookUrlError('https://10.0.0.1/x', true)).not.toBeNull(); expect(hookUrlError('https://user:pw@example.com/x', true)).not.toBeNull(); expect(hookUrlError('khong-phai-url', true)).not.toBeNull();
    expect(hookUrlError('http://127.0.0.1:3000/x', false)).toBeNull(); expect(hookUrlError('http://127.0.0.1:3000/x', true)).not.toBeNull();
  });
});

describe('loại đăng ký trong webhook', () => {
  it('có cat thì gửi kèm loai; không có thì như trước', () => {
    const r = [{ key: '2027-01-05|sang', ok: true, official: true, teacher: 'Thầy Dũng', vehicle: '65A-1' }];
    expect(buildN8nBody({ token: 't', phone: '0909', results: r, cat: 'duong_truong' })?.loai).toBe('duong_truong');
    expect(buildN8nBody({ token: 't', phone: '0909', results: r })).not.toHaveProperty('loai');
  });
});
