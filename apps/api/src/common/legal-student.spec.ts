import { ageAt, docDefaults, docRequirements, documentList, examReasons, intakeReasons, isNew, minAge, studentItems, upgradeNeed, upgradeYears, yearsSince } from './legal-student';

const T = '2026-10-30';
const full = { quoc_tich: '', cccd: '079198000111', cccd_ngay_cap: '2021-01-01', cccd_noi_cap: 'Cục', tuoc_gplx: 'khong', hang_dang_ky: 'B', ngay_sinh: '1998-03-04', gks_so: 'K1', gks_han: '2027-03-01', intake_date: '2026-10-20' };
const run = (m: any, o: any = {}) => studentItems(m, { today: T, cfg: docDefaults(), submitted: () => true, ...o });

describe('quy tắc cơ bản (port legal-rules.php)', () => {
  it('tuổi tối thiểu và mặc định 18', () => { expect(['A1', 'B', 'C1'].map(minAge)).toEqual([18, 18, 18]); expect([minAge('C'), minAge('BE'), minAge('D1'), minAge('CE'), minAge('D'), minAge('DE')]).toEqual([21, 21, 24, 24, 27, 27]); expect(minAge('lạ')).toBe(18); });
  it('số năm nâng hạng: 2 / 3 / không thuộc diện', () => { expect(upgradeYears('B', 'C1')).toBe(2); expect(upgradeYears('D', 'CE')).toBe(2); expect(upgradeYears('B', 'D2')).toBe(3); expect(upgradeYears('C', 'CE')).toBe(3); expect(upgradeYears('D1', 'CE')).toBe(3); expect(upgradeYears('B', 'B')).toBeNull(); expect(upgradeYears('C', 'B')).toBeNull(); });
  it('tuổi/năm tính theo ngày; ngày sai → null', () => {
    expect(ageAt('2008-10-30', T)).toBe(18); expect(ageAt('2008-10-31', T)).toBe(17); expect(ageAt('2030-01-01', T)).toBe(0); expect(ageAt('', T)).toBeNull(); expect(ageAt('2026-02-30', T)).toBeNull();
    expect(yearsSince('2024-10-30', T)).toBe(2); expect(yearsSince('2024-10-31', T)).toBe(1); expect(yearsSince('2027-01-01', T)).toBeNull();
  });
  it('hồ sơ mới/cũ theo ngày áp dụng 2026-10-17', () => { expect(isNew({ intake_date: '2026-10-17' })).toBe(true); expect(isNew({ intake_date: '2026-10-16' })).toBe(false); expect(isNew({})).toBe(true); expect(isNew({}, '2026-01-01 08:00:00')).toBe(false); });
  it('diện nâng hạng theo hạng đang có → hạng đăng ký', () => { expect(upgradeNeed({ gplx_cu_hang: 'B', hang_dang_ky: 'C' })).toBe(2); expect(upgradeNeed({ gplx_cu_hang: '', hang_dang_ky: 'C' })).toBeNull(); expect(upgradeNeed({ hang_dang_ky: 'B' })).toBeNull(); });
});

describe('cấu hình giấy tờ theo hạng', () => {
  it('mặc định: THCS chỉ D1/D2/D; xác nhận hoàn thành trừ A1/A; GKSK mọi hạng', () => {
    const d = docDefaults(); expect(d['Bằng tốt nghiệp THCS']).toEqual(['D1', 'D2', 'D']); expect(d['Xác nhận hoàn thành khóa đào tạo']).not.toContain('A1'); expect(d['Giấy khám sức khỏe']).toHaveLength(15); expect(d['Hộ chiếu']).toEqual([]);
  });
  it('cấu hình đã lưu ghi đè, chỉ nhận hạng hợp lệ, giữ thứ tự chuẩn', () => {
    const c = docRequirements({ 'Hộ chiếu': ['B', 'XX', 'A1'], 'Loại lạ': ['B'] }); expect(c['Hộ chiếu']).toEqual(['A1', 'B']); expect(c['Loại lạ']).toBeUndefined(); expect(c['CCCD']).toHaveLength(15);
  });
  it('danh sách giấy tờ: ẩn theo quốc tịch; bản khai chỉ hiện khi nâng hạng; GPLX ghi chú theo hạng', () => {
    const vn = documentList({ hang_dang_ky: 'B' }, docDefaults()).map((x) => x.type); expect(vn).toContain('CCCD'); expect(vn).not.toContain('Hộ chiếu'); expect(vn).not.toContain('Bản khai thời gian lái xe an toàn'); expect(vn).not.toContain('Bằng tốt nghiệp THCS');
    const fo = documentList({ hang_dang_ky: 'B', quoc_tich: 'Nước ngoài' }, docDefaults()).map((x) => x.type); expect(fo).toEqual(expect.arrayContaining(['Hộ chiếu', 'Giấy tờ cư trú (người nước ngoài)'])); expect(fo).not.toContain('CCCD');
    expect(documentList({ hang_dang_ky: 'C', gplx_cu_hang: 'B' }, docDefaults()).map((x) => x.type)).toContain('Bản khai thời gian lái xe an toàn');
    expect(documentList({ hang_dang_ky: 'D' }, docDefaults()).map((x) => x.type)).toContain('Bằng tốt nghiệp THCS');
    expect(documentList({ hang_dang_ky: 'B' }, docDefaults()).find((x) => x.type === 'GPLX')!.note).toBe('GPLX A1 (nếu có).'); expect(documentList({ hang_dang_ky: 'D' }, docDefaults()).find((x) => x.type === 'GPLX')!.note).toBe('GPLX các hạng đang có (nếu có).');
  });
});

describe('studentItems – điều kiện theo quy định', () => {
  it('hồ sơ B mới đủ thông tin và giấy tờ → không có mục chặn', () => { const it = run(full); expect(it.every((i) => i.ok)).toBe(true); expect(intakeReasons(it)).toEqual([]); expect(examReasons(it)).toEqual([]); });
  it('thiếu thông tin trên đơn → chặn với hồ sơ mới, chỉ cảnh báo với hồ sơ cũ', () => {
    const miss = { ...full, cccd_noi_cap: '', tuoc_gplx: '' };
    expect(intakeReasons(run(miss))).toEqual(['CCCD: số, ngày cấp, nơi cấp', 'Khai báo bị tước quyền sử dụng GPLX (có/không)']);
    const old = run({ ...miss, intake_date: '2026-10-01' }); expect(intakeReasons(old)).toEqual([]); expect(old.some((i) => !i.ok && !i.blocking)).toBe(true);
  });
  it('bị tước GPLX → thêm mục nhắc kiểm tra (không chặn); ảnh quá 6 tháng → chặn cả hồ sơ cũ', () => {
    const it = run({ ...full, tuoc_gplx: 'co' }); const c = it.find((i) => i.label.startsWith('Đang/đã bị tước'))!; expect([c.ok, c.blocking]).toEqual([false, false]);
    expect(intakeReasons(run({ ...full, intake_date: '2026-01-01', anh_ngay_chup: '2026-01-01', don_ngay: '2026-10-20' }))).toEqual(['Ảnh 3×4 chụp không quá 06 tháng']);
  });
  it('giấy tờ bắt buộc: dùng submitted(); thiếu → mục "Đã nộp: …" bị chặn', () => {
    const it = run(full, { submitted: (t: string) => t !== 'Ảnh 3×4' }); expect(intakeReasons(it)).toEqual(['Đã nộp: Ảnh 3×4']);
  });
  it('nâng hạng: thiếu GPLX đang có; đủ/thiếu năm lái xe an toàn; B→C1 không chặn', () => {
    const c = run({ ...full, hang_dang_ky: 'C', ngay_sinh: '1990-01-01' }); const need = c.find((i) => i.label.startsWith('Hạng C chỉ đào tạo'))!; expect([need.ok, need.blocking]).toEqual([false, true]);
    const up = { ...full, hang_dang_ky: 'C', ngay_sinh: '1990-01-01', gplx_cu_hang: 'B', gplx_cu_so: 'S1', gplx_cu_noi_cap: 'Sở', gplx_cu_ngay_cap: '2025-01-01', nam_lai_xe_an_toan: '2' };
    const lack = run(up).find((i) => i.label === 'Đủ 2 năm lái xe an toàn')!; expect([lack.ok, lack.blocking]).toEqual([false, true]);
    const ok = run({ ...up, gplx_cu_ngay_cap: '2024-01-01' }).find((i) => i.label === 'Đủ 2 năm lái xe an toàn')!; expect(ok.ok).toBe(true);
    const declaredLow = run({ ...up, gplx_cu_ngay_cap: '2020-01-01', nam_lai_xe_an_toan: '1' }).find((i) => i.label === 'Đủ 2 năm lái xe an toàn')!; expect(declaredLow.ok).toBe(false);
    const c1 = run({ ...full, hang_dang_ky: 'C1', gplx_cu_hang: 'B', gplx_cu_so: 'S', gplx_cu_noi_cap: 'Sở', gplx_cu_ngay_cap: '2026-01-01' }).find((i) => i.label === 'Đủ 2 năm lái xe an toàn')!; expect([c1.ok, c1.blocking]).toEqual([false, false]); expect(c1.note).toMatch(/có thể học cấp mới hạng C1/);
    expect(run({ ...full, hang_dang_ky: 'D', gplx_cu_hang: 'A1' }).some((i) => i.label === 'Hạng đang có không thuộc lộ trình nâng lên D' && i.blocking)).toBe(true);
  });
  it('tick "đã nhận GPLX bản giấy trực tiếp": không bắt nhập GPLX đang có; đã nhập đủ thì vẫn kiểm tra năm', () => {
    const d = { ...full, hang_dang_ky: 'D', ngay_sinh: '1990-01-01', gplx_cu_truc_tiep: '1' };
    expect(intakeReasons(run(d))).toEqual([]);
    expect(run(d).some((i) => i.label === 'GPLX đang có: đã nhận bản giấy trực tiếp' && i.ok)).toBe(true);
    expect(intakeReasons(run({ ...d, gplx_cu_hang: 'C' }))).toEqual([]);
    const typedShort = run({ ...d, hang_dang_ky: 'C', gplx_cu_hang: 'B', gplx_cu_so: 'S1', gplx_cu_noi_cap: 'Sở', gplx_cu_ngay_cap: '2025-01-01', nam_lai_xe_an_toan: '2' }).find((i) => i.label === 'Đủ 2 năm lái xe an toàn')!;
    expect([typedShort.ok, typedShort.blocking]).toEqual([false, true]);
    expect(intakeReasons(run({ ...d, gplx_cu_truc_tiep: '' }))).toContain('Hạng D chỉ đào tạo nâng hạng — cần nhập GPLX đang có');
  });
  it('dự sát hạch: tuổi (chặn khi có ngày thi hoặc vi phạm) và giấy khám còn hạn', () => {
    const young = run({ ...full, ngay_sinh: '2012-01-01' }); const age = young.find((i) => i.group === 'thi' && i.label.startsWith('Đủ 18 tuổi'))!; expect(age.label).toBe('Đủ 18 tuổi tại ngày sát hạch (tính đến hôm nay)'); expect([age.ok, age.blocking]).toEqual([false, false]); // chưa có ngày thi → mục không bắt buộc nên không chặn (đúng bản gốc)
    expect(run({ ...full, ngay_sinh: '2012-01-01' }, { examDate: '2027-01-01' }).find((i) => i.label === 'Đủ 18 tuổi tại ngày sát hạch')!.blocking).toBe(true);
    const gks = run({ ...full, gks_han: '2026-01-01' }).find((i) => i.label.startsWith('Giấy khám sức khỏe'))!; expect([gks.ok, gks.blocking]).toEqual([false, true]);
    const none = run({ ...full, gks_so: '', gks_han: '' }).find((i) => i.label.startsWith('Giấy khám sức khỏe'))!; expect([none.ok, none.blocking]).toEqual([false, true]); // hồ sơ mới thiếu → chặn
    expect(run({ ...full, gks_so: '', gks_han: '', intake_date: '2026-10-01' }).find((i) => i.label.startsWith('Giấy khám sức khỏe'))!.blocking).toBe(false); // hồ sơ cũ thiếu → chỉ cảnh báo
  });
});
