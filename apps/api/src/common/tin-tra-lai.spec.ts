import { boQuaText, soKhongZalo } from './n8n-jobs';
import { tinDoiHuy, tinTraLai } from './tin-tra-lai';

describe('tin n8n không gửi được', () => {
  it('soạn đủ chi tiết cho lịch thi, chuyến rước, mời sân thô; loại xử lý riêng thì null', () => {
    const t = tinTraLai('bao_lich_thi', { ngay: '2027-01-20', gio: '07:00', dia_diem: 'Sân A', diem_don: 'Văn phòng', giay_to_mang_theo: ['CCCD'] })!;
    expect(t.title).toBe('Lịch thi 20/01/2027'); for (const x of ['20/01/2027', '07:00', 'Sân A', 'Văn phòng', 'CCCD']) expect(t.message).toContain(x);
    expect(tinTraLai('moi_san_tho', { link: 'https://x/y' })!.message).toContain('https://x/y'); expect(tinTraLai('moi_san_tho')!.message).not.toContain('undefined');
    const r = tinTraLai('ghep_ruoc', { hanh_dong: 'da_sua', buoi_hoc: { ngay: '2027-01-10', bat_dau: '07:30' }, gio_don: '06:00', diem_don: { ten: 'Cầu X', dia_chi: 'Sóc Trăng' } })!;
    expect(r.title).toBe('Đổi chuyến rước 10/01/2027'); for (const x of ['06:00', 'Cầu X', 'Sóc Trăng']) expect(r.message).toContain(x);
    expect(tinTraLai('thong_bao')).toBeNull(); expect(tinTraLai('nhan_bang')!.message).not.toMatch(/undefined|\s$/);
  });
  it('đổi lịch lý thuyết liệt kê các buổi mới; đổi thông tin nhưng giữ giờ thì nói rõ', () => {
    const b = { ten_loai: 'Lý thuyết online', ngay: '2027-01-07', bat_dau: '19:00', ket_thuc: '21:00' };
    expect(tinDoiHuy({ su_kien: 'doi', buoi_moi: b, buoi_cu: b, buoi_moi_ds: [b, { ...b, ngay: '2027-01-14' }], link_hoc: 'https://z' })!.message.split('\n')).toHaveLength(4);
    expect(tinDoiHuy({ su_kien: 'doi', buoi_moi: { ...b, diem_den: 'Trà Vinh' }, buoi_cu: b })!.message).toMatch(/giờ học giữ nguyên[\s\S]*Trà Vinh/);
    expect(tinDoiHuy({ su_kien: 'dang_ky', buoi_moi: b })).toBeNull();
  });
  it('lý do bỏ qua', () => {
    expect(boQuaText('zbs_loi: -118 Zalo account not existed')).toBe('Số không dùng Zalo'); expect(boQuaText('zbs_loi: -124 token')).toBe('Gửi ZBS lỗi: -124 token'); expect(boQuaText('khong_co_sdt')).toBe('Thiếu số điện thoại');
    expect(soKhongZalo('-1180')).toBe(false);
  });
});
