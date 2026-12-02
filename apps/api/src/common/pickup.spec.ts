import { teacherTitle, cleanProvince, extraError, needsPickup, normExtra, pickupKindOfSession, shiftEnd, studentPickupMessage, teacherPickupMessage } from './pickup';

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
  it('thời gian đi rước hợp lệ từ 15 đến 360 phút', () => {
    expect(extraError(90)).toBeNull(); expect(extraError(10)).not.toBeNull(); expect(extraError(400)).not.toBeNull();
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
});
