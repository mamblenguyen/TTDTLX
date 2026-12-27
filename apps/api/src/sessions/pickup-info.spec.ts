import { legTimes, parsePickupCode, pickupCode, pickupLine, pickupRuocOut, withLessonEnd } from './pickup-info';

describe('phần ruoc gửi n8n (W1 / API 1 / tóm tắt)', () => {
  const base = { id: 18, studentId: 1, kind: 'san_tho' as const, sourceId: 2, chieu: 'di' as const, maMoi: true, ngayHoc: '2026-12-31', ngayDon: '2026-12-31', gioDon: '08:30', gioVe: '11:40', gioTra: '', diaChi: 'Ấp 1', tinh: 'Trà Vinh', giaoVien: 'Thầy A', sdtGiaoVien: '09', xe: '65A-1', datSessionId: 5 };
  it('chặng đi, cùng ngày học: chieu=di, don_truoc_ngay=false, gio_tra=null, không có ve_sau_ngay', () => {
    const o = pickupRuocOut(base);
    expect(o).toMatchObject({ kieu: 'xep_ruoc_tinh', chieu: 'di', don_truoc_ngay: false, gio_tra: null, gio_ve: '11:40', ngay_don: '2026-12-31' });
    expect('ve_sau_ngay' in o).toBe(false);
  });
  it('đón trước ngày học: don_truoc_ngay=true', () => {
    expect(pickupRuocOut({ ...base, ngayDon: '2026-12-30' }).don_truoc_ngay).toBe(true);
  });
  it('chặng về: chieu=ve, gio_tra có, gio_ve null, ve_sau_ngay theo ngày', () => {
    const ve = { ...base, chieu: 've' as const, gioDon: '18:40', gioVe: '', gioTra: '20:20' };
    expect(pickupRuocOut(ve)).toMatchObject({ chieu: 've', gio_don: '18:40', gio_tra: '20:20', gio_ve: null, don_truoc_ngay: false, ve_sau_ngay: false });
    expect(pickupRuocOut({ ...ve, ngayDon: '2027-01-01' }).ve_sau_ngay).toBe(true);
    expect(pickupLine(ve)).toContain('Chở về');
  });
  it('mã XR đọc lại được', () => {
    expect(pickupCode(18)).toBe('XR-000018');
    expect(parsePickupCode('XR-000018')).toBe(18);
    expect(parsePickupCode('xr000018')).toBe(18);
    expect(parsePickupCode('GR-000018')).toBe(0);
  });
  it('giờ từng chặng của buổi DAT: đi trước, về sau', () => {
    // buổi 07:30–11:00, ghép về Trà Vinh (+200) rồi đi Trà Vinh (+200): đường thời gian 11:00 → đi về 14:20 → chở về xuất phát 14:20, tới 16:00
    const t = legTimes({ endTime: '17:40', pickups: [{ id: 2, chieu: 've', extraMinutes: 200, student: { province: 'Trà Vinh' } }, { id: 3, chieu: 'di', extraMinutes: 200, student: { province: 'Trà Vinh' } }] });
    expect(t.get(3)).toEqual({ gioDon: '12:40', gioVe: '14:20', gioTra: '' });
    expect(t.get(2)).toEqual({ gioDon: '14:20', gioVe: '', gioTra: '16:00' });
  });
  it('giờ học thật: ket_thuc là giờ học, thêm ket_thuc_thay + phut_ruoc', () => {
    expect(withLessonEnd({ ket_thuc: '14:20', x: 1 }, { ket_thuc: '11:00', ket_thuc_thay: '14:20', phut_ruoc: 200 })).toEqual({ ket_thuc: '11:00', x: 1, ket_thuc_thay: '14:20', phut_ruoc: 200 });
    expect(withLessonEnd({ ket_thuc: '11:00' }, undefined)).toEqual({ ket_thuc: '11:00' });
  });
});
