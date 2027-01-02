import { HO_SO_MOI_JOB, JOB_KINDS, StudentFacts, TkFacts, dueTk, normalizeTkConfig, tkActiveLink, tkOtherLink, pickStudentJob } from './n8n-jobs';

const base: StudentFacts = { paidFirst: true, theoryEligible: true, hasTheory: false, hasChoice: false, theoryStart: null, sanTho: null, sanThoDone: false, sanThoDoneDate: null, treoGioDone: false };
const T = '2026-12-15';
describe('việc nhắn n8n', () => {
  it('mời lý thuyết: cần đóng lần 1, chưa chọn; nhắc lại sau 3 ngày; tối đa 5 lần', () => {
    expect(pickStudentJob(base, T, {})).toEqual({ loai: 'moi_ly_thuyet', lan: 1 });
    expect(pickStudentJob({ ...base, paidFirst: false }, T, {})).toBeNull();
    expect(pickStudentJob({ ...base, hasChoice: true }, T, {})).toBeNull();
    expect(pickStudentJob({ ...base, theoryEligible: false }, T, {})).toBeNull();
    expect(pickStudentJob(base, T, { moi_ly_thuyet: { count: 1, lastOk: '2026-12-13' } })).toBeNull();
    expect(pickStudentJob(base, T, { moi_ly_thuyet: { count: 1, lastOk: '2026-12-12' } })).toEqual({ loai: 'moi_ly_thuyet', lan: 2 });
    expect(pickStudentJob(base, T, { moi_ly_thuyet: { count: 5, lastOk: '2026-01-01' } })).toBeNull();
  });
  it('mời sân thô: sau buổi lý thuyết đầu 7 ngày, còn thiếu và còn đăng ký được', () => {
    const f: StudentFacts = { ...base, hasTheory: true, theoryStart: '2026-12-08', sanTho: { open: true, daHoc: 0, daXep: 0, can: 6 } };
    expect(pickStudentJob(f, T, {})).toEqual({ loai: 'moi_san_tho', lan: 1 });
    expect(pickStudentJob({ ...f, theoryStart: '2026-12-09' }, T, {})).toBeNull();
    expect(pickStudentJob({ ...f, sanTho: { open: false, daHoc: 0, daXep: 0, can: 6 } }, T, {})).toBeNull();
    expect(pickStudentJob({ ...f, sanTho: { open: true, daHoc: 2, daXep: 4, can: 6 } }, T, {})).toBeNull();   // đã xếp đủ
    expect(pickStudentJob(f, T, { moi_san_tho: { count: 1, lastOk: '2026-12-12' } })).toEqual({ loai: 'moi_san_tho', lan: 2 });
  });
  it('hỏi treo giờ: 15 ngày sau khi đủ sân thô, chưa treo giờ', () => {
    const f: StudentFacts = { ...base, hasTheory: true, theoryStart: '2026-10-01', sanThoDone: true, sanThoDoneDate: '2026-11-30', sanTho: { open: false, daHoc: 6, daXep: 0, can: 6 } };
    expect(pickStudentJob(f, T, {})).toEqual({ loai: 'hoi_treo_gio', lan: 1 });
    expect(pickStudentJob({ ...f, sanThoDoneDate: '2026-12-01' }, T, {})).toBeNull();
    expect(pickStudentJob({ ...f, treoGioDone: true }, T, {})).toBeNull();
    expect(pickStudentJob({ ...f, treoGioDone: null }, T, {})).toBeNull();
  });
});

import { N8N_RULES, normalizeN8nRules } from './n8n-jobs';
describe('mốc nhắc chỉnh được', () => {
  it('chuẩn hóa: thiếu/sai quay về mặc định, có kẹp biên', () => {
    expect(normalizeN8nRules(null)).toEqual(N8N_RULES);
    expect(normalizeN8nRules({ remindEveryDays: 5, maxReminders: 0, docWarnDays: 'abc', sanThoAfterTheoryDays: '' })).toEqual({ ...N8N_RULES, remindEveryDays: 5 });
    expect(normalizeN8nRules({ remindEveryDays: 1000 }).remindEveryDays).toBe(N8N_RULES.remindEveryDays);
  });
  it('dùng mốc truyền vào', () => {
    const f = { paidFirst: true, theoryEligible: true, hasTheory: false, hasChoice: false, theoryStart: null, sanTho: null, sanThoDone: false, sanThoDoneDate: null, treoGioDone: false } as StudentFacts;
    const rules = { ...N8N_RULES, remindEveryDays: 1 };
    expect(pickStudentJob(f, '2026-12-15', { moi_ly_thuyet: { count: 1, lastOk: '2026-12-14' } }, rules)).toEqual({ loai: 'moi_ly_thuyet', lan: 2 });
    expect(pickStudentJob(f, '2026-12-15', { moi_ly_thuyet: { count: 1, lastOk: '2026-12-14' } })).toBeNull();
  });
});

describe('học viên đã tự báo treo giờ', () => {
  it('không hỏi treo giờ nữa', () => {
    const f: any = { paidFirst: true, theoryEligible: true, hasTheory: true, hasChoice: false, theoryStart: '2026-10-01', sanTho: null, sanThoDone: true, sanThoDoneDate: '2026-11-01', treoGioDone: false };
    const rules = normalizeN8nRules(null);
    expect(pickStudentJob(f, '2026-12-17', {}, rules)?.loai).toBe('hoi_treo_gio');
    expect(pickStudentJob({ ...f, treoGioReported: true }, '2026-12-17', {}, rules)).toBeNull();
  });
});

import { BUOI_CODE_RE, buoiCode, buoiLoai, buoiText } from './n8n-jobs';
describe('API buổi học (nhắc trước buổi học)', () => {
  it('phân loại buổi: lý thuyết online / trực tiếp, sân thô, DAT; loại khác chưa trả', () => {
    expect(buoiLoai({ type: 'Lý thuyết', category: null, classId: null }, true)).toBe('lt_online');
    expect(buoiLoai({ type: 'Lý thuyết', category: null, classId: 3 }, false)).toBe('lt_truc_tiep');
    expect(buoiLoai({ type: 'Thực hành', category: 'san_tho', classId: null }, false)).toBe('san_tho');
    expect(buoiLoai({ type: 'Thực hành', category: 'duong_truong', classId: null }, false)).toBe('dat');
    expect(buoiLoai({ type: 'Thực hành', category: 'sa_hinh', classId: null }, false)).toBe('sa_hinh');
    expect(buoiLoai({ type: 'Thi', category: null, classId: null }, false)).toBe('thi');
  });
  it('mã buổi cố định theo loại/học viên/ngày/giờ và đọc lại được', () => {
    expect(buoiCode('lt_online', '4t35', '2026-12-24', '19:00')).toBe('lt-4t35-20261224-1900');
    expect(buoiCode('lt_truc_tiep', '4t35', '2026-12-27', '09:30')).toBe('lt-4t35-20261227-0930');
    expect(buoiCode('san_tho', '4t35', '2026-12-24', '08:00')).toBe('st-4t35-20261224-0800');
    expect(buoiCode('dat', '4t35', '2026-12-24', '14:00')).toBe('dat-4t35-20261224-1400');
    const m = BUOI_CODE_RE.exec('st-4t35-20261224-0800'); expect(m?.slice(1)).toEqual(['st', '4t35', '20261224', '0800']);
    expect(BUOI_CODE_RE.test('xx-4t35-20261224-0800')).toBe(false); expect(BUOI_CODE_RE.test('moi_dat:4t35:1')).toBe(false);
  });
  it('câu nhắc: có giờ, địa điểm/điểm đón, link, giáo viên, xe, link xác nhận khi có', () => {
    const t = buoiText('Đan', 'ngày mai', { ngay: '2026-12-24', loai: 'dat', bat_dau: '14:00', ket_thuc: '16:00', dia_diem: '12 Lê Lợi', giao_vien: 'Thầy A', xe: '51A-1', link_hoc: '' });
    expect(t).toContain('ngày mai (24/12/2026)'); expect(t).toContain('14:00–16:00'); expect(t).toContain('Điểm đón: 12 Lê Lợi'); expect(t).toContain('Xe: 51A-1'); expect(t).not.toContain('Link học');
    expect(buoiText('', 'hôm nay', { ngay: '2026-12-24', loai: 'lt_online', bat_dau: '19:00', ket_thuc: '21:00', dia_diem: '', giao_vien: '', xe: '', link_hoc: 'https://z', link_xac_nhan: 'https://x' })).toContain('Bấm vào link này');
  });
});

describe('hỏi tài khoản học treo giờ', () => {
  const R = N8N_RULES, T2 = '2026-12-21';
  const f = (o: Partial<TkFacts> = {}): TkFacts => ({ theoryStart: '2026-12-14', treoGioDone: false, state: '', answerDate: null, cycle: { count: 0, lastOk: null }, total: 0, ...o });
  it('mặc định 7 ngày sau buổi lý thuyết đầu; chưa có lịch lý thuyết hoặc không có mục treo giờ hoặc đã đủ giờ thì không hỏi', () => {
    expect(dueTk(f(), T2, R)).toBe(1);
    expect(dueTk(f({ theoryStart: '2026-12-15' }), T2, R)).toBe(0);
    expect(dueTk(f({ theoryStart: null }), T2, R)).toBe(0);
    expect(dueTk(f({ treoGioDone: null }), T2, R)).toBe(0);
    expect(dueTk(f({ treoGioDone: true }), T2, R)).toBe(0);
    expect(dueTk(f({ theoryStart: T2 }), T2, { ...R, hoiTkTreoGioDays: 0 })).toBe(1);
  });
  it('chưa trả lời: nhắc lại theo remindEveryDays và dừng ở maxReminders', () => {
    expect(dueTk(f({ cycle: { count: 1, lastOk: '2026-12-19' }, total: 1 }), T2, R)).toBe(0);
    expect(dueTk(f({ cycle: { count: 1, lastOk: '2026-12-18' }, total: 1 }), T2, R)).toBe(2);
    expect(dueTk(f({ cycle: { count: 5, lastOk: '2026-01-01' }, total: 5 }), T2, R)).toBe(0);
  });
  it('đã có hoặc nhân viên đã cấp: ngừng hỏi', () => {
    expect(dueTk(f({ state: 'da_co', total: 1 }), T2, R)).toBe(0);
    expect(dueTk(f({ state: 'da_cap', total: 1 }), T2, R)).toBe(0);
  });
  it('chưa có: hỏi lại sau hoiLaiTkDays ngày kể từ lúc trả lời, không bị maxReminders chặn, mỗi lượt mã một khác', () => {
    const ans = { state: 'chua_co', answerDate: '2026-12-19', total: 5 };   // đã hỏi 5 lần (đủ maxReminders) nhưng mỗi lần trả lời mở chu kỳ mới
    expect(dueTk(f(ans), T2, R)).toBe(0);                                  // mới 2 ngày
    expect(dueTk(f({ ...ans, answerDate: '2026-12-18' }), T2, R)).toBe(6);   // đủ 3 ngày: lượt thứ 6
    expect(dueTk(f(ans), T2, { ...R, hoiLaiTkDays: 0 })).toBe(6);
    // đã hỏi lại mà chưa trả lời: nhắc theo remindEveryDays trong chu kỳ mới
    expect(dueTk(f({ ...ans, answerDate: '2026-12-10', cycle: { count: 1, lastOk: '2026-12-20' }, total: 6 }), T2, R)).toBe(0);
    expect(dueTk(f({ ...ans, answerDate: '2026-12-10', cycle: { count: 1, lastOk: '2026-12-17' }, total: 6 }), T2, R)).toBe(7);
  });
  it('ưu tiên: hỏi tài khoản treo giờ trước, mời sân thô vào lượt sau; còn chờ cấp tài khoản thì chưa hỏi tiến độ treo giờ', () => {
    const g: StudentFacts = { ...base, hasTheory: true, theoryStart: '2026-12-08', sanTho: { open: true, daHoc: 0, daXep: 0, can: 6 }, tkLan: 1 };
    expect(pickStudentJob(g, T, {})).toEqual({ loai: 'hoi_tk_treo_gio', lan: 1 });
    expect(pickStudentJob({ ...g, tkLan: 0 }, T, {})).toEqual({ loai: 'moi_san_tho', lan: 1 });
    const h: StudentFacts = { ...base, hasTheory: true, theoryStart: '2026-10-01', sanThoDone: true, sanThoDoneDate: '2026-11-30', sanTho: { open: false, daHoc: 6, daXep: 0, can: 6 } };
    expect(pickStudentJob(h, T, {})).toEqual({ loai: 'hoi_treo_gio', lan: 1 });
    expect(pickStudentJob({ ...h, tkChuaCo: true }, T, {})).toBeNull();
  });
  it('cấu hình: mặc định tắt, mật khẩu 123456, link phải http(s), hồ sơ thử gọn lại; mốc ngoài khoảng về mặc định', () => {
    expect(normalizeTkConfig(null)).toEqual({ enabled: false, link: '', link2: '', dangDung: 1, matKhau: '123456', chiHoSo: '', cheTenDangNhap: false });
    expect(normalizeTkConfig({ enabled: true, link: 'ftp://x.vn/a' }).link).toBe('');
    expect(normalizeTkConfig({ enabled: true, link: 'http://x.gov.vn/a' }).link).toBe('http://x.gov.vn/a');
    expect(normalizeTkConfig({ enabled: true, link: ' https://hoc.example.vn/treo ', matKhau: 'abc999', chiHoSo: '4T35, 4t35; zz!!  1a' })).toEqual({ enabled: true, link: 'https://hoc.example.vn/treo', link2: '', dangDung: 1, matKhau: 'abc999', chiHoSo: '4t35,1a', cheTenDangNhap: false });
    const c2 = normalizeTkConfig({ link: 'https://a.vn', link2: 'https://b.vn', dangDung: '2' });
    expect([c2.dangDung, tkActiveLink(c2), tkOtherLink(c2)]).toEqual([2, 'https://b.vn', 'https://a.vn']);
    const c1 = normalizeTkConfig({ link: 'https://a.vn', link2: 'khong-hop-le', dangDung: 7 });
    expect([c1.dangDung, tkActiveLink(c1), tkOtherLink(c1)]).toEqual([1, 'https://a.vn', '']);
    expect(normalizeN8nRules({ hoiTkTreoGioDays: 0, hoiLaiTkDays: 99 })).toMatchObject({ hoiTkTreoGioDays: 0, hoiLaiTkDays: 3 });
  });
});

describe('R8 + R9: thứ tự ưu tiên, công tắc từng loại, hỏi đủ 120 giờ khi không học sân thô', () => {
  const T3 = '2026-12-22';
  const F = (o: Partial<StudentFacts>): StudentFacts => ({ paidFirst: true, theoryEligible: true, hasTheory: true, hasChoice: false, theoryStart: '2026-11-01', sanTho: null, sanThoDone: false, sanThoDoneDate: null, treoGioDone: null, ...o });
  const all: Partial<StudentFacts> = { boSung: ['CCCD'], khamHan: '2026-12-30', sanTho: { open: true, daHoc: 0, daXep: 0, can: 4 }, saHinh: { open: true, daHoc: 0, daXep: 0, can: 4 }, tkLan: 1, treoGioDone: false, sanThoRegistered: false, camUng: { open: true, gioDaHoc: 0, gioCan: 2 }, dat: { open: true } };
  it('một việc mỗi ngày theo đúng thứ tự: bổ sung hồ sơ > giấy khám > (lý thuyết) > tài khoản treo giờ > 120 giờ > sân thô > sa hình > cảm ứng > DAT', () => {
    const order: string[] = [], bat = new Set<string>();
    const off = (k: string) => !bat.has(k);
    for (let i = 0; i < 9; i++) {
      const j = pickStudentJob(F(all), T3, {}, N8N_RULES, off); if (!j) break;
      order.push(j.loai); bat.add(j.loai);   // tắt việc vừa nhận để lộ việc kế tiếp
      if (j.loai === 'hoi_tk_treo_gio') all.tkLan = 0;
    }
    expect(order).toEqual(['bo_sung_ho_so', 'kham_suc_khoe_het_han', 'hoi_tk_treo_gio', 'hoi_treo_gio', 'moi_san_tho', 'moi_sa_hinh', 'moi_cam_ung']);
    all.tkLan = 1; expect(pickStudentJob(F({ ...all, treoGioDone: true, boSung: [], khamHan: null, sanTho: null, saHinh: null, camUng: null, tkLan: 0 }), T3, {}, N8N_RULES)).toEqual({ loai: 'moi_dat', lan: 1 });
  });
  it('công tắc: loại đang tắt không che việc kế tiếp; mặc định loại mới tắt, loại cũ bật', () => {
    expect(N8N_RULES.loaiBat).toMatchObject({ moi_ly_thuyet: true, moi_san_tho: true, hoi_treo_gio: true, moi_dat: true, moi_sa_hinh: false, moi_cam_ung: false, bo_sung_ho_so: false, du_dieu_kien_thi: false, nhan_bang: false, buoi_sa_hinh: false, buoi_thi: false });
    const f = F({ sanTho: { open: true, daHoc: 0, daXep: 0, can: 4 }, saHinh: { open: true, daHoc: 0, daXep: 0, can: 4 } });
    expect(pickStudentJob(f, T3, {}, N8N_RULES)?.loai).toBe('moi_san_tho');
    expect(pickStudentJob(f, T3, {}, N8N_RULES, (k) => k !== 'moi_san_tho')?.loai).toBe('moi_sa_hinh');
    expect(pickStudentJob(f, T3, {}, N8N_RULES, (k) => k !== 'moi_san_tho' && k !== 'moi_sa_hinh')).toBeNull();
    const n = normalizeN8nRules({ loaiBat: { moi_sa_hinh: 'on', moi_san_tho: false, khong_co: true } }).loaiBat;
    expect(n.moi_sa_hinh).toBe(true); expect(n.moi_san_tho).toBe(false); expect(n.khong_co).toBeUndefined(); expect(n.moi_dat).toBe(true);
  });
  it('R8: không học sân thô thì hỏi đủ 120 giờ từ buổi lý thuyết đầu + 30 ngày; có học sân thô thì giữ cách cũ (15 ngày sau khi xong sân thô)', () => {
    const base = { treoGioDone: false, sanThoRegistered: false, theoryStart: '2026-11-22' };
    expect(pickStudentJob(F(base), T3, {}, N8N_RULES)).toEqual({ loai: 'hoi_treo_gio', lan: 1 });                               // đúng 30 ngày
    expect(pickStudentJob(F({ ...base, theoryStart: '2026-11-23' }), T3, {}, N8N_RULES)).toBeNull();                          // mới 29 ngày
    expect(pickStudentJob(F({ ...base, treoGioReported: true }), T3, {}, N8N_RULES)).toBeNull();                              // học viên đã tự báo
    expect(pickStudentJob(F({ ...base, tkChuaCo: true }), T3, {}, N8N_RULES)).toBeNull();                                     // đang chờ cấp tài khoản
    expect(pickStudentJob(F({ ...base, treoGioDone: true }), T3, {}, N8N_RULES)).toBeNull();                                  // đã đủ giờ
    expect(pickStudentJob(F({ ...base, sanThoRegistered: true }), T3, {}, N8N_RULES)).toBeNull();                             // có học sân thô: chưa xong sân thô thì chưa hỏi
    expect(pickStudentJob(F({ ...base, sanThoRegistered: true, sanThoDone: true, sanThoDoneDate: '2026-12-07' }), T3, {}, N8N_RULES)).toEqual({ loai: 'hoi_treo_gio', lan: 1 });
    expect(pickStudentJob(F(base), T3, {}, { ...N8N_RULES, treoGioSauLyThuyetNgay: 45 })).toBeNull();                         // mốc chỉnh được
    expect(pickStudentJob(F(base), T3, { hoi_treo_gio: { count: 1, lastOk: '2026-12-21' } }, N8N_RULES)).toBeNull();          // vừa nhắc: chờ 3 ngày
  });
});

describe('mời sa hình chỉ khi đã xong sân thô', () => {
  it('đang học sân thô chưa xong → không mời sa hình; xong (hoặc không học sân thô) → mời', () => {
    const f: any = { paidFirst: true, theoryEligible: true, hasTheory: true, hasChoice: false, theoryStart: null, sanTho: null, sanThoDone: false, sanThoDoneDate: null, treoGioDone: null, saHinh: { open: true, daHoc: 0, daXep: 0, can: 4 } };
    expect(pickStudentJob({ ...f, sanThoChuaXong: true }, '2027-01-10', {})).toBeNull();
    expect(pickStudentJob({ ...f, sanThoChuaXong: false }, '2027-01-10', {})).toEqual({ loai: 'moi_sa_hinh', lan: 1 });
    expect(pickStudentJob(f, '2027-01-10', {})).toEqual({ loai: 'moi_sa_hinh', lan: 1 });
    const c: any = { ...f, saHinh: null, camUng: { open: true, gioDaHoc: 0, gioCan: 2 } };   // cảm ứng sa hình: cùng điều kiện
    expect(pickStudentJob({ ...c, sanThoChuaXong: true }, '2027-01-10', {})).toBeNull();
    expect(pickStudentJob({ ...c, sanThoChuaXong: false }, '2027-01-10', {})).toEqual({ loai: 'moi_cam_ung', lan: 1 });
  });
});

import { tkLinkData } from './n8n-jobs';
import { normalizeSchools } from './schools';
describe('link trong việc hỏi tài khoản treo giờ (API 1 và gửi thử A07/A08 dùng chung)', () => {
  const tk = normalizeTkConfig({ enabled: true, link: 'https://shlxcgdbcantho.huelms.com', link2: 'https://shlxcgdbtaydo.huelms.com', dangDung: 1 }), schools = normalizeSchools(null);
  it('chưa chọn trường: link chung đang dùng, link_khac là link còn lại, truong rỗng', () => {
    expect(tkLinkData(tk, schools, 0, {})).toEqual({ link: 'https://shlxcgdbcantho.huelms.com', link_khac: 'https://shlxcgdbtaydo.huelms.com', truong: '' });
    expect(tkLinkData({ ...tk, dangDung: 2 }, schools, 0, null)).toEqual({ link: 'https://shlxcgdbtaydo.huelms.com', link_khac: 'https://shlxcgdbcantho.huelms.com', truong: '' });
  });
  it('đã chọn trường: link của trường, link_khac rỗng, có tên trường', () => {
    expect(tkLinkData(tk, schools, 0, { truong_id: 2 })).toEqual({ link: 'https://ttdtvithanh.huelms.com', link_khac: '', truong: 'Vị Thanh' });
  });
  it('khóa đã chọn trường: theo trường của khóa dù hồ sơ chọn trường khác', () => {
    expect(tkLinkData(tk, schools, 3, { truong_id: 2 })).toEqual({ link: 'https://shlxcgdbtaydo.huelms.com', link_khac: '', truong: 'Tây Đô' });
  });
  it('trường đã bị xóa: quay về link chung', () => {
    expect(tkLinkData(tk, schools, 0, { truong_id: 9 })).toEqual({ link: 'https://shlxcgdbcantho.huelms.com', link_khac: 'https://shlxcgdbtaydo.huelms.com', truong: '' });
  });
});

import { treoGioTomTat } from './n8n-jobs';
describe('mục treo_gio trong tóm tắt học viên', () => {
  const tk = normalizeTkConfig({ enabled: true, link: 'https://shlxcgdbcantho.huelms.com', link2: '', dangDung: 1, matKhau: '123456' }), schools = normalizeSchools(null), lms = { url: 'https://lt.huelms.com', password: '999' };
  it('đã xếp khóa của trường Vị Thanh: tên + link trường; không trả CCCD; trạng thái tài khoản và giờ học', () => {
    expect(treoGioTomTat({ tk, schools, khoaTruongId: 2, data: { truong_id: 3, tkTreoGio: { trang_thai: 'chua_co' } }, lms, coCccd: true, online: { can: 120, da: 35.5 } }))
      .toEqual({ ap_dung: true, truong: 'Vị Thanh', link_hoc: 'https://ttdtvithanh.huelms.com', cho_xep_khoa: false, ten_dang_nhap_kieu: 'so_cccd', co_cccd: true, mat_khau_mac_dinh: '123456', trang_thai_tk: 'chua_co', gio_da_hoc: 35.5, gio_can: 120 });
  });
  it('chưa xếp khóa có trường: không có link, cho_xep_khoa = true, vẫn nói tên trường trong hồ sơ', () => {
    expect(treoGioTomTat({ tk, schools, khoaTruongId: 0, data: { truong_id: 2 }, lms, coCccd: true, online: { can: 120, da: 0 } })).toMatchObject({ truong: 'Vị Thanh', link_hoc: '', cho_xep_khoa: true });
  });
  it('chưa trả lời; chương trình không có treo giờ thì giờ = null', () => {
    expect(treoGioTomTat({ tk, schools, khoaTruongId: 0, data: {}, lms, coCccd: false, online: null })).toMatchObject({ ap_dung: false, truong: '', link_hoc: '', cho_xep_khoa: false, co_cccd: false, trang_thai_tk: 'chua_tra_loi', gio_da_hoc: null, gio_can: null });
  });
  it('trạng thái lạ coi như chưa trả lời; da_cap giữ nguyên', () => {
    const off = normalizeTkConfig({});
    expect(treoGioTomTat({ tk: off, schools, khoaTruongId: 0, data: { tkTreoGio: { trang_thai: 'xyz' } }, lms, coCccd: true, online: null })).toMatchObject({ link_hoc: '', trang_thai_tk: 'chua_tra_loi', mat_khau_mac_dinh: '123456' });
    expect(treoGioTomTat({ tk, schools, khoaTruongId: 0, data: { tkTreoGio: { trang_thai: 'da_cap' } }, lms, coCccd: true, online: null }).trang_thai_tk).toBe('da_cap');
  });
});

describe('tin hồ sơ mới (ho_so_moi)', () => {
  it('là loại việc hợp lệ, mặc định TẮT, kênh OA + ZBS', () => {
    const r = normalizeN8nRules({});
    expect(HO_SO_MOI_JOB).toBe('ho_so_moi');
    expect((JOB_KINDS as readonly string[]).includes('ho_so_moi')).toBe(true);
    expect(r.loaiBat.ho_so_moi).toBe(false);
    expect(r.kenhGui.ho_so_moi).toBe('oa_zbs');
    expect(r.xacNhanLich.webhookHoSoMoi).toBe('');
  });
  it('lưu địa chỉ webhook riêng, không lẫn webhook xác nhận lịch', () => {
    const r = normalizeN8nRules({ xacNhanLich: { webhook: 'https://a.test/xn', webhookHoSoMoi: ' https://a.test/hsm ' }, loaiBat: { ho_so_moi: true } });
    expect(r.xacNhanLich).toMatchObject({ webhook: 'https://a.test/xn', webhookHoSoMoi: 'https://a.test/hsm' });
    expect(r.loaiBat.ho_so_moi).toBe(true);
  });
});

import { mocHoiTk } from './n8n-jobs';
it('mốc hỏi tài khoản treo giờ: lịch riêng trước, rồi ngày của khóa', () => {
  expect(mocHoiTk({ theoryStart: '2026-12-10', hasTheory: true }, '2026-12-01')).toBe('2026-12-10');
  expect(mocHoiTk({ theoryStart: null, hasTheory: false }, '2026-12-01')).toBe('2026-12-01');
  expect(mocHoiTk({ theoryStart: '2026-12-10', hasTheory: true }, '', '2026-12-20')).toBe('2026-12-20');   // vào khóa sau: tính từ ngày vào khóa
  expect(mocHoiTk({ theoryStart: '2026-12-10', hasTheory: true }, '', '2026-12-05')).toBe('2026-12-10');
  expect(mocHoiTk({ theoryStart: null, hasTheory: true }, '', '2026-12-05')).toBeNull();
  expect(mocHoiTk({ theoryStart: null, hasTheory: true }, '2026-12-01')).toBeNull();
  expect(mocHoiTk({ theoryStart: null, hasTheory: false }, '')).toBeNull();
});
