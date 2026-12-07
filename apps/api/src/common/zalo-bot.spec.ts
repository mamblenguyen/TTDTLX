import { testUserAllowed, testUsers } from './zalo-cs';
import { MAX_BUTTONS, SeenSet, botKeyOk, btn, csBody, ctxKey, ctxOf, dayLabel, enc, intentOf, pageOf, parsePayload, sanitize, SLOT_RE, uniqueWindows } from './zalo-bot';

describe('zalo-bot', () => {
  it('mã hóa và đọc lại payload nút, kể cả chuỗi khung giờ có dấu |', () => {
    const slot = '12|5|2026-12-18|09:00|10:00';
    const p = parsePayload(enc('cf', 'csa_hinh', slot));
    expect(p).toEqual({ act: 'cf', args: ['csa_hinh', slot] });
    expect(SLOT_RE.test(p!.args[1])).toBe(true);
  });
  it('tin thường không phải payload', () => {
    expect(parsePayload('tôi học sa hình ngày 18/12')).toBeNull();
    expect(parsePayload('b~')).toBeNull();
  });
  it('nhận ý định bằng từ khóa, có dấu hoặc không dấu', () => {
    expect(intentOf('Tôi muốn đăng ký lịch học')).toBe('reg');
    expect(intentOf('dang ky lich')).toBe('reg');
    expect(intentOf('em muốn đổi lịch ngày mai')).toBe('chg');
    expect(intentOf('xem lịch của tôi')).toBe('mine');
    expect(intentOf('Xin chào')).toBe('menu');
    expect(intentOf('học phí bao nhiêu')).toBe('unknown');
    expect(intentOf('')).toBe('unknown');
  });
  it('ngữ cảnh đặt/đổi', () => {
    expect(ctxOf('csa_hinh')).toEqual({ kind: 'book', cat: 'sa_hinh' });
    expect(ctxOf('m42')).toEqual({ kind: 'move', sessionId: 42 });
    expect(ctxOf('x')).toBeNull();
    expect(ctxKey({ kind: 'book', cat: 'san_tho' })).toBe('csan_tho');
    expect(ctxKey({ kind: 'move', sessionId: 7 })).toBe('m7');
  });
  it('phân trang chừa chỗ cho nút "xem thêm"', () => {
    const items = [1, 2, 3, 4, 5, 6, 7, 8, 9];
    expect(pageOf(items, 0)).toEqual({ rows: [1, 2, 3, 4], more: true });
    expect(pageOf(items, 2)).toEqual({ rows: [9], more: false });
    expect(pageOf(items, -1).rows).toEqual([1, 2, 3, 4]);
  });
  it('mỗi cửa sổ giờ chỉ giữ một khung', () => {
    const w = uniqueWindows([{ start: '10:00', end: '11:00', t: 2 }, { start: '09:00', end: '10:00', t: 1 }, { start: '09:00', end: '10:00', t: 3 }]);
    expect(w.map((x) => x.start)).toEqual(['09:00', '10:00']);
    expect(w[0].t).toBe(1);
  });
  it('tin gửi đi không vượt giới hạn nút/tiêu đề', () => {
    const m = sanitize({ text: 'x'.repeat(3000), buttons: Array.from({ length: 9 }, (_, i) => btn('t'.repeat(300), 'a', i)) });
    expect(m.text.length).toBe(2000);
    expect(m.buttons!.length).toBe(MAX_BUTTONS);
    expect(m.buttons![0].title.length).toBe(100);
  });
  it('thân yêu cầu Zalo: có nút thì kèm attachment oa.query.hide, không nút thì chỉ có text', () => {
    const withBtn = csBody('u123', { text: 'Chọn', buttons: [btn('Đăng ký', 'reg')] });
    expect(withBtn.recipient.user_id).toBe('u123');
    expect((withBtn.message as any).attachment.payload.buttons[0]).toEqual({ title: 'Đăng ký', type: 'oa.query.hide', payload: 'b~reg' });
    expect((csBody('u123', { text: 'Xong' }).message as any).attachment).toBeUndefined();
  });
  it('khóa bot: thiếu/ngắn/sai đều bị từ chối', () => {
    const k = 'a'.repeat(32);
    expect(botKeyOk(k, k)).toBe(true);
    expect(botKeyOk(k, k + 'x')).toBe(false);
    expect(botKeyOk('', '')).toBe(false);
    expect(botKeyOk('ngan', 'ngan')).toBe(false);
    expect(botKeyOk(k, undefined)).toBe(false);
  });
  it('chống xử lý trùng một tin', () => {
    const s = new SeenSet(2);
    expect(s.seen('a')).toBe(false); expect(s.seen('a')).toBe(true);
    expect(s.seen('')).toBe(false); expect(s.seen('')).toBe(false);
    s.seen('b'); s.seen('c');                // 'a' bị đẩy ra
    expect(s.seen('a')).toBe(false);
  });
  it('nhãn ngày có thứ', () => { expect(dayLabel('2026-12-18')).toBe('Thứ 6 18/12'); });
  it('chế độ thử: trống = cho tất cả; có danh sách = chỉ người trong danh sách', () => {
    expect(testUsers('')).toBeNull(); expect(testUsers(undefined)).toBeNull(); expect(testUsers(' , ;')).toBeNull();
    expect(testUserAllowed('bat_ky', '')).toBe(true);
    expect(testUserAllowed('abc123', 'abc123, def456')).toBe(true);
    expect(testUserAllowed('def456', 'abc123;def456')).toBe(true);
    expect(testUserAllowed('nguoi_la', 'abc123,def456')).toBe(false);
  });
});
