import { EXTRA_FEE_TYPES, dropExtraFeeError, extraFeeDescription, extraFeeStatus, reconcileExtraFee, validateExtraFees } from './extra-fees';

const row = (o: any = {}) => ({ id: 0, type: 'exam', amount: '500000', due_date: '2026-12-01', note: '', ...o });
const v = (rows: any, old: any = []) => { const r = validateExtraFees(rows, old); return r.ok ? r.value : r.error; };
const BAD = 'Chọn loại phí, số tiền nguyên dương và hạn đóng hợp lệ cho từng khoản.';

describe('validateExtraFees (port student-extra-fees.php)', () => {
  it('12 loại phí đúng nhãn gốc', () => { expect(Object.keys(EXTRA_FEE_TYPES)).toHaveLength(12); expect(EXTRA_FEE_TYPES.exam).toBe('Phí sát hạch (thu hộ)'); expect(EXTRA_FEE_TYPES.other).toBe('Khoản khác theo thỏa thuận'); });
  it('hợp lệ: số tiền chuyển sang số, ghi chú được làm sạch; nhận cả mảng lẫn đối tượng {0:{…}}', () => {
    expect(v([row({ note: '<b>Hẹn</b> sau' })])).toEqual([{ id: 0, type: 'exam', amount: 500000, due_date: '2026-12-01', note: 'Hẹn sau' }]);
    expect(v({ 0: row(), 1: row({ type: 'other', amount: '1' }) })).toHaveLength(2); expect(v(undefined)).toEqual([]); expect(v([])).toEqual([]);
  });
  it('các thông báo lỗi đúng câu chữ gốc', () => {
    expect(v(Array(51).fill(row()))).toBe('Tối đa 50 khoản phí khác.'); expect(v('x')).toBe('Tối đa 50 khoản phí khác.');
    expect(v(['x'])).toBe('Khoản phí không hợp lệ.'); expect(v([row({ amount: { a: 1 } })])).toBe('Dữ liệu khoản phí không hợp lệ.');
    for (const bad of [{ type: '' }, { type: 'lạ' }, { amount: '0' }, { amount: '-5' }, { amount: '12.5' }, { amount: '1234567890123' }, { amount: '' }, { due_date: '2026-02-30' }, { due_date: '' }]) expect(v([row(bad)])).toBe(BAD);
  });
  it('id: chỉ nhận id thuộc học viên, không trùng; id lạ bị từ chối', () => {
    const old = [{ id: 7 }, { id: 9 }];
    expect(v([row({ id: '7' }), row({ id: 9 })], old)).toHaveLength(2); expect(v([row({ id: 8 })], old)).toBe(BAD); expect(v([row({ id: 7 }), row({ id: 7 })], old)).toBe(BAD);
  });
});

describe('đối soát công nợ khoản phí', () => {
  it('mô tả công nợ', () => { expect(extraFeeDescription(12, { type: 'medical', note: '' })).toBe('Hồ sơ #12 — Khám sức khỏe (thu hộ)'); expect(extraFeeDescription(12, { type: 'other', note: 'Hẹn 2 đợt' })).toBe('Hồ sơ #12 — Khoản khác theo thỏa thuận — Hẹn 2 đợt'); });
  it('chưa thu tiền: sửa tự do; đã thu: khóa số tiền / hạn / mô tả', () => {
    const ex = { amount: 500000, settledAmount: 0, dueDate: '2026-12-01', description: 'a' }, next = { amount: 600000, due_date: '2027-01-01', description: 'b' };
    expect(reconcileExtraFee(ex, next)).toBeNull();
    expect(reconcileExtraFee({ ...ex, settledAmount: 1 }, next)).toBe('Khoản phí đã thu tiền: cần đối soát chứng từ trước khi sửa.');
    expect(reconcileExtraFee({ ...ex, settledAmount: 100 }, { amount: 500000, due_date: '2026-12-01', description: 'a' })).toBeNull(); // không đổi gì thì được
    expect(dropExtraFeeError(0)).toBeNull(); expect(dropExtraFeeError(5)).toBe('Không được bỏ khoản phí đã thu tiền.');
  });
  it('trạng thái hiển thị', () => { expect(extraFeeStatus(100, 100, '2026-01-01', '2026-10-30')).toBe('Đã đóng đủ'); expect(extraFeeStatus(100, 40, '2026-01-01', '2026-10-30')).toBe('Quá hạn'); expect(extraFeeStatus(100, 40, '2026-12-01', '2026-10-30')).toBe('Chưa đóng đủ'); });
});

import { allocationLabel, scheduleBalance } from './fee-schedule';
describe('scheduleBalance / allocationLabel (port workflow.php, payment-options.php)', () => {
  it('phân bổ lần lượt, đánh dấu quá hạn', () => {
    const r = scheduleBalance([{ date: '2026-01-01', amount: 100 }, { date: '2026-02-01', amount: 100 }, { date: '2099-01-01', amount: 50 }], 150, '2026-06-01');
    expect(r).toEqual([{ date: '2026-01-01', amount: 100, paid: 100, remaining: 0, overdue: false }, { date: '2026-02-01', amount: 100, paid: 50, remaining: 50, overdue: true }, { date: '2099-01-01', amount: 50, paid: 0, remaining: 50, overdue: false }]);
    expect(scheduleBalance(null, 5, '2026-01-01')).toEqual([]); expect(scheduleBalance([{ date: '2020-01-01', amount: 10 }], -5, '2026-01-01')[0].paid).toBe(0);
  });
  it('nhãn phân bổ', () => { expect(allocationLabel(null)).toBe('Theo thứ tự hạn đóng'); expect(allocationLabel([{ installment: 2, amount: 1500000 }, { installment: 3, amount: 5 }])).toBe('Đợt 2: 1,500,000 VNĐ; Đợt 3: 5 VNĐ'); });
});

import { HUB_DOCUMENT_TYPES, reviewBlockers } from './document-hub';
describe('reviewBlockers (biz_document_review)', () => {
  const base = { expiry: '', type: 'CCCD', no: '', hasNewerValid: false };
  it('thứ tự kiểm tra và câu chữ gốc', () => {
    expect(reviewBlockers(base, '2026-10-30')).toBeNull();
    expect(reviewBlockers({ ...base, expiry: '2026-10-29' }, '2026-10-30')).toBe('Tài liệu đã hết hạn.');
    expect(reviewBlockers({ ...base, expiry: '2026-10-30' }, '2026-10-30')).toBeNull();
    expect(reviewBlockers({ ...base, type: 'Giấy khám sức khỏe' }, '2026-10-30')).toBe('Giấy khám sức khỏe cần số giấy và hạn sử dụng trước khi duyệt.');
    expect(reviewBlockers({ ...base, hasNewerValid: true }, '2026-10-30')).toBe('Đã có phiên bản mới hơn được duyệt. Không duyệt lùi phiên bản cũ.');
  });
  it('19 loại giấy tờ', () => { expect(HUB_DOCUMENT_TYPES).toHaveLength(19); expect(HUB_DOCUMENT_TYPES).toContain('Giấy phép xe tập lái'); });
});

import { curriculumReasons, eligibility, profileReady, viNumber } from './eligibility';
describe('eligibility (workflow.php / training-flow.php)', () => {
  it('định dạng số kiểu number_format(…,2,",",".") bỏ 0 thừa', () => { expect([viNumber(5), viNumber(2.5), viNumber(1234.5), viNumber(0.333), viNumber(1000000)]).toEqual(['5', '2,5', '1.234,5', '0,33', '1.000.000']); });
  it('profileReady: CCCD hoặc cư trú (người nước ngoài), ảnh, GKSK còn hạn', () => {
    const base = { foreign: false, cccd: '079', hasPhoto: true, gks_so: 'K1', gks_han: '2027-01-01' };
    expect(profileReady(base, isDate, '2026-06-01')).toBe(true);
    expect(profileReady({ ...base, gks_han: '2026-05-31' }, isDate, '2026-06-01')).toBe(false);
    expect(profileReady({ ...base, hasPhoto: false }, isDate, '2026-06-01')).toBe(false);
    expect(profileReady({ ...base, cccd: '', foreign: true, cu_tru_so: ' ' }, isDate, '2026-06-01')).toBe(false);
    expect(profileReady({ ...base, cccd: '', foreign: true, cu_tru_so: 'X1' }, isDate, '2026-06-01')).toBe(true);
  });
  it('lý do theo đúng thứ tự gốc, gồm nội dung học bắt buộc chưa đạt', () => {
    const items: any[] = [{ row: { ten: 'Cabin', so_luong: 10, don_vi: 'gio', bat_buoc: true }, value: 2.5, ok: false }, { row: { ten: 'DAT', so_luong: 3, don_vi: 'km', bat_buoc: false }, value: 0, ok: false }, { row: { ten: 'LT', so_luong: 5, don_vi: 'buoi', bat_buoc: true }, value: 5, ok: true }];
    expect(curriculumReasons(items, true)).toEqual(['Chưa hoàn thành nội dung học: Cabin (2,5/10 giờ)']);
    expect(curriculumReasons([], false)).toEqual(['Khóa học của lớp chưa cấu hình nội dung học.']);
    const e = eligibility({ classId: 0, profileOk: false, status: 'Chờ thi', legalBlocking: ['Giấy khám sức khỏe'], curriculum: ['Chưa hoàn thành nội dung học: Cabin (2,5/10 giờ)'] });
    expect(e.ready).toBe(false); expect(e.reasons).toEqual(['Thiếu giấy tờ hoặc giấy khám sức khỏe thiếu hạn/hết hạn', 'Giấy khám sức khỏe', 'Chưa hoàn thành nội dung học: Cabin (2,5/10 giờ)']);
    expect(eligibility({ classId: 3, profileOk: true, status: 'Chờ thi', legalBlocking: [], curriculum: [] }).ready).toBe(true);
    expect(eligibility({ classId: 0, profileOk: true, status: 'Chờ thi', legalBlocking: [], curriculum: [] }).ready).toBe(true);   // lớp là tùy chọn
  });
});
function isDate(s: string) { return /^\d{4}-\d{2}-\d{2}$/.test(s); }

import { curriculumAmount, curriculumLine, parseOnlineHours } from './eligibility';
describe('thẻ Nội dung học (curriculum.php)', () => {
  it('curriculumAmount', () => { expect(curriculumAmount({ so_luong: 5, toi_da: 8, don_vi: 'buoi', gio_kem: 2 })).toBe('5–8 buổi · 2 giờ'); expect(curriculumAmount({ so_luong: 328, don_vi: 'km' })).toBe('328 km'); });
  it('curriculumLine: nhãn tình trạng', () => {
    const mk = (p: any) => curriculumLine({ row: { id: 'a', ten: 'X', loai: 'sa_hinh', so_luong: 10, don_vi: 'gio', bat_buoc: true, ghi_chu: 'ghi chú', ...p.row }, value: 3, hours: 3, tracked: true, ok: false, ...p.rest } as any);
    expect(mk({ row: {}, rest: {} })).toMatchObject({ badge: ['red', 'Chưa đủ'], learned: '3 giờ', required: true, note: 'ghi chú', amount: '10 giờ' });
    expect(mk({ row: { bat_buoc: false }, rest: {} }).badge).toEqual(['gray', 'Không bắt buộc']);
    expect(mk({ row: {}, rest: { ok: true } }).badge).toEqual(['green', 'Đủ']);
    expect(mk({ row: { loai: 'khac' }, rest: { tracked: false } })).toMatchObject({ badge: ['gray', 'Ngoài lịch'], learned: 'Theo dõi trên hệ thống học online' });
  });
  it('parseOnlineHours', () => { expect(parseOnlineHours('12,5')).toEqual({ ok: true, hours: 12.5 }); expect(parseOnlineHours('abc')).toMatchObject({ ok: false, error: 'Số giờ online không hợp lệ.' }); expect(parseOnlineHours('')).toMatchObject({ ok: false }); expect(parseOnlineHours('1001')).toMatchObject({ error: 'Số giờ online quá lớn.' }); });
});

import { configColumns, configSave } from './doc-config';
import { docDefaults } from './legal-student';
describe('doc-config (cai-dat-giay-to)', () => {
  it('cột: theo hạng của khóa, đúng thứ tự chuẩn; không có khóa thì mặc định', () => {
    expect(configColumns(['C', 'B', 'B', null, 'ZZ'])).toEqual(['B', 'C']);
    expect(configColumns([])).toEqual(['A1', 'A', 'B', 'C1', 'C', 'D2', 'D', 'CE']); // thứ tự của danh sách hạng chuẩn
  });
  it('lưu: chỉ đổi các hạng đang hiện trên bảng, hạng ẩn giữ nguyên; reset về mặc định', () => {
    const cur: Record<string, string[]> = { ...docDefaults(), 'Hộ chiếu': ['D'] };
    const next = configSave(cur, { 'Hộ chiếu': ['B', 'A1'], 'CCCD': [] }, ['A1', 'B'], false);
    expect(next['Hộ chiếu']).toEqual(['A1', 'B', 'D']);          // D (ẩn) được giữ, A1/B vừa tick
    expect(next['CCCD']).toEqual(cur['CCCD'].filter((h) => !['A1', 'B'].includes(h))); // bỏ tick A1,B; các hạng ẩn còn
    expect(configSave(cur, { 'Hộ chiếu': ['Z', 'D'] }, ['B'], false)['Hộ chiếu']).toEqual(['D']); // hạng không hiện bị bỏ qua
    expect(configSave(cur, 'rác', ['B'], false)['Giấy khám sức khỏe']).toEqual(cur['Giấy khám sức khỏe'].filter((h) => h !== 'B'));
    expect(configSave(cur, {}, ['B'], true)).toEqual(docDefaults());
  });
});

import { applyBlockers, opFingerprint, parseScheduleLines } from './training-ops';
describe('training-ops (điều chỉnh đào tạo)', () => {
  it('parseScheduleLines', () => {
    expect(parseScheduleLines('2026-12-01=1000000\n\n 2027-01-01 = 500000.50 \r\n')).toEqual({ ok: true, dates: ['2026-12-01', '2027-01-01'], amounts: ['1000000', '500000.50'] });
    expect(parseScheduleLines('')).toEqual({ ok: true, dates: [], amounts: [] });
    for (const bad of ['1/12/2026=100', '2026-12-01:100', '2026-12-01=-5', '2026-12-01=1.234']) expect(parseScheduleLines(bad)).toEqual({ ok: false, error: 'Mỗi đợt nhập theo dạng YYYY-MM-DD=số tiền.' });
  });
  it('opFingerprint đổi khi lớp/hạng/học phí/lịch/trạng thái đổi', () => {
    const base = { classId: 1, licenseClass: 'B', tuitionTotal: 100, feeSchedule: [{ date: '2026-01-01', amount: 100 }], status: 'Đang học' };
    const f = opFingerprint(base);
    expect(opFingerprint({ ...base })).toBe(f); expect(opFingerprint({ ...base, classId: 2 })).not.toBe(f); expect(opFingerprint({ ...base, status: 'Bảo lưu' })).not.toBe(f); expect(opFingerprint({ ...base, tuitionTotal: '100.00' })).toBe(f);
  });
  it('applyBlockers theo từng loại', () => {
    const c = { kind: 'x', state: 'Đang học', checklistOk: true, recognized: 0, newTuition: 10, refund: 5, paid: 10, hasGplx: false, handedOver: false };
    const e = (o: any) => applyBlockers({ ...c, ...o });
    expect(e({ kind: 'transfer', state: 'Mới tiếp nhận' })).toBe('Trạng thái không cho phép chuyển lớp.'); expect(e({ kind: 'transfer' })).toBeNull();
    expect(e({ kind: 'reserve', state: 'Bảo lưu' })).toBe('Chỉ bảo lưu hồ sơ đang học/chờ thi.'); expect(e({ kind: 'reserve', state: 'Chờ thi' })).toBeNull();
    expect(e({ kind: 'resume' })).toBe('Hồ sơ không ở trạng thái bảo lưu.'); expect(e({ kind: 'resume', state: 'Bảo lưu', checklistOk: false })).toBe('Hồ sơ còn thiếu/hết hạn.'); expect(e({ kind: 'resume', state: 'Bảo lưu' })).toBeNull();
    for (const s of ['Đã cấp GPLX', 'Lưu trữ', 'Nghỉ']) expect(e({ kind: 'withdraw', state: s })).toBe('Hồ sơ đã hoàn tất/ngừng.'); expect(e({ kind: 'withdraw' })).toBeNull();
    expect(e({ kind: 'fee', recognized: 11 })).toBe('Cần điều chỉnh doanh thu đã ghi nhận trước khi giảm giá trị hồ sơ.'); expect(e({ kind: 'fee', recognized: 10 })).toBeNull();
    expect(e({ kind: 'refund', refund: 11 })).toBe('Số hoàn vượt số tiền đã thu ròng hiện tại.'); expect(e({ kind: 'refund' })).toBeNull();
    expect(e({ kind: 'license_handover' })).toBe('Chưa có GPLX được ghi nhận.'); expect(e({ kind: 'license_handover', state: 'Đã cấp GPLX', hasGplx: true, handedOver: true })).toBe('GPLX đã được ghi nhận bàn giao.'); expect(e({ kind: 'license_handover', state: 'Đã cấp GPLX', hasGplx: true })).toBeNull();
    expect(e({ kind: 'lạ' })).toBe('Loại đề nghị không hợp lệ.');
  });
});
