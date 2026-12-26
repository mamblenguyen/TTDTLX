import { DesiredLine, LEAVE_RANGE, Merge, PERIOD_BLOCK, SyncState, SysLeave, analyzeTab, coversBlock, findLeaves, hLabel, isLeaveText, keyOf, lineText, locate, normName, parseLineRange, planLeaveMarks, planTab, sameDesired } from './sheet-plan';
import { SAN_THO_BLOCKS } from './practice';

const mkGrid = (): string[][] => [
  ...Array.from({ length: 8 }, () => ['', '', '', '', '', '']),
  ['', 'Buổi', 'Thầy Dũng', 'Thầy Khoa', 'KHƯƠNG', 'Thầy Lê Dũng'],
  ['', 'Buổi', '0944412385', '0918932146', '0963445656', ''],
  ['', '', '', '', '', ''],
  ['T3 (1/12)', 'Sáng', 'NGHỈ', '', '', ''],
  ['', 'Chiều', 'NGHỈ', '7h30-17h30 | DAT | Anh Hiếu | 11/03/2000 | BK1 | - | Hẹn 85 | -', '', ''],
  ['', 'Tối', '', '', '', ''],
  ['', 'Tối', '', 'Vios 37', '', ''],
  ['T4 (2/12)', 'Sáng', '', '', '', ''],
  ['', 'Chiều', '', '', '', ''],
  ['', 'Tối', '', '', '', ''],
  ['', 'Tối', '', '', '', ''],
  ['T6 (1/1)', 'Sáng', '', '', '', ''],
];
const merges: Merge[] = [{ r1: 11, c1: 2, r2: 13, c2: 3 }, { r1: 12, c1: 3, r2: 13, c2: 4 }];   // C12:C13 (Thầy Dũng nghỉ cả ngày)
const W = { from: '2026-12-01', to: '2026-12-31' };
const khoa = (date: string, period: 'sang' | 'chieu' | 'toi', id: string, name: string, extra = ''): DesiredLine => ({ id, date, period, teacherId: 7, teacher: 'Thầy Khoa', text: lineText({ start: '07:30', end: '11:00', name, dob: '2005-04-01', klass: 'BK45', phone: '0901', vehicle: '65A-417.37' }) + extra });
const empty = (): SyncState => ({ entries: {} });
const run = (grid: string[][], desired: DesiredLine[], state: SyncState, m: Merge[] = merges) => planTab({ year: 2026, month: 12, grid, merges: m, desired, state, ...W });

describe('sheet-plan', () => {
  it('định dạng: giờ, tên, dòng như các ô nhập tay', () => {
    expect(hLabel('07:30')).toBe('7h30'); expect(hLabel('11:00')).toBe('11h'); expect(hLabel('17:30')).toBe('17h30'); expect(hLabel('18:00')).toBe('18h');
    expect(normName('KHƯƠNG')).toBe(normName('Thầy Khương')); expect(normName('Thầy Lê Dũng')).not.toBe(normName('Thầy Dũng'));
    expect(lineText({ start: '07:30', end: '11:00', name: ' Nguyễn  Văn A ', dob: '2005-04-01', klass: 'BK45', phone: '0901', vehicle: '65A-417.37' })).toBe('7h30-11h | Sân thô | Nguyễn Văn A | 01/04/2005 | BK45 | 0901 | - | Xe 65A-417.37');
    expect(lineText({ start: '13:00', end: '17:30', name: 'B' })).toBe('13h-17h30 | Sân thô | B | - | - | - | - | -');
  });

  it('nhận ra cột thầy (kể cả KHƯƠNG), dòng Sáng/Chiều/Tối của từng ngày; dòng "Tối" thứ hai (xe) bị bỏ; 1/1 thuộc năm sau', () => {
    const l = locate(mkGrid(), 2026, 12)!;
    expect(l.cols.get(normName('Thầy Khương'))).toBe(4); expect(l.cols.get(normName('Thầy Khoa'))).toBe(3);
    expect(l.rows.get('2026-12-01')).toEqual({ sang: 11, chieu: 12, toi: 13 }); expect(l.rows.get('2026-12-02')).toEqual({ sang: 15, chieu: 16, toi: 17 });
    expect(l.rows.get('2027-01-01')).toEqual({ sang: 19 });
    expect(locate([['a']], 2026, 12)).toBeNull();
  });

  it('nhãn ngày lặp ở mọi dòng của ngày (đọc từ Excel) vẫn nhận đúng dòng Sáng/Chiều/Tối', () => {
    const g = mkGrid(); for (const r of [12, 13, 14]) g[r][0] = 'T3 (1/12)';
    expect(locate(g, 2026, 12)!.rows.get('2026-12-01')).toEqual({ sang: 11, chieu: 12, toi: 13 });
  });

  it('tab tháng 1/2027: nhãn ngày không ngoặc "T6 01/01", "CN 10/01", "Chủ nhật 3/1"; không nhầm ngày sinh dd/mm/yyyy', () => {
    const g = mkGrid(); g[11][0] = 'T6 01/01'; g[15][0] = 'CN 10/01'; g[19][0] = 'Chủ nhật 3/1';
    const l = locate(g, 2027, 1)!;
    expect(l.rows.get('2027-01-01')).toEqual({ sang: 11, chieu: 12, toi: 13 }); expect(l.rows.get('2027-01-10')).toEqual({ sang: 15, chieu: 16, toi: 17 }); expect(l.rows.get('2027-01-03')).toEqual({ sang: 19 });
    const g2 = mkGrid(); g2[11][0] = 'T6 01/01'; g2[15][0] = '21/01/2001'; g2[19][0] = 'Ghi chú 5/1';
    expect([...locate(g2, 2027, 1)!.rows.keys()]).toEqual(['2027-01-01']);   // ngày sinh và chữ tự do không phải nhãn ngày
    const f = findLeaves(g, [{ r1: 11, c1: 2, r2: 13, c2: 3 }], 2027, 1);   // NGHỈ đọc được trên tab tháng 1
    expect(f.map((x) => `${x.teacher}|${x.date}|${x.from}-${x.to}`)).toEqual(['Thầy Dũng|2027-01-01|00:00-17:30']);
  });

  it('ô "Chiều" ở cột B bị để trống (CN 13/12) vẫn nhận ra dòng Chiều', () => {
    const g = mkGrid(); g[12][1] = '';
    expect(locate(g, 2026, 12)!.rows.get('2026-12-01')).toEqual({ sang: 11, chieu: 12, toi: 13 });
  });

  it('nhãn ngày viết tự do: "T4 ( 9/12 )", "CN ( 6/12)", "T5(3/12)"', () => {
    const g = mkGrid(); g[15][0] = 'T4 ( 9/12 )'; g[19][0] = 'CN ( 6/12)';
    const l = locate(g, 2026, 12)!; expect(l.rows.get('2026-12-09')).toEqual({ sang: 15, chieu: 16, toi: 17 }); expect(l.rows.get('2026-12-06')).toBeDefined();
  });

  it('ghi mỗi học viên một dòng vào ô của thầy; giữ dòng người khác nhập; chạy lại không đổi gì', () => {
    const g = mkGrid(), d = [khoa('2026-12-01', 'chieu', '1:10', 'Học viên A'), khoa('2026-12-01', 'chieu', '1:11', 'Học viên B')], r = run(g, d, empty());
    expect(r.edits).toHaveLength(1); expect(r.written).toBe(2);
    const cell = g[12][3].split('\n'); expect(cell).toHaveLength(3); expect(cell[0]).toContain('DAT | Anh Hiếu'); expect(cell[1]).toContain('Học viên A'); expect(cell[2]).toContain('Học viên B');
    const again = run(g, d, r.state); expect(again.edits).toEqual([]); expect(again.written).toBe(0); expect(again.conflicts).toEqual([]);
  });

  it('học viên rời buổi thì chỉ xóa đúng dòng của họ; dòng người khác giữ nguyên', () => {
    const g = mkGrid(), d = [khoa('2026-12-01', 'chieu', '1:10', 'Học viên A'), khoa('2026-12-01', 'chieu', '1:11', 'Học viên B')], r1 = run(g, d, empty());
    const r2 = run(g, [d[1]], r1.state);
    expect(r2.removed).toBe(1); const lines = g[12][3].split('\n'); expect(lines).toHaveLength(2); expect(lines[0]).toContain('Anh Hiếu'); expect(lines[1]).toContain('Học viên B');
    const r3 = run(g, [], r2.state); expect(r3.removed).toBe(1); expect(g[12][3]).toContain('Anh Hiếu'); expect(g[12][3]).not.toContain('Học viên'); expect(r3.state.entries).toEqual({});
  });

  it('đổi thầy/xe (nội dung dòng đổi): dòng cũ bị thay bằng dòng mới, không nhân đôi', () => {
    const g = mkGrid(), a = khoa('2026-12-02', 'sang', '2:10', 'Học viên A'), r1 = run(g, [a], empty());
    const a2 = { ...a, text: a.text.replace('65A-417.37', '65A-414.45') }, r2 = run(g, [a2], r1.state);
    expect(g[15][3].split('\n')).toEqual([a2.text]); expect(r2.removed).toBe(1); expect(r2.written).toBe(1);
  });

  it('người sắp lịch đã sửa tay dòng do hệ thống ghi: KHÔNG ghi đè, KHÔNG nhân đôi, chỉ báo một lần', () => {
    const g = mkGrid(), a = khoa('2026-12-02', 'sang', '2:10', 'Học viên A'), r1 = run(g, [a], empty());
    g[15][3] = g[15][3].replace('- | Xe', 'Hẹn Tây Đô | Xe');   // sửa tay
    const edited = g[15][3], r2 = run(g, [a], r1.state);
    expect(r2.edits).toEqual([]); expect(g[15][3]).toBe(edited); expect(r2.conflicts.join(' ')).toContain('đã bị sửa tay');
    const r3 = run(g, [a], r2.state); expect(r3.edits).toEqual([]); expect(r3.conflicts).toEqual([]);   // lần sau im lặng
    const r4 = run(g, [], r3.state); expect(r4.edits).toEqual([]); expect(g[15][3]).toBe(edited); expect(r4.state.entries).toEqual({});   // học viên rời: dòng đã sửa tay vẫn giữ
  });

  it('học viên đã được người sắp lịch tự nhập dòng "Sân thô" trong ô: không thêm dòng trùng, không đụng dòng đó', () => {
    const g = mkGrid(); g[15][3] = '7h30-9h | Sân thô | Học Viên A | 01/04/2005 | C1 | 0399 | Hẹn Tây Đô | ghi chú riêng';
    const a = khoa('2026-12-02', 'sang', '2:10', 'Học viên A'), b2 = khoa('2026-12-02', 'sang', '2:11', 'Học viên B'), r = run(g, [a, b2], empty());
    const lines = g[15][3].split('\n'); expect(lines).toHaveLength(2); expect(lines[0]).toContain('ghi chú riêng'); expect(lines[1]).toContain('Học viên B'); expect(r.written).toBe(1);
    const r2 = run(g, [], r.state); expect(g[15][3]).toContain('ghi chú riêng'); expect(g[15][3]).not.toContain('Học viên B'); expect(r2.removed).toBe(1);   // chỉ xóa dòng do hệ thống ghi
  });

  it('so khớp nhanh: dòng cần có đúng bằng dòng đã ghi (trong cửa sổ) thì khỏi đọc/ghi sheet; thêm, bớt hoặc đổi nội dung thì phải chạy', () => {
    const a = khoa('2026-12-05', 'sang', '1:1', 'A'), b = khoa('2026-12-05', 'chieu', '1:2', 'B'), st = (...l: DesiredLine[]): SyncState => ({ entries: Object.fromEntries(l.map((d) => [`${d.date}|${d.period}|${d.teacherId}`, [{ id: d.id, text: d.text, teacher: d.teacher, date: d.date, period: d.period }]])) });
    expect(sameDesired([a, b], st(b, a), W.from, W.to)).toBe(true); expect(sameDesired([], empty(), W.from, W.to)).toBe(true);
    expect(sameDesired([a, b], st(a), W.from, W.to)).toBe(false);   // thêm buổi mới
    expect(sameDesired([a], st(a, b), W.from, W.to)).toBe(false);   // hủy buổi
    expect(sameDesired([{ ...a, text: a.text + ' (đổi xe)' }], st(a), W.from, W.to)).toBe(false);   // đổi nội dung (xe/giờ)
    expect(sameDesired([{ ...a, date: '2027-06-01' }], empty(), W.from, W.to)).toBe(true);   // ngoài cửa sổ thì bỏ qua
  });

  it('ô gộp TRỐNG nằm gọn trong ngày: ghi vào ô chính, Sáng + Chiều cùng một ô; chạy lại không đổi; hủy chỉ gỡ đúng dòng của mình', () => {
    const g = mkGrid(), r0 = g.findIndex((x) => x[0] === 'T4 (2/12)'), mg: Merge[] = [{ r1: r0, c1: 2, r2: r0 + 3, c2: 3 }];   // C(Sáng..Tối) của Thầy Dũng ngày 2/12: gộp và trống
    const dung = (period: 'sang' | 'chieu', id: string, name: string): DesiredLine => ({ ...khoa('2026-12-02', period, id, name), teacherId: 1, teacher: 'Thầy Dũng' });
    const a = dung('sang', '5:1', 'A'), b = dung('chieu', '5:2', 'B');
    const r1 = run(g, [a, b], empty(), mg); expect(r1.conflicts).toEqual([]); expect(r1.written).toBe(2); expect(r1.edits).toHaveLength(2);
    expect(r1.edits.every((e) => e.row === r0 && e.col === 2)).toBe(true); expect(g[r0][2].split('\n')).toEqual([a.text, b.text]);   // cả hai dòng nằm trong ô chính của vùng gộp
    const r2 = run(g, [a, b], r1.state, mg); expect(r2.edits).toEqual([]); expect(r2.written).toBe(0); expect(r2.conflicts).toEqual([]);   // idempotent dù ô đã có chữ (chữ của chính mình)
    const r3 = run(g, [b], r2.state, mg); expect(r3.removed).toBe(1); expect(g[r0][2]).toBe(b.text); expect(r3.conflicts).toEqual([]);   // hủy buổi Sáng: chỉ gỡ dòng của buổi đó
    const r4 = run(g, [], r3.state, mg); expect(r4.removed).toBe(1); expect(g[r0][2]).toBe('');
  });

  it('ô gộp có chữ khác (NGHỈ/DAT) hoặc kéo qua nhiều ngày: không ghi, báo; ô gộp mình đã ghi mà người khác thêm chữ vào thì không đụng nữa', () => {
    const dung = (date: string, period: 'sang' | 'chieu', id: string): DesiredLine => ({ ...khoa(date, period, id, 'A'), teacherId: 1, teacher: 'Thầy Dũng' });
    const g1 = mkGrid(), r0 = g1.findIndex((x) => x[0] === 'T4 (2/12)'), mg: Merge[] = [{ r1: r0, c1: 2, r2: r0 + 3, c2: 3 }];
    g1[r0][2] = 'NGHỈ'; const nghi = run(g1, [dung('2026-12-02', 'sang', '6:1')], empty(), mg); expect(nghi.edits).toEqual([]); expect(nghi.conflicts.join(' ')).toContain('đã có nội dung khác'); expect(g1[r0][2]).toBe('NGHỈ');
    const g2 = mkGrid(), qua = run(g2, [dung('2026-12-02', 'sang', '6:2')], empty(), [{ r1: r0, c1: 2, r2: r0 + 5, c2: 3 }]); expect(qua.edits).toEqual([]); expect(qua.conflicts.join(' ')).toContain('nhiều ngày');   // gộp lấn sang ngày sau (T6 1/1)
    const g3 = mkGrid(), t3 = g3.findIndex((x) => x[0] === 'T3 (1/12)'), tu = run(g3, [dung('2026-12-02', 'sang', '6:3')], empty(), [{ r1: t3 + 2, c1: 2, r2: r0 + 2, c2: 3 }]); expect(tu.edits).toEqual([]); expect(tu.conflicts.join(' ')).toContain('nhiều ngày');   // vùng gộp bắt đầu từ ngày trước
    const g4 = mkGrid(), ok = run(g4, [dung('2026-12-02', 'sang', '6:4')], empty(), mg); expect(ok.written).toBe(1);
    g4[r0][2] += '\n7h30-17h30 | DAT | Người khác';   // người sắp lịch thêm dòng DAT vào ô đã gộp
    const again = run(g4, [dung('2026-12-02', 'sang', '6:4')], ok.state, mg); expect(again.edits).toEqual([]); expect(again.conflicts.join(' ')).toContain('đã có nội dung khác'); expect(g4[r0][2]).toContain('DAT');
    const g5 = mkGrid(), rows = mkGrid().findIndex((x) => x[0] === 'T4 (2/12)'), cols2: Merge[] = [{ r1: rows, c1: 2, r2: rows + 1, c2: 4 }]; expect(run(g5, [dung('2026-12-02', 'sang', '6:5')], empty(), cols2).edits).toEqual([]);   // gộp ngang qua nhiều cột (nhiều thầy): không ghi
  });

  describe('tự gộp/tách ô theo buổi liên tục', () => {
    const lay = (g: string[][], desired: DesiredLine[], state: SyncState, m: Merge[]) => planTab({ year: 2026, month: 12, grid: g, merges: m, desired, state, ...W, layout: true });
    const dung = (period: 'sang' | 'chieu' | 'toi', id: string, name = 'HV ' + id.replace(':', '_')): DesiredLine => ({ ...khoa('2026-12-02', period, id, name), teacherId: 1, teacher: 'Thầy Dũng' });   // mỗi dòng một học viên khác nhau (dòng giống hệt nhau bị coi là một)
    const setup = () => { const g = mkGrid(), r0 = g.findIndex((x) => x[0] === 'T4 (2/12)'); return { g, r0, m: [] as Merge[] }; };
    const eq = (x: Merge, r1: number, r2: number) => expect(x).toEqual({ r1, c1: 2, r2, c2: 3 });

    it('một buổi đơn lẻ: nằm riêng ở dòng của nó, KHÔNG gộp', () => {
      const { g, r0, m } = setup(), a = dung('sang', '1:1'), r = lay(g, [a], empty(), m);
      expect(r.layout).toEqual({ unmerge: [], merge: [] }); expect(g[r0][2]).toBe(a.text); expect(g[r0 + 1][2]).toBe('');
    });

    it('hai buổi liên tục (Sáng+Chiều) của cùng thầy: gộp thành một ô, cả hai dòng nằm trong ô chính; chạy lại không đổi', () => {
      const { g, r0, m } = setup(), a = dung('sang', '1:1'), b = dung('chieu', '1:2'), r = lay(g, [a, b], empty(), m);
      expect(r.layout.merge).toHaveLength(1); eq(r.layout.merge[0], r0, r0 + 2); expect(r.layout.unmerge).toEqual([]); expect(g[r0][2].split('\n')).toEqual([a.text, b.text]); expect(r.conflicts).toEqual([]); expect(m).toHaveLength(1);
      const r2 = lay(g, [a, b], r.state, m); expect(r2.layout).toEqual({ unmerge: [], merge: [] }); expect(r2.edits).toEqual([]); expect(r2.written).toBe(0);
    });

    it('ba buổi liên tục gộp một ô; Sáng + Tối (không liền nhau) thì KHÔNG gộp; Chiều+Tối gộp hai dòng cuối', () => {
      const t = setup(), r3 = lay(t.g, [dung('sang', '2:1'), dung('chieu', '2:2'), dung('toi', '2:3')], empty(), t.m); eq(r3.layout.merge[0], t.r0, t.r0 + 3);
      const u = setup(), ru = lay(u.g, [dung('sang', '3:1'), dung('toi', '3:2')], empty(), u.m); expect(ru.layout).toEqual({ unmerge: [], merge: [] }); expect(u.g[u.r0][2]).not.toBe(''); expect(u.g[u.r0 + 2][2]).not.toBe('');
      const v = setup(), rv = lay(v.g, [dung('chieu', '4:1'), dung('toi', '4:2')], empty(), v.m); eq(rv.layout.merge[0], v.r0 + 1, v.r0 + 3);
    });

    it('hủy bớt một buổi: tách ô, dòng còn lại về đúng dòng của buổi đó, dòng đã hủy bị gỡ', () => {
      const { g, r0, m } = setup(), a = dung('sang', '5:1'), b = dung('chieu', '5:2'), r1 = lay(g, [a, b], empty(), m);
      const r2 = lay(g, [b], r1.state, m);   // hủy buổi Sáng
      expect(r2.layout.unmerge).toHaveLength(1); eq(r2.layout.unmerge[0], r0, r0 + 2); expect(r2.layout.merge).toEqual([]); expect(r2.removed).toBe(1); expect(m).toEqual([]);
      expect(g[r0][2]).toBe(''); expect(g[r0 + 1][2]).toBe(b.text);   // buổi Chiều nằm ở dòng Chiều
      const r3 = lay(g, [b], r2.state, m); expect(r3.edits).toEqual([]); expect(r3.layout).toEqual({ unmerge: [], merge: [] });
      const r4 = lay(g, [], r3.state, m); expect(r4.removed).toBe(1); expect(g[r0 + 1][2]).toBe('');
    });

    it('ô gộp trống có sẵn trong mẫu (Sáng+Chiều+Tối) mà chỉ có một buổi: tách ra, buổi nằm đúng dòng Sáng', () => {
      const { g, r0 } = setup(), m: Merge[] = [{ r1: r0, c1: 2, r2: r0 + 3, c2: 3 }], a = dung('sang', '6:1'), r = lay(g, [a], empty(), m);
      expect(r.layout.unmerge).toHaveLength(1); expect(r.layout.merge).toEqual([]); expect(m).toEqual([]); expect(g[r0][2]).toBe(a.text); expect(r.conflicts).toEqual([]);
    });

    it('mẫu có ô gộp Sáng+Chiều+Tối trống mà có hai buổi liên tục: đổi thành đúng khối cần có (tách rồi gộp lại cho vừa)', () => {
      const { g, r0 } = setup(), m: Merge[] = [{ r1: r0, c1: 2, r2: r0 + 3, c2: 3 }], r = lay(g, [dung('sang', '7:1'), dung('chieu', '7:2')], empty(), m);
      expect(r.layout.unmerge).toHaveLength(1); expect(r.layout.merge).toHaveLength(1); eq(r.layout.merge[0], r0, r0 + 2); expect(m).toEqual([{ r1: r0, c1: 2, r2: r0 + 2, c2: 3 }]);
    });

    it('AN TOÀN: ô có chữ của người khác (NGHỈ, DAT) hoặc gộp ngang/lấn ngoài 3 dòng thì không đổi cấu trúc', () => {
      const t = setup(); t.g[t.r0][2] = 'NGHỈ'; const m1: Merge[] = [{ r1: t.r0, c1: 2, r2: t.r0 + 3, c2: 3 }], r1 = lay(t.g, [dung('sang', '8:1')], empty(), m1);
      expect(r1.layout).toEqual({ unmerge: [], merge: [] }); expect(m1).toHaveLength(1); expect(t.g[t.r0][2]).toBe('NGHỈ'); expect(r1.conflicts.join(' ')).toContain('đã có nội dung khác');
      const u = setup(); u.g[u.r0 + 1][2] = '13h-17h30 | DAT | Người khác'; const ru = lay(u.g, [dung('sang', '8:2'), dung('chieu', '8:3')], empty(), u.m);   // Chiều đã có DAT của người khác: không gộp
      expect(ru.layout.merge).toEqual([]); expect(u.g[u.r0 + 1][2]).toContain('DAT');
      const w = setup(), m2: Merge[] = [{ r1: w.r0, c1: 2, r2: w.r0 + 1, c2: 4 }], rw = lay(w.g, [dung('sang', '8:4')], empty(), m2); expect(rw.layout).toEqual({ unmerge: [], merge: [] }); expect(m2).toHaveLength(1);   // gộp ngang qua 2 thầy
      const x = setup(), m3: Merge[] = [{ r1: x.r0, c1: 2, r2: x.r0 + 4, c2: 3 }], rx = lay(x.g, [dung('sang', '8:5')], empty(), m3); expect(rx.layout).toEqual({ unmerge: [], merge: [] }); expect(m3).toHaveLength(1);   // lấn sang dòng xe
    });

    it('không bật layout (client không hỗ trợ): không gộp/tách gì, hành vi như trước', () => {
      const { g, m } = setup(), r = run(g, [dung('sang', '9:1'), dung('chieu', '9:2')], empty(), m); expect(r.layout).toEqual({ unmerge: [], merge: [] }); expect(m).toEqual([]);
    });
  });

  describe('thầy BẬN theo ô khác trên sheet (chỉ đọc)', () => {
    const day = (g: string[][], label: string) => g.findIndex((x) => x[0] === label);
    it('giờ ở đầu dòng: 7h30-11h, 8h-18h, 13:00-17:30; không có giờ / giờ sai / ngày tháng thì null', () => {
      expect(parseLineRange('7h30-11h | KDC | A')).toEqual(['07:30', '11:00']); expect(parseLineRange('8h-18h CẢM ỨNG SA HÌNH')).toEqual(['08:00', '18:00']); expect(parseLineRange(' 13:00-17:30 DAT')).toEqual(['13:00', '17:30']); expect(parseLineRange('- 7h-9h30 x')).toEqual(['07:00', '09:30']);
      for (const t of ['', 'GHÉP DAT CT', '- | - | Cao Thị Trúc Giang | 17/03/1993', '25h-26h x', '11h-7h30 x', '10-12 x']) expect(parseLineRange(t)).toBeNull();
    });
    it('khối giờ buổi trùng khối sân thô của hệ thống; khung nghỉ phủ buổi khi bao trọn khối', () => {
      for (const b of SAN_THO_BLOCKS) expect(PERIOD_BLOCK[b.key as 'sang']).toEqual([b.start, b.end]);
      expect(coversBlock('07:00', '12:00', 'sang')).toBe(true); expect(coversBlock('08:00', '12:00', 'sang')).toBe(false); expect(coversBlock('00:00', '23:59', 'toi')).toBe(true); expect(coversBlock('12:00', '17:30', 'chieu')).toBe(true); expect(coversBlock('13:30', '17:30', 'chieu')).toBe(false);
    });
    it('dòng DAT/KDC/cảm ứng/trực thi → bận đúng giờ; NGHỈ, dòng sân thô, ô trống, dấu gạch → không bận; ô gộp không ghi giờ phủ các buổi trong ô', () => {
      const g = mkGrid(), r2 = day(g, 'T4 (2/12)');
      g[r2][3] = '7h30-11h | KDC | Trương Quốc Hưng | 19/04/2008 | B | 0945 | Hẹn 85 | -\n13h-17h30 | DAT | Lâm Thị Thùy Dung | 27/02/1996 | BK100 | 0397 | Hẹn 85 | -';
      g[r2 + 1][4] = '8h-18h CẢM ỨNG SA HÌNH C1 TÂY ĐÔ'; g[r2][5] = 'TRỰC THI VỊ THANH'; g[r2 + 2][2] = '-'; g[r2 + 1][2] = '7h30-11h | Sân thô | HV | - | B | 0912 | - | Xe 1'; g[r2 + 2][3] = '.|.';
      const mg: Merge[] = [{ r1: r2, c1: 5, r2: r2 + 2, c2: 6 }];   // TRỰC THI gộp Sáng+Chiều của Lê Dũng
      const an = analyzeTab(g, mg, 2026, 12, new Set()), my = an.busy.filter((b) => b.date === '2026-12-02');
      expect(my.map((b) => [b.teacher, b.from, b.to]).sort()).toEqual([['KHƯƠNG', '08:00', '18:00'], ['Thầy Khoa', '07:30', '11:00'], ['Thầy Khoa', '13:00', '17:30'], ['Thầy Lê Dũng', '00:00', '17:30']].sort());
      expect(an.busy.filter((b) => b.teacher === 'Thầy Lê Dũng' && b.date === '2026-12-02').map((b) => [b.from, b.to])).toEqual([['00:00', '17:30']]);
      const h = mkGrid(); h[day(h, 'T4 (2/12)') + 1][5] = 'GHÉP DAT CT'; h[day(h, 'T4 (2/12)') + 2][4] = 'TẬP XE HẠNG A';   // ô lẻ không ghi giờ: chỉ bận ĐÚNG buổi của ô (Chiều / Tối), không lan ra cả ngày
      expect(analyzeTab(h, [], 2026, 12).busy.filter((b) => b.date === '2026-12-02').map((b) => [b.teacher, b.from, b.to])).toEqual(expect.arrayContaining([['Thầy Lê Dũng', '12:00', '17:30'], ['KHƯƠNG', '17:30', '23:59']]));
      expect(an.busy.some((b) => b.date === '2026-12-01')).toBe(true);   // DAT của Thầy Khoa ngày 1/12 (mẫu có sẵn)
      expect(an.busy.filter((b) => b.teacher === 'Thầy Dũng' && b.date === '2026-12-02')).toEqual([]);   // dấu gạch và dòng sân thô không tính
    });
    it('dòng do hệ thống ghi (mine) hoặc sân thô nhập tay không tính; ô NGHỈ không tính là bận (đã là khung nghỉ); tab lạ → recognized=false; trả danh sách thầy có cột', () => {
      const g = mkGrid(), r2 = day(g, 'T4 (2/12)'); g[r2][3] = 'GHI CHÚ HỆ THỐNG TỰ GHI'; g[r2 + 1][3] = 'NGHỈ';
      const mine = new Set(['GHI CHÚ HỆ THỐNG TỰ GHI']), an = analyzeTab(g, [], 2026, 12, mine);
      expect(an.recognized).toBe(true); expect(an.busy.filter((b) => b.date === '2026-12-02' && b.teacher === 'Thầy Khoa')).toEqual([]); expect(an.leaves.some((l) => l.teacher === 'Thầy Khoa' && l.date === '2026-12-02')).toBe(true);
      expect(an.teachers).toEqual(expect.arrayContaining(['dung', 'khoa', 'khuong', 'le dung']));
      expect(analyzeTab([['a', 'b'], ['c']], [], 2026, 12)).toEqual({ recognized: false, teachers: [], leaves: [], busy: [], lines: [] });
    });
  });

  describe('ghi NGHỈ lên sheet cho khung nghỉ nhập trong hệ thống', () => {
    const khoa = (date: string, from = '07:00', to = '21:00'): SysLeave => ({ teacherId: 7, teacher: 'Thầy Khoa', date, from, to });
    const run2 = (g: string[][], leaves: SysLeave[], prev = {} as Record<string, any>, m: Merge[] = []) => planLeaveMarks({ year: 2026, month: 12, grid: g, merges: m, leaves, prev, ...W });
    it('nghỉ cả ngày: ghi NGHỈ vào ô trống của 3 buổi; chạy lại không ghi thêm; khi khung nghỉ biến mất thì gỡ đúng chữ NGHỈ của mình', () => {
      const g = mkGrid(), r2 = g.findIndex((x) => x[0] === 'T4 (2/12)'), r = run2(g, [khoa('2026-12-02')]);
      expect(r.written).toBe(3); expect(r.edits.map((e) => [e.row, e.col, e.value])).toEqual([[r2, 3, 'NGHỈ'], [r2 + 1, 3, 'NGHỈ'], [r2 + 2, 3, 'NGHỈ']]); expect(Object.keys(r.marks)).toHaveLength(3); expect(r.conflicts).toEqual([]);
      const again = run2(g, [khoa('2026-12-02')], r.marks); expect(again.edits).toEqual([]); expect(again.written).toBe(0);
      const gone = run2(g, [], again.marks); expect(gone.cleared).toBe(3); expect([g[r2][3], g[r2 + 1][3], g[r2 + 2][3]]).toEqual(['', '', '']); expect(gone.marks).toEqual({});
    });
    it('chỉ nghỉ buổi sáng: ghi đúng ô Sáng; nghỉ một phần buổi (8h-10h) thì chưa ghi và báo; đã bao trọn khối thì ghi', () => {
      const g = mkGrid(), r2 = g.findIndex((x) => x[0] === 'T4 (2/12)'), r = run2(g, [khoa('2026-12-02', '07:00', '12:00')]);
      expect(r.edits).toEqual([{ row: r2, col: 3, value: 'NGHỈ' }]);
      const h = mkGrid(), p = run2(h, [khoa('2026-12-02', '08:00', '10:00')]); expect(p.edits).toEqual([]); expect(p.conflicts.join(' ')).toContain('một phần buổi');
    });
    it('AN TOÀN: ô đã có chữ khác (DAT, dòng sân thô) không ghi và báo; ô người sắp lịch đã ghi NGHỈ thì khỏi ghi và không nhận là của mình; chữ NGHỈ bị người khác sửa thì không gỡ', () => {
      const g = mkGrid(), r2 = g.findIndex((x) => x[0] === 'T4 (2/12)'); g[r2][3] = '7h30-11h | KDC | A | - | B | 0912 | - | -'; g[r2 + 1][3] = 'nghỉ phép';
      const r = run2(g, [khoa('2026-12-02')]); expect(r.edits.map((e) => e.row)).toEqual([r2 + 2]); expect(r.conflicts.join(' ')).toContain('đã có nội dung khác'); expect(Object.keys(r.marks)).toHaveLength(1);
      const own = run2(mkGrid(), [khoa('2026-12-02', '07:00', '12:00')]); const g2 = mkGrid(); g2[r2][3] = 'NGHỈ (ốm, đã báo)'; const kept = run2(g2, [], own.marks); expect(kept.edits).toEqual([]); expect(g2[r2][3]).toBe('NGHỈ (ốm, đã báo)'); expect(kept.marks).toEqual({});
    });
    it('ô gộp: gộp trống phủ đúng các buổi nghỉ thì ghi vào ô chính một lần; gộp lấn buổi không nghỉ hoặc nhiều thầy thì không ghi; thầy không có cột thì báo', () => {
      const g = mkGrid(), r2 = g.findIndex((x) => x[0] === 'T4 (2/12)'), m: Merge[] = [{ r1: r2, c1: 3, r2: r2 + 3, c2: 4 }];
      const ok = run2(g, [khoa('2026-12-02')], {}, m); expect(ok.edits).toEqual([{ row: r2, col: 3, value: 'NGHỈ' }]); expect(Object.keys(ok.marks)).toEqual([`2026-12-02|sang|7`]);
      expect(run2(g, [khoa('2026-12-02')], ok.marks, m).edits).toEqual([]);
      const h = mkGrid(), part = run2(h, [khoa('2026-12-02', '07:00', '12:00')], {}, m); expect(part.edits).toEqual([]); expect(part.conflicts.join(' ')).toContain('gộp lẫn buổi khác');
      const w = mkGrid(), wide = run2(w, [khoa('2026-12-02')], {}, [{ r1: r2, c1: 3, r2: r2 + 3, c2: 5 }]); expect(wide.edits).toEqual([]);
      expect(run2(mkGrid(), [{ ...khoa('2026-12-02'), teacher: 'Thầy Lạ' }]).conflicts.join(' ')).toContain('Không thấy cột');
    });
    it('chỉ xét ngày trong tab và trong cửa sổ; tab lạ không đụng; khung nghỉ theo từng ngày (nhiều ngày) ghi đúng từng ngày', () => {
      const g = mkGrid(); const out = run2(g, [khoa('2027-01-01'), khoa('2026-11-30')]); expect(out.edits).toEqual([]);
      expect(planLeaveMarks({ year: 2026, month: 12, grid: [['x']], merges: [], leaves: [khoa('2026-12-02')], prev: { k: { date: '2026-12-02', period: 'sang', teacher: 'Thầy Khoa' } }, ...W })).toMatchObject({ edits: [], marks: { k: expect.anything() } });
      const two = run2(mkGrid(), [khoa('2026-12-01', '07:00', '12:00'), khoa('2026-12-02', '07:00', '12:00')]); expect(two.written).toBe(2); expect(two.edits.map((e) => e.row)).toEqual([...new Set(two.edits.map((e) => e.row))]);   // hai ngày, mỗi ngày một ô Sáng trống của Thầy Khoa
    });
  });

  describe('nhận dạng NGHỈ trên sheet', () => {
    it('chữ NGHỈ: nhận NGHỈ, NGHỈ PHÉP, nghỉ cả ngày (không phân biệt dấu/hoa thường); không nhận ghi chú dài, DAT, KDC, tên người', () => {
      for (const t of ['NGHỈ', 'nghỉ', 'Nghỉ phép', 'NGHI', ' NGHỈ ', 'NGHỈ: ốm', 'NGHỈ CẢ NGÀY', '7h30-11h | Sân thô | A | - | B | 0912 | - | Xe 1\nNGHỈ']) expect(isLeaveText(t)).toBe(true);
      for (const t of ['', 'DAT', '7h30-17h30 | DAT | Anh Hiếu | 11/03/2000 | BK1 | - | Hẹn 85 | -', 'KDC', 'Nghỉ trưa nay anh Hiếu có hẹn đi khám bệnh viện và sẽ quay lại làm sau', 'Nguyễn Nghị', 'nghiệp vụ', 'TẬP XE HẠNG A']) expect(isLeaveText(t)).toBe(false);
    });

    it('ô NGHỈ gộp Sáng+Chiều = một khung 00:00–17:30; NGHỈ riêng một dòng = khung của buổi đó; hai buổi không liền = hai khung', () => {
      const g = mkGrid(), r2 = g.findIndex((x) => x[0] === 'T4 (2/12)'), merges: Merge[] = [{ r1: r2, c1: 3, r2: r2 + 2, c2: 4 }];   // Thầy Khoa ngày 2/12: ô gộp Sáng+Chiều
      g[r2][3] = 'NGHỈ'; g[r2 + 2][4] = 'nghỉ phép'; g[r2][4] = 'NGHỈ';   // KHƯƠNG: Sáng và Tối nghỉ riêng (không liền)
      const f = findLeaves(g, merges, 2026, 12).filter((x) => x.date === '2026-12-02');
      expect(f).toEqual([
        { teacher: 'KHƯƠNG', date: '2026-12-02', from: '00:00', to: '12:00', periods: ['sang'] },
        { teacher: 'KHƯƠNG', date: '2026-12-02', from: '17:30', to: '23:59', periods: ['toi'] },
        { teacher: 'Thầy Khoa', date: '2026-12-02', from: LEAVE_RANGE.sang[0], to: LEAVE_RANGE.chieu[1], periods: ['sang', 'chieu'] },
      ]);
    });

    it('ô gộp phủ cả ngày (Sáng+Chiều+Tối) = 00:00–23:59; chỉ lấy NGHỈ, bỏ qua ô DAT/ghi chú; ô NGHỈ chung với dòng sân thô của hệ thống vẫn nhận', () => {
      const g = mkGrid(), r2 = g.findIndex((x) => x[0] === 'T4 (2/12)'), merges: Merge[] = [{ r1: r2, c1: 2, r2: r2 + 3, c2: 3 }];
      g[r2][2] = 'NGHỈ'; g[r2][3] = '7h30-17h30 | DAT | Anh Hiếu | - | BK1 | - | - | -'; g[r2 + 1][4] = 'KDC';
      const f = findLeaves(g, merges, 2026, 12).filter((x) => x.date === '2026-12-02');
      expect(f).toEqual([{ teacher: 'Thầy Dũng', date: '2026-12-02', from: '00:00', to: '23:59', periods: ['sang', 'chieu', 'toi'] }]);
      const h = mkGrid(); h[r2 + 1][3] = '13h-17h30 | Sân thô | A | - | B | 0912 | - | Xe 1\nNGHỈ'; expect(findLeaves(h, [], 2026, 12).filter((x) => x.date === '2026-12-02')).toEqual([{ teacher: 'Thầy Khoa', date: '2026-12-02', from: '12:00', to: '17:30', periods: ['chieu'] }]);
    });

    it('tab không nhận ra cấu trúc thì không có khung nghỉ; ngày 1/1 của tab tháng 12 thuộc năm sau', () => {
      expect(findLeaves([['a', 'b'], ['c']], [], 2026, 12)).toEqual([]);
      const g = mkGrid(); const rj = g.findIndex((x) => x[0] === 'T6 (1/1)'); g[rj][2] = 'NGHỈ'; expect(findLeaves(g, [], 2026, 12).filter((x) => x.date === '2027-01-01')).toEqual([{ teacher: 'Thầy Dũng', date: '2027-01-01', from: '00:00', to: '12:00', periods: ['sang'] }]);
    });
  });

  it('ô gộp nhiều dòng (thầy nghỉ cả ngày) và thầy/ngày không có trên sheet: báo, không ghi', () => {
    const g = mkGrid(), nghi: DesiredLine = { ...khoa('2026-12-01', 'sang', '9:1', 'A'), teacherId: 1, teacher: 'Thầy Dũng' };
    const r = run(g, [nghi], empty()); expect(r.edits).toEqual([]); expect(r.conflicts.join(' ')).toContain('đang gộp');
    const lạ = run(mkGrid(), [{ ...khoa('2026-12-01', 'sang', '9:2', 'A'), teacherId: 99, teacher: 'Thầy Lạ' }], empty()); expect(lạ.conflicts.join(' ')).toContain('Không thấy cột');
    const ngay = run(mkGrid(), [khoa('2026-12-20', 'sang', '9:3', 'A')], empty()); expect(ngay.conflicts.join(' ')).toContain('Không thấy dòng');
  });

  it('chỉ ghi ngày thuộc tháng của tab và trong cửa sổ; buổi Tối ghi vào dòng Tối đầu (không phải dòng xe)', () => {
    const g = mkGrid(), jan = khoa('2027-01-01', 'sang', '3:1', 'A'), toi = khoa('2026-12-01', 'toi', '3:2', 'B'), out = { ...khoa('2026-12-02', 'sang', '3:3', 'C') };
    const r = planTab({ year: 2026, month: 12, grid: g, merges, desired: [jan, toi, out], state: empty(), from: '2026-12-01', to: '2026-12-01' });
    expect(r.edits).toHaveLength(1); expect(g[13][3]).toContain('B'); expect(g[14][3]).toBe('Vios 37'); expect(g[19][3]).toBe(''); expect(g[15][3]).toBe('');
  });

  it('state của ngày ngoài cửa sổ không bị đụng', () => {
    const g = mkGrid(), old: SyncState = { entries: { [keyOf('2026-11-30', 'sang', 7)]: [{ id: 'x', text: 'dòng cũ', teacher: 'Thầy Khoa', date: '2026-11-30', period: 'sang' }] } };
    const r = run(g, [], old); expect(r.state.entries).toEqual(old.entries); expect(r.edits).toEqual([]);
  });
});

import { kindOfText } from './sheet-plan';
describe('loại buổi ghi lên Sheet', () => {
  it('nhận cả cách gõ tay', () => {
    expect(kindOfText('Sân thô')).toBe('san_tho'); expect(kindOfText('Sân thô tại KDC')).toBe('san_tho'); expect(kindOfText('KDC')).toBe('san_tho');
    expect(kindOfText('Sa hình')).toBe('sa_hinh'); expect(kindOfText('SH')).toBe('sa_hinh'); expect(kindOfText('Cảm ứng sa hình')).toBe('sa_hinh');
    expect(kindOfText('DAT')).toBe('duong_truong'); expect(kindOfText('Đường trường')).toBe('duong_truong'); expect(kindOfText('Thi')).toBe('');
  });
  it('dòng hệ thống ghi mang đúng chữ loại', () => {
    const base = { start: '07:30', end: '11:00', name: 'Nguyễn Văn A', dob: '2000-01-02', klass: 'B', phone: '0909', vehicle: '65A-1' };
    expect(lineText({ ...base, category: 'sa_hinh' })).toContain(' | Sa hình | Nguyễn Văn A | 02/01/2000 | B | 0909 | - | Xe 65A-1');
    expect(lineText({ ...base, category: 'duong_truong' })).toContain(' | DAT | ');
    expect(lineText(base)).toContain(' | Sân thô | ');
  });
});
