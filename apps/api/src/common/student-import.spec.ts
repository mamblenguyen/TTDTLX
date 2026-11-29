import { IMPORT_MAX_ROWS, detectDelimiter, markDuplicates, parseStudentImport, phoneKey, splitLine } from './student-import';

describe('nhập nhiều học viên: phân tích danh sách dán', () => {
  it('nhận dấu Tab, chấm phẩy, phẩy; bỏ dòng trống', () => {
    expect(detectDelimiter('a\tb')).toBe('\t'); expect(detectDelimiter('a;b')).toBe(';'); expect(detectDelimiter('a,b')).toBe(',');
    const r = parseStudentImport('An,0912345678,B\n\nBình,0987654321,C1');
    expect(r.rows.map((x) => x.name)).toEqual(['An', 'Bình']);
    expect(parseStudentImport('An;0912345678;B').rows[0]).toMatchObject({ name: 'An', phone: '0912345678', license: 'B' });
  });
  it('dòng đầu là tiêu đề thì đọc theo tên cột, bất kể thứ tự và dấu', () => {
    const r = parseStudentImport('SĐT\tHọ và tên\tHạng bằng\tGhi chú\n0912 345 678\tNguyễn Văn A\tb1\tgấp');
    expect(r.header).toBe(true);
    expect(r.rows[0]).toMatchObject({ name: 'Nguyễn Văn A', phone: '0912345678', license: 'B1', note: 'gấp', errors: [] });
  });
  it('không có tiêu đề: cột mặc định là Họ tên, SĐT, Hạng', () => {
    const r = parseStudentImport('Lê Văn C,0901234567,B'); expect(r.header).toBe(false);
    expect(r.rows[0]).toMatchObject({ name: 'Lê Văn C', phone: '0901234567', license: 'B' });
  });
  it('báo lỗi từng dòng: thiếu tên, số điện thoại sai, hạng sai, CCCD sai, email sai', () => {
    const e = (l: string) => parseStudentImport(l).rows[0].errors.join('|');
    expect(e(',0912345678,B')).toContain('họ tên'); expect(e('A,12,B')).toContain('Số điện thoại'); expect(e('A,0912345678,Q')).toContain('Hạng');
    expect(e('A,0912345678,B,123')).toContain('CCCD'); expect(e('A,0912345678,B,012345678901,x@')).toContain('Email');
    expect(e('A,0912345678,B,012345678901,a@b.vn')).toBe('');
  });
  it('số điện thoại có thể để trống (tạo hồ sơ chờ bổ sung)', () => { expect(parseStudentImport('A,,B').rows[0].errors).toEqual([]); });
  it('hỗ trợ ô trong dấu ngoặc kép chứa dấu phẩy', () => { expect(splitLine('"Nguyễn, Văn A",0912345678,B', ',')).toEqual(['Nguyễn, Văn A', '0912345678', 'B']); });
  it('giới hạn số dòng mỗi lần', () => {
    const text = Array.from({ length: IMPORT_MAX_ROWS + 5 }, (_, i) => `HV ${i},09123456${String(i % 90).padStart(2, '0')},B`).join('\n');
    const r = parseStudentImport(text); expect(r.rows).toHaveLength(IMPORT_MAX_ROWS); expect(r.truncated).toBe(true);
  });
  it('trùng số điện thoại (kể cả +84) hoặc CCCD: với hồ sơ đã có và giữa các dòng', () => {
    expect(phoneKey('+84912345678')).toBe(phoneKey('0912345678'));
    const rows = parseStudentImport('A,0912345678,B\nB,+84912345678,B\nC,0900000001,B,012345678901\nD,0900000002,B,012345678901\nE,0900000003,B').rows;
    const m = markDuplicates(rows, new Set([phoneKey('0900000003')]), new Set());
    expect(m.map((x) => x.dup)).toEqual(['', 'Trùng số điện thoại với dòng trên', '', 'Trùng CCCD với dòng trên', 'Số điện thoại đã có hồ sơ']);
  });
});
