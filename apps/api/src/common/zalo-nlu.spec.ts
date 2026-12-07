import { parseSchedule } from './zalo-nlu';

const TODAY = '2026-12-07';   // Thứ 2
const p = (s: string) => parseSchedule(s, TODAY);

describe('zalo-nlu: đọc câu tự do theo luật', () => {
  it('câu mẫu: môn + ngày + giờ', () => {
    expect(p('tôi học sa hình vào ngày 18/12 lúc 9h')).toEqual({ found: true, cat: 'sa_hinh', date: '2026-12-18', time: '09:00' });
  });
  it('các cách viết ngày', () => {
    expect(p('sa hinh 18/12/2026').date).toBe('2026-12-18');
    expect(p('sa hình 18-12-26').date).toBe('2026-12-18');
    expect(p('ngày 18 tháng 12').date).toBe('2026-12-18');
    expect(p('ngày 18').date).toBe('2026-12-18');
    expect(p('hôm nay').date).toBe('2026-12-07');
    expect(p('mai').date).toBe('2026-12-08');
    expect(p('ngày mai 9h').date).toBe('2026-12-08');
    expect(p('ngày kia').date).toBe('2026-12-09');
  });
  it('thứ trong tuần: lần gần nhất kể từ ngày mai; tuần sau; tuần này', () => {
    expect(p('thứ 6').date).toBe('2026-12-11');
    expect(p('thứ 2').date).toBe('2026-12-14');          // hôm nay là thứ 2 → thứ 2 tuần sau
    expect(p('chủ nhật').date).toBe('2026-12-13');
    expect(p('tuần sau thứ 5').date).toBe('2026-12-17');
    expect(p('thứ 6 tuần này').date).toBe('2026-12-11');
  });
  it('không ghi năm: tháng đã qua → năm sau; cùng tháng mà đã qua → quá khứ; ngày không có thật', () => {
    expect(p('5/1').date).toBe('2027-01-05');
    expect(p('5/12')).toMatchObject({ date: '2026-12-05', dateIssue: 'past' });
    expect(p('1/1/2020').dateIssue).toBe('past');
    expect(p('30/2').dateIssue).toBe('invalid');
    expect(p('32/12').dateIssue).toBe('invalid');
    expect(p('ngày 45').dateIssue).toBe('invalid');
  });
  it('giờ: 9h, 9h30, 9:30, 9 giờ, rưỡi, lúc 9', () => {
    expect(p('9h').time).toBe('09:00');
    expect(p('9h30').time).toBe('09:30');
    expect(p('9:30').time).toBe('09:30');
    expect(p('9 giờ').time).toBe('09:00');
    expect(p('9 giờ rưỡi').time).toBe('09:30');
    expect(p('lúc 9').time).toBe('09:00');
    expect(p('7g').time).toBe('07:00');
  });
  it('sáng / chiều / tối và giờ nhỏ trong giờ học hiểu là buổi chiều', () => {
    expect(p('9h tối').time).toBe('21:00');
    expect(p('3h chiều').time).toBe('15:00');
    expect(p('chiều 2h').time).toBe('14:00');
    expect(p('2h').time).toBe('14:00');
    expect(p('9h sáng').time).toBe('09:00');
    expect(p('12h').time).toBe('12:00');
    expect(p('25h').time).toBeUndefined();
  });
  it('các môn; DAT chỉ nhận khi viết hoa (vì "dat" không dấu trùng với "đặt")', () => {
    expect(p('học sân thô').cat).toBe('san_tho');
    expect(p('thi thử').cat).toBe('thi_thu');
    expect(p('đường trường').cat).toBe('duong_truong');
    expect(p('chạy DAT').cat).toBe('duong_truong');
    expect(p('đặt lịch học').cat).toBeUndefined();
    expect(p('dat lich').cat).toBeUndefined();
  });
  it('không nhận nhầm: câu không liên quan, số điện thoại, "12 học"', () => {
    expect(p('học phí còn bao nhiêu').found).toBe(false);
    expect(p('xin chào').found).toBe(false);
    expect(p('0901234567').found).toBe(false);
    expect(p('0901.234.567').found).toBe(false);
    expect(p('em có 12 học viên').time).toBeUndefined();
    expect(p('').found).toBe(false);
  });
  it('thiếu thông tin vẫn trả phần đã hiểu', () => {
    expect(p('tôi muốn học sa hình')).toEqual({ found: true, cat: 'sa_hinh' });
    expect(p('sa hình ngày 18/12')).toEqual({ found: true, cat: 'sa_hinh', date: '2026-12-18' });
    expect(p('lúc 9h')).toEqual({ found: true, time: '09:00' });
  });
});

describe('zalo-nlu: "tôi/tối" và "sang/sáng"', () => {
  it('"tôi" là đại từ, không phải buổi tối', () => {
    expect(parseSchedule('tôi học sa hình lúc 9h', '2026-12-07').time).toBe('09:00');
    expect(parseSchedule('toi hoc sa hinh luc 9h', '2026-12-07').time).toBe('09:00');
  });
  it('"tối" có dấu hoặc ngay sau giờ thì là buổi tối', () => {
    expect(parseSchedule('tối 8h', '2026-12-07').time).toBe('20:00');
    expect(parseSchedule('8h toi', '2026-12-07').time).toBe('20:00');
  });
  it('"sang" trong "đổi sang" không phải buổi sáng', () => {
    expect(parseSchedule('doi sang 12h', '2026-12-07').time).toBe('12:00');
    expect(parseSchedule('9h sang', '2026-12-07').time).toBe('09:00');
  });
});
