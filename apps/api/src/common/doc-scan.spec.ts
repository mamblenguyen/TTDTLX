import { cccdFromNumber, datesIn, parseCccd, parseCccdQr, parseGplx, vetOcrCccd } from './doc-scan';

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

describe('mã QR CCCD và lọc kết quả đọc chữ', () => {
  const QR = '042083009480|241123456|Nguyễn Văn An|01021983|Nam|Thôn 3, Xã Đức Thọ, Huyện Đức Thọ, Hà Tĩnh|25032021';
  it('QR hợp lệ: đủ số, họ tên, ngày sinh, giới tính, địa chỉ, ngày cấp', () => {
    expect(parseCccdQr(QR)).toEqual({ so: '042083009480', ho_ten: 'Nguyễn Văn An', ngay_sinh: '1983-02-01', gioi_tinh: 'Nam', dia_chi: 'Thôn 3, Xã Đức Thọ, Huyện Đức Thọ, Hà Tĩnh', ngay_cap: '2021-03-25' });
  });
  it('QR sai (không phải CCCD, số sai, thiếu trường) thì bỏ qua', () => {
    expect(parseCccdQr('https://example.com')).toBeNull();
    expect(parseCccdQr('999083009480|x|Nguyễn Văn An|01021983|Nam|Hà Tĩnh|25032021')).toBeNull();   // mã tỉnh 999 không có
    expect(parseCccdQr('042083009480|x|An|01021983|Nam|Hà Tĩnh|25032021')).toBeNull();               // tên một chữ
  });
  it('số CCCD cho biết giới tính và năm sinh', () => {
    expect(cccdFromNumber('042083009480')).toEqual({ gioi_tinh: 'Nam', namSinh: 1983 });
    expect(cccdFromNumber('079301012345')).toEqual({ gioi_tinh: 'Nữ', namSinh: 2001 });
    expect(cccdFromNumber('042083009')).toBeNull();
  });
  it('đọc chữ kém: bỏ tên rác như "Ác Pt", chỉ giữ số CCCD hợp lệ', () => {
    expect(vetOcrCccd({ so: '042083009480', ho_ten: 'Ác Pt', ngay_sinh: '1990-01-01' }, 40)).toEqual({ so: '042083009480', gioi_tinh: 'Nam' });
    expect(vetOcrCccd({ so: '042083009480', ho_ten: 'Ác Pt' }, 90).ho_ten).toBeUndefined();          // tên quá ngắn dù ảnh rõ
    expect(vetOcrCccd({ so: '042083009480', ho_ten: 'Nguyễn Văn An', ngay_sinh: '1990-01-01' }, 90)).toMatchObject({ ho_ten: 'Nguyễn Văn An' });
    expect(vetOcrCccd({ so: '042083009480', ngay_sinh: '1990-01-01' }, 90).ngay_sinh).toBeUndefined(); // năm sinh không khớp số CCCD
  });
  it('ảnh đọc kém (nền họa tiết, nhãn hỏng): vẫn lấy được số, ngày sinh khớp số và họ tên in hoa', () => {
    const f = parseCccd(`CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM
CĂN CƯỚC CÔNG DÂN
Sô/No.: 091208013651
Ho va tén
TRẦN ĐỨC HUY
Ngày sinh 14/11/2008
Giới tính: Nam`);
    expect(f).toMatchObject({ so: '091208013651', ho_ten: 'Trần Đức Huy', ngay_sinh: '2008-11-14' });
    expect(parseCccd(`Họ và tên
TRẤN ĐỨC HUY
091208013651`).ho_ten).toBe('Trần Đức Huy');   // họ bị đọc sai dấu được chuẩn hóa
    expect(vetOcrCccd(f, 50)).toMatchObject({ so: '091208013651', ngay_sinh: '2008-11-14', ho_ten: 'Trần Đức Huy' });
    expect(vetOcrCccd(f, 30)).toEqual({ so: '091208013651', gioi_tinh: 'Nam', ngay_sinh: '2008-11-14' });   // quá kém: chỉ giữ phần đã kiểm chéo
  });
});
