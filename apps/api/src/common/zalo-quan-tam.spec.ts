import { denLucHoiTreoGio, N8N_RULES, ngayHopLe, normalizeN8nRules } from './n8n-jobs';
import { duocGuiZalo, laHangA } from './pham-vi-gui';
import { gioVN, zaloBaoQuanTam, zaloOaCua } from './zalo-quan-tam';

const D = (s: string) => new Date(s);
describe('Quan tâm Zalo OA', () => {
  const t1 = D('2026-12-30T03:52:00Z'), t2 = D('2026-12-30T05:00:00Z'), t3 = D('2026-12-31T05:00:00Z');
  it('giữ ngày quan tâm đầu tiên, ngày bỏ gần nhất; báo lặp không dời giờ và không tính là đổi', () => {
    const a = zaloBaoQuanTam(null, true, t1); expect(a).toEqual({ doi: true, data: { following: true, followedAt: t1, unfollowedAt: null, followUpdatedAt: t1 } });
    const lap = zaloBaoQuanTam(a.data, true, t2); expect(lap).toMatchObject({ doi: false, data: { followedAt: t1, followUpdatedAt: t2 } });
    const bo = zaloBaoQuanTam(lap.data, false, t2); expect(bo).toMatchObject({ doi: true, data: { following: false, followedAt: t1, unfollowedAt: t2 } });
    expect(zaloBaoQuanTam(bo.data, false, t3)).toMatchObject({ doi: false, data: { unfollowedAt: t2, followUpdatedAt: t3 } });
    expect(zaloBaoQuanTam(bo.data, true, t3)).toMatchObject({ doi: true, data: { following: true, followedAt: t1, unfollowedAt: t2 } });
  });
  it('liên kết có từ trước (chưa có giờ): lần báo đầu ghi giờ và tính là đổi', () => {
    expect(zaloBaoQuanTam({ following: true, followedAt: null, unfollowedAt: null, followUpdatedAt: null }, true, t1)).toMatchObject({ doi: true, data: { followedAt: t1 } });
  });
  it('nhiều Zalo trên một hồ sơ: đang quan tâm ở một Zalo là đã quan tâm; không có Zalo là chưa', () => {
    const c = (id: number, following: boolean, f: Date | null) => ({ id, userId: `z${id}`, following, followedAt: f, unfollowedAt: null, followUpdatedAt: f });
    expect(zaloOaCua([c(1, true, t1), c(2, false, t3)])).toMatchObject({ trang_thai: 'quan_tam', zalo_id: 'z1' });
    expect(zaloOaCua([c(1, false, t1), c(2, false, t3)])).toMatchObject({ trang_thai: 'bo', zalo_id: 'z2' });
    expect(zaloOaCua([])).toMatchObject({ trang_thai: 'chua', zalo_id: '', quan_tam_oa: null });
    expect(gioVN(D('2026-12-30T18:05:00Z'))).toBe('01:05 31/12/2026');
  });
});

describe('Phạm vi gửi Zalo', () => {
  const st = (o: any = {}) => ({ id: 169, licenseClass: 'B', createdAt: D('2026-11-30T17:00:00Z'), ...o });   // 00:00 01/12 giờ Việt Nam
  const env = (enabled: boolean, hoSo = '') => ({ enabled, hoSo }) as any;
  it('A, A1 không bao giờ; môi trường thử theo danh sách; tắt thì theo ngày nhập (giờ Việt Nam)', () => {
    expect([laHangA('A'), laHangA(' a1 '), laHangA('B1'), laHangA(null)]).toEqual([true, true, false, false]);
    expect(duocGuiZalo(st({ licenseClass: 'A1' }), env(true, '4p'), '')).toBe(false);
    expect(duocGuiZalo(st(), env(true, '4p'), '2027-01-01')).toBe(true);
    expect(duocGuiZalo(st(), env(true, 'zz'), '')).toBe(false);
    expect(duocGuiZalo(st(), env(false), '2026-12-01')).toBe(true);
    expect(duocGuiZalo(st({ createdAt: D('2026-11-30T16:59:59Z') }), env(false), '2026-12-01')).toBe(false);
    expect(duocGuiZalo(st(), env(false), '')).toBe(true);
  });
  it('ngày cấu hình phải có thật', () => {
    expect([ngayHopLe('2026-12-01'), ngayHopLe('2026-02-30'), ngayHopLe('01/12/2026'), ngayHopLe(null)]).toEqual(['2026-12-01', '', '', '']);
    expect(normalizeN8nRules({ treoGioSauXongLyThuyetNgay: 0, chiGuiTuNgay: 'x' })).toMatchObject({ treoGioSauXongLyThuyetNgay: 1, chiGuiTuNgay: '' });
  });
});

describe('Đến lúc hỏi đủ 120 giờ treo giờ', () => {
  const f = (o: any) => ({ sanThoDone: false, sanThoDoneDate: null, ...o });
  const den = (o: any, ngay: string) => denLucHoiTreoGio(f(o), ngay, N8N_RULES);
  it('còn buổi lý thuyết thì chưa hỏi; sáng hôm sau buổi cuối thì hỏi, không cần sân thô', () => {
    const o = { theoryStart: '2026-12-01', theoryLast: '2027-01-07' };
    expect([den(o, '2027-01-02'), den(o, '2027-01-07'), den(o, '2027-01-08')]).toEqual([false, false, true]);
    expect(den({ ...o, sanThoDone: true, sanThoDoneDate: '2026-12-10' }, '2027-01-02')).toBe(false);
  });
  it('không có lịch lý thuyết: giữ quy tắc cũ', () => {
    expect(den({ theoryStart: '2026-12-01' }, '2027-03-01')).toBe(false);
    expect(den({ sanThoDone: true, sanThoDoneDate: '2026-12-10' }, '2027-01-02')).toBe(true);
    expect(den({ theoryStart: '2026-12-01', sanThoRegistered: false }, '2027-03-01')).toBe(true);
  });
});
