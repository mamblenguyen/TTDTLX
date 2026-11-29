import { InboxSection, inboxTotal, needsTeacherReport, orderSections, remindText } from './inbox';

const sec = (key: string, tone: InboxSection['tone'], count: number): InboxSection => ({ key, title: key, tone, count, hint: '', items: [] });

describe('Việc hôm nay: sắp xếp và đếm', () => {
  it('bỏ mục không có việc; việc gấp (đỏ) lên trước, cùng mức giữ thứ tự khai báo', () => {
    const o = orderSections([sec('a', 'info', 3), sec('b', 'warn', 0), sec('c', 'bad', 1), sec('d', 'warn', 2), sec('e', 'bad', 4)]);
    expect(o.map((s) => s.key)).toEqual(['c', 'e', 'd', 'a']);
    expect(inboxTotal(o)).toBe(10);
  });
  it('danh sách rỗng thì tổng bằng 0', () => { expect(orderSections([])).toEqual([]); expect(inboxTotal([])).toBe(0); });
});
describe('Việc hôm nay: buổi nào cần giáo viên báo cáo', () => {
  it('thực hành (sa hình, DAT, thi thử) cần; sân thô, lý thuyết, thi, mô phỏng không', () => {
    expect(needsTeacherReport({ type: 'Thực hành', category: 'sa_hinh' })).toBe(true);
    expect(needsTeacherReport({ type: 'Thực hành', category: 'duong_truong' })).toBe(true);
    expect(needsTeacherReport({ type: 'Thực hành', category: null })).toBe(true);
    expect(needsTeacherReport({ type: 'Thực hành', category: 'san_tho' })).toBe(false);
    expect(needsTeacherReport({ type: 'Lý thuyết', category: 'ly_thuyet' })).toBe(false);
    expect(needsTeacherReport({ type: 'Thi', category: 'thi' })).toBe(false);
    expect(needsTeacherReport({ type: 'Mô phỏng', category: 'cam_ung' })).toBe(false);
  });
});
describe('Việc hôm nay: nội dung nhắc giáo viên', () => {
  it('DAT nhắc nhập giờ, km, giờ tối và ảnh; buổi khác nhắc điểm danh', () => {
    const dat = remindText({ date: '2026-11-28', start: '13:00', end: '17:00', dat: true, students: ['An', 'Bình'] });
    expect(dat.title).toContain('DAT'); expect(dat.message).toContain('28/11/2026'); expect(dat.message).toContain('An, Bình'); expect(dat.message).toContain('ảnh');
    const sh = remindText({ date: '2026-11-28', start: '08:00', end: '10:00', dat: false, students: [] });
    expect(sh.title).toContain('điểm danh'); expect(sh.message).not.toContain('()');
  });
  it('rút gọn khi nhiều học viên', () => { expect(remindText({ date: '2026-01-02', start: '08:00', end: '09:00', dat: false, students: ['1', '2', '3', '4'] }).message).toContain('1, 2, 3…'); });
});
