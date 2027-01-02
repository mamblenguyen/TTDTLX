import { LMS_TITLE, cauLink, daCoLink, duLieuLink, khoaLinkKey, lanKe, maThongBao, ngayNhanLink, tinCuaNhom } from './link-khoa';
import { DEFAULT_SCHOOLS, truongCuaHocVien } from './schools';

const TD = DEFAULT_SCHOOLS[2], VT = DEFAULT_SCHOOLS[1];
const tin = (key: string, link = '') => ({ sourceKey: key, message: `Học online 120 giờ tại trung tâm:\nLink học: ${link}\nTài khoản: số CCCD của bạn (…1234)` });

describe('tin gửi link học online', () => {
  it('trường: khóa trước, hồ sơ sau; cả hai trống hoặc trường chưa có link thì chưa xác định', () => {
    expect(truongCuaHocVien(DEFAULT_SCHOOLS, 3, { truong_id: 2 })?.id).toBe(3); expect(truongCuaHocVien(DEFAULT_SCHOOLS, 0, { truong_id: 2 })?.id).toBe(2);
    expect(truongCuaHocVien(DEFAULT_SCHOOLS, 0, {})).toBeNull(); expect(truongCuaHocVien([{ ...TD, link: '' }], 3, { truong_id: 3 })).toBeNull();
  });
  it('gửi lại khi link đổi; cùng trường hoặc cùng link thì thôi', () => {
    const a = tin(khoaLinkKey(5, 3, 1), TD.link), b = tin('lms-5-2027-01-02', VT.link);
    expect(daCoLink([], 3, TD.link)).toBe(false); expect(daCoLink([a], 3, 'https://link-moi.vn')).toBe(true);   // sửa link của trường: không gửi lại cả trường
    expect(daCoLink([a], 2, VT.link)).toBe(false); expect(daCoLink([a], 9, TD.link)).toBe(true);                  // trường khác nhưng cùng link
    expect(daCoLink([a, b], 2, VT.link)).toBe(true); expect(daCoLink([a, b], 3, TD.link)).toBe(false); expect(lanKe([a, b], 3)).toBe(2);
  });
  it('ngày nhận: chỉ tính tin của trường đang học, lấy lần nhận gần nhất', () => {
    const a = tin(khoaLinkKey(5, 3, 1), TD.link), b = tin(khoaLinkKey(5, 2, 1), VT.link), d = (n: number) => new Date(Date.UTC(2027, 0, n));
    const nhan = new Map([[a.sourceKey, d(3)], [b.sourceKey, d(9)]]);
    expect(ngayNhanLink([a, b], nhan, TD)).toEqual(d(3)); expect(ngayNhanLink([a, b], nhan, null)).toEqual(d(9));
    expect(ngayNhanLink([a, b], new Map([[a.sourceKey, d(3)]]), VT)).toBeNull();
  });
  it('du_lieu lấy từ nội dung tin; mật khẩu chỉ có khi tin có ghi', () => {
    const m = tin('', TD.link).message;
    expect(duLieuLink(m, DEFAULT_SCHOOLS)).toEqual({ loai_tin: 'link_treo_gio', truong: 'Tây Đô', link: TD.link, ten_dang_nhap: 'số CCCD của bạn (…1234)' });
    expect(duLieuLink(m + '\nMật khẩu mặc định: 123456', DEFAULT_SCHOOLS, khoaLinkKey(1, 2, 1))).toMatchObject({ truong: 'Vị Thanh', mat_khau: '123456' });
  });
  it('tin link là việc riêng, mã việc không đổi khi tin khác đến hoặc tin link quá hạn', () => {
    const at = new Date().toISOString(), cu = '2026-01-01T00:00:00.000Z', lk = { type: 'schedule', title: LMS_TITLE, message: 'x', at: cu, key: 'lms-khoa-1-3-1' }, no = { type: 'debt', title: 'Học phí', message: 'y', at, key: 'debt-1' }, nh = { ...no, type: 'reminder', key: 'r' };
    const moc = Date.now() - 3600e3;
    expect(tinCuaNhom([lk, no, nh], 'link', moc)).toEqual([lk]); expect(tinCuaNhom([lk, no, nh], 'khac', moc)).toEqual([no]);
    expect(maThongBao('1', 7, tinCuaNhom([lk, no], 'link', moc))).toBe(maThongBao('1', 7, [lk])); expect(maThongBao('1', 7, [lk])).toMatch(/^thong_bao:1:7-[0-9a-f]{8}$/);
  });
  it('câu báo cho nhân viên khi loại tin đang tắt', () => { expect(cauLink({ gui: 0, tay: 0, cho: 0, khongCo: 0, tat: 2 })).toContain('đang tắt nên chưa tự gửi cho 2 học viên'); });
});
