import { licenseCovers, teacherDocumentList, teacherItems } from './teacher-rules';

describe('teacher-rules (legal-rules.php)', () => {
  it('licenseCovers: hạng cao bao gồm hạng thấp; nhiều hạng; hạng lạ giữ nguyên', () => {
    expect(licenseCovers('C')).toEqual(['B', 'C1', 'C']); expect(licenseCovers('b, a')).toEqual(['B', 'A1', 'A']); expect(licenseCovers('ZZ')).toEqual(['ZZ']); expect(licenseCovers('')).toEqual([]);
  });
  it('danh sách giấy tờ giáo viên theo phân loại', () => {
    expect(teacherDocumentList({}).map((d) => d.required)).toEqual([false, false, false, false, false]);
    expect(teacherDocumentList({ loai_giao_vien: 'Lý thuyết' }).map((d) => d.required)).toEqual([false, true, true, false, false]);
    expect(teacherDocumentList({ loai_giao_vien: 'Cả hai' }).map((d) => d.required)).toEqual([false, true, true, true, true]);
    expect(teacherDocumentList({}).map((d) => d.type)).toEqual(['CCCD', 'Bằng tốt nghiệp chuyên môn', 'Chứng chỉ nghiệp vụ sư phạm', 'GPLX', 'Giấy chứng nhận tập huấn']);
  });
  it('tiêu chuẩn theo NĐ 94/2026', () => {
    expect(teacherItems({}, '2026-11-01')).toEqual([]);
    const lt = teacherItems({ loai_giao_vien: 'Lý thuyết', trinh_do: 'Đại học', chuyen_nganh: 'Luật' }, '2026-11-01');
    expect(lt.map((i) => [i.label, i.ok])).toEqual([['Bằng tốt nghiệp trung cấp trở lên', true], ['Chuyên ngành phù hợp (luật / ô tô)', true], ['Văn bằng / chứng chỉ nghiệp vụ sư phạm', false]]);
    const th = teacherItems({ loai_giao_vien: 'Thực hành', trinh_do: 'Khác', chuyen_mon: 'B, C1', hang_gplx: 'B', license_expiry: '2026-10-31', gp_day_so: 'X', gp_day_han: '2027-01-01', su_pham: 'có' }, '2026-11-01');
    expect(th.map((i) => i.ok)).toEqual([false, true, false, false, true]);
    expect(th[2]).toMatchObject({ label: 'GPLX cùng hạng hoặc cao hơn hạng dạy', note: 'GPLX hạng B chưa bao gồm: C1.' });
    expect(teacherItems({ loai_giao_vien: 'Thực hành' }, '2026-11-01')[2].note).toBe('Khai báo hạng được dạy trong ô Chuyên môn (VD: B,C1).');
    expect(teacherItems({ loai_giao_vien: 'Thực hành', chuyen_mon: 'B', hang_gplx: 'C' }, '2026-11-01')[2]).toMatchObject({ ok: true, note: 'Dạy B với GPLX hạng C.' });
  });
});
