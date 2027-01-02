import { DEFAULT_THEORY, confirmState, normalizeTheoryConfig, theoryConfigErrors, theoryDates, theoryFinished, theoryMessage, lmsLines, DEFAULT_LMS, practiceAccess, earlyByDays, sanThoMoTu, categoryAllowed } from './theory';

const on = { ...DEFAULT_THEORY.online, weekday: 7, start: '07:00', end: '10:00' }, off = { ...DEFAULT_THEORY.offline, weekday: 4, start: '07:00', end: '10:00' };
// 2026-11-28 là thứ Bảy; 2026-11-29 là Chủ nhật; 2026-12-03 là thứ Năm
describe('theoryDates', () => {
  it('đăng ký thứ Bảy, chọn online → 6 Chủ nhật liên tiếp từ hôm sau', () => {
    expect(theoryDates('2026-11-28', 15 * 60, on, 6, 12)).toEqual(['2026-11-29', '2026-12-06', '2026-12-13', '2026-12-20', '2026-12-27', '2027-01-03']);
  });
  it('đăng ký thứ Bảy, chọn trực tiếp → 6 thứ Năm từ tuần sau', () => {
    expect(theoryDates('2026-11-28', 15 * 60, off, 6, 12)).toEqual(['2026-12-03', '2026-12-10', '2026-12-17', '2026-12-24', '2026-12-31', '2027-01-07']);
  });
  it('đăng ký sát giờ (dưới 12 giờ) thì sang tuần sau', () => {
    expect(theoryDates('2026-11-28', 22 * 60, on, 1, 12)).toEqual(['2026-12-06']);
    expect(theoryDates('2026-11-28', 19 * 60, on, 1, 12)).toEqual(['2026-11-29']); // đúng 12 giờ vẫn được
  });
  it('đăng ký đúng ngày học: trước giờ ≥ 12 giờ không có nên lấy tuần sau; hôm trước đủ 12 giờ thì lấy ngày đó', () => {
    expect(theoryDates('2026-11-29', 6 * 60 + 30, on, 1, 12)).toEqual(['2026-12-06']);
    expect(theoryDates('2026-11-29', 0, on, 1, 12)).toEqual(['2026-12-06']); // 0:00 → 7:00 chỉ 7 giờ
    expect(theoryDates('2026-11-28', 7 * 60, on, 1, 12)).toEqual(['2026-11-29']);
  });
  it('đổi thứ/giờ theo cấu hình và đếm số buổi theo cấu hình', () => {
    expect(theoryDates('2026-11-28', 0, { ...on, weekday: 1, start: '18:30' }, 3, 12)).toEqual(['2026-11-30', '2026-12-07', '2026-12-14']);
  });
});

describe('cấu hình', () => {
  it('giá trị sai quay về mặc định, giờ kết thúc tự đặt sau 3 giờ', () => {
    const c = normalizeTheoryConfig({ sessions: 99, online: { weekday: 9, start: '08:00' }, licenses: ['a1', 'B'] });
    expect(c.sessions).toBe(6); expect(c.online.weekday).toBe(4); expect(c.online.start).toBe('08:00'); expect(c.online.end).toBe('11:00'); expect(c.licenses).toEqual(['B']);
    expect(normalizeTheoryConfig(null)).toEqual(expect.objectContaining({ sessions: 6, leadHours: 3 }));
    expect(DEFAULT_THEORY.online).toEqual(expect.objectContaining({ weekday: 4, start: '18:00', end: '21:00' }));
    expect(DEFAULT_THEORY.offline).toEqual(expect.objectContaining({ weekday: 7, start: '09:30', end: '12:30' }));
  });
  it('báo lỗi giờ/link không hợp lệ', () => {
    expect(theoryConfigErrors({ online: { weekday: 7, start: '10:00', end: '09:00' } })).toHaveLength(1);
    expect(theoryConfigErrors({ online: { weekday: 7, start: '07:00', end: '09:00', joinUrl: 'zoom.us/j/1' } })).toHaveLength(1);
    expect(theoryConfigErrors({ online: { weekday: 7, start: '07:00', end: '09:00', joinUrl: 'https://zoom.us/j/1' }, sessions: 6 })).toEqual([]);
  });
});

describe('xác nhận & hoàn thành', () => {
  it('xác nhận mở ngay khi đã có lịch, đóng sau ngày học', () => {
    expect(confirmState('2026-11-29', '07:00', { date: '2026-11-20', minutes: 600 })).toBe('open');
    expect(confirmState('2026-11-29', '07:00', { date: '2026-11-29', minutes: 0 })).toBe('open');
    expect(confirmState('2026-11-29', '07:00', { date: '2026-11-29', minutes: 23 * 60 })).toBe('open');
    expect(confirmState('2026-11-29', '07:00', { date: '2026-11-30', minutes: 0 })).toBe('closed');
  });
  it('qua buổi cuối thì tính hoàn thành', () => {
    const th = { endDate: '2027-01-03', endTime: '10:00' };
    expect(theoryFinished(th, { date: '2027-01-03', minutes: 9 * 60 })).toBe(false);
    expect(theoryFinished(th, { date: '2027-01-03', minutes: 10 * 60 })).toBe(true);
    expect(theoryFinished(th, { date: '2027-01-04', minutes: 0 })).toBe(true);
    expect(theoryFinished(null, { date: '2030-01-01', minutes: 0 })).toBe(false);
  });
});

describe('theoryMessage', () => {
  const ss = [{ date: '2026-11-29', start: '07:00', end: '10:00' }, { date: '2026-12-06', start: '07:00', end: '10:00' }];
  it('online kèm link và mật khẩu', () => {
    const m = theoryMessage('online', ss, { ...on, joinUrl: 'https://zoom.us/j/1', passcode: '123' });
    expect(m.message).toContain('Buổi 1: Chủ nhật 29/11/2026 lúc 07:00'); expect(m.message).toContain('https://zoom.us/j/1'); expect(m.message).toContain('mật khẩu: 123');
  });
  it('trực tiếp kèm địa điểm', () => { expect(theoryMessage('offline', ss, { ...off, place: '12 Lê Lợi' }).message).toContain('Địa điểm: 12 Lê Lợi'); });
});

import { applyTheory, metricsOf, progressOf } from './progress';
describe('tiến độ lý thuyết', () => {
  const rows: any[] = [{ id: '1', ten: 'Lý thuyết tại lớp', loai: 'ly_thuyet', so_luong: 6, don_vi: 'buoi', bat_buoc: true }];
  const run = (finished: boolean) => progressOf(rows, applyTheory(metricsOf([]), rows, finished))[0];
  it('chưa hết chuỗi buổi thì chưa tính (xác nhận tham gia không làm tăng tiến độ)', () => { const p = run(false); expect(p.value).toBe(0); expect(p.ok).toBe(false); });
  it('qua chuỗi buổi theo lịch thì mặc định đủ dù không học buổi nào', () => { const p = run(true); expect(p.value).toBe(6); expect(p.ok).toBe(true); });
});

import { makeConfirmToken, parseConfirmToken, verifyConfirmToken } from './theory';
describe('link xác nhận không cần đăng nhập', () => {
  const secret = 'khoa-bi-mat-thu-nghiem-0123456789';
  it('mã đúng thì xác thực được, sai khóa / sai lần xếp lịch / sửa mã thì không', () => {
    const t = makeConfirmToken(224254, '2026-11-30T01:00:00.000Z', secret);
    expect(t).toMatch(/^[0-9a-z]+\.[A-Za-z0-9_-]{24}$/);
    const p = parseConfirmToken(t);
    expect(p?.studentId).toBe(224254);
    expect(verifyConfirmToken(p, '2026-11-30T01:00:00.000Z', secret)).toBe(true);
    expect(verifyConfirmToken(p, '2026-12-07T01:00:00.000Z', secret)).toBe(false);   // xếp lịch lại → mã cũ vô hiệu
    expect(verifyConfirmToken(p, '2026-11-30T01:00:00.000Z', 'khoa-khac')).toBe(false);
    expect(verifyConfirmToken(parseConfirmToken(t.slice(0, -1) + (t.endsWith('A') ? 'B' : 'A')), '2026-11-30T01:00:00.000Z', secret)).toBe(false);
    expect(verifyConfirmToken(p, undefined, secret)).toBe(false);
  });
  it('mã sai định dạng bị từ chối', () => { for (const x of ['', 'abc', 'a.b', '0.' + 'x'.repeat(24), '../../etc', undefined]) expect(parseConfirmToken(x)).toBeNull(); });
  it('tin nhắn kèm link thay cho câu "vào ứng dụng"', () => {
    const ss = [{ date: '2026-11-29', start: '09:30', end: '12:30' }];
    expect(theoryMessage('offline', ss, { ...off, place: 'X' }, 'https://a.vn/admin/xac-nhan-ly-thuyet?t=1').message).toContain('https://a.vn/admin/xac-nhan-ly-thuyet?t=1');
    expect(theoryMessage('offline', ss, { ...off, place: 'X' }).message).toContain('Vào ứng dụng');
  });
});

describe('quyền học thực hành trong lúc học lý thuyết', () => {
  const cfg = normalizeTheoryConfig(null), now = { date: '2026-12-10', minutes: 600 };
  const going = { endDate: '2026-12-31', endTime: '21:00' }, done = { endDate: '2026-12-01', endTime: '21:00' };
  it('xong lý thuyết hoặc hạng không học lý thuyết cố định: đủ quyền', () => {
    expect(practiceAccess(cfg, 'B', done, false, now)).toEqual({ access: 'full', noTheory: false, unscheduled: false });
    expect(practiceAccess(cfg, 'A', null, false, now)).toEqual({ access: 'full', noTheory: true, unscheduled: false });
    expect(practiceAccess({ ...cfg, enabled: false }, 'B', null, false, now).access).toBe('full');
  });
  it('đang học lý thuyết: chưa bật thì chặn; bật thì chỉ sân thô và sa hình', () => {
    expect(practiceAccess(cfg, 'B', going, false, now).access).toBe('blocked');
    expect(practiceAccess(cfg, 'B', null, false, now)).toEqual({ access: 'full', noTheory: false, unscheduled: true });   // chưa có lịch lý thuyết trong hệ thống: không chặn, nhưng không tự vào danh sách chờ
    const e = practiceAccess(cfg, 'B', going, true, now).access; expect(e).toBe('early');
    expect(['san_tho', 'sa_hinh'].every((c) => categoryAllowed(e, c))).toBe(true);
    expect(['duong_truong', 'thi_thu', 'cam_ung'].some((c) => categoryAllowed(e, c))).toBe(false);
    expect(categoryAllowed('blocked', 'san_tho')).toBe(false); expect(categoryAllowed('full', 'duong_truong')).toBe(true);
  });
});

describe('học online 120 giờ (LMS)', () => {
  it('ghi sẵn số CCCD của học viên', () => {
    const t = lmsLines(DEFAULT_LMS, '079123456789').join('\n');
    expect(t).toContain('https://shlxcgdbtaydo.huelms.com');
    expect(t).toContain('…6789'); expect(t).not.toContain('079123456789');
    expect(t).toContain('123456');
  });
  it('chưa cấu hình link thì không gửi', () => { expect(lmsLines({ url: '', account: '', password: '' }, '1')).toEqual([]); });
  it('tự thêm https; tin lịch lý thuyết KHÔNG kèm link học online (gửi riêng khi xếp khóa)', () => {
    const c = normalizeTheoryConfig({ lms: { url: 'abc.vn', account: 'CCCD', password: 'x' } });
    expect(c.lms.url).toBe('https://abc.vn');
    const m = theoryMessage('online', [{ date: '2026-12-03', start: '07:00', end: '10:00' }], { ...c.online, joinUrl: 'https://zoom.us/j/9' }).message;
    expect(m).toContain('Link học: https://zoom.us/j/9'); expect(m).not.toMatch(/abc\.vn|120 giờ|Mật khẩu mặc định/);
  });
});

describe('categoryAllowed: học sớm và DAT', () => {
  const { categoryAllowed } = require('./theory');
  it('mặc định học sớm chỉ sân thô, sa hình; bật earlyDat thì thêm DAT; học xong thì tất cả', () => {
    expect(categoryAllowed('early', 'san_tho')).toBe(true);
    expect(categoryAllowed('early', 'sa_hinh')).toBe(true);
    expect(categoryAllowed('early', 'duong_truong')).toBe(false);
    expect(categoryAllowed('early', 'duong_truong', true)).toBe(true);
    expect(categoryAllowed('early', 'thi_thu', true)).toBe(false);
    expect(categoryAllowed('blocked', 'duong_truong', true)).toBe(false);
    expect(categoryAllowed('full', 'duong_truong')).toBe(true);
  });
});

describe('tự mở học thực hành sớm sau N ngày kể từ buổi lý thuyết đầu (chỉ cho học viên tự đăng ký)', () => {
  const cfg = normalizeTheoryConfig(null), now = { date: '2026-12-10', minutes: 600 };
  it('mặc định 7 ngày: đủ 7 ngày thì mở, chưa đủ thì không; không đổi quyền của người sắp lịch', () => {
    expect(cfg.earlyAfterDays).toBe(7);
    expect(earlyByDays(cfg, { startDate: '2026-12-03' }, now)).toBe(true);
    expect(earlyByDays(cfg, { startDate: '2026-12-04' }, now)).toBe(false);
    expect(earlyByDays(cfg, null, now)).toBe(false);
    expect(practiceAccess(cfg, 'B', { endDate: '2027-01-31', endTime: '21:00' }, false, now).access).toBe('blocked');   // người sắp lịch: vẫn phải bật tay
  });
  it('36 ngày trở lên (6 buổi): mở sau buổi CUỐI của lịch hiện tại, đổi lịch thì dời theo; ngắn hơn: mốc nào tới trước', () => {
    const c = { ...cfg, earlyAfterDays: 36 };
    expect(sanThoMoTu(c, { startDate: '2026-12-03', endDate: '2027-01-07' })).toBe('2027-01-08');
    expect(sanThoMoTu(c, { startDate: '2026-12-03', endDate: '2027-02-07' })).toBe('2027-02-08');   // đổi lịch, buổi cuối lùi: không còn 03/12 + 36
    expect(earlyByDays(c, { startDate: '2026-12-03', endDate: '2027-02-07' }, { date: '2027-01-20' })).toBe(false);
    expect(sanThoMoTu(c, { startDate: '2026-12-03' })).toBe('2027-01-08');
    expect(sanThoMoTu(cfg, { startDate: '2026-12-03', endDate: '2027-01-07' })).toBe('2026-12-10');
    expect(sanThoMoTu({ ...cfg, earlyAfterDays: 0 }, { startDate: '2026-12-03', endDate: '2027-01-07' })).toBe('2027-01-08'); expect(sanThoMoTu(c, null)).toBeNull();
  });
  it('đặt 0 thì tắt; giá trị sai quay về mặc định; trần 60 ngày', () => {
    expect(earlyByDays({ ...cfg, earlyAfterDays: 0 }, { startDate: '2026-11-01' }, now)).toBe(false);
    expect(normalizeTheoryConfig({ earlyAfterDays: 0 }).earlyAfterDays).toBe(0);
    expect(normalizeTheoryConfig({ earlyAfterDays: '' }).earlyAfterDays).toBe(7);
    expect(normalizeTheoryConfig({ earlyAfterDays: 999 }).earlyAfterDays).toBe(60);
    expect(normalizeTheoryConfig({ earlyAfterDays: -3 }).earlyAfterDays).toBe(0);
  });
});
