import { pickupRuocOut } from './pickup-info';

describe('phần ruoc gửi n8n (W1 / API 1 / tóm tắt)', () => {
  const base = { id: 18, studentId: 1, kind: 'san_tho' as const, sourceId: 2, ngayHoc: '2026-12-31', ngayDon: '2026-12-31', gioDon: '08:30', gioVe: '11:40', diaChi: 'Ấp 1', tinh: 'Trà Vinh', giaoVien: 'Thầy A', sdtGiaoVien: '09', xe: '65A-1', datSessionId: 5 };
  it('chặng đi, cùng ngày học: chieu=di, don_truoc_ngay=false, gio_tra=null', () => {
    expect(pickupRuocOut(base)).toMatchObject({ kieu: 'xep_ruoc_tinh', chieu: 'di', don_truoc_ngay: false, gio_tra: null, ngay_don: '2026-12-31' });
  });
  it('đón trước ngày học: don_truoc_ngay=true', () => {
    expect(pickupRuocOut({ ...base, ngayDon: '2026-12-30' }).don_truoc_ngay).toBe(true);
  });
});
