import { datesIn, parseCccd, parseGplx } from './doc-scan';

describe('đọc CCCD', () => {
  it('mặt trước: số, họ tên, ngày sinh, giới tính, địa chỉ', () => {
    const f = parseCccd(`CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM
Độc lập - Tự do - Hạnh phúc
CĂN CƯỚC CÔNG DÂN
Số / No.: 092 200 012 345
Họ và tên / Full name:
NGUYỄN VĂN MINH
Ngày sinh / Date of birth: 15/05/2000
Giới tính / Sex: Nam   Quốc tịch / Nationality: Việt Nam
Quê quán / Place of origin:
Thới An Đông, Bình Thủy, Cần Thơ
Nơi thường trú / Place of residence:
12 Lê Lợi, Phường An Hòa, Quận Ninh Kiều, Cần Thơ`);
    expect(f).toMatchObject({ so: '092200012345', ho_ten: 'Nguyễn Văn Minh', ngay_sinh: '2000-05-15', gioi_tinh: 'Nam' });
    expect(f.dia_chi).toContain('12 Lê Lợi');
    expect(f.que_quan).toContain('Thới An Đông');
  });
  it('mặt sau: ngày cấp, nơi cấp; chữ OCR sai dấu vẫn nhận', () => {
    const f = parseCccd(`Ngay, thang, nam / Date, month, year: 12/08/2021
CUC TRUONG CUC CANH SAT QUAN LY HANH CHINH VE TRAT TU XA HOI
IDVNM0002012345<<0`);
    expect(f.ngay_cap).toBe('2021-08-12');
    expect(f.noi_cap).toContain('trật tự xã hội');
  });
  it('không đọc được thì bỏ trống, không bịa', () => {
    expect(parseCccd('mờ mờ 12 34')).toEqual({});
    expect(datesIn('31/02/2020 và 15-5-2001')).toEqual(['2001-05-15']);
  });
});

describe('đọc GPLX', () => {
  it('số, họ tên, ngày sinh, nơi cư trú, ngày cấp, hạng, hạn', () => {
    const f = parseGplx(`GIẤY PHÉP LÁI XE / DRIVER'S LICENSE
No: 790123456789
1. Họ tên / Name: TRẦN THỊ LAN
2. Sinh ngày / Date of birth: 20/03/1995
4. Nơi cư trú / Address: Ấp 2, Xã Long Hòa, Huyện Cần Đước, Long An
Hạng / Class: B2   Có giá trị đến / Expires: 15/06/2033
Ngày cấp / Date of issue: 15/06/2023
Sở GTVT Long An`);
    expect(f).toMatchObject({ so: '790123456789', ho_ten: 'Trần Thị Lan', ngay_sinh: '1995-03-20', ngay_cap: '2023-06-15', het_han: '2033-06-15', hang: 'B2' });
    expect(f.dia_chi).toContain('Long Hòa');
    expect(f.noi_cap).toContain('Sở GTVT');
  });
});
