import { SECRET_MASK, diffRecord, fieldLabel, plain, snapshotChanges, unwrap } from './change-diff';

describe('so sánh thay đổi cho nhật ký', () => {
  it('đổi tên: ghi rõ cũ → mới, bỏ qua trường không đổi và nhiễu', () => {
    const before = { id: 1, fullName: 'Nguyễn Văn A', phone: '0901', status: 'Mới tiếp nhận', updatedAt: new Date('2026-01-01') };
    const ch = diffRecord(before, { fullName: 'Nguyễn Văn B', phone: '0901', updatedAt: new Date() });
    expect(ch).toEqual([{ field: 'fullName', from: 'Nguyễn Văn A', to: 'Nguyễn Văn B' }]);
    expect(fieldLabel('fullName')).toBe('Họ tên');
  });
  it('ngày so theo giá trị, không theo đối tượng; {set} được bóc', () => {
    const b = { dob: new Date('2000-01-02T00:00:00.000Z') };
    expect(diffRecord(b, { dob: new Date('2000-01-02T00:00:00.000Z') })).toEqual([]);
    expect(diffRecord(b, { dob: { set: new Date('2001-03-04T00:00:00.000Z') } })).toEqual([{ field: 'dob', from: '2000-01-02', to: '2001-03-04' }]);
    expect(unwrap({ increment: 1 })).toBeUndefined();
    expect(diffRecord({ n: 1 }, { n: { increment: 2 } })).toEqual([]);
  });
  it('JSON dạng đối tượng so sánh sâu một cấp', () => {
    const ch = diffRecord({ data: { ghi_chu: 'a', gks_so: '1' } }, { data: { ghi_chu: 'b', gks_so: '1', moi: 'x' } });
    expect(ch).toEqual([{ field: 'data.ghi_chu', from: 'a', to: 'b' }, { field: 'data.moi', from: null, to: 'x' }]);
    expect(fieldLabel('data.ghi_chu')).toBe('data › ghi_chu');
  });
  it('mật khẩu không bao giờ lộ giá trị; CCCD chỉ giữ 4 số cuối', () => {
    const ch = diffRecord({ passwordHash: 'abc', cccd: '092200012345' }, { passwordHash: 'xyz', cccd: '092200099999' });
    expect(ch[0]).toEqual({ field: 'passwordHash', from: SECRET_MASK, to: SECRET_MASK });
    expect(ch[1]).toEqual({ field: 'cccd', from: '••••••••2345', to: '••••••••9999' });
    expect(JSON.stringify(ch)).not.toContain('abc');
  });
  it('bản ghi mới / vừa xóa: chỉ liệt kê trường có giá trị', () => {
    expect(snapshotChanges({ id: 5, fullName: 'An', note: null, phone: '' }, 'to')).toEqual([{ field: 'fullName', from: null, to: 'An' }]);
    expect(snapshotChanges({ id: 5, fullName: 'An' }, 'from')).toEqual([{ field: 'fullName', from: 'An', to: null }]);
  });
  it('giá trị dài bị cắt, số thập phân thành chuỗi', () => {
    expect(String(plain('x'.repeat(400))).length).toBe(301);
    expect(plain({ toFixed: () => '', toString: () => '8000000' })).toBe('8000000');
  });
});
