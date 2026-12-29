import { normalizeGhepRuoc } from './ghep-ruoc';
import { TINH_KHAC, diemDenCua, docTinhNoiO, goiYTinh, noiOCua, normalizeTuKhoa, viTriDonText } from './noi-o';

const cfg = normalizeGhepRuoc({ tinhDiemDen: ['Cần Thơ', 'Đồng Tháp', 'Tiền Giang', 'An Giang', 'Vĩnh Long', 'Kiên Giang'] });
describe('Tỉnh nơi ở và điểm đến buổi DAT', () => {
  it('gợi ý từ địa chỉ theo bảng từ khóa; ngoài vùng → Tỉnh khác; không nhận ra → rỗng', () => {
    expect(goiYTinh('Ấp 3, Tân Phong, Cai Lậy, Tiền Giang', cfg)).toBe('Tiền Giang');
    expect(goiYTinh('12 Nguyễn Huệ, P1, TP Cao Lãnh', cfg)).toBe('Đồng Tháp');
    expect(goiYTinh('ninh kieu, can tho', cfg)).toBe('Cần Thơ');
    expect(goiYTinh('Quận 1, TP HCM', cfg)).toBe(TINH_KHAC);
    expect(goiYTinh('Ấp Tân Lập', cfg)).toBe(''); expect(goiYTinh(null, cfg)).toBe('');
  });
  it('danh sách không có Tiền Giang (theo tỉnh mới) thì gợi ý tỉnh đã sáp nhập; sửa bảng từ khóa thì theo bảng', () => {
    const moi = normalizeGhepRuoc({ tinhDiemDen: ['Cần Thơ', 'Đồng Tháp', 'Vĩnh Long'] });
    expect(goiYTinh('Tân Phong, Cai Lậy, Tiền Giang', moi)).toBe('Đồng Tháp');
    const sua = normalizeGhepRuoc({ tinhDiemDen: ['Cần Thơ', 'Đồng Tháp', 'Tiền Giang'], tuKhoaTinh: 'Cai Lậy = Đồng Tháp\nTiền Giang = Đồng Tháp' });
    expect(goiYTinh('Tân Phong, Cai Lậy, Tiền Giang', sua)).toBe('Đồng Tháp');
    expect(normalizeTuKhoa('a = b\nhỏng\n = x\nA = c')).toEqual([{ tu: 'a', tinh: 'b' }]);
  });
  it('đã xác nhận thì dùng tỉnh xác nhận, không thì tạm dùng gợi ý', () => {
    expect(noiOCua({ address: 'Cao Lãnh' }, cfg)).toEqual({ tinh: 'Đồng Tháp', daXacNhan: false, goiY: 'Đồng Tháp' });
    expect(noiOCua({ address: 'Cao Lãnh', homeProvince: 'An Giang' }, cfg)).toMatchObject({ tinh: 'An Giang', daXacNhan: true });
    expect(docTinhNoiO('dong thap', cfg)).toBe('Đồng Tháp'); expect(docTinhNoiO('Mặt Trăng', cfg)).toBeNull(); expect(docTinhNoiO('', cfg)).toBe('');
  });
  it('điểm đến: Cần Thơ có rước → tỉnh nơi ở; không rước, chưa biết → mặc định; tỉnh khác → cần nhân viên chọn; văn phòng tỉnh → tỉnh văn phòng', () => {
    expect(diemDenCua({ homeProvince: 'Đồng Tháp' }, cfg)).toEqual({ den: 'Đồng Tháp', canChon: false });
    expect(diemDenCua({ homeProvince: 'Cần Thơ' }, cfg)).toEqual({ den: null, canChon: false });
    expect(diemDenCua({ homeProvince: 'Đồng Tháp', data: { ruoc: 'khong' } }, cfg)).toEqual({ den: null, canChon: false });
    expect(diemDenCua({}, cfg)).toEqual({ den: null, canChon: false });
    expect(diemDenCua({ homeProvince: TINH_KHAC }, cfg)).toEqual({ den: null, canChon: true });
    expect(diemDenCua({ homeProvince: 'Đồng Tháp', province: 'An Giang' }, cfg)).toEqual({ den: 'An Giang', canChon: false });
  });
  it('vị trí đón: chữ học viên báo, hoặc link bản đồ khi chỉ có tọa độ', () => {
    expect(viTriDonText({ pickupSpot: ' chợ  Cai Lậy ' })).toBe('chợ Cai Lậy'); expect(viTriDonText({})).toBe('');
    expect(viTriDonText({ pickupSpot: '', pickupLat: 10.4, pickupLng: 106.1 })).toContain('q=10.4,106.1');
  });
});
