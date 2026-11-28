import { CHECKLIST_LABELS, checklistComplete, paidAmount, studentChanges, studentChecklist, studentFingerprint, studentTransition, STUDENT_STATUS_LIST } from './student-rules';

describe('studentTransition (port students.php)', () => {
  it('giữ nguyên trạng thái luôn hợp lệ; trạng thái lạ luôn sai', () => {
    for (const s of STUDENT_STATUS_LIST) expect(studentTransition(s, s)).toBe(true);
    expect(studentTransition('Đang học', 'Không tồn tại')).toBe(false);
  });
  it('phải đi đúng trình tự tiếp nhận → duyệt → đang học', () => {
    expect(studentTransition('', 'Mới tiếp nhận')).toBe(true);
    expect(studentTransition('', 'Đang học')).toBe(true);   // vào học ngay khi tạo
    expect(studentTransition('Mới tiếp nhận', 'Đang học')).toBe(true);   // một lần lưu, không cần qua Đã duyệt
    expect(studentTransition('Mới tiếp nhận', 'Đã duyệt hồ sơ')).toBe(true);
    expect(studentTransition('Đã duyệt hồ sơ', 'Đang học')).toBe(true);
    expect(studentTransition('Đang học', 'Đã cấp GPLX')).toBe(false);
  });
  it('chuỗi kết thúc: Chờ thi → Đã thi đạt → Đã cấp GPLX → chỉ còn Lưu trữ', () => {
    expect(studentTransition('Chờ thi', 'Đã thi đạt')).toBe(true);
    expect(studentTransition('Đã thi đạt', 'Đã cấp GPLX')).toBe(true);
    expect(studentTransition('Đã cấp GPLX', 'Đang học')).toBe(false);
    expect(studentTransition('Đã cấp GPLX', 'Lưu trữ')).toBe(true);
  });
  it('khôi phục từ Lưu trữ và trạng thái chưa biết dùng quy tắc mặc định', () => {
    expect(studentTransition('Lưu trữ', 'Đã cấp GPLX')).toBe(true);
    expect(studentTransition('Lưu trữ', 'Đang học')).toBe(false);
    expect(studentTransition('Trạng thái cũ lạ', 'Chờ bổ sung')).toBe(true);
    expect(studentTransition('Trạng thái cũ lạ', 'Đang học')).toBe(false);
  });
});

describe('studentChecklist', () => {
  const ok = { cccd: '079123456789', dob: '2000-01-01', phone: '0900', address: 'HCM', licenseClass: 'B', hasPhoto: true };
  it('đủ 6 điều kiện', () => { const c = studentChecklist(ok, '2026-10-30'); expect(Object.keys(c)).toEqual([...CHECKLIST_LABELS]); expect(checklistComplete(c)).toBe(true); });
  it('CCCD phải đúng 12 chữ số; người nước ngoài dùng số giấy tờ cư trú', () => {
    expect(studentChecklist({ ...ok, cccd: '12345678901' }, '2026-10-30')['CCCD / giấy tờ cư trú']).toBe(false);
    expect(studentChecklist({ ...ok, cccd: '0791234567890' }, '2026-10-30')['CCCD / giấy tờ cư trú']).toBe(false);
    expect(studentChecklist({ ...ok, cccd: '', foreign: true, residenceNo: ' TT-1 ' }, '2026-10-30')['CCCD / giấy tờ cư trú']).toBe(true);
    expect(studentChecklist({ ...ok, cccd: '079123456789', foreign: true, residenceNo: '  ' }, '2026-10-30')['CCCD / giấy tờ cư trú']).toBe(false);
  });
  it('ngày sinh phải hợp lệ và trước hôm nay; thiếu ảnh/địa chỉ/SĐT/hạng thì rớt', () => {
    expect(studentChecklist({ ...ok, dob: '2026-10-30' }, '2026-10-30')['Ngày sinh']).toBe(false);
    expect(studentChecklist({ ...ok, dob: '2026-02-30' }, '2026-10-30')['Ngày sinh']).toBe(false);
    expect(studentChecklist({ ...ok, dob: null }, '2026-10-30')['Ngày sinh']).toBe(false);
    const c = studentChecklist({ cccd: '079123456789', dob: '2000-01-01' }, '2026-10-30');
    expect(c['Số điện thoại'] || c['Địa chỉ'] || c['Hạng đăng ký'] || c['Ảnh thẻ']).toBe(false); expect(checklistComplete(c)).toBe(false);
  });
});

describe('paidAmount (tong_da_dong)', () => {
  it('có số dư đầu kỳ: cộng phiếu thu', () => { expect(paidAmount(1000, 500, 2, 0)).toBe(1500); expect(paidAmount('2000', 0, 0, 999)).toBe(2000); expect(paidAmount(0, 300, 1, 0)).toBe(300); });
  it('không có số dư đầu kỳ: có phiếu thì tổng phiếu, chưa có phiếu thì số cũ', () => {
    expect(paidAmount(null, 700, 2, 100)).toBe(700); expect(paidAmount(undefined, 0, 0, 100)).toBe(100); expect(paidAmount('', 0, 0, '250.5')).toBe(250.5); expect(paidAmount(null, 0, 0, null)).toBe(0);
  });
});

describe('studentFingerprint / studentChanges', () => {
  it('ổn định, nhạy với tên và từng trường, không phụ thuộc thứ tự khóa', () => {
    const a = studentFingerprint('A', { x: 1, y: 'z' });
    expect(studentFingerprint('A', { y: 'z', x: 1 })).toBe(a); expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(studentFingerprint('B', { x: 1, y: 'z' })).not.toBe(a); expect(studentFingerprint('A', { x: 2, y: 'z' })).not.toBe(a);
    expect(studentFingerprint('A', { x: null, y: undefined })).toBe(studentFingerprint('A', { x: '', y: '' }));
  });
  it('chỉ ghi lại lớp / hạng / trạng thái khi đổi', () => {
    expect(studentChanges({ classId: 1, licenseClass: 'B', status: 'Đang học' }, { classId: 1, licenseClass: 'B', status: 'Đang học' })).toEqual({});
    expect(studentChanges({ classId: null, licenseClass: 'B', status: 'Đang học' }, { classId: 2, licenseClass: 'B', status: 'Lưu trữ' })).toEqual({ 'Lớp': { from: '', to: 2 }, 'Trạng thái': { from: 'Đang học', to: 'Lưu trữ' } });
  });
});
