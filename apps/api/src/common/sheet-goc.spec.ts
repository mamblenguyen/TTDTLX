import { gocCarTaken, gocCarsOf, gocReadable, gocRows, gocSlots, rangesIn, readGocTab, setGoc, vehiclesIn } from './sheet-goc';
import { chiLaBuoiHeThong } from '../sheets/sheet-goc.service';

describe('rangesIn: giờ ghi ở bất kỳ đâu trong ô', () => {
  it.each([
    ['DAT (7H30-17h30) Nguyễn Văn A', [['07:30', '17:30']]], ['DAT 7h30-17h30 Trần B', [['07:30', '17:30']]], ['SÂN THÔ (7H30-15H)', [['07:30', '15:00']]],
    ['Sân Thô 7h30 – 11h C', [['07:30', '11:00']]], ['13:00 đến 17:00', [['13:00', '17:00']]], ['7h30 - 17 Lê D', [['07:30', '17:00']]], ['7h30-5h30', [['07:30', '17:30']]], ['1h30-5h', [['13:30', '17:00']]],
    ['7h30-9h A\n9h30-11h B', [['07:30', '09:00'], ['09:30', '11:00']]],
    ['0945728277', []], ['19/04/2008', []], ['hẹn 85', []], ['Lớp B 12-13', []], ['7h30', []],
  ])('%s', (t, want) => expect(rangesIn(t)).toEqual(want));
});

const XE = [{ id: 1, plateNumber: '65C-211.48', name: 'VF5' }, { id: 2, plateNumber: '65A-559.30', name: 'VF5' }, { id: 3, plateNumber: '65C-177.30', name: 'VF3' }, { id: 4, plateNumber: '65A-348.36', name: 'VIOS' }, { id: 5, plateNumber: '65A-385.17', name: 'VELOZ' }, { id: 6, plateNumber: '65H-018.46', name: 'Xe tải' }];
describe('vehiclesIn: xe ghi ở dòng thứ tư của ngày', () => {
  it.each([['Vf5(30)', [2]], ['46', [6]], ['Xe ss 36', [4]], ['xe36', [4]], ['Veloz', [5]], ['Vf3', [3]], ['30', [2, 3]], ['65A-348.36', [4]], ['36, 46', [4, 6]], ['Vf5', [1, 2]]])('%s', (t, ids) => expect(vehiclesIn(t, XE).ids.sort()).toEqual(ids));
  it('không nhận ra thì nêu ra, không đoán', () => { expect(vehiclesIn('Xe tải Jac', XE)).toEqual({ ids: [], la: ['Xe tải Jac'] }); expect(vehiclesIn('65A-320.01', XE)).toEqual({ ids: [], la: ['65A-320.01'] }); });
});

describe('readGocTab', () => {
  const grid = [['', 'Buổi', 'Dũng', 'Lập', 'Phong'],
    ['T2 04/01', 'Sáng', 'DAT (7H30-17h30) Nguyễn Văn A', '', 'NGHỈ'], ['', 'Chiều', '', 'Cảm ứng', 'NGHỈ'], ['', 'Tối', '', '', ''], ['', 'Tối', 'Vf5(30)', '46', '36'],
    ['T3 05/01', 'Sáng', 'DAT Trần Văn B', '', ''], ['', 'Chiều', '', '', ''], ['', 'Tối', '', '', ''], ['', '', '', '', '']];
  const t = readGocTab(grid, [{ r1: 5, r2: 7, c1: 2, c2: 3 }], 2027, 1);
  const of = (n: string, d: string) => t.busy.filter((b) => b.teacher === n && b.date === d).map((b) => `${b.from}-${b.to}${b.leave ? ' nghi' : ''}`);
  it('ô Sáng ghi giờ tới chiều: bận tới hết giờ đó', () => expect(of('Dũng', '2027-01-04')).toEqual(['00:00-12:00', '07:30-17:30']));
  it('ô gộp: bận mọi buổi trong ô', () => expect(of('Dũng', '2027-01-05')).toEqual(['00:00-12:00', '12:00-17:30']));
  it('NGHỈ và ô chữ thường', () => { expect(of('Phong', '2027-01-04')).toEqual(['00:00-12:00 nghi', '12:00-17:30 nghi']); expect(of('Lập', '2027-01-04')).toEqual(['12:00-17:30']); });
  it('dòng xe không bị hiểu là thầy bận buổi tối', () => { expect(t.cars).toEqual([{ teacher: 'Dũng', date: '2027-01-04', text: 'Vf5(30)' }, { teacher: 'Lập', date: '2027-01-04', text: '46' }, { teacher: 'Phong', date: '2027-01-04', text: '36' }]); expect(t.dates).toEqual(['2027-01-04', '2027-01-05']); });
  it('không có dòng tiêu đề thì báo không đọc được', () => expect(readGocTab([['a']], [], 2027, 1).recognized).toBe(false));
});

describe('bản đọc dùng khi gợi ý', () => {
  afterEach(() => setGoc(null));
  it('xe của thầy khác không được dùng, trừ buổi thầy đó nghỉ', () => {
    const d = '2027-01-04';
    setGoc({ items: [{ teacherId: 1, date: d, from: '07:30', to: '17:30', text: 'DAT', leave: false, vehicleIds: [2] }, { teacherId: 3, date: d, from: '00:00', to: '12:00', text: 'NGHỈ', leave: true, vehicleIds: [] }], cars: new Map([[d, new Map([[2, [1]], [4, [3]]])]]), unread: new Set(['2027-01-09']) });
    expect(gocCarTaken(2, 9, d, '17:30', '20:30')).toBe(true); expect(gocCarTaken(2, 1, d, '17:30', '20:30')).toBe(false);
    expect(gocCarTaken(4, 9, d, '07:30', '11:00')).toBe(false); expect(gocCarTaken(4, 9, d, '13:00', '17:00')).toBe(true);
    expect(gocCarsOf(1, d)).toEqual([2]); expect(gocSlots(1, d)).toHaveLength(1); expect(gocRows(d).map((r) => r.vehicleId)).toEqual([2]);
    expect(gocReadable('2027-01-09')).toBe(false); expect(gocReadable(d)).toBe(true);
  });
  it('chưa bật: không chặn gì', () => { expect(gocSlots(1, '2027-01-04')).toEqual([]); expect(gocRows('2027-01-04')).toEqual([]); expect(gocCarTaken(1, 1, '2027-01-04', '07:30', '11:00')).toBe(false); expect(gocReadable('2027-01-04')).toBe(true); });
});

describe('ô chép lại buổi đã có trong hệ thống', () => {
  it('chỉ có học viên của buổi: không tính bận thêm', () => expect(chiLaBuoiHeThong('7h30-11h | Sân thô | Nguyễn Văn An | 01/01/2000 | B | 0900000001 | Xe 65A-111.11', ['Nguyễn Văn An'])).toBe(true));
  it('có thêm người khác, hoặc không có tên: vẫn bận', () => { expect(chiLaBuoiHeThong('DAT Nguyễn Văn An\nTrần Thị Bình', ['Nguyễn Văn An'])).toBe(false); expect(chiLaBuoiHeThong('DAT 7h30-11h', ['Nguyễn Văn An'])).toBe(false); });
});
