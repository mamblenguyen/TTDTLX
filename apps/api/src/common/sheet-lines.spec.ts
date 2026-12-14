import { categoryOfKind, matchStudent, parseStudentLine, phoneKey, plateKey } from './sheet-lines';

describe('sheet-lines: dòng học viên gõ tay trên Sheet', () => {
  it('dòng hệ thống ghi (sân thô) và dòng người sắp lịch gõ (KDC, DAT) đều đọc được; có giờ, ngày sinh, SĐT, biển số', () => {
    expect(parseStudentLine('7h30-11h | Sân thô | Lê Thị Ngọc Dung | 21/01/2007 | B | 0702884212 | - | Xe 65A-417.37')).toEqual({ from: '07:30', to: '11:00', kind: 'Sân thô', name: 'Lê Thị Ngọc Dung', dob: '2007-01-21', klass: 'B', phone: '0702884212', note: 'Xe 65A-417.37', plate: '65A41737' });
    expect(parseStudentLine('7h30-11h | KDC | Trương Quốc Hưng | 19/04/2008 | B(STĐ) | 0945728277 | Hẹn 85 | -')).toMatchObject({ from: '07:30', to: '11:00', kind: 'KDC', name: 'Trương Quốc Hưng', dob: '2008-04-19', klass: 'B(STĐ)', phone: '0945728277', note: 'Hẹn 85', plate: '' });
    expect(parseStudentLine('13h-17h30 | DAT | Lâm Thị Thùy Dung | 27/02/1996 | BK100 STĐ | 0397339159 | Hẹn 85 | 423km-4h21-2h đêm')).toMatchObject({ kind: 'DAT', dob: '1996-02-27', note: 'Hẹn 85 | 423km-4h21-2h đêm' });
  });
  it('dòng không giờ và không loại vẫn nhận (giờ/loại để trống); chữ tự do, thiếu cột, ngày sinh sai, tên là số thì KHÔNG nhận', () => {
    expect(parseStudentLine('- | - | Cao Thị Trúc Giang | 17/03/1993 | BK44 BXT | 0968900095 | - | 776,105km -18h59- 2h đêm')).toMatchObject({ from: null, to: null, kind: '-', name: 'Cao Thị Trúc Giang', dob: '1993-03-17' });
    for (const t of ['', 'CẢM ỨNG SA HÌNH C1 TÂY ĐÔ THI TN', 'GHÉP DAT CT', '7h30-11h | KDC | A | 19/04/2008', '7h30-11h | KDC | Nguyễn Văn A | 32/13/2008 | B | 0912 | - | -', '7h30-11h | KDC | 0912345678 | 19/04/2008 | B | 0912 | - | -', '7h30-11h | DAT | A | - | B | 0912 | - | -']) expect(parseStudentLine(t)).toBeNull();
  });
  it('khóa số điện thoại (9 số cuối) và biển số (chỉ chữ + số)', () => {
    expect(phoneKey('0912 345 678')).toBe('912345678'); expect(phoneKey('+84 912 345 678')).toBe('912345678'); expect(phoneKey('09123')).toBe(''); expect(phoneKey('-')).toBe('');
    expect(plateKey('65A-417.37')).toBe('65A41737'); expect(plateKey('65a 417 37')).toBe('65A41737');
  });
  it('loại buổi theo chữ trên dòng: DAT/sân thô/sa hình/thi thử nhận; KDC = sân thô tập tại KDC; chữ lạ khác là địa điểm (loại do người duyệt chọn); cảm ứng, thi, lý thuyết chưa nhận', () => {
    expect(categoryOfKind('DAT')).toMatchObject({ category: 'duong_truong', supported: true }); expect(categoryOfKind('Đường trường')).toMatchObject({ category: 'duong_truong' }); expect(categoryOfKind('Sân thô')).toMatchObject({ category: 'san_tho' });
    expect(categoryOfKind('Sa hình')).toMatchObject({ category: 'sa_hinh' }); expect(categoryOfKind('thi thử')).toMatchObject({ category: 'thi_thu' });
    expect(categoryOfKind('KDC')).toEqual({ category: 'san_tho', supported: true, label: 'Sân thô (tại KDC)', location: 'KDC' }); expect(categoryOfKind('kdc')).toMatchObject({ category: 'san_tho', location: 'KDC' }); expect(categoryOfKind('Bãi tập số 2')).toEqual({ category: null, supported: true, label: '', location: 'Bãi tập số 2' }); expect(categoryOfKind('-')).toEqual({ category: null, supported: true, label: '', location: '' }); expect(categoryOfKind('DAT').location).toBe('');   // KDC là ĐỊA ĐIỂM: không có loại, chữ được giữ làm địa điểm
    for (const k of ['Cảm ứng', 'Cảm ứng sa hình', 'CẢM ỨNG ĐƯỜNG TRƯỜNG', 'Thi', 'Lý thuyết']) expect(categoryOfKind(k)).toMatchObject({ category: null, supported: false });
  });
  it('khớp học viên CHẶT: họ tên + ngày sinh; lệch ngày sinh thì phải cùng SĐT; trùng nhiều người thì không đoán; không khớp thì none (không bao giờ tạo học viên)', () => {
    const S = [{ id: 1, name: 'Nguyễn Văn An', dob: '2000-01-01', phone: '0911111111' }, { id: 2, name: 'Nguyễn Văn An', dob: '2001-02-02', phone: '0922222222' }, { id: 3, name: 'Trần Thị Bé', dob: '1999-05-05', phone: '0933333333' }, { id: 4, name: 'Trần Thị Bé', dob: '1999-05-05', phone: '0944444444' }];
    const L = (name: string, dob: string, phone = '') => ({ name, dob, phone });
    expect(matchStudent(L('nguyen van an', '2000-01-01'), S)).toEqual({ kind: 'one', id: 1 }); expect(matchStudent(L('NGUYỄN VĂN AN', '2001-02-02'), S)).toEqual({ kind: 'one', id: 2 });
    expect(matchStudent(L('Nguyễn Văn An', '1990-09-09', '0922 222 222'), S)).toEqual({ kind: 'one', id: 2 });   // ngày sinh gõ sai nhưng cùng SĐT
    expect(matchStudent(L('Nguyễn Văn An', '1990-09-09', '0900000000'), S)).toEqual({ kind: 'none' });          // cùng tên, khác ngày sinh, khác SĐT: là người khác
    expect(matchStudent(L('Trần Thị Bé', '1999-05-05'), S)).toEqual({ kind: 'many', ids: [3, 4] }); expect(matchStudent(L('Trần Thị Bé', '1999-05-05', '0944444444'), S)).toEqual({ kind: 'one', id: 4 });
    expect(matchStudent(L('Người Lạ', '2000-01-01', '0911111111'), S)).toEqual({ kind: 'none' });                // khác tên: không khớp dù trùng SĐT
  });
});
