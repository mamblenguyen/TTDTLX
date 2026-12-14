import { SheetSyncService } from './sheet-sync.service';

/** Lịch đẩy đồng bộ khi có thay đổi: 0 phút = gần như tức thì (~0,3 giây cho dữ liệu kịp lưu); N phút = sau N phút; gom nhiều thay đổi; đang chạy thì xếp hàng chạy lại. */
describe('đẩy đồng bộ Google Sheet khi có thay đổi', () => {
  const mk = () => { const svc: any = new SheetSyncService({} as any, {} as any, {} as any, {} as any, {} as any), run = jest.spyOn(svc, 'run').mockResolvedValue({} as any); return { svc, run }; };
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('độ trễ 0: chạy gần như ngay (sau ~0,3 giây), không chờ lâu', () => {
    const { svc, run } = mk(); svc.delayMs = 0; svc.kick();
    jest.advanceTimersByTime(299); expect(run).not.toHaveBeenCalled(); jest.advanceTimersByTime(2); expect(run).toHaveBeenCalledTimes(1); expect(run).toHaveBeenCalledWith('có thay đổi');
  });

  it('độ trễ 1 phút: chờ đủ 60 giây mới chạy; nhiều thay đổi trong lúc chờ chỉ chạy MỘT lần', () => {
    const { svc, run } = mk(); svc.delayMs = 60_000; svc.kick(); jest.advanceTimersByTime(30_000); svc.kick(); svc.kick();
    jest.advanceTimersByTime(29_000); expect(run).not.toHaveBeenCalled(); jest.advanceTimersByTime(1_500); expect(run).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(120_000); expect(run).toHaveBeenCalledTimes(1);   // không tự chạy lại
  });

  it('độ trễ 0: một loạt thay đổi sát nhau gộp thành một lần chạy', () => {
    const { svc, run } = mk(); svc.delayMs = 0; for (let i = 0; i < 20; i++) svc.kick(); jest.advanceTimersByTime(400); expect(run).toHaveBeenCalledTimes(1);
  });

  it('đang chạy mà có thay đổi mới: không bỏ sót, chạy lại ngay sau khi xong (theo độ trễ)', () => {
    const { svc, run } = mk(); svc.delayMs = 0; svc.running = true; svc.kick(); svc.kick();
    jest.advanceTimersByTime(1000); expect(run).not.toHaveBeenCalled();   // chưa chạy khi lượt trước còn dở
    svc.running = false; svc.afterRun(); jest.advanceTimersByTime(299); expect(run).not.toHaveBeenCalled(); jest.advanceTimersByTime(2); expect(run).toHaveBeenCalledTimes(1);
    svc.afterRun(); jest.advanceTimersByTime(1000); expect(run).toHaveBeenCalledTimes(1);   // hết thay đổi chờ thì không chạy thêm
    const b = mk(); b.svc.delayMs = 60_000; b.svc.running = true; b.svc.kick(); b.svc.running = false; b.svc.afterRun(); jest.advanceTimersByTime(59_000); expect(b.run).not.toHaveBeenCalled(); jest.advanceTimersByTime(1_500); expect(b.run).toHaveBeenCalledTimes(1);   // lần chạy lại cũng tôn trọng độ trễ
  });
});
