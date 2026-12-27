import { SanThoPublicService } from './san-tho-public.service';

/** Mọi phụ thuộc là null: nếu bản mẫu đụng tới CSDL/dịch vụ khác thì test lỗi ngay. */
describe('link demo (t=demo)', () => {
  const s = new SanThoPublicService(null as any, null as any, null as any, null as any, null as any, null as any);

  it.each(['san_tho', 'duong_truong'])('%s: mở được, có giờ trống, gửi đăng ký không lưu', async (cat) => {
    const info: any = await s.info('demo', cat);
    expect(info.state).toBe('open');
    const days = await s.days('demo', cat, info.today, info.until);
    expect(days.days[0].date).toBe(info.today);
    expect(days.days[0].items).toHaveLength(3);
    expect((await s.calendar('demo', info.today, info.until)).events).toEqual([]);
    const r = await s.bookParts('demo', cat, [`${info.today}|sang`]);
    expect(r).toMatchObject({ ok: 1, fail: 0 });
  });

  it('mã khác vẫn bị từ chối', async () => {
    process.env.JWT_SECRET ||= 'test-secret-test-secret-test-secret-1234';
    await expect(s.info('demo2', 'san_tho')).rejects.toThrow('Liên kết không hợp lệ');
  });
});
