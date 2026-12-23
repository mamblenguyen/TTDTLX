import { PROGRESS_ALERT_TITLE } from './progress-alert';
import { ZALO_QUEUE_TYPES, composeZaloText, eventOf, kindOfText, liveItems, mergeItems, tinKind, autoState, itemPast, normChannel, queueReason, zaloChatLink, QueueInput } from './zalo-queue';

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
    expect(t).toContain('Chào Lan'); expect(t).toContain('Đổi giờ: Thứ 2 8h'); expect(t).toContain('\n\nHủy buổi'); expect(t).not.toContain('•');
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

describe('R2: tin gộp gửi học viên', () => {
  const at = '2026-12-22T01:00:00.000Z';
  const mk = (type: string, title: string, message: string) => ({ type, title, key: title, at, message });
  const tien = mk('schedule', PROGRESS_ALERT_TITLE, 'Đã xong lý thuyết 11 ngày, chưa có lịch thực hành. Hãy đăng ký lịch thực hành.\n\nBạn còn thiếu:\n- Lý thuyết online: còn 120 giờ\n- DAT: còn 20 giờ\n\nHãy sắp xếp học bổ sung hoặc liên hệ trung tâm để được hỗ trợ.');
  const doi = mk('schedule', 'Giờ học đã đổi', 'Buổi sân thô ngày 24/12 chuyển sang 14:00–17:00.');
  const no = mk('debt', 'Nhắc học phí còn thiếu', 'Học viên: An\nMã hồ sơ: HV-1\nBạn còn nợ 7,750,000 VNĐ học phí.');

  it('ba tin chờ (tiến độ, đổi lịch, học phí): đúng MỘT lời chào, mỗi tin một đoạn cách nhau dòng trống, giữ xuống dòng gốc, không dấu đầu dòng', () => {
    const t = composeZaloText('An', [tien, doi, no]);
    expect(t).toBe([
      'Chào An, trung tâm xin thông báo:', '',
      'Nhắc tiến độ học:', 'Đã xong lý thuyết 11 ngày, chưa có lịch thực hành. Hãy đăng ký lịch thực hành.', '', 'Bạn còn thiếu:', '- Lý thuyết online: còn 120 giờ', '- DAT: còn 20 giờ', '', 'Hãy sắp xếp học bổ sung hoặc liên hệ trung tâm để được hỗ trợ.', '',
      'Giờ học đã đổi: Buổi sân thô ngày 24/12 chuyển sang 14:00–17:00.', '',
      'Nhắc học phí còn thiếu:', 'Học viên: An', 'Mã hồ sơ: HV-1', 'Bạn còn nợ 7,750,000 VNĐ học phí.', '',
      'Anh/chị vui lòng phản hồi để xác nhận đã nhận tin. Cảm ơn!',
    ].join('\n'));
    expect(t.match(/Chào /g)).toHaveLength(1); expect(t).not.toContain('•');
  });
  it('chỉ có tin tiến độ: câu của chính tin đó làm lời chào, không tiêu đề, không câu xin phản hồi', () => {
    const t = composeZaloText('An', [tien]);
    expect(t.split('\n')[0]).toBe('Chào An, trung tâm nhận thấy tiến độ học của bạn đang chậm:');
    expect(t).toContain('\n\nĐã xong lý thuyết 11 ngày'); expect(t).not.toContain('Nhắc tiến độ học'); expect(t).not.toContain('phản hồi'); expect(t.match(/Chào /g)).toHaveLength(1);
  });
  it('câu xin phản hồi: chỉ khi có thay đổi lịch học; học phí, tiến độ thì không', () => {
    expect(composeZaloText('An', [no])).not.toContain('phản hồi');
    expect(composeZaloText('An', [tien, no])).not.toContain('phản hồi');
    expect(composeZaloText('An', [doi])).toContain('phản hồi');
    expect(composeZaloText('An', [no, doi]).endsWith('Cảm ơn!')).toBe(true);
  });
  it('tin không có nội dung chỉ hiện tiêu đề; khoảng trắng thừa được dọn; tên trung tâm thay "trung tâm"', () => {
    expect(composeZaloText('An', [mk('debt', 'Hủy buổi', '')])).toBe('Chào An, trung tâm xin thông báo:\n\nHủy buổi');
    expect(composeZaloText('An', [mk('debt', 'X', '  a   b  \n\n\n\n  c  ')], 'Trung tâm ABC')).toBe('Chào An, Trung tâm ABC xin thông báo:\n\nX:\na b\n\nc');
    expect(composeZaloText('', [no]).startsWith('Chào Anh/chị,')).toBe(true);
  });
});

describe('R3: tin lỗi thời không đưa cho n8n', () => {
  const at = '2026-12-22T01:00:00.000Z';
  const mk = (type: string, title: string, message: string) => ({ type, title, key: title + message, at, message });
  const xep = mk('schedule', 'Giờ học đã được xếp', 'Lịch chính thức: 22/12/2026 · 13:00–17:00 · GV Thầy Dũng · Xe 65A-348.36');
  const huy = mk('schedule', 'Lịch học đã hủy', 'Buổi Thực hành sân thô ngày 22/12/2026 13:00–17:00 đã được hủy.');
  const phi = mk('debt', 'Nhắc học phí còn thiếu', 'Bạn còn nợ 7,750,000 VNĐ học phí.');
  const tien = mk('schedule', PROGRESS_ALERT_TITLE, 'Khóa học kết thúc ngày 04/01/2027.');
  const at12 = (h: number, m = 0) => ({ date: '2026-12-22', minutes: h * 60 + m });
  it('đọc thời điểm buổi từ chữ trong tin: lấy ngày muộn nhất; không nêu ngày thì null', () => {
    expect(eventOf(xep.message)).toEqual({ date: '2026-12-22', start: '13:00' });
    expect(eventOf('Đổi từ 20/12/2026 08:00 sang 25/12/2026 14:30')).toEqual({ date: '2026-12-25', start: '14:30' });
    expect(eventOf('Bạn còn nợ 1,000,000 VNĐ')).toBeNull(); expect(eventOf('Ngày 5/1/2027')).toEqual({ date: '2027-01-05', start: '' });
  });
  it('trước giờ học: giữ tin hủy, bỏ tin đã xếp của đúng buổi đó; sau giờ học: bỏ cả hai', () => {
    expect(liveItems([xep, huy], at12(10)).map((x) => x.title)).toEqual(['Lịch học đã hủy']);
    expect(liveItems([xep], at12(10)).map((x) => x.title)).toEqual(['Giờ học đã được xếp']);   // chưa hủy: giữ
    expect(liveItems([xep, huy], at12(13, 0))).toEqual([]); expect(liveItems([xep, huy], at12(14))).toEqual([]);
    expect(liveItems([xep], { date: '2026-12-23', minutes: 60 })).toEqual([]);
  });
  it('tin học phí, tin tiến độ, tin không nêu ngày luôn được giữ; buổi khác ngày không bị tin hủy che', () => {
    expect(liveItems([phi, tien, huy], at12(14)).map((x) => x.title)).toEqual(['Nhắc học phí còn thiếu', PROGRESS_ALERT_TITLE]);
    const khac = mk('schedule', 'Giờ học đã được xếp', 'Lịch chính thức: 23/12/2026 · 13:00–17:00');
    expect(liveItems([khac, huy], at12(10)).map((x) => x.title)).toEqual(['Giờ học đã được xếp', 'Lịch học đã hủy']);
  });
});

describe('liveItems: chỉ gửi lịch mới (X1)', () => {
  const now = { date: '2026-12-23', minutes: 8 * 60 };
  const mkI = (title: string, message: string) => ({ type: 'schedule', title, message, at: '2026-12-23T01:00:00.000Z', key: title + message });
  const moiCu = mkI('Lịch học thực hành mới', 'Thực hành đường trường (DAT): 27/12/2026, 07:00–08:00. Giáo viên: Thầy An');
  const huyCu = mkI('Lịch học đã hủy', 'Buổi Thực hành đường trường (DAT) ngày 27/12/2026 07:00–08:00 đã được hủy.');
  const moiMoi = mkI('Giờ học đã được xếp', 'Lịch chính thức: Thực hành đường trường (DAT) 29/12/2026 · 13:00–17:00 · GV Thầy Dũng');
  it('bỏ tin lịch của buổi không còn tồn tại, giữ tin buổi mới', () => {
    expect(liveItems([moiCu, moiMoi], now, new Set(['2026-12-29 13:00'])).map((x) => x.title)).toEqual(['Giờ học đã được xếp']);
    expect(liveItems([moiCu], now, new Set())).toEqual([]);
  });
  it('tin hủy: bỏ khi học viên chưa từng nhận tin mới của buổi đó, hoặc đã có buổi mới cùng loại thay thế; còn lại giữ', () => {
    expect(liveItems([moiCu, huyCu, moiMoi], now, new Set(['2026-12-29 13:00'])).map((x) => x.title)).toEqual(['Giờ học đã được xếp']);
    expect(liveItems([huyCu, moiMoi], now, new Set(['2026-12-29 13:00'])).map((x) => x.title)).toEqual(['Giờ học đã được xếp']);   // thay bằng buổi DAT mới
    const sanTho = mkI('Giờ học đã được xếp', 'Lịch chính thức: Thực hành sân thô 29/12/2026 · 08:00–09:30');
    expect(liveItems([huyCu, sanTho], now, new Set(['2026-12-29 08:00'])).map((x) => x.title)).toEqual(['Lịch học đã hủy', 'Giờ học đã được xếp']);   // khác loại: vẫn báo hủy
    expect(liveItems([huyCu], now, new Set()).map((x) => x.title)).toEqual(['Lịch học đã hủy']);
  });
  it('không truyền danh sách buổi hiện có thì giữ cách cũ; tin không nêu giờ không bị loại', () => {
    expect(liveItems([moiCu, moiMoi], now).map((x) => x.title)).toEqual(['Lịch học thực hành mới', 'Giờ học đã được xếp']);
    expect(liveItems([mkI('Lịch học mới', 'Lịch học: 29/12/2026')], now, new Set()).length).toBe(1);
  });
  it('kindOfText nhận ra loại buổi', () => {
    expect(['Cảm ứng sa hình', 'Thực hành sa hình', 'đường trường (DAT)', 'sân thô', 'lý thuyết online', 'học phí'].map(kindOfText)).toEqual(['cam_ung', 'sa_hinh', 'dat', 'san_tho', 'lt', '']);
  });
});

describe('tinKind: nhóm tin theo đúng tiêu đề hệ thống gửi', () => {
  const k = (type: string, title: string, message = '') => tinKind({ type, title, message, at: '2026-12-23T01:00:00.000Z', key: title }).nhom;
  it('lịch mới / đổi / hủy / nhắc / học phí / tiến độ / khác', () => {
    for (const t of ['Lịch học thực hành mới', 'Lịch thực hành mới (2 buổi)', 'Lịch học mới', 'Giờ học đã được xếp', 'Lịch học lý thuyết (học online)', 'Lịch học lý thuyết (học trực tiếp)', 'Buổi DAT của bạn có thêm bạn học ghép']) expect([t, k('schedule', t)]).toEqual([t, 'lich_moi']);
    for (const t of ['Đổi lịch thực hành', 'Lịch học đã thay đổi', 'Thầy / xe buổi học đã đổi', 'Đổi giờ học']) expect([t, k('schedule', t)]).toEqual([t, 'doi_lich']);
    expect(k('schedule', 'Lịch học đã hủy')).toBe('huy_lich');
    expect(k('reminder', 'Nhắc lịch học ngày mai')).toBe('nhac_buoi');
    expect(k('debt', 'Nhắc học phí còn thiếu')).toBe('hoc_phi'); expect(k('installment', 'Nhắc hạn đóng học phí')).toBe('hoc_phi');
    expect(k('schedule', PROGRESS_ALERT_TITLE)).toBe('tien_do');
    expect(k('reminder', 'Nhắc tiến độ thực hành')).toBe('tien_do'); expect(k('reminder', 'Hoàn thành lý thuyết — chuẩn bị học thực hành')).toBe('tien_do');
    expect(k('schedule', 'Học lý thuyết online 120 giờ')).toBe('khac'); expect(k('schedule', 'Bạn không còn thuộc lớp K12')).toBe('khac');
  });
});

describe('autoState', () => {
  const at = new Date().toISOString(), base = { items: [{ type: 'schedule', title: 'Lịch học mới', message: 'x', at, key: 'a' }], now: { date: '2026-12-23', minutes: 600 }, nowMs: Date.now(), thongBaoOn: true, nhacOn: true, maxAgeHours: 36, testBlocked: false, activeForN8n: true, jobs: [] as any[] };
  it('mặc định n8n gửi 8h05; các lý do cần gửi tay theo thứ tự ưu tiên', () => {
    expect(autoState(base).state).toBe('cho_n8n');
    expect(autoState({ ...base, deleted: true, testBlocked: true }).note).toMatch(/đã bị xóa/);
    expect(autoState({ ...base, testBlocked: true }).note).toMatch(/Môi trường thử/);
    expect(autoState({ ...base, activeForN8n: false }).note).toMatch(/Đang học hoặc Chờ thi/);
    expect(autoState({ ...base, jobs: [{ ok: false, channel: 'bo_qua', error: 'khong_co_zalo' }] }).note).toMatch(/không có Zalo/);
    expect(autoState({ ...base, jobs: [{ ok: false, channel: 'oa', error: 'Hết hạn' }] }).note).toMatch(/gửi lỗi: Hết hạn/);
    expect(autoState({ ...base, thongBaoOn: false }).state).toBe('can_gui_tay');
    expect(autoState({ ...base, items: [{ ...base.items[0], at: new Date(Date.now() - 40 * 3600e3).toISOString() }] }).note).toMatch(/36 giờ/);
  });
  it('nhắc buổi ngày mai: n8n nhắc 19h nếu chưa qua 19h; qua rồi thì cần gửi tay', () => {
    const rem = { ...base, items: [{ type: 'reminder', title: 'Nhắc lịch học ngày mai', message: 'Thực hành sân thô 24/12/2026 07:00–08:00', at, key: 'r' }] };
    expect(autoState(rem).label).toBe('n8n nhắc lúc 19h');
    expect(autoState({ ...rem, items: [{ ...rem.items[0], message: 'Ngày mai (2026-12-24) bạn có buổi Thực hành 07:30-09:00' }] }).label).toBe('n8n nhắc lúc 19h');
    expect(autoState({ ...rem, now: { date: '2026-12-23', minutes: 20 * 60 } }).state).toBe('can_gui_tay');
  });
});

describe('itemPast / tin đã qua ngày', () => {
  const now = { date: '2026-12-23', minutes: 10 * 60 }, it2 = (type: string, title: string, message: string) => ({ type, title, message, at: '2026-12-16T11:00:00.000Z', key: title + message });
  it('buổi đã diễn ra thì hết hạn; tin tiến độ, học phí không hết hạn', () => {
    expect(itemPast(it2('reminder', 'Nhắc lịch học ngày mai', 'Ngày mai (17/12/2026) bạn có buổi Lý thuyết 18:00-21:00'), now)).toBe(true);
    expect(itemPast(it2('schedule', 'Lịch học mới', 'Sân thô 23/12/2026 09:00–10:00'), now)).toBe(true);
    expect(itemPast(it2('reminder', 'Nhắc lịch học ngày mai', 'Ngày mai (2026-12-17) bạn có buổi Lý thuyết 18:00-21:00 · https://zoom.us/j/1?pwd=a1:22'), now)).toBe(true);   // ngày dạng yyyy-mm-dd
    expect(itemPast(it2('reminder', 'Nhắc lịch học ngày mai', 'Ngày mai (2026-12-24) bạn có buổi Thực hành 07:30-09:00'), now)).toBe(false);
    expect(itemPast(it2('schedule', 'Lịch học mới', 'Sân thô 23/12/2026 11:00–12:00'), now)).toBe(false);
    expect(itemPast(it2('schedule', PROGRESS_ALERT_TITLE, 'Ngày 10/12/2026 vắng'), now)).toBe(false);
    expect(itemPast(it2('debt', 'Nhắc học phí còn thiếu', 'hạn 10/12/2026'), now)).toBe(false);
  });
  it('autoState: mọi tin đã qua → het_han (ưu tiên trên mọi lý do khác); tin nhắc tiến độ qua app → cần gửi tay kèm lưu ý', () => {
    const base = { now, nowMs: Date.parse('2026-12-23T03:00:00Z'), thongBaoOn: true, nhacOn: true, maxAgeHours: 36, testBlocked: true, activeForN8n: true, jobs: [] as any[] };
    expect(autoState({ ...base, items: [it2('reminder', 'Nhắc lịch học ngày mai', 'Ngày mai (17/12/2026) 18:00')] }).state).toBe('het_han');
    expect(autoState({ ...base, testBlocked: false, items: [it2('reminder', 'Nhắc tiến độ thực hành', 'Còn thiếu 2 buổi sân thô')] }).note).toMatch(/n8n không gửi loại tin này/);
  });
});
