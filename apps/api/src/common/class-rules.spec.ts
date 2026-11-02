import { classTeacherIds, normalizeTeacherPick, teacherIssues, teacherNames, validateClass } from './class-rules';

const ctx = (o: any = {}) => ({ openLicenses: ['B', 'C'], courseLicense: 'B', existing: null, ...o });
const ok = { ten_lop: 'B-01', course_id: 1, ngay_khai_giang: '2026-11-01', ngay_ket_thuc: '2027-02-01', si_so_toi_da: '30', exam_parts: ['ly_thuyet', 'sa_hinh'], gio_lt: '0', gio_th: '0', gio_mp: '0', km_th: '0', trang_thai: 'Đang mở' };
const err = (i: any, c: any = ctx()) => { const r = validateClass({ ...ok, ...i }, c); return r.ok ? null : r.error; };

describe('validateClass (biz_validate_class)', () => {
  it('hợp lệ → giá trị đã chuẩn hóa', () => {
    const r = validateClass(ok, ctx()); expect(r.ok).toBe(true);
    expect((r as any).value).toMatchObject({ name: 'B-01', grade: 'B', from: '2026-11-01', to: '2027-02-01', size: 30, parts: ['ly_thuyet', 'sa_hinh'], status: 'Đang mở' });
    expect((validateClass({ ...ok, trang_thai: 'lạ', ngay_ket_thuc: '' }, ctx()) as any).value).toMatchObject({ status: 'Đang mở', to: null });
  });
  it('lỗi theo đúng thứ tự và câu chữ gốc', () => {
    expect(err({ ten_lop: ' ' })).toBe('Vui lòng nhập Tên lớp.');
    expect(err({}, ctx({ courseLicense: null }))).toBe('Chọn khóa học cho lớp (hạng và nội dung học lấy theo khóa).');
    expect(err({}, ctx({ courseLicense: 'D' }))).toBe('Chọn hạng từ khóa học đã mở.');
    expect(err({ ngay_khai_giang: '' })).toBe('Vui lòng kiểm tra ngay_khai_giang.');
    expect(err({ ngay_khai_giang: '2026-02-30' })).toBe('Ngày không hợp lệ: ngay_khai_giang.');
    expect(err({ ngay_ket_thuc: '2026-10-31' })).toBe('Ngày kết thúc lớp phải từ ngày khai giảng trở đi.');
    for (const s of ['', '0', '10000', '1.5', 'x']) expect(err({ si_so_toi_da: s })).toBe('Sĩ số tối đa phải từ 1–9999.');
    for (const g of ['-1', '100001', 'abc', '']) expect(err({ gio_lt: g })).toBe('Chỉ tiêu đào tạo không hợp lệ.');
    expect(err({ exam_parts: [] })).toBe('Chọn ít nhất một phần sát hạch hợp lệ.');
    expect(err({ exam_parts: ['khac'] })).toBe('Chọn ít nhất một phần sát hạch hợp lệ.');
  });
  it('sửa lớp: sĩ số, đổi hạng, khóa chỉ tiêu khi đã vận hành', () => {
    const ex = (o: any = {}) => ctx({ existing: { grade: 'B', students: 5, inTraining: 0, signed: 0, req: { gio_lt: 0, gio_th: 0, gio_mp: 0, km_th: 0 }, parts: [], ...o } });
    expect(err({ si_so_toi_da: '4' }, ex())).toBe('Sĩ số tối đa thấp hơn số học viên hiện tại.');
    expect(err({}, { ...ex(), courseLicense: 'C' })).toBe('Lớp đã có học viên không được đổi hạng; tạo lớp mới.');
    expect(err({}, ex({ students: 0 }))).toBeNull();
    expect(err({ gio_lt: '10' }, ex({ signed: 1 }))).toBe('Lớp đã vận hành/ký hợp đồng: không đổi chỉ tiêu hồi tố. Tạo lớp mới và chuyển qua phụ lục.');
    expect(err({ exam_parts: ['ly_thuyet'] }, ex({ signed: 1, parts: ['ly_thuyet', 'sa_hinh'] }))).toBe('Không đổi phần thi hồi tố cho lớp đã vận hành.');
    expect(err({}, ex({ signed: 1, parts: ['ly_thuyet', 'sa_hinh'] }))).toBeNull();
    expect(err({ gio_lt: '10' }, ex({ inTraining: 2 }))).toBeNull(); // đang học nhưng chưa có chỉ tiêu cũ → được đổi
    expect(err({ gio_lt: '10' }, ex({ inTraining: 2, req: { gio_lt: 5, gio_th: 0, gio_mp: 0, km_th: 0 } }))).toMatch(/không đổi chỉ tiêu hồi tố/);
    expect(err({}, ctx({ openLicenses: [], existing: { grade: 'B', students: 0, inTraining: 0, signed: 0, req: { gio_lt: 0, gio_th: 0, gio_mp: 0, km_th: 0 }, parts: [] } }))).toBeNull(); // hạng cũ vẫn giữ được dù khóa đã đóng
  });
});

describe('teacherIssues (staff-rules.php)', () => {
  const t = (o: any = {}) => ({ exists: true, type: '', workStatus: '', start: '', end: '', permitExpiry: '', licenseExpiry: '', specialty: '', ...o });
  it('để trống thì cho phép; khai báo sai/hết hạn thì chặn', () => {
    expect(teacherIssues(t(), 'Thực hành', 'B', '2026-11-01')).toEqual([]);
    expect(teacherIssues(t({ exists: false }), 'Lý thuyết', 'B', '2026-11-01')).toEqual(['Giáo viên không hợp lệ.']);
    expect(teacherIssues(t({ type: 'Lý thuyết' }), 'Thực hành', 'B', '2026-11-01')).toEqual(['Chuyên môn giáo viên không phù hợp.']);
    expect(teacherIssues(t({ type: 'Cả hai', workStatus: 'Tạm nghỉ' }), 'Lý thuyết', 'B', '2026-11-01')).toEqual(['Giáo viên đang tạm ngưng/ngừng công tác.']);
    expect(teacherIssues(t({ start: '2026-12-01' }), 'Lý thuyết', 'B', '2026-11-01')).toEqual(['Ngày dạy ngoài thời gian công tác.']);
    expect(teacherIssues(t({ permitExpiry: '2026-10-01' }), 'Thực hành', 'B', '2026-11-01')).toEqual(['Giấy phép/GPLX đã hết hạn tại ngày dạy.']);
    expect(teacherIssues(t({ permitExpiry: '2026-10-01' }), 'Lý thuyết', 'B', '2026-11-01')).toEqual([]); // chỉ xét GPLX với thực hành
    expect(teacherIssues(t({ specialty: 'C, D' }), 'Thực hành', 'B', '2026-11-01')).toEqual(['Chuyên môn phải khai báo mã hạng được dạy, phân cách bằng dấu phẩy.']);
    expect(teacherIssues(t({ specialty: 'B; C' }), 'Thực hành', 'B', '2026-11-01')).toEqual([]);
  });
});

describe('giáo viên của lớp', () => {
  it('classTeacherIds gộp người mặc định', () => {
    expect(classTeacherIds([{ staffId: 2, kind: 'lt' }, { staffId: 3, kind: 'th' }], { lt: 9, th: 3 })).toEqual([9, 2, 3]);
    expect(classTeacherIds([{ staffId: 2, kind: 'lt' }, { staffId: 3, kind: 'th' }], {}, 'th')).toEqual([3]);
  });
  it('normalizeTeacherPick', () => {
    const valid = new Set([2, 3, 4]);
    expect(normalizeTeacherPick(['2', '3', '3', '99', 'x'], '4', valid)).toEqual({ ids: [2, 3], def: 2 });
    expect(normalizeTeacherPick(['3'], '3', valid)).toEqual({ ids: [3], def: 3 });
    expect(normalizeTeacherPick('rác', '3', valid)).toEqual({ ids: [], def: 0 });
  });
  it('teacherNames', () => { expect(teacherNames(['A', 'B'], ['C'])).toBe('LT: A, B · TH: C'); expect(teacherNames([], [])).toBe('—'); expect(teacherNames([], ['C'])).toBe('TH: C'); });
});
