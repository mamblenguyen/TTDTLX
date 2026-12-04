import { hasSanThoProgram, sanThoRow, withSanTho, withoutAutoSanTho } from './san-tho-row.service';

describe('thêm mục sân thô vào chương trình cũ', () => {
  it('thêm đúng một dòng sân thô tự chọn 4–6 buổi, đặt trước sa hình, giữ nguyên các dòng khác', () => {
    const rows = [{ loai: 'ly_thuyet' }, { loai: 'sa_hinh' }, { loai: 'duong_truong' }];
    const r = withSanTho(rows);
    expect(r.added).toBe(true); expect(r.rows.map((x) => x.loai)).toEqual(['ly_thuyet', 'san_tho', 'sa_hinh', 'duong_truong']);
    expect(r.rows[1]).toMatchObject({ loai: 'san_tho', so_luong: 4, toi_da: 6, bat_buoc: false, don_vi: 'buoi' });
    expect(rows).toHaveLength(3);   // không sửa mảng gốc
  });
  it('đã có sân thô thì không thêm lần nữa (chạy lại an toàn)', () => {
    const rows = [{ loai: 'san_tho' }, { loai: 'sa_hinh' }];
    const r = withSanTho(rows); expect(r.added).toBe(false); expect(r.rows).toBe(rows);
  });
  it('không có sa hình thì thêm cuối danh sách', () => { expect(withSanTho([{ loai: 'ly_thuyet' }]).rows.map((x) => x.loai)).toEqual(['ly_thuyet', 'san_tho']); });
  it('dòng mới là tự chọn nên không tính vào điều kiện bắt buộc', () => { expect(sanThoRow().bat_buoc).toBe(false); });
  it('chỉ B, B1, C1 có sân thô; A1/A và hạng nâng thì không', () => {
    for (const h of ['B', 'b1', 'C1']) expect(hasSanThoProgram(h)).toBe(true);
    for (const h of ['A1', 'A', 'C', 'D2', 'D', 'CE', '']) expect(hasSanThoProgram(h)).toBe(false);
  });
  it('gỡ đúng dòng sân thô tự thêm, giữ dòng khác (kể cả sân thô do quản trị tự đặt tên)', () => {
    const r = withoutAutoSanTho([{ loai: 'ly_thuyet' }, sanThoRow() as any, { loai: 'san_tho', ten: 'Sân riêng', bat_buoc: false }]);
    expect(r.removed).toBe(true); expect(r.rows.map((x) => x.ten ?? x.loai)).toEqual(['ly_thuyet', 'Sân riêng']);
  });
});
