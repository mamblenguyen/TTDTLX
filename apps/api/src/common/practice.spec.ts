import { isNight, needsMessage, normalizePracticeConfig, practiceNeeds, sanThoInfo, sanThoOpen, sanThoText, startTimesFor, suggestSlots } from './practice';

const item = (loai: string, so: number, dv: string, value: number, hours = 0, gio = 0, bb = true) => ({ row: { id: loai, ten: loai, loai, so_luong: so, don_vi: dv as any, gio_kem: gio, bat_buoc: bb }, value, hours, tracked: true, ok: value >= so && (!gio || hours >= gio) });

describe('phần thực hành còn thiếu', () => {
  it('tính buổi / km / giờ còn thiếu; bỏ mục đã đủ, mục không bắt buộc và mục lý thuyết', () => {
    const n = practiceNeeds([item('sa_hinh', 4, 'buoi', 1), item('duong_truong', 810, 'km', 300.5, 8, 20), item('ban_dem', 2, 'gio', 2), item('xe_tu_dong', 1, 'gio', 0.5), item('thi_thu', 1, 'buoi', 0, 0, 0, false), item('ly_thuyet', 6, 'buoi', 0)] as any);
    expect(n.map((x) => x.loai)).toEqual(['sa_hinh', 'duong_truong', 'xe_tu_dong']);
    expect(n[0]).toMatchObject({ sessions: 3, text: 'sa_hinh: còn 3 buổi' });
    expect(n[1]).toMatchObject({ km: 509.5, hours: 12, text: 'duong_truong: còn 509,5 km · 12 giờ' });
    expect(n[2]).toMatchObject({ hours: 0.5 });
  });
  it('tin nhắc học viên', () => {
    expect(needsMessage([], 0)).toContain('đã đủ');
    const m = needsMessage([{ loai: 'sa_hinh', label: '', sessions: 3, km: 0, hours: 0, text: 'Sa hình: còn 3 buổi' }], 2);
    expect(m).toContain('• Sa hình: còn 3 buổi'); expect(m).toContain('2 buổi thực hành sắp tới');
  });
});

describe('gợi ý giờ rảnh', () => {
  const teacher = (id: number, name: string, extra: any = {}) => ({ id, name, role: 'giao_vien', workStatus: 'Đang làm việc', teacherType: 'Thực hành', specialty: 'B', ...extra });
  const vehicle = (id: number, plate: string, extra: any = {}) => ({ id, plateNumber: plate, licenseClass: 'B', auto: false, ...extra });
  const row = (o: any) => ({ id: 1, label: 'buổi', classId: 5, teacherId: null, vehicleId: null, room: null, studentId: null, participants: [], excluded: [], guests: [], attended: [], ...o });
  const base = { days: ['2026-12-07', '2026-12-08'], durationMin: 120, startTimes: ['07:00', '09:00', '13:00'], classId: 5, classHang: 'B', student: { id: 9, name: 'An', classId: 5 }, rowsByDay: {}, slotsByTeacherDay: {} };

  it('lấy thầy và xe trống, tối đa số buổi mỗi ngày', () => {
    const s = suggestSlots({ ...base, teachers: [teacher(1, 'Thầy A')], vehicles: [vehicle(3, '65A-1')], perDay: 2 } as any);
    expect(s.map((x) => `${x.date} ${x.start}-${x.end} ${x.teacherName} ${x.plate}`)).toEqual(['2026-12-07 07:00-09:00 Thầy A 65A-1', '2026-12-07 09:00-11:00 Thầy A 65A-1', '2026-12-08 07:00-09:00 Thầy A 65A-1', '2026-12-08 09:00-11:00 Thầy A 65A-1']);
  });
  it('bỏ giờ thầy/xe/học viên đã bận, thầy nghỉ, xe hết hạn; chuyển sang thầy hoặc xe khác', () => {
    const rowsByDay = { '2026-12-07': [row({ date: '2026-12-07', start: '07:00', end: '09:00', teacherId: 1, studentId: 98 }), row({ id: 2, date: '2026-12-07', start: '09:00', end: '11:00', vehicleId: 3, studentId: 99 }), row({ id: 3, date: '2026-12-07', start: '13:00', end: '15:00', studentId: 9 })] };
    const slotsByTeacherDay = { '2|2026-12-07': [{ slotType: 'unavailable', timeFrom: '00:00', timeTo: '23:59', dateFrom: '2026-12-07', dateTo: '2026-12-07' }] };
    const s = suggestSlots({ ...base, days: ['2026-12-07'], rowsByDay, slotsByTeacherDay, teachers: [teacher(1, 'Thầy A'), teacher(2, 'Thầy B')], vehicles: [vehicle(3, 'X3'), vehicle(4, 'X4', { inspectionExpiry: '2026-01-01' }), vehicle(5, 'X5')], perDay: 5 } as any);
    // 07:00: thầy A bận, thầy B nghỉ → không có; 09:00: thầy A, xe 3 bận, xe 4 hết hạn → xe 5; 13:00: học viên bận
    expect(s.map((x) => `${x.start} ${x.teacherName} ${x.plate}`)).toEqual(['09:00 Thầy A X5']);
  });
  it('thầy hết hạn giấy phép dạy / không dạy hạng của lớp thì không gợi ý', () => {
    const s = suggestSlots({ ...base, days: ['2026-12-07'], teachers: [teacher(1, 'Hết GP', { permitExpiry: '2026-01-01' }), teacher(2, 'Hạng C', { specialty: 'C' })], vehicles: [vehicle(3, 'X3')] } as any);
    expect(s).toEqual([]);
  });
  it('cần giờ xe số tự động thì ưu tiên xe tự động; buổi tối được đánh dấu', () => {
    const s = suggestSlots({ ...base, days: ['2026-12-07'], startTimes: startTimesFor(true), perDay: 1, preferAuto: true, teachers: [teacher(1, 'A')], vehicles: [vehicle(3, 'Sàn'), vehicle(4, 'Tự động', { auto: true })] } as any);
    expect(s[0]).toMatchObject({ start: '17:30', plate: 'Tự động', night: true, auto: true });
    expect(isNight('07:00', '09:00')).toBe(false); expect(isNight('17:00', '19:00')).toBe(true);
  });
});

describe('sân thô (tự chọn)', () => {
  const st = (done: number, max = 6) => [{ row: { id: 'st', ten: 'Sân thô (làm quen)', loai: 'san_tho', so_luong: 4, toi_da: max, don_vi: 'buoi', bat_buoc: false }, value: done, hours: 0, tracked: true, ok: done >= 4 }] as any;
  it('tiến độ 4–6 buổi; không tính là "còn thiếu" bắt buộc', () => {
    expect(sanThoInfo(st(2))).toMatchObject({ done: 2, min: 4, max: 6, complete: false });
    expect(sanThoText(sanThoInfo(st(2))!)).toBe('Sân thô (tự chọn): đã học 2/4–6 buổi');
    expect(sanThoInfo(st(6))!.complete).toBe(true);
    expect(practiceNeeds(st(0))).toEqual([]);
    expect(sanThoInfo([])).toBeNull();
  });
  it('còn nên xếp: có mục sân thô, học viên không từ chối, chưa đủ tối đa', () => {
    expect(sanThoOpen(sanThoInfo(st(4)), '')).toBe(true);    // đủ tối thiểu nhưng vẫn học thêm được tới 6
    expect(sanThoOpen(sanThoInfo(st(1)), 'no')).toBe(false);
    expect(sanThoOpen(sanThoInfo(st(6)), 'yes')).toBe(false);
    expect(sanThoOpen(null, 'yes')).toBe(false);
  });
  it('đề xuất sân thô tự động: mặc định bật, cách 2 ngày; chỉnh được 0–14 ngày và tắt được', () => {
    expect(normalizePracticeConfig({ sanThoPropose: false, sanThoProposeDays: '5' })).toMatchObject({ sanThoPropose: false, sanThoProposeDays: 5 });
    expect(normalizePracticeConfig({ sanThoProposeDays: 0 }).sanThoProposeDays).toBe(0);
    expect(normalizePracticeConfig({ sanThoProposeDays: 99 }).sanThoProposeDays).toBe(2);
    expect(normalizePracticeConfig({ sanThoProposeDays: '' }).sanThoProposeDays).toBe(2);
  });
  it('cấu hình: mặc định 3 học viên / 90 phút; giá trị sai quay về mặc định', () => {
    expect(normalizePracticeConfig(null)).toEqual({ sanThoMax: 3, sanThoDuration: 90, sanThoAuto: false, sanThoPropose: true, sanThoProposeDays: 2, earlyDat: false, sanThoLinkAuto: false, datMax: 2, chuaCoLichLyThuyet: 'dong', datCanXongSanTho: true, sanThoCanDiemDanh: false, tuanSanTho: { bat: false, soBuoi: 1, ngayMoi: [5], hienThi: 'tuan_sau', soNgay: 10, moiNgay1: true, moiDauNgay: true }, tuanDat: { bat: false, soBuoi: 1, ngayMoi: [5], hienThi: 'tuan_sau', soNgay: 10, moiNgay1: true, moiDauNgay: true }, tuanSaHinh: { bat: false, soBuoi: 1, ngayMoi: [5], hienThi: 'tuan_sau', soNgay: 10, moiNgay1: true, moiDauNgay: true } });
    expect(normalizePracticeConfig({ earlyDat: true }).earlyDat).toBe(true);   // cho học viên học sớm xếp DAT
    expect(normalizePracticeConfig({ sanThoMax: '2', sanThoDuration: 60, sanThoAuto: true, sanThoPropose: true, sanThoProposeDays: 2 })).toEqual({ sanThoMax: 2, sanThoDuration: 60, sanThoAuto: true, sanThoPropose: true, sanThoProposeDays: 2, earlyDat: false, sanThoLinkAuto: false, datMax: 2, chuaCoLichLyThuyet: 'dong', datCanXongSanTho: true, sanThoCanDiemDanh: false, tuanSanTho: { bat: false, soBuoi: 1, ngayMoi: [5], hienThi: 'tuan_sau', soNgay: 10, moiNgay1: true, moiDauNgay: true }, tuanDat: { bat: false, soBuoi: 1, ngayMoi: [5], hienThi: 'tuan_sau', soNgay: 10, moiNgay1: true, moiDauNgay: true }, tuanSaHinh: { bat: false, soBuoi: 1, ngayMoi: [5], hienThi: 'tuan_sau', soNgay: 10, moiNgay1: true, moiDauNgay: true } });
    expect(normalizePracticeConfig({ sanThoMax: 0, sanThoDuration: 33 })).toEqual({ sanThoMax: 3, sanThoDuration: 90, sanThoAuto: false, sanThoPropose: true, sanThoProposeDays: 2, earlyDat: false, sanThoLinkAuto: false, datMax: 2, chuaCoLichLyThuyet: 'dong', datCanXongSanTho: true, sanThoCanDiemDanh: false, tuanSanTho: { bat: false, soBuoi: 1, ngayMoi: [5], hienThi: 'tuan_sau', soNgay: 10, moiNgay1: true, moiDauNgay: true }, tuanDat: { bat: false, soBuoi: 1, ngayMoi: [5], hienThi: 'tuan_sau', soNgay: 10, moiNgay1: true, moiDauNgay: true }, tuanSaHinh: { bat: false, soBuoi: 1, ngayMoi: [5], hienThi: 'tuan_sau', soNgay: 10, moiNgay1: true, moiDauNgay: true } });
  });
});
