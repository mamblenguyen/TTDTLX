import { offHit, offRangesOf, availabilityErrors, categoryOf, eligible, hangTokens, RowSession, sessionConflicts, simulationCategory, slotsFor, teacherIssues, vehicleErrors, vehicleTraits  } from './rules';
import { addDays, nightFraction, nowVN, toClock, toMinutes, weekdayOf, weekStart } from './time';
import { metricsOf, overallPercent, progressOf } from './progress';

const row = (o: Partial<RowSession> = {}): RowSession => ({ id: 1, label: 'Buổi A', date: '2026-10-24', classId: 50, teacherId: 21, vehicleId: 31, start: '08:00', end: '09:00', room: null, studentId: null, participants: [], excluded: [], guests: [], attended: [], ...o });
const st = new Map([[10, { id: 10, name: 'HV A', classId: 50, joinedAt: '2026-01-01' }], [11, { id: 11, name: 'HV B', classId: 50, joinedAt: '2026-01-01' }]]);
const cand = (o: any = {}) => ({ classId: 50, teacherId: 20, vehicleId: 30, date: '2026-10-24', start: '08:30', end: '09:30', studentIds: [10], ...o });

describe('thời gian', () => {
  it('chuyển đổi giờ 24h', () => { expect(toMinutes('14:05')).toBe(845); expect(toClock(845)).toBe('14:05'); expect(toMinutes('xx')).toBe(-1); });
  it('tính ngày theo UTC, không lệch múi giờ', () => { expect(addDays('2026-10-31', 1)).toBe('2026-11-01'); expect(weekdayOf('2026-10-24')).toBe(6); expect(weekStart('2026-10-24')).toBe('2026-10-19'); });
  it('tỉ lệ ban đêm', () => { expect(nightFraction('17:00', '19:00')).toBeCloseTo(0.5); expect(nightFraction('08:00', '10:00')).toBe(0); expect(nightFraction('04:00', '06:00')).toBeCloseTo(0.5); });
  it('nowVN trả ngày/phút theo giờ Việt Nam', () => { const r = nowVN(new Date('2026-10-23T17:30:00Z')); expect(r.date).toBe('2026-10-24'); expect(r.minutes).toBe(30); });
});

describe('xung đột lịch', () => {
  it('giáo viên/xe trùng giờ bị chặn, khác giờ thì không', () => {
    expect(sessionConflicts(cand({ teacherId: 21 }), [row()], st).join()).toContain('Giáo viên');
    expect(sessionConflicts(cand({ vehicleId: 31 }), [row()], st).join()).toContain('Xe');
    expect(sessionConflicts(cand({ start: '09:00', end: '10:00', teacherId: 21, vehicleId: 31 }), [row()], st)).toEqual([]);
  });
  it('học viên không ở hai buổi cùng lúc (buổi cả lớp của lớp mình)', () => {
    expect(sessionConflicts(cand(), [row({ teacherId: 99, vehicleId: 98 })], st).join()).toContain('HV A đã có lịch học trùng');
  });
  it('buổi cá nhân của học viên khác không chặn học viên này', () => {
    expect(sessionConflicts(cand(), [row({ teacherId: 99, vehicleId: 98, studentId: 11, participants: [11] })], st)).toEqual([]);
  });
  it('học viên bị loại khỏi buổi cả lớp thì không trùng; khách thì trùng', () => {
    expect(sessionConflicts(cand(), [row({ teacherId: 99, vehicleId: 98, excluded: [10] })], st)).toEqual([]);
    expect(eligible(row({ classId: 77, guests: [10] }), st.get(10)!)).toBe(true);
  });
  it('buổi cũ thiếu giờ hợp lệ giữ chỗ giáo viên', () => { expect(sessionConflicts(cand({ teacherId: 21 }), [row({ start: '', end: '' })], st).join()).toContain('Giáo viên'); });
  it('buổi cả lớp mới trùng lớp khi cả hai đều cả lớp', () => { expect(sessionConflicts(cand({ studentIds: [], teacherId: 5, vehicleId: null }), [row({ teacherId: 99, vehicleId: 98 })], st).join()).toContain('Lớp'); });
});

describe('lịch rảnh/nghỉ', () => {
  const nghi = { slotType: 'unavailable', timeFrom: '10:00', timeTo: '11:00', dateFrom: '2026-10-24', dateTo: '2026-10-24', status: 'approved' };
  it('trùng khung nghỉ bị chặn', () => { expect(availabilityErrors([nghi], '2026-10-24', '10:30', '11:30').join()).toContain('lịch nghỉ'); expect(availabilityErrors([nghi], '2026-10-24', '11:00', '12:00')).toEqual([]); });
  it('có khai báo giờ nhận dạy thì ngoài khung bị chặn', () => {
    const ranh = { slotType: 'available', timeFrom: '08:00', timeTo: '12:00', dateFrom: '2026-10-24', dateTo: '2026-10-24', status: 'approved' };
    expect(availabilityErrors([ranh], '2026-10-24', '13:00', '14:00').join()).toContain('ngoài khung giờ nhận dạy'); expect(availabilityErrors([ranh], '2026-10-24', '09:00', '10:00')).toEqual([]);
  });
  it('chỉ tính khung đã duyệt và đúng thứ trong tuần', () => {
    expect(slotsFor([{ ...nghi, status: 'pending' }], '2026-10-24')).toEqual([]);
    expect(slotsFor([{ ...nghi, dateTo: '2026-10-31', weekdays: '1,2' }], '2026-10-24')).toEqual([]);
    expect(slotsFor([{ ...nghi, dateTo: '2026-10-31', weekdays: '6' }], '2026-10-24')).toHaveLength(1);
  });
});

describe('giáo viên và xe', () => {
  const gv = { id: 1, role: 'giao_vien', workStatus: 'Đang làm việc', teacherType: 'Thực hành', specialty: 'B, C1', permitExpiry: '2026-12-31' };
  it('giáo viên hợp lệ', () => { expect(teacherIssues(gv, 'Thực hành', 'B', '2026-10-24')).toEqual([]); });
  it('giấy phép hết hạn / sai chuyên môn / tạm ngưng', () => {
    expect(teacherIssues({ ...gv, permitExpiry: '2026-01-01' }, 'Thực hành', 'B', '2026-10-24').join()).toContain('hết hạn');
    expect(teacherIssues(gv, 'Thực hành', 'D', '2026-10-24').join()).toContain('Chuyên môn');
    expect(teacherIssues({ ...gv, workStatus: 'Tạm ngưng' }, 'Thực hành', 'B', '2026-10-24').join()).toContain('tạm ngưng');
    expect(teacherIssues({ ...gv, teacherType: 'Lý thuyết' }, 'Thực hành', 'B', '2026-10-24').join()).toContain('Chuyên môn giáo viên');
    expect(teacherIssues(null, 'Thực hành', 'B', '2026-10-24')).toEqual(['Giáo viên không hợp lệ.']);
  });
  it('xe hết hạn giấy tờ / sai hạng', () => {
    expect(vehicleErrors({ plateNumber: '84A', licenseClass: 'B', inspectionExpiry: '2026-01-01' }, 'B', '2026-10-24').join()).toContain('kiểm định');
    expect(vehicleErrors({ plateNumber: '84A', licenseClass: 'C1' }, 'B', '2026-10-24').join()).toContain('không phù hợp lớp hạng B');
    expect(vehicleErrors({ plateNumber: '84A', licenseClass: '' }, 'B', '2026-10-24')).toEqual([]);
  });
  it('nhận diện hạng và đặc điểm xe', () => { expect(hangTokens('b, c1; xyz')).toEqual(['B', 'C1']); expect(vehicleTraits('Số tự động', 'B').auto).toBe(true); expect(vehicleTraits('', 'C').truck).toBe(true); });
});

describe('hạng mục buổi học', () => {
  it('cảm ứng đường trường tách riêng', () => { expect(simulationCategory('Cảm ứng đường trường')).toBe('cam_ung_duong_truong'); expect(categoryOf('Mô phỏng', 'Cảm ứng sa hình')).toBe('cam_ung'); expect(categoryOf('Mô phỏng', 'x', 'cam_ung')).toBe('cam_ung'); });
  it('suy ra hạng mục thực hành theo nội dung', () => { expect(categoryOf('Thực hành', 'Chạy DAT')).toBe('duong_truong'); expect(categoryOf('Thực hành', 'thi thử')).toBe('thi_thu'); expect(categoryOf('Thực hành', 'Sa hình bài 3')).toBe('sa_hinh'); expect(categoryOf('Lý thuyết', '')).toBe('ly_thuyet'); });
});

describe('tiến độ học', () => {
  const rows = [
    { id: 'a', ten: 'Sa hình', loai: 'sa_hinh', so_luong: 4, don_vi: 'buoi' as const, bat_buoc: true },
    { id: 'b', ten: 'DAT', loai: 'duong_truong', so_luong: 810, don_vi: 'km' as const, gio_kem: 20, bat_buoc: true },
    { id: 'c', ten: 'Ban đêm', loai: 'ban_dem', so_luong: 2, don_vi: 'gio' as const, bat_buoc: true },
  ];
  const att = (type: string, category: string, hours: number, km: number, start = '08:00', end = '10:00') => ({ type, category, date: '2026-10-01', start, end, hours, km });
  it('đếm buổi, giờ, km, giờ ban đêm', () => {
    const m = metricsOf([att('Thực hành', 'sa_hinh', 1, 0), att('Thực hành', 'sa_hinh', 1, 0), att('Thực hành', 'duong_truong', 4, 100, '16:00', '20:00')]);
    expect(m.cats.sa_hinh.sessions).toBe(2); expect(m.cats.duong_truong.km).toBe(100); expect(m.night).toBeCloseTo(2, 1);
    const p = progressOf(rows, m); expect(p[0].ok).toBe(false); expect(p[0].value).toBe(2); expect(p[2].value).toBeCloseTo(2, 1); expect(p[2].ok).toBe(true);
  });
  it('mục đạt cần đủ số lượng và giờ kèm', () => {
    const m = metricsOf(Array.from({ length: 4 }, () => att('Thực hành', 'sa_hinh', 1, 0)));
    expect(progressOf(rows, m)[0].ok).toBe(true);
    const m2 = metricsOf([att('Thực hành', 'duong_truong', 10, 810)]); expect(progressOf(rows, m2)[1].ok).toBe(false);
    const m3 = metricsOf([att('Thực hành', 'duong_truong', 20, 810)]); expect(progressOf(rows, m3)[1].ok).toBe(true);
  });
  it('tỷ lệ tổng', () => { const m = metricsOf(Array.from({ length: 4 }, () => att('Thực hành', 'sa_hinh', 1, 0))); expect(overallPercent(progressOf(rows.slice(0, 1), m))).toBe(100); expect(overallPercent([])).toBeNull(); });
});

describe('dateToDb', () => {
  it('là nửa đêm UTC để khớp cột DATE của MySQL và khứ hồi với dbToDate', () => {
    const { dateToDb, dbToDate } = require('./time');
    expect(dateToDb('2026-11-04').toISOString()).toBe('2026-11-04T00:00:00.000Z');
    expect(dbToDate(dateToDb('2026-11-04'))).toBe('2026-11-04');
  });
});

describe('isDate (valid_date của bản gốc)', () => {
  it('từ chối ngày không tồn tại, chấp nhận năm nhuận', () => {
    const { isDate } = require('./time');
    expect(isDate('2026-02-30')).toBe(false); expect(isDate('2026-04-31')).toBe(false); expect(isDate('2026-13-01')).toBe(false); expect(isDate('2025-02-29')).toBe(false);
    expect(isDate('2024-02-29')).toBe(true); expect(isDate('2026-10-30')).toBe(true); expect(isDate('2026-1-3')).toBe(false); expect(isDate(null)).toBe(false);
  });
});

describe('lịch tắt xe theo ngày / buổi', () => {
  const v = (r: any[]) => ({ plateNumber: '65A-111.11', licenseClass: 'B', offRanges: offRangesOf(r) });
  it('đọc an toàn: bỏ mục sai định dạng, ngày đảo ngược, buổi lạ; mặc định cả ngày', () => {
    expect(offRangesOf(null)).toEqual([]); expect(offRangesOf('x')).toEqual([]);
    expect(offRangesOf([{ from: '2026-12-12', to: '2026-12-12' }, { from: '2026-12-14', to: '2026-12-12' }, { from: 'abc', to: '2026-12-01' }, { from: '2026-12-01', to: '2026-12-02', part: 'khuya' }, { from: '2026-12-20', to: '2026-12-21', part: 'sang', reason: 'sửa' }])).toEqual([{ from: '2026-12-12', to: '2026-12-12', part: 'all', reason: '' }, { from: '2026-12-20', to: '2026-12-21', part: 'sang', reason: 'sửa' }]);
  });
  it('tắt đúng ngày 12: chỉ ngày 12 bị chặn, 11 và 13 vẫn xếp được', () => {
    const x = v([{ from: '2026-12-12', to: '2026-12-12', part: 'all', reason: 'xe hỏng' }]);
    expect(offHit(x, '2026-12-12')).toBeTruthy(); expect(offHit(x, '2026-12-12', '07:30', '11:00')).toBeTruthy(); expect(offHit(x, '2026-12-12', '18:00', '21:00')).toBeTruthy();
    expect(offHit(x, '2026-12-11')).toBeNull(); expect(offHit(x, '2026-12-13', '07:30', '11:00')).toBeNull();
    expect(vehicleErrors(x, 'B', '2026-12-12', '07:30', '11:00').join(' ')).toContain('tạm tắt cả ngày ngày 12/12/2026 (xe hỏng)'); expect(vehicleErrors(x, 'B', '2026-12-13', '07:30', '11:00')).toEqual([]);
  });
  it('khoảng nhiều ngày và theo buổi: sáng chặn buổi sáng, không chặn chiều/tối; chưa biết giờ thì chỉ mục cả ngày chặn', () => {
    const x = v([{ from: '2026-12-12', to: '2026-12-14', part: 'sang' }]);
    expect(offHit(x, '2026-12-13', '07:30', '11:00')).toBeTruthy(); expect(offHit(x, '2026-12-13', '13:00', '17:30')).toBeNull(); expect(offHit(x, '2026-12-13', '18:00', '21:00')).toBeNull();
    expect(offHit(x, '2026-12-14', '12:00', '13:00')).toBeNull(); expect(offHit(x, '2026-12-14', '11:00', '12:30')).toBeTruthy();   // giờ chồng sang buổi sáng thì vẫn chặn
    expect(offHit(x, '2026-12-13')).toBeNull(); expect(offHit(x, '2026-12-15', '07:30', '11:00')).toBeNull();
    const t = v([{ from: '2026-12-12', to: '2026-12-12', part: 'toi' }]); expect(offHit(t, '2026-12-12', '18:00', '21:00')).toBeTruthy(); expect(offHit(t, '2026-12-12', '13:00', '17:30')).toBeNull();
  });
  it('xe không có lịch tắt, hoặc công tắc tắt hẳn vẫn hoạt động độc lập', () => {
    expect(offHit({ plateNumber: 'x' } as any, '2026-12-12', '07:30', '11:00')).toBeNull(); expect(vehicleErrors({ plateNumber: '65A-1', licenseClass: 'B', trainingOff: true }, 'B', '2026-12-12').join(' ')).toContain('tắt khỏi lịch học');
  });
});
