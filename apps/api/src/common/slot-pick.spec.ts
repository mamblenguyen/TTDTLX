import { pickLeastLoaded } from './slot-pick';

describe('pickLeastLoaded', () => {
  const load = new Map([[1, 5], [2, 1], [3, 1]]);
  it('chọn giáo viên ít buổi nhất, hòa thì mã nhỏ hơn', () => {
    expect(pickLeastLoaded([{ teacher: 1 }, { teacher: 2 }, { teacher: 3 }], load)?.teacher).toBe(2);
    expect(pickLeastLoaded([{ teacher: 3 }, { teacher: 2 }], load)?.teacher).toBe(2);
  });
  it('người chưa có buổi nào tính là 0 buổi', () => {
    expect(pickLeastLoaded([{ teacher: 1 }, { teacher: 9 }], load)?.teacher).toBe(9);
  });
  it('buổi nhóm đã có luôn được ưu tiên dù thầy đó nhiều buổi hơn', () => {
    expect(pickLeastLoaded([{ teacher: 2 }, { teacher: 1, group: true }], load)?.teacher).toBe(1);
    expect(pickLeastLoaded([{ teacher: 1, group: true }, { teacher: 2 }], load)?.teacher).toBe(1);
  });
  it('rỗng thì không có kết quả; kết quả không phụ thuộc thứ tự đầu vào', () => {
    expect(pickLeastLoaded([], load)).toBeUndefined();
    const a = [{ teacher: 1 }, { teacher: 3 }, { teacher: 2 }];
    expect(pickLeastLoaded(a, load)?.teacher).toBe(pickLeastLoaded([...a].reverse(), load)?.teacher);
  });
});
