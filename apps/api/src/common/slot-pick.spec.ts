import { orderByLoad } from './slot-pick';

describe('orderByLoad', () => {
  const load = new Map([[1, 5], [2, 1], [3, 1]]);
  it('giáo viên ít buổi hơn đứng trước, hòa thì mã nhỏ hơn', () => {
    expect(orderByLoad([{ teacher: 1 }, { teacher: 3 }, { teacher: 2 }], load).map((c) => c.teacher)).toEqual([2, 3, 1]);
  });
  it('người chưa có buổi nào tính là 0 buổi', () => {
    expect(orderByLoad([{ teacher: 1 }, { teacher: 9 }], load).map((c) => c.teacher)).toEqual([9, 1]);
  });
  it('buổi nhóm đã có luôn đứng trước dù giáo viên đó nhiều buổi hơn', () => {
    expect(orderByLoad([{ teacher: 2 }, { teacher: 1, group: true }], load).map((c) => c.teacher)).toEqual([1, 2]);
  });
  it('không đổi mảng đầu vào; kết quả không phụ thuộc thứ tự đầu vào; rỗng thì rỗng', () => {
    const a = [{ teacher: 1 }, { teacher: 3 }, { teacher: 2 }];
    expect(orderByLoad(a, load).map((c) => c.teacher)).toEqual(orderByLoad([...a].reverse(), load).map((c) => c.teacher));
    expect(a.map((c) => c.teacher)).toEqual([1, 3, 2]);
    expect(orderByLoad([], load)).toEqual([]);
  });
});
