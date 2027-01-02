import { cleanRow, getRows, presetRows, rowsFromForm } from './curriculum';

describe('curriculum (curriculum.php)', () => {
  it('cleanRow: chuẩn hóa, giới hạn, hạng hợp lệ', () => {
    expect(cleanRow({ ten: '  ' })).toBeNull(); expect(cleanRow('x')).toBeNull(); expect(cleanRow([])).toBeNull();
    const r = cleanRow({ id: 'AB-1!', ten: '<b>Sa hình</b>', loai: 'lạ', so_luong: '4,5', toi_da: '3', don_vi: 'tuần', gio_kem: '-2', ap_dung_tu: 'b; c1 zz', bat_buoc: '1', ghi_chu: ' x ' })!;
    expect(r).toMatchObject({ id: '1', ten: 'Sa hình', loai: 'khac', so_luong: 4.5, toi_da: 0, don_vi: 'buoi', gio_kem: 0, ap_dung_tu: ['B', 'C1'], bat_buoc: true, ghi_chu: 'x' });
    expect(cleanRow({ ten: 'a', so_luong: 4, toi_da: 6 })!.toi_da).toBe(6);
    expect(cleanRow({ ten: 'a', so_luong: 'abc' })!.so_luong).toBe(0); expect(cleanRow({ ten: 'a', so_luong: 100001 })!.so_luong).toBe(0);
    expect(cleanRow({ ten: 'a' })!.id).toMatch(/^nd_[a-z0-9]+$/); expect(cleanRow({ ten: 'a', bat_buoc: false })!.bat_buoc).toBe(false);
  });
  it('getRows bỏ dòng không hợp lệ; rowsFromForm nhận cả đối tượng và giới hạn 100', () => {
    expect(getRows([{ ten: 'a' }, null, { ten: '' }])).toHaveLength(1); expect(getRows('x')).toEqual([]);
    expect(rowsFromForm({ 0: { ten: 'a' }, 1: { ten: 'b' } }).map((r) => r.ten)).toEqual(['a', 'b']);
    expect(rowsFromForm(Array.from({ length: 150 }, (_, i) => ({ ten: 'n' + i })))).toHaveLength(100);
  });
  it('mẫu theo hạng đúng số liệu của trung tâm', () => {
    const km = (rows: any[]) => rows.find((x) => x.loai === 'duong_truong');
    expect(presetRows('A1', '').map((r) => r.loai)).toEqual(['ly_thuyet', 'thi_thu', 'thi']);
    expect(km(presetRows('B', 'Hạng B số sàn'))).toMatchObject({ so_luong: 810, gio_kem: 20 });
    expect(km(presetRows('B', 'Hạng B số tự động'))).toMatchObject({ so_luong: 710, gio_kem: 12 });
    expect(km(presetRows('B1', ''))).toMatchObject({ so_luong: 710 }); expect(km(presetRows('C1', ''))).toMatchObject({ so_luong: 825, gio_kem: 24 });
    const d2 = presetRows('d2', '').filter((r) => r.loai === 'duong_truong'); expect(d2.map((r) => [r.so_luong, r.ap_dung_tu])).toEqual([[328, ['B']], [210, ['C1']], [210, ['C']]]);
    expect(presetRows('D', '').some((r) => r.loai === 'xe_tai')).toBe(true); expect(presetRows('XX', '').find((r) => r.loai === 'duong_truong')).toMatchObject({ so_luong: 0 });
    expect(presetRows('B', '').filter((r) => r.loai !== 'sa_hinh').every((r) => r.bat_buoc)).toBe(true); expect(presetRows('B', '').find((r) => r.loai === 'sa_hinh')!.bat_buoc).toBe(false);
    expect(presetRows('B', '').find((r) => r.loai === 'san_tho')).toMatchObject({ so_luong: 4, toi_da: 6, bat_buoc: true });   // sân thô: 4 buổi bắt buộc, tối đa 6
  });
});
