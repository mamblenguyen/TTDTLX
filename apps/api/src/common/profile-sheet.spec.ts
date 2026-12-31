import { paidAmount } from './student-rules';
import { CompareFacts, ProfileFacts, ProfileLayout, compareProfile, matchRows, hinhThucTheoMau, sheetDay, money, planDone, planProfile, profileLayout, statusText, tuitionCells } from './profile-sheet';

const head = ['STT', 'HỌ TÊN', 'SĐT', 'LT', '', '', 'SÂN THÔ', '', 'DAT', '', '', '', '', 'HỆ THỐNG', ''];
const sub = ['', '', '', 'B1', 'B2', 'B3', 'B1', 'B2', 'TỔNG', 'Km', 'ngày', 'Km', 'ngày', 'MÃ LINK', 'GIỜ DAT (tổng / đêm / STĐ)'];
const blank = (name: string, phone: string) => ['1', name, phone, '', '', '', '', '', '810', '', '', '', '', 'abc', ''];
const facts = (o: Partial<ProfileFacts> = {}): ProfileFacts => ({ id: 7, name: 'Võ Văn Test', phone: '0352000001', lt: ['2026-12-10', '2026-12-17'], san: ['2026-12-20'], dat: [{ date: '2026-12-22', km: 55.5 }], summary: '4 / 1 / 0', done: null, ...o });
const lay = () => profileLayout([head, sub]) as ProfileLayout;
const apply = (grid: string[][], edits: { row: number; col: number; value: string }[]) => { const g = grid.map((r) => [...r]); for (const e of edits) (g[e.row] ??= [])[e.col] = e.value; return g; };

describe('ghi sheet danh sách hồ sơ', () => {
  it('nhận đúng cột theo tiêu đề hai dòng; tab khác mẫu thì báo lỗi', () => {
    expect(lay()).toMatchObject({ data: 2, name: 1, phone: 2, lt: [3, 4, 5], san: [6, 7], dat: [[9, 10], [11, 12]], hours: 14 });
    expect(typeof profileLayout([['a', 'b'], ['c']])).toBe('string');
  });
  it('điền ô trống; chạy lại không ghi gì; không đụng cột TỔNG, MÃ LINK', () => {
    const g = [head, sub, blank('Võ Văn Test', '352000001')];
    const p = planProfile(g, lay(), [facts()], {});
    expect(p.matched).toBe(1); expect(p.edits.map((e) => [e.col, e.value])).toEqual([[3, '10/12/2026'], [4, '17/12/2026'], [6, '20/12/2026'], [9, '55,5'], [10, '22/12/2026'], [14, '4 / 1 / 0']]);
    expect(planProfile(apply(g, p.edits), lay(), [facts()], p.state).edits).toEqual([]);
  });
  it('ô người/n8n đã điền giữ nguyên, không ghi trùng ngày; ngày lạ thì báo', () => {
    const r = blank('Võ Văn Test', '0352000001'); r[3] = '17/12'; r[6] = '01/01/2027'; r[14] = 'n8n ghi';
    const p = planProfile([head, sub, r], lay(), [facts()], {});
    expect(p.edits.filter((e) => e.col <= 7).map((e) => [e.col, e.value])).toEqual([[4, '10/12/2026'], [7, '20/12/2026']]);
    expect(p.edits.some((e) => e.col === 14)).toBe(false); expect(p.issues.join()).toContain('01/01/2027');
  });
  it('buổi bị hủy/đổi: sửa hoặc xoá đúng ô hệ thống đã ghi; ô đã bị người sửa thì thôi', () => {
    const g = [head, sub, blank('Võ Văn Test', '0352000001')], p = planProfile(g, lay(), [facts()], {}), g2 = apply(g, p.edits);
    g2[2][4] = 'nghỉ';
    const q = planProfile(g2, lay(), [facts({ lt: ['2026-12-10'], san: [], summary: '8 / 1 / 0' })], p.state);
    expect(q.edits.map((e) => [e.col, e.value])).toEqual([[6, ''], [14, '8 / 1 / 0']]);
  });
  it('xếp lại lịch lý thuyết (mốc ltAt đổi): ghi đè đủ ô LT, kể cả ô gõ tay; cùng mốc thì giữ ô gõ tay', () => {
    const g = [head, sub, blank('Võ Văn Test', '0352000001')], f1 = facts({ ltAt: 'A', lt: ['2026-12-10', '2026-12-17'], san: [], dat: [], summary: '' }), p = planProfile(g, lay(), [f1], {});
    expect(p.state['7|ltAt']).toBe('A');
    const g2 = apply(g, p.edits); g2[2][3] = '24/12';   // nhân viên gõ tay ô B1
    expect(planProfile(g2, lay(), [f1], p.state).edits.filter((e) => e.col === 3)).toEqual([]);   // cùng mốc: ô gõ tay B1 được giữ
    const f2 = facts({ ltAt: 'B', lt: ['2026-12-31', '2027-01-07', '2027-01-14'], san: [], dat: [], summary: '' }), q = planProfile(g2, lay(), [f2], p.state);
    expect(q.edits.filter((e) => e.col <= 5).map((e) => [e.col, e.value])).toEqual([[3, '31/12/2026'], [4, '07/01/2027'], [5, '14/01/2027']]);
    expect(q.state['7|ltAt']).toBe('B');
    // lần ghi đầu tiên sau khi nâng cấp (chưa có mốc cũ): chỉ ghi nhớ mốc, không ghi đè ô đã có
    const first = planProfile(g2, lay(), [f2], { '7|lt0': '10/12/2026' });
    expect(first.edits.filter((e) => e.col === 3)).toEqual([]); expect(first.state['7|ltAt']).toBe('B');
  });
  it('không khớp hoặc trùng thì bỏ qua và báo; không thêm dòng mới', () => {
    const p = planProfile([head, sub, blank('Người Lạ', '0900000000'), blank('Võ Văn Test', '0352000001'), blank('Võ Văn Test', '0352000001')], lay(), [facts()], {});
    expect(p.matched).toBe(1); expect(p.issues).toHaveLength(2); expect(p.edits.every((e) => e.row === 3)).toBe(true);
  });
  it('tab ĐỦ DAT: chỉ thêm người đã đủ và chưa có', () => {
    const g = [['STT', 'HỌ TÊN', 'SĐT', 'KHÓA', 'HẠNG', 'KM', 'GIỜ', 'GIỜ ĐÊM', 'NGÀY ĐỦ', 'TRẠNG THÁI'], ['1', 'Đã Có', '0900000001']];
    const done = { course: 'B', hang: 'B số sàn', km: 810, hours: 20, night: 2, date: '2026-12-30' };
    const p = planDone(g, [facts({ done }), facts({ id: 8, name: 'Đã Có', phone: '900000001', done }), facts({ id: 9, name: 'Chưa Đủ' })]);
    expect(p.edits.map((e) => e.value)).toEqual(['2', 'Võ Văn Test', '0352000001', 'B', 'B số sàn', '810', '20', '2', '30/12/2026']);
    expect(p.edits.every((e) => e.row === 2)).toBe(true);
  });

  it('tiêu đề đúng như sheet thật (47 cột, A → AU)', () => {
    const top = ['STT', 'HỌ TÊN', 'NĂM SINH', 'CCCD', 'KHÓA', 'KSK', 'SĐT', 'GÓI', 'HP L1', 'HP L2', 'HP L3', 'NHÂN VIÊN', 'ĐỊA ĐIỂM', 'GHI CHÚ',
      'LT', '', '', '', '', '', 'SÂN THÔ', '', '', '', '', '', '120H', '', 'DAT', '', '', '', '', '', '', '', '', '', '', 'HỆ THỐNG'];
    const b = ['B1', 'B2', 'B3', 'B4', 'B5', 'B6'];
    const bottom = [...Array(14).fill(''), ...b, ...b, 'NGÀY HỌC', 'TIẾN ĐỘ', 'TỔNG', ...Array(5).fill(['Km', 'ngày']).flat(), 'HẠNG', 'ZALO ID', 'HÌNH THỨC LT', 'TRẠNG THÁI', 'MÃ LINK', 'NHẬT KÝ HỆ THỐNG', 'HẠN GIẤY TỜ HV', 'GIỜ DAT (tổng / đêm / STĐ)'];
    expect(bottom).toHaveLength(47);
    expect(profileLayout([top, bottom])).toEqual({ data: 2, name: 1, phone: 6, code: -1, lt: [14, 15, 16, 17, 18, 19], san: [20, 21, 22, 23, 24, 25], dat: [[29, 30], [31, 32], [33, 34], [35, 36], [37, 38]], hours: 46, hang: 39, mode: 41, status: 42, hp: [8, 9, 10], place: 12, treo: 26, stt: 0, dob: 2, cccd: 3, course: 4 });
  });

  it('chỉ ghi cột được bật; HẠNG và HÌNH THỨC LT chỉ khi bật; cột tắt không bị sửa hay xoá', () => {
    const h = [...head, '', ''], b = [...sub, 'HẠNG', 'HÌNH THỨC LT'], g = [h, b, [...blank('Võ Văn Test', '0352000001'), '', '']];
    const l = profileLayout(g) as ProfileLayout, f = facts({ hang: 'B số sàn', mode: 'Online' });
    expect(l).toMatchObject({ hang: 15, mode: 16 });
    expect(planProfile(g, l, [f], {}).edits.map((e) => e.col)).not.toContain(15);   // mặc định tắt
    expect(planProfile(g, l, [f], {}, ['hang', 'mode']).edits.map((e) => [e.col, e.value])).toEqual([[15, 'B số sàn'], [16, 'Online']]);
    const all = planProfile(g, l, [f], {}, ['lt', 'san']);
    expect(new Set(all.edits.map((e) => e.col))).toEqual(new Set([3, 4, 6])); expect(all.ids).toEqual([7]);
    const off = planProfile(apply(g, all.edits), l, [facts({ lt: [], san: [] })], all.state, []);
    expect(off.edits).toEqual([]); expect(off.state).toEqual(all.state);
  });

  it('học phí ghi kiểu "2tr6 (1/12)"; trừ phiếu hoàn; ô người gõ khác thì giữ và báo', () => {
    expect([2_600_000, 15_500_000, 3_000_000, 2_050_000, 500_000, 1000].map(money)).toEqual(['2tr6', '15tr5', '3tr', '2tr05', '500k', '1k']);
    const hp = tuitionCells([
      { code: 'PT2', amount: 3_000_000, date: '2026-12-09' }, { code: 'PT1', amount: 2_600_000, date: '2026-12-01' },
      { code: 'PT3', amount: 1_000_000, date: '2026-12-10' }, { code: 'HT1', amount: -1_000_000, date: '2026-12-11', original: 'PT3' },
      { code: 'PT4', amount: 4_000_000, date: '2027-01-05' }, { code: 'HT2', amount: -500_000, date: '2027-01-06', note: 'giảm PT4' },
    ]);
    expect(hp).toEqual(['2tr6 (1/12)', '3tr (9/12)', '3tr5 (5/1)']);
    const top = ['HỌ TÊN', 'SĐT', 'HP L1', 'HP L2', 'LT', 'SÂN THÔ'], bottom = ['', '', '', '', 'B1', 'B1'];
    const l = profileLayout([top, bottom]) as ProfileLayout, g = [top, bottom, ['Võ Văn Test', '0352000001', 'đóng tay']];
    expect(planProfile(g, l, [facts({ hp })], {}).edits.map((e) => e.col)).not.toContain(3);   // mặc định tắt
    const p = planProfile(g, l, [facts({ hp })], {}, ['hp']);
    expect(p.edits.map((e) => [e.col, e.value])).toEqual([[3, '3tr (9/12)']]); expect(p.issues.join()).toContain('đóng tay');
  });

  it('tổng các ô học phí luôn bằng số "đã thu" của hệ thống (tiền đóng trước, hoàn không gắn phiếu, điều chỉnh)', () => {
    const vnd = (t: string) => { const v = t.split(' ')[0]; if (v.endsWith('k')) return Number(v.slice(0, -1)) * 1000; const [tr, rest] = v.split('tr'); return Number(tr) * 1_000_000 + (rest ? Number(rest.padEnd(6, '0')) : 0); };
    const p = (code: string, amount: number, date: string, o = {}) => ({ code, amount, date, ...o });
    const cases: [ReturnType<typeof p>[], unknown, unknown, string[]][] = [
      [[p('A', 2_600_000, '2026-12-01')], 3_000_000, 0, ['3tr', '2tr6 (1/12)']],
      [[], undefined, 4_000_000, ['4tr']],
      [[p('A', 2_000_000, '2026-12-01'), p('B', 3_000_000, '2026-12-02'), p('HT', -3_500_000, '2026-12-03', { note: 'nghỉ học; CK123' })], 0, 0, ['1tr5 (1/12)']],
      [[p('A', 2_000_000, '2026-12-01'), p('HT', -2_000_000, '2026-12-02')], 0, 0, []],
      [[p('A', 1_000_000, '2026-12-01'), p('B', 1_000_000, '2026-12-02'), p('C', 1_000_000, '2026-12-03'), p('D', 1_000_000, '2026-12-04')], 0, 0, ['1tr (1/12)', '1tr (2/12)', '1tr (3/12)', '1tr (4/12)']],
    ];
    for (const [rows, opening, legacy, want] of cases) {
      const got = tuitionCells(rows, opening, legacy);
      expect(got).toEqual(want);
      expect(got.reduce((a, t) => a + vnd(t), 0)).toBe(paidAmount(opening as number, rows.reduce((a, r) => a + r.amount, 0), rows.length, legacy as number));
    }
  });

  it('tự thêm dòng: chỉ người đủ điều kiện; không dòng đôi; dòng bị xoá không thêm lại', () => {
    const g = [head, sub, blank('Người Sẵn Có', '0900000001')];
    const list = [facts({ addable: true, khoa: 'Bss', dob: '2000-01-02' }), facts({ id: 8, name: 'Chưa Lịch', phone: '0900000008' }), facts({ id: 9, name: 'Người Sẵn Có', phone: '0900000999', addable: true })];
    expect(planProfile(g, lay(), list, {}).edits.filter((e) => e.row > 2)).toEqual([]);   // mặc định tắt
    const p = planProfile(g, lay(), list, {}, ['row', 'san']);
    expect(p.edits.filter((e) => e.row === 3).map((e) => e.value)).toEqual(['2', 'Võ Văn Test', '0352000001', '7', '20/12/2026']);
    expect(p.issues.join()).toContain('trùng tên'); expect(p.edits.some((e) => e.row > 3)).toBe(false);
    const g2 = apply(g, p.edits);
    expect(planProfile(g2, profileLayout(g2) as ProfileLayout, list, p.state, ['row', 'san']).edits).toEqual([]);                    // chạy lại không thêm nữa
    expect(planProfile(g, lay(), list, p.state, ['row', 'san']).edits.filter((e) => e.row > 2)).toEqual([]);   // người dùng xoá dòng: không thêm lại
  });

  it('hai hồ sơ trùng tên và số điện thoại: không thêm dòng trơ, báo để gộp hồ sơ', () => {
    const p = planProfile([head, sub], lay(), [facts({ addable: true }), facts({ id: 8, addable: true })], {}, ['row', 'san']);
    expect(p.edits.map((e) => e.value)).toEqual(['MÃ HV']); expect(p.issues).toHaveLength(1); expect(p.issues[0]).toContain('nhiều hồ sơ');
  });

  it('trạng thái học và hình thức LT tự cập nhật ô do hệ thống ghi, giữ ô người gõ', () => {
    const today = '2026-12-18', lt = ['2026-12-10', '2026-12-17', '2026-12-24', '2026-12-31', '2027-01-07', '2027-01-14'];
    expect(statusText({ lt: [], hasMode: false, done: false }, today)).toBe('Chưa đăng ký LT');
    expect(statusText({ lt, hasMode: true, done: false }, today)).toBe('Đang học LT (2/6)');
    expect(statusText({ lt, hasMode: true, done: false }, '2027-01-14')).toBe('Đủ LT');
    expect(statusText({ lt, hasMode: true, done: true }, today)).toBe('Đủ DAT');
    const h = [...head, '', ''], b = [...sub, 'HÌNH THỨC LT', 'TRẠNG THÁI'], g = [h, b, [...blank('Võ Văn Test', '0352000001'), '', '']];
    const l = profileLayout(g) as ProfileLayout, cols = ['status', 'mode'];
    expect(l.status).toBe(16);
    const p1 = planProfile(g, l, [facts({ mode: 'Online', status: 'Đang học LT (2/6)' })], {}, cols);
    expect(p1.edits.map((e) => [e.col, e.value])).toEqual([[16, 'Đang học LT (2/6)'], [15, 'Online']]);
    const g2 = apply(g, p1.edits);
    const p2 = planProfile(g2, l, [facts({ mode: 'Trực tiếp', status: 'Đang học LT (3/6)' })], p1.state, cols);
    expect(p2.edits.map((e) => e.value)).toEqual(['Đang học LT (3/6)', 'Trực tiếp']);
    g2[2][16] = 'gõ tay';
    expect(planProfile(g2, l, [facts({ status: 'Đủ LT' })], p1.state, ['status']).edits).toEqual([]);
  });
});

describe('học viên chưa có SĐT trên sheet hồ sơ', () => {
  const h = ['STT', 'HỌ TÊN', 'NĂM SINH', 'CCCD', 'SĐT', 'LT', 'SÂN THÔ', 'HỆ THỐNG', ''], sb = ['', '', '', '', '', 'B1', 'B1', 'TRẠNG THÁI', 'MÃ LINK'];
  const L = () => profileLayout([h, sb]) as ProfileLayout, cols = ['row', 'status'];
  const hv = (id: number, name: string, o: Partial<ProfileFacts> = {}): ProfileFacts => ({ id, name, phone: '', lt: [], san: [], dat: [], summary: '', done: null, status: 'Chưa đăng ký LT', addable: true, ...o });
  const run = (g: string[][], list: ProfileFacts[], state = {}) => { const p = planProfile(g, profileLayout(g) as ProfileLayout, list, state, cols); return { p, g: apply(g, p.edits) }; };
  const dong = (name: string, dob = '', cccd = '', sdt = '') => ['1', name, dob, cccd, sdt];

  it('chưa có SĐT vẫn được thêm; cột MÃ HV tạo sau cột cuối, không đụng MÃ LINK; bổ sung SĐT thì điền đúng dòng, không thêm dòng', () => {
    const a = hv(224384, 'Thích Thanh Thiện', { dob: '2001-03-12' }), { p, g } = run([h, sb], [a]);
    expect(p.newCol).toBe(9); expect(g[1][9]).toBe('MÃ HV'); expect(g[2]).toEqual(['1', 'Thích Thanh Thiện', '12/03/2001', undefined, undefined, undefined, undefined, 'Chưa đăng ký LT', undefined, (224384).toString(36)]);
    expect(run(g, [a], p.state).p.edits).toEqual([]);
    const b = { ...a, phone: '0352000099' }, q = run(g, [b], p.state);
    expect(q.p.edits.map((e) => [e.row, e.col, e.value])).toEqual([[2, 4, '0352000099']]); expect(q.g).toHaveLength(3);
    // xoá SĐT trên hệ thống không xoá trên sheet; đổi SĐT thì sửa ô do hệ thống ghi, ô người gõ thì giữ
    expect(run(q.g, [a], q.p.state).p.edits).toEqual([]);
    expect(run(q.g, [{ ...a, phone: '0352000088' }], q.p.state).p.edits.map((e) => e.value)).toEqual(['0352000088']);
    const tay = q.g.map((r) => [...r]); tay[2][4] = '0911'; expect(run(tay, [{ ...a, phone: '0352000088' }], q.p.state).p.edits).toEqual([]);
    // sửa tên hồ sơ: dòng hệ thống thêm được sửa theo, không kẹt
    expect(run(g, [{ ...a, name: 'Thích Thanh Thiên Ân' }], p.state).p.edits.map((e) => [e.col, e.value])).toEqual([[1, 'Thích Thanh Thiên Ân']]);
    // nhân viên xoá dòng: không thêm lại
    expect(run([h, g[1]], [a], p.state).p.edits).toEqual([]);
  });
  it('khớp dòng có sẵn không SĐT theo họ tên + năm sinh (ghi đủ ngày hoặc chỉ năm) và theo CCCD; ghi mã, không thêm dòng', () => {
    const list = [hv(1, 'Nguyễn Phan Huyền Trang', { dob: '1984-03-02' }), hv(2, 'Nguyễn Minh Mẫn', { dob: '1997-04-07', phone: '0352000002' }), hv(3, 'Trần Có Thẻ', { cccd: '086097003199' })];
    const { p, g } = run([h, sb, dong('Nguyễn Phan Huyền Trang', '02/03/1984'), dong('nguyễn minh mẫn', '1997'), dong('Trần Có The', '', '86097003199')], list);
    expect(p.issues).toEqual([]); expect(g).toHaveLength(5); expect(g.slice(2).map((r) => r[9])).toEqual(['1', '2', '3']); expect(g[3][4]).toBe('0352000002');
    expect(run(g, list, p.state).p.edits).toEqual([]);
  });
  it('mã HV đi trước: dòng chỉ có tên ở trên không giành mất học viên của dòng có mã ở dưới', () => {
    const hh = [...h, ''], ss = [...sb, 'MÃ HV'], g = [hh, ss, dong('Lê Trùng', '1990'), [...dong('Lê Trùng', '1990'), '', '', '', '', '5']];
    const m = matchRows(g, profileLayout(g) as ProfileLayout, [{ id: 5, name: 'Lê Trùng', phone: '', dob: '1990-02-02' }]);
    expect([...m.rows]).toEqual([[3, 5]]); expect(m.issues.get(2)).toContain('dòng trùng');
  });
  it('không đoán: hai người cùng tên cùng năm thì báo; khác năm sinh hoặc khác CCCD là người khác nên được thêm dòng riêng', () => {
    const g0 = [h, sb, dong('Trần Văn An', '1990')];
    const hai = run(g0, [hv(1, 'Trần Văn An', { dob: '1990-02-02' }), hv(2, 'Trần Văn An', { dob: '1990-05-05', phone: '0352000005' })]);
    expect(hai.g).toHaveLength(3); expect(hai.p.issues.join()).toContain('nhiều hồ sơ cùng tên và năm sinh');
    const khac = run(g0, [hv(3, 'Trần Văn An', { dob: '2000-02-02' })]);
    expect(khac.g).toHaveLength(4); expect(khac.g[3][1]).toBe('Trần Văn An'); expect(khac.p.matched).toBe(1);
    // chỉ trùng tên, dòng không có gì để phân biệt: không thêm, báo văn phòng
    const mo = run([h, sb, dong('Trần Văn An')], [hv(3, 'Trần Văn An', { dob: '2000-02-02' })]);
    expect(mo.g).toHaveLength(3); expect(mo.p.issues.join()).toContain('trùng tên');
    // cùng năm, SĐT hai bên khác nhau, ngày sinh không trùng đủ: không khớp
    expect(matchRows([h, sb, dong('Trần Văn An', '1990', '', '0352000009')], L(), [{ id: 1, name: 'Trần Văn An', phone: '0352000005', dob: '1990-02-02' }]).rows.size).toBe(0);
  });
  it('hai hồ sơ mới cùng tên, đều chưa có SĐT: khác năm sinh thì thêm cả hai, không phân biệt được thì báo; anh em chung SĐT vẫn thêm được', () => {
    expect(run([h, sb], [hv(1, 'Lý Song', { dob: '1990-01-05' }), hv(2, 'Lý Song', { dob: '1995-01-05' })]).g).toHaveLength(4);
    const x = run([h, sb], [hv(1, 'Lý Song'), hv(2, 'Lý Song')]); expect(x.g).toHaveLength(2); expect(x.p.issues[0]).toContain('nhiều hồ sơ');
    expect(run([h, sb], [hv(1, 'Lý Anh', { phone: '0352000001' }), hv(2, 'Lý Em', { phone: '0352000001' })]).g).toHaveLength(4);
  });
  it('chưa được phép tạo cột: chỉ báo thiếu cột MÃ HV, vẫn thêm dòng; dòng của hồ sơ nay là hạng A: giữ nguyên, báo đúng lý do', () => {
    const g = [h, sb, dong('Lý Đổi Hạng', '02/03/1984')], p = planProfile(g, profileLayout(g) as ProfileLayout, [hv(1, 'Lý Mới')], {}, cols, undefined, { taoCotMa: false, lyDoDong: new Map([[2, 'hồ sơ này hiện là hạng A']]) });
    expect(p.newCol).toBeUndefined(); expect(p.edits.some((e) => e.value === 'MÃ HV' || e.field.includes('Mã HV'))).toBe(false);
    expect(p.issues.join()).toContain('thiếu cột MÃ HV'); expect(p.edits.some((e) => e.value === 'Lý Mới')).toBe(true);
    expect(p.issues.join()).toContain('Lý Đổi Hạng): hồ sơ này hiện là hạng A'); expect(p.edits.some((e) => e.row === 2)).toBe(false);
  });
  it('tab ĐỦ DAT: đã thêm lúc chưa có SĐT thì có SĐT sau cũng không thêm lần hai', () => {
    const done = { course: 'B', hang: 'B', km: 1, hours: 1, night: 0, date: '' };
    expect(planDone([['STT', 'HỌ TÊN', 'SĐT'], ['1', 'Lý Song', '']], [hv(1, 'Lý Song', { phone: '0352000001', done })]).edits).toEqual([]);
  });
});

describe('so sánh sheet → hệ thống', () => {
  const h = ['STT', 'HỌ TÊN', 'SĐT', 'ĐỊA ĐIỂM', 'LT', '', '', 'SÂN THÔ', '', '120H', 'HỆ THỐNG'], sb = ['', '', '', '', 'B1', 'B2', 'B3', 'B1', 'B2', 'NGÀY HỌC', 'HÌNH THỨC LT'];
  const L = profileLayout([h, sb]) as ProfileLayout, base: CompareFacts = { id: 7, name: 'Võ Văn Test', phone: '0352000001', province: 'Cần Thơ', treoStart: '', mode: 'offline' };
  it('nhận cột ĐỊA ĐIỂM và 120H › NGÀY HỌC', () => { expect(L).toMatchObject({ place: 3, treo: 9, mode: 10 }); });
  it('liệt kê chỗ lệch: nơi đăng ký, ngày treo giờ, hình thức; cùng giá trị thì không báo', () => {
    const row = ['1', 'Võ Văn Test', '0352000001', 'Vị Thanh', '', '', '', '', '', '24/12', 'Online'];
    const r = compareProfile([h, sb, row], L, [base], '2026-12-29');
    expect(r.matched).toBe(1);
    expect(r.diffs.map((d) => [d.truong, d.sheet, d.heThong, d.apDung, d.giaTri])).toEqual([['dia_diem', 'Vị Thanh', 'Cần Thơ', true, 'Vị Thanh'], ['treo_gio', '24/12', '', true, '2026-12-24'], ['hinh_thuc', 'Online', 'Trực tiếp', false, 'Online']]);
    const same = compareProfile([h, sb, ['1', 'Võ Văn Test', '0352000001', 'cần thơ', '', '', '', '', '', '24/12/2026', 'Trực tiếp']], L, [{ ...base, treoStart: '2026-12-24' }], '2026-12-29');
    expect(same.diffs).toEqual([]);
  });
  it('hình thức theo màu ô LT B1: xanh = Online, trắng = Trực tiếp; chữ được ưu tiên; màu lạ hoặc không đọc được màu thì ghi "chưa ghi hình thức"', () => {
    const xanh = { r: 0, g: 0.6, b: 1 }, trang = { r: 1, g: 1, b: 1 }, vang = { r: 1, g: 1, b: 0 };
    expect([xanh, { r: 0, g: 0, b: 1 }, trang, vang, { r: 0, g: 1, b: 0 }, null, undefined].map((m) => hinhThucTheoMau(m))).toEqual(['online', 'online', 'offline', '', '', '', '']);
    const row = (b1: string, chu = '') => ['1', 'Võ Văn Test', '0352000001', '', b1, '', '', '', '', '', chu], so = (b1: string, chu: string, mau?: any) => { const r = compareProfile([h, sb, row(b1, chu)], L, [base], '2026-12-29', mau && [null, null, mau]); return [r.diffs.map((d) => `${d.truong}:${d.sheet}`), r.issues]; };
    expect(so('24/12', '', xanh)).toEqual([['hinh_thuc:Online (theo màu ô LT B1)'], []]);
    expect(so('24/12', '', trang)).toEqual([[], []]);
    expect(so('24/12', 'Trực tiếp', xanh)).toEqual([[], []]);
    for (const m of [vang, undefined]) expect(so('24/12', '', m)).toEqual([[], [expect.stringContaining('Chưa ghi hình thức (sheet chỉ tô màu)')]]);
    expect(so('', '', trang)).toEqual([[], []]); expect(so('', '')).toEqual([[], []]);
  });
  it('khác SĐT báo khi khớp theo mã; không khớp hồ sơ thì báo, ngày đọc không được thì báo', () => {
    const lay = { ...L, code: 11 } as ProfileLayout, row = ['1', 'Võ Văn Test', '0911111111', '', '', '', '', '', '', 'abc', '', '7'];
    const r = compareProfile([h, sb, row, ['2', 'Người Lạ', '0900000000']], lay, [base], '2026-12-29');
    expect(r.diffs.map((d) => d.truong)).toEqual(['sdt']); expect(r.issues.length).toBe(2);
  });
  it('đọc ngày trên sheet', () => {
    expect(sheetDay('24/12', '2026-12-29')).toBe('2026-12-24'); expect(sheetDay('3/1', '2026-12-29')).toBe('2026-01-03'); expect(sheetDay('15/03', '2026-12-29')).toBe('2026-03-15');
    expect(sheetDay('24/12/26', '2026-12-29')).toBe('2026-12-24'); expect(sheetDay('31/02', '2026-12-29')).toBe(''); expect(sheetDay('abc', '2026-12-29')).toBe('');
  });
});
