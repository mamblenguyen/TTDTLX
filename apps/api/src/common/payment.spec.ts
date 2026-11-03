import { paymentAllocation, paymentOptions, paymentQuote, receiptCode } from './payment';

const sched = [{ date: '2026-01-10', amount: 5000000 }, { date: '2026-03-10', amount: 6800000 }];
const extra = { id: 7, label: 'Phí thi lại', amount: 300000, settled: 100000, status: 'open', direction: 'income', due: '2026-04-01' };

describe('payment-options.php', () => {
  it('liệt kê đợt, toàn bộ học phí và phí khác theo thứ tự', () => {
    const o = paymentOptions(11800000, 6000000, sched, [extra, { ...extra, id: 8, status: 'settled' }], '2026-02-01');
    expect(o.map(([k]) => k)).toEqual(['through:1', 'tuition', 'extra:7']);
    expect(o[0][1].remaining).toBe(5800000);
    expect(o[0][1].label).toBe('Đóng đến hết đợt 2 (hạn 2026-03-10)');
    expect(o[2][1].remaining).toBe(200000);
  });
  it('hết nợ thì không còn lựa chọn học phí', () => {
    expect(paymentOptions(100, 100, [], [], '2026-01-01')).toEqual([]);
  });
  it('quote: đủ / nửa / tùy chọn và các lỗi', () => {
    const o = paymentOptions(11800000, 6000000, sched, [], '2026-02-01');
    const rev = o[0][1].revision;
    const q = (x: any) => paymentQuote(o, { payment_target: 'tuition', payment_revision: rev, ...x }) as any;
    expect(q({ payment_mode: 'full' }).amount).toBe(5800000);
    expect(q({ payment_mode: 'half' }).amount).toBe(2900000);
    expect(q({ payment_mode: 'custom', so_tien: '1000' }).amount).toBe(1000);
    expect(q({ payment_mode: 'custom', so_tien: '5800001' }).error).toMatch(/vượt công nợ/);
    expect(q({ payment_mode: 'custom', so_tien: '1.5' }).error).toMatch(/số nguyên/);
    expect(q({ payment_mode: 'custom', so_tien: '0' }).error).toMatch(/số nguyên/);
    expect(q({ payment_mode: 'x' }).error).toMatch(/không hợp lệ/);
    expect(q({ payment_mode: 'full', payment_revision: 'sai' }).error).toMatch(/đã thay đổi/);
    expect((paymentQuote(o, { payment_target: 'nope' }) as any).error).toMatch(/Hãy tải lại/);
  });
  it('phân bổ theo hạn đóng', () => {
    expect(paymentAllocation(sched, 4000000, 3000000, '2026-02-01')).toEqual([
      { installment: 1, due_date: '2026-01-10', amount: 1000000, remaining: 0 },
      { installment: 2, due_date: '2026-03-10', amount: 2000000, remaining: 4800000 },
    ]);
  });
  it('mã phiếu', () => { expect(receiptCode('PT', { date: '2026-05-06', time: '07:08:09' }, 'abc123')).toBe('PT-20260506-070809-abc123'); });
});
