import { khoaErrors, khoaOf, khoaTinNhan, normalizeKhoa } from './khoa-info';

const schools = [{ id: 1, name: 'Cần Thơ (BXT)', link: 'https://x.huelms.com', note: '' }];
describe('thông tin khóa', () => {
  it('chuẩn hóa: giá trị sai bị bỏ, mặc định rỗng', () => {
    expect(normalizeKhoa(null)).toEqual({ truongId: 0, ltOnline: '', datTu: '', thiThang: '', thiTn: '', thiSh: '', ghiChu: '', dot: 0, guiLuc: '', suaLuc: '' });
    expect(normalizeKhoa({ truongId: '1', ltOnline: '2026-12-29', datTu: '30/01/2027', thiThang: '2027-04', dot: 2, guiLuc: 'abc' })).toMatchObject({ truongId: 1, ltOnline: '2026-12-29', datTu: '', thiThang: '2027-04', dot: 2, guiLuc: '' });
    expect(khoaOf({ khoa: { thiThang: '2027-13' } }).thiThang).toBe('');
  });
  it('báo lỗi khi nhập sai', () => {
    expect(khoaErrors({ truongId: '1', ltOnline: '2026-12-29', datTu: '2027-01-30', thiThang: '2027-04' }, schools)).toEqual([]);
    expect(khoaErrors({ ltOnline: '', datTu: '', thiThang: '', truongId: '' }, schools)).toEqual([]);
    expect(khoaErrors({ ltOnline: '2026-12-29', datTu: '2026-12-01' }, schools)).toHaveLength(1);
    expect(khoaErrors({ truongId: '9', thiThang: '2027-4' }, schools)).toHaveLength(2);
  });
  it('tin khai giảng có ngày, link, tài khoản và mật khẩu', () => {
    const t = khoaTinNhan({ hoTen: 'An', tenKhoa: 'C1K46 BXT', khoa: normalizeKhoa({ ltOnline: '2026-12-29', datTu: '2027-01-30', thiThang: '2027-04' }), truong: 'Cần Thơ (BXT)', link: 'https://x.huelms.com', cccd: '079123456789', matKhau: '123456' });
    expect(t).toContain('29/12/2026'); expect(t).toContain('30/01/2027'); expect(t).toContain('tháng 4/2027'); expect(t).toContain('https://x.huelms.com'); expect(t).toContain('số CCCD của bạn (…6789)'); expect(t).not.toContain('079123456789'); expect(t).toContain('123456');
    expect(khoaTinNhan({ hoTen: '', tenKhoa: 'K', khoa: normalizeKhoa({}), truong: '', link: '', cccd: '', matKhau: '1' })).not.toContain('Link học');
  });
});
