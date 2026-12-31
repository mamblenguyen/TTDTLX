import { coMoc, khoaErrors, khoaTinNhan, normalizeKhoa, thangThi } from './khoa-info';
import { TinKhoaIn, trangThaiTinKhoa } from './khoa-tin';
import { tinTraLai } from './tin-tra-lai';

const x = (o: Partial<TinKhoaIn>) => trangThaiTinKhoa({ dot: 1, chan: '', job: null, gui: '', the: '', loaiBat: true, ...o });
const job = (ok: boolean, channel: string, error = '') => ({ ok, channel, error });

describe('ngày thi của khóa', () => {
  const k = normalizeKhoa({ ltOnline: '2026-12-30', datTu: '2027-01-05', thiThang: '2027-01', thiTn: '2027-01-20', thiSh: '2027-01-31' });
  it('có ngày cụ thể thì tin ghi ngày, không ghi tháng', () => {
    const t = khoaTinNhan({ hoTen: 'An', tenKhoa: 'CEK216', khoa: k, truong: 'Tây Đô', link: 'https://x', cccd: '079123456789', matKhau: '' });
    expect(t).toContain('thi tốt nghiệp ngày 20/01/2027'); expect(t).toContain('thi sát hạch ngày 31/01/2027'); expect(t).not.toContain('tháng 1/2027');
  });
  it('tháng thi suy ra từ ngày sát hạch khi không nhập tháng', () => { expect(thangThi({ ...k, thiThang: '' })).toBe('2027-01'); expect(coMoc(normalizeKhoa({ thiSh: '2027-01-31' }))).toBe(true); expect(coMoc(normalizeKhoa({}))).toBe(false); });
  it('ngày ngược thứ tự thì báo lỗi', () => {
    expect(khoaErrors(k, [])).toEqual([]);
    expect(khoaErrors({ ...k, thiSh: '2027-01-10' }, [])).toHaveLength(1);
    expect(khoaErrors({ ...k, thiTn: '2027-01-02' }, [])).toHaveLength(1);
    expect(khoaErrors({ thiTn: '20/01/2027' }, [])).toEqual(['Ngày thi tốt nghiệp không hợp lệ.']);
  });
});

describe('tình trạng tin khai giảng của từng học viên', () => {
  it.each([
    [{ dot: 0 }, 'chua_gui'], [{}, 'cho_gui'], [{ gui: 'da_gui' }, 'dang_gui'], [{ gui: 'api1' }, 'cho_gui'],
    [{ job: job(true, 'zbs') }, 'da_nhan'], [{ job: job(true, 'gui_tay') }, 'da_bao_tay'], [{ job: job(true, 'gui_tay'), the: 'pending' }, 'can_bao_tay'], [{ job: job(false, 'bo_qua', 'khong_co_sdt'), the: 'done' }, 'da_bao_tay'],
    [{ job: job(false, 'bo_qua', 'khong_quan_tam_oa'), gui: 'xong' }, 'loi'], [{ chan: 'Hạng A' }, 'khong_gui'], [{ chan: 'Đang tạm dừng tin', job: job(true, 'oa') }, 'da_nhan'],
  ] as [Partial<TinKhoaIn>, string][])('%j -> %s', (o, tt) => expect(x(o).tt).toBe(tt));
  it('chữ cho nhân viên không dùng từ kỹ thuật', () => { expect(x({ job: job(false, 'bo_qua', 'khong_quan_tam_oa') }).nhan).toBe('Chưa gửi được: Chưa quan tâm Zalo của trung tâm'); expect(x({ loaiBat: false }).nhan).toContain('đang tắt'); });
});

it('tin khai giảng chuyển sang báo tay thì có đủ nội dung tin', () => {
  expect(tinTraLai('thong_bao_khoa', { du_lieu: { tin_nhan: 'Lịch khóa CEK216' } })?.message).toBe('Lịch khóa CEK216');
  expect(tinTraLai('thong_bao_khoa', {})?.message).toContain('nhắn lại');
});
