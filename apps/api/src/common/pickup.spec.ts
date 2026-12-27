import { NO_VEHICLE_REASON, rideTimeline, lessonEnd, returnLate, publicReasons, PUBLIC_FULL, PUBLIC_OWN, PUBLIC_NONE, studentReturnMessage } from './pickup';
import { toMinutes } from './time';
import { ARRIVE_BUFFER, STOP_EXTRA, oneWayMinutes, pickupTiming, suggestExtra, teacherTitle, cleanProvince, extraError, needsPickup, normExtra, pickupKindOfSession, shiftEnd, studentPickupMessage, teacherPickupMessage } from './pickup';

describe('rước học viên ở tỉnh', () => {
  it('chỉ học viên có tỉnh mới cần rước', () => {
    expect(needsPickup('Bến Tre')).toBe(true); expect(needsPickup('  ')).toBe(false); expect(needsPickup(null)).toBe(false); expect(needsPickup(undefined)).toBe(false);
    expect(cleanProvince('  Trà   Vinh ')).toBe('Trà Vinh');
  });
  it('chỉ sân thô và cảm ứng cần rước; lý thuyết, sa hình, DAT thì không', () => {
    expect(pickupKindOfSession({ type: 'Thực hành', category: 'san_tho' })).toBe('san_tho');
    expect(pickupKindOfSession({ type: 'Mô phỏng', category: 'cam_ung' })).toBe('cam_ung');
    expect(pickupKindOfSession({ type: 'Mô phỏng', category: 'cam_ung_duong_truong' })).toBe('cam_ung');
    for (const s of [{ type: 'Lý thuyết', category: 'ly_thuyet' }, { type: 'Thực hành', category: 'sa_hinh' }, { type: 'Thực hành', category: 'duong_truong' }, { type: 'Thi', category: 'thi' }]) expect(pickupKindOfSession(s)).toBeNull();
  });
  it('thời gian đi rước hợp lệ từ 10 đến 360 phút', () => {
    expect(extraError(90)).toBeNull(); expect(extraError(5)).not.toBeNull(); expect(extraError(10)).toBeNull(); expect(extraError(400)).not.toBeNull();
    expect(normExtra('120')).toBe(120); expect(normExtra('abc')).toBe(90);
  });
  it('kéo dài / thu hẹp giờ kết thúc buổi DAT', () => {
    expect(shiftEnd('08:00', '10:00', 90)).toBe('11:30');
    expect(shiftEnd('08:00', '11:30', -90)).toBe('10:00');
    expect(shiftEnd('21:00', '23:00', 90)).toBeNull();   // vượt 23:59
    expect(shiftEnd('08:00', '09:00', -60)).toBeNull();   // không còn sau giờ bắt đầu
    expect(shiftEnd('xx', '10:00', 30)).toBeNull();
  });
  it('tin cho học viên và thầy nêu điểm đón', () => {
    const s = studentPickupMessage({ kind: 'thi', date: '2026-12-05', teacherName: 'Thầy An', address: 'Rạch Giá', extra: 90, start: '08:00' });
    expect(s.message).toContain('thi ngày T7 05/12/2026'); expect(s.message).toContain('Điểm đón: Rạch Giá'); expect(s.message).toContain('Thầy An');
    const t = teacherPickupMessage('2026-12-05', '08:00', '11:30', [{ studentName: 'A', kind: 'san_tho', address: 'Bến Tre', phone: '09' }]);
    expect(t.title).toContain('1 học viên'); expect(t.message).toContain('• A (Sân thô) – Bến Tre · 09');
  });
});

describe('danh xưng giáo viên trong tin nhắn', () => {
  it('không lặp chữ "Thầy" khi tên đã có danh xưng', () => {
    expect(teacherTitle('Thầy Dũng')).toBe('Thầy Dũng'); expect(teacherTitle('Cô Lan')).toBe('Cô Lan'); expect(teacherTitle('Dũng')).toBe('Thầy Dũng');
    expect(studentPickupMessage({ kind: 'thi', date: '2026-12-05', teacherName: 'Thầy An', address: 'X', extra: 90, start: '08:00' }).message).toContain('Giáo viên phụ trách: Thầy An.');
  });

  it('thời gian đi rước tính theo quãng đường tới tỉnh: đi và về; người cùng tỉnh chỉ thêm điểm dừng', () => {
    expect(oneWayMinutes('Vĩnh Long')).toBe(70); expect(oneWayMinutes('Kiên Giang (Rạch Giá)')).toBe(150); expect(oneWayMinutes('Tỉnh lạ')).toBe(90);
    expect(suggestExtra('Vĩnh Long', false)).toBe(140); expect(suggestExtra('Hậu Giang', false)).toBe(120); expect(suggestExtra('Vĩnh Long', true)).toBe(STOP_EXTRA);
  });
  it('giờ đón và kiểm tra về kịp giờ học', () => {
    // DAT kết thúc (đã cộng rước) lúc 10:20, học viên Vĩnh Long (70 phút một chiều) học lúc 13:00: đón khoảng 09:10, về 10:20, kịp
    expect(pickupTiming('10:20', 'Vĩnh Long', '13:00')).toEqual({ arriveAt: '10:20', pickupAt: '09:10', learnAt: '13:00', late: false });
    // học lúc 10:30 mà về 10:20: sát giờ quá, chưa đủ ' + ARRIVE_BUFFER + ' phút
    expect(pickupTiming('10:20', 'Vĩnh Long', '10:30').late).toBe(true);
    expect(pickupTiming('10:15', 'Vĩnh Long', '10:30').late).toBe(false);   // đúng 15 phút đệm là được
    expect(pickupTiming('10:20', 'Vĩnh Long', null).late).toBe(false);      // thi: chưa có giờ cụ thể, không kiểm tra
  });
  it('tin báo có giờ đón dự kiến', () => {
    expect(studentPickupMessage({ kind: 'san_tho', date: '2026-12-04', teacherName: 'An', address: 'X', extra: 140, start: '07:00', pickupAt: '09:10', learnAt: '13:00' }).message).toContain('khoảng 09:10, kịp về trung tâm trước giờ học 13:00');
    expect(teacherPickupMessage('2026-12-04', '07:00', '10:20', [{ studentName: 'A', kind: 'san_tho', address: 'X', pickupAt: '09:10', learnAt: '13:00' }]).message).toContain('đón khoảng 09:10, học 13:00');
  });
});

import { PICKUP_MAX_PER_DAT, pairingErrors, sameProvince } from './pickup';
describe('luật ghép học viên tỉnh vào buổi DAT', () => {
  const base = { studentId: 9, province: 'Trà Vinh', driverIds: [1], others: [] as { studentId: number; province: unknown }[] };
  it('buổi trống, học viên khác chạy DAT: ghép được', () => { expect(pairingErrors(base)).toEqual([]); });
  it('không ghép vào buổi DAT của chính người được rước', () => {
    expect(pairingErrors({ ...base, driverIds: [9] })).toEqual(['Học viên cần rước đang chạy DAT trong chính buổi này, không ghép rước vào buổi của mình.']);
  });
  it('tối đa 2 học viên, cùng tỉnh (không phân biệt dấu, chữ "Tỉnh")', () => {
    expect(PICKUP_MAX_PER_DAT).toBe(2);
    expect(pairingErrors({ ...base, others: [{ studentId: 5, province: 'tỉnh Trà Vinh' }] })).toEqual([]);
    expect(pairingErrors({ ...base, others: [{ studentId: 5, province: 'Tra Vinh' }, { studentId: 6, province: 'Trà Vinh' }] })).toEqual(['Buổi DAT đã rước đủ 2 học viên.']);
    expect(pairingErrors({ ...base, others: [{ studentId: 5, province: 'Bến Tre' }] })).toEqual(['Buổi DAT đang rước học viên ở Bến Tre; mỗi buổi chỉ rước học viên cùng tỉnh.']);
  });
  it('chính học viên đang xét không tính là "người khác" (kiểm tra lại khi đã ghép)', () => {
    expect(pairingErrors({ ...base, others: [{ studentId: 9, province: 'Trà Vinh' }, { studentId: 5, province: 'Trà Vinh' }] })).toEqual([]);
  });
  it('so tỉnh', () => { expect(sameProvince('Cần Thơ', 'can tho')).toBe(true); expect(sameProvince('TP. Cần Thơ', 'Cần Thơ')).toBe(true); expect(sameProvince('Vĩnh Long', 'Long An')).toBe(false); });
});

describe('đợt 2: dòng thời gian 2 chặng, giờ học thật, câu chữ cho học viên', () => {
  it('chặng đi trước, chặng về sau; chặng về thứ hai cùng tỉnh đi chung chuyến', () => {
    const t = rideTimeline(toMinutes('11:00'), [
      { id: 5, chieu: 've', extra: 200, province: 'Trà Vinh' }, { id: 6, chieu: 've', extra: 10, province: 'Trà Vinh' }, { id: 4, chieu: 'di', extra: 200, province: 'Trà Vinh' },
    ]);
    expect(t.get(4)).toEqual({ gioDon: '12:40', gioVe: '14:20', gioTra: '' });
    expect(t.get(5)).toEqual({ gioDon: '14:20', gioVe: '', gioTra: '16:00' });
    expect(t.get(6)).toEqual({ gioDon: '14:20', gioVe: '', gioTra: '16:10' });
  });
  it('giờ học thật = giờ đang lưu − tổng phút rước; không có rước thì giữ nguyên', () => {
    expect(lessonEnd('07:30', '14:20', 290)).toBe('09:30');
    expect(lessonEnd('07:30', '11:00', 0)).toBe('11:00');
    expect(lessonEnd('07:30', '08:00', 999)).toBe('08:00');   // dữ liệu lạ: không trả giờ trước giờ bắt đầu
  });
  it('chặng về: xe xuất phát trước giờ học xong là trễ', () => {
    expect(returnLate('17:00', '17:30')).toBe(true); expect(returnLate('17:30', '17:30')).toBe(false); expect(returnLate('09:00', null)).toBe(false);
  });
  it('câu chữ cho học viên tự chọn: không lộ tỉnh học viên khác, thiếu xe', () => {
    expect(publicReasons(['Buổi DAT đang rước học viên ở Bến Tre; mỗi buổi chỉ rước học viên cùng tỉnh.', NO_VEHICLE_REASON])).toEqual([PUBLIC_FULL]);
    expect(publicReasons(['Học viên cần rước đang chạy DAT trong chính buổi này, không ghép rước vào buổi của mình.'])).toEqual([PUBLIC_OWN]);
    expect(PUBLIC_NONE).toContain('Zalo');
  });
  it('tin chặng về cho học viên và dòng chặng về trong tin thầy', () => {
    expect(studentReturnMessage({ kind: 'san_tho', date: '2027-01-02', teacherName: 'Chín', address: 'Ấp 1', departAt: '19:30', dropAt: '21:10', plate: '65C-1' }).message).toMatch(/Thầy Chín \(xe 65C-1\) chở bạn về Ấp 1[\s\S]*19:30[\s\S]*21:10/);
    expect(teacherPickupMessage('2027-01-02', '17:30', '22:50', [{ studentName: 'P', kind: 'san_tho', address: 'Ấp 1', chieu: 've', pickupAt: '19:30', dropAt: '21:10' }]).message).toContain('chở về sau sân thô');
  });
});
