import { type BuocIn, buocHocVien } from './buoc-hoc-vien';
import { loiHoSo } from './ho-so-loi';

const goc: BuocIn = { status: 'Đang học', phone: '0900000001', license: 'B', daDongDot1: true, conNo: false, coLyThuyet: true, daXepLyThuyet: true, xongLyThuyet: true, hinhThuc: 'online', coLich: true, buoiToi: null, thieuOnline: false, thieuThucHanh: [], thieuKhac: [], coKhoa: true, bangVe: false };
const b = (x: Partial<BuocIn>) => buocHocVien(7, { ...goc, ...x });

describe('bước tiếp theo của học viên', () => {
  it('đi đúng thứ tự từ nhận hồ sơ đến nhận bằng', () => {
    expect(b({ status: 'Mới tiếp nhận', phone: '', license: '' })).toMatchObject({ so: 1, viec: 'Bổ sung số điện thoại và hạng đăng ký', canLam: true });
    expect(b({ daDongDot1: false, coLich: false, daXepLyThuyet: false, xongLyThuyet: false })).toMatchObject({ so: 2, nut: { page: 'hoc-phi', args: { action: 'thu-tien', hoc_vien_id: 7 }, quyen: 'hoc-phi' } });
    expect(b({ daXepLyThuyet: false, xongLyThuyet: false, coLich: false, hinhThuc: '' })).toMatchObject({ so: 3, viec: 'Hỏi học viên chọn học online hay trực tiếp' });
    expect(b({ daXepLyThuyet: false, xongLyThuyet: false, coLich: false })).toMatchObject({ so: 3, viec: 'Duyệt lịch lý thuyết' });
    expect(b({ xongLyThuyet: false, buoiToi: { ngay: '2027-01-05', gio: '19:00', loai: 'lý thuyết' } })).toMatchObject({ so: 3, canLam: false, nut: null, giai: 'Buổi tới: lý thuyết 19:00 ngày 05/01/2027.' });
    expect(b({ thieuThucHanh: ['Sa hình'] })).toMatchObject({ so: 4, viec: 'Xếp buổi thực hành', nut: { page: 'xep-thuc-hanh', args: { plan: 1, ids: 7 } } });
    expect(b({ thieuThucHanh: ['Sa hình'], buoiToi: { ngay: '2027-01-05', gio: '08:00', loai: 'sa hình' } })).toMatchObject({ so: 4, canLam: false });
    expect(b({ thieuOnline: true })).toMatchObject({ so: 3, viec: 'Nhắc học viên học đủ giờ online' });
    expect(b({ conNo: true })).toMatchObject({ so: 5, viec: 'Chuyển sang "Chờ thi"', giai: 'Đã học đủ. Lưu ý: học viên còn nợ học phí.' });
    expect(b({ status: 'Chờ thi' }).so).toBe(5);
    expect(b({ status: 'Đã thi đạt', bangVe: true })).toMatchObject({ so: 6, canLam: true });
    expect(b({ status: 'Đã thi đạt' }).canLam).toBe(false);
    expect(b({ status: 'Đã cấp GPLX' }).viec).toBe('Đã hoàn tất');
  });
  it('có lịch mà chưa vào học thì nhắc chuyển; bảo lưu/nghỉ thì không giục; chưa có khóa thì không báo học đủ', () => {
    expect(b({ status: 'Mới tiếp nhận' })).toMatchObject({ viec: 'Chuyển hồ sơ sang "Đang học"', nut: { page: 'tin-zalo' } });
    for (const status of ['Bảo lưu', 'Nghỉ', 'Lưu trữ']) expect(b({ status }).canLam).toBe(false);
    expect(b({ coKhoa: false }).viec).toBe('Chọn khóa học cho hồ sơ');
  });
});

describe('lỗi từng ô của hồ sơ', () => {
  const ok = { ho_ten: 'A', sdt: '0900000001', cccd: '012345678901', tinh_noi_o: 'Cần Thơ', hocphi_tong: '15000000' };
  it('báo hết một lần', () => {
    expect(loiHoSo(ok, '2026-12-31', true)).toEqual({});
    expect(Object.keys(loiHoSo({ sdt: '12', cccd: '123', ngay_sinh: '2027-01-01', email: 'x', hocphi_tong: '100', fee_deposit: '200', fee_deposit_date: '' }, '2026-12-31', true)).sort()).toEqual(['cccd', 'email', 'fee_deposit', 'fee_deposit_date', 'ho_ten', 'ngay_sinh', 'sdt', 'tinh_noi_o']);
  });
  it('sửa hồ sơ cũ: không bắt tỉnh, không chặn khoản đóng trước đã lưu', () => {
    expect(loiHoSo({ ...ok, tinh_noi_o: '', fee_installments: 'existing', fee_deposit: '99000000' }, '2026-12-31', false)).toEqual({});
  });
});
