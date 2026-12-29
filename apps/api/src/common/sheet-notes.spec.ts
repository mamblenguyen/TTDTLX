import { ghiChuHocVien, notesChanged, planNotes, rutGonDiaChi, wantNotes } from './sheet-notes';
import { DesiredLine, Merge, SyncState, lineText, planTab } from './sheet-plan';
import { parseStudentLine } from './sheet-lines';

const grid = () => [['', 'Buổi', 'KHOA', 'TÙNG', 'DŨNG'], ['', '', '', '', ''], ['T3 (1/12)', 'Sáng', '', '', ''], ['', 'Chiều', '', '', ''], ['', 'Tối', '', '', '']] as string[][];
const d = (id: string, period: 'sang' | 'chieu' | 'toi', name: string, note = `${name} - 09`): DesiredLine => ({ id, date: '2026-12-01', period, teacherId: 7, teacher: 'Thầy Khoa', text: lineText({ start: '13:00', end: '17:00', name, dob: '2000-01-02', phone: '09', category: 'duong_truong', destination: 'Đồng Tháp' }), note });
const T = { year: 2026, month: 12, from: '2026-11-01', to: '2026-12-31' };
/** Một lượt đồng bộ: ghi chữ rồi ghi ghi chú, trả trạng thái mới. */
function sync(g: string[][], cur: string[][], desired: DesiredLine[], st: SyncState, merges: Merge[] = []) {
  const p = planTab({ ...T, grid: g, merges, desired, state: st }), t = { ...T, grid: g, merges }, want = wantNotes({ ...t, desired, entries: p.state.entries })!;
  const np = planNotes({ ...t, want, prev: st.notes ?? {}, current: cur }); for (const e of np.edits) (cur[e.row] ??= [])[e.col] = e.note;
  return { st: { entries: p.state.entries, notes: np.notes } as SyncState, np, want };
}
describe('Ghi chú ô buổi DAT trên sheet', () => {
  it('nội dung đúng mẫu; chưa báo chỗ đón; địa chỉ dài bỏ phần đầu', () => {
    expect(ghiChuHocVien({ ten: 'Nguyễn Văn A', sdt: '0945190358', tinh: 'Đồng Tháp', diaChi: 'Tân Phong, Cai Lậy, Tiền Giang', don: 'chợ Cai Lậy' })).toBe('Nguyễn Văn A - 0945190358\nTỉnh: Đồng Tháp · ĐC: Tân Phong, Cai Lậy, Tiền Giang\nĐón: chợ Cai Lậy');
    expect(ghiChuHocVien({ ten: 'B' })).toBe('B - chưa có SĐT\nTỉnh: chưa rõ · ĐC: chưa có\nĐón: chưa báo, thầy liên hệ');
    expect(rutGonDiaChi('Số 12, ấp Tân Lập, xã Tân Phong, huyện Cai Lậy, tỉnh Tiền Giang', 40)).toBe('huyện Cai Lậy, tỉnh Tiền Giang'); expect(rutGonDiaChi('x'.repeat(300)).length).toBe(150);
  });
  it('dòng DAT có " → tỉnh" ở cuối; đọc ngược bỏ qua đoạn này, không coi là tên', () => {
    const l = lineText({ start: '13:00', end: '17:00', name: 'Nguyễn Văn A', dob: '2000-01-02', phone: '0945190358', vehicle: '65A-1', category: 'duong_truong', destination: 'Đồng Tháp' });
    expect(l).toBe('13h-17h | DAT | Nguyễn Văn A | 02/01/2000 | - | 0945190358 | - | Xe 65A-1 → Đồng Tháp');
    expect(parseStudentLine(l)).toEqual(parseStudentLine(l.replace(' → Đồng Tháp', '')));
    expect(parseStudentLine('13h-17h | DAT | Nguyễn Văn A → Đồng Tháp | 02/01/2000 | B | 0945190358 | - | -')!.name).toBe('Nguyễn Văn A');
  });
  it('gộp hai học viên một ô; chạy lại không ghi thêm; đổi chỗ đón thì ghi lại; hết buổi thì gỡ', () => {
    const g = grid(), cur: string[][] = []; let r = sync(g, cur, [d('1:1', 'chieu', 'A An'), d('1:2', 'chieu', 'B Bình')], { entries: {} });
    expect(cur[3][2]).toBe('A An - 09\n\nB Bình - 09');
    r = sync(g, cur, [d('1:1', 'chieu', 'A An'), d('1:2', 'chieu', 'B Bình')], r.st); expect(r.np.edits).toEqual([]);
    expect(notesChanged({ ...T, grid: g, merges: [], want: r.want, prev: r.st.notes! })).toBe(false);
    r = sync(g, cur, [d('1:1', 'chieu', 'A An', 'A An - 09\nĐón: chợ')], r.st); expect(cur[3][2]).toBe('A An - 09\nĐón: chợ');
    r = sync(g, cur, [], r.st); expect(cur[3][2]).toBe(''); expect(r.st.notes).toEqual({});
  });
  it('ghi chú do người khác viết: giữ nguyên và báo; người đó xóa đi thì ghi', () => {
    const g = grid(), cur: string[][] = []; (cur[3] ??= [])[2] = 'Anh Hiếu dặn: xe cũ';
    let r = sync(g, cur, [d('1:1', 'chieu', 'A An')], { entries: {} });
    expect(r.np.edits).toEqual([]); expect(r.np.conflicts[0]).toContain('đã có ghi chú khác'); expect(cur[3][2]).toBe('Anh Hiếu dặn: xe cũ');
    expect(notesChanged({ ...T, grid: g, merges: [], want: r.want, prev: r.st.notes! })).toBe(true);
    cur[3][2] = ''; r = sync(g, cur, [d('1:1', 'chieu', 'A An')], r.st); expect(cur[3][2]).toBe('A An - 09');
    cur[3][2] = 'sửa tay'; r = sync(g, cur, [], r.st); expect(cur[3][2]).toBe('sửa tay');   // không xóa ghi chú người khác đã sửa
  });
  it('ô gộp Chiều + Tối: một ghi chú cho cả ô; dòng người sắp lịch tự gõ thì không ghi ghi chú', () => {
    const cur: string[][] = []; sync(grid(), cur, [d('1:1', 'chieu', 'A An'), d('2:2', 'toi', 'B Bình')], { entries: {} }, [{ r1: 3, r2: 5, c1: 2, c2: 3 }]);
    expect(cur[3][2]).toBe('A An - 09\n\nB Bình - 09'); expect(cur[4]?.[2]).toBeUndefined();
    const g = grid(); g[3][2] = '13h-17h | DAT | A An | 02/01/2000 | B | 09 | Hẹn 85 | -'; const c2: string[][] = []; sync(g, c2, [d('1:1', 'chieu', 'A An')], { entries: {} }); expect(c2).toEqual([]);
  });
});
