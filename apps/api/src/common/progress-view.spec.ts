import { findItem, itemPercent, itemStatus, itemText, mandatoryCount } from './progress-view';
import { overallPercent } from './progress';

const row = (o: any = {}) => ({ id: 'x', ten: 'Sa hình', loai: 'sa_hinh', so_luong: 10, don_vi: 'buoi' as const, bat_buoc: true, ...o });
const item = (o: any = {}, v: any = {}) => ({ row: row(o), value: 4, hours: 3, tracked: true, ok: false, ...v });

describe('tiến độ hiển thị (training-flow.php)', () => {
  it('phần trăm: lấy giá trị nhỏ nhất của số lượng và giờ kèm, tối đa 100', () => {
    expect(itemPercent(item())).toBe(40);
    expect(itemPercent(item({ gio_kem: 10 }))).toBe(30);
    expect(itemPercent(item({}, { value: 20 }))).toBe(100);
    expect(itemPercent(item({ so_luong: 0 }, { ok: true }))).toBe(100);
    expect(itemPercent(item({ so_luong: 0 }))).toBe(0);
  });
  it('chữ "đã học / yêu cầu"', () => {
    expect(itemText(item())).toBe('4/10 buổi'); expect(itemText(item({ gio_kem: 5.5, don_vi: 'km' }, { value: 1234.5 }))).toBe('1.234,5/10 km · 3/5,5 giờ');
  });
  it('trạng thái mục', () => {
    expect([itemStatus(item({}, { ok: true })), itemStatus(item()), itemStatus(item({ bat_buoc: false })), itemStatus(item({}, { tracked: false }))]).toEqual([['green', 'Đủ'], ['red', 'Chưa đủ'], ['gray', 'Không bắt buộc'], ['gray', 'Ngoài lịch']]);
  });
  it('đếm mục bắt buộc và tổng tiến độ khớp itemPercent', () => {
    const items = [item({}, { ok: true, value: 10 }), item({ loai: 'duong_truong' }), item({ bat_buoc: false, loai: 'khac' })];
    expect(mandatoryCount(items)).toEqual({ need: 2, done: 1 }); expect(findItem(items, 'duong_truong')?.row.loai).toBe('duong_truong'); expect(findItem(items, 'zzz')).toBeNull();
    expect(overallPercent(items)).toBe(Math.round((itemPercent(items[0]) + itemPercent(items[1])) / 2));
  });
});
