import { DEFAULT_SCHOOLS, cleanLink, normalizeSchools, schoolErrors, schoolOf, treoGioLink, upsertSchool } from './schools';

describe('trường đào tạo (link treo giờ theo trường)', () => {
  it('chưa cấu hình: ba trường mặc định đúng ba link', () => {
    const l = normalizeSchools(null);
    expect(l.map((s) => [s.id, s.link])).toEqual([[1, 'https://shlxcgdbcantho.huelms.com'], [2, 'https://ttdtvithanh.huelms.com'], [3, 'https://shlxcgdbtaydo.huelms.com']]);
    l[0].name = 'x'; expect(DEFAULT_SCHOOLS[0].name).toBe('Cần Thơ (BXT)');   // không sửa nhầm hằng số
  });

  it('danh sách đã lưu (kể cả rỗng) được giữ nguyên; bỏ dòng hỏng, link sai thành rỗng', () => {
    expect(normalizeSchools([])).toEqual([]);
    expect(normalizeSchools([{ id: 2, name: ' Vị  Thanh ', link: 'ttdtvithanh.huelms.com' }, { id: 2, name: 'Trùng id', link: 'https://a.vn' }, { id: 0, name: 'x' }, { id: 5, name: '', link: 'https://a.vn' }, { id: 7, name: 'Lạ', link: 'abc' }]))
      .toEqual([{ id: 2, name: 'Vị Thanh', link: 'https://ttdtvithanh.huelms.com', note: '' }, { id: 7, name: 'Lạ', link: '', note: '' }]);
  });

  it('kiểm tra khi thêm / sửa: bắt buộc tên và link hợp lệ, không trùng tên (không phân biệt dấu, hoa thường)', () => {
    const l = normalizeSchools(null);
    expect(schoolErrors({ id: 0, name: '', link: '' }, l)).toEqual(['Vui lòng nhập tên trường.', 'Vui lòng nhập link học online 120 giờ của trường.']);
    expect(schoolErrors({ id: 0, name: 'Tay do', link: 'https://x.huelms.com' }, l)).toEqual(['Đã có trường cùng tên.']);
    expect(schoolErrors({ id: 3, name: 'Tây Đô', link: 'https://x.huelms.com' }, l)).toEqual([]);   // sửa chính nó
    expect(schoolErrors({ id: 9, name: 'Mới', link: 'https://x.huelms.com' }, l)).toEqual(['Không tìm thấy trường cần sửa.']);
    expect(schoolErrors({ id: 0, name: 'Mới', link: cleanLink('khong co') }, l)).toEqual(['Link không hợp lệ (ví dụ https://shlxcgdbcantho.huelms.com).']);
  });

  it('thêm mới lấy mã kế tiếp; sửa giữ mã', () => {
    const l = normalizeSchools(null);
    const a = upsertSchool(l, { id: 0, name: 'Tây Đô 2', link: 'https://taydo2.huelms.com' });
    expect(a.saved.id).toBe(4); expect(a.list).toHaveLength(4);
    const b = upsertSchool(a.list, { id: 2, name: 'Vị Thanh', link: 'https://moi.huelms.com' });
    expect(b.list.find((s) => s.id === 2)!.link).toBe('https://moi.huelms.com'); expect(b.list).toHaveLength(4);
  });

  it('link gửi học viên: khóa chưa chọn trường thì theo trường trong hồ sơ; chưa chọn / trường đã xóa / trường chưa có link thì dùng link chung', () => {
    const l = normalizeSchools(null), chung = 'https://chung.huelms.com';
    expect(treoGioLink(l, 0, { truong_id: 2 }, chung)).toEqual({ link: 'https://ttdtvithanh.huelms.com', school: l[1], theoKhoa: false });
    expect(treoGioLink(l, 0, { truong_id: '1' }, chung).link).toBe('https://shlxcgdbcantho.huelms.com');
    expect(treoGioLink(l, 0, {}, chung)).toEqual({ link: chung, school: null, theoKhoa: false });
    expect(treoGioLink(l, 0, { truong_id: 99 }, chung)).toEqual({ link: chung, school: null, theoKhoa: false });
    expect(treoGioLink([{ id: 1, name: 'A', link: '', note: '' }], 0, { truong_id: 1 }, chung)).toEqual({ link: chung, school: null, theoKhoa: false });
    expect(schoolOf(l, null)).toBeNull();
  });

  it('trường của khóa ưu tiên trước trường trong hồ sơ; trường của khóa đã xóa / chưa có link thì xét tiếp hồ sơ rồi link chung', () => {
    const l = normalizeSchools(null), chung = 'https://chung.huelms.com';
    expect(treoGioLink(l, 3, { truong_id: 2 }, chung)).toEqual({ link: 'https://shlxcgdbtaydo.huelms.com', school: l[2], theoKhoa: true });
    expect(treoGioLink(l, 3, {}, chung).school?.name).toBe('Tây Đô');
    expect(treoGioLink(l, 99, { truong_id: 2 }, chung)).toEqual({ link: 'https://ttdtvithanh.huelms.com', school: l[1], theoKhoa: false });
    expect(treoGioLink(l, 99, {}, chung)).toEqual({ link: chung, school: null, theoKhoa: false });
    expect(treoGioLink([{ ...l[2], link: '' }, l[1]], 3, { truong_id: 2 }, chung).school?.name).toBe('Vị Thanh');
  });
});
