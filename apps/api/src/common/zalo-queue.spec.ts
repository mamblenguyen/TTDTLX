import { PROGRESS_ALERT_TITLE } from './progress-alert';
import { ZALO_QUEUE_TYPES, composeZaloText, mergeItems, normChannel, queueReason, zaloChatLink, QueueInput } from './zalo-queue';

const now = new Date('2026-11-25T10:00:00Z');
const base: QueueInput = { type: 'schedule', channel: 'auto', pushSent: 0, lastLogin: now, now, znsSent: false, znsTried: false };
const r = (o: Partial<QueueInput>) => queueReason({ ...base, ...o });
const daysAgo = (d: number) => new Date(now.getTime() - d * 86400000);

describe('queueReason', () => {
  it('chỉ các loại tin về lịch học và học phí mới vào hàng đợi', () => {
    expect(ZALO_QUEUE_TYPES).toEqual(['schedule', 'reminder', 'debt', 'installment']);
    for (const t of ['attendance', 'request', 'feedback', 'expiry', 'payment']) expect(r({ type: t })).toBeNull();
    for (const t of ZALO_QUEUE_TYPES) expect(r({ type: t })).toBe('no_push');
  });
  it('khách chọn Zalo luôn vào hàng đợi, kể cả có push; khách chọn app thì không', () => {
    expect(r({ channel: 'zalo', pushSent: 2 })).toBe('channel');
    expect(r({ channel: 'app', pushSent: 0 })).toBeNull();
  });
  it('chế độ tự động: không có thiết bị push → báo tay; ZNS lỗi thì ghi rõ lý do', () => {
    expect(r({ pushSent: 0 })).toBe('no_push');
    expect(r({ pushSent: 0, znsTried: true })).toBe('zns_failed');
  });
  it('Zalo tự động (ZNS) gửi được thì không cần báo tay', () => {
    expect(r({ pushSent: 0, znsSent: true, znsTried: true })).toBeNull();
    expect(r({ channel: 'zalo', znsSent: true })).toBeNull();
  });
  it('có push nhưng lâu không mở app: tin lịch học/nhắc buổi học vẫn báo thêm, tin học phí thì không', () => {
    expect(r({ pushSent: 1, lastLogin: daysAgo(8) })).toBe('stale_push');
    expect(r({ pushSent: 1, lastLogin: null, type: 'reminder' })).toBe('stale_push');
    expect(r({ pushSent: 1, lastLogin: daysAgo(8), type: 'debt' })).toBeNull();
    expect(r({ pushSent: 1, lastLogin: daysAgo(3) })).toBeNull();
  });
});

describe('mergeItems / composeZaloText', () => {
  const mk = (key: string, title: string, message: string, type = 'schedule') => ({ type, title, message, at: '2026-11-25T10:00:00Z', key });
  it('không thêm lại cùng một khóa; cùng tiêu đề thì giữ bản mới nhất', () => {
    const a = mergeItems([], mk('k1', 'Đổi giờ', '8h'));
    expect(mergeItems(a, mk('k1', 'Đổi giờ', '8h'))).toHaveLength(1);
    const b = mergeItems(a, mk('k2', 'Đổi giờ', '9h'));
    expect(b).toHaveLength(1); expect(b[0].message).toBe('9h');
    expect(mergeItems(b, mk('k3', 'Nhắc học phí', '1tr', 'debt'))).toHaveLength(2);
  });
  it('tin gửi khách gộp mọi thay đổi vào một nội dung', () => {
    const t = composeZaloText('Lan', [mk('a', 'Đổi giờ', 'Thứ 2 8h'), mk('b', 'Hủy buổi', '')]);
    expect(t).toContain('Chào Lan'); expect(t).toContain('• Đổi giờ: Thứ 2 8h'); expect(t).toContain('• Hủy buổi');
  });
});

describe('helpers', () => {
  it('normChannel / zaloChatLink', () => {
    expect(normChannel('zalo')).toBe('zalo'); expect(normChannel('x')).toBe('auto'); expect(normChannel(undefined)).toBe('auto');
    expect(zaloChatLink('0912345678')).toBe('https://zalo.me/84912345678'); expect(zaloChatLink('abc')).toBe('');
  });
});

describe('minutesToNext', () => {
  const { minutesToNext, SOON_MINUTES } = require('./zalo-queue');
  it('tính số phút tới buổi học gần nhất, bỏ qua buổi xa hoặc đã qua', () => {
    const t = '2026-11-25', n = '2026-11-26';
    expect(minutesToNext([{ date: t, start: '10:00' }, { date: t, start: '08:00' }], t, n, 480)).toBe(0);
    expect(minutesToNext([{ date: t, start: '14:00' }], t, n, 480)).toBe(360);
    expect(minutesToNext([{ date: n, start: '07:00' }], t, n, 1200)).toBe(660);
    expect(minutesToNext([{ date: t, start: '06:00' }], t, n, 480)).toBeNull();     // đã bắt đầu từ lâu
    expect(minutesToNext([], t, n, 480)).toBeNull();
    expect(SOON_MINUTES).toBe(180);
  });
});

describe('gộp tin tiến độ học vào tin Zalo: mỗi mục một hàng', () => {
  const at = '2026-12-22T01:00:00.000Z';
  it('tin tiến độ giữ xuống dòng, thụt vào dưới tiêu đề; các tin khác vẫn nối thành một dòng như trước', () => {
    const tien = { type: 'schedule', title: PROGRESS_ALERT_TITLE, key: 'k1', at, message: '• Đã 46 ngày, chưa đủ giờ.\n\nBạn còn thiếu:\n- Lý thuyết online: còn 120 giờ\n- DAT: còn 20 giờ\n\nHãy liên hệ trung tâm.' };
    const huy = { type: 'schedule', title: 'Lịch học đã hủy', key: 'k2', at, message: 'Buổi sân thô\nngày 22/12 đã được hủy.' };
    expect(composeZaloText('An', [huy, tien])).toBe([
      'Chào An, trung tâm xin thông báo:',
      '• Lịch học đã hủy: Buổi sân thô ngày 22/12 đã được hủy.',
      '• Nhắc tiến độ học:',
      '  • Đã 46 ngày, chưa đủ giờ.', '  Bạn còn thiếu:', '  - Lý thuyết online: còn 120 giờ', '  - DAT: còn 20 giờ', '  Hãy liên hệ trung tâm.',
      'Anh/chị vui lòng phản hồi để xác nhận đã nhận tin. Cảm ơn!',
    ].join('\n'));
  });
});
