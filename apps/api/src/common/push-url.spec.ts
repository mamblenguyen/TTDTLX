import { pushUrlFor } from './push.service';

describe('pushUrlFor: bấm thông báo đẩy mở đúng trang', () => {
  it('lịch, nhắc lịch, điểm danh → Lịch của tôi (mọi vai trò)', () => {
    for (const role of ['giao_vien', 'sap_lich', 'hoc_vien', 'admin']) for (const t of ['schedule', 'reminder', 'attendance']) expect(pushUrlFor(role, t)).toBe('/admin/lich-ca-nhan');
  });
  it('đề nghị chờ duyệt (giáo viên, sắp lịch, quản lý) → Đăng ký lịch học', () => {
    for (const role of ['giao_vien', 'sap_lich', 'admin']) expect(pushUrlFor(role, 'request')).toBe('/admin/dang-ky-lich');
  });
  it('học viên: đơn → Đơn trực tuyến; học phí → Đóng học phí; còn lại → Thông báo', () => {
    expect(pushUrlFor('hoc_vien', 'request')).toBe('/admin/yeu-cau');
    for (const t of ['debt', 'installment', 'payment']) expect(pushUrlFor('hoc_vien', t)).toBe('/admin/thanh-toan');
    for (const t of ['feedback', 'training', 'expiry']) expect(pushUrlFor('hoc_vien', t)).toBe('/admin/thong-bao');
  });
  it('đơn xin nghỉ / lịch rảnh (loại leave) → trang Xin nghỉ dạy, mọi vai trò', () => {
    for (const role of ['giao_vien', 'sap_lich', 'admin']) expect(pushUrlFor(role, 'leave')).toBe('/admin/xin-nghi');
  });
  it('quản trị: xác nhận thanh toán → Đơn trực tuyến & xác nhận thanh toán; hết hạn → Thông báo', () => {
    expect(pushUrlFor('admin', 'payment')).toBe('/admin/yeu-cau');
    expect(pushUrlFor('admin', 'expiry')).toBe('/admin/thong-bao');
  });
});

import { pushUrlFor as pushUrlForTheory } from './push.service';
describe('pushUrlFor theory_approval', () => { it('mở trang duyệt lịch lý thuyết', () => { expect(pushUrlForTheory('sap_lich', 'theory_approval')).toBe('/admin/duyet-ly-thuyet'); expect(pushUrlForTheory('admin', 'theory_approval')).toBe('/admin/duyet-ly-thuyet'); }); });

describe('pushUrlFor: thông báo lý thuyết của học viên mở trang xác nhận', () => {
  it('khóa nguồn theory-* → /admin/ly-thuyet; thông báo lịch khác vẫn mở lịch tuần', () => {
    expect(pushUrlForTheory('hoc_vien', 'schedule', 'theory-12-1795')).toBe('/admin/ly-thuyet');
    expect(pushUrlForTheory('hoc_vien', 'reminder', 'theory-reminder-9-abc-hv-12')).toBe('/admin/ly-thuyet');
    expect(pushUrlForTheory('hoc_vien', 'reminder', 'reminder-9-abc-hv-12')).toBe('/admin/lich-ca-nhan');
    expect(pushUrlForTheory('giao_vien', 'schedule', 'theory-12-1795')).toBe('/admin/lich-ca-nhan');
  });
});

import { vapidSubject } from './push.service';
describe('định danh người gửi VAPID (Apple yêu cầu hợp lệ)', () => {
  it('ưu tiên VAPID_SUBJECT hợp lệ, rồi tên miền thật, rồi thư SMTP, cuối cùng địa chỉ mẫu', () => {
    expect(vapidSubject({ VAPID_SUBJECT: 'mailto:quantri@abc.vn', SITE_ADDRESS: 'x.vn' })).toBe('mailto:quantri@abc.vn');
    expect(vapidSubject({ SITE_ADDRESS: 'admin.trungtamdaylaixe.vn' })).toBe('https://admin.trungtamdaylaixe.vn');
    expect(vapidSubject({ SITE_ADDRESS: 'https://admin.abc.vn/' })).toBe('https://admin.abc.vn');
    expect(vapidSubject({ SITE_ADDRESS: 'localhost', SMTP_FROM: 'Trung tâm <no-reply@abc.vn>' })).toBe('mailto:no-reply@abc.vn');
    expect(vapidSubject({})).toBe('mailto:admin@example.com');
    expect(vapidSubject({ VAPID_SUBJECT: 'sai', SITE_ADDRESS: 'abc.vn' })).toBe('https://abc.vn');   // giá trị cấu hình sai thì bỏ qua
  });
});
