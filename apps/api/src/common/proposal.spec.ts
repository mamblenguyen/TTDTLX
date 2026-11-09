import { advance, canReviewStage, canonicalStage, isProposal, isSlotProposal, kindOf, legacyStage, newProposal, nextReviewer, normalize, stageLabel, stagesOf } from './proposal';

const T = '2026-11-10T08:00:00.000Z';
const actor = (o: Partial<{ admin: boolean; scheduler: boolean; teacher: boolean; staffId: number }> = {}) => ({ admin: false, scheduler: false, teacher: false, staffId: 0, ...o });

describe('kindOf / normalize: đọc được cả bản ghi cũ', () => {
  it('2/3/4 → swap/move/book; 5 dùng kind; còn lại null', () => {
    expect([kindOf({ exchange_version: 2 }), kindOf({ exchange_version: 3 }), kindOf({ exchange_version: 4 }), kindOf({ exchange_version: 5, kind: 'move' })]).toEqual(['swap', 'move', 'book', 'move']);
    expect([kindOf(null), kindOf({}), kindOf({ exchange_version: 5, kind: 'x' }), kindOf({ exchange_version: 1 })]).toEqual([null, null, null, null]);
    expect([isProposal({ exchange_version: 4 }), isProposal({ ngay: '2026-01-01' }), isSlotProposal({ exchange_version: 2 }), isSlotProposal({ exchange_version: 3 })]).toEqual([true, false, false, true]);
  });
  it('swap cũ: tên bước source/target → teacher_source/teacher_target, thêm history rỗng', () => {
    const raw = { exchange_version: 2, approval_stage: 'target', approvals: [{ stage: 'source', teacher_id: 3, at: 'x', note: '' }, { stage: 'admin', teacher_id: 1, at: 'y', note: '' }], source_teacher: 3, target_teacher: 4 };
    const p = normalize(raw)!;
    expect([p.kind, p.exchange_version, p.approval_stage, p.history, p.approvals.map((a) => a.stage)]).toEqual(['swap', 5, 'teacher_target', [], ['teacher_source', 'admin']]);
    expect(raw.approval_stage).toBe('target'); // không sửa bản gốc
    expect(normalize({ exchange_version: 2 })!.approval_stage).toBe('teacher_source');
    expect(normalize({ ngay: 1 })).toBeNull();
    expect([canonicalStage('source'), canonicalStage('manager'), legacyStage('teacher_target'), legacyStage('manager')]).toEqual(['teacher_source', 'manager', 'target', 'manager']);
  });
});

describe('stagesOf / newProposal', () => {
  it('book: giáo viên → quản lý; có người sắp lịch phụ trách thì một bước', () => {
    expect(stagesOf({ kind: 'book' })).toEqual(['teacher', 'manager']);
    expect(stagesOf({ kind: 'book', owner: 9 })).toEqual(['scheduler']);
  });
  it('move: giáo viên gốc → (giáo viên nhận nếu khác) → quản lý', () => {
    expect(stagesOf({ kind: 'move', source_teacher: 1, target_teacher: 1 })).toEqual(['teacher_source', 'manager']);
    expect(stagesOf({ kind: 'move', source_teacher: 1, target_teacher: 2 })).toEqual(['teacher_source', 'teacher_target', 'manager']);
    expect(stagesOf({ kind: 'move', owner: 5, source_teacher: 1 })).toEqual(['scheduler']);
  });
  it('swap: hai giáo viên, không có bước quản lý/sắp lịch', () => {
    expect(stagesOf({ kind: 'swap', owner: 5 })).toEqual(['teacher_source', 'teacher_target']);
  });
  it('newProposal đặt bước đầu, lịch sử, owner', () => {
    const p = newProposal('book', { teacher: 7, hang_muc: 'sa_hinh' }, T);
    expect([p.exchange_version, p.kind, p.approval_stage, p.history, 'owner' in p]).toEqual([5, 'book', 'teacher', [{ at: T, event: 'Học viên gửi đề nghị' }], false]);
    expect(newProposal('book', { teacher: 7 }, T, 9)).toMatchObject({ approval_stage: 'scheduler', owner: 9 });
    expect(newProposal('swap', { source_teacher: 1, target_teacher: 2 }, T).approval_stage).toBe('teacher_source');
  });
  it('nhãn: swap có chữ riêng', () => {
    expect([stageLabel('move', 'teacher_source'), stageLabel('swap', 'teacher_source'), stageLabel('swap', 'teacher_target'), stageLabel('book', 'manager'), stageLabel('book', 'rejected')]).toEqual(['Chờ giáo viên phụ trách duyệt', 'Chờ giáo viên buổi gốc duyệt', 'Chờ giáo viên buổi nhận duyệt', 'Chờ quản lý duyệt cuối', undefined]);
  });
});

describe('canReviewStage', () => {
  it('book/move: đúng người theo bước; quản trị chỉ ở bước giáo viên (book) và quản lý', () => {
    const book = newProposal('book', { teacher: 7 }, T), mv = newProposal('move', { source_teacher: 1, target_teacher: 2 }, T);
    expect([canReviewStage(book, true, actor({ teacher: true, staffId: 7 })), canReviewStage(book, true, actor({ teacher: true, staffId: 8 })), canReviewStage(book, true, actor({ admin: true })), canReviewStage(book, false, actor({ admin: true }))]).toEqual([true, false, true, false]);
    expect([canReviewStage(mv, true, actor({ teacher: true, staffId: 1 })), canReviewStage(mv, true, actor({ admin: true }))]).toEqual([true, false]);
    mv.approval_stage = 'teacher_target'; expect(canReviewStage(mv, true, actor({ teacher: true, staffId: 2 }))).toBe(true);
    mv.approval_stage = 'manager'; expect([canReviewStage(mv, true, actor({ admin: true })), canReviewStage(mv, true, actor({ teacher: true, staffId: 1 }))]).toEqual([true, false]);
    const owned = newProposal('book', { teacher: 7 }, T, 9);
    expect([canReviewStage(owned, true, actor({ scheduler: true, staffId: 9 })), canReviewStage(owned, true, actor({ scheduler: true, staffId: 10 })), canReviewStage(owned, true, actor({ admin: true }))]).toEqual([true, false, true]);
  });
  it('swap: quản trị luôn được; giáo viên đúng lượt', () => {
    const sw = newProposal('swap', { source_teacher: 1, target_teacher: 2 }, T);
    expect([canReviewStage(sw, true, actor({ admin: true })), canReviewStage(sw, true, actor({ teacher: true, staffId: 1 })), canReviewStage(sw, true, actor({ teacher: true, staffId: 2 }))]).toEqual([true, true, false]);
  });
  it('người nhận thông báo bước kế', () => {
    const p = newProposal('move', { source_teacher: 1, target_teacher: 2, owner: undefined }, T);
    expect([nextReviewer(p, 'manager'), nextReviewer(p, 'teacher_target'), nextReviewer(newProposal('book', { teacher: 7 }, T), 'teacher')]).toEqual([{ role: 'admin', id: 0 }, { role: 'giao_vien', id: 2 }, { role: 'giao_vien', id: 7 }]);
  });
});

describe('advance: máy trạng thái duyệt chung', () => {
  const base = { admin: false, staffId: 1, note: 'ok', now: T };
  it('book: giáo viên duyệt → sang quản lý → chốt', () => {
    const p = newProposal('book', { teacher: 1 }, T);
    expect(advance(p, { ...base, approve: true })).toEqual({ kind: 'next', next: 'manager' });
    expect([p.approval_stage, p.approvals.length, p.history.at(-1)!.event]).toEqual(['manager', 1, 'Đã duyệt ở bước giáo viên']);
    expect(advance(p, { ...base, admin: true, approve: true })).toEqual({ kind: 'final' });
    expect(p.approvals.map((a) => a.stage)).toEqual(['teacher', 'manager']);
  });
  it('từ chối: ghi lý do ở mọi loại', () => {
    const p = newProposal('move', { source_teacher: 1, target_teacher: 1 }, T);
    expect(advance(p, { ...base, approve: false, note: 'trùng lịch' })).toEqual({ kind: 'rejected' });
    expect([p.approval_stage, p.history.at(-1), p.rejection]).toEqual(['rejected', { at: T, event: 'Từ chối ở bước giáo viên phụ trách', note: 'trùng lịch' }, { stage: 'teacher_source', teacher_id: 1, at: T, note: 'trùng lịch' }]);
  });
  it('swap: giáo viên gốc → giáo viên nhận → chốt; quản trị chốt ngay và ghi stage admin', () => {
    const p = newProposal('swap', { source_teacher: 1, target_teacher: 2 }, T);
    expect(advance(p, { ...base, approve: true })).toEqual({ kind: 'next', next: 'teacher_target' });
    expect(advance(p, { ...base, staffId: 2, approve: true })).toEqual({ kind: 'final' });
    const q = newProposal('swap', { source_teacher: 1, target_teacher: 2 }, T);
    expect(advance(q, { ...base, admin: true, staffId: 9, approve: true })).toEqual({ kind: 'final' });
    expect(q.approvals[0]).toMatchObject({ stage: 'admin', teacher_id: 9 });
  });
  it('có người sắp lịch phụ trách: duyệt một bước là chốt', () => {
    const p = newProposal('book', { teacher: 1 }, T, 5);
    expect(advance(p, { ...base, staffId: 5, approve: true })).toEqual({ kind: 'final' });
  });
});
