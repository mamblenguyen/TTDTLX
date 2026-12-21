import { AlertFacts, alertBucket, alertSignature, evaluateAlerts, staffDigestText, staffZaloAll, staffZaloOne, studentAlertText } from './progress-alert';
import { DEFAULT_PROGRESS_ALERT, DEFAULT_SCHEDULE, normalizeSchedule } from './notify-schedule';

const C = { ...DEFAULT_PROGRESS_ALERT, enabled: true };
const T = '2026-12-21';
const ok: AlertFacts = { vangLienTiep: 0, theoryStart: '2026-12-10', theoryEnd: '2027-01-20', theoryDone: false, hasNeeds: false, needsText: '', practiceUpcoming: 0, lastActive: '2026-12-19', baseline: '2026-12-10', upcomingSoon: true, onlineOpen: false, onlineNeed: 0, onlineHours: 0, classEnd: null, missing: [], tkChuaCo: false };
const kinds = (f: Partial<AlertFacts>, c = C) => evaluateAlerts({ ...ok, ...f }, T, c).map((i) => i.kind);

describe('cảnh báo chậm tiến độ: quy tắc', () => {
  it('học viên đúng tiến độ thì không có cảnh báo nào', () => {
    expect(kinds({})).toEqual([]);
  });
  it('vắng lý thuyết liên tiếp: từ 2 buổi (chỉnh được); 1 buổi thì chưa báo', () => {
    expect(kinds({ vangLienTiep: 1 })).toEqual([]);
    expect(kinds({ vangLienTiep: 2 })).toEqual(['ly_thuyet_vang']);
    expect(kinds({ vangLienTiep: 2 }, { ...C, vangLienTiep: 3 })).toEqual([]);
    expect(evaluateAlerts({ ...ok, vangLienTiep: 3 }, T, C)[0].student).toContain('vắng 3 buổi lý thuyết liên tiếp');
  });
  it('xong lý thuyết quá 7 ngày mà chưa có lịch thực hành; đã có lịch hoặc đã đủ thực hành thì không báo', () => {
    const base = { theoryDone: true, theoryEnd: '2026-12-14', hasNeeds: true, needsText: 'DAT' };
    expect(kinds(base)).toEqual(['cho_thuc_hanh']);
    expect(kinds({ ...base, theoryEnd: '2026-12-15' })).toEqual([]);          // mới 6 ngày
    expect(kinds({ ...base, practiceUpcoming: 1 })).toEqual([]);              // đã xếp
    expect(kinds({ ...base, hasNeeds: false })).toEqual([]);                  // không còn thiếu
    expect(kinds({ ...base, theoryDone: false })).toEqual([]);                // chưa xong lý thuyết
    expect(evaluateAlerts({ ...ok, ...base }, T, C)[0].student).toContain('còn thiếu: DAT');
  });
  it('lâu không học: từ 14 ngày; chưa từng học thì tính từ buổi đầu đã qua; chưa bắt đầu hoặc sắp có buổi thì không báo', () => {
    expect(kinds({ lastActive: '2026-12-07', upcomingSoon: false })).toEqual(['lau_khong_hoc']);
    expect(kinds({ lastActive: '2026-12-08', upcomingSoon: false })).toEqual([]);                  // 13 ngày
    expect(kinds({ lastActive: null, baseline: '2026-11-30', upcomingSoon: false })).toEqual(['lau_khong_hoc']);
    expect(kinds({ lastActive: null, baseline: null, upcomingSoon: false })).toEqual([]);         // chưa bắt đầu học
    expect(kinds({ lastActive: '2026-11-01', upcomingSoon: true })).toEqual([]);                  // sắp có buổi
    expect(kinds({ lastActive: '2026-12-10', baseline: '2026-10-01', upcomingSoon: false })).toEqual([]);   // lần học gần nhất quyết định, không phải mốc đầu
  });
  it('treo giờ chậm: từ 30 ngày sau buổi lý thuyết đầu mà chưa đủ giờ; đã đủ hoặc không có mục treo giờ thì không báo', () => {
    const f = { onlineOpen: true, onlineNeed: 120, onlineHours: 30, theoryStart: '2026-11-21' };
    expect(kinds(f)).toEqual(['treo_gio']);
    expect(kinds({ ...f, theoryStart: '2026-11-22' })).toEqual([]);               // 29 ngày
    expect(kinds({ ...f, onlineOpen: false })).toEqual([]);
    expect(kinds({ ...f, theoryStart: null })).toEqual([]);
    expect(evaluateAlerts({ ...ok, ...f, tkChuaCo: true }, T, C)[0].staff).toContain('cần cấp');
    expect(evaluateAlerts({ ...ok, ...f }, T, C)[0].student).toContain('30 giờ');
  });
  it('sắp hết khóa: trong 14 ngày tới mà còn thiếu nội dung bắt buộc; khóa đã hết hoặc còn xa hoặc đã đủ thì không báo', () => {
    const f = { classEnd: '2027-01-04', missing: ['Sa hình', 'DAT'] };
    expect(kinds(f)).toEqual(['sap_het_khoa']);
    expect(kinds({ ...f, classEnd: '2027-01-05' })).toEqual([]);                   // còn 15 ngày
    expect(kinds({ ...f, classEnd: '2026-12-20' })).toEqual([]);                   // đã kết thúc
    expect(kinds({ ...f, missing: [] })).toEqual([]);
    expect(kinds({ ...f, classEnd: '2026-12-21' })).toEqual(['sap_het_khoa']);     // đúng ngày kết thúc
  });
  it('nhiều vấn đề cùng lúc: gom đủ, tin học viên và tin nhân viên đủ chữ', () => {
    const issues = evaluateAlerts({ ...ok, vangLienTiep: 2, lastActive: '2026-11-01', upcomingSoon: false }, T, C);
    expect(issues.map((i) => i.kind)).toEqual(['ly_thuyet_vang', 'lau_khong_hoc']);
    const t = studentAlertText('An', issues);
    expect(t).toContain('Chào An'); expect(t.match(/^• /gm)).toHaveLength(2); expect(t).toContain('liên hệ trung tâm');
    const d = staffDigestText([{ name: 'An', code: 'HV-1', issues }, { name: 'Bình', code: '', issues: [issues[0]] }]);
    expect(d.split('\n')).toHaveLength(2); expect(d).toContain('An (HV-1): được ghi vắng 2 buổi lý thuyết liên tiếp; 50 ngày chưa tham gia buổi học nào'); expect(d).toContain('• Bình: được ghi vắng');
    expect(staffDigestText(Array.from({ length: 35 }, (_, i) => ({ name: 'N' + i, code: '', issues: [issues[0]] }))).split('\n')).toHaveLength(31);
  });
  it('chữ ký không phụ thuộc thứ tự; đợt báo đổi sau mỗi lapLaiDays ngày', () => {
    expect(alertSignature([{ kind: 'treo_gio' }, { kind: 'ly_thuyet_vang' }])).toBe(alertSignature([{ kind: 'ly_thuyet_vang' }, { kind: 'treo_gio' }]));
    expect(alertBucket('2026-12-21', 7)).toBe(alertBucket('2026-12-21', 7));
    const seen = new Set(Array.from({ length: 14 }, (_, i) => alertBucket(`2026-12-${String(10 + i).padStart(2, '0')}`, 7)));
    expect(seen.size).toBeLessThanOrEqual(3); expect(seen.size).toBeGreaterThanOrEqual(2);
    expect(alertBucket('2026-12-21', 1)).not.toBe(alertBucket('2026-12-22', 1));
  });
});

describe('cảnh báo chậm tiến độ: cấu hình', () => {
  it('mặc định TẮT và không đổi các việc cũ; giá trị sai quay về mặc định, có kẹp biên', () => {
    expect(DEFAULT_SCHEDULE.progressAlert.enabled).toBe(false);
    const n = normalizeSchedule({});
    expect(n.progressAlert).toEqual(DEFAULT_PROGRESS_ALERT);
    expect(n.classReminder).toEqual(DEFAULT_SCHEDULE.classReminder); expect(n.debt).toEqual(DEFAULT_SCHEDULE.debt);
    const m = normalizeSchedule({ progressAlert: { enabled: 'on', time: '25:99', vangLienTiep: 0, choThucHanhDays: 'abc', lauKhongHocDays: 20, treoGioDays: 9999, lapLaiDays: 3, baoHocVien: false } }).progressAlert;
    expect(m).toMatchObject({ enabled: true, time: '08:00', vangLienTiep: 2, choThucHanhDays: 7, lauKhongHocDays: 20, treoGioDays: 30, lapLaiDays: 3, baoHocVien: false, baoNhanVien: true });
  });
});

describe('báo nhân viên qua Zalo (nhóm)', () => {
  it('cấu hình: mặc định tắt; chỉ nhận tat / tung_nguoi / tong, giá trị lạ quay về tắt', () => {
    expect(DEFAULT_PROGRESS_ALERT.zaloNhanVien).toBe('tat');
    expect(normalizeSchedule({ progressAlert: { zaloNhanVien: 'tung_nguoi' } }).progressAlert.zaloNhanVien).toBe('tung_nguoi');
    expect(normalizeSchedule({ progressAlert: { zaloNhanVien: 'tong' } }).progressAlert.zaloNhanVien).toBe('tong');
    expect(normalizeSchedule({ progressAlert: { zaloNhanVien: 'rieng_tu' } }).progressAlert.zaloNhanVien).toBe('tat');
    expect(normalizeSchedule({}).progressAlert.zaloNhanVien).toBe('tat');
  });
  it('câu chữ: một người phụ trách; tổng hợp cộng số học viên và ghi từng người', () => {
    const a = { owner: 'Cô Lan', title: 'Học viên chậm tiến độ (2)', message: '• An: ...\n• Bình: ...' }, b = { owner: 'Quản trị', title: 'Học viên chậm tiến độ (1)', message: '• Chi: ...' };
    expect(staffZaloOne(a)).toBe('Người phụ trách: Cô Lan\nHọc viên chậm tiến độ (2)\n• An: ...\n• Bình: ...');
    const all = staffZaloAll([a, b]);
    expect(all.split('\n')[0]).toBe('Học viên chậm tiến độ (3)'); expect(all).toContain('Người phụ trách: Cô Lan'); expect(all).toContain('Người phụ trách: Quản trị'); expect(all).toContain('• Chi');
  });
});
