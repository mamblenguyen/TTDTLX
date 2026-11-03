import { addMonth, buildGrid, cellRowspan, flowNum, monday, monthEnd, offDays } from './teacher-load';

const slot = (o: any) => ({ slotType: 'unavailable', timeFrom: '06:00', timeTo: '20:00', dateFrom: '2026-03-01', dateTo: '2026-03-31', weekdays: null, status: 'approved', ...o });

describe('giờ dạy giáo viên (teacher-load.php)', () => {
  it('ngày/tháng', () => {
    expect(monday('2026-03-05')).toBe('2026-03-02'); expect(monday('2026-03-08')).toBe('2026-03-02');
    expect(monthEnd('2026-02-10')).toBe('2026-02-28'); expect(addMonth('2026-01-31', 1)).toBe('2026-02-28'); expect(addMonth('2026-01-15', -1)).toBe('2025-12-15');
  });
  it('lưới: buổi 09:30–11:00 chiếm giờ 9, 10; nghỉ → off; rowspan', () => {
    const g = buildGrid(['2026-03-02'], [{ id: 5, date: '2026-03-02', start: '09:30', end: '11:00', type: 'Thực hành', className: 'B-01' }], [slot({ timeFrom: '14:00', timeTo: '16:00' })]);
    const col = g['2026-03-02'];
    expect(col[8].state).toBe('free'); expect(col[9]).toMatchObject({ state: 'busy', session: 5, text: 'B-01 · Thực hành' }); expect(col[10].state).toBe('busy'); expect(col[11].state).toBe('free');
    expect(col[14].state).toBe('off'); expect(col[15].state).toBe('off'); expect(col[16].state).toBe('free');
    expect([cellRowspan(col, 9), cellRowspan(col, 10), cellRowspan(col, 8)]).toEqual([2, 0, 1]);
  });
  it('khung nhận dạy khai báo: ngoài khung là off', () => {
    const g = buildGrid(['2026-03-02'], [], [slot({ slotType: 'available', timeFrom: '08:00', timeTo: '10:00' })]);
    expect([g['2026-03-02'][7].state, g['2026-03-02'][8].state, g['2026-03-02'][10].state]).toEqual(['off', 'free', 'off']);
  });
  it('ngày nghỉ cả ngày theo thứ', () => {
    const s = offDays([slot({ weekdays: '1' }), slot({ timeTo: '12:00', dateFrom: '2026-03-10', dateTo: '2026-03-10' })], '2026-03-01', '2026-03-15');
    expect([...s]).toEqual(['2026-03-02', '2026-03-09']);
  });
  it('số kiểu Việt', () => { expect([flowNum(2), flowNum(1.5), flowNum(1234.25), flowNum(0)]).toEqual(['2', '1,5', '1.234,25', '0']); });
});
