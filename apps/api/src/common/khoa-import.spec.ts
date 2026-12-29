import { HoSoKhop, foldTen, gopNhan, khopDong, ngayChuan, parseDanhSach } from './khoa-import';

const SAMPLE = ['STT\tHọ và tên\tNgày sinh\t\tHạng\tGhi chú', '1\tBùi Thanh Sương\t11/11/1997\tTD\tC1K46 BXT\t', '2\tLý Minh Phát\t22/11/2006\tTD\tC1K46 BXT\tưu tiên', '3\tNgũ Tiến Đạt\t13/04/1997\tTD\tC1K46 BXT\tưu tiên\tBT', '12\tĐoàn Văn Cảnh\t15/12/2003\tTD\tC1K46 BXT\tCOL', '20\tLê Thanh Hải\t09/02/1989\t\tC1K46 BXT'].join('\n');
describe('nhập danh sách khóa', () => {
  it('đọc dòng dán từ Excel: bỏ STT và tiêu đề, nhận tên, ngày sinh, nhãn, ưu tiên', () => {
    const r = parseDanhSach(SAMPLE);
    expect(r.map((x) => x.ten)).toEqual(['Bùi Thanh Sương', 'Lý Minh Phát', 'Ngũ Tiến Đạt', 'Đoàn Văn Cảnh', 'Lê Thanh Hải']);
    expect(r[0]).toMatchObject({ ngaySinh: '1997-11-11', nhan: ['TD'], uuTien: false });
    expect(r[1].uuTien).toBe(true); expect(r[2]).toMatchObject({ uuTien: true }); expect(r[2].nhan).toContain('BT'); expect(r[3].nhan).toContain('COL');
    expect(r[4].nhan).toEqual([]);
  });
  it('đọc CSV, CCCD và SĐT', () => {
    const r = parseDanhSach('Nguyễn Văn A,0901 234 567,079123456789,VT\nTrần');
    expect(r[0]).toMatchObject({ ten: 'Nguyễn Văn A', sdt: '0901234567', cccd: '079123456789', nhan: ['VT'] }); expect(r).toHaveLength(1);
  });
  it('ngày chuẩn và tên không dấu', () => {
    expect(ngayChuan('1/2/2003')).toBe('2003-02-01'); expect(ngayChuan('31/02/2003')).toBe(''); expect(ngayChuan('2003-02-01')).toBe('2003-02-01');
    expect(foldTen('  Đoàn  Văn-Cảnh ')).toBe('doan van canh');
  });
  it('khớp: CCCD > SĐT > tên + ngày sinh > tên duy nhất; trùng thì báo nhiều; hồ sơ lớp khác báo riêng', () => {
    const ho: HoSoKhop[] = [
      { id: 1, ten: 'Bùi Thanh Sương', ngaySinh: '1997-11-11', cccd: '', sdt: '', trongLop: false, lopKhac: false },
      { id: 2, ten: 'Lý Minh Phát', ngaySinh: '2006-11-22', cccd: '079111111111', sdt: '0901234567', trongLop: true, lopKhac: false },
      { id: 3, ten: 'Lê Thanh Hải', ngaySinh: '1989-02-09', cccd: '', sdt: '', trongLop: false, lopKhac: true },
      { id: 4, ten: 'Trần Văn Ba', ngaySinh: '1990-01-01', cccd: '', sdt: '', trongLop: false, lopKhac: false },
      { id: 5, ten: 'Trần Văn Ba', ngaySinh: '1991-01-01', cccd: '', sdt: '', trongLop: false, lopKhac: false },
    ];
    const [a, b, c] = parseDanhSach(SAMPLE.split('\n').filter((l) => /Sương|Phát|Hải/.test(l)).join('\n'));
    expect(khopDong(a, ho)).toEqual({ kieu: 'khop', id: 1, trongLop: false });
    expect(khopDong(b, ho)).toEqual({ kieu: 'khop', id: 2, trongLop: true });
    expect(khopDong(c, ho)).toEqual({ kieu: 'lop_khac', id: 3 });
    expect(khopDong({ dong: 1, ten: 'Trần Văn Ba', ngaySinh: '', cccd: '', sdt: '', nhan: [], uuTien: false }, ho)).toEqual({ kieu: 'nhieu', ids: [4, 5] });
    expect(khopDong({ dong: 1, ten: 'Trần Văn Ba', ngaySinh: '1991-01-01', cccd: '', sdt: '', nhan: [], uuTien: false }, ho)).toEqual({ kieu: 'khop', id: 5, trongLop: false });
    expect(khopDong({ dong: 1, ten: 'Người Lạ', ngaySinh: '', cccd: '', sdt: '0901234567', nhan: [], uuTien: false }, ho)).toEqual({ kieu: 'khop', id: 2, trongLop: true });
    expect(khopDong({ dong: 1, ten: 'Người Lạ', ngaySinh: '', cccd: '', sdt: '', nhan: [], uuTien: false }, ho)).toEqual({ kieu: 'khong_thay' });
  });
  it('gộp nhãn không trùng', () => { expect(gopNhan(['td'], ['TD', 'vt'])).toEqual(['TD', 'VT']); expect(gopNhan(undefined, [])).toEqual([]); });
});
