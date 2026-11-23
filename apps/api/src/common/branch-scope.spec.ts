import { defaultBranchId, resolveBranchScope } from './branch-scope';

const B = [{ id: 3, status: 'hoat_dong' }, { id: 5, status: 'hoat_dong' }, { id: 9, status: 'ngung' }];
const r = (o: Partial<Parameters<typeof resolveBranchScope>[0]>) => resolveBranchScope({ branches: B, role: 'admin', superAdmin: false, userBranchIds: null, selected: [], ...o });

describe('resolveBranchScope', () => {
  it('chi nhánh mặc định = id nhỏ nhất', () => expect(defaultBranchId(B)).toBe(3));
  it('chưa có chi nhánh: không lọc (fail-open)', () => expect(resolveBranchScope({ branches: [], role: 'admin', superAdmin: false, userBranchIds: null, selected: [] })).toEqual({ ids: null, current: 0, allowed: null }));
  it('quản trị cấp cao: tất cả; chọn 1 chi nhánh thì lọc và gán bản ghi mới vào đó', () => {
    expect(r({ superAdmin: true })).toEqual({ ids: null, current: 3, allowed: null });
    expect(r({ superAdmin: true, selected: [5] })).toEqual({ ids: [5], current: 5, allowed: null });
    expect(r({ superAdmin: true, selected: [3] }).ids).toEqual([3, 0]);
    expect(r({ superAdmin: true, selected: [3, 5, 9] }).ids).toBeNull();
  });
  it('quản trị viên chưa cấu hình = chi nhánh mặc định (gồm dữ liệu chưa gán)', () => expect(r({})).toEqual({ ids: [3, 0], current: 3, allowed: [3] }));
  it('quản trị viên bị giới hạn không chọn được chi nhánh ngoài phạm vi', () => {
    expect(r({ userBranchIds: [5], selected: [3] })).toEqual({ ids: [5], current: 5, allowed: [5] });
    expect(r({ userBranchIds: [3, 5], selected: [] }).ids).toEqual([3, 5, 0]);
    expect(r({ userBranchIds: [3, 5], selected: [5] }).ids).toEqual([5]);
  });
  it('Sắp lịch như quản trị viên bị giới hạn', () => expect(r({ role: 'sap_lich', userBranchIds: [5] }).ids).toEqual([5]));
  it('giáo viên và học viên không lọc theo chi nhánh', () => {
    expect(r({ role: 'giao_vien', userBranchIds: [5] })).toEqual({ ids: null, current: 5, allowed: null });
    expect(r({ role: 'hoc_vien' }).ids).toBeNull();
  });
  it('chi nhánh không tồn tại trong cấu hình bị bỏ qua', () => expect(r({ userBranchIds: [77] }).ids).toEqual([3, 0]));
});
