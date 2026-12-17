import { ProfileFacts, ProfileLayout, planDone, planProfile, profileLayout } from './profile-sheet';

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
    expect(profileLayout([top, bottom])).toEqual({ data: 2, name: 1, phone: 6, code: -1, lt: [14, 15, 16, 17, 18, 19], san: [20, 21, 22, 23, 24, 25], dat: [[29, 30], [31, 32], [33, 34], [35, 36], [37, 38]], hours: 46, hang: 39, mode: 41 });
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
});
